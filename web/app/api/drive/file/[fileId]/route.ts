import { NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { resolveDriveAccessToken } from '@/lib/drive-server';

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const accessToken = await resolveDriveAccessToken(req, user.uid);
  if (!accessToken) {
    return NextResponse.json(
      { error: 'Google Drive authorization expired.', code: 'DRIVE_AUTH_REQUIRED' },
      { status: 401 }
    );
  }

  const { fileId } = await context.params;
  const rangeHeader = req.headers.get('range');
  const upstreamHeaders: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (rangeHeader) {
    upstreamHeaders.Range = rangeHeader;
  }

  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: upstreamHeaders,
      cache: 'no-store',
    }
  );

  if (!driveRes.ok && driveRes.status !== 206) {
    return NextResponse.json(
      { error: `Unable to stream Drive file (${driveRes.status})` },
      { status: driveRes.status }
    );
  }

  const responseHeaders = new Headers();
  responseHeaders.set('Content-Type', driveRes.headers.get('content-type') || 'application/pdf');
  responseHeaders.set('Accept-Ranges', 'bytes');
  responseHeaders.set('Cache-Control', 'private, max-age=300');

  const contentLength = driveRes.headers.get('content-length');
  if (contentLength) {
    responseHeaders.set('Content-Length', contentLength);
  }
  const contentRange = driveRes.headers.get('content-range');
  if (contentRange) {
    responseHeaders.set('Content-Range', contentRange);
  }

  const { searchParams } = new URL(req.url);
  const download = searchParams.get('download') === '1';
  if (download) {
    responseHeaders.set('Content-Disposition', 'attachment; filename="document.pdf"');
  }

  return new NextResponse(driveRes.body, {
    status: driveRes.status,
    headers: responseHeaders,
  });
}
