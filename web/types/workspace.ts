export type FitMode = 'custom' | 'width' | 'page';
export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserProfile {
  displayName: string;
  email: string;
  photoURL?: string;
  lastActiveAt: number;
}

export interface ConnectedDriveAccount {
  connected: boolean;
  email: string;
  googleAccountId: string;
  updatedAt: number;
}

export interface WorkspaceDocument {
  id: string;
  driveFileId: string;
  googleAccountId: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  addedAt: number;
  addedByDeviceId: string;
  order?: number;
  /** Transient runtime status when checking Drive accessibility */
  accessible?: boolean;
  accessError?: string;
}

export interface WorkspaceTab {
  id: string;
  documentId: string;
  order: number;
  lastOpenedAt: number;
  updatedAt: number;
  updatedByDeviceId: string;
}

export interface ReadingProgress {
  documentId: string;
  page: number;
  totalPages: number;
  scrollPosition: number;
  zoom: number;
  fitMode: FitMode;
  updatedAt: number;
  deviceId: string;
}

export interface Bookmark {
  id: string;
  documentId: string;
  page: number;
  title: string;
  createdAt: number;
  updatedAt: number;
  deviceId: string;
}

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AnnotationType = 'highlight' | 'note';

export interface Annotation {
  id: string;
  documentId: string;
  page: number;
  type: AnnotationType;
  text: string;
  note: string;
  color: string;
  rects: NormalizedRect[];
  createdAt: number;
  updatedAt: number;
  deviceId: string;
}

export interface WorkspaceSettings {
  theme: ThemeMode;
  defaultZoom: number;
  updatedAt: number;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  docCount: number;
  tabCount: number;
  createdAt: number;
}

export interface WorkspaceState {
  name: string;
  documents: Record<string, WorkspaceDocument>;
  tabs: Record<string, WorkspaceTab>;
  activeDocumentId: string | null;
  activeDocumentUpdatedAt: number;
  activeDocumentDeviceId: string;
  readingProgress: Record<string, ReadingProgress>;
  bookmarks: Record<string, Bookmark>;
  annotations: Record<string, Annotation>;
  settings: WorkspaceSettings;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  iconLink?: string;
  webViewLink?: string;
}
