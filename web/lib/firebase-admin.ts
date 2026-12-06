import * as admin from 'firebase-admin';

function parseServiceAccount(): admin.ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as admin.ServiceAccount;
  } catch {
    return null;
  }
}

export function getFirebaseAdminApp(): admin.app.App | null {
  if (admin.apps.length > 0) {
    return admin.apps[0]!;
  }
  const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
  const serviceAccount = parseServiceAccount();
  if (serviceAccount && databaseURL) {
    return admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      databaseURL,
    });
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS && databaseURL) {
    return admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      databaseURL,
    });
  }
  return null;
}

export async function verifyFirebaseIdToken(
  authHeader: string | null
): Promise<{ uid: string; email?: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  const app = getFirebaseAdminApp();
  if (app) {
    try {
      const decoded = await app.auth().verifyIdToken(idToken);
      return { uid: decoded.uid, email: decoded.email };
    } catch {
      return null;
    }
  }

  // Fallback when Admin SDK service account is not configured locally:
  // verify the Firebase ID token via Google's Identity Toolkit lookup endpoint.
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId: string; email?: string }>;
    };
    const user = data.users?.[0];
    if (!user) return null;
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}
