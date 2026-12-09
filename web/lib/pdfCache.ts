import { User } from 'firebase/auth';
import { WorkspaceDocument } from '@/types/workspace';
import { getDriveAuthHeadersForPdfJs } from '@/services/driveClient';

const DB_NAME = 'syncpdf-pdf-db';
const STORE_NAME = 'pdfs';
const DB_VERSION = 1;

interface CachedPdfRecord {
  driveFileId: string;
  modifiedTime: string;
  bytes: ArrayBuffer;
  cachedAt: number;
}

const memoryCache = new Map<string, Uint8Array>();
let precacheInFlight: Promise<void> | null = null;

function isValidPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46    // F
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'driveFileId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedPdfBytes(
  driveFileId: string,
  modifiedTime: string
): Promise<Uint8Array | null> {
  const memKey = `${driveFileId}:${modifiedTime || '0'}`;
  const memHit = memoryCache.get(memKey);
  if (memHit) {
    return memHit.slice(0);
  }

  try {
    const db = await openDb();
    const record = await new Promise<CachedPdfRecord | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(driveFileId);
        getReq.onsuccess = () =>
          resolve(getReq.result as CachedPdfRecord | undefined);
        getReq.onerror = () => reject(getReq.error);
      }
    );
    db.close();

    if (record && record.bytes && record.bytes.byteLength > 0) {
      // When offline, serve cached bytes even if modifiedTime wasn't matched;
      // when online, match modifiedTime so edited Drive files refresh.
      const isOnline =
        typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!isOnline || !modifiedTime || record.modifiedTime === modifiedTime) {
        const bytes = new Uint8Array(record.bytes);
        if (isValidPdfBytes(bytes)) {
          memoryCache.set(memKey, bytes);
          return bytes.slice(0);
        }
      }
    }
  } catch {
    // Ignore IndexedDB errors
  }

  return null;
}

export async function setCachedPdfBytes(
  driveFileId: string,
  modifiedTime: string,
  bytes: Uint8Array
): Promise<void> {
  if (!isValidPdfBytes(bytes)) return;
  const memKey = `${driveFileId}:${modifiedTime || '0'}`;
  const copy = bytes.slice(0);
  memoryCache.set(memKey, copy);

  try {
    const db = await openDb();
    const record: CachedPdfRecord = {
      driveFileId,
      modifiedTime: modifiedTime || '0',
      bytes: copy.buffer.slice(
        copy.byteOffset,
        copy.byteOffset + copy.byteLength
      ) as ArrayBuffer,
      cachedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB quota errors
  }
}

export async function isPdfCached(
  driveFileId: string,
  modifiedTime: string
): Promise<boolean> {
  const bytes = await getCachedPdfBytes(driveFileId, modifiedTime);
  return bytes !== null;
}

export async function evictCachedPdf(driveFileId: string): Promise<void> {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(`${driveFileId}:`)) {
      memoryCache.delete(key);
    }
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const delReq = store.delete(driveFileId);
      delReq.onsuccess = () => resolve();
      delReq.onerror = () => reject(delReq.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

/**
 * Downloads and caches all uncached workspace PDFs in the background (2 at a time)
 * while online so every document is immediately readable offline.
 */
export async function precacheWorkspacePdfs(
  user: User,
  docs: WorkspaceDocument[],
  onProgress?: (cachedCount: number, totalCount: number) => void
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (typeof user.getIdToken !== 'function') return;
  if (precacheInFlight) return precacheInFlight;

  precacheInFlight = (async () => {
    const total = docs.length;
    let cachedCount = 0;
    const toDownload: WorkspaceDocument[] = [];

    for (const doc of docs) {
      const already = await isPdfCached(doc.driveFileId, doc.modifiedTime);
      if (already) {
        cachedCount += 1;
      } else {
        toDownload.push(doc);
      }
    }
    onProgress?.(cachedCount, total);

    const concurrency = 2;
    let index = 0;

    const worker = async () => {
      while (index < toDownload.length) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        const doc = toDownload[index];
        index += 1;
        try {
          const headers = await getDriveAuthHeadersForPdfJs(user);
          const res = await fetch(
            `/api/drive/file/${encodeURIComponent(doc.driveFileId)}`,
            { headers }
          );
          if (res.ok) {
            const buf = await res.arrayBuffer();
            await setCachedPdfBytes(
              doc.driveFileId,
              doc.modifiedTime,
              new Uint8Array(buf)
            );
            cachedCount += 1;
            onProgress?.(cachedCount, total);
          }
        } catch {
          // Ignore individual background download failures
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, toDownload.length) }, worker)
    );
  })().finally(() => {
    precacheInFlight = null;
  });

  return precacheInFlight;
}
