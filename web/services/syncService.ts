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
  WorkspaceSummary,
  WorkspaceTab,
} from '@/types/workspace';

export const DEFAULT_WORKSPACE_ID = 'default';
const SYNCPDF_ROOT = 'syncpdf/users';

function workspaceRef(
  uid: string,
  workspaceId: string,
  path = ''
): DatabaseReference {
  const db = getFirebaseDb();
  const suffix = path ? `/${path}` : '';
  return ref(db, `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}${suffix}`);
}

export function createEmptyWorkspace(name = 'My Workspace'): WorkspaceState {
  return {
    name,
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
    await update(
      ref(db, `${SYNCPDF_ROOT}/${user.uid}/connectedAccounts/googleDrive`),
      {
        connected: true,
        email: user.email || '',
        googleAccountId,
        updatedAt: now,
      }
    );
  }

  const wsListSnap = await get(ref(db, `${SYNCPDF_ROOT}/${user.uid}/workspaces`));
  if (!wsListSnap.exists()) {
    await set(workspaceRef(user.uid, DEFAULT_WORKSPACE_ID), {
      name: 'My Workspace',
      createdAt: now,
      activeDocumentId: null,
      activeDocumentUpdatedAt: now,
      activeDocumentDeviceId: getDeviceId(),
      settings: {
        theme: 'system',
        defaultZoom: 1.15,
        updatedAt: now,
      },
    });
    await set(
      ref(db, `${SYNCPDF_ROOT}/${user.uid}/activeWorkspaceId`),
      DEFAULT_WORKSPACE_ID
    );
  }
}

export function subscribeActiveWorkspaceId(
  uid: string,
  onId: (workspaceId: string) => void
): () => void {
  const db = getFirebaseDb();
  const activeRef = ref(db, `${SYNCPDF_ROOT}/${uid}/activeWorkspaceId`);
  return onValue(activeRef, (snap) => {
    const val = snap.val() as string | null;
    onId(val || DEFAULT_WORKSPACE_ID);
  });
}

export function subscribeLiveSync(
  uid: string,
  onEnabled: (enabled: boolean) => void
): () => void {
  const db = getFirebaseDb();
  const liveRef = ref(db, `${SYNCPDF_ROOT}/${uid}/liveSyncEnabled`);
  return onValue(liveRef, (snap) => {
    onEnabled(Boolean(snap.val()));
  });
}

export async function setLiveSyncEnabled(
  uid: string,
  enabled: boolean
): Promise<void> {
  const db = getFirebaseDb();
  await set(ref(db, `${SYNCPDF_ROOT}/${uid}/liveSyncEnabled`), enabled);
}

export function subscribeWorkspacesList(
  uid: string,
  onList: (list: WorkspaceSummary[]) => void
): () => void {
  const db = getFirebaseDb();
  const listRef = ref(db, `${SYNCPDF_ROOT}/${uid}/workspaces`);
  return onValue(listRef, (snap) => {
    const raw = snap.val() as Record<string, Record<string, unknown>> | null;
    if (!raw) {
      onList([
        {
          id: DEFAULT_WORKSPACE_ID,
          name: 'My Workspace',
          docCount: 0,
          tabCount: 0,
          createdAt: 0,
        },
      ]);
      return;
    }
    const items: WorkspaceSummary[] = Object.entries(raw).map(([id, ws]) => ({
      id,
      name: (ws?.name as string) || 'Untitled Workspace',
      docCount: ws?.documents
        ? Object.keys(ws.documents as Record<string, unknown>).length
        : 0,
      tabCount: ws?.tabs
        ? Object.keys(ws.tabs as Record<string, unknown>).length
        : 0,
      createdAt: Number(ws?.createdAt ?? 0),
    }));
    items.sort((a, b) => a.createdAt - b.createdAt);
    onList(items);
  });
}

export async function switchWorkspace(
  uid: string,
  workspaceId: string
): Promise<void> {
  const db = getFirebaseDb();
  await set(ref(db, `${SYNCPDF_ROOT}/${uid}/activeWorkspaceId`), workspaceId);
}

