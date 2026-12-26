export type ProviderId = 'tmap' | 'naver' | 'kakao';

export type RoutePreference = 'RECOMMENDED' | 'FASTEST' | 'TOLL_FREE' | 'HIGHWAY_FIRST';

export interface WaypointInput {
  lat: number;
  lng: number;
  name?: string;
}

export type NearbyPoiCategory = 'gas' | 'ev' | 'parking' | 'rest';

export type TieBreakerPolicy = 'FASTEST_ETA' | 'PROVIDER_PRIORITY';

export type ManeuverType =
  | 'STRAIGHT'
  | 'SLIGHT_LEFT'
  | 'LEFT'
  | 'SHARP_LEFT'
  | 'SLIGHT_RIGHT'
  | 'RIGHT'
  | 'SHARP_RIGHT'
  | 'UTURN'
  | 'HIGHWAY_ENTER'
  | 'HIGHWAY_EXIT'
  | 'ROUNDABOUT'
  | 'DESTINATION'
  | 'OTHER';

export type ManeuverBucket =
  | 'STRAIGHT'
  | 'LEFT'
  | 'RIGHT'
  | 'UTURN'
  | 'HIGHWAY_ENTER'
  | 'HIGHWAY_EXIT'
  | 'ROUNDABOUT'
  | 'DESTINATION';

export type TrafficLevel = 'UNKNOWN' | 'SMOOTH' | 'SLOW' | 'CONGESTED' | 'BLOCKED';

export interface TrafficSegment {
  startRatio: number;
  endRatio: number;
  level: TrafficLevel;
  speedKmh?: number;
}

export interface TrafficColoredSegment {
  level: TrafficLevel;
  coordinates: LatLng[];
}

export type SafetyAlertType =
  | 'CAMERA_SPEED'
  | 'CAMERA_SIGNAL_SPEED'
  | 'SCHOOL_ZONE'
  | 'SPEED_BUMP';

export type SafetyAlertSource =
  | 'OSM_OVERPASS'
  | 'KAKAO_SC4'
  | 'KAKAO_PS3'
  | 'DATA_GO_KR'
  | 'MOCK_FIXTURE';

export interface SafetyAlertItem {
  id: string;
  type: SafetyAlertType;
  location: LatLng;
  speedLimitKmh: number;
  name: string;
  source: SafetyAlertSource;
  bearingDeg?: number;
}

export type OverspeedLevel = 'NONE' | 'MILD' | 'HIGH';

export interface ActiveSafetyAlert {
  item: SafetyAlertItem;
  distanceM: number;
}

export interface SafetyEvaluationResult {
  speedLimitKmh: number;
  limitSource: 'SCHOOL_ZONE' | 'CAMERA' | 'OSM_MAXSPEED' | 'ROAD_DEFAULT';
  inSchoolZone: boolean;
  upcomingCamera: ActiveSafetyAlert | null;
  upcomingSchoolZone: ActiveSafetyAlert | null;
  upcomingSpeedBump: ActiveSafetyAlert | null;
  overspeedLevel: OverspeedLevel;
  overspeedDeltaKmh: number;
  primaryAlertKo: string | null;
}

export type LaneArrow =
  | 'UTURN'
  | 'LEFT'
  | 'SLIGHT_LEFT'
  | 'STRAIGHT'
  | 'SLIGHT_RIGHT'
  | 'RIGHT'
  | 'BUS';

export interface LaneSlot {
  arrows: LaneArrow[];
  recommended: boolean;
  isBusOnly?: boolean;
}

export type LaneObservationSource =
  | 'ANDROID_ACCESSIBILITY'
  | 'IOS_REPLAYKIT'
  | 'SCREENSHOT_CANVAS'
  | 'MOCK_FIXTURE';

export interface ProviderLaneObservation {
  provider: ProviderId;
  observedAt: number;
  distanceM?: number;
  lanes: LaneSlot[];
  source: LaneObservationSource;
}

export interface VotedLaneSlot {
  index: number;
  arrows: LaneArrow[];
  isBusOnly?: boolean;
  votesFor: ProviderId[];
  votesAgainst: ProviderId[];
  recommended: boolean;
  consensus: 'UNANIMOUS' | 'MAJORITY' | 'TIE' | 'NONE';
}

export interface LaneVoteResult {
  status: ConsensusStatus;
  participatingProviders: ProviderId[];
  offlineProviders: ProviderId[];
  distanceM?: number;
  lanes: VotedLaneSlot[];
  summaryKo: string;
}

export interface SecondaryTurnHint {
  maneuver: ManeuverType;
  roadName: string;
  distanceAfterPrimaryM: number;
  totalDistanceAheadM: number;
}

export type HighwayFacilityKind = 'IC' | 'JC' | 'TOLLGATE' | 'REST_AREA';

export interface HighwayFacilityItem {
  id: string;
  kind: HighwayFacilityKind;
  name: string;
  distanceAheadM: number;
  etaMin: number;
  cumulativeDistanceM: number;
}

export interface HighwayModeState {
  isHighwayMode: boolean;
  currentHighwayName: string | null;
  facilities: HighwayFacilityItem[];
}

export interface TunnelDeadReckoningInput {
  route: NormalizedRoute | null | undefined;
  baseProgressM: number;
  speedKmh: number;
  elapsedMs: number;
  maxDurationMs?: number;
  maxExtrapolationM?: number;
}

