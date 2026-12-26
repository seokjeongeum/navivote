import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextTurnVote, NormalizedRoute } from '@navivote/consensus';
import {
  buildLiveActivityState,
  computeBatteryDrainRatePerHour,
  encodeTrafficBar,
  NaviVoteAudioPrompt,
  NaviVoteBackgroundLocation,
  NaviVoteDevicePower,
  NaviVoteLaneCapture,
  NaviVoteLiveActivity,
  parseLaneObservationJson,
} from '../src/index';

test('Web fallbacks return safe non-throwing defaults', async () => {
  const support = await NaviVoteLiveActivity.isSupported();
  assert.equal(support.supported, false);

  const started = await NaviVoteLiveActivity.startActivity({
    destinationName: '판교역',
    state: {
      statusLabel: '3/3 만장일치',
      primaryManeuver: '좌회전',
      primaryDistanceText: '230m',
      primaryRoadName: '양재대로',
      secondaryHint: '',
      arrivalClockKo: '오전 11:33',
      remainingDistanceText: '7.3km',
      remainingMinutesText: '28분',
      progressRatio: 0.45,
      tmapSummary: '좌회전 230m',
      naverSummary: '좌회전 230m',
      kakaoSummary: '좌회전 230m',
      maneuverCode: 'LEFT',
      laneSummary: '2~3차로 권장',
      highwayHint: '서울톨게이트 1.8km',
      trafficBar: 'S:50|W:35|C:15',
    },
  });
  assert.equal(started.started, false);
  assert.equal(started.activityId, null);

  const caps = await NaviVoteLaneCapture.getCapabilities();
  assert.equal(caps.accessibilityCapture, false);
  assert.equal(caps.replayKitAppGroup, false);

  const latest = await NaviVoteLaneCapture.readLatestIosObservation();
  assert.equal(latest.payloadJson, null);

  const audioSupport = await NaviVoteAudioPrompt.isSupported();
  assert.equal(audioSupport.supported, false);
  assert.equal(audioSupport.supportsDucking, false);
  const spoke = await NaviVoteAudioPrompt.speak({ text: '전방 좌회전입니다.' });
  assert.equal(spoke.spoken, false);
  const stoppedAudio = await NaviVoteAudioPrompt.stop();
  assert.equal(stoppedAudio.stopped, false);

  const bgSupport = await NaviVoteBackgroundLocation.isSupported();
  assert.equal(bgSupport.supported, false);
  assert.equal(bgSupport.backgroundCapable, false);
  const bgStarted = await NaviVoteBackgroundLocation.startTracking({ minIntervalMs: 1000 });
  assert.equal(bgStarted.started, false);
  const bgHandle = await NaviVoteBackgroundLocation.addListener('locationUpdate', () => {});
  await bgHandle.remove();
  const bgStopped = await NaviVoteBackgroundLocation.stopTracking();
  assert.equal(bgStopped.stopped, false);
});

