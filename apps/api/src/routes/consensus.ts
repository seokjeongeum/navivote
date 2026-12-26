import {
  ALL_PROVIDERS,
  voteNextTurn,
  type LatLng,
  type NormalizedRoute,
  type ProviderError,
  type ProviderId,
  type ProviderLaneObservation,
  type RoutePreference,
  type TieBreakerPolicy,
  type WaypointInput,
} from '@navivote/consensus';
import { metric } from '@vercel/functions';
import type { FastifyInstance } from 'fastify';
import type { ProviderCircuitBreaker } from '../circuitBreaker';
import type { AppConfig } from '../config';
import { resolveMockScenario } from '../mock/scenarios';
import { toProviderError } from '../providers/http';
import { fetchKakaoRoute } from '../providers/kakao';
import { fetchNaverRoute } from '../providers/naver';
import { fetchTmapRoute } from '../providers/tmap';
import { buildRouteCacheKey, type QuotaAndCacheManager } from '../quota';

interface ConsensusRequestBody {
  origin?: LatLng;
  destination?: LatLng;
  waypoints?: WaypointInput[];
  preference?: RoutePreference;
  mode?: 'live' | 'mock';
  scenarioId?: string;
  previousWinner?: ProviderId | null;
  previousDecisionPoint?: LatLng | null;
  tieBreakerPolicy?: TieBreakerPolicy;
  priorityOrder?: ProviderId[];
  forceOutage?: ProviderId[];
  forceTie?: boolean;
  laneObservations?: ProviderLaneObservation[];
}

function isValidLatLng(p: unknown): p is LatLng {
  if (!p || typeof p !== 'object') return false;
  const candidate = p as Partial<LatLng>;
  return (
    typeof candidate.lat === 'number' &&
    typeof candidate.lng === 'number' &&
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng) &&
    Math.abs(candidate.lat) <= 90 &&
    Math.abs(candidate.lng) <= 180
  );
}

const VALID_PREFERENCES = new Set<RoutePreference>([
  'RECOMMENDED',
  'FASTEST',
  'TOLL_FREE',
  'HIGHWAY_FIRST',
]);

