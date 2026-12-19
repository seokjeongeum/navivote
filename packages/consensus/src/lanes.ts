import {
  ALL_PROVIDERS,
  DEFAULT_PRIORITY_ORDER,
  PROVIDER_LABEL_KO,
  type ConsensusStatus,
  type LaneArrow,
  type LaneSlot,
  type LaneVoteResult,
  type ProviderId,
  type ProviderLaneObservation,
  type VotedLaneSlot,
} from './types';

function mapSourceLane(
  srcLanes: LaneSlot[],
  canonicalIdx: number,
  canonicalCount: number,
  canonicalHasBus: boolean,
): LaneSlot {
  if (srcLanes.length === canonicalCount) {
    return srcLanes[canonicalIdx];
  }
  const srcHasBus = Boolean(srcLanes[0]?.isBusOnly);
  if (canonicalHasBus && srcHasBus) {
    if (canonicalIdx === 0) return srcLanes[0];
    const srcRem = srcLanes.length - 1;
    const dstRem = canonicalCount - 1;
    const rel = Math.round(((canonicalIdx - 1) / Math.max(1, dstRem - 1)) * Math.max(0, srcRem - 1));
    return srcLanes[Math.min(srcLanes.length - 1, 1 + rel)];
  }
  const rel = Math.round((canonicalIdx / Math.max(1, canonicalCount - 1)) * Math.max(0, srcLanes.length - 1));
  return srcLanes[Math.min(srcLanes.length - 1, rel)];
}

function chooseCanonicalCount(
  observations: ProviderLaneObservation[],
  priorityOrder: readonly ProviderId[],
): number {
  const counts = new Map<number, { freq: number; bestRank: number }>();
  for (const obs of observations) {
    const len = obs.lanes.length;
    const rank = priorityOrder.indexOf(obs.provider);
    const effectiveRank = rank === -1 ? 99 : rank;
    const prev = counts.get(len);
    if (!prev) {
      counts.set(len, { freq: 1, bestRank: effectiveRank });
    } else {
      prev.freq += 1;
      prev.bestRank = Math.min(prev.bestRank, effectiveRank);
    }
  }
  let bestLen = observations[0].lanes.length;
  let bestFreq = -1;
  let bestRank = 999;
  for (const [len, info] of counts) {
    if (info.freq > bestFreq || (info.freq === bestFreq && info.bestRank < bestRank)) {
      bestLen = len;
      bestFreq = info.freq;
      bestRank = info.bestRank;
    }
  }
  return bestLen;
}

function formatLaneRangeKo(indices: number[]): string {
  if (indices.length === 0) return '';
  const oneBased = indices.map((i) => i + 1);
  if (oneBased.length === 1) return `${oneBased[0]}차로 권장`;
  const contiguous = oneBased.every((v, idx) => idx === 0 || v === oneBased[idx - 1] + 1);
  if (contiguous) {
    return `${oneBased[0]}~${oneBased[oneBased.length - 1]}차로 권장`;
  }
  return `${oneBased.join('·')}차로 권장`;
}

/**
 * Pure 3-provider majority lane voting engine (zero REST APIs).
 * Combines on-device lane-bar observations from TMAP, Naver Map, and KakaoNavi
 * (via Android AccessibilityService, iOS ReplayKit broadcast, browser canvas
 * screenshot analyzer, or real-drive fixtures).
 */
