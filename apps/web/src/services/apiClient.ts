import type {
  LatLng,
  PlaceCandidate,
  ProviderError,
  ProviderId,
  ProviderLaneObservation,
  RoutePreference,
  TieBreakerPolicy,
} from '@navivote/consensus';
import type { ApiMode, ConsensusResponse, HealthResponse } from '../types/app';

function resolveBaseUrl(overrideUrl: string): string {
  const cleaned = overrideUrl.trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
  return envBase.replace(/\/+$/, '');
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `서버 오류 (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export async function fetchHealth(apiBaseUrl: string): Promise<HealthResponse> {
  const base = resolveBaseUrl(apiBaseUrl);
  const res = await fetch(`${base}/health`);
  return readJson<HealthResponse>(res);
}

export async function searchPlaces(params: {
  apiBaseUrl: string;
  query: string;
  mode: ApiMode;
  near?: LatLng;
}): Promise<{ mode: ApiMode; places: PlaceCandidate[]; errors: ProviderError[] }> {
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    q: params.query,
    mode: params.mode,
  });
  if (params.near) {
    qs.set('lat', String(params.near.lat));
    qs.set('lng', String(params.near.lng));
  }
  const res = await fetch(`${base}/api/places/search?${qs.toString()}`);
  return readJson(res);
}

export async function reverseGeocode(params: {
  apiBaseUrl: string;
  point: LatLng;
  mode: ApiMode;
}): Promise<{
  mode: ApiMode;
  label: string | null;
  regionType: 'H' | 'B' | null;
  errors: ProviderError[];
}> {
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    lat: String(params.point.lat),
    lng: String(params.point.lng),
    mode: params.mode,
  });
  const res = await fetch(`${base}/api/places/reverse?${qs.toString()}`);
  return readJson(res);
}

export async function requestConsensus(params: {
  apiBaseUrl: string;
  origin: LatLng;
  destination: LatLng;
  preference: RoutePreference;
  mode: ApiMode;
  scenarioId?: string;
  previousWinner?: ProviderId | null;
  previousDecisionPoint?: LatLng | null;
  tieBreakerPolicy: TieBreakerPolicy;
  priorityOrder: ProviderId[];
  forceOutage?: ProviderId[];
  forceTie?: boolean;
  laneObservations?: ProviderLaneObservation[];
}): Promise<ConsensusResponse> {
  const base = resolveBaseUrl(params.apiBaseUrl);
  const res = await fetch(`${base}/api/routes/consensus`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      origin: params.origin,
      destination: params.destination,
      preference: params.preference,
      mode: params.mode,
      scenarioId: params.scenarioId,
      previousWinner: params.previousWinner ?? null,
      previousDecisionPoint: params.previousDecisionPoint ?? null,
      tieBreakerPolicy: params.tieBreakerPolicy,
      priorityOrder: params.priorityOrder,
      forceOutage: params.forceOutage,
      forceTie: params.forceTie,
      laneObservations: params.laneObservations,
    }),
  });
  return readJson<ConsensusResponse>(res);
}
