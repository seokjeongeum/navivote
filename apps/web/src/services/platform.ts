import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  buildLiveActivityState,
  NaviVoteDevicePower,
  NaviVoteLaneCapture,
  NaviVoteLiveActivity,
  parseLaneObservationJson,
  type DevicePowerSnapshot,
  type LiveActivityStatePayload,
} from '@navivote/native-bridge';
import type { NextTurnVote, NormalizedRoute, ProviderLaneObservation } from '@navivote/consensus';
import type { ProviderDeepLink } from './deepLinks';
import { energyProfiler } from './energyProfiler';

export type RuntimePlatform = 'web' | 'ios' | 'android';

export function getRuntimePlatform(): RuntimePlatform {
  const p = Capacitor.getPlatform();
  if (p === 'ios' || p === 'android') return p;
  return 'web';
}

export function isNativeRuntime(): boolean {
  return Capacitor.isNativePlatform();
}

export function getRuntimeLabelKo(): string {
  const p = getRuntimePlatform();
  if (p === 'ios') return 'Capacitor iOS 앱';
  if (p === 'android') return 'Capacitor Android 앱';
  return 'Web PWA';
}

export interface PlatformGpsFix {
  latitude: number;
  longitude: number;
  accuracy: number;
  speedMs: number | null;
  headingDeg: number | null;
  timestamp: number;
}

export interface PlatformWatchHandle {
  stop: () => void;
}

/**
 * Fetches a single high-accuracy GPS fix on native iOS/Android (@capacitor/geolocation)
 * or Web PWA (navigator.geolocation). Returns null if denied or unavailable.
 */
export async function getCurrentPlatformPosition(timeoutMs = 8000): Promise<PlatformGpsFix | null> {
  if (isNativeRuntime()) {
    try {
      await Geolocation.requestPermissions({ permissions: ['location'] }).catch(() => {});
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 15_000,
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speedMs:
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
        headingDeg:
          typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : null,
        timestamp: pos.timestamp || Date.now(),
      };
    } catch {
      return null;
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speedMs:
            typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
              ? pos.coords.speed
              : null,
          headingDeg:
            typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
              ? pos.coords.heading
              : null,
          timestamp: pos.timestamp || Date.now(),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15_000 },
    );
  });
}

/**
 * Unified high-accuracy GPS watcher:
 * - Native iOS / Android: @capacitor/geolocation (requests runtime permission + native watchPosition)
 * - Web PWA: navigator.geolocation.watchPosition
 */
export function watchPlatformPosition(
  onFix: (fix: PlatformGpsFix) => void,
  onError: (message: string) => void,
): PlatformWatchHandle {
  let disposed = false;

  if (isNativeRuntime()) {
    let capWatchId: string | null = null;
    void (async () => {
      try {
        await Geolocation.requestPermissions({ permissions: ['location'] }).catch(() => {});
        if (disposed) return;
        const id = await Geolocation.watchPosition(
          {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 10000,
            interval: 1000,
            minimumUpdateInterval: 1000,
            enableLocationFallback: true,
          },
          (position, err) => {
            if (disposed) return;
            if (err) {
              onError(typeof err === 'string' ? err : err?.message || '네이티브 GPS 오류');
              return;
            }
            if (!position) return;
            onFix({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracy: position.coords.accuracy,
              speedMs:
                typeof position.coords.speed === 'number' && Number.isFinite(position.coords.speed)
                  ? position.coords.speed
                  : null,
              headingDeg:
                typeof position.coords.heading === 'number' && Number.isFinite(position.coords.heading)
                  ? position.coords.heading
                  : typeof position.coords.course === 'number' && Number.isFinite(position.coords.course)
                    ? position.coords.course
                    : null,
              timestamp: position.timestamp || Date.now(),
            });
          },
        );
        if (disposed) {
          void Geolocation.clearWatch({ id }).catch(() => {});
        } else {
          capWatchId = id;
        }
      } catch (err) {
        if (!disposed) {
          onError(err instanceof Error ? err.message : '네이티브 위치 권한/수신 오류');
        }
      }
    })();

    return {
      stop: () => {
        disposed = true;
        if (capWatchId !== null) {
          const id = capWatchId;
          capWatchId = null;
          void Geolocation.clearWatch({ id }).catch(() => {});
        }
      },
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError('이 브라우저에서는 위치 정보(GPS)를 지원하지 않습니다.');
    return { stop: () => {} };
  }

  const webWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (disposed) return;
      onFix({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speedMs:
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
        headingDeg:
          typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : null,
        timestamp: pos.timestamp || Date.now(),
      });
    },
    (err) => {
      if (!disposed) {
        onError(`GPS 오류(${err.code}): ${err.message}`);
      }
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 },
  );

  return {
    stop: () => {
      disposed = true;
      navigator.geolocation.clearWatch(webWatchId);
    },
  };
}

