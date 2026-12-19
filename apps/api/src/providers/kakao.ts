import {
  normalizeKakaoRoute,
  type LatLng,
  type NormalizedRoute,
  type RoutePreference,
  type WaypointInput,
} from '@navivote/consensus';
import type { AppConfig } from '../config';
import { fetchJsonWithTimeout, ProviderRequestError } from './http';

function applyKakaoParams(url: URL, preference: RoutePreference): void {
  switch (preference) {
    case 'FASTEST':
      url.searchParams.set('priority', 'TIME');
      break;
    case 'TOLL_FREE':
      url.searchParams.set('priority', 'RECOMMEND');
      url.searchParams.set('avoid', 'toll');
      break;
    case 'HIGHWAY_FIRST':
      url.searchParams.set('priority', 'RECOMMEND');
      url.searchParams.set('roadevent', '2');
      break;
    case 'RECOMMENDED':
    default:
      url.searchParams.set('priority', 'RECOMMEND');
      break;
  }
}

export async function fetchKakaoRoute(
  origin: LatLng,
  destination: LatLng,
  preference: RoutePreference,
  config: AppConfig,
  waypoints?: WaypointInput[],
): Promise<NormalizedRoute> {
  if (!config.kakaoRestApiKey) {
    throw new ProviderRequestError({
      provider: 'kakao',
      code: 'MISSING_KEY',
      message: 'KAKAO_REST_API_KEY가 설정되지 않았습니다.',
    });
  }

  const url = new URL('https://apis-navi.kakaomobility.com/v1/directions');
  url.searchParams.set('origin', `${origin.lng},${origin.lat}`);
  url.searchParams.set('destination', `${destination.lng},${destination.lat}`);
  if (waypoints && waypoints.length > 0) {
    const encoded = waypoints
      .slice(0, 3)
      .map((w) => (w.name ? `${w.lng},${w.lat},name=${w.name.replace(/[|,]/g, ' ')}` : `${w.lng},${w.lat}`))
      .join('|');
    url.searchParams.set('waypoints', encoded);
  }
  applyKakaoParams(url, preference);

  const raw = await fetchJsonWithTimeout(
    'kakao',
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `KakaoAK ${config.kakaoRestApiKey}`,
      },
    },
    config.providerTimeoutMs,
  );

  try {
    return normalizeKakaoRoute(raw, preference, Date.now());
  } catch (err) {
    throw new ProviderRequestError({
      provider: 'kakao',
      code: 'NO_ROUTE',
      message: err instanceof Error ? err.message : '카카오 경로를 파싱하지 못했습니다.',
    });
  }
}
