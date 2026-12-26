import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bearingDeg,
  buildTrafficColoredSegments,
  computeCumulativeDistances,
  computeDynamicDriveZoom,
  computeSolarElevationDeg,
  computeTunnelDeadReckoning,
  evaluateSafetyAlerts,
  extractUpcomingHighwayFacilities,
  haversineDistanceM,
  inferKoreanRoadSpeedLimitKmh,
  NavigationTracker,
  normalizeKakaoRoute,
  normalizeNaverRoute,
  normalizeTmapRoute,
  optimizeWaypointOrder,
  parseKoreanDriveCommand,
  resolveAutoDayNight,
  signedAngleDiffDeg,
  snapPointToPolyline,
  summarizeRouteTraffic,
  voteLaneGuidance,
  voteNextTurn,
  type LatLng,
  type NormalizedRoute,
  type ProviderLaneObservation,
  type SafetyAlertItem,
} from '../src/index';

/** Moves a lat/lng point by northMeters and eastMeters (local flat approximation for test fixtures). */
function offsetPoint(origin: LatLng, northM: number, eastM: number): LatLng {
  const latDeg = northM / 111_320;
  const lngDeg = eastM / (111_320 * Math.cos((origin.lat * Math.PI) / 180));
  return {
    lat: Number((origin.lat + latDeg).toFixed(7)),
    lng: Number((origin.lng + lngDeg).toFixed(7)),
  };
}

const ORIGIN: LatLng = { lat: 37.4979, lng: 127.0276 }; // 강남역 부근

function buildStraightThenTurnRoute(
  provider: 'tmap' | 'naver' | 'kakao',
  turnDirection: 'RIGHT' | 'LEFT' | 'STRAIGHT',
  totalDurationSec: number,
  extraStraightGuide = false,
): NormalizedRoute {
  const p0 = ORIGIN;
  const p1 = offsetPoint(ORIGIN, 200, 0);
  const p2 = offsetPoint(ORIGIN, 400, 0); // decision junction at +400m north
  let p3: LatLng;
  let p4: LatLng;
  if (turnDirection === 'RIGHT') {
    p3 = offsetPoint(ORIGIN, 400, 150);
    p4 = offsetPoint(ORIGIN, 400, 400);
  } else if (turnDirection === 'LEFT') {
    p3 = offsetPoint(ORIGIN, 400, -150);
    p4 = offsetPoint(ORIGIN, 400, -400);
  } else {
    p3 = offsetPoint(ORIGIN, 600, 0);
    p4 = offsetPoint(ORIGIN, 850, 0);
  }

  const polyline = [p0, p1, p2, p3, p4];
  const cum = computeCumulativeDistances(polyline);
  const steps = [];
  if (extraStraightGuide) {
    steps.push({
      index: 0,
      point: p1,
      cumulativeDistanceM: Math.round(cum[1]),
      stepDistanceM: 200,
      stepDurationSec: 20,
      maneuver: 'STRAIGHT' as const,
      rawTypeCode: 11,
      roadName: '강남대로',
      instruction: '강남대로 직진',
    });
  }
  if (turnDirection !== 'STRAIGHT') {
    steps.push({
      index: 1,
      point: p2,
      cumulativeDistanceM: Math.round(cum[2]),
      stepDistanceM: 400,
      stepDurationSec: 45,
      maneuver: turnDirection,
      rawTypeCode: turnDirection === 'RIGHT' ? 13 : 12,
      roadName: '테헤란로',
      instruction: turnDirection === 'RIGHT' ? '테헤란로 방면 우회전' : '서초대로 방면 좌회전',
    });
  }
  steps.push({
    index: 2,
    point: p4,
    cumulativeDistanceM: Math.round(cum[4]),
    stepDistanceM: 400,
    stepDurationSec: 45,
    maneuver: 'DESTINATION' as const,
    rawTypeCode: 201,
    roadName: '목적지',
    instruction: '목적지 도착',
  });

  return {
    provider,
    preference: 'RECOMMENDED',
    fetchedAt: 1_000_000,
    summary: {
      totalDistanceM: Math.round(cum[cum.length - 1]),
      totalDurationSec,
      tollFareKrw: 0,
    },
    polyline,
    cumulativeDistancesM: cum,
    steps,
  };
}

describe('geometry helpers', () => {
  it('computes accurate north/east distances, bearings, and signed angles', () => {
    const north = offsetPoint(ORIGIN, 500, 0);
    const dist = haversineDistanceM(ORIGIN, north);
    assert.ok(Math.abs(dist - 500) < 2, `Expected ~500m, got ${dist}`);

    const bNorth = bearingDeg(ORIGIN, north);
    assert.ok(bNorth < 1 || bNorth > 359, `Expected north bearing ~0, got ${bNorth}`);

    const rightDelta = signedAngleDiffDeg(0, 90);
    assert.equal(Math.round(rightDelta), 90);

    const leftDelta = signedAngleDiffDeg(10, 280);
    assert.equal(Math.round(leftDelta), -90);
  });

  it('snaps GPS point onto polyline and computes lateral offset', () => {
    const line = [ORIGIN, offsetPoint(ORIGIN, 400, 0), offsetPoint(ORIGIN, 400, 400)];
    const cum = computeCumulativeDistances(line);
    const probe = offsetPoint(ORIGIN, 200, 15); // 15m east of stem
    const snap = snapPointToPolyline(probe, line, cum, 120);
    assert.ok(Math.abs(snap.lateralDistanceM - 15) < 1.5);
    assert.ok(Math.abs(snap.progressAlongRouteM - 200) < 2);
  });
});

