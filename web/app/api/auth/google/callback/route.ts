import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { DRIVE_ACCESS_COOKIE, DRIVE_REFRESH_COOKIE } from '@/lib/drive-server';

export async function GET(req: Request) {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || origin;

  if (error || !code) {
    return NextResponse.redirect(`${appUrl}/?drive_error=${encodeURIComponent(error || 'access_denied')}`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(`${appUrl}/?drive_error=server_not_configured`);
  }

  const redirectUri = `${appUrl}/api/auth/google/callback`;
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };

  if (!tokenRes.ok || !data.access_token) {
    return NextResponse.redirect(
      `${appUrl}/?drive_error=${encodeURIComponent(data.error || 'token_exchange_failed')}`
    );
  }

  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === 'production';

  cookieStore.set(DRIVE_ACCESS_COOKIE, data.access_token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: data.expires_in ?? 3500,
  });

  if (data.refresh_token) {
    cookieStore.set(DRIVE_REFRESH_COOKIE, data.refresh_token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
  }

  return NextResponse.redirect(`${appUrl}/?drive_connected=1`);
}
