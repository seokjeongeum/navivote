import {
  angleDiffDeg,
  bearingDeg,
  haversineDistanceM,
  interpolateAlongPolyline,
  maneuverFromAngle,
  minDistanceToPolylineM,
  resamplePolylineForward,
  signedAngleDiffDeg,
  slicePolylineFromDistance,
  toManeuverBucket,
} from './geometry';
import { voteLaneGuidance } from './lanes';
import { isTunnelOrUnderpassText, normalizeRoadName } from './normalizers';
import {
  ALL_PROVIDERS,
  DEFAULT_PRIORITY_ORDER,
  PROVIDER_LABEL_KO,
  type ConsensusStatus,
  type LatLng,
  type ManeuverBucket,
  type ManeuverType,
  type NextTurnVote,
  type NormalizedRoute,
  type NormalizedStep,
  type ProviderId,
  type ProviderLaneObservation,
  type ProviderVoteOption,
  type SecondaryTurnHint,
  type TieBreakerPolicy,
  type TieBreakReason,
  type VoteCluster,
  type VoteInput,
} from './types';

const RESAMPLE_STEP_M = 20;
const LOOKAHEAD_MAX_M = 3000;
const DIVERGENCE_THRESHOLD_M = 30;
const STEP_ANCHOR_WINDOW_M = 85;
const IMMEDIATE_OFFSETS_M = [30, 55, 85];
const OUTGOING_OFFSETS_M = [60, 110, 170, 240];
const IMMEDIATE_STRAIGHT_MEAN_MATCH_M = 25;
const IMMEDIATE_STRAIGHT_MAX_MATCH_M = 35;
const CORRIDOR_MEAN_MATCH_M = 35;
const CORRIDOR_MAX_MATCH_M = 55;
const CONTINUITY_ANCHOR_TOLERANCE_M = 75;
const CONTINUITY_MAX_ETA_PENALTY_SEC = 120;
const TUNNEL_STRAIGHT_ANGLE_DEG = 28;
const TUNNEL_CONTEXT_LOOKAHEAD_M = 500;
const SPLIT_SENSITIVE_BUCKETS = new Set<ManeuverBucket>([
  'HIGHWAY_ENTER',
  'HIGHWAY_EXIT',
  'UTURN',
]);

const MANEUVER_KO: Record<ManeuverType, string> = {
  STRAIGHT: '직진',
  SLIGHT_LEFT: '왼쪽 방향',
  LEFT: '좌회전',
  SHARP_LEFT: '급좌회전',
  SLIGHT_RIGHT: '오른쪽 방향',
  RIGHT: '우회전',
  SHARP_RIGHT: '급우회전',
  UTURN: '유턴',
  HIGHWAY_ENTER: '고속도로 진입',
  HIGHWAY_EXIT: '고속도로 출구',
  ROUNDABOUT: '회전교차로',
  DESTINATION: '목적지 도착',
  OTHER: '안내 지점',
};

export function maneuverToKo(maneuver: ManeuverType): string {
  return MANEUVER_KO[maneuver] ?? '직진';
}

function turnDeltaAtDistance(route: NormalizedRoute, cumM: number): number {
  const totalLen =
    route.cumulativeDistancesM[route.cumulativeDistancesM.length - 1] ?? route.summary.totalDistanceM;
  const clamped = Math.max(0, Math.min(totalLen, cumM));
  const incomingPt = interpolateAlongPolyline(
    route.polyline,
    route.cumulativeDistancesM,
    Math.max(0, clamped - 35),
  ).point;
  const anchorInterp = interpolateAlongPolyline(route.polyline, route.cumulativeDistancesM, clamped);
  const outgoingPt = interpolateAlongPolyline(
    route.polyline,
    route.cumulativeDistancesM,
    Math.min(totalLen, clamped + 85),
  ).point;

  const inB =
    haversineDistanceM(incomingPt, anchorInterp.point) > 3
      ? bearingDeg(incomingPt, anchorInterp.point)
      : anchorInterp.bearingDeg;
  const outB =
    haversineDistanceM(anchorInterp.point, outgoingPt) > 3
      ? bearingDeg(anchorInterp.point, outgoingPt)
      : anchorInterp.bearingDeg;
  return signedAngleDiffDeg(inB, outB);
}

