import { ALL_PROVIDERS, type ProviderId } from '@navivote/consensus';
import type { FastifyInstance } from 'fastify';
import type { ProviderCircuitBreaker } from '../circuitBreaker';
import type { AppConfig } from '../config';
import type { QuotaAndCacheManager } from '../quota';

export function registerDiagnosticsRoute(
  app: FastifyInstance,
  config: AppConfig,
  quotaManager: QuotaAndCacheManager,
  circuitBreaker: ProviderCircuitBreaker,
): void {
  app.get('/api/diagnostics/providers', async () => {
    const now = Date.now();
    const configured: Record<ProviderId, boolean> = {
      tmap: Boolean(config.tmapAppKey),
      naver: Boolean(config.naverClientId && config.naverClientSecret),
      kakao: Boolean(config.kakaoRestApiKey),
    };
    const quota = quotaManager.getSnapshot(now);
    const circuitBreakers = circuitBreaker.getSnapshot(now);

    return {
      ok: true,
      timestamp: now,
      providers: configured,
      poiProviders: {
        kakao: configured.kakao,
        tmap: configured.tmap,
      },
      quota,
      circuitBreakers,
      summaryKo: ALL_PROVIDERS.map((p) => {
        if (!configured[p]) return `${p}: 미설정`;
        const b = circuitBreakers[p];
        if (b.state === 'OPEN') return `${p}: 차단(${b.retryAfterSec}s)`;
        if (b.state === 'HALF_OPEN') return `${p}: 복구점검`;
        return `${p}: 정상`;
      }).join(' · '),
    };
  });

  app.post<{ Body?: { provider?: ProviderId | 'all' } }>(
    '/api/diagnostics/breakers/reset',
    async (request) => {
      const target = request.body?.provider;
      if (target && target !== 'all' && ALL_PROVIDERS.includes(target)) {
        circuitBreaker.reset(target);
      } else {
        circuitBreaker.reset();
      }
      const now = Date.now();
      return {
        ok: true,
        timestamp: now,
        circuitBreakers: circuitBreaker.getSnapshot(now),
      };
    },
  );
}
