import {
  ref,
  onValue,
  set,
  update,
  remove,
  get,
  DatabaseReference,
} from 'firebase/database';
import { User } from 'firebase/auth';
import { getFirebaseDb } from '@/lib/firebase';
import { getDeviceId } from '@/lib/device';
import {
  Annotation,
  Bookmark,
  DriveFileItem,
  ReadingProgress,
  WorkspaceDocument,
  WorkspaceSettings,
  WorkspaceState,
  WorkspaceTab,
} from '@/types/workspace';

export const DEFAULT_WORKSPACE_ID = 'default';
const SYNCPDF_ROOT = 'syncpdf/users';

function workspaceRef(uid: string, path = ''): DatabaseReference {
  const db = getFirebaseDb();
  const suffix = path ? `/${path}` : '';
  return ref(db, `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}${suffix}`);
}

export function createEmptyWorkspace(): WorkspaceState {
  return {
    name: 'My Workspace',
    documents: {},
    tabs: {},
    activeDocumentId: null,
    activeDocumentUpdatedAt: 0,
    activeDocumentDeviceId: '',
    readingProgress: {},
    bookmarks: {},
    annotations: {},
    settings: {
      theme: 'system',
      defaultZoom: 1.15,
      updatedAt: 0,
    },
  };
}

export async function ensureUserAndWorkspace(
  user: User,
  googleAccountId?: string
): Promise<void> {
  const db = getFirebaseDb();
  const now = Date.now();
  const profileRef = ref(db, `${SYNCPDF_ROOT}/${user.uid}/profile`);
  await update(profileRef, {
    displayName: user.displayName || 'SYNCPDF User',
    email: user.email || '',
    photoURL: user.photoURL || '',
    lastActiveAt: now,
  });

  if (googleAccountId) {
    await update(ref(db, `${SYNCPDF_ROOT}/${user.uid}/connectedAccounts/googleDrive`), {
      connected: true,
      email: user.email || '',
      googleAccountId,
      updatedAt: now,
    });
  }

  const wsNameRef = workspaceRef(user.uid, 'name');
  const snap = await get(wsNameRef);
  if (!snap.exists()) {
    await set(workspaceRef(user.uid), {
      name: 'My Workspace',
      activeDocumentId: null,
      activeDocumentUpdatedAt: now,
      activeDocumentDeviceId: getDeviceId(),
      settings: {
        theme: 'system',
        defaultZoom: 1.15,
        updatedAt: now,
      },
    });
  }
}

