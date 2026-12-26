import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ProviderCircuitBreaker } from '../src/circuitBreaker';
import { buildApp } from '../src/server';
import type { AppConfig } from '../src/config';

const TEST_CONFIG: AppConfig = {
  host: '127.0.0.1',
  port: 0,
  corsOrigin: true,
  providerTimeoutMs: 1000,
  tmapAppKey: '',
  naverClientId: '',
  naverClientSecret: '',
  kakaoRestApiKey: '',
  dataGoKrApiKey: '',
  opinetApiKey: '',
  tmapDailyLimit: 1000,
  naverDailyLimit: 2000,
  kakaoDailyLimit: 5000,
  routeCacheTtlMs: 20_000,
  rateLimitEnabled: false,
  rateLimitConsensusPerMin: 60,
  rateLimitApiPerMin: 120,
};

describe('ProviderCircuitBreaker & diagnostics routes', () => {
  it('opens after 3 transient failures, ignores MISSING_KEY/FORCED_OUTAGE, and recovers via HALF_OPEN', () => {
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 });
    const t0 = 1_000_000;

    // Non-transient codes never trip the breaker
    breaker.recordFailure('tmap', 'MISSING_KEY', 'no key', t0);
    breaker.recordFailure('tmap', 'FORCED_OUTAGE', 'forced', t0 + 1);
    breaker.recordFailure('tmap', 'NO_ROUTE', 'empty', t0 + 2);
    assert.equal(breaker.getSnapshot(t0 + 3).tmap.state, 'CLOSED');
    assert.equal(breaker.canAttempt('tmap', t0 + 3).allowed, true);

    // 3 consecutive transient errors trip OPEN
    breaker.recordFailure('tmap', 'TIMEOUT', 'timeout 1', t0 + 10);
    breaker.recordFailure('tmap', 'HTTP_ERROR', '503 error', t0 + 20);
    assert.equal(breaker.getSnapshot(t0 + 25).tmap.state, 'CLOSED');
    breaker.recordFailure('tmap', 'INVALID_RESPONSE', 'bad json', t0 + 30);

    const openSnap = breaker.getSnapshot(t0 + 5_030).tmap;
    assert.equal(openSnap.state, 'OPEN');
    assert.ok(openSnap.retryAfterSec >= 54 && openSnap.retryAfterSec <= 56);
    assert.equal(breaker.canAttempt('tmap', t0 + 5_030).allowed, false);

    // After 60s -> HALF_OPEN allows exactly 1 probe
    assert.equal(breaker.canAttempt('tmap', t0 + 60_030).allowed, true);
    assert.equal(breaker.getSnapshot(t0 + 60_030).tmap.state, 'HALF_OPEN');
    assert.equal(breaker.canAttempt('tmap', t0 + 60_031).allowed, false);

    // Probe failure re-opens immediately
    breaker.recordFailure('tmap', 'TIMEOUT', 'still down', t0 + 60_040);
    assert.equal(breaker.getSnapshot(t0 + 60_050).tmap.state, 'OPEN');

    // Manual reset returns to CLOSED
    breaker.reset('tmap');
    assert.equal(breaker.getSnapshot(t0 + 60_060).tmap.state, 'CLOSED');
    assert.equal(breaker.canAttempt('tmap', t0 + 60_060).allowed, true);

    // Probe success after re-opening closes breaker cleanly
    breaker.recordFailure('naver', 'HTTP_ERROR', 'e1', t0);
    breaker.recordFailure('naver', 'HTTP_ERROR', 'e2', t0 + 1);
    breaker.recordFailure('naver', 'HTTP_ERROR', 'e3', t0 + 2);
    assert.equal(breaker.canAttempt('naver', t0 + 61_000).allowed, true);
    breaker.recordSuccess('naver', t0 + 61_100);
    assert.equal(breaker.getSnapshot(t0 + 61_100).naver.state, 'CLOSED');
    assert.equal(breaker.getSnapshot(t0 + 61_100).naver.consecutiveFailures, 0);
  });

  it('exposes GET /api/diagnostics/providers and POST /api/diagnostics/breakers/reset', async () => {
    const app = await buildApp(TEST_CONFIG);
    try {
      const diagRes = await app.inject({ method: 'GET', url: '/api/diagnostics/providers' });
      assert.equal(diagRes.statusCode, 200);
      const diag = diagRes.json();
      assert.equal(diag.ok, true);
      assert.equal(diag.circuitBreakers.tmap.state, 'CLOSED');
      assert.equal(diag.circuitBreakers.naver.state, 'CLOSED');
      assert.equal(diag.circuitBreakers.kakao.state, 'CLOSED');
      assert.deepEqual(diag.providers, { tmap: false, naver: false, kakao: false });
      assert.equal(diag.opinet, false);

      const badPing = await app.inject({
        method: 'POST',
        url: '/api/diagnostics/providers/ping',
        payload: { provider: 'unknown' },
      });
      assert.equal(badPing.statusCode, 400);

      for (const p of ['tmap', 'naver', 'naver-reverse', 'kakao', 'opinet']) {
        const pingRes = await app.inject({
          method: 'POST',
          url: '/api/diagnostics/providers/ping',
          payload: { provider: p },
        });
        assert.equal(pingRes.statusCode, 200);
        const ping = pingRes.json();
        assert.equal(ping.ok, false);
        assert.equal(ping.provider, p);
        assert.equal(ping.code, 'MISSING_KEY');
        assert.ok(ping.hintKo);
      }

      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/diagnostics/breakers/reset',
        payload: { provider: 'all' },
      });
      assert.equal(resetRes.statusCode, 200);
      assert.equal(resetRes.json().ok, true);
    } finally {
      await app.close();
    }
  });
});
