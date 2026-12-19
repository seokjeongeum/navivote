import type {
  ConsensusStatus,
  LatLng,
  ManeuverType,
  NextTurnVote,
  NormalizedRoute,
  ProviderError,
  ProviderId,
  RoutePreference,
  TieBreakerPolicy,
  TieBreakReason,
  TrackerTrigger,
} from '@navivote/consensus';

export type ApiMode = 'mock' | 'live';
export type DriveMode = 'gps' | 'sim';
export type ThemeMode = 'auto' | 'day' | 'night';
export type TabId = 'search' | 'drive' | 'log' | 'settings' | 'diagnostics';

export type DiagChecklistKey =
  | 'tmapLive'
  | 'naverLive'
  | 'kakaoLive'
  | 'tmapLink'
  | 'naverLink'
  | 'kakaoLink'
  | 'ttsUnlock'
  | 'gpsWatch'
  | 'wakeLock';

export type DiagChecklist = Record<DiagChecklistKey, boolean>;

export interface FavoritePlace {
  slot: 'home' | 'work';
  label: string;
  name: string;
  address: string;
  location: LatLng;
}

export interface RecentPlace {
  id: string;
  name: string;
  address: string;
  location: LatLng;
  visitedAt: number;
}

export interface AppSettings {
  mode: ApiMode;
  preference: RoutePreference;
  tieBreakerPolicy: TieBreakerPolicy;
  priorityOrder: ProviderId[];
  ttsEnabled: boolean;
  themeMode: ThemeMode;
  apiBaseUrl: string;
}

export interface ScenarioSummary {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  originName: string;
  destinationName: string;
  origin: LatLng;
  destination: LatLng;
}

export interface ProviderQuotaStatus {
  used: number;
  limit: number;
  pct: number;
  level: 'ok' | 'warn_90' | 'warn_100';
}

export interface QuotaSnapshot {
  dateKst: string;
  cacheTtlMs: number;
  cacheHits: number;
  providers: Record<ProviderId, ProviderQuotaStatus>;
  warnings: string[];
}

export interface HealthResponse {
  ok: boolean;
  providers: Record<ProviderId, boolean>;
  poiProviders: { kakao: boolean; tmap: boolean };
  mockAvailable: boolean;
  scenarios: ScenarioSummary[];
  quota?: QuotaSnapshot;
}

export interface ConsensusResponse {
  mode: ApiMode;
  scenarioId?: string;
  routes: NormalizedRoute[];
  errors: ProviderError[];
  vote: NextTurnVote;
  quota?: QuotaSnapshot;
  cacheHits?: ProviderId[];
  timestamp: number;
}

export interface TripPlan {
  originName: string;
  destinationName: string;
  origin: LatLng;
  destination: LatLng;
  scenarioId?: string;
  consensus: ConsensusResponse;
}

export interface VoteLogEntry {
  id: string;
  timestamp: number;
  trigger: TrackerTrigger;
  status: ConsensusStatus;
  tieBreakReason: TieBreakReason;
  winningProvider: ProviderId | null;
  agreeingCount?: number;
  maneuver: ManeuverType;
  roadName: string;
  distanceToTurnM: number;
  summaryKo: string;
  providerVotes: Array<{
    provider: ProviderId;
    maneuver: ManeuverType;
    roadName: string;
    remainingDurationSec: number;
    etaDeltaFromWinnerSec?: number;
  }>;
  offlineProviders: ProviderId[];
}
