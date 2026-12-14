import { cookies } from 'next/headers';
import { getFirebaseAdminApp } from './firebase-admin';

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const DRIVE_REFRESH_COOKIE = 'syncpdf_drive_rt';
export const DRIVE_ACCESS_COOKIE = 'syncpdf_drive_at';

export async function refreshAccessTokenWithRefreshToken(refreshToken: string): Promise<{
  accessToken: string;
  expiresIn: number;
} | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
  });

  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) return null;

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 3600,
  };
}

/**
 * Forces a refresh using the stored Google Drive refresh token (cookie or RTDB)
 * and updates DRIVE_ACCESS_COOKIE when possible.
 */
export async function refreshDriveAccessTokenForUser(
  uid: string
): Promise<string | null> {
  const cookieStore = await cookies();
  let refreshToken = cookieStore.get(DRIVE_REFRESH_COOKIE)?.value ?? null;
  if (!refreshToken) {
    const adminApp = getFirebaseAdminApp();
    if (adminApp) {
      try {
        const snap = await adminApp
          .database()
          .ref(`syncpdf/users/${uid}/connectedAccounts/googleDriveSecrets/refreshToken`)
          .get();
        refreshToken = snap.val() as string | null;
      } catch {
        refreshToken = null;
      }
    }
  }

  if (!refreshToken) return null;

  const refreshed = await refreshAccessTokenWithRefreshToken(refreshToken);
  if (!refreshed?.accessToken) return null;

  try {
    const isProd = process.env.NODE_ENV === 'production';
    cookieStore.set(DRIVE_ACCESS_COOKIE, refreshed.accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: Math.max(60, refreshed.expiresIn - 60),
    });
  } catch {
    // Ignore cookie mutation errors in read-only contexts
  }

  return refreshed.accessToken;
}

/**
 * Resolves a valid Google Drive OAuth access token for the current request.
 * Priority:
 * 1. Explicit X-Drive-Token header (fresh client OAuth token from GoogleAuthProvider)
 * 2. HTTP-only DRIVE_ACCESS_COOKIE
 * 3. Refresh via HTTP-only DRIVE_REFRESH_COOKIE or Firebase Admin RTDB secret
 */
export async function resolveDriveAccessToken(
  req: Request,
  uid: string
): Promise<string | null> {
  const headerToken = req.headers.get('x-drive-token');
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }

  const cookieStore = await cookies();
  const accessCookie = cookieStore.get(DRIVE_ACCESS_COOKIE)?.value;
  if (accessCookie) {
    return accessCookie;
  }

  return refreshDriveAccessTokenForUser(uid);
}
