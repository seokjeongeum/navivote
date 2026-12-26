import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core';
import {
  maneuverToKo,
  sanitizeRoadName,
  type NextTurnVote,
  type NormalizedRoute,
  type ProviderId,
  type ProviderLaneObservation,
  type TrafficLevel,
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
  trafficBar: string;
}

export interface LiveActivityActionEvent {
  action: 'end';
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
  consumePendingAction(): Promise<{ action: 'end' | null }>;
  addListener(
    eventName: 'liveActivityAction',
    listenerFunc: (event: LiveActivityActionEvent) => void,
  ): Promise<PluginListenerHandle>;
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

  async consumePendingAction(): Promise<{ action: 'end' | null }> {
    return { action: null };
  }

  async addListener(): Promise<PluginListenerHandle> {
    return {
      remove: async () => {},
    };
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

function trafficLevelToCode(level: TrafficLevel): 'S' | 'W' | 'C' | 'U' {
  switch (level) {
    case 'SMOOTH':
      return 'S';
    case 'SLOW':
      return 'W';
    case 'CONGESTED':
      return 'C';
    default:
      return 'U';
  }
}

/**
 * Encodes route traffic segments into a compact pipe-separated spec (e.g. "S:41|W:52|C:7")
 * well below iOS ActivityKit's 4 KB ContentState limit. Percentages are integers summing to 100.
 */
export function encodeTrafficBar(route?: NormalizedRoute, maxSegments = 14): string {
  const segs = route?.trafficSegments;
  if (!segs || segs.length === 0) return '';

  const merged: Array<{ code: 'S' | 'W' | 'C' | 'U'; span: number }> = [];
  for (const s of segs) {
    const span = Math.max(0, s.endRatio - s.startRatio);
    if (span <= 0) continue;
    const code = trafficLevelToCode(s.level);
    const prev = merged[merged.length - 1];
    if (prev && prev.code === code) {
      prev.span += span;
    } else {
      merged.push({ code, span });
    }
  }
  if (merged.length === 0) return '';

  while (merged.length > Math.max(1, maxSegments)) {
    let minIdx = 0;
    for (let i = 1; i < merged.length; i += 1) {
      if (merged[i].span < merged[minIdx].span) minIdx = i;
    }
    const [removed] = merged.splice(minIdx, 1);
    const targetIdx =
      minIdx === 0
        ? 0
        : minIdx >= merged.length
          ? merged.length - 1
          : merged[minIdx - 1].span <= merged[minIdx].span
            ? minIdx - 1
            : minIdx;
    merged[targetIdx].span += removed.span;
    // Re-collapse if merging created adjacent same-code spans
    for (let i = merged.length - 1; i > 0; i -= 1) {
      if (merged[i].code === merged[i - 1].code) {
        merged[i - 1].span += merged[i].span;
        merged.splice(i, 1);
      }
    }
  }

  const totalSpan = merged.reduce((acc, item) => acc + item.span, 0);
  if (totalSpan <= 0) return '';

  const rawPcts = merged.map((item) => (item.span / totalSpan) * 100);
  const rounded = rawPcts.map((v) => Math.floor(v));
  let remainder = 100 - rounded.reduce((acc, v) => acc + v, 0);
  const order = rawPcts
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && remainder > 0; k += 1) {
    rounded[order[k].i] += 1;
    remainder -= 1;
  }

  const compact: Array<{ code: 'S' | 'W' | 'C' | 'U'; pct: number }> = [];
  for (let i = 0; i < merged.length; i += 1) {
    if (rounded[i] <= 0) continue;
    const prev = compact[compact.length - 1];
    if (prev && prev.code === merged[i].code) {
      prev.pct += rounded[i];
    } else {
      compact.push({ code: merged[i].code, pct: rounded[i] });
    }
  }
  return compact.map((c) => `${c.code}:${c.pct}`).join('|');
}

function formatEtaDeltaCompact(deltaSec: number | undefined, isWinner: boolean): string {
  if (isWinner) return '기준';
  if (deltaSec === undefined || Math.abs(deltaSec) < 30) return '동일';
  const mins = Math.round(Math.abs(deltaSec) / 60);
  const label = mins === 0 ? `${Math.abs(Math.round(deltaSec))}초` : `${mins}분`;
  return deltaSec < 0 ? `${label} 빠름` : `+${label}`;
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
    if (pv) {
      const isWinner = vote.winningProvider === provider;
      const etaLabel = isWinner
        ? formatMinCompact(pv.remainingDurationSec)
        : formatEtaDeltaCompact(pv.etaDeltaFromWinnerSec, false);
      return `${maneuverToKo(pv.maneuver)} ${etaLabel}`;
    }
    const route = routes.find((r) => r.provider === provider);
    if (route) return formatMinCompact(route.summary.totalDurationSec);
    return '미연결';
  };

  const secondaryHint = vote.secondaryTurn
    ? `다음 ${maneuverToKo(vote.secondaryTurn.maneuver)} ${formatDistCompact(vote.secondaryTurn.totalDistanceAheadM)}`
    : '';

  const laneSummary = (params.laneSummary ?? vote.laneVote?.summaryKo ?? '').trim();
  const highwayHint = (params.highwayHint ?? '').trim();
  const winningRoute =
    routes.find((r) => r.provider === vote.winningProvider) ?? routes[0];

  return {
    statusLabel,
    primaryManeuver: maneuverToKo(vote.maneuver),
    primaryDistanceText: formatDistCompact(vote.distanceToTurnM),
    primaryRoadName: sanitizeRoadName(vote.roadName),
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
    trafficBar: encodeTrafficBar(winningRoute),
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
