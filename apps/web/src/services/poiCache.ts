import type { LatLng, PlaceCandidate } from '@navivote/consensus';
import type { ApiMode } from '../types/app';

const POI_CACHE_KEY = 'navivote:poi-cache:v1';
export const POI_CACHE_TTL_MS = 5 * 60_000;
const POI_CACHE_MAX_ENTRIES = 30;

export interface PoiCacheEntry {
  places: PlaceCandidate[];
  fetchedAt: number;
}

export function buildPoiCacheKey(mode: ApiMode, query: string, near?: LatLng): string {
  const normQuery = query.trim().toLowerCase().replace(/\s+/g, '');
  if (!near || !Number.isFinite(near.lat) || !Number.isFinite(near.lng)) {
    return `${mode}:${normQuery}:global`;
  }
  const nLat = (Math.round(near.lat / 0.005) * 0.005).toFixed(3);
  const nLng = (Math.round(near.lng / 0.005) * 0.005).toFixed(3);
  return `${mode}:${normQuery}:${nLat},${nLng}`;
}

export function readPoiCacheFromMap(
  map: Record<string, PoiCacheEntry>,
  key: string,
  nowMs = Date.now(),
): PoiCacheEntry | null {
  const entry = map[key];
  if (!entry || !Array.isArray(entry.places) || typeof entry.fetchedAt !== 'number') {
    return null;
  }
  if (nowMs - entry.fetchedAt >= POI_CACHE_TTL_MS) {
    return null;
  }
  return entry;
}

export function writePoiCacheToMap(
  map: Record<string, PoiCacheEntry>,
  key: string,
  places: PlaceCandidate[],
  nowMs = Date.now(),
): Record<string, PoiCacheEntry> {
  const next: Record<string, PoiCacheEntry> = { ...map, [key]: { places, fetchedAt: nowMs } };
  const pruned = Object.entries(next)
    .filter(([, v]) => v && typeof v.fetchedAt === 'number' && nowMs - v.fetchedAt < POI_CACHE_TTL_MS)
    .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
    .slice(0, POI_CACHE_MAX_ENTRIES);
  const out: Record<string, PoiCacheEntry> = {};
  for (const [k, v] of pruned) out[k] = v;
  return out;
}

function safeLoadAll(): Record<string, PoiCacheEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(POI_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PoiCacheEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getCachedPoiSearch(
  mode: ApiMode,
  query: string,
  near?: LatLng,
  nowMs = Date.now(),
): PlaceCandidate[] | null {
  const key = buildPoiCacheKey(mode, query, near);
  const hit = readPoiCacheFromMap(safeLoadAll(), key, nowMs);
  return hit ? hit.places : null;
}

export function saveCachedPoiSearch(
  mode: ApiMode,
  query: string,
  places: PlaceCandidate[],
  near?: LatLng,
  nowMs = Date.now(),
): void {
  if (typeof window === 'undefined') return;
  const key = buildPoiCacheKey(mode, query, near);
  const pruned = writePoiCacheToMap(safeLoadAll(), key, places, nowMs);
  try {
    window.localStorage.setItem(POI_CACHE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota
  }
}
