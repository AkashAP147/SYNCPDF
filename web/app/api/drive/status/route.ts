import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getFirebaseAdminApp, verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { DRIVE_REFRESH_COOKIE, resolveDriveAccessToken } from '@/lib/drive-server';

export async function GET(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!user) {
    return NextResponse.json({ connected: false, email: null }, { status: 401 });
  }

  // Persist server refresh cookie into RTDB for this user so Drive stays connected across sessions
  const cookieStore = await cookies();
  const refreshCookie = cookieStore.get(DRIVE_REFRESH_COOKIE)?.value;
  if (refreshCookie) {
    const adminApp = getFirebaseAdminApp();
    if (adminApp) {
      void adminApp
        .database()
        .ref(`syncpdf/users/${user.uid}/connectedAccounts/googleDriveSecrets/refreshToken`)
        .set(refreshCookie)
        .catch(() => {});
    }
  }

  const accessToken = await resolveDriveAccessToken(req, user.uid);
  if (!accessToken) {
    return NextResponse.json({ connected: false, email: null });
  }

  try {
    const aboutRes = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,photoLink)',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      }
    );

    if (!aboutRes.ok) {
      return NextResponse.json({ connected: false, email: null });
    }

    const data = (await aboutRes.json()) as {
      user?: {
        emailAddress?: string;
        displayName?: string;
        photoLink?: string;
      };
    };

    return NextResponse.json({
      connected: true,
      email: data.user?.emailAddress || user.email || null,
      displayName: data.user?.displayName || null,
    });
  } catch {
    return NextResponse.json({ connected: false, email: null });
  }
}
