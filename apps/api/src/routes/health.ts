import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import { MOCK_SCENARIOS } from '../mock/scenarios';
import type { QuotaAndCacheManager } from '../quota';

export function registerHealthRoute(
  app: FastifyInstance,
  config: AppConfig,
  quotaManager: QuotaAndCacheManager,
): void {
  app.get('/health', async () => {
    const hasTmap = Boolean(config.tmapAppKey);
    const hasNaver = Boolean(config.naverClientId && config.naverClientSecret);
    const hasKakao = Boolean(config.kakaoRestApiKey);

    return {
      ok: true,
      providers: {
        tmap: hasTmap,
        naver: hasNaver,
        kakao: hasKakao,
      },
      poiProviders: {
        kakao: hasKakao,
        tmap: hasTmap,
      },
      opinet: Boolean(config.opinetApiKey),
      mockAvailable: true,
      scenarios: MOCK_SCENARIOS,
      quota: quotaManager.getSnapshot(),
    };
  });
}