/**
 * Opens TMAP / Naver Map / KakaoMap via native AppLauncher (checking installation first)
 * and falls back gracefully to Universal Link or Web URL when not installed.
 */
export async function openExternalNavLink(link: ProviderDeepLink): Promise<{
  openedVia: 'app' | 'universal' | 'web';
}> {
  if (isNativeRuntime()) {
    try {
      const can = await AppLauncher.canOpenUrl({ url: link.appUrl });
      if (can.value) {
        await AppLauncher.openUrl({ url: link.appUrl });
        return { openedVia: 'app' };
      }
      if (link.universalUrl) {
        await AppLauncher.openUrl({ url: link.universalUrl });
        return { openedVia: 'universal' };
      }
      await AppLauncher.openUrl({ url: link.webUrl });
      return { openedVia: 'web' };
    } catch {
      // Fall through to standard browser open below
    }
  }

  if (typeof window !== 'undefined') {
    window.location.href = link.appUrl;
  }
  return { openedVia: 'app' };
}

const LIVE_ACTIVITY_MIN_INTERVAL_MS = 12_000;
let lastLiveActivityState: LiveActivityStatePayload | null = null;
let lastLiveActivitySentAt = 0;

export function shouldSendLiveActivityUpdate(
  prev: LiveActivityStatePayload | null,
  next: LiveActivityStatePayload,
  nowMs: number,
  lastSentAtMs: number,
  minIntervalMs = LIVE_ACTIVITY_MIN_INTERVAL_MS,
): boolean {
  if (!prev) return true;
  if (
    prev.statusLabel !== next.statusLabel ||
    prev.primaryManeuver !== next.primaryManeuver ||
    prev.primaryRoadName !== next.primaryRoadName ||
    prev.remainingMinutesText !== next.remainingMinutesText
  ) {
    return true;
  }
  return nowMs - lastSentAtMs >= minIntervalMs;
}

export async function startNativeLiveActivity(params: {
  destinationName: string;
  vote: NextTurnVote;
  routes: NormalizedRoute[];
  remainingDistanceM: number;
  remainingDurationSec: number;
  progressRatio: number;
}): Promise<{ started: boolean; activityId: string | null }> {
  if (!isNativeRuntime()) return { started: false, activityId: null };
  try {
    const state: LiveActivityStatePayload = buildLiveActivityState(params);
    const res = await NaviVoteLiveActivity.startActivity({
      destinationName: params.destinationName,
      state,
    });
    if (res.started) {
      lastLiveActivityState = state;
      lastLiveActivitySentAt = Date.now();
      energyProfiler.recordLiveActivityUpdate(false);
    }
    return res;
  } catch {
    return { started: false, activityId: null };
  }
}