describe('provider normalizers', () => {
  it('normalizes TMAP GeoJSON FeatureCollection', () => {
    const p0 = ORIGIN;
    const p1 = offsetPoint(ORIGIN, 300, 0);
    const p2 = offsetPoint(ORIGIN, 300, 200);
    const raw = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p0.lng, p0.lat] },
          properties: { totalDistance: 500, totalTime: 65, totalFare: 1200, turnType: 200, pointType: 'SP' },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [p0.lng, p0.lat],
              [p1.lng, p1.lat],
            ],
          },
          properties: { name: '강남대로', distance: 300, time: 40 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p1.lng, p1.lat] },
          properties: { turnType: 13, pointType: 'GP', description: '테헤란로 우회전', roadName: '테헤란로', distance: 300, time: 40 },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [p1.lng, p1.lat],
              [p2.lng, p2.lat],
            ],
          },
          properties: { name: '테헤란로', distance: 200, time: 25 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p2.lng, p2.lat] },
          properties: { turnType: 201, pointType: 'EP', description: '도착', distance: 200, time: 25 },
        },
      ],
    };

    const norm = normalizeTmapRoute(raw, 'RECOMMENDED', 100);
    assert.equal(norm.provider, 'tmap');
    assert.equal(norm.summary.totalDistanceM, 500);
    assert.equal(norm.summary.totalDurationSec, 65);
    assert.equal(norm.summary.tollFareKrw, 1200);
    assert.equal(norm.polyline.length, 3);
    assert.equal(norm.steps[0].maneuver, 'RIGHT');
    assert.equal(norm.steps[1].maneuver, 'DESTINATION');
  });

  it('normalizes Naver Directions 5 and converts ms duration to seconds', () => {
    const p0 = ORIGIN;
    const p1 = offsetPoint(ORIGIN, 250, 0);
    const p2 = offsetPoint(ORIGIN, 250, -250);
    const raw = {
      code: 0,
      route: {
        traoptimal: [
          {
            summary: { distance: 500, duration: 92_000, tollFare: 900 },
            path: [
              [p0.lng, p0.lat],
              [p1.lng, p1.lat],
              [p2.lng, p2.lat],
            ],
            section: [{ pointIndex: 1, pointCount: 1, name: '서초대로' }],
            guide: [
              { pointIndex: 1, distance: 250, duration: 45_000, instructions: '서초대로 좌회전', type: 2 },
              { pointIndex: 2, distance: 250, duration: 47_000, instructions: '목적지 도착', type: 88 },
            ],
          },
        ],
      },
    };

    const norm = normalizeNaverRoute(raw, 'RECOMMENDED', 200);
    assert.equal(norm.provider, 'naver');
    assert.equal(norm.summary.totalDurationSec, 92);
    assert.equal(norm.summary.tollFareKrw, 900);
    assert.equal(norm.steps[0].maneuver, 'LEFT');
    assert.equal(norm.steps[0].roadName, '서초대로');
    assert.equal(norm.steps[1].maneuver, 'DESTINATION');
  });

  it('normalizes Kakao Mobility Directions and unpacks flat vertexes', () => {
    const p0 = ORIGIN;
    const p1 = offsetPoint(ORIGIN, 300, 0);
    const p2 = offsetPoint(ORIGIN, 300, 200);
    const raw = {
      routes: [
        {
          summary: { distance: 500, duration: 75, fare: { toll: 0, taxi: 5400 } },
          sections: [
            {
              roads: [
                { name: '강남대로', vertexes: [p0.lng, p0.lat, p1.lng, p1.lat] },
                { name: '테헤란로', vertexes: [p1.lng, p1.lat, p2.lng, p2.lat] },
              ],
              guides: [
                { name: '출발', x: p0.lng, y: p0.lat, distance: 0, duration: 0, type: 100, guidance: '출발' },
                { name: '테헤란로', x: p1.lng, y: p1.lat, distance: 300, duration: 45, type: 2, guidance: '우회전', road_index: 1 },
                { name: '도착', x: p2.lng, y: p2.lat, distance: 200, duration: 30, type: 101, guidance: '목적지' },
              ],
            },
          ],
        },
      ],
    };

    const norm = normalizeKakaoRoute(raw, 'FASTEST', 300);
    assert.equal(norm.provider, 'kakao');
    assert.equal(norm.summary.totalDurationSec, 75);
    assert.equal(norm.polyline.length, 3);
    assert.equal(norm.steps[0].maneuver, 'RIGHT');
    assert.equal(norm.steps[0].roadName, '테헤란로');
    assert.equal(norm.steps[0].index, 0);
    assert.equal(norm.steps[1].maneuver, 'DESTINATION');
    assert.equal(norm.steps[1].index, 1);
  });

  it('maps Naver guide pointIndex accurately when duplicate consecutive path points are dropped', () => {
    const p0 = ORIGIN;
    const p1 = offsetPoint(ORIGIN, 300, 0);
    const p2 = offsetPoint(ORIGIN, 300, 200);
    const raw = {
      route: {
        trafast: [
          {
            summary: { distance: 500, duration: 60_000, tollFare: 0 },
            path: [
              [p0.lng, p0.lat],
              [p0.lng, p0.lat], // duplicate dropped by appendDedupedVertex
              [p1.lng, p1.lat],
              [p2.lng, p2.lat],
            ],
            section: [{ pointIndex: 2, pointCount: 1, name: '테헤란로' }],
            guide: [
              { pointIndex: 2, distance: 300, duration: 30_000, instructions: '테헤란로 우회전', type: 3 },
              { pointIndex: 3, distance: 200, duration: 30_000, instructions: '목적지 도착', type: 88 },
            ],
          },
        ],
      },
    };

    const norm = normalizeNaverRoute(raw, 'FASTEST', 500, 'trafast');
    assert.equal(norm.polyline.length, 3);
    assert.ok(
      Math.abs(norm.steps[0].cumulativeDistanceM - 300) < 3,
      `Expected ~300m, got ${norm.steps[0].cumulativeDistanceM}`,
    );
    assert.ok(
      Math.abs(norm.steps[1].cumulativeDistanceM - 500) < 4,
      `Expected ~500m, got ${norm.steps[1].cumulativeDistanceM}`,
    );
  });
});

