import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NextTurnVote } from '@navivote/consensus';
import {
  buildPoiCacheKey,
  POI_CACHE_TTL_MS,
  readPoiCacheFromMap,
  writePoiCacheToMap,
} from '../src/services/poiCache';
import { buildResignIcsContent } from '../src/services/resignTracker';
import { buildVoteAnnouncementKo, SafetyAlertQueue, TurnSpeechAnnouncer } from '../src/services/speech';
import {
  DEFAULT_FUEL_CONFIG,
  estimateFuelCostKrw,
  estimateTripTotalCostKrw,
  resolveEffectiveFuelPrice,
  summarizeCommuteCorridors,
} from '../src/services/tripCost';

describe('Phase 21 web services', () => {
  it('computes fuel/total cost and prioritizes Opinet live prices except EV', () => {
    assert.equal(estimateFuelCostKrw(24_000, 1_700, 12), 3_400);
    const total = estimateTripTotalCostKrw(24_000, 2_200, 1_700, 12);
    assert.deepEqual(total, { fuelCostKrw: 3_400, tollFareKrw: 2_200, totalCostKrw: 5_600 });

    const live = {
      ok: true,
      configured: true,
      source: 'opinet' as const,
      tradeDate: '2026-12-26',
      prices: {
        gasoline: { prodCode: 'B027' as const, name: '휘발유', priceKrw: 1689, diffKrw: -1.5, tradeDate: '2026-12-26' },
      },
      latencyMs: 80,
      fetchedAt: 1000,
    };
    const effGas = resolveEffectiveFuelPrice(DEFAULT_FUEL_CONFIG, live);
    assert.equal(effGas.source, 'opinet');
    assert.equal(effGas.unitPriceKrw, 1689);

    const effEv = resolveEffectiveFuelPrice(
      { fuelType: 'ev', efficiencyKmPerUnit: 5.5, pricePerUnitKrw: 340 },
      live,
    );
    assert.equal(effEv.source, 'manual');
    assert.equal(effEv.unitPriceKrw, 340);

    const effMissing = resolveEffectiveFuelPrice(DEFAULT_FUEL_CONFIG, null);
    assert.equal(effMissing.source, 'manual');
    assert.equal(effMissing.unitPriceKrw, 1700);
  });

  it('aggregates commute corridors by time-of-day buckets', () => {
    const morningStart = new Date(2026, 11, 20, 8, 10, 0).getTime();
    const eveningStart = new Date(2026, 11, 20, 18, 30, 0).getTime();
    const corridors = summarizeCommuteCorridors([
      {
        id: '1', startedAt: morningStart, endedAt: morningStart + 1800_000, mode: 'live', driveMode: 'gps',
        originName: '동탄9동', destinationName: '판교역', distanceM: 27800, elapsedSec: 1800, arrived: true,
        voteCounts: { total: 10, unanimous: 8, majority: 2, tie: 0 },
        providerWinCounts: { tmap: 5, naver: 3, kakao: 2 },
        providerAgreeCounts: { tmap: 9, naver: 9, kakao: 8 },
      },
      {
        id: '2', startedAt: eveningStart, endedAt: eveningStart + 2400_000, mode: 'live', driveMode: 'gps',
        originName: '동탄9동', destinationName: '판교역', distanceM: 27800, elapsedSec: 2400, arrived: true,
        voteCounts: { total: 10, unanimous: 7, majority: 3, tie: 0 },
        providerWinCounts: { tmap: 4, naver: 4, kakao: 2 },
        providerAgreeCounts: { tmap: 9, naver: 8, kakao: 8 },
      },
    ]);
    assert.equal(corridors.length, 1);
    assert.equal(corridors[0].count, 2);
    assert.equal(corridors[0].avgElapsedSec, 2100);
    assert.equal(corridors[0].bestElapsedSec, 1800);
    assert.equal(corridors[0].buckets.length, 2);
  });

  it('builds valid RFC 5545 D+6 calendar .ics reminder content', () => {
    const signedAt = Date.UTC(2026, 11, 20, 1, 0, 0);
    const ics = buildResignIcsContent(
      {
        signedAtMs: signedAt,
        version: '1.0.17',
        daysElapsed: 0,
        daysRemaining: 7,
        level: 'ok',
        badgeTextKo: 'D-7 남음',
      },
      signedAt,
    );
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('DTSTART:20261226T000000Z'));
    assert.ok(ics.includes('BEGIN:VALARM'));
    assert.ok(ics.includes('TRIGGER:PT0M'));
    assert.ok(ics.includes('END:VCALENDAR'));
  });

  it('caches POI results on a ~500m grid for 5 minutes', () => {
    const key = buildPoiCacheKey('live', ' 판교 역 ', { lat: 37.1749, lng: 127.1334 });
    let map = writePoiCacheToMap({}, key, [
      { id: '1', name: '판교역', address: '성남', roadAddress: '성남', location: { lat: 37.394, lng: 127.111 }, source: 'kakao' },
    ], 1_000);
    assert.equal(readPoiCacheFromMap(map, key, 1_000 + POI_CACHE_TTL_MS - 1)?.places.length, 1);
    assert.equal(readPoiCacheFromMap(map, key, 1_000 + POI_CACHE_TTL_MS), null);
  });

  it('suppresses duplicate TTS announcements and serializes safety alerts via SafetyAlertQueue', () => {
    const vote: NextTurnVote = {
      status: 'UNANIMOUS',
      winningProvider: 'tmap',
      agreeingProviders: ['tmap', 'naver', 'kakao'],
      dissentingProviders: [],
      offlineProviders: [],
      tieBreakReason: 'NONE',
      maneuver: 'HIGHWAY_EXIT',
      roadName: '기흥동탄IC',
      instruction: '진출',
      distanceToTurnM: 190,
      remainingDistanceM: 12000,
      remainingDurationSec: 900,
      decisionPoint: { lat: 37.2, lng: 127.1 },
      bucket: 'RIGHT',
      providerVotes: [],
      clusters: [],
      summaryKo: '3사 만장일치',
      laneVote: {
        status: 'UNANIMOUS',
        participatingProviders: ['tmap', 'naver', 'kakao'],
        offlineProviders: [],
        lanes: [
          { index: 0, arrows: ['STRAIGHT'], votesFor: [], votesAgainst: [], recommended: false, consensus: 'UNANIMOUS' },
          { index: 1, arrows: ['STRAIGHT'], votesFor: [], votesAgainst: [], recommended: false, consensus: 'UNANIMOUS' },
          { index: 2, arrows: ['RIGHT'], votesFor: ['tmap', 'naver', 'kakao'], votesAgainst: [], recommended: true, consensus: 'UNANIMOUS' },
          { index: 3, arrows: ['RIGHT'], votesFor: ['tmap', 'naver', 'kakao'], votesAgainst: [], recommended: true, consensus: 'UNANIMOUS' },
        ],
        summaryKo: '3사 일치',
      },
    };
    const msg = buildVoteAnnouncementKo(vote, 200);
    assert.ok(msg.includes('기흥동탄IC 진출 방면'));
    assert.ok(msg.includes('추천 3~4차로'));

    const announcer = new TurnSpeechAnnouncer(8_000);
    assert.ok(announcer.maybeSpeak(vote, true, false, 10_000, true));
    assert.equal(announcer.maybeSpeak({ ...vote, distanceToTurnM: 185 }, true, false, 12_000, true), null);

    const queue = new SafetyAlertQueue(4_000, 12_000);
    assert.equal(queue.enqueue('cam:1', '카메라1', 1, 1_000), '카메라1');
    assert.equal(queue.enqueue('school:1', '스쿨존', 2, 2_000), null);
    assert.equal(queue.flushDue(3_500), null);
    assert.equal(queue.flushDue(5_100), '스쿨존');
  });
});
