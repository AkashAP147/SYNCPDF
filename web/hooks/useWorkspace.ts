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
  setLiveSyncEnabled,
  subscribeActiveWorkspaceId,
  subscribeConnectionState,
  subscribeLiveSync,
  subscribeWorkspace,
  subscribeWorkspacesList,
  switchWorkspace,
} from '@/services/syncService';
import { WorkspaceState, WorkspaceSummary } from '@/types/workspace';

let redirectResultPromise: Promise<import('firebase/auth').UserCredential | null> | null = null;

export interface OfflineUserSnapshot {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export function useWorkspace() {
  const configured = useMemo(() => isFirebaseConfigured(), []);
  const [user, setUser] = useState<User | null>(null);
  const [offlineUser, setOfflineUser] = useState<OfflineUserSnapshot | null>(
    null
  );
  const [authLoading, setAuthLoading] = useState(true);
  const [liveFollow, setLiveFollow] = useState<boolean>(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => {
    if (typeof window === 'undefined') return DEFAULT_WORKSPACE_ID;
    return (
      window.localStorage.getItem('syncpdf_active_workspace_id') ||
      DEFAULT_WORKSPACE_ID
    );
  });
  const [workspacesList, setWorkspacesList] = useState<WorkspaceSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceState>(createEmptyWorkspace);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const lastLocalActionAtRef = useRef<number>(0);
  const initialSnapshotLoadedRef = useRef<boolean>(false);

  const markLocalAction = useCallback(() => {
    lastLocalActionAtRef.current = Date.now();
  }, []);

  const toggleLiveFollow = useCallback(() => {
    setLiveFollow((prev) => {
      const next = !prev;
      if (user) {
        void setLiveSyncEnabled(user.uid, next);
      }
      return next;
    });
  }, [user]);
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

    // Hydrate cached user & workspace immediately so offline or slow connections render at once
    if (typeof window !== 'undefined') {
      try {
        const rawUser = window.localStorage.getItem('syncpdf_cached_user');
        if (rawUser) {
          const parsed = JSON.parse(rawUser) as OfflineUserSnapshot;
          setOfflineUser(parsed);
          setAuthLoading(false);
          if (!navigator.onLine) {
            setIsOnline(false);
          }
        }
      } catch {
        // Ignore corrupt cache
      }
    }

    const auth = getFirebaseAuth();

    // Complete popup-free server OAuth sign-in / Drive reconnect
    if (typeof window !== 'undefined') {
      if (window.location.search.includes('drive_connected=1')) {
        clearClientDriveToken();
      }
      if (window.location.hash.startsWith('#ft=')) {
        const token = decodeURIComponent(window.location.hash.slice(4));
        window.history.replaceState(null, '', window.location.pathname);
        signInWithCustomToken(auth, token).catch((err) => {
          setAuthError(
            err instanceof Error ? err.message : 'Custom token sign-in failed.'
          );
        });
      } else if (window.location.search.includes('drive_connected=1')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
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
        setOfflineUser(null);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem('syncpdf_cached_user');
        }
        setWorkspace(createEmptyWorkspace());
        setWorkspaceLoading(false);
        setDriveConnected(false);
        setDriveEmail(null);
        return;
      }

