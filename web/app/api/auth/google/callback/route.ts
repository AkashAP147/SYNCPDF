import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { DRIVE_ACCESS_COOKIE, DRIVE_REFRESH_COOKIE } from '@/lib/drive-server';
import { getFirebaseAdminApp } from '@/lib/firebase-admin';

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
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');
  const state = searchParams.get('state') || 'drive';
  const appUrl = resolveAppOrigin(req);

  if (error || !code) {
    return NextResponse.redirect(
      `${appUrl}/?drive_error=${encodeURIComponent(error || 'access_denied')}`
    );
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
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  // Only mint a Firebase Custom Token when this OAuth flow was initiated for login.
  // When state === 'drive', keep the user's currently signed-in SYNCPDF account intact!
  let hashFragment = '';
  const adminApp = getFirebaseAdminApp();
  if (adminApp && state === 'login') {
    try {
      const userInfoRes = await fetch(
        'https://www.googleapis.com/oauth2/v3/userinfo',
        {
          headers: { Authorization: `Bearer ${data.access_token}` },
          cache: 'no-store',
        }
      );
      if (userInfoRes.ok) {
        const profile = (await userInfoRes.json()) as {
          email?: string;
          name?: string;
          picture?: string;
        };
        if (profile.email) {
          const adminAuth = adminApp.auth();
          let uid: string;
          try {
            const existing = await adminAuth.getUserByEmail(profile.email);
            uid = existing.uid;
          } catch {
            const created = await adminAuth.createUser({
              email: profile.email,
              displayName: profile.name || profile.email,
              photoURL: profile.picture,
              emailVerified: true,
            });
            uid = created.uid;
          }
          const customToken = await adminAuth.createCustomToken(uid);
          hashFragment = `#ft=${encodeURIComponent(customToken)}`;
          if (data.refresh_token) {
            await adminApp
              .database()
              .ref(`syncpdf/users/${uid}/connectedAccounts/googleDriveSecrets/refreshToken`)
              .set(data.refresh_token);
          }
        }
      }
    } catch (err) {
      console.error('Failed to mint Firebase custom token:', err);
    }
  }

  return NextResponse.redirect(`${appUrl}/?drive_connected=1${hashFragment}`);
}