export async function updateNativeLiveActivity(params: {
  vote: NextTurnVote;
  routes: NormalizedRoute[];
  remainingDistanceM: number;
  remainingDurationSec: number;
  progressRatio: number;
}): Promise<boolean> {
  if (!isNativeRuntime()) return false;
  try {
    const nowMs = Date.now();
    const state = buildLiveActivityState(params);
    if (!shouldSendLiveActivityUpdate(lastLiveActivityState, state, nowMs, lastLiveActivitySentAt)) {
      energyProfiler.recordLiveActivityUpdate(true);
      return false;
    }
    lastLiveActivityState = state;
    lastLiveActivitySentAt = nowMs;
    const res = await NaviVoteLiveActivity.updateActivity({ state });
    energyProfiler.recordLiveActivityUpdate(false);
    return res.updated;
  } catch {
    return false;
  }
}

export async function endNativeLiveActivity(): Promise<boolean> {
  lastLiveActivityState = null;
  lastLiveActivitySentAt = 0;
  if (!isNativeRuntime()) return false;
  try {
    const res = await NaviVoteLiveActivity.endActivity();
    return res.ended;
  } catch {
    return false;
  }
}

export async function getDevicePowerSnapshot(): Promise<DevicePowerSnapshot> {
  try {
    return await NaviVoteDevicePower.getPowerSnapshot();
  } catch {
    return {
      supported: false,
      platform: getRuntimePlatform(),
      batteryLevelPct: null,
      batteryState: 'unknown',
      lowPowerMode: false,
      thermalState: 'unknown',
      sampledAt: Date.now(),
    };
  }
}

export async function getNativeBridgeCapabilities(): Promise<{
  platform: RuntimePlatform;
  liveActivitySupported: boolean;
  accessibilityCapture: boolean;
  replayKitAppGroup: boolean;
}> {
  const platform = getRuntimePlatform();
  if (!isNativeRuntime()) {
    return {
      platform,
      liveActivitySupported: false,
      accessibilityCapture: false,
      replayKitAppGroup: false,
    };
  }
  try {
    const [la, lane] = await Promise.all([
      NaviVoteLiveActivity.isSupported().catch(() => ({ supported: false, platform })),
      NaviVoteLaneCapture.getCapabilities().catch(() => ({
        platform,
        accessibilityCapture: false,
        replayKitAppGroup: false,
      })),
    ]);
    return {
      platform,
      liveActivitySupported: la.supported,
      accessibilityCapture: lane.accessibilityCapture,
      replayKitAppGroup: lane.replayKitAppGroup,
    };
  } catch {
    return {
      platform,
      liveActivitySupported: false,
      accessibilityCapture: false,
      replayKitAppGroup: false,
    };
  }
}

export function subscribeNativeLaneObservations(
  onObservation: (obs: ProviderLaneObservation) => void,
): () => void {
  if (!isNativeRuntime()) {
    return () => {};
  }

  let disposed = false;
  let removeListener: (() => Promise<void>) | null = null;

  void (async () => {
    try {
      const handle = await NaviVoteLaneCapture.addListener('laneObservation', (event) => {
        if (disposed) return;
        const parsed = parseLaneObservationJson(event?.payloadJson);
        if (parsed) {
          onObservation(parsed);
        }
      });
      if (disposed) {
        await handle.remove();
        return;
      }
      removeListener = () => handle.remove();
      await NaviVoteLaneCapture.startListening();
    } catch {
      // Native lane capture is optional and degrades cleanly.
    }
  })();

  return () => {
    disposed = true;
    if (removeListener) {
      void removeListener().catch(() => {});
    }
    void NaviVoteLaneCapture.stopListening().catch(() => {});
  };
}

export async function openAndroidAccessibilitySettings(): Promise<boolean> {
  if (!isNativeRuntime()) return false;
  try {
    const res = await NaviVoteLaneCapture.openAccessibilitySettings();
    return res.opened;
  } catch {
    return false;
  }
}

export async function pullLatestIosReplayKitObservation(): Promise<ProviderLaneObservation | null> {
  if (!isNativeRuntime()) return null;
  try {
    const res = await NaviVoteLaneCapture.readLatestIosObservation();
    return parseLaneObservationJson(res.payloadJson);
  } catch {
    return null;
  }
}
