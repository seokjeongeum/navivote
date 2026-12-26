import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core';
import {
  maneuverToKo,
  type NextTurnVote,
  type NormalizedRoute,
  type ProviderId,
  type ProviderLaneObservation,
} from '@navivote/consensus';

export interface LiveActivityStatePayload {
  statusLabel: string;
  primaryManeuver: string;
  primaryDistanceText: string;
  primaryRoadName: string;
  secondaryHint: string;
  arrivalClockKo: string;
  remainingDistanceText: string;
  remainingMinutesText: string;
  progressRatio: number;
  tmapSummary: string;
  naverSummary: string;
  kakaoSummary: string;
  maneuverCode: string;
  laneSummary: string;
  highwayHint: string;
}

export interface NaviVoteLiveActivityPlugin {
  isSupported(): Promise<{ supported: boolean; platform: string }>;
  startActivity(options: {
    destinationName: string;
    state: LiveActivityStatePayload;
  }): Promise<{ started: boolean; activityId: string | null }>;
  updateActivity(options: {
    state: LiveActivityStatePayload;
  }): Promise<{ updated: boolean }>;
  endActivity(): Promise<{ ended: boolean }>;
}

export interface LaneObservationEvent {
  payloadJson: string;
}

export interface NaviVoteLaneCapturePlugin {
  getCapabilities(): Promise<{
    platform: string;
    accessibilityCapture: boolean;
    replayKitAppGroup: boolean;
  }>;
  startListening(): Promise<{ listening: boolean }>;
  stopListening(): Promise<{ listening: boolean }>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  readLatestIosObservation(): Promise<{ payloadJson: string | null }>;
  addListener(
    eventName: 'laneObservation',
    listenerFunc: (event: LaneObservationEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export type DeviceBatteryState = 'unknown' | 'unplugged' | 'charging' | 'full';
export type DeviceThermalState = 'nominal' | 'fair' | 'serious' | 'critical' | 'unknown';

export interface DevicePowerSnapshot {
  supported: boolean;
  platform: string;
  batteryLevelPct: number | null;
  batteryState: DeviceBatteryState;
  lowPowerMode: boolean;
  thermalState: DeviceThermalState;
  sampledAt: number;
}

export interface NaviVoteDevicePowerPlugin {
  getPowerSnapshot(): Promise<DevicePowerSnapshot>;
  addListener(
    eventName: 'powerStateChanged',
    listenerFunc: (snapshot: DevicePowerSnapshot) => void,
  ): Promise<PluginListenerHandle>;
}

export interface NaviVoteAudioPromptPlugin {
  isSupported(): Promise<{
    supported: boolean;
    platform: string;
    supportsDucking: boolean;
  }>;
  speak(options: {
    text: string;
    lang?: string;
    rate?: number;
    duckOthers?: boolean;
  }): Promise<{ spoken: boolean; ducked: boolean }>;
  stop(): Promise<{ stopped: boolean }>;
}

export interface BackgroundLocationUpdateEvent {
  lat: number;
  lng: number;
  accuracy: number;
  speedMps: number | null;
  headingDeg: number | null;
  timestamp: number;
}

export interface NaviVoteBackgroundLocationPlugin {
  isSupported(): Promise<{
    supported: boolean;
    backgroundCapable: boolean;
    platform: string;
  }>;
  startTracking(options?: {
    minIntervalMs?: number;
    distanceFilterM?: number;
  }): Promise<{
    started: boolean;
    backgroundCapable: boolean;
    reason?: string;
  }>;
  stopTracking(): Promise<{ stopped: boolean }>;
  scheduleResignReminder(options?: {
    delaySeconds?: number;
    title?: string;
    body?: string;
  }): Promise<{ scheduled: boolean; delaySeconds?: number; reason?: string }>;
  cancelResignReminder(): Promise<{ cancelled: boolean }>;
  addListener(
    eventName: 'locationUpdate',
    listenerFunc: (event: BackgroundLocationUpdateEvent) => void,
  ): Promise<PluginListenerHandle>;
}

class NaviVoteLiveActivityWeb implements NaviVoteLiveActivityPlugin {
  async isSupported(): Promise<{ supported: boolean; platform: string }> {
    return { supported: false, platform: Capacitor.getPlatform() };
  }

  async startActivity(): Promise<{ started: boolean; activityId: string | null }> {
    return { started: false, activityId: null };
  }

  async updateActivity(): Promise<{ updated: boolean }> {
    return { updated: false };
  }

  async endActivity(): Promise<{ ended: boolean }> {
    return { ended: false };
  }
}

class NaviVoteLaneCaptureWeb implements NaviVoteLaneCapturePlugin {
  async getCapabilities(): Promise<{
    platform: string;
    accessibilityCapture: boolean;
    replayKitAppGroup: boolean;
  }> {
    return {
      platform: Capacitor.getPlatform(),
      accessibilityCapture: false,
      replayKitAppGroup: false,
    };
  }

  async startListening(): Promise<{ listening: boolean }> {
    return { listening: false };
  }

  async stopListening(): Promise<{ listening: boolean }> {
    return { listening: false };
  }

  async openAccessibilitySettings(): Promise<{ opened: boolean }> {
    return { opened: false };
  }

  async readLatestIosObservation(): Promise<{ payloadJson: string | null }> {
    return { payloadJson: null };
  }

  async addListener(): Promise<PluginListenerHandle> {
    return {
      remove: async () => {},
    };
  }
}

interface NavigatorWithBattery {
  getBattery?: () => Promise<{
    level: number;
    charging: boolean;
  }>;
}

class NaviVoteDevicePowerWeb implements NaviVoteDevicePowerPlugin {
  async getPowerSnapshot(): Promise<DevicePowerSnapshot> {
    const platform = Capacitor.getPlatform();
    const sampledAt = Date.now();
    if (typeof navigator !== 'undefined') {
      const nav = navigator as NavigatorWithBattery;
      if (typeof nav.getBattery === 'function') {
        try {
          const b = await nav.getBattery();
          const pct = Number.isFinite(b.level) ? Math.round(b.level * 100) : null;
          const batteryState: DeviceBatteryState = b.charging
            ? pct === 100
              ? 'full'
              : 'charging'
            : 'unplugged';
          return {
            supported: true,
            platform,
            batteryLevelPct: pct,
            batteryState,
            lowPowerMode: false,
            thermalState: 'unknown',
            sampledAt,
          };
        } catch {
          // Fall through to unsupported web snapshot (iOS Safari WebKit omits Battery API)
        }
      }
    }
    return {
      supported: false,
      platform,
      batteryLevelPct: null,
      batteryState: 'unknown',
      lowPowerMode: false,
      thermalState: 'unknown',
      sampledAt,
    };
  }

  async addListener(): Promise<PluginListenerHandle> {
    return {
      remove: async () => {},
    };
  }
}

class NaviVoteAudioPromptWeb implements NaviVoteAudioPromptPlugin {
  async isSupported(): Promise<{
    supported: boolean;
    platform: string;
    supportsDucking: boolean;
  }> {
    return {
      supported: false,
      platform: Capacitor.getPlatform(),
      supportsDucking: false,
    };
  }

  async speak(): Promise<{ spoken: boolean; ducked: boolean }> {
    return { spoken: false, ducked: false };
  }

  async stop(): Promise<{ stopped: boolean }> {
    return { stopped: false };
  }
}

class NaviVoteBackgroundLocationWeb implements NaviVoteBackgroundLocationPlugin {
  async isSupported(): Promise<{
    supported: boolean;
    backgroundCapable: boolean;
    platform: string;
  }> {
    return {
      supported: false,
      backgroundCapable: false,
      platform: Capacitor.getPlatform(),
    };
  }

  async startTracking(): Promise<{
    started: boolean;
    backgroundCapable: boolean;
    reason?: string;
  }> {
    return {
      started: false,
      backgroundCapable: false,
      reason: 'WEB_FALLBACK',
    };
  }

  async stopTracking(): Promise<{ stopped: boolean }> {
    return { stopped: false };
  }

  async scheduleResignReminder(): Promise<{
    scheduled: boolean;
    delaySeconds?: number;
    reason?: string;
  }> {
    return { scheduled: false, reason: 'WEB_FALLBACK' };
  }

  async cancelResignReminder(): Promise<{ cancelled: boolean }> {
    return { cancelled: false };
  }

  async addListener(): Promise<PluginListenerHandle> {
    return {
      remove: async () => {},
    };
  }
}

export const NaviVoteLiveActivity = registerPlugin<NaviVoteLiveActivityPlugin>(
  'NaviVoteLiveActivity',
  {
    web: () => new NaviVoteLiveActivityWeb(),
  },
);

export const NaviVoteLaneCapture = registerPlugin<NaviVoteLaneCapturePlugin>(
  'NaviVoteLaneCapture',
  {
    web: () => new NaviVoteLaneCaptureWeb(),
  },
);

export const NaviVoteDevicePower = registerPlugin<NaviVoteDevicePowerPlugin>(
  'NaviVoteDevicePower',
  {
    web: () => new NaviVoteDevicePowerWeb(),
  },
);

export const NaviVoteAudioPrompt = registerPlugin<NaviVoteAudioPromptPlugin>(
  'NaviVoteAudioPrompt',
  {
    web: () => new NaviVoteAudioPromptWeb(),
  },
);

export const NaviVoteBackgroundLocation = registerPlugin<NaviVoteBackgroundLocationPlugin>(
  'NaviVoteBackgroundLocation',
  {
    web: () => new NaviVoteBackgroundLocationWeb(),
  },
);

function formatDistCompact(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.round(meters)}m`;
}

function formatMinCompact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1분 미만';
  const totalMin = Math.max(1, Math.round(seconds / 60));
  if (totalMin < 60) return `${totalMin}분`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

function formatClockCompact(nowMs: number, remainingSec: number): string {
  const eta = new Date(nowMs + Math.max(0, remainingSec) * 1000);
  const h24 = eta.getHours();
  const min = String(eta.getMinutes()).padStart(2, '0');
  const period = h24 < 12 ? '오전' : '오후';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${period} ${h12}:${min}`;
}

export function buildLiveActivityState(params: {
  vote: NextTurnVote;
  routes: NormalizedRoute[];
  remainingDistanceM: number;
  remainingDurationSec: number;
  progressRatio: number;
  nowMs?: number;
  laneSummary?: string;
  highwayHint?: string;
}): LiveActivityStatePayload {
  const { vote, routes, remainingDistanceM, remainingDurationSec, progressRatio } = params;
  const nowMs = params.nowMs ?? Date.now();
  const activeCount = vote.providerVotes.length;

  let statusLabel = '다수결';
  if (vote.status === 'UNANIMOUS') {
    statusLabel = `${activeCount}/${activeCount} 만장일치`;
  } else if (vote.status === 'MAJORITY') {
    statusLabel = `${vote.agreeingProviders.length}/${activeCount} 다수결`;
  } else if (vote.status === 'TIE_3WAY' || vote.status === 'TIE_2WAY') {
    statusLabel = '동률 · 안전우선';
  } else if (vote.status === 'SINGLE_PROVIDER') {
    statusLabel = '1사 단독';
  }

  const summarize = (provider: ProviderId): string => {
    const pv = vote.providerVotes.find((v) => v.provider === provider);
    if (pv) return `${maneuverToKo(pv.maneuver)} ${formatDistCompact(pv.distanceToTurnM)}`;
    const route = routes.find((r) => r.provider === provider);
    if (route) return formatMinCompact(route.summary.totalDurationSec);
    return '미연결';
  };

  const secondaryHint = vote.secondaryTurn
    ? `다음 ${maneuverToKo(vote.secondaryTurn.maneuver)} ${formatDistCompact(vote.secondaryTurn.totalDistanceAheadM)}`
    : '';

  const laneSummary = (params.laneSummary ?? vote.laneVote?.summaryKo ?? '').trim();
  const highwayHint = (params.highwayHint ?? '').trim();

  return {
    statusLabel,
    primaryManeuver: maneuverToKo(vote.maneuver),
    primaryDistanceText: formatDistCompact(vote.distanceToTurnM),
    primaryRoadName: vote.roadName || '진행 방향',
    secondaryHint,
    arrivalClockKo: formatClockCompact(nowMs, remainingDurationSec),
    remainingDistanceText: formatDistCompact(remainingDistanceM),
    remainingMinutesText: formatMinCompact(remainingDurationSec),
    progressRatio: Math.max(0, Math.min(1, progressRatio)),
    tmapSummary: summarize('tmap'),
    naverSummary: summarize('naver'),
    kakaoSummary: summarize('kakao'),
    maneuverCode: vote.maneuver,
    laneSummary,
    highwayHint,
  };
}

export function parseLaneObservationJson(raw: string | null | undefined): ProviderLaneObservation | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ProviderLaneObservation>;
    if (
      (parsed.provider === 'tmap' || parsed.provider === 'naver' || parsed.provider === 'kakao') &&
      Array.isArray(parsed.lanes) &&
      parsed.lanes.length > 0
    ) {
      return {
        provider: parsed.provider,
        lanes: parsed.lanes,
        observedAt: typeof parsed.observedAt === 'number' ? parsed.observedAt : Date.now(),
        source: parsed.source ?? 'ANDROID_ACCESSIBILITY',
        distanceM: typeof parsed.distanceM === 'number' ? parsed.distanceM : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Computes percentage-points-per-hour battery drain rate from a real drive session.
 * Returns null if inputs are invalid or duration is under 30 seconds.
 */
export function computeBatteryDrainRatePerHour(
  startPct: number,
  endPct: number,
  durationMs: number,
): number | null {
  if (
    !Number.isFinite(startPct) ||
    !Number.isFinite(endPct) ||
    !Number.isFinite(durationMs) ||
    startPct < 0 ||
    startPct > 100 ||
    endPct < 0 ||
    endPct > 100 ||
    durationMs < 30_000
  ) {
    return null;
  }
  const deltaPct = Math.max(0, startPct - endPct);
  const hours = durationMs / 3_600_000;
  return Number((deltaPct / hours).toFixed(1));
}
