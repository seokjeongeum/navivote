import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { katecToWgs84, wgs84ToKatec } from '../src/providers/katec';
import { fetchOpinetAvgPrices, fetchOpinetNearbyStations } from '../src/providers/opinet';
import { buildApp } from '../src/server';
import { loadConfig } from '../src/config';

const TEST_CONFIG = {
  ...loadConfig({}),
  tmapAppKey: '',
  naverClientId: '',
  naverClientSecret: '',
  kakaoRestApiKey: '',
  dataGoKrApiKey: '',
  opinetApiKey: '',
  rateLimitEnabled: false,
};

function haversineM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const r = 6371000;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(s));
}

describe('WGS84 <-> KATEC converter & Opinet fuel API', () => {
  it('round-trips Korean WGS84 coordinates through KATEC within 2 meters', () => {
    const samples = [
      { name: 'Seoul City Hall', lat: 37.5665, lng: 126.978 },
      { name: 'Dongtan9', lat: 37.174961, lng: 127.133409 },
      { name: 'Busan Station', lat: 35.115225, lng: 129.042243 },
    ];
    for (const s of samples) {
      const k = wgs84ToKatec(s.lat, s.lng);
      assert.ok(k.x > 200_000 && k.x < 600_000, `Expected valid KATEC X for ${s.name}, got ${k.x}`);
      assert.ok(k.y > 200_000 && k.y < 700_000, `Expected valid KATEC Y for ${s.name}, got ${k.y}`);
      const back = katecToWgs84(k.x, k.y);
      const errM = haversineM(s.lat, s.lng, back.lat, back.lng);
      assert.ok(errM < 2, `Expected <2m round-trip error for ${s.name}, got ${errM.toFixed(3)}m`);
    }
  });

  it('returns explicit missing_key and no-store header when OPINET_API_KEY is unset', async () => {
    const app = await buildApp(TEST_CONFIG);
    try {
      const pricesRes = await app.inject({ method: 'GET', url: '/api/fuel/prices' });
      assert.equal(pricesRes.statusCode, 200);
      assert.equal(pricesRes.headers['cache-control'], 'no-store');
      const prices = pricesRes.json();
      assert.equal(prices.ok, false);
      assert.equal(prices.configured, false);
      assert.equal(prices.source, 'missing_key');
      assert.equal(prices.error.code, 'MISSING_KEY');

      const nearbyBad = await app.inject({
        method: 'GET',
        url: '/api/fuel/nearby?lat=37.17&lng=127.13&prodcd=INVALID',
      });
      assert.equal(nearbyBad.statusCode, 400);

      const nearbyRes = await app.inject({
        method: 'GET',
        url: '/api/fuel/nearby?lat=37.174961&lng=127.133409&prodcd=B027&radius=3000&sort=1',
      });
      assert.equal(nearbyRes.statusCode, 200);
      assert.equal(nearbyRes.headers['cache-control'], 'no-store');
      const nearby = nearbyRes.json();
      assert.equal(nearby.ok, false);
      assert.equal(nearby.source, 'missing_key');
      assert.deepEqual(nearby.stations, []);
    } finally {
      await app.close();
    }
  });

  it('parses Opinet avgAllPrice.do and aroundAll.do JSON responses cleanly', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('avgAllPrice.do')) {
        return new Response(
          JSON.stringify({
            RESULT: {
              OIL: [
                { TRADE_DT: '20261226', PRODCD: 'B027', PRODNM: '휘발유', PRICE: 1695.5, DIFF: -1.2 },
                { TRADE_DT: '20261226', PRODCD: 'B034', PRODNM: '고급휘발유', PRICE: 1940.0, DIFF: 0.5 },
                { TRADE_DT: '20261226', PRODCD: 'D047', PRODNM: '자동차용경유', PRICE: 1550.25, DIFF: 0.0 },
                { TRADE_DT: '20261226', PRODCD: 'K015', PRODNM: '자동차용부탄', PRICE: 1055.0, DIFF: -0.3 },
              ],
            },
          }),
          { status: 200 },
        );
      }
      const k = wgs84ToKatec(37.18, 127.13);
      return new Response(
        JSON.stringify({
          RESULT: {
            OIL: {
              UNI_ID: 'A0012345',
              POLL_DIV_CD: 'RTE',
              OS_NM: '동탄알뜰주유소',
              PRICE: 1619,
              DISTANCE: 850.4,
              GIS_X_COOR: k.x,
              GIS_Y_COOR: k.y,
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const avg = await fetchOpinetAvgPrices({ opinetApiKey: 'TEST_KEY', providerTimeoutMs: 4000 });
      assert.equal(avg.ok, true);
      assert.equal(avg.source, 'opinet');
      assert.equal(avg.tradeDate, '2026-12-26');
      assert.equal(avg.prices?.gasoline?.priceKrw, 1695.5);
      assert.equal(avg.prices?.lpg?.diffKrw, -0.3);

      const nearby = await fetchOpinetNearbyStations(
        { lat: 37.174961, lng: 127.133409, prodCode: 'B027', radiusM: 3000, sort: 1 },
        { opinetApiKey: 'TEST_KEY', providerTimeoutMs: 4000 },
      );
      assert.equal(nearby.ok, true);
      assert.equal(nearby.stations.length, 1);
      assert.equal(nearby.stations[0].brandNameKo, '자영알뜰');
      assert.equal(nearby.stations[0].priceKrw, 1619);
      assert.equal(nearby.stations[0].distanceM, 850);
      assert.ok(haversineM(37.18, 127.13, nearby.stations[0].lat, nearby.stations[0].lng) < 5);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
