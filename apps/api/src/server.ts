import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { pathToFileURL } from 'node:url';
import { loadConfig, type AppConfig } from './config';
import { QuotaAndCacheManager } from './quota';
import { registerConsensusRoute } from './routes/consensus';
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

  await app.register(cors, {
    origin: config.corsOrigin,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  registerHealthRoute(app, config, quotaManager);
  registerPlacesRoute(app, config);
  registerSafetyRoute(app, config);
  registerConsensusRoute(app, config, quotaManager);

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
