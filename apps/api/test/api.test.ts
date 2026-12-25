import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config';
import { MOCK_SCENARIOS } from '../src/mock/scenarios';
import { buildApp } from '../src/server';

const emptyKeyConfig = {
  ...loadConfig({}),
  tmapAppKey: '',
  naverClientId: '',
  naverClientSecret: '',
  kakaoRestApiKey: '',
};

describe('NaviVote Fastify API proxy', () => {
  let app: FastifyInstance;

  before(async () => {
    app = await buildApp(emptyKeyConfig);
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it('GET /health reports provider key availability and mock scenarios', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.ok, true);
    assert.equal(body.mockAvailable, true);
    assert.deepEqual(body.providers, { tmap: false, naver: false, kakao: false });
    assert.equal(body.scenarios.length, 5);
    assert.equal(body.quota.cacheTtlMs, 20_000);
    assert.equal(body.quota.providers.tmap.limit, 1_000);
    assert.equal(body.quota.providers.tmap.used, 0);
  });

  it('GET /api/places/reverse validates coords, resolves Dongtan mock dong, and reports MISSING_KEY in live mode', async () => {
    const bad = await app.inject({ method: 'GET', url: '/api/places/reverse?lat=abc&lng=127' });
    assert.equal(bad.statusCode, 400);

    const mockRes = await app.inject({
      method: 'GET',
      url: '/api/places/reverse?lat=37.174961&lng=127.133409&mode=mock',
    });
    assert.equal(mockRes.statusCode, 200);
    assert.equal(mockRes.json().label, '화성시 동탄구 동탄9동');

    const liveRes = await app.inject({
      method: 'GET',
      url: '/api/places/reverse?lat=37.174961&lng=127.133409&mode=live',
    });
    assert.equal(liveRes.statusCode, 200);
    assert.equal(liveRes.json().label, null);
    assert.equal(liveRes.json().errors[0].code, 'MISSING_KEY');
  });

  it('GET /api/places/search validates query, searches mock POIs, and reports MISSING_KEY in live mode', async () => {
    const bad = await app.inject({ method: 'GET', url: '/api/places/search?q=' });
    assert.equal(bad.statusCode, 400);

    const mockRes = await app.inject({
      method: 'GET',
      url: `/api/places/search?q=${encodeURIComponent('판교역')}&mode=mock&lat=37.4979&lng=127.0276`,
    });
    assert.equal(mockRes.statusCode, 200);
    const mockBody = mockRes.json();
    assert.equal(mockBody.mode, 'mock');
    assert.ok(mockBody.places.length >= 1);
    assert.equal(mockBody.places[0].name, '판교역 신분당선');
    assert.ok(typeof mockBody.places[0].distanceM === 'number');

    const liveRes = await app.inject({
      method: 'GET',
      url: `/api/places/search?q=${encodeURIComponent('판교역')}&mode=live`,
    });
    assert.equal(liveRes.statusCode, 200);
    const liveBody = liveRes.json();
    assert.equal(liveBody.mode, 'live');
    assert.equal(liveBody.places.length, 0); // never silently substitutes mock data
    assert.equal(liveBody.errors.length, 2);
    assert.ok(liveBody.errors.every((e: { code: string }) => e.code === 'MISSING_KEY'));
  });

  it('POST /api/routes/consensus runs gangnam-pangyo 2-1 majority with faster dissenting ETA delta', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'gangnam-pangyo')!;
    const res = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        preference: 'RECOMMENDED',
        mode: 'mock',
        scenarioId: sc.id,
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.vote.status, 'MAJORITY');
    assert.deepEqual(body.vote.agreeingProviders.sort(), ['naver', 'tmap']);
    assert.deepEqual(body.vote.dissentingProviders, ['kakao']);
    const kakao = body.vote.providerVotes.find((v: { provider: string }) => v.provider === 'kakao');
    assert.ok(kakao.etaDeltaFromWinnerSec < 0);
  });

  it('POST /api/routes/consensus runs seoul-jamsil 1-1-1 tie with continuity vs fastest ETA', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'seoul-jamsil')!;
    const fastest = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        preference: 'RECOMMENDED',
        mode: 'mock',
        scenarioId: sc.id,
        tieBreakerPolicy: 'FASTEST_ETA',
      },
    });
    assert.equal(fastest.statusCode, 200);
    assert.equal(fastest.json().vote.status, 'TIE_3WAY');
    assert.equal(fastest.json().vote.winningProvider, 'naver');

    const held = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        preference: 'RECOMMENDED',
        mode: 'mock',
        scenarioId: sc.id,
        previousWinner: 'tmap',
        tieBreakerPolicy: 'FASTEST_ETA',
      },
    });
    assert.equal(held.statusCode, 200);
    assert.equal(held.json().vote.winningProvider, 'tmap');
    assert.equal(held.json().vote.tieBreakReason, 'CONTINUITY_HYSTERESIS');
  });

  it('POST /api/routes/consensus supports outage scenario, forceTie, and forceOutage', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'yeouido-icn')!;
    const outageRes = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'mock',
        scenarioId: sc.id,
      },
    });
    assert.equal(outageRes.statusCode, 200);
    const outageBody = outageRes.json();
    assert.deepEqual(outageBody.vote.offlineProviders, ['kakao']);
    assert.equal(outageBody.errors[0].code, 'TIMEOUT');

    const forceRes = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: MOCK_SCENARIOS[0].origin,
        destination: MOCK_SCENARIOS[0].destination,
        mode: 'mock',
        scenarioId: 'gangnam-pangyo',
        forceTie: true,
        forceOutage: ['naver'],
      },
    });
    assert.equal(forceRes.statusCode, 200);
    const forceBody = forceRes.json();
    assert.equal(forceBody.vote.status, 'TIE_2WAY');
    assert.deepEqual(forceBody.vote.offlineProviders, ['naver']);
  });

  it('POST /api/routes/consensus handles 2-provider mode (Naver offline TIE_2WAY and Kakao offline 2/2)', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'gangnam-pangyo')!;

    // Naver offline -> TMAP vs Kakao TIE_2WAY (FASTEST_ETA picks Kakao)
    const tieFast = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'mock',
        scenarioId: sc.id,
        forceOutage: ['naver'],
        tieBreakerPolicy: 'FASTEST_ETA',
      },
    });
    assert.equal(tieFast.statusCode, 200);
    const tieFastBody = tieFast.json();
    assert.equal(tieFastBody.vote.status, 'TIE_2WAY');
    assert.equal(tieFastBody.vote.winningProvider, 'kakao');
    assert.deepEqual(tieFastBody.vote.offlineProviders, ['naver']);

    // Naver offline with previousWinner='tmap' -> CONTINUITY_HYSTERESIS holds TMAP (ETA diff 140s > 120s -> falls back to FASTEST_ETA Kakao)
    const tieExceeded = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'mock',
        scenarioId: sc.id,
        forceOutage: ['naver'],
        previousWinner: 'tmap',
        tieBreakerPolicy: 'FASTEST_ETA',
      },
    });
    assert.equal(tieExceeded.statusCode, 200);
    assert.equal(tieExceeded.json().vote.winningProvider, 'kakao');
    assert.equal(tieExceeded.json().vote.tieBreakReason, 'FASTEST_ETA');

    // Kakao offline -> TMAP + Naver agree (2/2)
    const agree2 = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'mock',
        scenarioId: sc.id,
        forceOutage: ['kakao'],
      },
    });
    assert.equal(agree2.statusCode, 200);
    const agree2Body = agree2.json();
    assert.equal(agree2Body.vote.status, 'MAJORITY');
    assert.deepEqual(agree2Body.vote.agreeingProviders.sort(), ['naver', 'tmap']);
    assert.ok(agree2Body.vote.summaryKo.includes('(2/2)'));
  });

  it('POST /api/routes/consensus runs dongtan-bangbae real-drive fixture with tunnel filter, secondaryTurn, traffic, and 3-provider lane vote', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'dongtan-bangbae')!;
    const res = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'mock',
        scenarioId: sc.id,
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.vote.status, 'UNANIMOUS');
    assert.equal(body.vote.maneuver, 'LEFT');
    assert.equal(body.vote.tunnelContext, '청계산 지하차도 통과');
    assert.ok(body.vote.secondaryTurn);
    assert.equal(body.vote.secondaryTurn.maneuver, 'SLIGHT_RIGHT');
    assert.ok(body.vote.laneVote);
    assert.equal(body.vote.laneVote.status, 'UNANIMOUS');
    assert.equal(body.vote.laneVote.lanes.length, 7);
    assert.ok(Array.isArray(body.routes[0].trafficSegments) && body.routes[0].trafficSegments.length >= 3);
  });

  it('POST /api/routes/consensus returns explicit MISSING_KEY errors in live mode with no mock fallback', async () => {
    const sc = MOCK_SCENARIOS[0];
    const res = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        mode: 'live',
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.routes.length, 0);
    assert.equal(body.vote.status, 'NO_ROUTE');
    assert.equal(body.errors.length, 3);
    assert.ok(body.errors.every((e: { code: string }) => e.code === 'MISSING_KEY'));
    assert.equal(body.quota.providers.tmap.used, 0);
    assert.equal(body.quota.providers.naver.used, 0);
    assert.equal(body.quota.providers.kakao.used, 0);
  });

  it('POST /api/routes/consensus supports HIGHWAY_FIRST and up to 3 waypoints in mock mode', async () => {
    const sc = MOCK_SCENARIOS.find((s) => s.id === 'dongtan-pangyo')!;
    const baseRes = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        preference: 'RECOMMENDED',
        mode: 'mock',
        scenarioId: sc.id,
      },
    });
    const hwWithWpRes = await app.inject({
      method: 'POST',
      url: '/api/routes/consensus',
      payload: {
        origin: sc.origin,
        destination: sc.destination,
        waypoints: [{ lat: 37.2349, lng: 127.1052, name: '기흥휴게소' }],
        preference: 'HIGHWAY_FIRST',
        mode: 'mock',
        scenarioId: sc.id,
      },
    });
    assert.equal(baseRes.statusCode, 200);
    assert.equal(hwWithWpRes.statusCode, 200);
    const hwBody = hwWithWpRes.json();
    assert.equal(hwBody.routes[0].preference, 'HIGHWAY_FIRST');
    assert.ok(hwBody.routes[0].steps.some((s: { roadName: string }) => s.roadName === '기흥휴게소'));
    assert.ok(hwBody.routes[0].summary.tollFareKrw >= 1200);
  });

  it('GET /api/places/nearby validates category/coords and returns sorted mock POIs', async () => {
    const badCat = await app.inject({
      method: 'GET',
      url: '/api/places/nearby?category=invalid&lat=37.17&lng=127.13',
    });
    assert.equal(badCat.statusCode, 400);

    for (const category of ['gas', 'ev', 'parking', 'rest']) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/places/nearby?category=${category}&lat=37.174961&lng=127.133409&mode=mock`,
      });
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assert.equal(body.category, category);
      assert.ok(body.places.length >= 2);
      assert.ok((body.places[0].distanceM ?? 0) <= (body.places[1].distanceM ?? Infinity));
    }

    const liveRes = await app.inject({
      method: 'GET',
      url: '/api/places/nearby?category=gas&lat=37.174961&lng=127.133409&mode=live',
    });
    assert.equal(liveRes.statusCode, 200);
    assert.equal(liveRes.json().errors[0].code, 'MISSING_KEY');
  });

  it('GET /api/safety/nearby validates coords and returns Dongtan9 school zone & camera fixtures in mock mode', async () => {
    const bad = await app.inject({ method: 'GET', url: '/api/safety/nearby?lat=bad&lng=127' });
    assert.equal(bad.statusCode, 400);

    const res = await app.inject({
      method: 'GET',
      url: '/api/safety/nearby?lat=37.174961&lng=127.133409&radiusM=1500&mode=mock',
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.mode, 'mock');
    assert.ok(body.alerts.some((a: { type: string }) => a.type === 'SCHOOL_ZONE'));
    assert.ok(body.alerts.some((a: { type: string }) => a.type === 'SPEED_BUMP'));
    assert.ok(body.alerts.some((a: { type: string }) => a.type === 'CAMERA_SIGNAL_SPEED'));
    assert.equal(body.osmMaxSpeedKmh, 30);
  });

  it('sets security headers and enforces sliding-window rate limits with 429 + Retry-After while exempting /health', async () => {
    const limitedApp = await buildApp(
      loadConfig({
        RATE_LIMIT_ENABLED: 'true',
        RATE_LIMIT_CONSENSUS_PER_MIN: '2',
        RATE_LIMIT_API_PER_MIN: '3',
      }),
    );
    try {
      const sc = MOCK_SCENARIOS[0];
      const r1 = await limitedApp.inject({
        method: 'POST',
        url: '/api/routes/consensus',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        payload: { origin: sc.origin, destination: sc.destination, mode: 'mock', scenarioId: sc.id },
      });
      assert.equal(r1.statusCode, 200);
      assert.equal(r1.headers['x-content-type-options'], 'nosniff');
      assert.equal(r1.headers['x-frame-options'], 'DENY');
      assert.equal(r1.headers['referrer-policy'], 'no-referrer');
      assert.ok(String(r1.headers['permissions-policy']).includes('camera=()'));
      assert.equal(r1.headers['x-ratelimit-limit'], '2');
      assert.equal(r1.headers['x-ratelimit-remaining'], '1');

      const r2 = await limitedApp.inject({
        method: 'POST',
        url: '/api/routes/consensus',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        payload: { origin: sc.origin, destination: sc.destination, mode: 'mock', scenarioId: sc.id },
      });
      assert.equal(r2.statusCode, 200);
      assert.equal(r2.headers['x-ratelimit-remaining'], '0');

      const r3 = await limitedApp.inject({
        method: 'POST',
        url: '/api/routes/consensus',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        payload: { origin: sc.origin, destination: sc.destination, mode: 'mock', scenarioId: sc.id },
      });
      assert.equal(r3.statusCode, 429);
      assert.ok(Number(r3.headers['retry-after']) >= 1);
      assert.ok(r3.json().retryAfterSec >= 1);

      // /health stays exempt even when same IP is rate-limited
      const healthRes = await limitedApp.inject({
        method: 'GET',
        url: '/health',
        headers: { 'x-forwarded-for': '203.0.113.10' },
      });
      assert.equal(healthRes.statusCode, 200);
      assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');
    } finally {
      await limitedApp.close();
    }
  });
});