      const snapUser: OfflineUserSnapshot = {
        uid: nextUser.uid,
        displayName: nextUser.displayName,
        email: nextUser.email,
        photoURL: nextUser.photoURL,
      };
      setOfflineUser(snapUser);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            'syncpdf_cached_user',
            JSON.stringify(snapUser)
          );
        } catch {
          // Ignore quota errors
        }
      }

      const googleProvider = nextUser.providerData.find(
        (p) => p.providerId === 'google.com'
      );
      if (
        initializedUidRef.current !== nextUser.uid &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        initializedUidRef.current = nextUser.uid;
        void ensureUserAndWorkspace(nextUser, googleProvider?.uid).catch(
          (err) => {
            console.error('Failed to initialize workspace:', err);
          }
        );
      }

      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const status = await getDriveStatus(nextUser);
          setDriveConnected(status.connected || Boolean(getClientDriveToken()));
          setDriveEmail(status.email || googleProvider?.email || null);
        } catch {
          setDriveConnected(Boolean(getClientDriveToken()));
        }
      }
    });

    return () => unsubAuth();
  }, [configured]);

  const activeUid = user?.uid ?? offlineUser?.uid ?? null;

  useEffect(() => {
    if (!configured || !activeUid) return;

    // Hydrate cached workspaces list immediately for offline support
    if (typeof window !== 'undefined') {
      try {
        const cachedList = window.localStorage.getItem(
          `syncpdf_cache_ws_list_${activeUid}`
        );
        if (cachedList) {
          setWorkspacesList(JSON.parse(cachedList) as WorkspaceSummary[]);
        }
      } catch {
        // Ignore corrupt cache
      }
    }

    const onBrowserOffline = () => setIsOnline(false);
    const onBrowserOnline = () => setIsOnline(true);
    window.addEventListener('offline', onBrowserOffline);
    window.addEventListener('online', onBrowserOnline);

    const unsubLive = subscribeLiveSync(activeUid, (enabled) => {
      setLiveFollow(enabled);
    });
    const unsubActiveId = liveFollow
      ? subscribeActiveWorkspaceId(activeUid, (wsId) => {
          setActiveWorkspaceId(wsId);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('syncpdf_active_workspace_id', wsId);
          }
        })
      : () => {};
    const unsubList = subscribeWorkspacesList(activeUid, (list) => {
      setWorkspacesList(list);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            `syncpdf_cache_ws_list_${activeUid}`,
            JSON.stringify(list)
          );
        } catch {
          // Ignore quota errors
        }
      }
    });
    const unsubConn = subscribeConnectionState((connected) => {
      setIsOnline(connected && navigator.onLine);
    });
    return () => {
      window.removeEventListener('offline', onBrowserOffline);
      window.removeEventListener('online', onBrowserOnline);
      unsubLive();
      unsubActiveId();
      unsubList();
      unsubConn();
    };
  }, [configured, activeUid, liveFollow]);

  useEffect(() => {
    if (!configured || !activeUid) return;
    setWorkspaceLoading(true);
    initialSnapshotLoadedRef.current = false;

    // Hydrate cached workspace immediately so offline/slow connections render at once
    const cacheKey = `syncpdf_cache_ws_${activeUid}_${activeWorkspaceId}`;
    if (typeof window !== 'undefined') {
      try {
        const cachedWs = window.localStorage.getItem(cacheKey);
        if (cachedWs) {
          setWorkspace(JSON.parse(cachedWs) as WorkspaceState);
          setWorkspaceLoading(false);
        }
      } catch {
        // Ignore corrupt cache
      }
    }

    const unsubWs = subscribeWorkspace(
      activeUid,
      activeWorkspaceId,
      (nextState) => {
        const isInitial = !initialSnapshotLoadedRef.current;
        const isRecentLocal = Date.now() - lastLocalActionAtRef.current < 2000;
        if (isInitial || liveFollow || isRecentLocal) {
          initialSnapshotLoadedRef.current = true;
          setWorkspace(nextState);
          if (typeof window !== 'undefined') {
            try {
              window.localStorage.setItem(cacheKey, JSON.stringify(nextState));
            } catch {
              // Ignore quota errors
            }
          }
        }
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
  }, [configured, activeUid, activeWorkspaceId, liveFollow]);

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
    return Object.values(workspace.documents).sort((a, b) => {
      const oa = a.order ?? Number.MAX_SAFE_INTEGER;
      const ob = b.order ?? Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return b.addedAt - a.addedAt;
    });
  }, [workspace.documents]);

  const effectiveUser =
    user ??
    (offlineUser
      ? ({
          uid: offlineUser.uid,
          displayName: offlineUser.displayName,
          email: offlineUser.email,
          photoURL: offlineUser.photoURL,
          providerData: [],
        } as unknown as User)
      : null);

  const openTabOptimistic = useCallback(
    (documentId: string) => {
      markLocalAction();
      const uid = user?.uid ?? offlineUser?.uid;
      if (!uid) return;
      const now = Date.now();
      const snapshotTabs = workspace.tabs;
      setWorkspace((prev) => {
        const nextTabs = { ...prev.tabs };
        const existing = Object.values(nextTabs).find(
          (t) => t.documentId === documentId
        );
        if (existing) {
          nextTabs[existing.id] = {
            ...existing,
            lastOpenedAt: now,
            updatedAt: now,
          };
        } else {
          const maxOrder = Object.values(nextTabs).reduce(
            (m, t) => Math.max(m, t.order),
            -1
          );
          const tabId = `tab_${documentId}`;
          nextTabs[tabId] = {
            id: tabId,
            documentId,
            order: maxOrder + 1,
            lastOpenedAt: now,
            updatedAt: now,
            updatedByDeviceId: '',
          };
        }
        const nextState: WorkspaceState = {
          ...prev,
          tabs: nextTabs,
          activeDocumentId: documentId,
          activeDocumentUpdatedAt: now,
        };
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(
              `syncpdf_cache_ws_${uid}_${activeWorkspaceId}`,
              JSON.stringify(nextState)
            );
          } catch {
            // Ignore quota errors
          }
        }
        return nextState;
      });
      void import('@/services/syncService')
        .then(({ openDocumentTab }) =>
          openDocumentTab(uid, activeWorkspaceId, documentId, snapshotTabs)
        )
        .catch(() => {});
    },
    [activeWorkspaceId, markLocalAction, offlineUser?.uid, user?.uid, workspace.tabs]
  );

  return {
    configured,
    user: effectiveUser,
    authLoading,
    liveFollow,
    toggleLiveFollow,
    markLocalAction,
    openTabOptimistic,
    activeWorkspaceId,
    workspacesList,
    workspace,
    workspaceLoading,
    switchWorkspace: async (wsId: string) => {
      markLocalAction();
      setActiveWorkspaceId(wsId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('syncpdf_active_workspace_id', wsId);
      }
      if (user && liveFollow) {
        await switchWorkspace(user.uid, wsId);
      }
    },
    createWorkspace: async (name: string) => {
      markLocalAction();
      if (!user) return DEFAULT_WORKSPACE_ID;
      const id = await createWorkspace(user.uid, name);
      setActiveWorkspaceId(id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('syncpdf_active_workspace_id', id);
      }
      return id;
    },
    renameWorkspace: async (wsId: string, name: string) => {
      markLocalAction();
      if (user) await renameWorkspace(user.uid, wsId, name);
    },
    deleteWorkspace: async (wsId: string, fallbackId: string) => {
      markLocalAction();
      setActiveWorkspaceId(fallbackId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('syncpdf_active_workspace_id', fallbackId);
      }
      if (user) await deleteWorkspace(user.uid, wsId, fallbackId);
    },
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
