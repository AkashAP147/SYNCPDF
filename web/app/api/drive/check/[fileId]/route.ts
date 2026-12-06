import { NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { resolveDriveAccessToken } from '@/lib/drive-server';

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json({ accessible: false, error: 'Unauthorized' }, { status: 401 });
  }

  const accessToken = await resolveDriveAccessToken(req, user.uid);
  if (!accessToken) {
    return NextResponse.json(
      { accessible: false, code: 'DRIVE_AUTH_REQUIRED', error: 'Drive authorization required.' },
      { status: 401 }
    );
  }

  const { fileId } = await context.params;
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,trashed&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    }
  );

  if (driveRes.status === 404) {
    return NextResponse.json(
      { accessible: false, code: 'FILE_NOT_FOUND', error: 'File was deleted or moved from Google Drive.' },
      { status: 404 }
    );
  }
  if (driveRes.status === 401) {
    return NextResponse.json(
      { accessible: false, code: 'DRIVE_AUTH_REQUIRED', error: 'Google Drive session expired.' },
      { status: 401 }
    );
  }
  if (driveRes.status === 403) {
    let reason = '';
    let detail = 'Access to this Drive file was revoked or missing Drive permission.';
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
      { accessible: false, code: 'FILE_TRASHED', error: 'This file is currently in Google Drive Trash.' },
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
