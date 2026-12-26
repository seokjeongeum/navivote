import 'dotenv/config';

export interface AppConfig {
  port: number;
  host: string;
  corsOrigin: boolean | string[];
  providerTimeoutMs: number;
  tmapAppKey: string;
  naverClientId: string;
  naverClientSecret: string;
  kakaoRestApiKey: string;
  dataGoKrApiKey: string;
  opinetApiKey: string;
  tmapDailyLimit: number;
  naverDailyLimit: number;
  kakaoDailyLimit: number;
  routeCacheTtlMs: number;
  rateLimitEnabled: boolean;
  rateLimitConsensusPerMin: number;
  rateLimitApiPerMin: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, allowZero = false): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  if (allowZero ? n < 0 : n <= 0) return fallback;
  return Math.round(n);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawCors = (env.CORS_ORIGIN ?? '').trim();
  const corsOrigin = rawCors
    ? rawCors.split(',').map((s) => s.trim()).filter(Boolean)
    : true;
  const rawRateLimitEnabled = (env.RATE_LIMIT_ENABLED ?? '').trim().toLowerCase();
  const rateLimitEnabled = rawRateLimitEnabled !== 'false' && rawRateLimitEnabled !== '0';

  return {
    port: parsePositiveInt(env.PORT, 8787),
    host: env.HOST?.trim() || '127.0.0.1',
    corsOrigin,
    providerTimeoutMs: 4_000,
    tmapAppKey: env.TMAP_APP_KEY?.trim() ?? '',
    naverClientId: env.NAVER_CLIENT_ID?.trim() ?? '',
    naverClientSecret: env.NAVER_CLIENT_SECRET?.trim() ?? '',
    kakaoRestApiKey: env.KAKAO_REST_API_KEY?.trim() ?? '',
    dataGoKrApiKey: env.DATA_GO_KR_API_KEY?.trim() ?? '',
    opinetApiKey: env.OPINET_API_KEY?.trim() ?? '',
    tmapDailyLimit: parsePositiveInt(env.TMAP_DAILY_LIMIT, 1_000),
    naverDailyLimit: parsePositiveInt(env.NAVER_DAILY_LIMIT, 5_000),
    kakaoDailyLimit: parsePositiveInt(env.KAKAO_DAILY_LIMIT, 5_000),
    routeCacheTtlMs: parsePositiveInt(env.ROUTE_CACHE_TTL_MS, 20_000, true),
    rateLimitEnabled,
    rateLimitConsensusPerMin: parsePositiveInt(env.RATE_LIMIT_CONSENSUS_PER_MIN, 90),
    rateLimitApiPerMin: parsePositiveInt(env.RATE_LIMIT_API_PER_MIN, 180),
  };
}