export function voteLaneGuidance(
  observations: ProviderLaneObservation[],
  priorityOrder: readonly ProviderId[] = DEFAULT_PRIORITY_ORDER,
): LaneVoteResult | null {
  // Keep latest non-empty observation per provider
  const byProvider = new Map<ProviderId, ProviderLaneObservation>();
  for (const obs of observations) {
    if (!Array.isArray(obs.lanes) || obs.lanes.length === 0) continue;
    const existing = byProvider.get(obs.provider);
    if (!existing || obs.observedAt >= existing.observedAt) {
      byProvider.set(obs.provider, obs);
    }
  }

  const active = [...byProvider.values()];
  if (active.length === 0) return null;

  const participatingProviders = active.map((o) => o.provider);
  const participatingSet = new Set(participatingProviders);
  const offlineProviders = ALL_PROVIDERS.filter((p) => !participatingSet.has(p));

  const canonicalCount = chooseCanonicalCount(active, priorityOrder);
  const busVotes = active.filter((o) => o.lanes[0]?.isBusOnly).length;
  const canonicalHasBus = busVotes > active.length / 2;

  const rankOf = (p: ProviderId) => {
    const idx = priorityOrder.indexOf(p);
    return idx === -1 ? 99 : idx;
  };
  const topPriorityProvider = [...participatingProviders].sort((a, b) => rankOf(a) - rankOf(b))[0];

  const votedLanes: VotedLaneSlot[] = [];
  for (let i = 0; i < canonicalCount; i += 1) {
    const votesFor: ProviderId[] = [];
    const votesAgainst: ProviderId[] = [];
    const arrowPool = new Set<LaneArrow>();
    let slotBusVotes = 0;

    for (const obs of active) {
      const slot = mapSourceLane(obs.lanes, i, canonicalCount, canonicalHasBus);
      if (slot.isBusOnly) slotBusVotes += 1;
      for (const a of slot.arrows) arrowPool.add(a);
      if (slot.recommended) votesFor.push(obs.provider);
      else votesAgainst.push(obs.provider);
    }

    const isBusOnly = slotBusVotes > active.length / 2;
    let consensus: VotedLaneSlot['consensus'] = 'NONE';
    let recommended = false;

    if (active.length === 1) {
      recommended = votesFor.length === 1;
      consensus = recommended ? 'UNANIMOUS' : 'NONE';
    } else if (votesFor.length === active.length) {
      recommended = true;
      consensus = 'UNANIMOUS';
    } else if (votesFor.length > active.length / 2) {
      recommended = true;
      consensus = 'MAJORITY';
    } else if (votesFor.length === active.length / 2 && votesFor.length > 0) {
      consensus = 'TIE';
      recommended = votesFor.includes(topPriorityProvider);
    }

    votedLanes.push({
      index: i,
      arrows: arrowPool.size > 0 ? [...arrowPool] : ['STRAIGHT'],
      isBusOnly,
      votesFor,
      votesAgainst,
      recommended,
      consensus,
    });
  }

  const recommendedLanes = votedLanes.filter((l) => l.recommended);
  const hasAnyTie = votedLanes.some((l) => l.consensus === 'TIE');
  const allRecUnanimous =
    recommendedLanes.length > 0 && recommendedLanes.every((l) => l.consensus === 'UNANIMOUS');

  let status: ConsensusStatus;
  if (active.length === 1) {
    status = 'SINGLE_PROVIDER';
  } else if (allRecUnanimous && !hasAnyTie) {
    status = active.length === 3 ? 'UNANIMOUS' : 'MAJORITY';
  } else if (recommendedLanes.some((l) => l.consensus === 'MAJORITY' || l.consensus === 'UNANIMOUS')) {
    status = 'MAJORITY';
  } else if (hasAnyTie) {
    status = active.length === 3 ? 'TIE_3WAY' : 'TIE_2WAY';
  } else {
    status = active.length === 3 ? 'TIE_3WAY' : 'TIE_2WAY';
  }

  const distances = active
    .map((o) => o.distanceM)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d));
  const distanceM =
    distances.length > 0
      ? Math.round(distances.reduce((sum, v) => sum + v, 0) / distances.length)
      : undefined;

  const laneHint = formatLaneRangeKo(recommendedLanes.map((l) => l.index));
  const labelList = participatingProviders.map((p) => PROVIDER_LABEL_KO[p]).join('·');

  let summaryKo: string;
  if (status === 'SINGLE_PROVIDER') {
    summaryKo = `${labelList} 차로 단독 (${laneHint || '차로 확인'})`;
  } else if (status === 'UNANIMOUS') {
    summaryKo = `3사 차로 만장일치${laneHint ? ` (${laneHint})` : ''}`;
  } else if (status === 'MAJORITY') {
    const leadVotes = recommendedLanes[0]?.votesFor ?? participatingProviders;
    const agreeLabel = leadVotes.map((p) => PROVIDER_LABEL_KO[p]).join('·');
    summaryKo = `${agreeLabel} 차로 일치 (${leadVotes.length}/${active.length})${laneHint ? ` · ${laneHint}` : ''}`;
  } else {
    summaryKo = `차로 동률 — ${PROVIDER_LABEL_KO[topPriorityProvider]} 기준${laneHint ? ` (${laneHint})` : ''}`;
  }

  return {
    status,
    participatingProviders,
    offlineProviders,
    distanceM,
    lanes: votedLanes,
    summaryKo,
  };
}