export function subscribeWorkspace(
  uid: string,
  onData: (state: WorkspaceState) => void,
  onError?: (err: Error) => void
): () => void {
  const wsRef = workspaceRef(uid);
  return onValue(
    wsRef,
    (snapshot) => {
      const val = snapshot.val() as Partial<WorkspaceState> | null;
      if (!val) {
        onData(createEmptyWorkspace());
        return;
      }
      onData({
        name: val.name || 'My Workspace',
        documents: val.documents || {},
        tabs: val.tabs || {},
        activeDocumentId: val.activeDocumentId ?? null,
        activeDocumentUpdatedAt: val.activeDocumentUpdatedAt ?? 0,
        activeDocumentDeviceId: val.activeDocumentDeviceId ?? '',
        readingProgress: val.readingProgress || {},
        bookmarks: val.bookmarks || {},
        annotations: val.annotations || {},
        settings: val.settings || {
          theme: 'system',
          defaultZoom: 1.15,
          updatedAt: 0,
        },
      });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeConnectionState(
  onStatus: (connected: boolean) => void
): () => void {
  const db = getFirebaseDb();
  const connRef = ref(db, '.info/connected');
  return onValue(connRef, (snap) => {
    onStatus(Boolean(snap.val()));
  });
}

export async function addDocumentToWorkspace(
  uid: string,
  driveFile: DriveFileItem,
  googleAccountId: string,
  existingDocs: Record<string, WorkspaceDocument>
): Promise<WorkspaceDocument> {
  const existing = Object.values(existingDocs).find(
    (d) => d.driveFileId === driveFile.id
  );
  if (existing) {
    return existing;
  }

  const now = Date.now();
  const docId = `doc_${driveFile.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const doc: WorkspaceDocument = {
    id: docId,
    driveFileId: driveFile.id,
    googleAccountId,
    name: driveFile.name,
    mimeType: driveFile.mimeType || 'application/pdf',
    size: driveFile.size || 0,
    modifiedTime: driveFile.modifiedTime || new Date(now).toISOString(),
    addedAt: now,
    addedByDeviceId: getDeviceId(),
  };

  await set(workspaceRef(uid, `documents/${docId}`), doc);
  return doc;
}

/**
 * Removes a document and its workspace tabs/progress/annotations from SYNCPDF.
 * Never deletes or modifies the original file in Google Drive.
 */
export async function removeDocumentFromWorkspace(
  uid: string,
  documentId: string,
  state: WorkspaceState
): Promise<void> {
  const db = getFirebaseDb();
  const updates: Record<string, unknown> = {};
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}`;

  updates[`${base}/documents/${documentId}`] = null;
  updates[`${base}/readingProgress/${documentId}`] = null;

  for (const [tabId, tab] of Object.entries(state.tabs)) {
    if (tab.documentId === documentId) {
      updates[`${base}/tabs/${tabId}`] = null;
    }
  }

  for (const [bmId, bm] of Object.entries(state.bookmarks)) {
    if (bm.documentId === documentId) {
      updates[`${base}/bookmarks/${bmId}`] = null;
    }
  }

  for (const [annId, ann] of Object.entries(state.annotations)) {
    if (ann.documentId === documentId) {
      updates[`${base}/annotations/${annId}`] = null;
    }
  }

  if (state.activeDocumentId === documentId) {
    const remainingTabs = Object.values(state.tabs)
      .filter((t) => t.documentId !== documentId)
      .sort((a, b) => a.order - b.order);
    updates[`${base}/activeDocumentId`] = remainingTabs[0]?.documentId ?? null;
    updates[`${base}/activeDocumentUpdatedAt`] = Date.now();
    updates[`${base}/activeDocumentDeviceId`] = getDeviceId();
  }

  await update(ref(db), updates);
}

export async function openDocumentTab(
  uid: string,
  documentId: string,
  existingTabs: Record<string, WorkspaceTab>
): Promise<void> {
  const now = Date.now();
  const deviceId = getDeviceId();
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}`;

  const existingTab = Object.values(existingTabs).find(
    (t) => t.documentId === documentId
  );

  const updates: Record<string, unknown> = {
    [`${base}/activeDocumentId`]: documentId,
    [`${base}/activeDocumentUpdatedAt`]: now,
    [`${base}/activeDocumentDeviceId`]: deviceId,
  };

  if (existingTab) {
    updates[`${base}/tabs/${existingTab.id}/lastOpenedAt`] = now;
    updates[`${base}/tabs/${existingTab.id}/updatedAt`] = now;
    updates[`${base}/tabs/${existingTab.id}/updatedByDeviceId`] = deviceId;
  } else {
    const maxOrder = Object.values(existingTabs).reduce(
      (max, t) => Math.max(max, t.order),
      -1
    );
    const tabId = `tab_${documentId}`;
    const newTab: WorkspaceTab = {
      id: tabId,
      documentId,
      order: maxOrder + 1,
      lastOpenedAt: now,
      updatedAt: now,
      updatedByDeviceId: deviceId,
    };
    updates[`${base}/tabs/${tabId}`] = newTab;
  }

  await update(ref(db), updates);
}

export async function closeTab(
  uid: string,
  tabId: string,
  existingTabs: Record<string, WorkspaceTab>,
  currentActiveDocumentId: string | null
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}`;
  const closing = existingTabs[tabId];
  if (!closing) return;

  const remaining = Object.values(existingTabs)
    .filter((t) => t.id !== tabId)
    .sort((a, b) => a.order - b.order);

  const now = Date.now();
  const deviceId = getDeviceId();
  const updates: Record<string, unknown> = {
    [`${base}/tabs/${tabId}`]: null,
  };

  remaining.forEach((tab, index) => {
    if (tab.order !== index) {
      updates[`${base}/tabs/${tab.id}/order`] = index;
      updates[`${base}/tabs/${tab.id}/updatedAt`] = now;
      updates[`${base}/tabs/${tab.id}/updatedByDeviceId`] = deviceId;
    }
  });

  if (currentActiveDocumentId === closing.documentId) {
    updates[`${base}/activeDocumentId`] = remaining[0]?.documentId ?? null;
    updates[`${base}/activeDocumentUpdatedAt`] = now;
    updates[`${base}/activeDocumentDeviceId`] = deviceId;
  }

  await update(ref(db), updates);
}

export async function reorderTabs(
  uid: string,
  orderedTabIds: string[]
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}`;
  const now = Date.now();
  const deviceId = getDeviceId();

  const updates: Record<string, unknown> = {};
  orderedTabIds.forEach((tabId, index) => {
    updates[`${base}/tabs/${tabId}/order`] = index;
    updates[`${base}/tabs/${tabId}/updatedAt`] = now;
    updates[`${base}/tabs/${tabId}/updatedByDeviceId`] = deviceId;
  });

  await update(ref(db), updates);
}

export async function setActiveDocument(
  uid: string,
  documentId: string | null
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${DEFAULT_WORKSPACE_ID}`;
  const now = Date.now();
  const deviceId = getDeviceId();

  await update(ref(db), {
    [`${base}/activeDocumentId`]: documentId,
    [`${base}/activeDocumentUpdatedAt`]: now,
    [`${base}/activeDocumentDeviceId`]: deviceId,
  });
}

/**
 * Persists reading progress with a stale-timestamp guard so an older device
 * never overwrites newer reading progress from another device.
 */
export async function saveReadingProgress(
  uid: string,
  progress: Omit<ReadingProgress, 'deviceId'>
): Promise<void> {
  const progressRef = workspaceRef(uid, `readingProgress/${progress.documentId}`);
  const snap = await get(progressRef);
  const remote = snap.val() as ReadingProgress | null;
  if (remote && remote.updatedAt > progress.updatedAt) {
    return;
  }
  await set(progressRef, {
    ...progress,
    deviceId: getDeviceId(),
  });
}

export async function addBookmark(
  uid: string,
  documentId: string,
  page: number,
  title: string
): Promise<Bookmark> {
  const now = Date.now();
  const id = `bm_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const bookmark: Bookmark = {
    id,
    documentId,
    page,
    title: title.trim() || `Page ${page}`,
    createdAt: now,
    updatedAt: now,
    deviceId: getDeviceId(),
  };
  await set(workspaceRef(uid, `bookmarks/${id}`), bookmark);
  return bookmark;
}

export async function deleteBookmark(uid: string, bookmarkId: string): Promise<void> {
  await remove(workspaceRef(uid, `bookmarks/${bookmarkId}`));
}

export async function addAnnotation(
  uid: string,
  input: Omit<Annotation, 'id' | 'createdAt' | 'updatedAt' | 'deviceId'>
): Promise<Annotation> {
  const now = Date.now();
  const id = `ann_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const annotation: Annotation = {
    ...input,
    id,
    createdAt: now,
    updatedAt: now,
    deviceId: getDeviceId(),
  };
  await set(workspaceRef(uid, `annotations/${id}`), annotation);
  return annotation;
}

export async function deleteAnnotation(uid: string, annotationId: string): Promise<void> {
  await remove(workspaceRef(uid, `annotations/${annotationId}`));
}

export async function updateWorkspaceSettings(
  uid: string,
  settings: Partial<WorkspaceSettings>
): Promise<void> {
  await update(workspaceRef(uid, 'settings'), {
    ...settings,
    updatedAt: Date.now(),
  });
}
