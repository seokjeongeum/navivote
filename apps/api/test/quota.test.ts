import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NormalizedRoute } from '@navivote/consensus';
import { buildRouteCacheKey, getKstDateKey, QuotaAndCacheManager } from '../src/quota';

const SAMPLE_ROUTE: NormalizedRoute = {
  provider: 'tmap',
  preference: 'RECOMMENDED',
  fetchedAt: 1_000,
  summary: { totalDistanceM: 1200, totalDurationSec: 180, tollFareKrw: 0 },
  polyline: [
    { lat: 37.1749, lng: 127.1334 },
    { lat: 37.185, lng: 127.131 },
  ],
  cumulativeDistancesM: [0, 1200],
  steps: [],
};

describe('QuotaAndCacheManager', () => {
  it('resets daily counters at KST midnight rollover', () => {
    const beforeMidnightKst = Date.parse('2026-12-18T14:59:59Z'); // 2026-12-18 23:59:59 KST
    const afterMidnightKst = Date.parse('2026-12-18T15:00:00Z'); // 2026-12-19 00:00:00 KST

    assert.equal(getKstDateKey(beforeMidnightKst), '2026-12-18');
    assert.equal(getKstDateKey(afterMidnightKst), '2026-12-19');

    const mgr = new QuotaAndCacheManager(
      { limits: { tmap: 10, naver: 10, kakao: 10 }, cacheTtlMs: 20_000 },
      beforeMidnightKst,
    );
    mgr.recordOutboundCall('tmap', beforeMidnightKst);
    assert.equal(mgr.getSnapshot(beforeMidnightKst).providers.tmap.used, 1);

    const rolled = mgr.getSnapshot(afterMidnightKst);
    assert.equal(rolled.dateKst, '2026-12-19');
    assert.equal(rolled.providers.tmap.used, 0);
    assert.equal(rolled.cacheHits, 0);
  });

  it('emits warn_90 and warn_100 warnings without blocking calls', () => {
    const now = Date.parse('2026-12-19T00:00:00Z');
    const mgr = new QuotaAndCacheManager(
      { limits: { tmap: 10, naver: 10, kakao: 10 }, cacheTtlMs: 20_000 },
      now,
    );

    for (let i = 0; i < 8; i += 1) mgr.recordOutboundCall('tmap', now);
    assert.equal(mgr.getSnapshot(now).providers.tmap.level, 'ok');
    assert.equal(mgr.getSnapshot(now).warnings.length, 0);

    mgr.recordOutboundCall('tmap', now); // 9/10 = 90%
    const w90 = mgr.getSnapshot(now);
    assert.equal(w90.providers.tmap.level, 'warn_90');
    assert.ok(w90.warnings[0].includes('90%'));

    mgr.recordOutboundCall('tmap', now); // 10/10 = 100%
    mgr.recordOutboundCall('tmap', now); // 11/10 = 110% (still allowed, warn-only)
    const w100 = mgr.getSnapshot(now);
    assert.equal(w100.providers.tmap.level, 'warn_100');
    assert.equal(w100.providers.tmap.used, 11);
    assert.ok(w100.warnings[0].includes('경고 전용'));
  });

  it('caches routes on ~50m grid for 20s and respects maxCacheEntries bound', () => {
    const now = 1_000_000;
    const mgr = new QuotaAndCacheManager(
      { limits: { tmap: 100, naver: 100, kakao: 100 }, cacheTtlMs: 20_000, maxCacheEntries: 2 },
      now,
    );

    const k1 = buildRouteCacheKey(
      'tmap',
      'RECOMMENDED',
      { lat: 37.17496, lng: 127.13341 },
      { lat: 37.39476, lng: 127.11121 },
    );
    const kNear = buildRouteCacheKey(
      'tmap',
      'RECOMMENDED',
      { lat: 37.17498, lng: 127.13343 }, // same ~50m grid cell
      { lat: 37.39475, lng: 127.11122 },
    );
    assert.equal(k1, kNear);

    mgr.setCachedRoute(k1, SAMPLE_ROUTE, now);
    assert.ok(mgr.getCachedRoute(kNear, now + 19_000));
    assert.equal(mgr.getSnapshot(now + 19_000).cacheHits, 1);
    assert.equal(mgr.getCachedRoute(kNear, now + 20_000), null); // expired

    // Bound check: storing 3 distinct keys evicts oldest
    mgr.setCachedRoute('a', SAMPLE_ROUTE, now);
    mgr.setCachedRoute('b', SAMPLE_ROUTE, now);
    mgr.setCachedRoute('c', SAMPLE_ROUTE, now);
    assert.equal(mgr.getCachedRoute('a', now + 100), null);
    assert.ok(mgr.getCachedRoute('c', now + 100));
  });
});
