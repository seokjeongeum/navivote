const IOS_ESCAPE_STORAGE_KEY = 'navivote_ios_sw_escape_ts';
const IOS_ESCAPE_COOLDOWN_MS = 10_000;

export function isIosHubPathname(pathname: string): boolean {
  return /^\/ios(?:\/|$)/.test(pathname);
}

export function shouldAttemptIosEscape(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  nowMs: number = Date.now(),
): boolean {
  try {
    const raw = storage.getItem(IOS_ESCAPE_STORAGE_KEY);
    if (raw) {
      const prevMs = Number(raw);
      if (Number.isFinite(prevMs) && nowMs >= prevMs && nowMs - prevMs < IOS_ESCAPE_COOLDOWN_MS) {
        return false;
      }
    }
    storage.setItem(IOS_ESCAPE_STORAGE_KEY, String(nowMs));
    return true;
  } catch {
    return true;
  }
}

export async function unregisterAllServiceWorkers(): Promise<number> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 0;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    let count = 0;
    await Promise.all(
      registrations.map(async (reg) => {
        try {
          if (await reg.unregister()) count += 1;
        } catch {
          // Ignore individual unregister failures
        }
      }),
    );
    return count;
  } catch {
    return 0;
  }
}

export async function clearAppCaches(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return 0;
  }
  try {
    const keys = await window.caches.keys();
    let count = 0;
    await Promise.all(
      keys.map(async (key) => {
        try {
          if (await window.caches.delete(key)) count += 1;
        } catch {
          // Ignore individual cache delete failures
        }
      }),
    );
    return count;
  } catch {
    return 0;
  }
}

/**
 * Escapes stale pre-Phase-16 Service Workers that intercepted /ios navigations
 * with the SPA index.html fallback.
 */
export async function escapeStaleSwToIosHub(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  let canAttempt = true;
  try {
    canAttempt = shouldAttemptIosEscape(window.sessionStorage);
  } catch {
    canAttempt = true;
  }
  if (!canAttempt) return false;

  await Promise.all([unregisterAllServiceWorkers(), clearAppCaches()]);
  window.location.replace('/ios/index.html');
  return true;
}

/**
 * Clears Service Worker registrations and Cache Storage entries while preserving
 * localStorage user data (favorites, logs, resign timestamp, settings).
 */
export async function resetWebAppCachesAndReload(): Promise<void> {
  await Promise.all([unregisterAllServiceWorkers(), clearAppCaches()]);
  if (typeof window === 'undefined') return;
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('cacheReset', String(Date.now()));
  window.location.replace(nextUrl.toString());
}