/** True when a step is merely announcing a straight-through tunnel or underpass (지하차도/터널). */
function isStraightThroughTunnelStep(route: NormalizedRoute, step: NormalizedStep): boolean {
  if (step.maneuver === 'DESTINATION') return false;
  if (!isTunnelOrUnderpassText(step.roadName, step.instruction)) return false;
  if (
    step.maneuver !== 'STRAIGHT' &&
    step.maneuver !== 'OTHER' &&
    step.maneuver !== 'SLIGHT_LEFT' &&
    step.maneuver !== 'SLIGHT_RIGHT'
  ) {
    return false;
  }
  return Math.abs(turnDeltaAtDistance(route, step.cumulativeDistanceM)) < TUNNEL_STRAIGHT_ANGLE_DEG;
}

function isSignificantTurn(route: NormalizedRoute, step: NormalizedStep): boolean {
  if (step.maneuver === 'STRAIGHT' || step.maneuver === 'OTHER') return false;
  if (isStraightThroughTunnelStep(route, step)) return false;
  return true;
}

function remainingEtaSec(route: NormalizedRoute, progressM: number): number {
  const total = route.cumulativeDistancesM[route.cumulativeDistancesM.length - 1] ?? route.summary.totalDistanceM;
  if (total <= 0) return route.summary.totalDurationSec;
  const ratio = Math.max(0, Math.min(1, (total - progressM) / total));
  return Math.round(route.summary.totalDurationSec * ratio);
}

function remainingDistM(route: NormalizedRoute, progressM: number): number {
  const total = route.cumulativeDistancesM[route.cumulativeDistancesM.length - 1] ?? route.summary.totalDistanceM;
  return Math.max(0, Math.round(total - progressM));
}

function findUpcomingTunnelContext(
  routes: NormalizedRoute[],
  progressByProvider: Partial<Record<ProviderId, number>>,
): string | null {
  let bestAhead = Infinity;
  let bestLabel: string | null = null;
  for (const r of routes) {
    const start = progressByProvider[r.provider] ?? 0;
    for (const s of r.steps) {
      const ahead = s.cumulativeDistanceM - start;
      if (ahead < -40 || ahead > TUNNEL_CONTEXT_LOOKAHEAD_M) continue;
      if (isTunnelOrUnderpassText(s.roadName, s.instruction)) {
        if (Math.abs(ahead) < bestAhead) {
          bestAhead = Math.abs(ahead);
          const raw = (s.roadName || s.instruction).trim();
          bestLabel = raw.endsWith('통과') ? raw : `${raw} 통과`;
        }
      }
    }
  }
  return bestLabel;
}

function findNextSignificantTurnAhead(route: NormalizedRoute, fromCumM: number): NormalizedStep | null {
  let destFallback: NormalizedStep | null = null;
  for (const s of route.steps) {
    const ahead = s.cumulativeDistanceM - fromCumM;
    if (ahead < 15) continue;
    if (s.maneuver === 'DESTINATION') {
      if (!destFallback) destFallback = s;
      continue;
    }
    if (isSignificantTurn(route, s)) {
      return s;
    }
  }
  return destFallback;
}

function findSecondaryTurn(
  route: NormalizedRoute,
  progressM: number,
  primaryAnchorAheadM: number,
): SecondaryTurnHint | null {
  const primaryCumM = progressM + primaryAnchorAheadM;
  for (const s of route.steps) {
    const afterPrimary = s.cumulativeDistanceM - primaryCumM;
    if (afterPrimary < 35) continue;
    if (isSignificantTurn(route, s)) {
      return {
        maneuver: s.maneuver,
        roadName: s.roadName,
        distanceAfterPrimaryM: Math.round(afterPrimary),
        totalDistanceAheadM: Math.max(0, Math.round(s.cumulativeDistanceM - progressM)),
      };
    }
  }
  return null;
}

