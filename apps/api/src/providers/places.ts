import {
  haversineDistanceM,
  type LatLng,
  type NearbyPoiCategory,
  type PlaceCandidate,
  type ProviderError,
} from '@navivote/consensus';
import type { AppConfig } from '../config';
import { fetchJsonWithTimeout, ProviderRequestError, toProviderError } from './http';

const DEDUPE_RADIUS_M = 40;

interface KakaoLocalResponse {
  documents?: Array<{
    id?: string;
    place_name?: string;
    address_name?: string;
    road_address_name?: string;
    category_group_name?: string;
    x?: string;
    y?: string;
    distance?: string;
  }>;
}

interface TmapPoiResponse {
  searchPoiInfo?: {
    pois?: {
      poi?: Array<{
        id?: string;
        name?: string;
        upperAddrName?: string;
        middleAddrName?: string;
        lowerAddrName?: string;
        newAddressList?: {
          newAddress?: Array<{ fullAddressRoad?: string }>;
        };
        frontLat?: string;
        frontLon?: string;
        noorLat?: string;
        noorLon?: string;
        radius?: string;
        middleBizName?: string;
      }>;
    };
  };
}

async function searchKakaoPlaces(
  query: string,
  near: LatLng | undefined,
  config: AppConfig,
): Promise<PlaceCandidate[]> {
  if (!config.kakaoRestApiKey) {
    throw new ProviderRequestError({
      provider: 'kakao',
      code: 'MISSING_KEY',
      message: 'KAKAO_REST_API_KEY가 설정되지 않았습니다.',
    });
  }

  const url = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
  url.searchParams.set('query', query);
  url.searchParams.set('size', '8');
  if (near) {
    url.searchParams.set('x', String(near.lng));
    url.searchParams.set('y', String(near.lat));
  }

  const raw = (await fetchJsonWithTimeout(
    'kakao',
    url.toString(),
    {
      method: 'GET',
      headers: {
        Authorization: `KakaoAK ${config.kakaoRestApiKey}`,
      },
    },
    config.providerTimeoutMs,
  )) as KakaoLocalResponse;

  return (raw.documents ?? [])
    .map((doc): PlaceCandidate | null => {
      const lat = Number(doc.y);
      const lng = Number(doc.x);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !doc.place_name) return null;
      const dist = doc.distance ? Number(doc.distance) : undefined;
      return {
        id: `kakao:${doc.id ?? doc.place_name}`,
        name: doc.place_name,
        address: doc.address_name ?? '',
        roadAddress: doc.road_address_name || undefined,
        category: doc.category_group_name || undefined,
        location: { lat, lng },
        distanceM: dist && Number.isFinite(dist) ? Math.round(dist) : undefined,
        source: 'kakao',
      };
    })
    .filter((p): p is PlaceCandidate => p !== null);
}

async function searchTmapPlaces(
  query: string,
  near: LatLng | undefined,
  config: AppConfig,
): Promise<PlaceCandidate[]> {
  if (!config.tmapAppKey) {
    throw new ProviderRequestError({
      provider: 'tmap',
      code: 'MISSING_KEY',
      message: 'TMAP_APP_KEY가 설정되지 않았습니다.',
    });
  }

  const url = new URL('https://apis.openapi.sk.com/tmap/pois');
  url.searchParams.set('version', '1');
  url.searchParams.set('searchKeyword', query);
  url.searchParams.set('resCoordType', 'WGS84GEO');
  url.searchParams.set('reqCoordType', 'WGS84GEO');
  url.searchParams.set('count', '8');
  if (near) {
    url.searchParams.set('centerLon', String(near.lng));
    url.searchParams.set('centerLat', String(near.lat));
  }

  const raw = (await fetchJsonWithTimeout(
    'tmap',
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        appKey: config.tmapAppKey,
      },
    },
    config.providerTimeoutMs,
  )) as TmapPoiResponse;

  return (raw.searchPoiInfo?.pois?.poi ?? [])
    .map((poi): PlaceCandidate | null => {
      const lat = Number(poi.frontLat ?? poi.noorLat);
      const lng = Number(poi.frontLon ?? poi.noorLon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !poi.name) return null;
      const addr = [poi.upperAddrName, poi.middleAddrName, poi.lowerAddrName]
        .filter(Boolean)
        .join(' ');
      const roadAddr = poi.newAddressList?.newAddress?.[0]?.fullAddressRoad;
      const distKm = poi.radius ? Number(poi.radius) : undefined;
      return {
        id: `tmap:${poi.id ?? poi.name}`,
        name: poi.name,
        address: addr,
        roadAddress: roadAddr || undefined,
        category: poi.middleBizName || undefined,
        location: { lat, lng },
        distanceM: distKm && Number.isFinite(distKm) ? Math.round(distKm * 1000) : undefined,
        source: 'tmap',
      };
    })
    .filter((p): p is PlaceCandidate => p !== null);
}

