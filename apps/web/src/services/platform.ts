import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  buildLiveActivityState,
  NaviVoteBackgroundLocation,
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
 * - Native iOS: NaviVoteBackgroundLocation (CoreLocation automotiveNavigation + guarded background updates)
 * - Native Android (or fallback): @capacitor/geolocation
 * - Web PWA: navigator.geolocation.watchPosition
 */
export function watchPlatformPosition(
  onFix: (fix: PlatformGpsFix) => void,
  onError: (message: string) => void,
): PlatformWatchHandle {
  let disposed = false;

  if (isNativeRuntime()) {
    let capWatchId: string | null = null;
    let bgRemoveListener: (() => Promise<void>) | null = null;
    let usingBgPlugin = false;

    void (async () => {
      try {
        const bgSupport = await NaviVoteBackgroundLocation.isSupported().catch(() => ({
          supported: false,
          backgroundCapable: false,
          platform: getRuntimePlatform(),
        }));
        if (!disposed && bgSupport.supported) {
          const handle = await NaviVoteBackgroundLocation.addListener('locationUpdate', (evt) => {
            if (disposed || !evt) return;
            onFix({
              latitude: evt.lat,
              longitude: evt.lng,
              accuracy: evt.accuracy,
              speedMs: typeof evt.speedMps === 'number' && Number.isFinite(evt.speedMps) ? evt.speedMps : null,
              headingDeg:
                typeof evt.headingDeg === 'number' && Number.isFinite(evt.headingDeg)
                  ? evt.headingDeg
                  : null,
              timestamp: evt.timestamp || Date.now(),
            });
          });
          if (disposed) {
            await handle.remove();
            return;
          }
          bgRemoveListener = () => handle.remove();
          const started = await NaviVoteBackgroundLocation.startTracking({
            minIntervalMs: 1000,
            distanceFilterM: 3,
          });
          if (disposed) {
            void handle.remove().catch(() => {});
            void NaviVoteBackgroundLocation.stopTracking().catch(() => {});
            return;
          }
          if (started.started) {
            usingBgPlugin = true;
            return;
          }
          await handle.remove().catch(() => {});
          bgRemoveListener = null;
        }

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
        if (bgRemoveListener) {
          const rm = bgRemoveListener;
          bgRemoveListener = null;
          void rm().catch(() => {});
        }
        if (usingBgPlugin) {
          usingBgPlugin = false;
          void NaviVoteBackgroundLocation.stopTracking().catch(() => {});
        }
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
    prev.maneuverCode !== next.maneuverCode ||
    prev.primaryRoadName !== next.primaryRoadName ||
    prev.remainingMinutesText !== next.remainingMinutesText ||
    prev.arrivalClockKo !== next.arrivalClockKo ||
    prev.highwayHint !== next.highwayHint ||
    (prev.trafficBar === '' && next.trafficBar !== '')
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
  laneSummary?: string;
  highwayHint?: string;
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
  laneSummary?: string;
  highwayHint?: string;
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

export async function consumePendingNativeLiveActivityAction(): Promise<'end' | null> {
  if (!isNativeRuntime()) return null;
  try {
    const res = await NaviVoteLiveActivity.consumePendingAction();
    return res.action ?? null;
  } catch {
    return null;
  }
}

export function subscribeNativeLiveActivityActions(
  cb: (action: 'end') => void,
): () => void {
  if (!isNativeRuntime()) return () => {};
  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;
  void NaviVoteLiveActivity.addListener('liveActivityAction', (ev) => {
    if (!disposed && ev?.action === 'end') {
      cb('end');
    }
  })
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        removeFn = () => handle.remove();
      }
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (removeFn) void removeFn().catch(() => {});
  };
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

export function subscribeDevicePowerChanges(
  onSnapshot: (snapshot: DevicePowerSnapshot) => void,
): () => void {
  if (!isNativeRuntime()) {
    return () => {};
  }
  let disposed = false;
  let removeListener: (() => Promise<void>) | null = null;
  void (async () => {
    try {
      const handle = await NaviVoteDevicePower.addListener('powerStateChanged', (snap) => {
        if (!disposed && snap) {
          onSnapshot(snap);
        }
      });
      if (disposed) {
        await handle.remove();
        return;
      }
      removeListener = () => handle.remove();
    } catch {
      // Optional live event subscription; polling snapshot still works
    }
  })();

  return () => {
    disposed = true;
    if (removeListener) {
      void removeListener().catch(() => {});
    }
  };
}

export async function runLiveActivitySmokeTest(
  action: 'start' | 'update' | 'end',
): Promise<{ ok: boolean; message: string }> {
  if (!isNativeRuntime() || getRuntimePlatform() !== 'ios') {
    return {
      ok: false,
      message: 'Safari PWA에서는 Live Activity가 비활성화됩니다. SideStore/Sideloadly로 설치한 iOS 네이티브 앱에서 실행해 주세요.',
    };
  }

  try {
    if (action === 'end') {
      const res = await NaviVoteLiveActivity.endActivity();
      return {
        ok: res.ended,
        message: res.ended
          ? '잠금화면 · 다이나믹 아일랜드 Live Activity를 종료했습니다.'
          : '현재 실행 중인 Live Activity가 없습니다.',
      };
    }

    const now = new Date();
    const eta = new Date(now.getTime() + (action === 'start' ? 28 : 19) * 60_000);
    const h24 = eta.getHours();
    const arrivalClockKo = `${h24 < 12 ? '오전' : '오후'} ${h24 % 12 === 0 ? 12 : h24 % 12}:${String(
      eta.getMinutes(),
    ).padStart(2, '0')}`;

    const state: LiveActivityStatePayload =
      action === 'start'
        ? {
            statusLabel: '3/3 만장일치',
            primaryManeuver: '좌회전',
            primaryDistanceText: '440m',
            primaryRoadName: '양재대로 (선암IC)',
            secondaryHint: '다음 직진 1.2km',
            arrivalClockKo,
            remainingDistanceText: '12.4km',
            remainingMinutesText: '28분',
            progressRatio: 0.25,
            tmapSummary: '좌회전 440m',
            naverSummary: '좌회전 445m',
            kakaoSummary: '좌회전 438m',
            maneuverCode: 'LEFT',
            laneSummary: '2~4차로 권장',
            highwayHint: '서울톨게이트 2.4km',
            trafficBar: 'S:45|W:35|C:20',
          }
        : {
            statusLabel: '2/3 다수결',
            primaryManeuver: '우회전',
            primaryDistanceText: '180m',
            primaryRoadName: '동작대로 방면',
            secondaryHint: '다음 목적지 650m',
            arrivalClockKo,
            remainingDistanceText: '6.8km',
            remainingMinutesText: '19분',
            progressRatio: 0.68,
            tmapSummary: '우회전 180m',
            naverSummary: '직진 320m',
            kakaoSummary: '우회전 185m',
            maneuverCode: 'RIGHT',
            laneSummary: '우측 2차로 권장',
            highwayHint: '판교IC 1.1km',
            trafficBar: 'S:60|W:25|C:15',
          };

    if (action === 'start') {
      const res = await NaviVoteLiveActivity.startActivity({
        destinationName: '노팅힐 라운지 방배점',
        state,
      });
      if (res.started) {
        energyProfiler.recordLiveActivityUpdate(false);
        return {
          ok: true,
          message: `Live Activity 시작 완료 (ID: ${res.activityId ?? 'active'}) — 잠금화면·다이나믹 아일랜드를 확인해 보세요!`,
        };
      }
      return {
        ok: false,
        message: 'Live Activity가 시작되지 않았습니다. iPhone 설정 → NaviVote → 실시간 현황 허용 여부 및 Keep App Extensions 설치 여부를 확인해 주세요.',
      };
    }

    const res = await NaviVoteLiveActivity.updateActivity({ state });
    if (res.updated) {
      energyProfiler.recordLiveActivityUpdate(false);
    }
    return {
      ok: res.updated,
      message: res.updated
        ? 'Live Activity 갱신 완료 (2/3 다수결 · 180m 우회전)'
        : '활성 Live Activity가 없습니다. 먼저 시작 버튼을 눌러 주세요.',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Live Activity 호출 중 오류가 발생했습니다.',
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

export async function scheduleIosResignReminder(delaySeconds = 6 * 86400): Promise<{
  scheduled: boolean;
  reason?: string;
}> {
  if (!isNativeRuntime() || getRuntimePlatform() !== 'ios') {
    return { scheduled: false, reason: 'IOS_ONLY' };
  }
  try {
    return await NaviVoteBackgroundLocation.scheduleResignReminder({ delaySeconds });
  } catch {
    return { scheduled: false, reason: 'UNAVAILABLE' };
  }
}

export async function cancelIosResignReminder(): Promise<boolean> {
  if (!isNativeRuntime() || getRuntimePlatform() !== 'ios') return false;
  try {
    const res = await NaviVoteBackgroundLocation.cancelResignReminder();
    return res.cancelled;
  } catch {
    return false;
  }
}