export async function createWorkspace(
  uid: string,
  name: string
): Promise<string> {
  const db = getFirebaseDb();
  const now = Date.now();
  const id = `ws_${now}_${Math.random().toString(36).slice(2, 6)}`;
  await set(workspaceRef(uid, id), {
    name: name.trim() || 'New Workspace',
    createdAt: now,
    activeDocumentId: null,
    activeDocumentUpdatedAt: now,
    activeDocumentDeviceId: getDeviceId(),
    settings: {
      theme: 'system',
      defaultZoom: 1.15,
      updatedAt: now,
    },
  });
  await set(ref(db, `${SYNCPDF_ROOT}/${uid}/activeWorkspaceId`), id);
  return id;
}

export async function renameWorkspace(
  uid: string,
  workspaceId: string,
  name: string
): Promise<void> {
  await set(
    workspaceRef(uid, workspaceId, 'name'),
    name.trim() || 'Untitled Workspace'
  );
}

export async function deleteWorkspace(
  uid: string,
  workspaceId: string,
  fallbackWorkspaceId: string
): Promise<void> {
  const db = getFirebaseDb();
  await remove(workspaceRef(uid, workspaceId));
  await set(
    ref(db, `${SYNCPDF_ROOT}/${uid}/activeWorkspaceId`),
    fallbackWorkspaceId
  );
}

export function subscribeWorkspace(
  uid: string,
  workspaceId: string,
  onData: (state: WorkspaceState) => void,
  onError?: (err: Error) => void
): () => void {
  const wsRef = workspaceRef(uid, workspaceId);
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

export async function reorderDocuments(
  uid: string,
  workspaceId: string,
  orderedDocumentIds: string[]
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;
  const updates: Record<string, unknown> = {};
  orderedDocumentIds.forEach((docId, index) => {
    updates[`${base}/documents/${docId}/order`] = index;
  });
  await update(ref(db), updates);
}

export async function addDocumentToWorkspace(
  uid: string,
  workspaceId: string,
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

  await set(workspaceRef(uid, workspaceId, `documents/${docId}`), doc);
  return doc;
}

export async function removeDocumentFromWorkspace(
  uid: string,
  workspaceId: string,
  documentId: string,
  state: WorkspaceState
): Promise<void> {
  const db = getFirebaseDb();
  const updates: Record<string, unknown> = {};
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;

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
  workspaceId: string,
  documentId: string,
  existingTabs: Record<string, WorkspaceTab>
): Promise<void> {
  const now = Date.now();
  const deviceId = getDeviceId();
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;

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
  workspaceId: string,
  tabId: string,
  existingTabs: Record<string, WorkspaceTab>,
  currentActiveDocumentId: string | null
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;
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
  workspaceId: string,
  orderedTabIds: string[]
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;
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
  workspaceId: string,
  documentId: string | null
): Promise<void> {
  const db = getFirebaseDb();
  const base = `${SYNCPDF_ROOT}/${uid}/workspaces/${workspaceId}`;
  const now = Date.now();
  const deviceId = getDeviceId();

  await update(ref(db), {
    [`${base}/activeDocumentId`]: documentId,
    [`${base}/activeDocumentUpdatedAt`]: now,
    [`${base}/activeDocumentDeviceId`]: deviceId,
  });
}

export async function saveReadingProgress(
  uid: string,
  workspaceId: string,
  progress: Omit<ReadingProgress, 'deviceId'>
): Promise<void> {
  const progressRef = workspaceRef(
    uid,
    workspaceId,
    `readingProgress/${progress.documentId}`
  );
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
  workspaceId: string,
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
  await set(workspaceRef(uid, workspaceId, `bookmarks/${id}`), bookmark);
  return bookmark;
}

export async function deleteBookmark(
  uid: string,
  workspaceId: string,
  bookmarkId: string
): Promise<void> {
  await remove(workspaceRef(uid, workspaceId, `bookmarks/${bookmarkId}`));
}

export async function addAnnotation(
  uid: string,
  workspaceId: string,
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
  await set(workspaceRef(uid, workspaceId, `annotations/${id}`), annotation);
  return annotation;
}

export async function deleteAnnotation(
  uid: string,
  workspaceId: string,
  annotationId: string
): Promise<void> {
  await remove(workspaceRef(uid, workspaceId, `annotations/${annotationId}`));
}

export async function updateWorkspaceSettings(
  uid: string,
  workspaceId: string,
  settings: Partial<WorkspaceSettings>
): Promise<void> {
  await update(workspaceRef(uid, workspaceId, 'settings'), {
    ...settings,
    updatedAt: Date.now(),
  });
}