function findFirstDivergenceAheadM(
  routes: NormalizedRoute[],
  progressByProvider: Partial<Record<ProviderId, number>>,
): number | null {
  if (routes.length < 2) return null;
  const sampled = routes.map((r) => {
    const start = progressByProvider[r.provider] ?? 0;
    return {
      provider: r.provider,
      samples: resamplePolylineForward(r.polyline, r.cumulativeDistancesM, start, RESAMPLE_STEP_M, LOOKAHEAD_MAX_M),
      remainingLine: slicePolylineFromDistance(r.polyline, r.cumulativeDistancesM, start),
    };
  });

  const minSamples = Math.min(...sampled.map((s) => s.samples.length));
  for (let idx = 1; idx < minSamples; idx += 1) {
    for (let i = 0; i < sampled.length; i += 1) {
      for (let j = i + 1; j < sampled.length; j += 1) {
        const dA = minDistanceToPolylineM(sampled[i].samples[idx].point, sampled[j].remainingLine);
        const dB = minDistanceToPolylineM(sampled[j].samples[idx].point, sampled[i].remainingLine);
        if (Math.max(dA, dB) > DIVERGENCE_THRESHOLD_M) {
          return sampled[i].samples[idx].distAheadM;
        }
      }
    }
  }
  return null;
}

function findFirstTurnAheadM(
  routes: NormalizedRoute[],
  progressByProvider: Partial<Record<ProviderId, number>>,
): number | null {
  let minTurn: number | null = null;
  let minDest: number | null = null;

  for (const r of routes) {
    const start = progressByProvider[r.provider] ?? 0;
    for (const s of r.steps) {
      const ahead = s.cumulativeDistanceM - start;
      if (ahead < 15) continue;
      if (s.maneuver === 'DESTINATION') {
        if (minDest === null || ahead < minDest) minDest = ahead;
        continue;
      }
      if (isSignificantTurn(r, s)) {
        if (minTurn === null || ahead < minTurn) minTurn = ahead;
        break;
      }
    }
  }
  return minTurn ?? minDest;
}

