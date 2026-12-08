import { NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { resolveDriveAccessToken } from '@/lib/drive-server';

async function checkPublicDriveLink(fileId: string) {
  const driveApiKey = process.env.GOOGLE_DRIVE_API_KEY;
  if (driveApiKey) {
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,trashed&supportsAllDrives=true&key=${encodeURIComponent(driveApiKey)}`,
      { cache: 'no-store' }
    );
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as {
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        modifiedTime: string;
        trashed?: boolean;
      };
      if (!meta.trashed) {
        return {
          id: meta.id,
          name: meta.name,
          mimeType: meta.mimeType,
          size: Number(meta.size ?? 0),
          modifiedTime: meta.modifiedTime,
        };
      }
    }
  }

  const publicUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  const res = await fetch(publicUrl, {
    method: 'GET',
    headers: { Range: 'bytes=0-1023' },
    redirect: 'follow',
    cache: 'no-store',
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || contentType.includes('text/html')) {
    return null;
  }

  let fileName = `Drive_PDF_${fileId.slice(0, 8)}.pdf`;
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i);
  if (match?.[1]) {
    fileName = decodeURIComponent(match[1]);
  }

  const contentRange = res.headers.get('content-range') || '';
  const totalMatch = contentRange.match(/\/(\d+)$/);
  const size = totalMatch
    ? Number(totalMatch[1])
    : Number(res.headers.get('content-length') || 0);

  return {
    id: fileId,
    name: fileName,
    mimeType: 'application/pdf',
    size,
    modifiedTime: new Date().toISOString(),
  };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json(
      { accessible: false, error: 'Unauthorized' },
      { status: 401 }
    );
  }

  const { fileId } = await context.params;
  const accessToken = await resolveDriveAccessToken(req, user.uid);

  if (!accessToken) {
    try {
      const publicMeta = await checkPublicDriveLink(fileId);
      if (publicMeta) {
        return NextResponse.json({ accessible: true, file: publicMeta });
      }
    } catch {
      // fall through to auth required
    }
    return NextResponse.json(
      {
        accessible: false,
        code: 'DRIVE_AUTH_REQUIRED',
        error:
          "This file requires Google Drive authorization (or set sharing to 'Anyone with the link').",
      },
      { status: 401 }
    );
  }

  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,trashed&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    }
  );

  if (driveRes.status === 404) {
    return NextResponse.json(
      {
        accessible: false,
        code: 'FILE_NOT_FOUND',
        error: 'File was deleted or moved from Google Drive.',
      },
      { status: 404 }
    );
  }
  if (driveRes.status === 401) {
    return NextResponse.json(
      {
        accessible: false,
        code: 'DRIVE_AUTH_REQUIRED',
        error: 'Google Drive session expired.',
      },
      { status: 401 }
    );
  }
  if (driveRes.status === 403) {
    let reason = '';
    let detail =
      'Access to this Drive file was revoked or missing Drive permission.';
    try {
      const errBody = (await driveRes.json()) as {
        error?: { message?: string; errors?: Array<{ reason?: string }> };
      };
      reason = errBody.error?.errors?.[0]?.reason || '';
      if (errBody.error?.message) {
        detail = errBody.error.message;
      }
    } catch {
      // ignore parse failure
    }
    const needsAuth =
      reason === 'insufficientPermissions' ||
      reason === 'authError' ||
      detail.toLowerCase().includes('insufficient');
    return NextResponse.json(
      {
        accessible: false,
        code: needsAuth ? 'DRIVE_AUTH_REQUIRED' : 'PERMISSION_REVOKED',
        error: detail,
      },
      { status: 403 }
    );
  }
  if (!driveRes.ok) {
    return NextResponse.json(
      { accessible: false, error: `Drive error ${driveRes.status}` },
      { status: driveRes.status }
    );
  }

  const meta = (await driveRes.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime: string;
    trashed?: boolean;
  };

  if (meta.trashed) {
    return NextResponse.json(
      {
        accessible: false,
        code: 'FILE_TRASHED',
        error: 'This file is currently in Google Drive Trash.',
      },
      { status: 410 }
    );
  }

  return NextResponse.json({
    accessible: true,
    file: {
      id: meta.id,
      name: meta.name,
      mimeType: meta.mimeType,
      size: Number(meta.size ?? 0),
      modifiedTime: meta.modifiedTime,
    },
  });
}