describe('voteNextTurn consensus engine', () => {
  it('reaches UNANIMOUS agreement even when TMAP emits an extra straight hint', () => {
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 300, true);
    const naver = buildStraightThenTurnRoute('naver', 'RIGHT', 310, false);
    const kakao = buildStraightThenTurnRoute('kakao', 'RIGHT', 305, false);

    const vote = voteNextTurn({ routes: [tmap, naver, kakao] });
    assert.equal(vote.status, 'UNANIMOUS');
    assert.equal(vote.maneuver, 'RIGHT');
    assert.equal(vote.agreeingProviders.length, 3);
    assert.equal(vote.dissentingProviders.length, 0);
  });

  it('selects 2-1 MAJORITY when two turn right and one continues straight', () => {
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 320);
    const naver = buildStraightThenTurnRoute('naver', 'RIGHT', 315);
    const kakao = buildStraightThenTurnRoute('kakao', 'STRAIGHT', 290); // faster ETA, but outvoted 2-1

    const vote = voteNextTurn({ routes: [tmap, naver, kakao] });
    assert.equal(vote.status, 'MAJORITY');
    assert.equal(vote.maneuver, 'RIGHT');
    assert.deepEqual(vote.agreeingProviders.sort(), ['naver', 'tmap']);
    assert.deepEqual(vote.dissentingProviders, ['kakao']);
    const kakaoOption = vote.providerVotes.find((v) => v.provider === 'kakao');
    assert.ok(kakaoOption && typeof kakaoOption.etaDeltaFromWinnerSec === 'number');
    assert.ok(
      kakaoOption.etaDeltaFromWinnerSec < 0,
      `Expected faster dissenting ETA delta < 0, got ${kakaoOption.etaDeltaFromWinnerSec}`,
    );
  });

  it('prevents false clustering on parallel highway exit ramps with different road names', () => {
    const makeParallelRamp = (
      provider: 'tmap' | 'naver' | 'kakao',
      maneuver: 'STRAIGHT' | 'HIGHWAY_EXIT',
      roadName: string,
      eastOffsetM: number,
    ): NormalizedRoute => {
      const p0 = ORIGIN;
      const p1 = offsetPoint(ORIGIN, 200, 0);
      const p2 = offsetPoint(ORIGIN, 200, eastOffsetM);
      const p3 = offsetPoint(ORIGIN, 500, eastOffsetM);
      const polyline = [p0, p1, p2, p3];
      const cum = computeCumulativeDistances(polyline);
      return {
        provider,
        preference: 'RECOMMENDED',
        fetchedAt: 1_000,
        summary: { totalDistanceM: Math.round(cum[3]), totalDurationSec: 120, tollFareKrw: 0 },
        polyline,
        cumulativeDistancesM: cum,
        steps: [
          {
            index: 0,
            point: p1,
            cumulativeDistanceM: Math.round(cum[1]),
            stepDistanceM: 200,
            stepDurationSec: 30,
            maneuver,
            rawTypeCode: maneuver === 'HIGHWAY_EXIT' ? 104 : 11,
            roadName,
            instruction: `${roadName} ${maneuver}`,
          },
          {
            index: 1,
            point: p3,
            cumulativeDistanceM: Math.round(cum[3]),
            stepDistanceM: 300,
            stepDurationSec: 90,
            maneuver: 'DESTINATION',
            rawTypeCode: 201,
            roadName: '목적지',
            instruction: '도착',
          },
        ],
      };
    };

    const tmapMain = makeParallelRamp('tmap', 'STRAIGHT', '올림픽대로', 0);
    const naverExit = makeParallelRamp('naver', 'HIGHWAY_EXIT', '양재IC진출로', 20);
    const kakaoMain = makeParallelRamp('kakao', 'STRAIGHT', '올림픽대로', 0);

    const splitVote = voteNextTurn({ routes: [tmapMain, naverExit, kakaoMain] });
    assert.equal(splitVote.status, 'MAJORITY');
    assert.deepEqual(splitVote.agreeingProviders.sort(), ['kakao', 'tmap']);
    assert.deepEqual(splitVote.dissentingProviders, ['naver']);

    // Same road name on parallel exit allows agreement
    const naverSameRoad = makeParallelRamp('naver', 'HIGHWAY_EXIT', '올림픽대로', 20);
    const mergedVote = voteNextTurn({ routes: [tmapMain, naverSameRoad, kakaoMain] });
    assert.equal(mergedVote.status, 'UNANIMOUS');
    assert.equal(mergedVote.maneuver, 'HIGHWAY_EXIT'); // explicit non-straight representative preferred
  });

  it('resolves 1-1-1 TIE using continuity bias, IGNORE_EARLIEST_TURN, and configured tie-breaker', () => {
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 350);
    const naver = buildStraightThenTurnRoute('naver', 'LEFT', 310); // fastest ETA
    const kakao = buildStraightThenTurnRoute('kakao', 'STRAIGHT', 330);

    // Continuity keeps tmap when previousWinner was tmap and ETA diff (40s) <= 120s
    const tieWithContinuity = voteNextTurn({
      routes: [tmap, naver, kakao],
      previousWinner: 'tmap',
      tieBreakerPolicy: 'FASTEST_ETA',
    });
    assert.equal(tieWithContinuity.status, 'TIE_3WAY');
    assert.equal(tieWithContinuity.winningProvider, 'tmap');
    assert.equal(tieWithContinuity.tieBreakReason, 'CONTINUITY_HYSTERESIS');

    // Without continuity, 1-1-1 with a STRAIGHT option applies IGNORE_EARLIEST_TURN (skip turning -> kakao STRAIGHT)
    const tieIgnoreEarliest = voteNextTurn({
      routes: [tmap, naver, kakao],
      previousWinner: null,
      tieBreakerPolicy: 'FASTEST_ETA',
    });
    assert.equal(tieIgnoreEarliest.status, 'TIE_3WAY');
    assert.equal(tieIgnoreEarliest.winningProvider, 'kakao');
    assert.equal(tieIgnoreEarliest.tieBreakReason, 'IGNORE_EARLIEST_TURN');
    assert.ok(tieIgnoreEarliest.skippedEarliestProvider);

    // When all 3 turn at the same junction with no STRAIGHT option (RIGHT / LEFT / UTURN),
    // FASTEST_ETA and PROVIDER_PRIORITY resolve the tie directly
    const makeUturnRoute = (dur: number): NormalizedRoute => {
      const p0 = ORIGIN;
      const p1 = offsetPoint(ORIGIN, 200, 0);
      const p2 = offsetPoint(ORIGIN, 400, 0);
      const p3 = offsetPoint(ORIGIN, 250, -30);
      const p4 = offsetPoint(ORIGIN, 50, -30);
      const polyline = [p0, p1, p2, p3, p4];
      const cum = computeCumulativeDistances(polyline);
      return {
        provider: 'kakao',
        preference: 'RECOMMENDED',
        fetchedAt: 1_000_000,
        summary: { totalDistanceM: Math.round(cum[4]), totalDurationSec: dur, tollFareKrw: 0 },
        polyline,
        cumulativeDistancesM: cum,
        steps: [
          {
            index: 0,
            point: p2,
            cumulativeDistanceM: Math.round(cum[2]),
            stepDistanceM: 400,
            stepDurationSec: 45,
            maneuver: 'UTURN',
            rawTypeCode: 3,
            roadName: '강남대로',
            instruction: '유턴',
          },
          {
            index: 1,
            point: p4,
            cumulativeDistanceM: Math.round(cum[4]),
            stepDistanceM: 350,
            stepDurationSec: 40,
            maneuver: 'DESTINATION',
            rawTypeCode: 101,
            roadName: '목적지',
            instruction: '도착',
          },
        ],
      };
    };

    const kakaoUturn = makeUturnRoute(330);
    const tieFastest = voteNextTurn({
      routes: [tmap, naver, kakaoUturn],
      previousWinner: null,
      tieBreakerPolicy: 'FASTEST_ETA',
    });
    assert.equal(tieFastest.winningProvider, 'naver');
    assert.equal(tieFastest.tieBreakReason, 'FASTEST_ETA');

    const tiePriority = voteNextTurn({
      routes: [tmap, naver, kakaoUturn],
      previousWinner: null,
      tieBreakerPolicy: 'PROVIDER_PRIORITY',
      priorityOrder: ['kakao', 'tmap', 'naver'],
    });
    assert.equal(tiePriority.winningProvider, 'kakao');
    assert.equal(tiePriority.tieBreakReason, 'PROVIDER_PRIORITY');
  });

  it('clusters staggered 100m/200m/300m turns as 2-1 STRAIGHT past 100m so TMAP re-routes', () => {
    const makeStaggeredLeft = (
      provider: 'tmap' | 'naver' | 'kakao',
      turnAtM: number,
      durSec: number,
    ): NormalizedRoute => {
      const p0 = ORIGIN;
      const pTurn = offsetPoint(ORIGIN, turnAtM, 0);
      const pWest1 = offsetPoint(ORIGIN, turnAtM, -120);
      const pWest2 = offsetPoint(ORIGIN, turnAtM, -320);
      const polyline = [p0, pTurn, pWest1, pWest2];
      const cum = computeCumulativeDistances(polyline);
      return {
        provider,
        preference: 'RECOMMENDED',
        fetchedAt: 1_000,
        summary: { totalDistanceM: Math.round(cum[3]), totalDurationSec: durSec, tollFareKrw: 0 },
        polyline,
        cumulativeDistancesM: cum,
        steps: [
          {
            index: 0,
            point: pTurn,
            cumulativeDistanceM: Math.round(cum[1]),
            stepDistanceM: turnAtM,
            stepDurationSec: 20,
            maneuver: 'LEFT',
            rawTypeCode: 12,
            roadName: `좌회전도로_${turnAtM}`,
            instruction: `${turnAtM}m 앞 좌회전`,
          },
          {
            index: 1,
            point: pWest2,
            cumulativeDistanceM: Math.round(cum[3]),
            stepDistanceM: 320,
            stepDurationSec: 40,
            maneuver: 'DESTINATION',
            rawTypeCode: 201,
            roadName: '목적지',
            instruction: '도착',
          },
        ],
      };
    };

    const tmap100 = makeStaggeredLeft('tmap', 100, 300);
    const naver200 = makeStaggeredLeft('naver', 200, 310);
    const kakao300 = makeStaggeredLeft('kakao', 300, 320);

    const vote = voteNextTurn({ routes: [tmap100, naver200, kakao300] });
    assert.equal(vote.status, 'MAJORITY');
    assert.equal(vote.bucket, 'STRAIGHT');
    assert.deepEqual(vote.agreeingProviders.sort(), ['kakao', 'naver']);
    assert.deepEqual(vote.dissentingProviders, ['tmap']);

    // Clearing the skipped 100m turn emits SKIPPED_EARLIEST_TURN immediately (bypasses 8s cooldown)
    const tracker = new NavigationTracker({ autoRequeryCooldownMs: 8_000 });
    tracker.setRoutes([tmap100, naver200, kakao300], [], 10_000);
    tracker.onGpsTick(offsetPoint(ORIGIN, 90, 0), 11_000);
    const cleared = tracker.onGpsTick(offsetPoint(ORIGIN, 155, 0), 13_000); // only 3s elapsed
    assert.equal(cleared.trigger, 'SKIPPED_EARLIEST_TURN');
  });

  it('filters straight-through tunnel/underpass noise (청계산 지하차도) and computes secondaryTurn', () => {
    const p0 = ORIGIN;
    const pTunnel = offsetPoint(ORIGIN, 45, 0);
    const pLeft = offsetPoint(ORIGIN, 444, 0);
    const pSecond = offsetPoint(ORIGIN, 444, -220);
    const pEnd = offsetPoint(ORIGIN, 680, -220);
    const polyline = [p0, pTunnel, pLeft, pSecond, pEnd];
    const cum = computeCumulativeDistances(polyline);

    const baseRoute = (provider: 'tmap' | 'naver' | 'kakao', withTunnelStep: boolean): NormalizedRoute => ({
      provider,
      preference: 'RECOMMENDED',
      fetchedAt: 1_000,
      summary: { totalDistanceM: Math.round(cum[4]), totalDurationSec: 400, tollFareKrw: 0 },
      polyline,
      cumulativeDistancesM: cum,
      steps: [
        ...(withTunnelStep
          ? [
              {
                index: 0,
                point: pTunnel,
                cumulativeDistanceM: Math.round(cum[1]),
                stepDistanceM: 45,
                stepDurationSec: 5,
                maneuver: 'OTHER' as const,
                rawTypeCode: 30,
                roadName: '청계산 지하차도',
                instruction: '청계산 지하차도 진입',
              },
            ]
          : []),
        {
          index: 1,
          point: pLeft,
          cumulativeDistanceM: Math.round(cum[2]),
          stepDistanceM: 444,
          stepDurationSec: 60,
          maneuver: 'LEFT',
          rawTypeCode: 12,
          roadName: '양재대로',
          instruction: '양재대로 방면 좌회전',
        },
        {
          index: 2,
          point: pSecond,
          cumulativeDistanceM: Math.round(cum[3]),
          stepDistanceM: 220,
          stepDurationSec: 35,
          maneuver: 'RIGHT',
          rawTypeCode: 13,
          roadName: '동작대로',
          instruction: '동작대로 방면 우회전',
        },
        {
          index: 3,
          point: pEnd,
          cumulativeDistanceM: Math.round(cum[4]),
          stepDistanceM: 236,
          stepDurationSec: 40,
          maneuver: 'DESTINATION',
          rawTypeCode: 201,
          roadName: '노팅힐 라운지 방배점',
          instruction: '도착',
        },
      ],
    });

    const vote = voteNextTurn({
      routes: [baseRoute('tmap', false), baseRoute('naver', false), baseRoute('kakao', true)],
    });
    assert.equal(vote.status, 'UNANIMOUS');
    assert.equal(vote.maneuver, 'LEFT');
    assert.ok(Math.abs(vote.distanceToTurnM - 444) < 10);
    assert.equal(vote.tunnelContext, '청계산 지하차도 통과');
    assert.ok(vote.secondaryTurn);
    assert.equal(vote.secondaryTurn.maneuver, 'RIGHT');
    assert.equal(vote.secondaryTurn.roadName, '동작대로');
  });

  it('handles 1-provider outage (TIE_2WAY) and single provider fallback', () => {
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 300);
    const naver = buildStraightThenTurnRoute('naver', 'LEFT', 280);

    const vote2 = voteNextTurn({ routes: [tmap, naver] });
    assert.equal(vote2.status, 'TIE_2WAY');
    assert.deepEqual(vote2.offlineProviders, ['kakao']);
    assert.equal(vote2.winningProvider, 'naver');

    const vote1 = voteNextTurn({ routes: [tmap] });
    assert.equal(vote1.status, 'SINGLE_PROVIDER');
    assert.equal(vote1.winningProvider, 'tmap');
    assert.deepEqual(vote1.offlineProviders.sort(), ['kakao', 'naver']);
  });

  it('reports 2/2 agreement when TMAP and Kakao agree with Naver offline', () => {
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 300);
    const kakao = buildStraightThenTurnRoute('kakao', 'RIGHT', 295);

    const vote = voteNextTurn({ routes: [tmap, kakao] });
    assert.equal(vote.status, 'MAJORITY');
    assert.deepEqual(vote.agreeingProviders.sort(), ['kakao', 'tmap']);
    assert.deepEqual(vote.offlineProviders, ['naver']);
    assert.ok(vote.summaryKo.includes('(2/2)'), `Expected (2/2) in summaryKo, got ${vote.summaryKo}`);
  });
});

