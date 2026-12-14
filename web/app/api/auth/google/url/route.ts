import { NextResponse } from 'next/server';

function resolveAppOrigin(req: Request): string {
  const urlOrigin = new URL(req.url).origin;
  const fwdHost = req.headers.get('x-forwarded-host');
  const fwdProto = req.headers.get('x-forwarded-proto') || 'https';
  if (fwdHost && !fwdHost.includes('localhost')) {
    return `${fwdProto}://${fwdHost}`.replace(/\/+$/, '');
  }
  if (!urlOrigin.includes('localhost')) {
    return urlOrigin.replace(/\/+$/, '');
  }
  return (process.env.NEXT_PUBLIC_APP_URL || urlOrigin).replace(/\/+$/, '');
}

export async function GET(req: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const appUrl = resolveAppOrigin(req);
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') === 'login' ? 'login' : 'drive';

  if (!clientId) {
    return NextResponse.json(
      {
        configured: false,
        error: 'GOOGLE_CLIENT_ID is not configured on the server.',
      },
      { status: 501 }
    );
  }

  const redirectUri = `${appUrl}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope:
      'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file email profile',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'select_account consent',
    state: mode,
  });

  return NextResponse.json({
    configured: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  });
}
