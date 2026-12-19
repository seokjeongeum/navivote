import type { LatLng, ProviderId } from '@navivote/consensus';
import { config as loadDotenv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config';
import { toProviderError } from '../src/providers/http';
import { fetchKakaoRoute } from '../src/providers/kakao';
import { fetchNaverRoute } from '../src/providers/naver';
import { reverseGeocodeLive, searchLivePlaces } from '../src/providers/places';
import { fetchTmapRoute } from '../src/providers/tmap';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, '../.env') });

function parseLatLngArg(flag: string, fallback: LatLng): LatLng {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || !process.argv[idx + 1]) return fallback;
  const parts = process.argv[idx + 1].split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    console.error(`Invalid ${flag} value (expected lat,lng): ${process.argv[idx + 1]}`);
    process.exit(1);
  }
  return { lat: parts[0], lng: parts[1] };
}

function maskStatus(value: string): string {
  return value ? `SET (len=${value.length})` : 'MISSING_KEY';
}

async function main(): Promise<void> {
  const cfg = loadConfig(process.env);
  const origin = parseLatLngArg('--origin', { lat: 37.174961, lng: 127.133409 }); // 동탄9동 시립도담어린이집
  const dest = parseLatLngArg('--dest', { lat: 37.39476, lng: 127.11121 }); // 판교역

  console.log('=== NaviVote Live API Verification ===');
  console.log(`Origin : ${origin.lat}, ${origin.lng}`);
  console.log(`Dest   : ${dest.lat}, ${dest.lng}`);
  console.log('');
  console.log('[Env Key Status — secrets are never printed]');
  console.log(`  TMAP_APP_KEY        : ${maskStatus(cfg.tmapAppKey)}`);
  console.log(`  NAVER_CLIENT_ID     : ${maskStatus(cfg.naverClientId)}`);
  console.log(`  NAVER_CLIENT_SECRET : ${maskStatus(cfg.naverClientSecret)}`);
  console.log(`  KAKAO_REST_API_KEY  : ${maskStatus(cfg.kakaoRestApiKey)}`);
  console.log('');

  const configuredProviders: ProviderId[] = [];
  if (cfg.tmapAppKey) configuredProviders.push('tmap');
  if (cfg.naverClientId && cfg.naverClientSecret) configuredProviders.push('naver');
  if (cfg.kakaoRestApiKey) configuredProviders.push('kakao');

  if (configuredProviders.length === 0) {
    console.log('No live provider keys configured yet (all providers reported MISSING_KEY).');
    console.log('Copy apps/api/.env.example -> apps/api/.env and add your keys, then re-run.');
    console.log('Guide: docs/LIVE_AND_IOS_GUIDE.md');
    process.exit(0);
  }

  let failures = 0;

  console.log('[Route Provider Checks]');
  const routeCheckers: Record<ProviderId, () => ReturnType<typeof fetchTmapRoute>> = {
    tmap: () => fetchTmapRoute(origin, dest, 'RECOMMENDED', cfg),
    naver: () => fetchNaverRoute(origin, dest, 'RECOMMENDED', cfg),
    kakao: () => fetchKakaoRoute(origin, dest, 'RECOMMENDED', cfg),
  };

  for (const p of ['tmap', 'naver', 'kakao'] as ProviderId[]) {
    if (!configuredProviders.includes(p)) {
      console.log(`  - ${p.toUpperCase().padEnd(5)} : SKIPPED (MISSING_KEY)`);
      continue;
    }
    const start = Date.now();
    try {
      const route = await routeCheckers[p]();
      const ms = Date.now() - start;
      const firstTurn = route.steps.find((s) => s.maneuver !== 'STRAIGHT' && s.maneuver !== 'OTHER');
      console.log(
        `  - ${p.toUpperCase().padEnd(5)} : PASS (${ms}ms) | ${(route.summary.totalDistanceM / 1000).toFixed(1)}km, ${Math.round(route.summary.totalDurationSec / 60)}min, toll=${route.summary.tollFareKrw}KRW, steps=${route.steps.length}, first=${firstTurn?.maneuver ?? 'NONE'}`,
      );
    } catch (err) {
      failures += 1;
      const pe = toProviderError(p, err);
      console.error(`  - ${p.toUpperCase().padEnd(5)} : FAIL (${Date.now() - start}ms) | ${pe.code}: ${pe.message}`);
      if (p === 'tmap' && /INVALID_API_KEY|403/i.test(pe.message)) {
        console.error(
          '    ↳ 힌트: https://openapi.sk.com/ → 대시보드 → 앱에서 TMAP 무료사용(자동차 경로안내/POI) 가입 여부 및 AppKey 공백/오타를 확인하세요.',
        );
      }
    }
  }

  console.log('');
  console.log('[POI Search Check: "판교역"]');
  const poiStart = Date.now();
  const poi = await searchLivePlaces('판교역', origin, cfg);
  console.log(`  - Results: ${poi.places.length} (${Date.now() - poiStart}ms)`);
  for (const e of poi.errors) {
    console.log(`    ${e.provider.toUpperCase()}: ${e.code} (${e.message})`);
    if (e.code !== 'MISSING_KEY') failures += 1;
  }

  console.log('');
  console.log('[Reverse Geocode Check (Kakao Local)]');
  if (!cfg.kakaoRestApiKey) {
    console.log('  - KAKAO : SKIPPED (MISSING_KEY)');
  } else {
    const revStart = Date.now();
    const rev = await reverseGeocodeLive(origin, cfg);
    if (rev.label) {
      console.log(`  - KAKAO : PASS (${Date.now() - revStart}ms) | ${rev.label} (${rev.regionType})`);
    } else {
      failures += 1;
      console.error(
        `  - KAKAO : FAIL (${Date.now() - revStart}ms) | ${rev.errors.map((e) => `${e.code}: ${e.message}`).join('; ')}`,
      );
    }
  }

  console.log('');
  if (failures > 0) {
    console.error(`Verification finished with ${failures} failure(s) among configured providers.`);
    process.exit(1);
  }
  console.log(`Verification passed for all ${configuredProviders.length} configured provider(s).`);
}

main().catch((err) => {
  console.error('verify:live unexpected error:', err);
  process.exit(1);
});