function buildVoteOption(
  route: NormalizedRoute,
  progressM: number,
  anchorDistAheadM: number,
): ProviderVoteOption {
  const totalLen =
    route.cumulativeDistancesM[route.cumulativeDistancesM.length - 1] ?? route.summary.totalDistanceM;
  const targetCumM = Math.min(totalLen, progressM + anchorDistAheadM);

  const incomingPt = interpolateAlongPolyline(
    route.polyline,
    route.cumulativeDistancesM,
    Math.max(0, targetCumM - 35),
  ).point;
  const anchorInterp = interpolateAlongPolyline(route.polyline, route.cumulativeDistancesM, targetCumM);
  const outgoingRefInterp = interpolateAlongPolyline(
    route.polyline,
    route.cumulativeDistancesM,
    Math.min(totalLen, targetCumM + 80),
  );

  const incomingBearing =
    haversineDistanceM(incomingPt, anchorInterp.point) > 3
      ? bearingDeg(incomingPt, anchorInterp.point)
      : anchorInterp.bearingDeg;
  const outgoingBearing =
    haversineDistanceM(anchorInterp.point, outgoingRefInterp.point) > 3
      ? bearingDeg(anchorInterp.point, outgoingRefInterp.point)
      : anchorInterp.bearingDeg;
  const turnDelta = signedAngleDiffDeg(incomingBearing, outgoingBearing);

  // Match nearest significant step within window around targetCumM
  let matchedStep: NormalizedStep | null = null;
  let bestDelta = Infinity;
  for (const step of route.steps) {
    const delta = Math.abs(step.cumulativeDistanceM - targetCumM);
    if (delta <= STEP_ANCHOR_WINDOW_M && isSignificantTurn(route, step) && delta < bestDelta) {
      bestDelta = delta;
      matchedStep = step;
    }
  }
  // Fallback to any non-tunnel step within tight +/-35m if no significant turn matched
  if (!matchedStep) {
    for (const step of route.steps) {
      const delta = Math.abs(step.cumulativeDistanceM - targetCumM);
      if (delta <= 35 && !isStraightThroughTunnelStep(route, step) && delta < bestDelta) {
        bestDelta = delta;
        matchedStep = step;
      }
    }
  }

  let maneuver: ManeuverType = matchedStep?.maneuver ?? 'STRAIGHT';
  if ((maneuver === 'STRAIGHT' || maneuver === 'OTHER') && Math.abs(turnDelta) > 35) {
    maneuver = maneuverFromAngle(turnDelta);
  }

  const bucket = toManeuverBucket(maneuver);
  const roadName = matchedStep?.roadName || '';
  const instruction =
    matchedStep?.instruction ||
    (roadName ? `${roadName} 방면 ${maneuverToKo(maneuver)}` : maneuverToKo(maneuver));

  const immediateCorridor = IMMEDIATE_OFFSETS_M.map(
    (offset) =>
      interpolateAlongPolyline(
        route.polyline,
        route.cumulativeDistancesM,
        Math.min(totalLen, targetCumM + offset),
      ).point,
  );
  const outgoingCorridor = OUTGOING_OFFSETS_M.map(
    (offset) =>
      interpolateAlongPolyline(
        route.polyline,
        route.cumulativeDistancesM,
        Math.min(totalLen, targetCumM + offset),
      ).point,
  );

  const distToTurn = matchedStep
    ? Math.max(0, Math.round(matchedStep.cumulativeDistanceM - progressM))
    : Math.max(0, Math.round(anchorDistAheadM));

  const nextSigStep = findNextSignificantTurnAhead(route, progressM);
  const nextTurnAheadM = nextSigStep
    ? Math.max(0, Math.round(nextSigStep.cumulativeDistanceM - progressM))
    : null;

  return {
    provider: route.provider,
    maneuver,
    bucket,
    roadName,
    instruction,
    distanceToTurnM: distToTurn,
    nextTurnAheadM,
    remainingDistanceM: remainingDistM(route, progressM),
    remainingDurationSec: remainingEtaSec(route, progressM),
    outgoingBearingDeg: outgoingBearing,
    immediateCorridor,
    outgoingCorridor,
  };
}

function measureCorridorDist(a: LatLng[], b: LatLng[]): { meanDist: number; maxDist: number } {
  const len = Math.min(a.length, b.length);
  if (len === 0) return { meanDist: Infinity, maxDist: Infinity };
  let sumDist = 0;
  let maxDist = 0;
  for (let i = 0; i < len; i += 1) {
    const d = haversineDistanceM(a[i], b[i]);
    sumDist += d;
    if (d > maxDist) maxDist = d;
  }
  return { meanDist: sumDist / len, maxDist };
}

function corridorsMatch(a: ProviderVoteOption, b: ProviderVoteOption): boolean {
  if (a.bucket === 'DESTINATION' && b.bucket === 'DESTINATION') {
    return true;
  }

  const roadA = normalizeRoadName(a.roadName);
  const roadB = normalizeRoadName(b.roadName);
  const roadMatchExactOrSub =
    Boolean(roadA && roadB) && (roadA === roadB || roadA.includes(roadB) || roadB.includes(roadA));
  const roadCompatible = !roadA || !roadB || roadMatchExactOrSub;

  // Guard against false agreement on parallel ramps, overpasses, frontage roads, or U-turns
  const isSplitSensitive = SPLIT_SENSITIVE_BUCKETS.has(a.bucket) || SPLIT_SENSITIVE_BUCKETS.has(b.bucket);
  if (isSplitSensitive && a.bucket !== b.bucket && !roadMatchExactOrSub) {
    return false;
  }

  // First-turn bucket equality (LEFT / RIGHT / STRAIGHT / ROUNDABOUT) always clusters as majority
  // even when downstream corridors diverge >55m or provider road names differ.
  if (!isSplitSensitive && a.bucket === b.bucket) {
    return true;
  }

  // Immediate post-junction match for two providers continuing STRAIGHT past an early turn
  // (e.g., TMAP turns at 100m, while Naver turns at 200m and Kakao turns at 300m -> both go STRAIGHT at 100m)
  if (a.bucket === 'STRAIGHT' && b.bucket === 'STRAIGHT') {
    const imm = measureCorridorDist(a.immediateCorridor, b.immediateCorridor);
    const bearingGap = angleDiffDeg(a.outgoingBearingDeg, b.outgoingBearingDeg);
    if (
      imm.meanDist <= IMMEDIATE_STRAIGHT_MEAN_MATCH_M &&
      imm.maxDist <= IMMEDIATE_STRAIGHT_MAX_MATCH_M &&
      bearingGap <= 20
    ) {
      return true;
    }
  }

  const len = Math.min(a.outgoingCorridor.length, b.outgoingCorridor.length);
  if (len === 0) return a.bucket === b.bucket;

  const { meanDist, maxDist } = measureCorridorDist(a.outgoingCorridor, b.outgoingCorridor);

  if (meanDist <= CORRIDOR_MEAN_MATCH_M && maxDist <= CORRIDOR_MAX_MATCH_M) {
    return true;
  }

  // Allow slightly wider multi-lane carriageway separation when outgoing bearing and maneuver match closely
  const bearingGap = angleDiffDeg(a.outgoingBearingDeg, b.outgoingBearingDeg);

  return meanDist <= 55 && bearingGap <= 22 && a.bucket === b.bucket && roadCompatible;
}

