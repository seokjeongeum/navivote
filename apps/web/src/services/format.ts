import type {
  ConsensusStatus,
  NearbyPoiCategory,
  ProviderId,
  RoutePreference,
  TieBreakReason,
} from '@navivote/consensus';

export const PROVIDER_COLOR: Record<ProviderId, string> = {
  tmap: '#3b82f6',
  naver: '#22c55e',
  kakao: '#f59e0b',
};

export const PREFERENCE_LABEL_KO: Record<RoutePreference, string> = {
  RECOMMENDED: '추천',
  FASTEST: '최단시간',
  TOLL_FREE: '무료도로',
  HIGHWAY_FIRST: '고속도로',
};

export const NEARBY_CATEGORY_LABEL_KO: Record<NearbyPoiCategory, string> = {
  gas: '주유소',
  ev: '전기차',
  parking: '주차장',
  rest: '휴게소',
};

export const STATUS_LABEL_KO: Record<ConsensusStatus, string> = {
  UNANIMOUS: '3/3 만장일치',
  MAJORITY: '2/3 다수결',
  TIE_3WAY: '1-1-1 동률',
  TIE_2WAY: '1-1 동률',
  SINGLE_PROVIDER: '단독 안내',
  NO_ROUTE: '경로 없음',
};

export function formatConsensusStatusKo(
  status: ConsensusStatus,
  agreeingCount: number,
  totalOnlineCount: number,
): string {
  if (status === 'UNANIMOUS') return '3/3 만장일치';
  if (status === 'MAJORITY') {
    if (totalOnlineCount > 0 && agreeingCount === totalOnlineCount) {
      return `${agreeingCount}/${totalOnlineCount} 일치`;
    }
    return `${agreeingCount}/${Math.max(totalOnlineCount, 3)} 다수결`;
  }
  return STATUS_LABEL_KO[status];
}

export const TIE_REASON_KO: Record<TieBreakReason, string> = {
  NONE: '',
  CONTINUITY_HYSTERESIS: '연속성 유지',
  IGNORE_EARLIEST_TURN: '최단회전 무시',
  FASTEST_ETA: '최단 ETA',
  PROVIDER_PRIORITY: '우선순위',
  SINGLE_AVAILABLE: '1사 응답',
};

export function formatDistanceKo(meters: number): string {
  const m = Math.max(0, Math.round(meters));
  if (m >= 1000) {
    return `${(m / 1000).toFixed(1)} km`;
  }
  if (m >= 100) {
    return `${Math.round(m / 10) * 10} m`;
  }
  return `${m} m`;
}

export function formatDurationKo(seconds: number): string {
  const sec = Math.max(0, Math.round(seconds));
  const min = Math.round(sec / 60);
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const r = min % 60;
    return r > 0 ? `${h}시간 ${r}분` : `${h}시간`;
  }
  if (min <= 0 && sec > 0) return '1분 미만';
  return `${min}분`;
}

export function formatEtaDeltaKo(deltaSec: number | undefined, isWinner: boolean): string {
  if (isWinner) return '기준';
  if (deltaSec === undefined || Math.abs(deltaSec) < 30) return '동일';
  const mins = Math.round(Math.abs(deltaSec) / 60);
  const label = mins === 0 ? `${Math.abs(Math.round(deltaSec))}초` : `${mins}분`;
  return deltaSec < 0 ? `${label} 빠름` : `+${label}`;
}

export function formatTollKo(krw: number): string {
  if (!krw || krw <= 0) return '무료';
  return `${krw.toLocaleString('ko-KR')}원`;
}

export function formatTimeKo(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatArrivalClockKo(remainingSec: number, nowMs = Date.now()): string {
  const etaDate = new Date(nowMs + Math.max(0, remainingSec) * 1000);
  const h24 = etaDate.getHours();
  const min = String(etaDate.getMinutes()).padStart(2, '0');
  const period = h24 < 12 ? '오전' : '오후';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${period} ${h12}:${min}`;
}
