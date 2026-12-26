import { ALL_PROVIDERS, type ProviderId } from '@navivote/consensus';
import type { FastifyInstance } from 'fastify';
import type { ProviderCircuitBreaker } from '../circuitBreaker';
import type { AppConfig } from '../config';
import { toProviderError } from '../providers/http';
import { fetchKakaoRoute } from '../providers/kakao';
import { fetchNaverRoute } from '../providers/naver';
import { fetchOpinetAvgPrices } from '../providers/opinet';
import { reverseGeocodeNaver } from '../providers/places';
import { fetchTmapRoute } from '../providers/tmap';
import type { QuotaAndCacheManager } from '../quota';

const PING_ORIGIN = { lat: 37.174961, lng: 127.133409 };
const PING_DEST = { lat: 37.39476, lng: 127.11121 };

type PingProvider = ProviderId | 'opinet' | 'naver-reverse';
const VALID_PING_PROVIDERS = new Set<PingProvider>([
  'tmap',
  'naver',
  'kakao',
  'opinet',
  'naver-reverse',
]);

function getActivationHintKo(provider: PingProvider, code: string): string | null {
  if (provider === 'naver-reverse' && (code === 'MISSING_KEY' || code === 'HTTP_ERROR' || code === 'NO_ROUTE')) {
    return 'console.ncloud.com/maps/subscription → NaviVote Application → Reverse Geocoding 체크 여부를 확인하세요.';
  }
  if (provider === 'naver' && (code === 'MISSING_KEY' || code === 'HTTP_ERROR')) {
    return 'console.ncloud.com/maps/subscription (구 AI NAVER API 종료) → Maps Application에서 Directions 5 + Reverse Geocoding 체크 → 월 한도 60,000건 설정 후 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET을 Vercel에 등록하세요.';
  }
  if (provider === 'tmap' && (code === 'MISSING_KEY' || code === 'HTTP_ERROR')) {
    return 'openapi.sk.com 대시보드 → TMAP 무료사용(자동차 경로안내) 가입 및 TMAP_APP_KEY를 확인하세요.';
  }
  if (provider === 'kakao' && (code === 'MISSING_KEY' || code === 'HTTP_ERROR')) {
    return 'Kakao Developers → 카카오모빌리티 길찾기 및 카카오맵(Local) 활성화 ON 여부를 확인하세요.';
  }
  if (provider === 'opinet' && (code === 'MISSING_KEY' || code === 'HTTP_ERROR' || code === 'PARSE_ERROR')) {
    return 'opinet.co.kr 오픈 API 무료 인증키 발급 후 Vercel 환경 변수 OPINET_API_KEY를 등록하세요.';
  }
  return null;
}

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
    const opinetConfigured = Boolean(config.opinetApiKey);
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
      opinet: opinetConfigured,
      quota,
      circuitBreakers,
      summaryKo: [
        ...ALL_PROVIDERS.map((p) => {
          if (!configured[p]) return `${p}: 미설정`;
          const b = circuitBreakers[p];
          if (b.state === 'OPEN') return `${p}: 차단(${b.retryAfterSec}s)`;
          if (b.state === 'HALF_OPEN') return `${p}: 복구점검`;
          return `${p}: 정상`;
        }),
        `opinet: ${opinetConfigured ? '설정됨' : '미설정'}`,
      ].join(' · '),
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

  app.post<{ Body?: { provider?: string } }>(
    '/api/diagnostics/providers/ping',
    async (request, reply) => {
      const provider = (request.body?.provider ?? '').trim().toLowerCase() as PingProvider;
      if (!VALID_PING_PROVIDERS.has(provider)) {
        return reply.code(400).send({
          error: '유효한 provider(tmap, naver, naver-reverse, kakao, opinet)를 지정해 주세요.',
        });
      }

      const start = Date.now();
      if (provider === 'opinet') {
        const res = await fetchOpinetAvgPrices(config);
        const code = res.ok ? 'OK' : res.error?.code ?? 'HTTP_ERROR';
        return {
          ok: res.ok,
          provider,
          latencyMs: res.latencyMs,
          code,
          message: res.ok
            ? `오피넷 실시간 응답 정상 (기준일 ${res.tradeDate ?? '-'})`
            : res.error?.message ?? '오피넷 호출 실패',
          hintKo: res.ok ? null : getActivationHintKo(provider, code),
          timestamp: Date.now(),
        };
      }

      if (provider === 'naver-reverse') {
        const res = await reverseGeocodeNaver(PING_ORIGIN, config);
        const ok = Boolean(res.label);
        const code = ok ? 'OK' : res.error?.code ?? 'NO_ROUTE';
        return {
          ok,
          provider,
          latencyMs: Date.now() - start,
          code,
          message: ok
            ? `${res.label}${res.regionType ? ` (${res.regionType})` : ''}`
            : res.error?.message ?? '네이버 역지오코딩 호출 실패',
          hintKo: ok ? null : getActivationHintKo(provider, code),
          timestamp: Date.now(),
        };
      }

      try {
        if (provider === 'tmap') {
          const r = await fetchTmapRoute(PING_ORIGIN, PING_DEST, 'RECOMMENDED', config);
          quotaManager.recordOutboundCall('tmap', Date.now());
          circuitBreaker.recordSuccess('tmap', Date.now());
          return {
            ok: true,
            provider,
            latencyMs: Date.now() - start,
            code: 'OK',
            message: `${(r.summary.totalDistanceM / 1000).toFixed(1)}km · ${Math.round(r.summary.totalDurationSec / 60)}분`,
            hintKo: null,
            timestamp: Date.now(),
          };
        }
        if (provider === 'naver') {
          const r = await fetchNaverRoute(PING_ORIGIN, PING_DEST, 'RECOMMENDED', config);
          quotaManager.recordOutboundCall('naver', Date.now());
          circuitBreaker.recordSuccess('naver', Date.now());
          return {
            ok: true,
            provider,
            latencyMs: Date.now() - start,
            code: 'OK',
            message: `${(r.summary.totalDistanceM / 1000).toFixed(1)}km · ${Math.round(r.summary.totalDurationSec / 60)}분`,
            hintKo: null,
            timestamp: Date.now(),
          };
        }
        const r = await fetchKakaoRoute(PING_ORIGIN, PING_DEST, 'RECOMMENDED', config);
        quotaManager.recordOutboundCall('kakao', Date.now());
        circuitBreaker.recordSuccess('kakao', Date.now());
        return {
          ok: true,
          provider,
          latencyMs: Date.now() - start,
          code: 'OK',
          message: `${(r.summary.totalDistanceM / 1000).toFixed(1)}km · ${Math.round(r.summary.totalDurationSec / 60)}분`,
          hintKo: null,
          timestamp: Date.now(),
        };
      } catch (err) {
        const pe = toProviderError(provider, err);
        if (pe.code !== 'MISSING_KEY' && pe.code !== 'FORCED_OUTAGE' && pe.code !== 'NO_ROUTE') {
          quotaManager.recordOutboundCall(provider, Date.now());
          circuitBreaker.recordFailure(provider, pe.code, pe.message, Date.now());
        }
        return {
          ok: false,
          provider,
          latencyMs: Date.now() - start,
          code: pe.code,
          message: pe.message,
          hintKo: getActivationHintKo(provider, pe.code),
          timestamp: Date.now(),
        };
      }
    },
  );
}