function sortByPriorityAndEta(
  options: ProviderVoteOption[],
  policy: TieBreakerPolicy,
  priorityOrder: readonly ProviderId[],
): ProviderVoteOption[] {
  const rank = (p: ProviderId) => {
    const idx = priorityOrder.indexOf(p);
    return idx === -1 ? 99 : idx;
  };
  return [...options].sort((a, b) => {
    if (policy === 'FASTEST_ETA') {
      const etaDiff = a.remainingDurationSec - b.remainingDurationSec;
      if (Math.abs(etaDiff) > 5) return etaDiff;
    }
    return rank(a.provider) - rank(b.provider);
  });
}

function pickPreferredRepresentative(
  a: ProviderVoteOption,
  b: ProviderVoteOption,
  policy: TieBreakerPolicy,
  priorityOrder: readonly ProviderId[],
): ProviderVoteOption {
  const explicitScore = (opt: ProviderVoteOption) => {
    let score = 0;
    if (opt.maneuver !== 'STRAIGHT' && opt.maneuver !== 'OTHER') score += 2;
    if (normalizeRoadName(opt.roadName).length > 0) score += 1;
    return score;
  };
  const diff = explicitScore(b) - explicitScore(a);
  if (diff !== 0) return diff > 0 ? b : a;
  return sortByPriorityAndEta([a, b], policy, priorityOrder)[0];
}

function clusterOptions(
  options: ProviderVoteOption[],
  policy: TieBreakerPolicy,
  priorityOrder: readonly ProviderId[],
): VoteCluster[] {
  const clusters: VoteCluster[] = [];
  for (const opt of options) {
    const existing = clusters.find((c) => corridorsMatch(c.representative, opt));
    if (existing) {
      existing.providers.push(opt.provider);
      existing.representative = pickPreferredRepresentative(
        existing.representative,
        opt,
        policy,
        priorityOrder,
      );
    } else {
      clusters.push({
        providers: [opt.provider],
        representative: opt,
      });
    }
  }

  // Sort clusters descending by vote count, then tie-breaker preference
  return clusters.sort((a, b) => {
    if (b.providers.length !== a.providers.length) {
      return b.providers.length - a.providers.length;
    }
    const [best] = sortByPriorityAndEta([a.representative, b.representative], policy, priorityOrder);
    return best.provider === a.representative.provider ? -1 : 1;
  });
}

function formatProviderNames(providers: ProviderId[]): string {
  return providers.map((p) => PROVIDER_LABEL_KO[p]).join(' · ');
}