describe('NavigationTracker 1 Hz state machine', () => {
  it('suppresses single off-route glitch and triggers OFF_ROUTE on 2 consecutive deviations', () => {
    const tracker = new NavigationTracker();
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 1_000);

    // Tick 1: on-route
    const t1 = tracker.onGpsTick(offsetPoint(ORIGIN, 100, 0), 2_000);
    assert.equal(t1.trigger, 'NONE');

    // Tick 2: single 70m lateral jump (GPS glitch) -> should NOT trigger yet
    const t2 = tracker.onGpsTick(offsetPoint(ORIGIN, 150, 70), 3_000);
    assert.equal(t2.trigger, 'NONE');

    // Tick 3: second consecutive >45m off-route -> triggers OFF_ROUTE
    const t3 = tracker.onGpsTick(offsetPoint(ORIGIN, 160, 75), 4_000);
    assert.equal(t3.trigger, 'OFF_ROUTE');
  });

  it('triggers TURN_COMPLETED after approaching and clearing decision point, and PERIODIC_REFRESH after 75s', () => {
    const tracker = new NavigationTracker();
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 10_000);

    // Approach within 35m of the +400m junction
    const approach = tracker.onGpsTick(offsetPoint(ORIGIN, 385, 0), 20_000);
    assert.equal(approach.trigger, 'NONE');

    // Clear past the junction (>45m away onto eastbound road)
    const cleared = tracker.onGpsTick(offsetPoint(ORIGIN, 400, 65), 25_000);
    assert.equal(cleared.trigger, 'TURN_COMPLETED');

    // Periodic refresh check at +75s
    const periodic = tracker.onGpsTick(offsetPoint(ORIGIN, 400, 120), 85_000);
    assert.equal(periodic.trigger, 'PERIODIC_REFRESH');
  });

  it('triggers OFF_ROUTE when leaving winning corridor even while following a dissenting provider', () => {
    const tracker = new NavigationTracker();
    const tmap = buildStraightThenTurnRoute('tmap', 'RIGHT', 300);
    const naver = buildStraightThenTurnRoute('naver', 'RIGHT', 305);
    const kakao = buildStraightThenTurnRoute('kakao', 'LEFT', 280); // dissenter goes west
    tracker.setRoutes([tmap, naver, kakao], [], 1_000);

    // Move west along Kakao's dissenting route (>45m off winning TMAP/Naver corridor, 0m off Kakao)
    const tick1 = tracker.onGpsTick(offsetPoint(ORIGIN, 400, -70), 2_000);
    assert.equal(tick1.trigger, 'NONE');
    const tick2 = tracker.onGpsTick(offsetPoint(ORIGIN, 400, -90), 3_000);
    assert.equal(tick2.trigger, 'OFF_ROUTE');
  });

  it('queues TURN_COMPLETED during 8s auto cooldown and releases it once elapsed', () => {
    const tracker = new NavigationTracker({ autoRequeryCooldownMs: 8_000 });
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 10_000);

    // Approach junction at t=12s
    tracker.onGpsTick(offsetPoint(ORIGIN, 390, 0), 12_000);
    // Clear junction at t=14s (only 4s since fetch -> queued by 8s cooldown)
    const deferred = tracker.onGpsTick(offsetPoint(ORIGIN, 400, 65), 14_000);
    assert.equal(deferred.trigger, 'NONE');
    assert.equal(deferred.autoRefreshCooldownRemainingMs, 4_000);

    // At t=18s (8s since fetch -> released as TURN_COMPLETED)
    const released = tracker.onGpsTick(offsetPoint(ORIGIN, 400, 95), 18_000);
    assert.equal(released.trigger, 'TURN_COMPLETED');
    assert.equal(released.autoRefreshCooldownRemainingMs, 0);
  });

  it('freezes OFF_ROUTE on weak tunnel GPS accuracy (>120m) and flags stale GPS (>=6s)', () => {
    const tracker = new NavigationTracker();
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 1_000);

    // 2 ticks >45m off-route BUT weak accuracy (180m in tunnel) -> must NOT trigger OFF_ROUTE
    const w1 = tracker.onGpsTick(offsetPoint(ORIGIN, 120, 80), 2_000, 180);
    assert.equal(w1.trigger, 'NONE');
    assert.equal(w1.gpsHealth.isTunnelOrWeak, true);
    const w2 = tracker.onGpsTick(offsetPoint(ORIGIN, 140, 85), 3_000, 160);
    assert.equal(w2.trigger, 'NONE');
    assert.equal(w2.gpsHealth.isTunnelOrWeak, true);

    // Stale GPS check at +7s after last fix
    const stale = tracker.getGpsHealth(10_000);
    assert.equal(stale.isTunnelOrWeak, true);
    assert.ok(stale.staleMs >= 6_000);
  });
});

