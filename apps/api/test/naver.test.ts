import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { loadConfig, type AppConfig } from '../src/config';
import { fetchNaverRoute } from '../src/providers/naver';
import { reverseGeocodeLive } from '../src/providers/places';

const BASE_CONFIG: AppConfig = {
  port: 0,
  host: '127.0.0.1',
  corsOrigin: true,
  providerTimeoutMs: 2_000,
  tmapAppKey: '',
  naverClientId: 'test-naver-id',
  naverClientSecret: 'test-naver-secret',
  kakaoRestApiKey: 'test-kakao-key',
  dataGoKrApiKey: '',
  opinetApiKey: '',
  tmapDailyLimit: 1_000,
  naverDailyLimit: 2_000,
  kakaoDailyLimit: 5_000,
  routeCacheTtlMs: 20_000,
  rateLimitEnabled: false,
  rateLimitConsensusPerMin: 90,
  rateLimitApiPerMin: 180,
};

const ORIGINAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

describe('Naver Maps Directions 5 hardening & Reverse Geocoding fallback', () => {
  it('defaults NAVER_DAILY_LIMIT to 2,000/day (60,000/month free tier)', () => {
    const cfg = loadConfig({});
    assert.equal(cfg.naverDailyLimit, 2_000);
  });

  it('throws explicit NO_ROUTE when Directions 5 returns HTTP 200 with code !== 0', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ code: 2, message: '출발지 또는 도착지가 도로 주변이 아닙니다.' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    await assert.rejects(
      () =>
        fetchNaverRoute(
          { lat: 37.174961, lng: 127.133409 },
          { lat: 37.39476, lng: 127.11121 },
          'RECOMMENDED',
          BASE_CONFIG,
        ),
      (err: unknown) => {
        const e = err as { detail?: { code?: string }; message?: string };
        return (
          e.detail?.code === 'NO_ROUTE' &&
          typeof e.message === 'string' &&
          e.message.includes('code 2') &&
          e.message.includes('도로 주변')
        );
      },
    );
  });

  it('sends up to 5 waypoints to Directions 5 (and truncates beyond 5)', async () => {
    let capturedUrl = '';
    globalThis.fetch = (async (input: string | URL | Request) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          code: 0,
          message: '길찾기를 성공하였습니다.',
          route: {
            traoptimal: [
              {
                summary: { distance: 1200, duration: 180000, tollFare: 0 },
                path: [
                  [127.1, 37.2],
                  [127.11, 37.21],
                ],
                guide: [
                  { pointIndex: 0, distance: 1200, duration: 180000, instructions: '출발', type: 1 },
                  { pointIndex: 1, distance: 0, duration: 0, instructions: '목적지', type: 88 },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const waypoints = Array.from({ length: 6 }, (_, i) => ({
      lat: 37.2 + i * 0.01,
      lng: 127.1 + i * 0.01,
    }));
    const route = await fetchNaverRoute(
      { lat: 37.174961, lng: 127.133409 },
      { lat: 37.39476, lng: 127.11121 },
      'RECOMMENDED',
      BASE_CONFIG,
      waypoints,
    );

    const parsed = new URL(capturedUrl);
    const sent = parsed.searchParams.get('waypoints')?.split('|') ?? [];
    assert.equal(sent.length, 5);
    assert.equal(route.provider, 'naver');
  });

  it('returns Kakao result without calling Naver when Kakao succeeds', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response(
        JSON.stringify({
          documents: [
            {
              region_type: 'H',
              region_1depth_name: '경기도',
              region_2depth_name: '화성시 동탄구',
              region_3depth_name: '동탄9동',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const res = await reverseGeocodeLive({ lat: 37.174961, lng: 127.133409 }, BASE_CONFIG);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('dapi.kakao.com'));
    assert.equal(res.source, 'kakao');
    assert.equal(res.fallbackFrom, undefined);
    assert.equal(res.label, '화성시 동탄구 동탄9동');
    assert.equal(res.regionType, 'H');
    assert.equal(res.errors.length, 0);
  });

  it('falls back to Naver Reverse Geocoding v2 on Kakao failure (including Sejong empty area2)', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('dapi.kakao.com')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response(
        JSON.stringify({
          status: { code: 0, name: 'ok', message: 'done' },
          results: [
            {
              name: 'admcode',
              region: {
                area1: { name: '세종특별자치시' },
                area2: { name: '' },
                area3: { name: '도담동' },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const res = await reverseGeocodeLive({ lat: 36.5008, lng: 127.2654 }, BASE_CONFIG);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].includes('maps.apigw.ntruss.com/map-reversegeocode/v2/gc'));
    assert.equal(res.source, 'naver');
    assert.equal(res.fallbackFrom, 'kakao');
    assert.equal(res.label, '세종특별자치시 도담동');
    assert.equal(res.regionType, 'H');
    assert.equal(res.errors.length, 0);
  });

  it('returns both provider errors when Kakao and Naver Reverse Geocoding both fail', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('dapi.kakao.com')) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({ status: { code: 3, name: 'no results', message: '결과 없음' }, results: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const res = await reverseGeocodeLive({ lat: 34.0, lng: 125.0 }, BASE_CONFIG);
    assert.equal(res.label, null);
    assert.equal(res.source, null);
    assert.equal(res.errors.length, 2);
    assert.equal(res.errors[0].provider, 'kakao');
    assert.equal(res.errors[1].provider, 'naver');
    assert.equal(res.errors[1].code, 'NO_ROUTE');
  });
});
