import { haversineDistanceM, snapPointToPolyline } from './geometry';
import {
  DEFAULT_PRIORITY_ORDER,
  type GpsHealthStatus,
  type LatLng,
  type NextTurnVote,
  type NormalizedRoute,
  type ProviderId,
  type ProviderLaneObservation,
  type SnapResult,
  type TieBreakerPolicy,
  type TrackerTrigger,
} from './types';
import { voteNextTurn } from './voter';

const OFF_ROUTE_THRESHOLD_M = 45;
const OFF_ROUTE_STREAK_REQUIRED = 2;
const OFF_ROUTE_MIN_SPEED_KMH = 8;
const TURN_APPROACH_RADIUS_M = 35;
const TURN_PASSED_RADIUS_M = 45;
const PERIODIC_REFRESH_INTERVAL_MS = 75_000;
const AUTO_REQUERY_COOLDOWN_MS = 8_000;
const WEAK_GPS_ACCURACY_M = 120;
const STALE_GPS_TUNNEL_MS = 6_000;

export interface TrackerConfig {
  tieBreakerPolicy: TieBreakerPolicy;
  priorityOrder: ProviderId[];
  periodicRefreshMs?: number;
  autoRequeryCooldownMs?: number;
}

export interface TrackerTickResult {
  trigger: TrackerTrigger;
  vote: NextTurnVote;
  snaps: Partial<Record<ProviderId, SnapResult>>;
  winningSnap: SnapResult | null;
  autoRefreshCooldownRemainingMs: number;
  gpsHealth: GpsHealthStatus;
}

/**
 * Maintains 1 Hz live driving state across cached provider routes:
 * - Winning-corridor 2-tick off-route detection (frozen during weak/tunnel GPS fixes >120m)
 * - Turn completion with 8s auto-requery cooldown
 * - Immediate SKIPPED_EARLIEST_TURN re-query (bypasses cooldown) so skipped providers re-route fast
 */
export class NavigationTracker {
  private routes: NormalizedRoute[] = [];
  private offlineProviders: ProviderId[] = [];
  private laneObservations: ProviderLaneObservation[] = [];
  private lastFetchAtMs = 0;
  private lastGpsAtMs = 0;
  private lastAccuracyM: number | undefined;
  private lastSpeedKmh: number | undefined;
  private lastVote: NextTurnVote | null = null;
  private lastSnappedSeg: Partial<Record<ProviderId, number>> = {};
  private offRouteStreak = 0;
  private approachingDecisionPoint = false;
  private approachingSkippedTurn = false;
  private pendingTurnRequery = false;
  private pendingSkippedTurnRequery = false;
  private activeDecisionPoint: LatLng | null = null;
  private config: TrackerConfig;

  constructor(config?: Partial<TrackerConfig>) {
    this.config = {
      tieBreakerPolicy: config?.tieBreakerPolicy ?? 'FASTEST_ETA',
      priorityOrder: config?.priorityOrder ?? [...DEFAULT_PRIORITY_ORDER],
      periodicRefreshMs: config?.periodicRefreshMs ?? PERIODIC_REFRESH_INTERVAL_MS,
      autoRequeryCooldownMs: config?.autoRequeryCooldownMs ?? AUTO_REQUERY_COOLDOWN_MS,
    };
  }

  public updateConfig(config: Partial<TrackerConfig>): void {
    this.config = { ...this.config, ...config };
  }

  public setLaneObservations(observations: ProviderLaneObservation[]): void {
    this.laneObservations = observations;
  }

  public setRoutes(
    routes: NormalizedRoute[],
    offlineProviders: ProviderId[],
    fetchedAtMs: number,
  ): NextTurnVote {
    this.routes = routes;
    this.offlineProviders = offlineProviders;
    this.lastFetchAtMs = fetchedAtMs;
    this.lastSnappedSeg = {};
    this.offRouteStreak = 0;
    this.approachingDecisionPoint = false;
    this.approachingSkippedTurn = false;
    this.pendingTurnRequery = false;
    this.pendingSkippedTurnRequery = false;

    const vote = voteNextTurn({
      routes,
      offlineProviders,
      previousWinner: this.lastVote?.winningProvider ?? null,
      previousDecisionPoint: this.activeDecisionPoint,
      tieBreakerPolicy: this.config.tieBreakerPolicy,
      priorityOrder: this.config.priorityOrder,
      laneObservations: this.laneObservations,
    });
    this.lastVote = vote;
    this.activeDecisionPoint = vote.decisionPoint;
    return vote;
  }