describe('voteLaneGuidance 3-provider lane voting (zero REST APIs)', () => {
  it('votes 3/3 unanimous and 2/3 majority across on-device lane observations and aligns differing counts', () => {
    const obs7 = (provider: 'tmap' | 'naver' | 'kakao', recIndices: number[]): ProviderLaneObservation => ({
      provider,
      observedAt: 1000,
      distanceM: 444,
      source: 'MOCK_FIXTURE',
      lanes: [
        { arrows: ['UTURN'], recommended: recIndices.includes(0) },
        { arrows: ['LEFT'], recommended: recIndices.includes(1) },
        { arrows: ['LEFT'], recommended: recIndices.includes(2) },
        { arrows: ['LEFT'], recommended: recIndices.includes(3) },
        { arrows: ['STRAIGHT'], recommended: recIndices.includes(4) },
        { arrows: ['RIGHT'], recommended: recIndices.includes(5) },
        { arrows: ['RIGHT'], recommended: recIndices.includes(6) },
      ],
    });

    const unanimous = voteLaneGuidance([
      obs7('tmap', [1, 2, 3]),
      obs7('naver', [1, 2, 3]),
      obs7('kakao', [1, 2, 3]),
    ]);
    assert.ok(unanimous);
    assert.equal(unanimous.status, 'UNANIMOUS');
    assert.deepEqual(
      unanimous.lanes.filter((l) => l.recommended).map((l) => l.index),
      [1, 2, 3],
    );

    // 2-1 majority: TMAP + Naver recommend lanes 1-3, Kakao recommends straight lane 4
    const majority = voteLaneGuidance([
      obs7('tmap', [1, 2, 3]),
      obs7('naver', [1, 2, 3]),
      obs7('kakao', [4]),
    ]);
    assert.ok(majority);
    assert.equal(majority.status, 'MAJORITY');
    assert.deepEqual(
      majority.lanes.filter((l) => l.recommended).map((l) => l.index),
      [1, 2, 3],
    );
    assert.equal(majority.lanes[4].recommended, false);

    // Differing lane counts (6 vs 7 with leftmost bus lane) still align cleanly
    const obs6Bus: ProviderLaneObservation = {
      provider: 'naver',
      observedAt: 1000,
      distanceM: 140,
      source: 'SCREENSHOT_CANVAS',
      lanes: [
        { arrows: ['BUS'], recommended: false, isBusOnly: true },
        { arrows: ['UTURN'], recommended: false },
        { arrows: ['LEFT'], recommended: false },
        { arrows: ['STRAIGHT'], recommended: true },
        { arrows: ['STRAIGHT'], recommended: true },
        { arrows: ['STRAIGHT', 'RIGHT'], recommended: true },
      ],
    };
    const obs7Bus: ProviderLaneObservation = {
      provider: 'tmap',
      observedAt: 1000,
      distanceM: 140,
      source: 'ANDROID_ACCESSIBILITY',
      lanes: [
        { arrows: ['BUS'], recommended: false, isBusOnly: true },
        { arrows: ['UTURN'], recommended: false },
        { arrows: ['LEFT'], recommended: false },
        { arrows: ['STRAIGHT'], recommended: true },
        { arrows: ['STRAIGHT'], recommended: true },
        { arrows: ['STRAIGHT'], recommended: true },
        { arrows: ['STRAIGHT', 'RIGHT'], recommended: true },
      ],
    };
    const aligned = voteLaneGuidance([obs6Bus, obs7Bus]);
    assert.ok(aligned);
    assert.equal(aligned.lanes[0].isBusOnly, true);
    assert.equal(aligned.lanes[0].recommended, false);
    assert.ok(aligned.lanes.filter((l) => l.recommended).length >= 3);
  });
});

describe('astronomical solar elevation auto day/night (zero hardcoded hours)', () => {
  it('distinguishes winter 17:45 KST (night) from summer 19:00 KST (day) in Dongtan and applies tunnel dark override', () => {
    const dongtanLat = 37.174961;
    const dongtanLng = 127.133409;

    const winterMidday = new Date('2026-12-19T03:30:00Z'); // 12:30 KST
    assert.ok(computeSolarElevationDeg(dongtanLat, dongtanLng, winterMidday) > 20);
    assert.equal(resolveAutoDayNight(dongtanLat, dongtanLng, winterMidday, false), 'day');

    // Tunnel override forces night even at midday
    assert.equal(resolveAutoDayNight(dongtanLat, dongtanLng, winterMidday, true), 'night');

    // Dec 19 17:45 KST (08:45 UTC): sun has already set (~17:17 KST) -> night
    const winterDusk = new Date('2026-12-19T08:45:00Z');
    assert.ok(computeSolarElevationDeg(dongtanLat, dongtanLng, winterDusk) < -1);
    assert.equal(resolveAutoDayNight(dongtanLat, dongtanLng, winterDusk, false), 'night');

    // Jun 21 19:00 KST (10:00 UTC): still daylight before ~19:56 KST sunset -> day!
    const summerEvening = new Date('2026-06-21T10:00:00Z');
    assert.ok(computeSolarElevationDeg(dongtanLat, dongtanLng, summerEvening) > 4);
    assert.equal(resolveAutoDayNight(dongtanLat, dongtanLng, summerEvening, false), 'day');
  });
});

