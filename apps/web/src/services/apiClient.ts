import type {
  LatLng,
  NearbyPoiCategory,
  PlaceCandidate,
  ProviderError,
  ProviderId,
  ProviderLaneObservation,
  RoutePreference,
  TieBreakerPolicy,
  WaypointInput,
} from '@navivote/consensus';
import type {
  ApiMode,
  ConsensusResponse,
  HealthResponse,
  NearbyCategoryResponse,
  SafetyNearbyResponse,
} from '../types/app';
import { energyProfiler } from './energyProfiler';
import { isNativeRuntime } from './platform';

const DEFAULT_NATIVE_API_BASE_URL = 'https://navivote.vercel.app';

function resolveBaseUrl(overrideUrl: string): string {
  const cleaned = overrideUrl.trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
  if (envBase) return envBase.replace(/\/+$/, '');
  return isNativeRuntime() ? DEFAULT_NATIVE_API_BASE_URL : '';
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `서버 오류 (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export async function fetchHealth(apiBaseUrl: string): Promise<HealthResponse> {
  energyProfiler.recordNetworkRequest('health');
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
  energyProfiler.recordNetworkRequest('places');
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
  source?: 'mock' | 'kakao' | 'naver' | null;
  fallbackFrom?: 'kakao';
  errors: ProviderError[];
}> {
  energyProfiler.recordNetworkRequest('reverse');
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    lat: String(params.point.lat),
    lng: String(params.point.lng),
    mode: params.mode,
  });
  const res = await fetch(`${base}/api/places/reverse?${qs.toString()}`);
  return readJson(res);
}

export async function searchNearbyCategory(params: {
  apiBaseUrl: string;
  category: NearbyPoiCategory;
  near: LatLng;
  radiusM?: number;
  mode: ApiMode;
}): Promise<NearbyCategoryResponse> {
  energyProfiler.recordNetworkRequest('places');
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    category: params.category,
    lat: String(params.near.lat),
    lng: String(params.near.lng),
    mode: params.mode,
  });
  if (params.radiusM) qs.set('radiusM', String(params.radiusM));
  const res = await fetch(`${base}/api/places/nearby?${qs.toString()}`);
  return readJson<NearbyCategoryResponse>(res);
}

export async function fetchSafetyNearby(params: {
  apiBaseUrl: string;
  point: LatLng;
  radiusM?: number;
  mode: ApiMode;
}): Promise<SafetyNearbyResponse> {
  energyProfiler.recordNetworkRequest('safety');
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    lat: String(params.point.lat),
    lng: String(params.point.lng),
    radiusM: String(params.radiusM ?? 1500),
    mode: params.mode,
  });
  const res = await fetch(`${base}/api/safety/nearby?${qs.toString()}`);
  return readJson<SafetyNearbyResponse>(res);
}

export async function requestConsensus(params: {
  apiBaseUrl: string;
  origin: LatLng;
  destination: LatLng;
  waypoints?: WaypointInput[];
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
  energyProfiler.recordNetworkRequest('consensus');
  const base = resolveBaseUrl(params.apiBaseUrl);
  const res = await fetch(`${base}/api/routes/consensus`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      origin: params.origin,
      destination: params.destination,
      waypoints: params.waypoints && params.waypoints.length > 0 ? params.waypoints : undefined,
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

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface ProviderBreakerStatus {
  provider: ProviderId;
  state: CircuitState;
  consecutiveFailures: number;
  openUntilMs: number | null;
  retryAfterSec: number;
  lastError: string | null;
  lastFailureAtMs: number | null;
  lastSuccessAtMs: number | null;
}

import type { OpinetAvgPricesResponse, OpinetNearbyResponse } from './tripCost';

export interface ProviderDiagnosticsResponse {
  ok: boolean;
  timestamp: number;
  providers: Record<ProviderId, boolean>;
  poiProviders: { kakao: boolean; tmap: boolean };
  opinet?: boolean;
  circuitBreakers: Record<ProviderId, ProviderBreakerStatus>;
  summaryKo: string;
}

export interface ProviderPingResponse {
  ok: boolean;
  provider: ProviderId | 'opinet';
  latencyMs: number;
  code: string;
  message: string;
  hintKo: string | null;
  timestamp: number;
}

export async function fetchProviderDiagnostics(
  apiBaseUrl: string,
): Promise<ProviderDiagnosticsResponse> {
  energyProfiler.recordNetworkRequest('health');
  const base = resolveBaseUrl(apiBaseUrl);
  const res = await fetch(`${base}/api/diagnostics/providers`, { cache: 'no-store' });
  return readJson<ProviderDiagnosticsResponse>(res);
}

export async function resetProviderBreakers(
  apiBaseUrl: string,
  provider: ProviderId | 'all' = 'all',
): Promise<{
  ok: boolean;
  timestamp: number;
  circuitBreakers: Record<ProviderId, ProviderBreakerStatus>;
}> {
  const base = resolveBaseUrl(apiBaseUrl);
  const res = await fetch(`${base}/api/diagnostics/breakers/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider }),
  });
  return readJson(res);
}

export async function pingProvider(
  apiBaseUrl: string,
  provider: ProviderId | 'opinet',
): Promise<ProviderPingResponse> {
  const base = resolveBaseUrl(apiBaseUrl);
  const res = await fetch(`${base}/api/diagnostics/providers/ping`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider }),
    cache: 'no-store',
  });
  return readJson<ProviderPingResponse>(res);
}

export async function fetchOpinetPrices(
  apiBaseUrl: string,
): Promise<OpinetAvgPricesResponse> {
  const base = resolveBaseUrl(apiBaseUrl);
  const res = await fetch(`${base}/api/fuel/prices`, { cache: 'no-store' });
  return readJson<OpinetAvgPricesResponse>(res);
}

export async function fetchNearbyCheapStations(params: {
  apiBaseUrl: string;
  lat: number;
  lng: number;
  prodCode: 'B027' | 'B034' | 'D047' | 'K015';
  radiusM?: number;
  sort?: 1 | 2;
}): Promise<OpinetNearbyResponse> {
  const base = resolveBaseUrl(params.apiBaseUrl);
  const qs = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    prodcd: params.prodCode,
    radius: String(params.radiusM ?? 3000),
    sort: String(params.sort ?? 1),
  });
  const res = await fetch(`${base}/api/fuel/nearby?${qs.toString()}`, { cache: 'no-store' });
  return readJson<OpinetNearbyResponse>(res);
}