  public getCurrentVote(): NextTurnVote | null {
    return this.lastVote;
  }

  public getRoutes(): NormalizedRoute[] {
    return this.routes;
  }

  public getGpsHealth(nowMs: number): GpsHealthStatus {
    const staleMs = this.lastGpsAtMs > 0 ? Math.max(0, nowMs - this.lastGpsAtMs) : 0;
    const isWeakAcc =
      typeof this.lastAccuracyM === 'number' && this.lastAccuracyM > WEAK_GPS_ACCURACY_M;
    const isStationaryWithGoodAcc =
      typeof this.lastSpeedKmh === 'number' &&
      this.lastSpeedKmh < OFF_ROUTE_MIN_SPEED_KMH &&
      typeof this.lastAccuracyM === 'number' &&
      this.lastAccuracyM <= 50;
    const isStale = !isStationaryWithGoodAcc && staleMs >= STALE_GPS_TUNNEL_MS;
    return {
      isTunnelOrWeak: isStale || isWeakAcc,
      staleMs,
      accuracyM: this.lastAccuracyM,
    };
  }

  /**
   * Lightweight GPS heartbeat for stationary jitter ticks: keeps stale-GPS timer fresh
   * without running polyline snapping, turn voting, or route re-queries.
   */
  public heartbeatGps(nowMs: number, accuracyM?: number, speedKmh?: number): GpsHealthStatus {
    this.lastGpsAtMs = nowMs;
    this.lastAccuracyM = accuracyM;
    if (typeof speedKmh === 'number' && Number.isFinite(speedKmh)) {
      this.lastSpeedKmh = speedKmh;
    }
    this.offRouteStreak = 0;
    const isWeakAcc = typeof accuracyM === 'number' && accuracyM > WEAK_GPS_ACCURACY_M;
    return {
      isTunnelOrWeak: isWeakAcc,
      staleMs: 0,
      accuracyM,
    };
  }

  private isIgnoringEarlyTurn(vote: NextTurnVote | null): boolean {
    if (!vote) return false;
    if (vote.tieBreakReason === 'IGNORE_EARLIEST_TURN') return true;
    return vote.bucket === 'STRAIGHT' && vote.dissentingProviders.length > 0;
  }