export async function searchLivePlaces(
  query: string,
  near: LatLng | undefined,
  config: AppConfig,
): Promise<{ places: PlaceCandidate[]; errors: ProviderError[] }> {
  const [kakaoRes, tmapRes] = await Promise.allSettled([
    searchKakaoPlaces(query, near, config),
    searchTmapPlaces(query, near, config),
  ]);

  const errors: ProviderError[] = [];
  const rawPlaces: PlaceCandidate[] = [];

  if (kakaoRes.status === 'fulfilled') rawPlaces.push(...kakaoRes.value);
  else errors.push(toProviderError('kakao', kakaoRes.reason));

  if (tmapRes.status === 'fulfilled') rawPlaces.push(...tmapRes.value);
  else errors.push(toProviderError('tmap', tmapRes.reason));

  // Deduplicate candidates within 40m
  const deduped: PlaceCandidate[] = [];
  for (const item of rawPlaces) {
    const duplicate = deduped.some(
      (existing) => haversineDistanceM(existing.location, item.location) < DEDUPE_RADIUS_M,
    );
    if (!duplicate) {
      deduped.push({
        ...item,
        distanceM:
          item.distanceM ?? (near ? Math.round(haversineDistanceM(near, item.location)) : undefined),
      });
    }
  }

  return { places: deduped, errors };
}

/**
 * Searches nearby driving amenities (gas station, EV charger, parking, highway rest stop)
 * using the existing KAKAO_REST_API_KEY (Kakao Local category + keyword search).
 */
export async function searchNearbyCategoryLive(
  category: NearbyPoiCategory,
  near: LatLng,
  radiusM: number,
  config: AppConfig,
): Promise<{ places: PlaceCandidate[]; errors: ProviderError[] }> {
  if (!config.kakaoRestApiKey) {
    return {
      places: [],
      errors: [
        {
          provider: 'kakao',
          code: 'MISSING_KEY',
          message: 'KAKAO_REST_API_KEY가 설정되지 않았습니다.',
        },
      ],
    };
  }

  const clampedRadius = Math.max(500, Math.min(20_000, Math.round(radiusM)));
  let url: URL;
  if (category === 'gas' || category === 'parking') {
    url = new URL('https://dapi.kakao.com/v2/local/search/category.json');
    url.searchParams.set('category_group_code', category === 'gas' ? 'OL7' : 'PK6');
    url.searchParams.set('x', String(near.lng));
    url.searchParams.set('y', String(near.lat));
    url.searchParams.set('radius', String(clampedRadius));
    url.searchParams.set('sort', 'distance');
    url.searchParams.set('size', '10');
  } else {
    url = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
    url.searchParams.set('query', category === 'ev' ? '전기차 충전소' : '휴게소');
    url.searchParams.set('x', String(near.lng));
    url.searchParams.set('y', String(near.lat));
    url.searchParams.set('radius', String(Math.max(clampedRadius, category === 'rest' ? 20_000 : 8_000)));
    url.searchParams.set('sort', 'distance');
    url.searchParams.set('size', '10');
  }

  try {
    const raw = (await fetchJsonWithTimeout(
      'kakao',
      url.toString(),
      {
        method: 'GET',
        headers: {
          Authorization: `KakaoAK ${config.kakaoRestApiKey}`,
        },
      },
      config.providerTimeoutMs,
    )) as KakaoLocalResponse;

    const places = (raw.documents ?? [])
      .map((doc): PlaceCandidate | null => {
        const lat = Number(doc.y);
        const lng = Number(doc.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !doc.place_name) return null;
        const dist = doc.distance ? Number(doc.distance) : haversineDistanceM(near, { lat, lng });
        return {
          id: `kakao:${category}:${doc.id ?? doc.place_name}`,
          name: doc.place_name,
          address: doc.address_name ?? '',
          roadAddress: doc.road_address_name || undefined,
          category: doc.category_group_name || category,
          location: { lat, lng },
          distanceM: Number.isFinite(dist) ? Math.round(dist) : undefined,
          source: 'kakao',
        };
      })
      .filter((p): p is PlaceCandidate => p !== null);

    return { places, errors: [] };
  } catch (err) {
    return { places: [], errors: [toProviderError('kakao', err)] };
  }
}

interface KakaoCoord2RegionResponse {
  documents?: Array<{
    region_type?: 'H' | 'B';
    address_name?: string;
    region_1depth_name?: string;
    region_2depth_name?: string;
    region_3depth_name?: string;
  }>;
}

interface NaverReverseGeocodeResponse {
  status?: {
    code?: number;
    name?: string;
    message?: string;
  };
  results?: Array<{
    name?: string;
    region?: {
      area1?: { name?: string };
      area2?: { name?: string };
      area3?: { name?: string };
      area4?: { name?: string };
    };
  }>;
}

export interface ReverseGeocodeLiveResult {
  label: string | null;
  regionType: 'H' | 'B' | null;
  source: 'kakao' | 'naver' | null;
  fallbackFrom?: 'kakao';
  errors: ProviderError[];
}

