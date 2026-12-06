const CACHE_NAME = 'syncpdf-pdf-cache-v1';
const memoryCache = new Map<string, Uint8Array>();

function buildCacheKey(driveFileId: string, modifiedTime: string): string {
  return `https://syncpdf.local/cache/${encodeURIComponent(driveFileId)}?v=${encodeURIComponent(modifiedTime || '0')}`;
}

export async function getCachedPdfBytes(
  driveFileId: string,
  modifiedTime: string
): Promise<Uint8Array | null> {
  const key = buildCacheKey(driveFileId, modifiedTime);

  const memHit = memoryCache.get(key);
  if (memHit) {
    return memHit.slice(0);
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      const res = await cache.match(key);
      if (res) {
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        memoryCache.set(key, bytes);
        return bytes.slice(0);
      }
    } catch {
      // Ignore Cache API errors (e.g. private browsing)
    }
  }

  return null;
}

export async function setCachedPdfBytes(
  driveFileId: string,
  modifiedTime: string,
  bytes: Uint8Array
): Promise<void> {
  const key = buildCacheKey(driveFileId, modifiedTime);
  const copy = bytes.slice(0);
  memoryCache.set(key, copy);

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      const response = new Response(copy.buffer, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(copy.byteLength),
        },
      });
      await cache.put(key, response);
    } catch {
      // Ignore Cache API quota/private mode errors
    }
  }
}

export async function evictCachedPdf(
  driveFileId: string,
  modifiedTime: string
): Promise<void> {
  const key = buildCacheKey(driveFileId, modifiedTime);
  memoryCache.delete(key);

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      await cache.delete(key);
    } catch {
      // Ignore
    }
  }
}