export interface TunnelDeadReckoningResult {
  active: boolean;
  point: LatLng;
  bearingDeg: number;
  progressAlongRouteM: number;
  extrapolatedM: number;
  remainingDistanceM: number;
  remainingDurationSec: number;
  clampedSpeedKmh: number;
  capped: boolean;
}

export interface RouteTrafficSummary {
  hasTrafficData: boolean;
  smoothPct: number;
  slowPct: number;
  congestedPct: number;
  unknownPct: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface NormalizedStep {
  index: number;
  point: LatLng;
  cumulativeDistanceM: number;
  stepDistanceM: number;
  stepDurationSec: number;
  maneuver: ManeuverType;
  rawTypeCode: number;
  roadName: string;
  instruction: string;
}

export interface RouteSummary {
  totalDistanceM: number;
  totalDurationSec: number;
  tollFareKrw: number;
}

export interface NormalizedRoute {
  provider: ProviderId;
  preference: RoutePreference;
  fetchedAt: number;
  summary: RouteSummary;
  polyline: LatLng[];
  cumulativeDistancesM: number[];
  steps: NormalizedStep[];
  trafficSegments?: TrafficSegment[];
  mockLaneObservation?: ProviderLaneObservation;
}

export interface ProviderError {
  provider: ProviderId;
  code:
    | 'MISSING_KEY'
    | 'TIMEOUT'
    | 'HTTP_ERROR'
    | 'NO_ROUTE'
    | 'FORCED_OUTAGE'
    | 'CIRCUIT_OPEN'
    | 'INVALID_RESPONSE';
  message: string;
}

export interface SnapResult {
  snappedPoint: LatLng;
  segmentIndex: number;
  lateralDistanceM: number;
  progressAlongRouteM: number;
  remainingDistanceM: number;
  remainingDurationSec: number;
}

export interface ProviderVoteOption {
  provider: ProviderId;
  maneuver: ManeuverType;
  bucket: ManeuverBucket;
  roadName: string;
  instruction: string;
  distanceToTurnM: number;
  nextTurnAheadM: number | null;
  remainingDistanceM: number;
  remainingDurationSec: number;
  etaDeltaFromWinnerSec?: number;
  outgoingBearingDeg: number;
  immediateCorridor: LatLng[];
  outgoingCorridor: LatLng[];
}

export type ConsensusStatus =
  | 'UNANIMOUS'
  | 'MAJORITY'
  | 'TIE_3WAY'
  | 'TIE_2WAY'
  | 'SINGLE_PROVIDER'
  | 'NO_ROUTE';

export type TieBreakReason =
  | 'NONE'
  | 'CONTINUITY_HYSTERESIS'
  | 'IGNORE_EARLIEST_TURN'
  | 'FASTEST_ETA'
  | 'PROVIDER_PRIORITY'
  | 'SINGLE_AVAILABLE';

export interface VoteCluster {
  providers: ProviderId[];
  representative: ProviderVoteOption;
}

export interface NextTurnVote {
  status: ConsensusStatus;
  tieBreakReason: TieBreakReason;
  winningProvider: ProviderId | null;
  skippedEarliestProvider?: ProviderId | null;
  agreeingProviders: ProviderId[];
  dissentingProviders: ProviderId[];
  offlineProviders: ProviderId[];
  decisionPoint: LatLng | null;
  anchorDistanceAheadM: number;
  maneuver: ManeuverType;
  bucket: ManeuverBucket;
  roadName: string;
  instruction: string;
  distanceToTurnM: number;
  remainingDistanceM: number;
  remainingDurationSec: number;
  secondaryTurn?: SecondaryTurnHint | null;
  tunnelContext?: string | null;
  laneVote?: LaneVoteResult | null;
  providerVotes: ProviderVoteOption[];
  clusters: VoteCluster[];
  summaryKo: string;
}

export interface VoteInput {
  routes: NormalizedRoute[];
  progressByProvider?: Partial<Record<ProviderId, number>>;
  offlineProviders?: ProviderId[];
  previousWinner?: ProviderId | null;
  previousDecisionPoint?: LatLng | null;
  tieBreakerPolicy?: TieBreakerPolicy;
  priorityOrder?: ProviderId[];
  laneObservations?: ProviderLaneObservation[];
}

export type TrackerTrigger =
  | 'NONE'
  | 'INITIAL'
  | 'TURN_COMPLETED'
  | 'SKIPPED_EARLIEST_TURN'
  | 'OFF_ROUTE'
  | 'PERIODIC_REFRESH'
  | 'MANUAL';

export interface GpsHealthStatus {
  isTunnelOrWeak: boolean;
  staleMs: number;
  accuracyM?: number;
}

export interface PlaceCandidate {
  id: string;
  name: string;
  address: string;
  roadAddress?: string;
  category?: string;
  location: LatLng;
  distanceM?: number;
  source: ProviderId | 'mock';
}

export const ALL_PROVIDERS: readonly ProviderId[] = ['tmap', 'naver', 'kakao'] as const;

export const PROVIDER_LABEL_KO: Record<ProviderId, string> = {
  tmap: '티맵',
  naver: '네이버',
  kakao: '카카오',
};

export const DEFAULT_PRIORITY_ORDER: readonly ProviderId[] = ['tmap', 'kakao', 'naver'] as const;
