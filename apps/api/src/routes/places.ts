import type { LatLng, NearbyPoiCategory } from '@navivote/consensus';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import {
  reverseGeocodeMock,
  searchMockNearbyCategory,
  searchMockPlaces,
} from '../mock/scenarios';
import {
  reverseGeocodeLive,
  searchLivePlaces,
  searchNearbyCategoryLive,
} from '../providers/places';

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

interface NearbyQuery {
  category?: string;
  lat?: string;
  lng?: string;
  radiusM?: string;
  mode?: string;
}

const VALID_CATEGORIES = new Set<NearbyPoiCategory>(['gas', 'ev', 'parking', 'rest']);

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
        source: 'mock',
        errors: [],
      };
    }

    const live = await reverseGeocodeLive({ lat, lng }, config);
    return {
      mode: 'live',
      label: live.label,
      regionType: live.regionType,
      source: live.source,
      ...(live.fallbackFrom ? { fallbackFrom: live.fallbackFrom } : {}),
      errors: live.errors,
    };
  });

  app.get<{ Querystring: NearbyQuery }>('/api/places/nearby', async (request, reply) => {
    const category = request.query.category as NearbyPoiCategory | undefined;
    const lat = request.query.lat !== undefined ? Number(request.query.lat) : NaN;
    const lng = request.query.lng !== undefined ? Number(request.query.lng) : NaN;
    if (!category || !VALID_CATEGORIES.has(category)) {
      return reply.code(400).send({
        error: '유효한 카테고리(gas, ev, parking, rest)를 지정해 주세요.',
      });
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return reply.code(400).send({ error: '유효한 lat, lng 좌표가 필요합니다.' });
    }

    const mode = request.query.mode === 'live' ? 'live' : 'mock';
    const radiusM = request.query.radiusM ? Number(request.query.radiusM) : 5000;

    if (mode === 'mock') {
      return {
        mode: 'mock',
        category,
        places: searchMockNearbyCategory(category, { lat, lng }),
        errors: [],
      };
    }

    const { places, errors } = await searchNearbyCategoryLive(
      category,
      { lat, lng },
      Number.isFinite(radiusM) ? radiusM : 5000,
      config,
    );
    return {
      mode: 'live',
      category,
      places,
      errors,
    };
  });
}
