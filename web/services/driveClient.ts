import { User } from 'firebase/auth';
import { DriveFileItem } from '@/types/workspace';

const DRIVE_TOKEN_STORAGE_KEY = 'syncpdf_drive_access_token';
const DRIVE_TOKEN_EXPIRY_KEY = 'syncpdf_drive_token_expiry';

export function saveClientDriveToken(token: string, expiresInSeconds = 3500): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(DRIVE_TOKEN_STORAGE_KEY, token);
  window.sessionStorage.setItem(
    DRIVE_TOKEN_EXPIRY_KEY,
    String(Date.now() + expiresInSeconds * 1000)
  );
}

export function getClientDriveToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = window.sessionStorage.getItem(DRIVE_TOKEN_STORAGE_KEY);
  const expiryRaw = window.sessionStorage.getItem(DRIVE_TOKEN_EXPIRY_KEY);
  if (!token) return null;
  if (expiryRaw && Date.now() > Number(expiryRaw) - 30_000) {
    return null;
  }
  return token;
}

export function clearClientDriveToken(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(DRIVE_TOKEN_STORAGE_KEY);
  window.sessionStorage.removeItem(DRIVE_TOKEN_EXPIRY_KEY);
}

async function buildAuthHeaders(user: User): Promise<Record<string, string>> {
  const idToken = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  const driveToken = getClientDriveToken();
  if (driveToken) {
    headers['X-Drive-Token'] = driveToken;
  }
  return headers;
}

export function extractDriveFileId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Extract URL if pasted with surrounding share text (e.g. from WhatsApp/Android)
  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  const candidate = urlMatch ? urlMatch[0] : trimmed;

  // Match /d/<ID> (covers /file/d/<ID>, /file/u/0/d/<ID>, /a/domain/file/d/<ID>, docs, etc.)
  const dMatch = candidate.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (dMatch?.[1]) return dMatch[1];

  // Match ?id=<ID> or &id=<ID> (covers /open?id=, /uc?id=, drive.usercontent.google.com)
  const idMatch = candidate.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idMatch?.[1]) return idMatch[1];

  // Match raw Drive file ID
  if (/^[a-zA-Z0-9_-]{15,}$/.test(candidate)) {
    return candidate;
  }

  return null;
}

export async function listDrivePdfs(
  user: User,
  query = '',
  folderId = 'root',
  pageToken = ''
): Promise<{ files: DriveFileItem[]; nextPageToken: string | null }> {
  const headers = await buildAuthHeaders(user);
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (folderId) params.set('folderId', folderId);
  if (pageToken) params.set('pageToken', pageToken);

  const res = await fetch(`/api/drive/files?${params.toString()}`, {
    headers,
    cache: 'no-store',
  });

  const data = (await res.json()) as {
    files?: DriveFileItem[];
    nextPageToken?: string | null;
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    const err = new Error(data.error || 'Failed to fetch Google Drive PDFs.');
    (err as Error & { code?: string }).code = data.code;
    throw err;
  }

  return {
    files: data.files ?? [],
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function checkDriveFileAccess(
  user: User,
  driveFileId: string
): Promise<{ accessible: boolean; error?: string; code?: string; file?: DriveFileItem }> {
  const headers = await buildAuthHeaders(user);
  const res = await fetch(`/api/drive/check/${encodeURIComponent(driveFileId)}`, {
    headers,
    cache: 'no-store',
  });

  const data = (await res.json()) as {
    accessible: boolean;
    error?: string;
    code?: string;
    file?: DriveFileItem;
  };
  return data;
}

export async function getDriveAuthHeadersForPdfJs(
  user: User
): Promise<Record<string, string>> {
  return buildAuthHeaders(user);
}

export async function getDriveStatus(
  user: User
): Promise<{ connected: boolean; email: string | null }> {
  const headers = await buildAuthHeaders(user);
  const res = await fetch('/api/drive/status', {
    headers,
    cache: 'no-store',
  });
  if (!res.ok) {
    return { connected: false, email: null };
  }
  return (await res.json()) as { connected: boolean; email: string | null };
}

export async function uploadPdfToDrive(
  user: User,
  file: File,
  parentFolderId = 'root'
): Promise<DriveFileItem> {
  const headers = await buildAuthHeaders(user);
  const form = new FormData();
  form.append('file', file);
  form.append('parentId', parentFolderId);

  const res = await fetch('/api/drive/upload', {
    method: 'POST',
    headers,
    body: form,
  });

  const data = (await res.json()) as {
    file?: DriveFileItem;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.file) {
    const err = new Error(data.error || 'Failed to upload PDF to Google Drive.');
    (err as Error & { code?: string }).code = data.code;
    throw err;
  }
  return data.file;
}

export async function createDriveFolder(
  user: User,
  name: string,
  parentId = 'root'
): Promise<DriveFileItem> {
  const headers = await buildAuthHeaders(user);
  const res = await fetch('/api/drive/upload', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'createFolder',
      name,
      parentId,
    }),
  });

  const data = (await res.json()) as {
    folder?: DriveFileItem;
    error?: string;
  };
  if (!res.ok || !data.folder) {
    throw new Error(data.error || 'Failed to create Google Drive folder.');
  }
  return data.folder;
}