test('buildLiveActivityState formats primary, secondary, maneuverCode, laneSummary, highwayHint, and 3-provider summaries', () => {
  const vote: NextTurnVote = {
    status: 'MAJORITY',
    tieBreakReason: 'NONE',
    winningProvider: 'tmap',
    agreeingProviders: ['tmap', 'kakao'],
    dissentingProviders: ['naver'],
    offlineProviders: [],
    decisionPoint: { lat: 37.46, lng: 127.04 },
    anchorDistanceAheadM: 231,
    maneuver: 'LEFT',
    bucket: 'LEFT',
    distanceToTurnM: 231,
    remainingDistanceM: 7300,
    remainingDurationSec: 1680,
    roadName: '양재대로',
    instruction: '양재대로 방면 좌회전',
    providerVotes: [
      {
        provider: 'tmap',
        maneuver: 'LEFT',
        bucket: 'LEFT',
        distanceToTurnM: 231,
        nextTurnAheadM: 231,
        roadName: '양재대로',
        instruction: '좌회전',
        remainingDurationSec: 1680,
        remainingDistanceM: 7300,
        etaDeltaFromWinnerSec: 0,
        outgoingBearingDeg: 270,
        immediateCorridor: [],
        outgoingCorridor: [],
      },
      {
        provider: 'kakao',
        maneuver: 'LEFT',
        bucket: 'LEFT',
        distanceToTurnM: 235,
        nextTurnAheadM: 235,
        roadName: '양재대로',
        instruction: '좌회전',
        remainingDurationSec: 1700,
        remainingDistanceM: 7400,
        etaDeltaFromWinnerSec: 20,
        outgoingBearingDeg: 272,
        immediateCorridor: [],
        outgoingCorridor: [],
      },
      {
        provider: 'naver',
        maneuver: 'STRAIGHT',
        bucket: 'STRAIGHT',
        distanceToTurnM: 240,
        nextTurnAheadM: 240,
        roadName: '헌릉로',
        instruction: '직진',
        remainingDurationSec: 1740,
        remainingDistanceM: 7600,
        etaDeltaFromWinnerSec: 60,
        outgoingBearingDeg: 0,
        immediateCorridor: [],
        outgoingCorridor: [],
      },
    ],
    clusters: [],
    secondaryTurn: {
      maneuver: 'RIGHT',
      roadName: '방배로',
      distanceAfterPrimaryM: 259,
      totalDistanceAheadM: 490,
    },
    laneVote: {
      status: 'MAJORITY',
      participatingProviders: ['tmap', 'kakao'],
      offlineProviders: ['naver'],
      lanes: [],
      summaryKo: '2·3차로 권장',
    },
    summaryKo: '2/3 다수결 · 양재대로 좌회전',
  };

  const state = buildLiveActivityState({
    vote,
    routes: [],
    remainingDistanceM: 7300,
    remainingDurationSec: 1680,
    progressRatio: 0.62,
    nowMs: new Date(2026, 11, 19, 11, 5, 0).getTime(),
    highwayHint: '서울톨게이트 2.1km',
  });

  assert.equal(state.statusLabel, '2/3 다수결');
  assert.equal(state.primaryManeuver, '좌회전');
  assert.equal(state.maneuverCode, 'LEFT');
  assert.equal(state.laneSummary, '2·3차로 권장');
  assert.equal(state.highwayHint, '서울톨게이트 2.1km');
  assert.equal(state.primaryDistanceText, '231m');
  assert.equal(state.secondaryHint, '다음 우회전 490m');
  assert.equal(state.arrivalClockKo, '오전 11:33');
  assert.equal(state.remainingDistanceText, '7.3km');
  assert.equal(state.remainingMinutesText, '28분');
  assert.equal(state.tmapSummary, '좌회전 231m');
  assert.equal(state.naverSummary, '직진 240m');
  assert.equal(state.kakaoSummary, '좌회전 235m');
});

test('parseLaneObservationJson validates structured Android/iOS payloads safely', () => {
  const valid = parseLaneObservationJson(
    JSON.stringify({
      provider: 'kakao',
      observedAt: 1700000000000,
      source: 'ANDROID_ACCESSIBILITY',
      lanes: [{ arrows: ['LEFT'], recommended: true }],
    }),
  );
  assert.ok(valid);
  assert.equal(valid.provider, 'kakao');
  assert.equal(valid.lanes.length, 1);

  assert.equal(parseLaneObservationJson('{bad json'), null);
  assert.equal(parseLaneObservationJson(JSON.stringify({ provider: 'unknown', lanes: [] })), null);
});

