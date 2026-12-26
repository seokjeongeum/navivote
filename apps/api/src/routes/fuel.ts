import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import {
  fetchOpinetAvgPrices,
  fetchOpinetNearbyStations,
  VALID_OPINET_PRODCODES,
  type OpinetProdCode,
} from '../providers/opinet';

interface NearbyFuelQuery {
  lat?: string;
  lng?: string;
  prodcd?: string;
  radius?: string;
  sort?: string;
}

export function registerFuelRoute(app: FastifyInstance, config: AppConfig): void {
  // Always live (no server cache) per Phase 21 specification
  app.get('/api/fuel/prices', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return fetchOpinetAvgPrices(config);
  });

  app.get<{ Querystring: NearbyFuelQuery }>('/api/fuel/nearby', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const lat = Number(request.query.lat);
    const lng = Number(request.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return reply.code(400).send({ error: '유효한 lat, lng 좌표가 필요합니다.' });
    }

    const rawProd = (request.query.prodcd ?? 'B027').trim().toUpperCase() as OpinetProdCode;
    if (!VALID_OPINET_PRODCODES.has(rawProd)) {
      return reply.code(400).send({ error: '유효한 제품코드(B027, B034, D047, K015)를 지정해 주세요.' });
    }

    const rawRadius = request.query.radius !== undefined ? Number(request.query.radius) : 3000;
    const radiusM = Number.isFinite(rawRadius) ? Math.max(500, Math.min(5000, Math.round(rawRadius))) : 3000;
    const sort: 1 | 2 = request.query.sort === '2' ? 2 : 1;

    return fetchOpinetNearbyStations({ lat, lng, prodCode: rawProd, radiusM, sort }, config);
  });
}
