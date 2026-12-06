import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    new URL(req.url).origin;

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
    scope: 'https://www.googleapis.com/auth/drive.readonly email profile',
    access_type: 'offline',
    prompt: 'select_account consent',
    include_granted_scopes: 'true',
  });

  return NextResponse.json({
    configured: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  });
}
