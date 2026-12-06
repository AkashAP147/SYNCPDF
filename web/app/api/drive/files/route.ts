import { NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { resolveDriveAccessToken } from '@/lib/drive-server';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export async function GET(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const accessToken = await resolveDriveAccessToken(req, user.uid);
  if (!accessToken) {
    return NextResponse.json(
      { error: 'Google Drive authorization expired or not connected.', code: 'DRIVE_AUTH_REQUIRED' },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const queryText = (searchParams.get('q') || '').trim();
  const folderId = (searchParams.get('folderId') || 'root').trim();
  const pageToken = searchParams.get('pageToken') || '';

  const qParts = [
    'trashed = false',
    `(mimeType = '${FOLDER_MIME}' or mimeType = 'application/pdf')`,
  ];

  if (queryText) {
    const escaped = queryText.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  } else {
    const safeFolderId = folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`'${safeFolderId}' in parents`);
  }

  const driveParams = new URLSearchParams({
    q: qParts.join(' and '),
    fields:
      'nextPageToken, files(id, name, mimeType, size, modifiedTime, iconLink, webViewLink, parents)',
    orderBy: 'folder,name',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  if (pageToken) {
    driveParams.set('pageToken', pageToken);
  }

  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?${driveParams.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
    }
  );

  if (driveRes.status === 401 || driveRes.status === 403) {
    return NextResponse.json(
      { error: 'Google Drive permission expired or revoked.', code: 'DRIVE_AUTH_REQUIRED' },
      { status: 401 }
    );
  }

  if (!driveRes.ok) {
    const errText = await driveRes.text();
    return NextResponse.json(
      { error: `Google Drive API error (${driveRes.status}): ${errText}` },
      { status: driveRes.status }
    );
  }

  const data = (await driveRes.json()) as {
    nextPageToken?: string;
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime: string;
      iconLink?: string;
      webViewLink?: string;
    }>;
  };

  return NextResponse.json({
    nextPageToken: data.nextPageToken ?? null,
    files: (data.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      size: Number(f.size ?? 0),
      modifiedTime: f.modifiedTime,
      iconLink: f.iconLink,
      webViewLink: f.webViewLink,
    })),
  });
}
