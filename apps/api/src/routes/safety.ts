import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import { getMockSafetyAlerts } from '../mock/scenarios';
import { fetchLiveSafetyNearby } from '../providers/safety';

interface SafetyNearbyQuery {
  lat?: string;
  lng?: string;
  radiusM?: string;
  mode?: string;
}

export function registerSafetyRoute(app: FastifyInstance, config: AppConfig): void {
  app.get<{ Querystring: SafetyNearbyQuery }>('/api/safety/nearby', async (request, reply) => {
    const lat = request.query.lat !== undefined ? Number(request.query.lat) : NaN;
    const lng = request.query.lng !== undefined ? Number(request.query.lng) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return reply.code(400).send({ error: '유효한 lat, lng 좌표가 필요합니다.' });
    }

    const radiusM = request.query.radiusM ? Number(request.query.radiusM) : 1500;
    const mode = request.query.mode === 'live' ? 'live' : 'mock';

    if (mode === 'mock') {
      const mock = getMockSafetyAlerts({ lat, lng }, Number.isFinite(radiusM) ? radiusM : 1500);
      return {
        mode: 'mock',
        alerts: mock.alerts,
        osmMaxSpeedKmh: mock.osmMaxSpeedKmh,
        sources: ['MOCK_FIXTURE'],
        cached: false,
        disclaimerKo: '데모 안전운전 픽스처입니다. 실제 주행 시 도로 표지판을 우선하세요.',
      };
    }

    const live = await fetchLiveSafetyNearby(
      { lat, lng },
      Number.isFinite(radiusM) ? radiusM : 1500,
      config,
    );
    return {
      mode: 'live',
      alerts: live.alerts,
      osmMaxSpeedKmh: live.osmMaxSpeedKmh,
      sources: live.sources,
      cached: live.cached,
      disclaimerKo:
        'OSM · 카카오 학교 POI 기반 하이브리드 안전 정보입니다. 실제 도로 표지판과 규정을 우선하세요.',
    };
  });
}
