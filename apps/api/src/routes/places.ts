import type { LatLng } from '@navivote/consensus';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import { reverseGeocodeMock, searchMockPlaces } from '../mock/scenarios';
import { reverseGeocodeLive, searchLivePlaces } from '../providers/places';

interface PlacesQuery {
  q?: string;
  lat?: string;
  lng?: string;
  mode?: string;
}

interface ReverseQuery {
  lat?: string;
  lng?: string;
  mode?: string;
}

export function registerPlacesRoute(app: FastifyInstance, config: AppConfig): void {
  app.get<{ Querystring: PlacesQuery }>('/api/places/search', async (request, reply) => {
    const query = (request.query.q ?? '').trim();
    if (!query) {
      return reply.code(400).send({
        error: '검색어(q)를 입력해 주세요.',
      });
    }

    const mode = request.query.mode === 'live' ? 'live' : 'mock';
    const lat = request.query.lat !== undefined ? Number(request.query.lat) : NaN;
    const lng = request.query.lng !== undefined ? Number(request.query.lng) : NaN;
    const near: LatLng | undefined =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

    if (mode === 'mock') {
      return {
        mode: 'mock',
        places: searchMockPlaces(query, near),
        errors: [],
      };
    }

    // Live mode strictly queries configured providers and never falls back silently to mock data
    const { places, errors } = await searchLivePlaces(query, near, config);
    return {
      mode: 'live',
      places,
      errors,
    };
  });

  app.get<{ Querystring: ReverseQuery }>('/api/places/reverse', async (request, reply) => {
    const lat = request.query.lat !== undefined ? Number(request.query.lat) : NaN;
    const lng = request.query.lng !== undefined ? Number(request.query.lng) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return reply.code(400).send({
        error: '유효한 lat, lng 좌표가 필요합니다.',
      });
    }

    const mode = request.query.mode === 'live' ? 'live' : 'mock';
    if (mode === 'mock') {
      const mock = reverseGeocodeMock({ lat, lng });
      return {
        mode: 'mock',
        label: mock.label,
        regionType: mock.regionType,
        errors: [],
      };
    }

    const live = await reverseGeocodeLive({ lat, lng }, config);
    return {
      mode: 'live',
      label: live.label,
      regionType: live.regionType,
      errors: live.errors,
    };
  });
}
