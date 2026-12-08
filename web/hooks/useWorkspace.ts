'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  createGoogleAuthProvider,
  getFirebaseAuth,
  isFirebaseConfigured,
} from '@/lib/firebase';
import {
  clearClientDriveToken,
  getClientDriveToken,
  getDriveStatus,
  saveClientDriveToken,
} from '@/services/driveClient';
import {
  DEFAULT_WORKSPACE_ID,
  createEmptyWorkspace,
  createWorkspace,
  deleteWorkspace,
  ensureUserAndWorkspace,
  renameWorkspace,
  subscribeActiveWorkspaceId,
  subscribeConnectionState,
  subscribeWorkspace,
  subscribeWorkspacesList,
  switchWorkspace,
} from '@/services/syncService';
import { WorkspaceState, WorkspaceSummary } from '@/types/workspace';

let redirectResultPromise: Promise<import('firebase/auth').UserCredential | null> | null = null;

export function useWorkspace() {
  const configured = useMemo(() => isFirebaseConfigured(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(DEFAULT_WORKSPACE_ID);
  const [workspacesList, setWorkspacesList] = useState<WorkspaceSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceState>(createEmptyWorkspace);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const initializedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!configured) {
      setAuthLoading(false);
      setWorkspaceLoading(false);
      return;
    }

    const auth = getFirebaseAuth();

    // Complete popup-free server OAuth sign-in if #ft=<customToken> is present
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#ft=')) {
      const token = decodeURIComponent(window.location.hash.slice(4));
      window.history.replaceState(null, '', window.location.pathname);
      signInWithCustomToken(auth, token).catch((err) => {
        setAuthError(
          err instanceof Error ? err.message : 'Custom token sign-in failed.'
        );
      });
    }

    if (!redirectResultPromise) {
      redirectResultPromise = getRedirectResult(auth);
    }

    redirectResultPromise
      .then(async (result) => {
        if (!result) return;
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          saveClientDriveToken(credential.accessToken);
          setDriveConnected(true);
          setDriveEmail(result.user.email || null);
        }
        await ensureUserAndWorkspace(
          result.user,
          result.user.providerData[0]?.uid || result.user.uid
        );
      })
      .catch((err) => {
        const message =
          err instanceof Error ? err.message : 'Google redirect sign-in failed.';
        setAuthError(message);
      });

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);

      if (!nextUser) {
        initializedUidRef.current = null;
        setWorkspace(createEmptyWorkspace());
        setWorkspaceLoading(false);
        setDriveConnected(false);
        setDriveEmail(null);
        return;
      }

      const googleProvider = nextUser.providerData.find(
        (p) => p.providerId === 'google.com'
      );
      if (initializedUidRef.current !== nextUser.uid) {
        initializedUidRef.current = nextUser.uid;
        try {
          await ensureUserAndWorkspace(nextUser, googleProvider?.uid);
        } catch (err) {
          console.error('Failed to initialize workspace:', err);
        }
      }

      const status = await getDriveStatus(nextUser);
      setDriveConnected(status.connected || Boolean(getClientDriveToken()));
      setDriveEmail(status.email || googleProvider?.email || null);
    });

    return () => unsubAuth();
  }, [configured]);

  useEffect(() => {
    if (!configured || !user) return;
    const unsubActiveId = subscribeActiveWorkspaceId(user.uid, (wsId) => {
      setActiveWorkspaceId(wsId);
    });
    const unsubList = subscribeWorkspacesList(user.uid, (list) => {
      setWorkspacesList(list);
    });
    const unsubConn = subscribeConnectionState((connected) => {
      setIsOnline(connected);
    });
    return () => {
      unsubActiveId();
      unsubList();
      unsubConn();
    };
  }, [configured, user]);

  useEffect(() => {
    if (!configured || !user) return;
    setWorkspaceLoading(true);

    const unsubWs = subscribeWorkspace(
      user.uid,
      activeWorkspaceId,
      (nextState) => {
        setWorkspace(nextState);
        setWorkspaceLoading(false);
      },
      (err) => {
        console.error('Workspace subscription error:', err);
        setWorkspaceLoading(false);
      }
    );

    return () => {
      unsubWs();
    };
  }, [configured, user, activeWorkspaceId]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!configured) return;
      setAuthError(null);
      try {
        const auth = getFirebaseAuth();
        const result = await signInWithEmailAndPassword(auth, email.trim(), password);
        await ensureUserAndWorkspace(result.user);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Email sign-in failed.'
        );
      }
    },
    [configured]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      if (!configured) return;
      setAuthError(null);
      try {
        const auth = getFirebaseAuth();
        const result = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        if (displayName && displayName.trim()) {
          await updateProfile(result.user, { displayName: displayName.trim() });
        }
        await ensureUserAndWorkspace(result.user);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'auth/email-already-in-use') {
          setAuthError(
            'EMAIL_EXISTS: An account with this email already exists (e.g. from Google Sign-In). Use "Send Set-Password Email" below to add a password to your existing account, or sign in with Google.'
          );
          return;
        }
        setAuthError(
          err instanceof Error ? err.message : 'Account creation failed.'
        );
      }
    },
    [configured]
  );

  const resetPassword = useCallback(
    async (email: string) => {
      if (!configured) return false;
      setAuthError(null);
      try {
        const auth = getFirebaseAuth();
        await sendPasswordResetEmail(auth, email.trim());
        return true;
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Failed to send reset email.'
        );
        return false;
      }
    },
    [configured]
  );

  const signInWithGoogle = useCallback(async () => {
    if (!configured) return;
    setAuthError(null);
    try {
      const auth = getFirebaseAuth();
      const provider = createGoogleAuthProvider(true);
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        saveClientDriveToken(credential.accessToken);
        setDriveConnected(true);
        setDriveEmail(result.user.email || null);
      }
      await ensureUserAndWorkspace(
        result.user,
        result.user.providerData[0]?.uid || result.user.uid
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-blocked') {
        const urlRes = await fetch('/api/auth/google/url?mode=login');
        if (urlRes.ok) {
          const data = (await urlRes.json()) as { configured?: boolean; url?: string };
          if (data.configured && data.url) {
            window.location.href = data.url;
            return;
          }
        }
        setAuthError(
          'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
        );
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(message);
    }
  }, [configured]);

  const reconnectDrive = useCallback(async () => {
    if (!configured) return;
    setAuthError(null);
    clearClientDriveToken();
    try {
      // Prefer server-side OAuth code flow in 'drive' mode so switching Drive Gmail
      // does NOT overwrite the user's logged-in SYNCPDF account.
      const urlRes = await fetch('/api/auth/google/url?mode=drive');
      if (urlRes.ok) {
        const data = (await urlRes.json()) as { configured?: boolean; url?: string };
        if (data.configured && data.url) {
          window.location.href = data.url;
          return;
        }
      }
      const auth = getFirebaseAuth();
      const provider = createGoogleAuthProvider(true);
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        saveClientDriveToken(credential.accessToken);
        setDriveConnected(true);
        setDriveEmail(result.user.email || null);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-blocked') {
        const auth = getFirebaseAuth();
        const provider = createGoogleAuthProvider(true);
        setTimeout(() => {
          void signInWithRedirect(auth, provider);
        }, 0);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Failed to reconnect Google Drive.';
      setAuthError(message);
    }
  }, [configured]);

  const logout = useCallback(async () => {
    if (!configured) return;
    clearClientDriveToken();
    setDriveConnected(false);
    await signOut(getFirebaseAuth());
  }, [configured]);

  const orderedTabs = useMemo(() => {
    return Object.values(workspace.tabs).sort((a, b) => a.order - b.order);
  }, [workspace.tabs]);

  const documentsList = useMemo(() => {
    return Object.values(workspace.documents).sort((a, b) => b.addedAt - a.addedAt);
  }, [workspace.documents]);

  return {
    configured,
    user,
    authLoading,
    activeWorkspaceId,
    workspacesList,
    workspace,
    workspaceLoading,
    switchWorkspace: (wsId: string) =>
      user ? switchWorkspace(user.uid, wsId) : Promise.resolve(),
    createWorkspace: (name: string) =>
      user ? createWorkspace(user.uid, name) : Promise.resolve(DEFAULT_WORKSPACE_ID),
    renameWorkspace: (wsId: string, name: string) =>
      user ? renameWorkspace(user.uid, wsId, name) : Promise.resolve(),
    deleteWorkspace: (wsId: string, fallbackId: string) =>
      user ? deleteWorkspace(user.uid, wsId, fallbackId) : Promise.resolve(),
    orderedTabs,
    documentsList,
    isOnline,
    driveConnected,
    driveEmail,
    authError,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    signInWithGoogle,
    reconnectDrive,
    logout,
  };
}
