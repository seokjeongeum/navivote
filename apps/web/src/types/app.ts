import type {
  ConsensusStatus,
  LatLng,
  ManeuverType,
  NearbyPoiCategory,
  NextTurnVote,
  NormalizedRoute,
  PlaceCandidate,
  ProviderError,
  ProviderId,
  RoutePreference,
  SafetyAlertItem,
  SafetyAlertSource,
  TieBreakerPolicy,
  TieBreakReason,
  TrackerTrigger,
  WaypointInput,
} from '@navivote/consensus';
import type { FuelConfig } from '../services/tripCost';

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
  id?: string;
  slot: 'home' | 'work' | 'custom';
  label: string;
  name: string;
  address: string;
  location: LatLng | null;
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
  soundEffectsEnabled: boolean;
  themeMode: ThemeMode;
  apiBaseUrl: string;
  fuelConfig?: FuelConfig;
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
  opinet?: boolean;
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

export interface SafetyNearbyResponse {
  mode: ApiMode;
  alerts: SafetyAlertItem[];
  osmMaxSpeedKmh: number | null;
  sources: SafetyAlertSource[];
  cached: boolean;
  disclaimerKo: string;
}

export interface NearbyCategoryResponse {
  mode: ApiMode;
  category: NearbyPoiCategory;
  places: PlaceCandidate[];
  errors: ProviderError[];
}

export interface TripPlan {
  originName: string;
  destinationName: string;
  origin: LatLng;
  destination: LatLng;
  waypoints: WaypointInput[];
  preference: RoutePreference;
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

export interface DriveHistoryEntry {
  id: string;
  startedAt: number;
  endedAt: number;
  mode: ApiMode;
  driveMode: DriveMode;
  originName: string;
  destinationName: string;
  distanceM: number;
  elapsedSec: number;
  arrived: boolean;
  voteCounts: {
    total: number;
    unanimous: number;
    majority: number;
    tie: number;
  };
  providerWinCounts: Record<ProviderId, number>;
  providerAgreeCounts: Record<ProviderId, number>;
}

export interface FavoriteEtaSnapshot {
  durationSec: number;
  distanceM: number;
  status: ConsensusStatus;
  agreeingCount: number;
  activeCount: number;
  fetchedAt: number;
}
