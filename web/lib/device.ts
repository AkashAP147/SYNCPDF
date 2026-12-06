const DEVICE_ID_KEY = 'syncpdf_device_id';

/**
 * Returns a persistent UUID v4 for this browser profile so multi-device
 * sync can attribute writes and resolve conflicts cleanly.
 */
export function getDeviceId(): string {
  if (typeof window === 'undefined') {
    return 'server';
  }
  let existing = window.localStorage.getItem(DEVICE_ID_KEY);
  if (!existing) {
    existing =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, existing);
  }
  return existing;
}
