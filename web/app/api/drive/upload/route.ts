import { NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import {
  refreshDriveAccessTokenForUser,
  resolveDriveAccessToken,
} from '@/lib/drive-server';

/**
 * Uploads a PDF file from the user's device directly to their Google Drive
 * inside the chosen parent folder, returning DriveFileItem metadata.
 */
export async function POST(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const accessToken = await resolveDriveAccessToken(req, user.uid);
  if (!accessToken) {
    return NextResponse.json(
      {
        error: 'Google Drive authorization expired or not connected.',
        code: 'DRIVE_AUTH_REQUIRED',
      },
      { status: 401 }
    );
  }

  const contentType = req.headers.get('content-type') || '';

  // Support creating a new Google Drive folder via JSON body
  if (contentType.includes('application/json')) {
    const body = (await req.json()) as {
      action?: string;
      name?: string;
      parentId?: string;
    };
    if (body.action === 'createFolder' && body.name?.trim()) {
      const folderRes = await fetch(
        'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime&supportsAllDrives=true',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: body.name.trim(),
            mimeType: 'application/vnd.google-apps.folder',
            parents: body.parentId && body.parentId !== 'root' ? [body.parentId] : undefined,
          }),
        }
      );
      if (!folderRes.ok) {
        const errText = await folderRes.text();
        return NextResponse.json(
          { error: `Failed to create Drive folder (${folderRes.status}): ${errText}` },
          { status: folderRes.status }
        );
      }
      const folder = await folderRes.json();
      return NextResponse.json({ folder });
    }
    return NextResponse.json({ error: 'Invalid JSON request' }, { status: 400 });
  }

  // Multipart form upload of PDF file
  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  const parentId = (formData.get('parentId') as string | null) || 'root';

  if (!file) {
    return NextResponse.json({ error: 'No file provided.' }, { status: 400 });
  }

  const metadata = {
    name: file.name || 'document.pdf',
    mimeType: file.type || 'application/pdf',
    ...(parentId && parentId !== 'root' ? { parents: [parentId] } : {}),
  };

  const boundary = `syncpdf_boundary_${Date.now()}`;
  const fileBuffer = Buffer.from(await file.arrayBuffer());

  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`,
    'utf8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const multipartBody = Buffer.concat([preamble, fileBuffer, epilogue]);

  const sendUpload = (token: string) =>
    fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,iconLink,webViewLink&supportsAllDrives=true',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(multipartBody.byteLength),
        },
        body: multipartBody,
      }
    );

  let driveRes = await sendUpload(accessToken);

  // If the cached access token expired or lacked scope, refresh silently and retry once
  if (driveRes.status === 401 || driveRes.status === 403) {
    const refreshedToken = await refreshDriveAccessTokenForUser(user.uid);
    if (refreshedToken && refreshedToken !== accessToken) {
      driveRes = await sendUpload(refreshedToken);
    }
  }

  if (driveRes.status === 401 || driveRes.status === 403) {
    const errText = await driveRes.text();
    return NextResponse.json(
      {
        error:
          'Missing Google Drive upload permission. Please reconnect Google Drive and allow file upload.',
        code: 'DRIVE_AUTH_REQUIRED',
        detail: errText,
      },
      { status: driveRes.status }
    );
  }

  if (!driveRes.ok) {
    const errText = await driveRes.text();
    return NextResponse.json(
      { error: `Google Drive upload failed (${driveRes.status}): ${errText}` },
      { status: driveRes.status }
    );
  }

  const uploaded = (await driveRes.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime: string;
    iconLink?: string;
    webViewLink?: string;
  };

  return NextResponse.json({
    file: {
      id: uploaded.id,
      name: uploaded.name,
      mimeType: uploaded.mimeType,
      size: Number(uploaded.size ?? file.size ?? 0),
      modifiedTime: uploaded.modifiedTime || new Date().toISOString(),
      iconLink: uploaded.iconLink,
      webViewLink: uploaded.webViewLink,
    },
  });
}
