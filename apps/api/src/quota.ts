import {
  ALL_PROVIDERS,
  PROVIDER_LABEL_KO,
  type LatLng,
  type NormalizedRoute,
  type ProviderId,
  type RoutePreference,
  type WaypointInput,
} from '@navivote/consensus';

export type QuotaLevel = 'ok' | 'warn_90' | 'warn_100';

export interface ProviderQuotaStatus {
  used: number;
  limit: number;
  pct: number;
  level: QuotaLevel;
}

export interface QuotaSnapshot {
  dateKst: string;
  cacheTtlMs: number;
  cacheHits: number;
  providers: Record<ProviderId, ProviderQuotaStatus>;
  warnings: string[];
}

export interface QuotaConfig {
  limits: Record<ProviderId, number>;
  cacheTtlMs: number;
  maxCacheEntries?: number;
}

interface CacheEntry {
  route: NormalizedRoute;
  expiresAtMs: number;
}

const KST_OFFSET_MS = 9 * 3600_000;
const ROUND_STEP = 0.0005; // ~50m latitude grid

export function getKstDateKey(nowMs: number): string {
  return new Date(nowMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function roundToGrid(val: number): string {
  return (Math.round(val / ROUND_STEP) * ROUND_STEP).toFixed(4);
}

export function buildRouteCacheKey(
  provider: ProviderId,
  preference: RoutePreference,
  origin: LatLng,
  destination: LatLng,
  waypoints?: WaypointInput[],
): string {
  const wpKey =
    waypoints && waypoints.length > 0
      ? `:${waypoints.map((w) => `${roundToGrid(w.lat)},${roundToGrid(w.lng)}`).join('|')}`
      : '';
  return `${provider}:${preference}:${roundToGrid(origin.lat)},${roundToGrid(origin.lng)}:${roundToGrid(destination.lat)},${roundToGrid(destination.lng)}${wpKey}`;
}

/**
 * Pure in-memory KST daily API call tracker (warn-only at 90% and 100%)
 * paired with a short-TTL (~20s) ~50m route response cache.
 */
export class QuotaAndCacheManager {
  private readonly limits: Record<ProviderId, number>;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private dateKst: string;
  private counts: Record<ProviderId, number> = { tmap: 0, naver: 0, kakao: 0 };
  private cacheHits = 0;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(config: QuotaConfig, nowMs = Date.now()) {
    this.limits = { ...config.limits };
    this.cacheTtlMs = Math.max(0, config.cacheTtlMs);
    this.maxCacheEntries = config.maxCacheEntries ?? 200;
    this.dateKst = getKstDateKey(nowMs);
  }

  private ensureCurrentKstDay(nowMs: number): void {
    const key = getKstDateKey(nowMs);
    if (key !== this.dateKst) {
      this.dateKst = key;
      this.counts = { tmap: 0, naver: 0, kakao: 0 };
      this.cacheHits = 0;
    }
  }

  private pruneExpiredCache(nowMs: number): void {
    for (const [k, entry] of this.cache) {
      if (entry.expiresAtMs <= nowMs) {
        this.cache.delete(k);
      }
    }
  }

  public getCachedRoute(key: string, nowMs = Date.now()): NormalizedRoute | null {
    if (this.cacheTtlMs <= 0) return null;
    this.ensureCurrentKstDay(nowMs);
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= nowMs) {
      this.cache.delete(key);
      return null;
    }
    this.cacheHits += 1;
    return entry.route;
  }

  public setCachedRoute(key: string, route: NormalizedRoute, nowMs = Date.now()): void {
    if (this.cacheTtlMs <= 0) return;
    if (this.cache.size >= this.maxCacheEntries) {
      this.pruneExpiredCache(nowMs);
      while (this.cache.size >= this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value as string | undefined;
        if (!oldestKey) break;
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, {
      route,
      expiresAtMs: nowMs + this.cacheTtlMs,
    });
  }

  public recordOutboundCall(provider: ProviderId, nowMs = Date.now()): void {
    this.ensureCurrentKstDay(nowMs);
    this.counts[provider] += 1;
  }

  public getSnapshot(nowMs = Date.now()): QuotaSnapshot {
    this.ensureCurrentKstDay(nowMs);
    const warnings: string[] = [];
    const providers = {} as Record<ProviderId, ProviderQuotaStatus>;

    for (const provider of ALL_PROVIDERS) {
      const used = this.counts[provider];
      const limit = Math.max(1, this.limits[provider]);
      const pct = Math.round((used / limit) * 100);
      const level: QuotaLevel = pct >= 100 ? 'warn_100' : pct >= 90 ? 'warn_90' : 'ok';
      providers[provider] = { used, limit, pct, level };

      if (level === 'warn_100') {
        warnings.push(
          `${PROVIDER_LABEL_KO[provider]} 일일 무료 한도(${limit.toLocaleString('ko-KR')}건) 도달/초과 — ${used.toLocaleString('ko-KR')}/${limit.toLocaleString('ko-KR')}건 (경고 전용, 계속 호출 중)`,
        );
      } else if (level === 'warn_90') {
        warnings.push(
          `${PROVIDER_LABEL_KO[provider]} 일일 무료 한도 90% 도달 — ${used.toLocaleString('ko-KR')}/${limit.toLocaleString('ko-KR')}건 (${pct}%)`,
        );
      }
    }

    return {
      dateKst: this.dateKst,
      cacheTtlMs: this.cacheTtlMs,
      cacheHits: this.cacheHits,
      providers,
      warnings,
    };
  }
}