describe('Phase 11 parity helpers: traffic segments, dynamic zoom, and safety alerts', () => {
  it('slices route polyline by trafficSegments and computes speed/turn dynamic zoom', () => {
    const pts = [
      ORIGIN,
      offsetPoint(ORIGIN, 500, 0),
      offsetPoint(ORIGIN, 1000, 0),
    ];
    const cum = computeCumulativeDistances(pts);
    const route: NormalizedRoute = {
      provider: 'tmap',
      preference: 'HIGHWAY_FIRST',
      fetchedAt: 1000,
      summary: { totalDistanceM: 1000, totalDurationSec: 120, tollFareKrw: 1000 },
      polyline: pts,
      cumulativeDistancesM: cum,
      steps: [],
      trafficSegments: [
        { startRatio: 0, endRatio: 0.4, level: 'SMOOTH', speedKmh: 65 },
        { startRatio: 0.4, endRatio: 0.75, level: 'SLOW', speedKmh: 28 },
        { startRatio: 0.75, endRatio: 1, level: 'CONGESTED', speedKmh: 12 },
      ],
    };

    const colored = buildTrafficColoredSegments(route);
    assert.equal(colored.length, 3);
    assert.equal(colored[0].level, 'SMOOTH');
    assert.equal(colored[1].level, 'SLOW');
    assert.equal(colored[2].level, 'CONGESTED');
    assert.ok(colored[0].coordinates.length >= 2);

    const turnZoom = computeDynamicDriveZoom(45, 120, true);
    const highwayZoom = computeDynamicDriveZoom(105, 1200, true);
    assert.ok(turnZoom > highwayZoom + 1.5);
  });

  it('infers Korean road speed limits and detects forward cameras, school zones, and overspeed', () => {
    assert.equal(inferKoreanRoadSpeedLimitKmh('경부고속도로'), 100);
    assert.equal(inferKoreanRoadSpeedLimitKmh('용인서울고속도로'), 100);
    assert.equal(inferKoreanRoadSpeedLimitKmh('올림픽대로'), 80);
    assert.equal(inferKoreanRoadSpeedLimitKmh('양재대로'), 60);
    assert.equal(inferKoreanRoadSpeedLimitKmh('신동로'), 50);

    const alerts: SafetyAlertItem[] = [
      {
        id: 'cam-ahead',
        type: 'CAMERA_SIGNAL_SPEED',
        location: offsetPoint(ORIGIN, 270, 0),
        speedLimitKmh: 50,
        name: '신호·과속 단속',
        source: 'OSM_OVERPASS',
      },
      {
        id: 'cam-behind',
        type: 'CAMERA_SPEED',
        location: offsetPoint(ORIGIN, -200, 0),
        speedLimitKmh: 30,
        name: '후방 단속',
        source: 'OSM_OVERPASS',
      },
      {
        id: 'school-ahead',
        type: 'SCHOOL_ZONE',
        location: offsetPoint(ORIGIN, 110, 10),
        speedLimitKmh: 30,
        name: '화성신동초등학교',
        source: 'KAKAO_SC4',
      },
    ];

    // Driving north at 46 km/h inside 150m school zone -> limit drops to 30, HIGH overspeed!
    const evalSchool = evaluateSafetyAlerts({
      position: ORIGIN,
      headingDeg: 0,
      speedKmh: 46,
      roadName: '양재대로',
      alerts,
    });
    assert.equal(evalSchool.inSchoolZone, true);
    assert.equal(evalSchool.speedLimitKmh, 30);
    assert.equal(evalSchool.limitSource, 'SCHOOL_ZONE');
    assert.equal(evalSchool.overspeedLevel, 'HIGH');
    assert.equal(evalSchool.upcomingCamera?.item.id, 'cam-ahead');

    // Driving north past school zone at 56 km/h approaching 50 km/h camera -> MILD overspeed
    const evalCam = evaluateSafetyAlerts({
      position: offsetPoint(ORIGIN, 50, 0),
      headingDeg: 0,
      speedKmh: 56,
      roadName: '양재대로',
      alerts: [alerts[0], alerts[1]],
    });
    assert.equal(evalCam.inSchoolZone, false);
    assert.equal(evalCam.speedLimitKmh, 50);
    assert.equal(evalCam.limitSource, 'CAMERA');
    assert.equal(evalCam.overspeedLevel, 'MILD');
    assert.equal(evalCam.upcomingCamera?.item.id, 'cam-ahead');
  });

  it('suppresses OFF_ROUTE while stationary (<8 km/h) and detects PS3 daycare school zones and speed bumps', () => {
    const tracker = new NavigationTracker();
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 1_000);

    // Parked 70m off-route inside apartment complex at 0 km/h -> must NOT spam OFF_ROUTE
    const s1 = tracker.onGpsTick(offsetPoint(ORIGIN, 20, 70), 2_000, 10, 0);
    const s2 = tracker.onGpsTick(offsetPoint(ORIGIN, 22, 72), 3_000, 10, 2);
    assert.equal(s1.trigger, 'NONE');
    assert.equal(s2.trigger, 'NONE');

    // Once driving at 25 km/h off-route for 2 ticks -> OFF_ROUTE fires cleanly
    const m1 = tracker.onGpsTick(offsetPoint(ORIGIN, 30, 75), 4_000, 10, 25);
    const m2 = tracker.onGpsTick(offsetPoint(ORIGIN, 40, 80), 5_000, 10, 28);
    assert.equal(m1.trigger, 'NONE');
    assert.equal(m2.trigger, 'OFF_ROUTE');

    // Stationary near daycare (PS3, 165m south-west) + speed bump 105m ahead
    const evalDongtan = evaluateSafetyAlerts({
      position: ORIGIN,
      headingDeg: 0,
      speedKmh: 0,
      roadName: '동탄신리천로',
      alerts: [
        {
          id: 'ps3-dodam',
          type: 'SCHOOL_ZONE',
          location: offsetPoint(ORIGIN, -120, -110),
          speedLimitKmh: 30,
          name: '시립도담어린이집',
          source: 'KAKAO_PS3',
        },
        {
          id: 'bump-105',
          type: 'SPEED_BUMP',
          location: offsetPoint(ORIGIN, 105, 0),
          speedLimitKmh: 30,
          name: '과속방지턱',
          source: 'OSM_OVERPASS',
        },
      ],
    });
    assert.equal(evalDongtan.inSchoolZone, true);
    assert.equal(evalDongtan.speedLimitKmh, 30);
    assert.equal(evalDongtan.upcomingSpeedBump?.item.id, 'bump-105');
    assert.ok(Math.abs((evalDongtan.upcomingSpeedBump?.distanceM ?? 0) - 105) <= 3);
  });

  it('pauses PERIODIC_REFRESH while parked (<8 km/h) and supports lightweight heartbeatGps', () => {
    const tracker = new NavigationTracker({ periodicRefreshMs: 75_000 });
    const routes = [
      buildStraightThenTurnRoute('tmap', 'RIGHT', 300),
      buildStraightThenTurnRoute('naver', 'RIGHT', 305),
      buildStraightThenTurnRoute('kakao', 'RIGHT', 310),
    ];
    tracker.setRoutes(routes, [], 1_000);

    // Parked for 3 minutes: PERIODIC_REFRESH must NOT fire while stationary
    const parked = tracker.onGpsTick(ORIGIN, 181_000, 12, 0);
    assert.equal(parked.trigger, 'NONE');

    // heartbeatGps keeps stale GPS health fresh without running route votes
    const hb = tracker.heartbeatGps(185_000, 10);
    assert.equal(hb.isTunnelOrWeak, false);
    assert.equal(tracker.getGpsHealth(187_000).isTunnelOrWeak, false);

    // Once driving resumes (>= 8 km/h) past 75s, PERIODIC_REFRESH fires cleanly
    const moving = tracker.onGpsTick(offsetPoint(ORIGIN, 30, 0), 190_000, 10, 28);
    assert.equal(moving.trigger, 'PERIODIC_REFRESH');
  });

  it('suppresses stale-GPS weak warning while parked with good accuracy (<=50m) but keeps tunnel warning when moving or inaccurate', () => {
    const tracker = new NavigationTracker();
    const routes = [
      buildStraightThenTurnRoute('tmap', 'LEFT', 300),
      buildStraightThenTurnRoute('naver', 'LEFT', 300),
      buildStraightThenTurnRoute('kakao', 'LEFT', 300),
    ];
    tracker.setRoutes(routes, [], 1_000);

    // Parked with ±7m accuracy: even after 15s silence from CoreLocation, not weak/tunnel
    tracker.onGpsTick(ORIGIN, 2_000, 7, 0);
    assert.equal(tracker.getGpsHealth(17_000).isTunnelOrWeak, false);

    // Parked with genuinely poor accuracy (>120m): still flagged weak
    tracker.onGpsTick(ORIGIN, 18_000, 180, 0);
    assert.equal(tracker.getGpsHealth(19_000).isTunnelOrWeak, true);

    // Moving at 40 km/h with ±7m accuracy: 7s silence still flags tunnel/stale GPS
    tracker.onGpsTick(offsetPoint(ORIGIN, 20, 0), 20_000, 7, 40);
    assert.equal(tracker.getGpsHealth(27_000).isTunnelOrWeak, true);
  });

  it('does not echo winner primary turn as secondaryTurn when winner turns farther than anchorDistAheadM', () => {
    const t0 = ORIGIN;
    const t1 = offsetPoint(ORIGIN, 52, 0);
    const t2 = offsetPoint(ORIGIN, 52, -220);
    const tPoly = [t0, t1, t2];
    const tCum = computeCumulativeDistances(tPoly);
    const tmap: NormalizedRoute = {
      provider: 'tmap',
      preference: 'RECOMMENDED',
      fetchedAt: 1000,
      summary: { totalDistanceM: tCum[tCum.length - 1], totalDurationSec: 2040, tollFareKrw: 0 },
      polyline: tPoly,
      cumulativeDistancesM: tCum,
      steps: [
        {
          index: 0,
          point: t1,
          cumulativeDistanceM: tCum[1],
          stepDistanceM: tCum[1],
          stepDurationSec: 10,
          maneuver: 'LEFT',
          rawTypeCode: 0,
          roadName: '단지도로',
          instruction: '좌회전',
        },
      ],
    };

    const nPoly = [ORIGIN, offsetPoint(ORIGIN, 52, 0), offsetPoint(ORIGIN, 320, 0)];
    const nCum = computeCumulativeDistances(nPoly);
    const naver: NormalizedRoute = {
      provider: 'naver',
      preference: 'RECOMMENDED',
      fetchedAt: 1000,
      summary: { totalDistanceM: nCum[nCum.length - 1], totalDurationSec: 1920, tollFareKrw: 0 },
      polyline: nPoly,
      cumulativeDistancesM: nCum,
      steps: [
        {
          index: 0,
          point: nPoly[1],
          cumulativeDistanceM: nCum[1],
          stepDistanceM: nCum[1],
          stepDurationSec: 10,
          maneuver: 'STRAIGHT',
          rawTypeCode: 0,
          roadName: '동탄신리천로',
          instruction: '직진',
        },
      ],
    };

    const p0 = ORIGIN;
    const p1 = offsetPoint(ORIGIN, 111, 0);
    const p2 = offsetPoint(ORIGIN, 111, -220);
    const p3 = offsetPoint(ORIGIN, 320, -220);
    const kakaoPoly = [p0, p1, p2, p3];
    const kakaoCum = computeCumulativeDistances(kakaoPoly);
    const kakao: NormalizedRoute = {
      provider: 'kakao',
      preference: 'RECOMMENDED',
      fetchedAt: 1000,
      summary: { totalDistanceM: kakaoCum[kakaoCum.length - 1], totalDurationSec: 1860, tollFareKrw: 0 },
      polyline: kakaoPoly,
      cumulativeDistancesM: kakaoCum,
      steps: [
        {
          index: 0,
          point: p1,
          cumulativeDistanceM: kakaoCum[1],
          stepDistanceM: kakaoCum[1],
          stepDurationSec: 15,
          maneuver: 'LEFT',
          rawTypeCode: 0,
          roadName: '동탄신리천로',
          instruction: '좌회전',
        },
        {
          index: 1,
          point: p2,
          cumulativeDistanceM: kakaoCum[2],
          stepDistanceM: kakaoCum[2] - kakaoCum[1],
          stepDurationSec: 30,
          maneuver: 'RIGHT',
          rawTypeCode: 0,
          roadName: '동탄대로',
          instruction: '우회전',
        },
      ],
    };

    const vote = voteNextTurn({
      routes: [tmap, naver, kakao],
      tieBreakerPolicy: 'FASTEST_ETA',
    });
    assert.equal(vote.winningProvider, 'kakao');
    assert.ok(vote.distanceToTurnM >= 105);
    assert.ok(vote.secondaryTurn);
    assert.equal(vote.secondaryTurn.maneuver, 'RIGHT');
    assert.equal(vote.secondaryTurn.roadName, '동탄대로');
    assert.ok(vote.secondaryTurn.totalDistanceAheadM > vote.distanceToTurnM + 35);
  });
});

