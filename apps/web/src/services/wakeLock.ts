import { KeepAwake } from '@capacitor-community/keep-awake';
import { useEffect, useState } from 'react';
import { isNativeRuntime } from './platform';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

/**
 * Keeps the phone display awake while active driving HUD is mounted:
 * - Native iOS / Android: @capacitor-community/keep-awake
 * - Web PWA: Screen Wake Lock API (navigator.wakeLock)
 */
export function useScreenWakeLock(active: boolean): boolean {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (!active) {
      setLocked(false);
      return;
    }

    let cancelled = false;

    if (isNativeRuntime()) {
      void (async () => {
        try {
          await KeepAwake.keepAwake();
          if (!cancelled) setLocked(true);
        } catch {
          if (!cancelled) setLocked(false);
        }
      })();

      return () => {
        cancelled = true;
        void KeepAwake.allowSleep().catch(() => {});
        setLocked(false);
      };
    }

    if (typeof navigator === 'undefined') {
      setLocked(false);
      return;
    }

    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) {
      setLocked(false);
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = async () => {
      try {
        sentinel = await nav.wakeLock!.request('screen');
        if (!cancelled) setLocked(true);
      } catch {
        if (!cancelled) setLocked(false);
      }
    };

    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
      setLocked(false);
    };
  }, [active]);

  return locked;
}