export function registerConsensusRoute(
  app: FastifyInstance,
  config: AppConfig,
  quotaManager: QuotaAndCacheManager,
  circuitBreaker?: ProviderCircuitBreaker,
): void {
  app.post<{ Body: ConsensusRequestBody }>('/api/routes/consensus', async (request, reply) => {
    const startedAt = performance.now();
    const body = request.body ?? {};
    if (!isValidLatLng(body.origin) || !isValidLatLng(body.destination)) {
      return reply.code(400).send({
        error: '유효한 출발지(origin)와 목적지(destination) 좌표가 필요합니다.',
      });
    }

    const preference: RoutePreference =
      body.preference && VALID_PREFERENCES.has(body.preference)
        ? body.preference
        : 'RECOMMENDED';
    const mode = body.mode === 'live' ? 'live' : 'mock';
    const timestamp = Date.now();
    const forceOutage = Array.isArray(body.forceOutage)
      ? body.forceOutage.filter((p): p is ProviderId => ALL_PROVIDERS.includes(p))
      : [];
    const waypoints: WaypointInput[] = Array.isArray(body.waypoints)
      ? body.waypoints
          .filter((w): w is WaypointInput => isValidLatLng(w))
          .slice(0, 3)
          .map((w) => ({ lat: w.lat, lng: w.lng, name: typeof w.name === 'string' ? w.name : undefined }))
      : [];

    let routes: NormalizedRoute[] = [];
    let errors: ProviderError[] = [];
    const cacheHits: ProviderId[] = [];
    let scenarioId: string | undefined;

    if (mode === 'mock') {
      const mock = resolveMockScenario({
        origin: body.origin,
        destination: body.destination,
        waypoints,
        preference,
        scenarioId: body.scenarioId,
        forceOutage,
        forceTie: body.forceTie,
        fetchedAt: timestamp,
      });
      routes = mock.routes;
      errors = mock.errors;
      scenarioId = mock.scenarioId;
    } else {
      // Live mode queries all 3 providers in parallel; warn-only quota + 20s route cache
      const outageSet = new Set(forceOutage);
      const hasKeyFor = (provider: ProviderId): boolean => {
        if (provider === 'tmap') return Boolean(config.tmapAppKey);
        if (provider === 'naver') return Boolean(config.naverClientId && config.naverClientSecret);
        return Boolean(config.kakaoRestApiKey);
      };

      const tasks = ALL_PROVIDERS.map(async (provider): Promise<NormalizedRoute> => {
        if (outageSet.has(provider)) {
          throw {
            provider,
            code: 'FORCED_OUTAGE',
            message: `${provider.toUpperCase()} 강제 장애 적용됨`,
          } as ProviderError;
        }
        const cacheKey = buildRouteCacheKey(
          provider,
          preference,
          body.origin!,
          body.destination!,
          waypoints,
        );
        if (hasKeyFor(provider)) {
          const cached = quotaManager.getCachedRoute(cacheKey, timestamp);
          if (cached) {
            cacheHits.push(provider);
            return cached;
          }
          if (circuitBreaker) {
            const gate = circuitBreaker.canAttempt(provider, timestamp);
            if (!gate.allowed) {
              throw {
                provider,
                code: 'CIRCUIT_OPEN',
                message: gate.messageKo ?? `${provider.toUpperCase()} 서킷 차단 중`,
              } as ProviderError;
            }
          }
          quotaManager.recordOutboundCall(provider, timestamp);
        }

        let fetched: NormalizedRoute;
        if (provider === 'tmap') {
          fetched = await fetchTmapRoute(body.origin!, body.destination!, preference, config, waypoints);
        } else if (provider === 'naver') {
          fetched = await fetchNaverRoute(body.origin!, body.destination!, preference, config, waypoints);
        } else {
          fetched = await fetchKakaoRoute(body.origin!, body.destination!, preference, config, waypoints);
        }
        quotaManager.setCachedRoute(cacheKey, fetched, timestamp);
        return fetched;
      });

      const settled = await Promise.allSettled(tasks);
      const cacheHitSet = new Set(cacheHits);
      settled.forEach((result, idx) => {
        const provider = ALL_PROVIDERS[idx];
        if (result.status === 'fulfilled') {
          if (!cacheHitSet.has(provider)) {
            circuitBreaker?.recordSuccess(provider, timestamp);
          }
          routes.push(result.value);
          metric('navivote.provider.call', 1, {
            provider,
            outcome: cacheHitSet.has(provider) ? 'cache_hit' : 'success',
          });
        } else {
          const reason = result.reason as ProviderError | unknown;
          const providerErr =
            reason &&
            typeof reason === 'object' &&
            'code' in reason &&
            'provider' in reason &&
            'message' in reason
              ? (reason as ProviderError)
              : toProviderError(provider, reason);
          if (providerErr.code !== 'CIRCUIT_OPEN') {
            circuitBreaker?.recordFailure(provider, providerErr.code, providerErr.message, timestamp);
          }
          errors.push(providerErr);
          metric('navivote.provider.call', 1, {
            provider,
            outcome:
              providerErr.code === 'MISSING_KEY'
                ? 'missing_key'
                : providerErr.code === 'CIRCUIT_OPEN'
                  ? 'circuit_open'
                  : 'error',
          });
        }
      });
    }

    const presentSet = new Set(routes.map((r) => r.provider));
    const offlineProviders = ALL_PROVIDERS.filter((p) => !presentSet.has(p));

    const vote = voteNextTurn({
      routes,
      offlineProviders,
      previousWinner: body.previousWinner ?? null,
      previousDecisionPoint: body.previousDecisionPoint ?? null,
      tieBreakerPolicy: body.tieBreakerPolicy ?? 'FASTEST_ETA',
      priorityOrder: body.priorityOrder,
      laneObservations: body.laneObservations,
    });

    metric('navivote.consensus.requests', 1, { mode, status: vote.status });
    metric('navivote.consensus.duration_ms', Math.round(performance.now() - startedAt), { mode });

    return {
      mode,
      scenarioId,
      routes,
      errors,
      vote,
      quota: quotaManager.getSnapshot(timestamp),
      cacheHits,
      timestamp,
    };
  });
}