describe('Phase 16 highway facilities extractor (IC / JC / TOLLGATE / REST_AREA)', () => {
  it('extracts upcoming Korean highway facilities sorted by distance, caps at 3, and hides on urban streets', () => {
    const hwRoute: NormalizedRoute = {
      provider: 'tmap',
      preference: 'HIGHWAY_FIRST',
      fetchedAt: 1000,
      summary: { totalDistanceM: 25_000, totalDurationSec: 1200, tollFareKrw: 1400 },
      polyline: [ORIGIN, offsetPoint(ORIGIN, 25_000, 0)],
      cumulativeDistancesM: [0, 25_000],
      steps: [
        {
          index: 0,
          point: offsetPoint(ORIGIN, 1_100, 0),
          cumulativeDistanceM: 1_100,
          stepDistanceM: 1_100,
          stepDurationSec: 70,
          maneuver: 'HIGHWAY_ENTER',
          rawTypeCode: 0,
          roadName: '경부고속도로',
          instruction: '기흥동탄IC 방면 경부고속도로 진입',
        },
        {
          index: 1,
          point: offsetPoint(ORIGIN, 6_200, 0),
          cumulativeDistanceM: 6_200,
          stepDistanceM: 5_100,
          stepDurationSec: 210,
          maneuver: 'STRAIGHT',
          rawTypeCode: 0,
          roadName: '경부고속도로',
          instruction: '기흥휴게소 방면 직진',
        },
        {
          index: 2,
          point: offsetPoint(ORIGIN, 12_800, 0),
          cumulativeDistanceM: 12_800,
          stepDistanceM: 6_600,
          stepDurationSec: 260,
          maneuver: 'STRAIGHT',
          rawTypeCode: 0,
          roadName: '경부고속도로',
          instruction: '서울톨게이트 통과',
        },
        {
          index: 3,
          point: offsetPoint(ORIGIN, 18_500, 0),
          cumulativeDistanceM: 18_500,
          stepDistanceM: 5_700,
          stepDurationSec: 240,
          maneuver: 'HIGHWAY_EXIT',
          rawTypeCode: 0,
          roadName: '판교JC',
          instruction: '판교JC 수도권제1순환 방면 진출',
        },
        {
          index: 4,
          point: offsetPoint(ORIGIN, 25_000, 0),
          cumulativeDistanceM: 25_000,
          stepDistanceM: 6_500,
          stepDurationSec: 420,
          maneuver: 'DESTINATION',
          rawTypeCode: 0,
          roadName: '판교역',
          instruction: '판교역 도착',
        },
      ],
    };

    // Approaching 기흥동탄IC (1.1km ahead) -> activates Highway Mode and caps to 3 facilities
    const startState = extractUpcomingHighwayFacilities(hwRoute, 0, 90, 3);
    assert.equal(startState.isHighwayMode, true);
    assert.equal(startState.currentHighwayName, '경부고속도로');
    assert.equal(startState.facilities.length, 3);
    assert.deepEqual(
      startState.facilities.map((f) => [f.kind, f.name]),
      [
        ['IC', '기흥동탄IC'],
        ['REST_AREA', '기흥휴게소'],
        ['TOLLGATE', '서울톨게이트'],
      ],
    );
    assert.equal(startState.facilities[0].distanceAheadM, 1_100);
    assert.equal(startState.facilities[0].etaMin, 1);

    // Mid-highway (7km along, past 기흥휴게소) -> shows 서울톨게이트 & 판교JC
    const midState = extractUpcomingHighwayFacilities(hwRoute, 7_000, 100, 3);
    assert.equal(midState.isHighwayMode, true);
    assert.equal(midState.currentHighwayName, '경부고속도로');
    assert.deepEqual(
      midState.facilities.map((f) => [f.kind, f.name]),
      [
        ['TOLLGATE', '서울톨게이트'],
        ['JC', '판교JC'],
      ],
    );
    assert.equal(midState.facilities[0].distanceAheadM, 5_800);

    // Pure city route with no IC/JC/TG/RestArea stays hidden (isHighwayMode = false)
    const cityRoute: NormalizedRoute = {
      ...hwRoute,
      steps: [
        {
          index: 0,
          point: offsetPoint(ORIGIN, 400, 0),
          cumulativeDistanceM: 400,
          stepDistanceM: 400,
          stepDurationSec: 40,
          maneuver: 'LEFT',
          rawTypeCode: 0,
          roadName: '양재대로',
          instruction: '양재대로 방면 좌회전',
        },
        {
          index: 1,
          point: offsetPoint(ORIGIN, 1_200, 0),
          cumulativeDistanceM: 1_200,
          stepDistanceM: 800,
          stepDurationSec: 80,
          maneuver: 'RIGHT',
          rawTypeCode: 0,
          roadName: '방배로',
          instruction: '방배로 우회전',
        },
      ],
    };
    const cityState = extractUpcomingHighwayFacilities(cityRoute, 100, 45, 3);
    assert.equal(cityState.isHighwayMode, false);
    assert.equal(cityState.facilities.length, 0);
  });
});

describe('Phase 17 tunnel dead-reckoning and traffic summary', () => {
  it('extrapolates smoothly along route polyline during tunnel GPS loss and clamps at 90s / 2km', () => {
    const pts = [ORIGIN, offsetPoint(ORIGIN, 5_000, 0)];
    const cum = computeCumulativeDistances(pts);
    const route: NormalizedRoute = {
      provider: 'tmap',
      preference: 'RECOMMENDED',
      fetchedAt: 1000,
      summary: { totalDistanceM: 5_000, totalDurationSec: 300, tollFareKrw: 0 },
      polyline: pts,
      cumulativeDistancesM: cum,
      steps: [],
    };

    // Low speed (<15 km/h) -> inactive
    const lowSpeed = computeTunnelDeadReckoning({
      route,
      baseProgressM: 500,
      speedKmh: 8,
      elapsedMs: 10_000,
    });
    assert.equal(lowSpeed.active, false);
    assert.equal(lowSpeed.extrapolatedM, 0);

    // 72 km/h (=20 m/s) for 15s -> +300m along route
    const midDr = computeTunnelDeadReckoning({
      route,
      baseProgressM: 500,
      speedKmh: 72,
      elapsedMs: 15_000,
    });
    assert.equal(midDr.active, true);
    assert.equal(midDr.extrapolatedM, 300);
    assert.equal(midDr.capped, false);
    assert.ok(Math.abs(midDr.progressAlongRouteM - 800) <= 2);
    assert.ok(midDr.remainingDistanceM < 4_300);

    // Very high speed (150 km/h clamped to 110 km/h) for 120s -> capped at 2,000m max extrapolation
    const cappedDr = computeTunnelDeadReckoning({
      route,
      baseProgressM: 500,
      speedKmh: 150,
      elapsedMs: 120_000,
    });
    assert.equal(cappedDr.active, true);
    assert.equal(cappedDr.clampedSpeedKmh, 110);
    assert.equal(cappedDr.extrapolatedM, 2_000);
    assert.equal(cappedDr.capped, true);
  });

  it('summarizes route traffic segments into smooth/slow/congested percentages summing to 100', () => {
    const pts = [ORIGIN, offsetPoint(ORIGIN, 2_000, 0)];
    const cum = computeCumulativeDistances(pts);
    const route: NormalizedRoute = {
      provider: 'kakao',
      preference: 'RECOMMENDED',
      fetchedAt: 1000,
      summary: { totalDistanceM: 2_000, totalDurationSec: 180, tollFareKrw: 0 },
      polyline: pts,
      cumulativeDistancesM: cum,
      steps: [],
      trafficSegments: [
        { startRatio: 0, endRatio: 0.555, level: 'SMOOTH' },
        { startRatio: 0.555, endRatio: 0.888, level: 'SLOW' },
        { startRatio: 0.888, endRatio: 1, level: 'CONGESTED' },
      ],
    };

    const summary = summarizeRouteTraffic(route);
    assert.equal(summary.hasTrafficData, true);
    assert.equal(summary.smoothPct + summary.slowPct + summary.congestedPct + summary.unknownPct, 100);
    assert.ok(summary.smoothPct >= 55 && summary.smoothPct <= 56);
    assert.ok(summary.slowPct >= 33 && summary.slowPct <= 34);
    assert.ok(summary.congestedPct >= 11 && summary.congestedPct <= 12);

    const empty = summarizeRouteTraffic({ ...route, trafficSegments: undefined });
    assert.equal(empty.hasTrafficData, false);
    assert.equal(empty.unknownPct, 100);
  });
});