test('NaviVoteDevicePower Web fallback and computeBatteryDrainRatePerHour work cleanly', async () => {
  const power = await NaviVoteDevicePower.getPowerSnapshot();
  assert.equal(power.supported, false);
  assert.equal(power.batteryLevelPct, null);
  assert.equal(power.thermalState, 'unknown');
  assert.ok(power.sampledAt > 0);

  // 8% drop in 30 minutes => 16.0%/h
  assert.equal(computeBatteryDrainRatePerHour(90, 82, 30 * 60_000), 16);
  // Charging (end > start) clamps drain to 0%/h
  assert.equal(computeBatteryDrainRatePerHour(50, 62, 20 * 60_000), 0);
  // Too short (<30s) or invalid percentage => null
  assert.equal(computeBatteryDrainRatePerHour(90, 89, 10_000), null);
  assert.equal(computeBatteryDrainRatePerHour(120, 80, 600_000), null);

  const handle = await NaviVoteDevicePower.addListener('powerStateChanged', () => {});
  await handle.remove();
});

test('encodeTrafficBar merges adjacent spans, caps segment count, sums to 100, and strips 교차로', () => {
  assert.equal(encodeTrafficBar(undefined), '');

  const makeRoute = (segments: NonNullable<NormalizedRoute['trafficSegments']>): NormalizedRoute => ({
    provider: 'tmap',
    preference: 'RECOMMENDED',
    fetchedAt: 1000,
    summary: { totalDistanceM: 10000, totalDurationSec: 1200, tollFareKrw: 0 },
    polyline: [],
    cumulativeDistancesM: [],
    steps: [],
    trafficSegments: segments,
  });

  const bar = encodeTrafficBar(
    makeRoute([
      { startRatio: 0, endRatio: 0.2, level: 'SMOOTH' },
      { startRatio: 0.2, endRatio: 0.41, level: 'SMOOTH' },
      { startRatio: 0.41, endRatio: 0.93, level: 'SLOW' },
      { startRatio: 0.93, endRatio: 1.0, level: 'CONGESTED' },
    ]),
  );
  assert.equal(bar, 'S:41|W:52|C:7');

  // Stress cap with 24 alternating spans -> capped at <= 14 and percentages sum to 100
  const many = Array.from({ length: 24 }, (_, i) => ({
    startRatio: i / 24,
    endRatio: (i + 1) / 24,
    level: (i % 3 === 0 ? 'SMOOTH' : i % 3 === 1 ? 'SLOW' : 'CONGESTED') as
      | 'SMOOTH'
      | 'SLOW'
      | 'CONGESTED',
  }));
  const capped = encodeTrafficBar(makeRoute(many), 14);
  const parts = capped.split('|');
  assert.ok(parts.length <= 14 && parts.length > 0);
  const sum = parts.reduce((acc, p) => acc + Number(p.split(':')[1]), 0);
  assert.equal(sum, 100);

  const voteWithPlaceholder: NextTurnVote = {
    status: 'MAJORITY',
    tieBreakReason: 'NONE',
    winningProvider: 'tmap',
    agreeingProviders: ['tmap', 'kakao'],
    dissentingProviders: ['naver'],
    offlineProviders: [],
    decisionPoint: { lat: 37.2, lng: 127.1 },
    anchorDistanceAheadM: 52,
    maneuver: 'LEFT',
    bucket: 'LEFT',
    distanceToTurnM: 52,
    remainingDistanceM: 15100,
    remainingDurationSec: 1980,
    roadName: '교차로',
    instruction: '좌회전',
    providerVotes: [],
    clusters: [],
    summaryKo: '2/3 다수결',
  };
  const state = buildLiveActivityState({
    vote: voteWithPlaceholder,
    routes: [
      makeRoute([
        { startRatio: 0, endRatio: 0.4, level: 'SMOOTH' },
        { startRatio: 0.4, endRatio: 1.0, level: 'SLOW' },
      ]),
    ],
    remainingDistanceM: 15100,
    remainingDurationSec: 1980,
    progressRatio: 0.003,
  });
  assert.equal(state.primaryRoadName, '');
  assert.equal(state.trafficBar, 'S:40|W:60');
});
