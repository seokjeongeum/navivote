import { haversineDistanceM, type LatLng, type SafetyAlertItem } from '@navivote/consensus';
import type { AppConfig } from '../config';

interface CachedSafetyEntry {
  alerts: SafetyAlertItem[];
  osmMaxSpeedKmh: number | null;
  sources: string[];
  expiresAtMs: number;
}

const SAFETY_CACHE = new Map<string, CachedSafetyEntry>();
const SAFETY_CACHE_TTL_MS = 10 * 60_000; // 10 minutes per ~1km geogrid cell

function gridKey(pt: LatLng): string {
  // ~0.01 deg ≈ 1.1km
  return `${(Math.round(pt.lat * 100) / 100).toFixed(2)},${(Math.round(pt.lng * 100) / 100).toFixed(2)}`;
}

function parseMaxSpeed(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/(\d{2,3})/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 20 && n <= 120 ? n : null;
}

async function fetchJsonAbortable(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

async function queryOsmSafety(
  point: LatLng,
  radiusM: number,
): Promise<{ alerts: SafetyAlertItem[]; maxSpeedKmh: number | null }> {
  const r = Math.max(400, Math.min(2500, Math.round(radiusM)));
  const bumpRadius = Math.min(r, 700);
  const query = `[out:json][timeout:4];(node["highway"="speed_camera"](around:${r},${point.lat},${point.lng});node["traffic_calming"~"bump|hump|table"](around:${bumpRadius},${point.lat},${point.lng});way["maxspeed"](around:120,${point.lat},${point.lng});nwr["amenity"~"school|kindergarten|childcare"](around:${Math.min(r, 1200)},${point.lat},${point.lng}););out center 50;`;
  const raw = (await fetchJsonAbortable(
    'https://overpass-api.de/api/interpreter',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'NaviVote/1.0 (+https://navivote.vercel.app)',
      },
      body: `data=${encodeURIComponent(query)}`,
    },
    3500,
  )) as { elements?: OverpassElement[] };

  const alerts: SafetyAlertItem[] = [];
  let nearestRoadSpeed: number | null = null;

  for (const el of raw.elements ?? []) {
    const tags = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;

    if (tags.highway === 'speed_camera' && lat !== undefined && lon !== undefined) {
      const limit = parseMaxSpeed(tags.maxspeed) ?? 50;
      const isSignal = tags.enforcement === 'traffic_signals' || tags.traffic_signals === 'yes';
      alerts.push({
        id: `osm:cam:${el.id}`,
        type: isSignal ? 'CAMERA_SIGNAL_SPEED' : 'CAMERA_SPEED',
        location: { lat, lng: lon },
        speedLimitKmh: limit,
        name: tags.name || (isSignal ? '신호·과속 단속 카메라' : '과속 단속 카메라'),
        source: 'OSM_OVERPASS',
      });
    } else if (tags.traffic_calming && lat !== undefined && lon !== undefined) {
      alerts.push({
        id: `osm:bump:${el.id}`,
        type: 'SPEED_BUMP',
        location: { lat, lng: lon },
        speedLimitKmh: 30,
        name: tags.name || '과속방지턱',
        source: 'OSM_OVERPASS',
      });
    } else if (
      (tags.amenity === 'school' || tags.amenity === 'kindergarten' || tags.amenity === 'childcare') &&
      lat !== undefined &&
      lon !== undefined
    ) {
      const name = tags['name:ko'] || tags.name || '어린이 보호구역';
      if (
        tags.amenity === 'kindergarten' ||
        tags.amenity === 'childcare' ||
        /(초등|유치원|어린이|초교)/u.test(name)
      ) {
        alerts.push({
          id: `osm:school:${el.id}`,
          type: 'SCHOOL_ZONE',
          location: { lat, lng: lon },
          speedLimitKmh: 30,
          name,
          source: 'OSM_OVERPASS',
        });
      }
    } else if (tags.maxspeed && nearestRoadSpeed === null) {
      nearestRoadSpeed = parseMaxSpeed(tags.maxspeed);
    }
  }

  return { alerts, maxSpeedKmh: nearestRoadSpeed };
}

interface KakaoSchoolResponse {
  documents?: Array<{
    id?: string;
    place_name?: string;
    x?: string;
    y?: string;
  }>;
}

async function queryKakaoCategorySchoolZones(
  categoryCode: 'SC4' | 'PS3',
  point: LatLng,
  radiusM: number,
  config: AppConfig,
): Promise<SafetyAlertItem[]> {
  if (!config.kakaoRestApiKey) return [];
  const url = new URL('https://dapi.kakao.com/v2/local/search/category.json');
  url.searchParams.set('category_group_code', categoryCode);
  url.searchParams.set('x', String(point.lng));
  url.searchParams.set('y', String(point.lat));
  url.searchParams.set(
    'radius',
    String(Math.max(400, Math.min(categoryCode === 'PS3' ? 1000 : 2000, Math.round(radiusM)))),
  );
  url.searchParams.set('sort', 'distance');
  url.searchParams.set('size', '10');

  const raw = (await fetchJsonAbortable(
    url.toString(),
    {
      method: 'GET',
      headers: { Authorization: `KakaoAK ${config.kakaoRestApiKey}` },
    },
    3000,
  )) as KakaoSchoolResponse;

  const out: SafetyAlertItem[] = [];
  for (const doc of raw.documents ?? []) {
    const lat = Number(doc.y);
    const lng = Number(doc.x);
    const name = doc.place_name ?? '';
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !name) continue;
    // PS3 = 어린이집/유치원 (all 30km/h children's protection zones); SC4 = schools (filter to elementary/kindergarten)
    if (categoryCode === 'PS3' || /(초등|유치원|어린이집)/u.test(name)) {
      out.push({
        id: `kakao:${categoryCode.toLowerCase()}:${doc.id ?? name}`,
        type: 'SCHOOL_ZONE',
        location: { lat, lng },
        speedLimitKmh: 30,
        name,
        source: categoryCode === 'PS3' ? 'KAKAO_PS3' : 'KAKAO_SC4',
      });
    }
  }
  return out;
}