function emptyVote(offlineProviders: ProviderId[]): NextTurnVote {
  return {
    status: 'NO_ROUTE',
    tieBreakReason: 'NONE',
    winningProvider: null,
    skippedEarliestProvider: null,
    agreeingProviders: [],
    dissentingProviders: [],
    offlineProviders,
    decisionPoint: null,
    anchorDistanceAheadM: 0,
    maneuver: 'OTHER',
    bucket: 'STRAIGHT',
    roadName: '',
    instruction: '사용 가능한 경로가 없습니다',
    distanceToTurnM: 0,
    remainingDistanceM: 0,
    remainingDurationSec: 0,
    secondaryTurn: null,
    tunnelContext: null,
    laneVote: null,
    providerVotes: [],
    clusters: [],
    summaryKo: '경로 수신 실패 (모든 공급자 응답 없음)',
  };
}

function collectLaneObservations(input: VoteInput): ProviderLaneObservation[] {
  if (Array.isArray(input.laneObservations) && input.laneObservations.length > 0) {
    return input.laneObservations;
  }
  const fromRoutes: ProviderLaneObservation[] = [];
  for (const r of input.routes) {
    if (r.mockLaneObservation) fromRoutes.push(r.mockLaneObservation);
  }
  return fromRoutes;
}

/**
 * Votes on the immediate next turn/decision point across available normalized routes.
 * Filters straight-through tunnel/underpass noise, aligns staggered turns via immediate
 * post-junction corridors, applies IGNORE_EARLIEST_TURN on 1-1-1 ties, computes
 * secondary (next-after-next) turn lookahead, and votes on on-device lane observations.
 */
