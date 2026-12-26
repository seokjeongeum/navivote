import cors from '@fastify/cors';
import { metric } from '@vercel/functions';
import Fastify, { type FastifyInstance } from 'fastify';
import { pathToFileURL } from 'node:url';
import { ProviderCircuitBreaker } from './circuitBreaker';
import { loadConfig, type AppConfig } from './config';
import { QuotaAndCacheManager } from './quota';
import { extractClientIp, SlidingWindowRateLimiter } from './rateLimit';
import { registerConsensusRoute } from './routes/consensus';
import { registerDiagnosticsRoute } from './routes/diagnostics';
import { registerFuelRoute } from './routes/fuel';
import { registerHealthRoute } from './routes/health';
import { registerPlacesRoute } from './routes/places';
import { registerSafetyRoute } from './routes/safety';

export async function buildApp(config: AppConfig = loadConfig()): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const quotaManager = new QuotaAndCacheManager({
    limits: {
      tmap: config.tmapDailyLimit,
      naver: config.naverDailyLimit,
      kakao: config.kakaoDailyLimit,
    },
    cacheTtlMs: config.routeCacheTtlMs,
  });
  const circuitBreaker = new ProviderCircuitBreaker();
  const rateLimiter = new SlidingWindowRateLimiter();

  await app.register(cors, {
    origin: config.corsOrigin,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), payment=()');
    return payload;
  });

  if (config.rateLimitEnabled) {
    app.addHook('onRequest', async (request, reply) => {
      if (request.method === 'OPTIONS') return;
      const pathname = request.url.split('?')[0] ?? '/';
      if (pathname === '/health' || !pathname.startsWith('/api/')) return;

      const isConsensus = pathname === '/api/routes/consensus';
      const routeBucket = isConsensus ? 'consensus' : 'api';
      const limit = isConsensus ? config.rateLimitConsensusPerMin : config.rateLimitApiPerMin;
      const ip = extractClientIp(request.headers, request.ip);
      const decision = rateLimiter.check(`${routeBucket}:${ip}`, limit, 60_000);

      reply.header('X-RateLimit-Limit', String(decision.limit));
      reply.header('X-RateLimit-Remaining', String(decision.remaining));

      if (!decision.allowed) {
        metric('navivote.ratelimit.blocked', 1, { route: routeBucket });
        reply.header('Retry-After', String(decision.retryAfterSec));
        return reply.code(429).send({
          error: '요청 한도를 초과했습니다. 잠시 후 다시 시도하세요.',
          retryAfterSec: decision.retryAfterSec,
        });
      }
    });
  }

  app.setErrorHandler((err, request, reply) => {
    const statusCode =
      typeof (err as { statusCode?: number }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'api_unhandled_error',
        method: request.method,
        path: request.url.split('?')[0] ?? '/',
        statusCode,
        message,
        timestamp: new Date().toISOString(),
      }),
    );
    return reply.code(statusCode).send({
      error: statusCode >= 500 ? '서버 내부 오류가 발생했습니다.' : message,
    });
  });

  registerHealthRoute(app, config, quotaManager);
  registerDiagnosticsRoute(app, config, quotaManager, circuitBreaker);
  registerFuelRoute(app, config);
  registerPlacesRoute(app, config);
  registerSafetyRoute(app, config);
  registerConsensusRoute(app, config, quotaManager, circuitBreaker);

  return app;
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const config = loadConfig();
  buildApp(config)
    .then(async (app) => {
      await app.listen({ port: config.port, host: config.host });
      console.log(`NaviVote API listening on http://${config.host}:${config.port}`);
    })
    .catch((err) => {
      console.error('Failed to start NaviVote API:', err);
      process.exit(1);
    });
}