interface DataGoKrResponse {
  response?: {
    body?: {
      items?: Array<{
        latitude?: string;
        longitude?: string;
        lmttVe?: string;
        itlpc?: string;
        rdnmadr?: string;
        enforcementType?: string;
      }>;
    };
  };
}

async function queryDataGoKrCameras(
  point: LatLng,
  radiusM: number,
  config: AppConfig,
): Promise<SafetyAlertItem[]> {
  if (!config.dataGoKrApiKey) return [];
  const url = new URL('https://api.data.go.kr/openapi/tn_pubr_public_unmanned_traffic_camera_api');
  url.searchParams.set('serviceKey', config.dataGoKrApiKey);
  url.searchParams.set('type', 'json');
  url.searchParams.set('pageNo', '1');
  url.searchParams.set('numOfRows', '30');

  const raw = (await fetchJsonAbortable(url.toString(), { method: 'GET' }, 3000)) as DataGoKrResponse;
  const out: SafetyAlertItem[] = [];
  for (const item of raw.response?.body?.items ?? []) {
    const lat = Number(item.latitude);
    const lng = Number(item.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (haversineDistanceM(point, { lat, lng }) > radiusM) continue;
    const limit = parseMaxSpeed(item.lmttVe) ?? 50;
    out.push({
      id: `datagokr:${lat.toFixed(5)},${lng.toFixed(5)}`,
      type: 'CAMERA_SIGNAL_SPEED',
      location: { lat, lng },
      speedLimitKmh: limit,
      name: item.itlpc || item.rdnmadr || '공공데이터 단속 카메라',
      source: 'DATA_GO_KR',
    });
  }
  return out;
}

/**
 * Keyless hybrid safety alert loader (OSM Overpass + Kakao SC4 schools + optional data.go.kr)
 * backed by a 10-minute ~1km geogrid memory cache.
 */
export async function fetchLiveSafetyNearby(
  point: LatLng,
  radiusM: number,
  config: AppConfig,
): Promise<{
  alerts: SafetyAlertItem[];
  osmMaxSpeedKmh: number | null;
  sources: string[];
  cached: boolean;
}> {
  const key = gridKey(point);
  const now = Date.now();
  const existing = SAFETY_CACHE.get(key);
  if (existing && existing.expiresAtMs > now) {
    return {
      alerts: existing.alerts,
      osmMaxSpeedKmh: existing.osmMaxSpeedKmh,
      sources: existing.sources,
      cached: true,
    };
  }

  const [osmRes, kakaoSc4Res, kakaoPs3Res, govRes] = await Promise.allSettled([
    queryOsmSafety(point, radiusM),
    queryKakaoCategorySchoolZones('SC4', point, radiusM, config),
    queryKakaoCategorySchoolZones('PS3', point, radiusM, config),
    queryDataGoKrCameras(point, radiusM, config),
  ]);

  const rawAlerts: SafetyAlertItem[] = [];
  const sources: string[] = [];
  let osmMaxSpeedKmh: number | null = null;

  if (govRes.status === 'fulfilled' && govRes.value.length > 0) {
    rawAlerts.push(...govRes.value);
    sources.push('DATA_GO_KR');
  }
  if (osmRes.status === 'fulfilled') {
    rawAlerts.push(...osmRes.value.alerts);
    osmMaxSpeedKmh = osmRes.value.maxSpeedKmh;
    if (osmRes.value.alerts.length > 0 || osmMaxSpeedKmh !== null) {
      sources.push('OSM_OVERPASS');
    }
  }
  if (kakaoPs3Res.status === 'fulfilled' && kakaoPs3Res.value.length > 0) {
    rawAlerts.push(...kakaoPs3Res.value);
    sources.push('KAKAO_PS3');
  }
  if (kakaoSc4Res.status === 'fulfilled' && kakaoSc4Res.value.length > 0) {
    rawAlerts.push(...kakaoSc4Res.value);
    sources.push('KAKAO_SC4');
  }

  // Deduplicate alerts of the same category (40m for speed bumps, 120m for cameras/school zones)
  const deduped: SafetyAlertItem[] = [];
  for (const item of rawAlerts) {
    const thresholdM = item.type === 'SPEED_BUMP' ? 40 : 120;
    const isCamera = (t: SafetyAlertItem['type']) =>
      t === 'CAMERA_SPEED' || t === 'CAMERA_SIGNAL_SPEED';
    const dup = deduped.some(
      (ex) =>
        (ex.type === item.type || (isCamera(ex.type) && isCamera(item.type))) &&
        haversineDistanceM(ex.location, item.location) < thresholdM,
    );
    if (!dup) deduped.push(item);
  }

  if (SAFETY_CACHE.size >= 150) {
    const firstKey = SAFETY_CACHE.keys().next().value;
    if (firstKey) SAFETY_CACHE.delete(firstKey);
  }
  SAFETY_CACHE.set(key, {
    alerts: deduped,
    osmMaxSpeedKmh,
    sources,
    expiresAtMs: now + SAFETY_CACHE_TTL_MS,
  });

  return { alerts: deduped, osmMaxSpeedKmh, sources, cached: false };
}
