import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';

admin.initializeApp();

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

/**
 * Exchanges a Google OAuth2 authorization code for access + refresh tokens
 * and stores the refresh token securely in Realtime Database under the user's
 * private server-managed node. Never returns the refresh token to the client.
 */
export const exchangeDriveAuthCode = onCall(
  { secrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }

    const { code, redirectUri } = request.data as {
      code?: string;
      redirectUri?: string;
    };

    if (!code || !redirectUri) {
      throw new HttpsError('invalid-argument', 'code and redirectUri are required.');
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new HttpsError('failed-precondition', 'Google OAuth server secrets not configured.');
    }

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      throw new HttpsError(
        'internal',
        data.error_description || data.error || 'Failed to exchange authorization code.'
      );
    }

    const uid = request.auth.uid;
    const now = Date.now();
    const db = admin.database();

    if (data.refresh_token) {
      await db.ref(`syncpdf/users/${uid}/connectedAccounts/googleDriveSecrets`).set({
        refreshToken: data.refresh_token,
        updatedAt: now,
      });
    }

    await db.ref(`syncpdf/users/${uid}/connectedAccounts/googleDrive`).update({
      connected: true,
      updatedAt: now,
    });

    return {
      accessToken: data.access_token,
      expiresAt: now + (data.expires_in ?? 3600) * 1000,
    };
  }
);

/**
 * Refreshes the user's Google Drive access token using the stored refresh token.
 */
export const refreshDriveAccessToken = onCall(
  { secrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new HttpsError('failed-precondition', 'Google OAuth server secrets not configured.');
    }

    const uid = request.auth.uid;
    const snap = await admin
      .database()
      .ref(`syncpdf/users/${uid}/connectedAccounts/googleDriveSecrets/refreshToken`)
      .get();

    const refreshToken = snap.val() as string | null;
    if (!refreshToken) {
      throw new HttpsError(
        'failed-precondition',
        'No stored Google Drive refresh token. Please reconnect Google Drive.'
      );
    }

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

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      throw new HttpsError(
        'unauthenticated',
        data.error_description || data.error || 'Drive token refresh failed. Please reconnect.'
      );
    }

    return {
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
  }
);
