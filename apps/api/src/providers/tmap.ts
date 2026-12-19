import {
  normalizeTmapRoute,
  type LatLng,
  type NormalizedRoute,
  type RoutePreference,
} from '@navivote/consensus';
import type { AppConfig } from '../config';
import { fetchJsonWithTimeout, ProviderRequestError } from './http';

function mapTmapSearchOption(preference: RoutePreference): number {
  switch (preference) {
    case 'FASTEST':
      return 2; // 교통최적 + 최소시간
    case 'TOLL_FREE':
      return 1; // 교통최적 + 무료우선
    case 'RECOMMENDED':
    default:
      return 0; // 교통최적 + 추천
  }
}

export async function fetchTmapRoute(
  origin: LatLng,
  destination: LatLng,
  preference: RoutePreference,
  config: AppConfig,
): Promise<NormalizedRoute> {
  if (!config.tmapAppKey) {
    throw new ProviderRequestError({
      provider: 'tmap',
      code: 'MISSING_KEY',
      message: 'TMAP_APP_KEY가 설정되지 않았습니다.',
    });
  }

  const raw = await fetchJsonWithTimeout(
    'tmap',
    'https://apis.openapi.sk.com/tmap/routes?version=1&format=json',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        appKey: config.tmapAppKey,
      },
      body: JSON.stringify({
        startX: origin.lng,
        startY: origin.lat,
        endX: destination.lng,
        endY: destination.lat,
        reqCoordType: 'WGS84GEO',
        resCoordType: 'WGS84GEO',
        searchOption: mapTmapSearchOption(preference),
        trafficInfo: 'Y',
      }),
    },
    config.providerTimeoutMs,
  );

  try {
    return normalizeTmapRoute(raw, preference, Date.now());
  } catch (err) {
    throw new ProviderRequestError({
      provider: 'tmap',
      code: 'NO_ROUTE',
      message: err instanceof Error ? err.message : 'TMAP 경로를 파싱하지 못했습니다.',
    });
  }
}
