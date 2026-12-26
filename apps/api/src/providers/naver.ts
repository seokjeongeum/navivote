import {
  normalizeNaverRoute,
  type LatLng,
  type NormalizedRoute,
  type RoutePreference,
  type WaypointInput,
} from '@navivote/consensus';
import type { AppConfig } from '../config';
import { fetchJsonWithTimeout, ProviderRequestError } from './http';

function mapNaverOption(preference: RoutePreference): string {
  switch (preference) {
    case 'FASTEST':
      return 'trafast';
    case 'TOLL_FREE':
      return 'traavoidtoll';
    case 'HIGHWAY_FIRST':
      return 'tracomfort';
    case 'RECOMMENDED':
    default:
      return 'traoptimal';
  }
}

export async function fetchNaverRoute(
  origin: LatLng,
  destination: LatLng,
  preference: RoutePreference,
  config: AppConfig,
  waypoints?: WaypointInput[],
): Promise<NormalizedRoute> {
  if (!config.naverClientId || !config.naverClientSecret) {
    throw new ProviderRequestError({
      provider: 'naver',
      code: 'MISSING_KEY',
      message: 'NAVER_CLIENT_ID / NAVER_CLIENT_SECRET이 설정되지 않았습니다.',
    });
  }

  const option = mapNaverOption(preference);
  const url = new URL('https://maps.apigw.ntruss.com/map-direction/v1/driving');
  url.searchParams.set('start', `${origin.lng},${origin.lat}`);
  url.searchParams.set('goal', `${destination.lng},${destination.lat}`);
  if (waypoints && waypoints.length > 0) {
    url.searchParams.set(
      'waypoints',
      waypoints.slice(0, 5).map((w) => `${w.lng},${w.lat}`).join('|'),
    );
  }
  url.searchParams.set('option', option);

  const raw = await fetchJsonWithTimeout(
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
  );

  const payload = raw as { code?: number; message?: string } | null;
  if (payload && typeof payload.code === 'number' && payload.code !== 0) {
    throw new ProviderRequestError({
      provider: 'naver',
      code: 'NO_ROUTE',
      message: `NAVER 경로 탐색 실패 (code ${payload.code}): ${payload.message ?? '결과 없음'}`,
    });
  }

  try {
    return normalizeNaverRoute(raw, preference, Date.now(), option);
  } catch (err) {
    throw new ProviderRequestError({
      provider: 'naver',
      code: 'NO_ROUTE',
      message: err instanceof Error ? err.message : '네이버 경로를 파싱하지 못했습니다.',
    });
  }
}