describe('Phase 18 voice commands & TSP waypoint optimizer', () => {
  it('parses Korean hands-free driving commands cleanly', () => {
    assert.equal(parseKoreanDriveCommand('재투표 해줘').type, 'REVOTE');
    assert.equal(parseKoreanDriveCommand('경로 다시 탐색').type, 'REVOTE');
    assert.equal(parseKoreanDriveCommand('집으로').type, 'GO_HOME');
    assert.equal(parseKoreanDriveCommand('회사 가자').type, 'GO_WORK');
    assert.equal(parseKoreanDriveCommand('근처 주유소').type, 'NEARBY_FUEL');
    assert.equal(parseKoreanDriveCommand('음소거').type, 'MUTE_ON');
    assert.equal(parseKoreanDriveCommand('소리 켜줘').type, 'MUTE_OFF');
    assert.equal(parseKoreanDriveCommand('안내 종료!').type, 'END_DRIVE');
    assert.equal(parseKoreanDriveCommand('날씨 알려줘').type, 'UNKNOWN');
    assert.equal(parseKoreanDriveCommand('   ').type, 'UNKNOWN');
  });

  it('reorders up to 3 waypoints to minimize total Haversine distance', () => {
    const origin = ORIGIN;
    const wpNear = { ...offsetPoint(ORIGIN, 2_000, 0), name: '가까운곳' };
    const wpMid = { ...offsetPoint(ORIGIN, 5_000, 0), name: '중간곳' };
    const wpFar = { ...offsetPoint(ORIGIN, 8_000, 0), name: '먼곳' };
    const dest = offsetPoint(ORIGIN, 10_000, 0);

    // Worst order: far -> near -> mid (huge backtrack)
    const result = optimizeWaypointOrder(origin, dest, [wpFar, wpNear, wpMid]);
    assert.equal(result.changed, true);
    assert.deepEqual(
      result.ordered.map((w) => w.name),
      ['가까운곳', '중간곳', '먼곳'],
    );
    assert.ok(result.savedDistanceM > 8_000);

    // Already optimal order -> changed=false, savedDistanceM=0
    const optimal = optimizeWaypointOrder(origin, dest, [wpNear, wpMid, wpFar]);
    assert.equal(optimal.changed, false);
    assert.equal(optimal.savedDistanceM, 0);
  });

  it('matches Korean choseong, whitespace-stripped, and 1-edit typo queries cleanly', async () => {
    const { extractChoseong, matchesKoreanQuery, rankLocalPlaces } = await import('../src/koreanSearch');
    assert.equal(extractChoseong('판교역 신분당선'), 'ㅍㄱㅇ ㅅㅂㄷㅅ');
    assert.equal(matchesKoreanQuery('판교역 신분당선', 'ㅍㄱㅇ'), true);
    assert.equal(matchesKoreanQuery('동탄9동 시립도담어린이집', 'ㄷㅌ9'), true);
    assert.equal(matchesKoreanQuery('노팅힐 라운지 방배점', '라운지방배'), true);
    assert.equal(matchesKoreanQuery('판교테크노밸리', '판교테크노발리'), true);
    assert.equal(matchesKoreanQuery('강남역', '부산역'), false);

    const ranked = rankLocalPlaces(
      [
        { name: '서울역', address: '용산구 한강대로' },
        { name: '판교역', address: '성남시 분당구' },
        { name: '강남역', address: '강남구 강남대로' },
      ],
      'ㅍㄱㅇ',
    );
    assert.deepEqual(ranked.map((r) => r.name), ['판교역']);
  });

  it('Phase 25: clusters identical LEFT buckets unconditionally into 2-1 majority even when downstream diverges >80m', () => {
    const makeTurnLeft = (
      provider: 'tmap' | 'naver' | 'kakao',
      roadName: string,
      westOffsetM: number,
      durSec: number,
    ): NormalizedRoute => {
      const p0 = ORIGIN;
      const p1 = offsetPoint(ORIGIN, 100, 0);
      const p2 = offsetPoint(ORIGIN, 100, -120);
      const p3 = offsetPoint(ORIGIN, 100 + westOffsetM, -380);
      const polyline = [p0, p1, p2, p3];
      const cum = computeCumulativeDistances(polyline);
      return {
        provider,
        preference: 'RECOMMENDED',
        fetchedAt: 1_000,
        summary: { totalDistanceM: Math.round(cum[3]), totalDurationSec: durSec, tollFareKrw: 0 },
        polyline,
        cumulativeDistancesM: cum,
        steps: [
          {
            index: 0,
            point: p1,
            cumulativeDistanceM: Math.round(cum[1]),
            stepDistanceM: 100,
            stepDurationSec: 20,
            maneuver: 'LEFT',
            rawTypeCode: 12,
            roadName,
            instruction: `${roadName} 좌회전`,
          },
          {
            index: 1,
            point: p3,
            cumulativeDistanceM: Math.round(cum[3]),
            stepDistanceM: Math.round(cum[3] - cum[1]),
            stepDurationSec: durSec - 20,
            maneuver: 'DESTINATION',
            rawTypeCode: 201,
            roadName: '도착지',
            instruction: '도착',
          },
        ],
      };
    };

    const tmap = makeTurnLeft('tmap', '동탄신리천로', 0, 2040);
    const kakao = makeTurnLeft('kakao', '동부대로', 140, 1860); // >80m downstream divergence & different roadName
    const naverStraight = buildStraightThenTurnRoute('naver', 'STRAIGHT', 2040);

    const vote = voteNextTurn({ routes: [tmap, naverStraight, kakao] });
    assert.equal(vote.status, 'MAJORITY');
    assert.equal(vote.bucket, 'LEFT');
    assert.deepEqual(vote.agreeingProviders.sort(), ['kakao', 'tmap']);
    assert.deepEqual(vote.dissentingProviders, ['naver']);
  });

  it('Phase 25: applies TMAP congestion codes, urban vs highway speed thresholds, and weighted merge speed', () => {
    const raw = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [127.1, 37.2] },
          properties: { totalDistance: 4000, totalTime: 400, totalFare: 0, pointType: 'SP' },
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.1, 37.2], [127.105, 37.2]] },
          properties: { distance: 500, time: 58, speed: 31, roadName: '동탄신리천로' }, // urban 31 km/h -> SMOOTH
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.105, 37.2], [127.12, 37.2]] },
          properties: { distance: 1500, time: 135, speed: 40, roadName: '동탄신리천로' }, // urban 40 km/h -> SMOOTH, weighted avg ~38
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.12, 37.2], [127.14, 37.2]] },
          properties: { distance: 2000, time: 232, speed: 31, roadName: '경부고속도로' }, // highway 31 km/h -> SLOW
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.14, 37.2], [127.145, 37.2]] },
          properties: { distance: 500, time: 30, speed: 60, congestion: 4, roadName: '신갈JC' }, // explicit congestion=4 -> CONGESTED
        },
      ],
    };

    const route = normalizeTmapRoute(raw, 'RECOMMENDED', 1_000);
    assert.ok(route.trafficSegments && route.trafficSegments.length === 3);
    assert.equal(route.trafficSegments[0].level, 'SMOOTH');
    assert.equal(route.trafficSegments[0].speedKmh, 38); // (31*500 + 40*1500)/2000 = 37.75 -> 38
    assert.equal(route.trafficSegments[1].level, 'SLOW');
    assert.equal(route.trafficSegments[2].level, 'CONGESTED');
  });

  it('Phase 26: strips generic TMAP roadName placeholders while preserving real road names', () => {
    const raw = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [127.1, 37.2] },
          properties: { totalDistance: 1200, totalTime: 180, totalFare: 0, pointType: 'SP' },
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.1, 37.2], [127.105, 37.2]] },
          properties: { distance: 500, time: 60 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [127.105, 37.2] },
          properties: { turnType: 12, name: '교차로', description: '좌회전', distance: 500, time: 60 },
        },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[127.105, 37.2], [127.11, 37.2]] },
          properties: { distance: 400, time: 50 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [127.11, 37.2] },
          properties: {
            turnType: 13,
            roadName: '이름 없음',
            name: '동탄신리천로',
            description: '우회전',
            distance: 400,
            time: 50,
          },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [127.112, 37.2] },
          properties: { pointType: 'EP', name: '도착지', description: '도착', distance: 200, time: 30 },
        },
      ],
    };

    const route = normalizeTmapRoute(raw, 'RECOMMENDED', 1_000);
    assert.equal(route.steps[0].roadName, '');
    assert.equal(route.steps[1].roadName, '동탄신리천로');
  });
});
