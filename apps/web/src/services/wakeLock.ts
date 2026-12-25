import { KeepAwake } from '@capacitor-community/keep-awake';
import { useEffect, useState } from 'react';
import { energyProfiler } from './energyProfiler';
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
 * - Web PWA: Screen Wake Lock API (navigator.wakeLock) with clean release when hidden
 */
export function useScreenWakeLock(active: boolean): boolean {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (!active) {
      setLocked(false);
      energyProfiler.setWakeLockActive(false);
      return;
    }

    let cancelled = false;

    if (isNativeRuntime()) {
      void (async () => {
        try {
          await KeepAwake.keepAwake();
          if (!cancelled) {
            setLocked(true);
            energyProfiler.setWakeLockActive(true);
          }
        } catch {
          if (!cancelled) {
            setLocked(false);
            energyProfiler.setWakeLockActive(false);
          }
        }
      })();

      return () => {
        cancelled = true;
        void KeepAwake.allowSleep().catch(() => {});
        setLocked(false);
        energyProfiler.setWakeLockActive(false);
      };
    }

    if (typeof navigator === 'undefined') {
      setLocked(false);
      energyProfiler.setWakeLockActive(false);
      return;
    }

    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) {
      setLocked(false);
      energyProfiler.setWakeLockActive(false);
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;

    const release = async () => {
      if (!sentinel) return;
      const current = sentinel;
      sentinel = null;
      await current.release().catch(() => {});
      if (!cancelled) {
        setLocked(false);
        energyProfiler.setWakeLockActive(false);
      }
    };

    const acquire = async () => {
      if (sentinel || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
        return;
      }
      try {
        sentinel = await nav.wakeLock!.request('screen');
        if (!cancelled) {
          setLocked(true);
          energyProfiler.setWakeLockActive(true);
        }
      } catch {
        if (!cancelled) {
          setLocked(false);
          energyProfiler.setWakeLockActive(false);
        }
      }
    };

    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      } else {
        void release();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void release();
      setLocked(false);
      energyProfiler.setWakeLockActive(false);
    };
  }, [active]);

  return locked;
}