export async function reverseGeocodeNaver(
  point: LatLng,
  config: AppConfig,
): Promise<{ label: string | null; regionType: 'H' | 'B' | null; error?: ProviderError }> {
  if (!config.naverClientId || !config.naverClientSecret) {
    return {
      label: null,
      regionType: null,
      error: {
        provider: 'naver',
        code: 'MISSING_KEY',
        message: 'NAVER_CLIENT_ID / NAVER_CLIENT_SECRET이 설정되지 않았습니다.',
      },
    };
  }

  const url = new URL('https://maps.apigw.ntruss.com/map-reversegeocode/v2/gc');
  url.searchParams.set('coords', `${point.lng},${point.lat}`);
  url.searchParams.set('orders', 'admcode,legalcode');
  url.searchParams.set('output', 'json');

  try {
    const raw = (await fetchJsonWithTimeout(
      'naver',
      url.toString(),
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-ncp-apigw-api-key-id': config.naverClientId,
          'x-ncp-apigw-api-key': config.naverClientSecret,
        },
      },
      config.providerTimeoutMs,
    )) as NaverReverseGeocodeResponse;

    if (raw?.status && typeof raw.status.code === 'number' && raw.status.code !== 0) {
      return {
        label: null,
        regionType: null,
        error: {
          provider: 'naver',
          code: 'NO_ROUTE',
          message: `NAVER 역지오코딩 결과 없음 (code ${raw.status.code}): ${raw.status.message ?? ''}`.trim(),
        },
      };
    }

    const results = raw?.results ?? [];
    const chosen =
      results.find((r) => r.name === 'admcode') ??
      results.find((r) => r.name === 'legalcode') ??
      results[0];
    if (!chosen?.region) {
      return {
        label: null,
        regionType: null,
        error: {
          provider: 'naver',
          code: 'NO_ROUTE',
          message: '네이버에서 해당 좌표의 행정구역 정보를 찾지 못했습니다.',
        },
      };
    }

    const area1 = chosen.region.area1?.name?.trim() ?? '';
    const area2 = chosen.region.area2?.name?.trim() ?? '';
    const area3 = chosen.region.area3?.name?.trim() ?? '';
    const area4 = chosen.region.area4?.name?.trim() ?? '';
    const shortLabel = [area2 || area1, area3 || area4].filter(Boolean).join(' ').trim();
    const label = shortLabel || [area1, area2, area3, area4].filter(Boolean).join(' ').trim() || null;

    if (!label) {
      return {
        label: null,
        regionType: null,
        error: {
          provider: 'naver',
          code: 'NO_ROUTE',
          message: '네이버 역지오코딩 주소 필드가 비어 있습니다.',
        },
      };
    }

    const regionType: 'H' | 'B' | null =
      chosen.name === 'admcode' ? 'H' : chosen.name === 'legalcode' ? 'B' : null;
    return { label, regionType };
  } catch (err) {
    return {
      label: null,
      regionType: null,
      error: toProviderError('naver', err),
    };
  }
}

export async function reverseGeocodeLive(
  point: LatLng,
  config: AppConfig,
): Promise<ReverseGeocodeLiveResult> {
  const hasNaver = Boolean(config.naverClientId && config.naverClientSecret);
  let kakaoError: ProviderError;

  if (!config.kakaoRestApiKey) {
    kakaoError = {
      provider: 'kakao',
      code: 'MISSING_KEY',
      message: 'KAKAO_REST_API_KEY가 설정되지 않았습니다.',
    };
  } else {
    const url = new URL('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json');
    url.searchParams.set('x', String(point.lng));
    url.searchParams.set('y', String(point.lat));

    try {
      const raw = (await fetchJsonWithTimeout(
        'kakao',
        url.toString(),
        {
          method: 'GET',
          headers: {
            Authorization: `KakaoAK ${config.kakaoRestApiKey}`,
          },
        },
        config.providerTimeoutMs,
      )) as KakaoCoord2RegionResponse;

      const docs = raw.documents ?? [];
      const chosen = docs.find((d) => d.region_type === 'H') ?? docs.find((d) => d.region_type === 'B');
      const shortLabel = chosen
        ? [chosen.region_2depth_name, chosen.region_3depth_name]
            .filter(Boolean)
            .join(' ')
            .trim()
        : '';
      const label = shortLabel || chosen?.address_name || null;
      if (chosen && label) {
        return {
          label,
          regionType: chosen.region_type ?? null,
          source: 'kakao',
          errors: [],
        };
      }
      kakaoError = {
        provider: 'kakao',
        code: 'NO_ROUTE',
        message: '해당 좌표의 행정구역 정보를 찾지 못했습니다.',
      };
    } catch (err) {
      kakaoError = toProviderError('kakao', err);
    }
  }

  if (hasNaver) {
    const naverRes = await reverseGeocodeNaver(point, config);
    if (naverRes.label) {
      return {
        label: naverRes.label,
        regionType: naverRes.regionType,
        source: 'naver',
        fallbackFrom: 'kakao',
        errors: [],
      };
    }
    return {
      label: null,
      regionType: null,
      source: null,
      errors: naverRes.error ? [kakaoError, naverRes.error] : [kakaoError],
    };
  }

  return {
    label: null,
    regionType: null,
    source: null,
    errors: [kakaoError],
  };
}
