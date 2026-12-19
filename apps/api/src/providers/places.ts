import {
  haversineDistanceM,
  type LatLng,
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

interface KakaoCoord2RegionResponse {
  documents?: Array<{
    region_type?: 'H' | 'B';
    address_name?: string;
    region_1depth_name?: string;
    region_2depth_name?: string;
    region_3depth_name?: string;
  }>;
}

export async function reverseGeocodeLive(
  point: LatLng,
  config: AppConfig,
): Promise<{ label: string | null; regionType: 'H' | 'B' | null; errors: ProviderError[] }> {
  if (!config.kakaoRestApiKey) {
    return {
      label: null,
      regionType: null,
      errors: [
        {
          provider: 'kakao',
          code: 'MISSING_KEY',
          message: 'KAKAO_REST_API_KEY가 설정되지 않았습니다.',
        },
      ],
    };
  }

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
    if (!chosen) {
      return {
        label: null,
        regionType: null,
        errors: [
          {
            provider: 'kakao',
            code: 'NO_ROUTE',
            message: '해당 좌표의 행정구역 정보를 찾지 못했습니다.',
          },
        ],
      };
    }

    const shortLabel = [chosen.region_2depth_name, chosen.region_3depth_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    const label = shortLabel || chosen.address_name || null;
    return {
      label,
      regionType: chosen.region_type ?? null,
      errors: [],
    };
  } catch (err) {
    return {
      label: null,
      regionType: null,
      errors: [toProviderError('kakao', err)],
    };
  }
}