  public onGpsTick(
    gps: LatLng,
    nowMs: number,
    accuracyM?: number,
    speedKmh?: number,
  ): TrackerTickResult {
    this.lastGpsAtMs = nowMs;
    this.lastAccuracyM = accuracyM;
    if (typeof speedKmh === 'number' && Number.isFinite(speedKmh)) {
      this.lastSpeedKmh = speedKmh;
    }
    const isWeakAccuracy = typeof accuracyM === 'number' && accuracyM > WEAK_GPS_ACCURACY_M;
    const isStationary =
      typeof speedKmh === 'number' && Number.isFinite(speedKmh) && speedKmh < OFF_ROUTE_MIN_SPEED_KMH;
    const gpsHealth: GpsHealthStatus = {
      isTunnelOrWeak: isWeakAccuracy,
      staleMs: 0,
      accuracyM,
    };

    if (this.routes.length === 0) {
      const vote = voteNextTurn({
        routes: [],
        offlineProviders: this.offlineProviders,
        laneObservations: this.laneObservations,
      });
      this.lastVote = vote;
      return {
        trigger: 'INITIAL',
        vote,
        snaps: {},
        winningSnap: null,
        autoRefreshCooldownRemainingMs: 0,
        gpsHealth,
      };
    }

    const snaps: Partial<Record<ProviderId, SnapResult>> = {};
    const progressByProvider: Partial<Record<ProviderId, number>> = {};

    for (const route of this.routes) {
      const snap = snapPointToPolyline(
        gps,
        route.polyline,
        route.cumulativeDistancesM,
        route.summary.totalDurationSec,
        this.lastSnappedSeg[route.provider],
      );
      snaps[route.provider] = snap;
      this.lastSnappedSeg[route.provider] = snap.segmentIndex;
      progressByProvider[route.provider] = snap.progressAlongRouteM;
    }

    const prevVote = this.lastVote;
    const prevWinner = prevVote?.winningProvider ?? null;
    const winningSnap =
      (prevWinner ? snaps[prevWinner] : undefined) ??
      Object.values(snaps)[0] ??
      null;

    // 1. 2-tick off-route check strictly on winning corridor; frozen during weak GPS (>120m) or stationary (<8 km/h)
    const activeLateral = winningSnap?.lateralDistanceM ?? Infinity;
    if (!isWeakAccuracy && !isStationary) {
      if (activeLateral > OFF_ROUTE_THRESHOLD_M) {
        this.offRouteStreak += 1;
      } else {
        this.offRouteStreak = 0;
      }
    } else if (isStationary) {
      this.offRouteStreak = 0;
    }

    // 2. Check turn completion against active decision point
    if (this.activeDecisionPoint) {
      const distToDp = haversineDistanceM(gps, this.activeDecisionPoint);
      if (distToDp <= TURN_APPROACH_RADIUS_M) {
        this.approachingDecisionPoint = true;
        if (this.isIgnoringEarlyTurn(prevVote)) {
          this.approachingSkippedTurn = true;
        }
      } else if (this.approachingDecisionPoint && distToDp >= TURN_PASSED_RADIUS_M) {
        if (this.approachingSkippedTurn) {
          this.pendingSkippedTurnRequery = true;
        } else {
          this.pendingTurnRequery = true;
        }
        this.approachingDecisionPoint = false;
        this.approachingSkippedTurn = false;
      }
    }

    // 3. Recompute vote locally from updated progress
    const vote = voteNextTurn({
      routes: this.routes,
      progressByProvider,
      offlineProviders: this.offlineProviders,
      previousWinner: prevWinner,
      previousDecisionPoint: this.activeDecisionPoint,
      tieBreakerPolicy: this.config.tieBreakerPolicy,
      priorityOrder: this.config.priorityOrder,
      laneObservations: this.laneObservations,
    });
    this.lastVote = vote;

    if ((this.pendingTurnRequery || this.pendingSkippedTurnRequery) && vote.decisionPoint) {
      this.activeDecisionPoint = vote.decisionPoint;
    }

    // Determine refresh trigger priority:
    // OFF_ROUTE and SKIPPED_EARLIEST_TURN fire immediately (bypassing 8s cooldown)
    const elapsedSinceFetchMs = Math.max(0, nowMs - this.lastFetchAtMs);
    const cooldownMs = this.config.autoRequeryCooldownMs ?? AUTO_REQUERY_COOLDOWN_MS;
    const cooldownRemainingMs = Math.max(0, cooldownMs - elapsedSinceFetchMs);

    let trigger: TrackerTrigger = 'NONE';
    if (this.offRouteStreak >= OFF_ROUTE_STREAK_REQUIRED) {
      trigger = 'OFF_ROUTE';
      this.offRouteStreak = 0;
      this.pendingTurnRequery = false;
      this.pendingSkippedTurnRequery = false;
    } else if (this.pendingSkippedTurnRequery) {
      trigger = 'SKIPPED_EARLIEST_TURN';
      this.pendingSkippedTurnRequery = false;
      this.pendingTurnRequery = false;
    } else if (this.pendingTurnRequery && cooldownRemainingMs === 0) {
      trigger = 'TURN_COMPLETED';
      this.pendingTurnRequery = false;
    } else if (
      !isStationary &&
      this.config.periodicRefreshMs &&
      elapsedSinceFetchMs >= this.config.periodicRefreshMs &&
      cooldownRemainingMs === 0
    ) {
      trigger = 'PERIODIC_REFRESH';
    }

    return {
      trigger,
      vote,
      snaps,
      winningSnap,
      autoRefreshCooldownRemainingMs: this.pendingTurnRequery ? cooldownRemainingMs : 0,
      gpsHealth,
    };
  }
}