export function voteNextTurn(input: VoteInput): NextTurnVote {
  const {
    routes,
    progressByProvider = {},
    previousWinner = null,
    previousDecisionPoint = null,
    tieBreakerPolicy = 'FASTEST_ETA',
    priorityOrder = DEFAULT_PRIORITY_ORDER,
  } = input;

  const presentSet = new Set(routes.map((r) => r.provider));
  const offlineProviders =
    input.offlineProviders ?? ALL_PROVIDERS.filter((p) => !presentSet.has(p));

  if (routes.length === 0) {
    return emptyVote(offlineProviders);
  }

  const tunnelContext = findUpcomingTunnelContext(routes, progressByProvider);
  const laneVote = voteLaneGuidance(collectLaneObservations(input), priorityOrder);

  const divergenceAhead = findFirstDivergenceAheadM(routes, progressByProvider);
  const firstTurnAhead = findFirstTurnAheadM(routes, progressByProvider);

  let anchorDistAheadM = 0;
  if (divergenceAhead !== null && firstTurnAhead !== null) {
    if (divergenceAhead <= firstTurnAhead + 60) {
      const candidateAnchor = Math.max(0, divergenceAhead - 25);
      anchorDistAheadM =
        Math.abs(firstTurnAhead - candidateAnchor) <= 75 ? firstTurnAhead : candidateAnchor;
    } else {
      anchorDistAheadM = firstTurnAhead;
    }
  } else if (firstTurnAhead !== null) {
    anchorDistAheadM = firstTurnAhead;
  } else if (divergenceAhead !== null) {
    anchorDistAheadM = Math.max(0, divergenceAhead - 25);
  }

  const providerVotes = routes.map((r) =>
    buildVoteOption(r, progressByProvider[r.provider] ?? 0, anchorDistAheadM),
  );
  const clusters = clusterOptions(providerVotes, tieBreakerPolicy, priorityOrder);

  // Single provider edge case
  if (routes.length === 1) {
    const solo: ProviderVoteOption = { ...providerVotes[0], etaDeltaFromWinnerSec: 0 };
    const soloRoute = routes[0];
    const soloStart = progressByProvider[solo.provider] ?? 0;
    const dp = interpolateAlongPolyline(
      soloRoute.polyline,
      soloRoute.cumulativeDistancesM,
      soloStart + anchorDistAheadM,
    ).point;
    const primaryAnchorForSecondaryM = Math.max(anchorDistAheadM, solo.distanceToTurnM);
    const secondaryTurn = findSecondaryTurn(soloRoute, soloStart, primaryAnchorForSecondaryM);
    return {
      status: 'SINGLE_PROVIDER',
      tieBreakReason: 'SINGLE_AVAILABLE',
      winningProvider: solo.provider,
      skippedEarliestProvider: null,
      agreeingProviders: [solo.provider],
      dissentingProviders: [],
      offlineProviders,
      decisionPoint: dp,
      anchorDistanceAheadM: Math.round(anchorDistAheadM),
      maneuver: solo.maneuver,
      bucket: solo.bucket,
      roadName: solo.roadName,
      instruction: solo.instruction,
      distanceToTurnM: solo.distanceToTurnM,
      remainingDistanceM: solo.remainingDistanceM,
      remainingDurationSec: solo.remainingDurationSec,
      secondaryTurn,
      tunnelContext,
      laneVote,
      providerVotes: [solo],
      clusters: [{ providers: [solo.provider], representative: solo }],
      summaryKo: `${PROVIDER_LABEL_KO[solo.provider]} 단독 안내 (1/${ALL_PROVIDERS.length})`,
    };
  }

  const topCluster = clusters[0];
  let status: ConsensusStatus;
  let tieBreakReason: TieBreakReason = 'NONE';
  let chosenCluster = topCluster;
  let skippedEarliestProvider: ProviderId | null = null;

  if (clusters.length === 1) {
    status = routes.length === 3 ? 'UNANIMOUS' : 'MAJORITY';
  } else if (topCluster.providers.length >= 2) {
    status = 'MAJORITY';
  } else {
    // 1-1-1 or 1-1 tie
    status = routes.length === 3 ? 'TIE_3WAY' : 'TIE_2WAY';

    const fastestEta = Math.min(...providerVotes.map((v) => v.remainingDurationSec));
    const prevCluster = previousWinner
      ? clusters.find((c) => c.providers.includes(previousWinner))
      : undefined;
    const prevVote = prevCluster?.representative;

    const sameDecisionArea =
      !previousDecisionPoint ||
      (() => {
        const prevRoute = routes.find((r) => r.provider === previousWinner);
        if (!prevRoute) return true;
        const pStart = progressByProvider[prevRoute.provider] ?? 0;
        const dp = interpolateAlongPolyline(
          prevRoute.polyline,
          prevRoute.cumulativeDistancesM,
          pStart + anchorDistAheadM,
        ).point;
        return haversineDistanceM(dp, previousDecisionPoint) <= CONTINUITY_ANCHOR_TOLERANCE_M || anchorDistAheadM <= 250;
      })();

    if (
      prevCluster &&
      prevVote &&
      sameDecisionArea &&
      prevVote.remainingDurationSec - fastestEta <= CONTINUITY_MAX_ETA_PENALTY_SEC
    ) {
      chosenCluster = prevCluster;
      tieBreakReason = 'CONTINUITY_HYSTERESIS';
    } else if (status === 'TIE_3WAY') {
      // 1-1-1 tie-breaker: ignore the earliest turn so that provider recalculates after passing it.
      const straightCluster = clusters.find((c) => c.representative.bucket === 'STRAIGHT');
      const turningClusters = clusters
        .filter((c) => c.representative.bucket !== 'STRAIGHT')
        .sort(
          (a, b) =>
            (a.representative.nextTurnAheadM ?? a.representative.distanceToTurnM) -
            (b.representative.nextTurnAheadM ?? b.representative.distanceToTurnM),
        );

      const hasStrictlyEarliestTurn =
        turningClusters.length >= 2 &&
        ((turningClusters[1].representative.nextTurnAheadM ?? turningClusters[1].representative.distanceToTurnM) -
          (turningClusters[0].representative.nextTurnAheadM ?? turningClusters[0].representative.distanceToTurnM)) >=
          30;

      if (straightCluster && turningClusters.length > 0) {
        chosenCluster = straightCluster;
        skippedEarliestProvider = turningClusters[0].representative.provider;
        tieBreakReason = 'IGNORE_EARLIEST_TURN';
      } else if (hasStrictlyEarliestTurn) {
        skippedEarliestProvider = turningClusters[0].representative.provider;
        const remainingClusters = clusters.filter(
          (c) => c.representative.provider !== skippedEarliestProvider,
        );
        const [best] = sortByPriorityAndEta(
          remainingClusters.map((c) => c.representative),
          tieBreakerPolicy,
          priorityOrder,
        );
        chosenCluster =
          remainingClusters.find((c) => c.representative.provider === best.provider) ?? topCluster;
        tieBreakReason = 'IGNORE_EARLIEST_TURN';
      } else {
        tieBreakReason = tieBreakerPolicy === 'FASTEST_ETA' ? 'FASTEST_ETA' : 'PROVIDER_PRIORITY';
      }
    } else {
      tieBreakReason = tieBreakerPolicy === 'FASTEST_ETA' ? 'FASTEST_ETA' : 'PROVIDER_PRIORITY';
    }
  }

  const winnerOption = chosenCluster.representative;
  const winnerEta = winnerOption.remainingDurationSec;
  const annotatedProviderVotes: ProviderVoteOption[] = providerVotes.map((opt) => ({
    ...opt,
    etaDeltaFromWinnerSec: opt.remainingDurationSec - winnerEta,
  }));
  const annotatedClusters: VoteCluster[] = clusters.map((c) => ({
    providers: c.providers,
    representative: {
      ...c.representative,
      etaDeltaFromWinnerSec: c.representative.remainingDurationSec - winnerEta,
    },
  }));
  const winningRoute = routes.find((r) => r.provider === winnerOption.provider)!;
  const winStart = progressByProvider[winningRoute.provider] ?? 0;
  const decisionPoint = interpolateAlongPolyline(
    winningRoute.polyline,
    winningRoute.cumulativeDistancesM,
    winStart + anchorDistAheadM,
  ).point;
  const primaryAnchorForSecondaryM = Math.max(anchorDistAheadM, winnerOption.distanceToTurnM);
  const secondaryTurn = findSecondaryTurn(winningRoute, winStart, primaryAnchorForSecondaryM);

  const agreeingProviders = [...chosenCluster.providers];
  const agreeingSet = new Set(agreeingProviders);
  const dissentingProviders = annotatedProviderVotes
    .map((v) => v.provider)
    .filter((p) => !agreeingSet.has(p));

  let summaryKo: string;
  if (status === 'UNANIMOUS') {
    summaryKo = `3사 만장일치 (${formatProviderNames(agreeingProviders)})`;
  } else if (status === 'MAJORITY') {
    summaryKo = `${formatProviderNames(agreeingProviders)} 일치 (${agreeingProviders.length}/${routes.length})`;
  } else if (tieBreakReason === 'IGNORE_EARLIEST_TURN' && skippedEarliestProvider) {
    summaryKo = `1-1-1 동률 — 최단 회전(${PROVIDER_LABEL_KO[skippedEarliestProvider]}) 무시 후 ${PROVIDER_LABEL_KO[winnerOption.provider]} 통과·재투표`;
  } else {
    const reasonLabel =
      tieBreakReason === 'CONTINUITY_HYSTERESIS'
        ? '기존 경로 연속성 유지'
        : tieBreakReason === 'FASTEST_ETA'
          ? '최단 시간 기준'
          : '우선순위 기준';
    summaryKo = `의견 동률 — ${PROVIDER_LABEL_KO[winnerOption.provider]} 선택 (${reasonLabel})`;
  }

  return {
    status,
    tieBreakReason,
    winningProvider: winnerOption.provider,
    skippedEarliestProvider,
    agreeingProviders,
    dissentingProviders,
    offlineProviders,
    decisionPoint,
    anchorDistanceAheadM: Math.round(anchorDistAheadM),
    maneuver: winnerOption.maneuver,
    bucket: winnerOption.bucket,
    roadName: winnerOption.roadName,
    instruction: winnerOption.instruction,
    distanceToTurnM: winnerOption.distanceToTurnM,
    remainingDistanceM: winnerOption.remainingDistanceM,
    remainingDurationSec: winnerOption.remainingDurationSec,
    secondaryTurn,
    tunnelContext,
    laneVote,
    providerVotes: annotatedProviderVotes,
    clusters: annotatedClusters,
    summaryKo,
  };
}
