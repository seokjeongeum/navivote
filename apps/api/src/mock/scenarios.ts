import {
  bearingDeg,
  computeCumulativeDistances,
  haversineDistanceM,
  snapPointToPolyline,
  type LatLng,
  type ManeuverType,
  type NearbyPoiCategory,
  type NormalizedRoute,
  type NormalizedStep,
  type PlaceCandidate,
  type ProviderError,
  type ProviderId,
  type ProviderLaneObservation,
  type RoutePreference,
  type SafetyAlertItem,
  type TrafficSegment,
  type WaypointInput,
} from '@navivote/consensus';

export interface MockScenarioMeta {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  originName: string;
  destinationName: string;
  origin: LatLng;
  destination: LatLng;
}

export const MOCK_PLACES: PlaceCandidate[] = [
  {
    id: 'mock:gangnam',
    name: '강남역 2호선',
    address: '서울 강남구 강남대로 396',
    roadAddress: '서울 강남구 강남대로 396',
    category: '지하철역',
    location: { lat: 37.49795, lng: 127.02763 },
    source: 'mock',
  },
  {
    id: 'mock:pangyo',
    name: '판교역 신분당선',
    address: '경기 성남시 분당구 판교역로 160',
    roadAddress: '경기 성남시 분당구 판교역로 160',
    category: '지하철역',
    location: { lat: 37.39476, lng: 127.11121 },
    source: 'mock',
  },
  {
    id: 'mock:seoul-station',
    name: '서울역 KTX',
    address: '서울 용산구 한강대로 405',
    roadAddress: '서울 용산구 한강대로 405',
    category: '기차역',
    location: { lat: 37.55468, lng: 126.9706 },
    source: 'mock',
  },
  {
    id: 'mock:jamsil',
    name: '잠실역 롯데월드타워',
    address: '서울 송파구 올림픽로 300',
    roadAddress: '서울 송파구 올림픽로 300',
    category: '랜드마크',
    location: { lat: 37.51326, lng: 127.10013 },
    source: 'mock',
  },
  {
    id: 'mock:yeouido-ifc',
    name: '여의도 IFC몰',
    address: '서울 영등포구 국제금융로 10',
    roadAddress: '서울 영등포구 국제금융로 10',
    category: '쇼핑몰',
    location: { lat: 37.52516, lng: 126.9255 },
    source: 'mock',
  },
  {
    id: 'mock:incheon-t2',
    name: '인천국제공항 제2여객터미널',
    address: '인천 중구 제2터미널대로 446',
    roadAddress: '인천 중구 제2터미널대로 446',
    category: '공항',
    location: { lat: 37.46825, lng: 126.43375 },
    source: 'mock',
  },
  {
    id: 'mock:seongnam-hall',
    name: '성남시청',
    address: '경기 성남시 중원구 성남대로 997',
    roadAddress: '경기 성남시 중원구 성남대로 997',
    category: '공공기관',
    location: { lat: 37.42014, lng: 127.1266 },
    source: 'mock',
  },
  {
    id: 'mock:gwanghwamun',
    name: '광화문광장',
    address: '서울 종로구 세종대로 172',
    roadAddress: '서울 종로구 세종대로 172',
    category: '관광명소',
    location: { lat: 37.57242, lng: 126.9769 },
    source: 'mock',
  },
  {
    id: 'mock:dodam-daycare',
    name: '시립도담어린이집 (동탄9동)',
    address: '경기 화성시 동탄구 동탄신리천로4길 48',
    roadAddress: '경기 화성시 동탄구 동탄신리천로4길 48',
    category: '어린이집',
    location: { lat: 37.174961, lng: 127.133409 },
    source: 'mock',
  },
  {
    id: 'mock:hwaseong-shindong-ms',
    name: '화성신동중학교',
    address: '경기 화성시 동탄구 동탄신동1길 25',
    roadAddress: '경기 화성시 동탄구 동탄신동1길 25',
    category: '학교',
    location: { lat: 37.17452, lng: 127.13147 },
    source: 'mock',
  },
  {
    id: 'mock:nottinghill-bangbae',
    name: '노팅힐 라운지 방배점',
    address: '서울 서초구 동작대로 148',
    roadAddress: '서울 서초구 동작대로 148',
    category: '카페/라운지',
    location: { lat: 37.4852, lng: 126.9818 },
    source: 'mock',
  },
];

const MOCK_REGIONS: Array<{ label: string; location: LatLng }> = [
  { label: '화성시 동탄구 동탄9동', location: { lat: 37.174961, lng: 127.133409 } },
  { label: '서초구 양재2동', location: { lat: 37.4628, lng: 127.0392 } },
  { label: '서초구 내곡동', location: { lat: 37.4565, lng: 127.0568 } },
  { label: '서초구 방배2동', location: { lat: 37.4852, lng: 126.9818 } },
  { label: '성남시 분당구 판교동', location: { lat: 37.39476, lng: 127.11121 } },
  { label: '성남시 중원구 성남동', location: { lat: 37.42014, lng: 127.1266 } },
  { label: '강남구 역삼1동', location: { lat: 37.49795, lng: 127.02763 } },
  { label: '송파구 잠실6동', location: { lat: 37.51326, lng: 127.10013 } },
  { label: '영등포구 여의동', location: { lat: 37.52516, lng: 126.9255 } },
  { label: '용산구 남영동', location: { lat: 37.55468, lng: 126.9706 } },
  { label: '종로구 사직동', location: { lat: 37.57242, lng: 126.9769 } },
  { label: '인천 중구 운서동', location: { lat: 37.46825, lng: 126.43375 } },
];

export const MOCK_SCENARIOS: MockScenarioMeta[] = [
  {
    id: 'dongtan-bangbae',
    title: '동탄9동 → 노팅힐 라운지 방배점',
    subtitle: '실주행 재현 · 청계산지하차도 필터 · 다다음 TBT · 3사 차로 투표',
    badge: '실주행 재현',
    originName: '서초구 양재2동 (청계산지하차도)',
    destinationName: '노팅힐 라운지 방배점',
    origin: { lat: 37.4596, lng: 127.0414 },
    destination: { lat: 37.4852, lng: 126.9818 },
  },
  {
    id: 'dongtan-pangyo',
    title: '동탄9동 → 판교역',
    subtitle: '실기기 테스트 기준 경로 · 2-1 다수결 (용인서울 vs 경부)',
    badge: '동탄 기준',
    originName: '동탄9동 (시립도담)',
    destinationName: '판교역',
    origin: { lat: 37.174961, lng: 127.133409 },
    destination: { lat: 37.39476, lng: 127.11121 },
  },
  {
    id: 'gangnam-pangyo',
    title: '강남역 → 판교역',
    subtitle: '2-1 다수결 분기 (카카오 ETA 더 빠름)',
    badge: '2:1 다수결',
    originName: '강남역',
    destinationName: '판교역',
    origin: { lat: 37.49795, lng: 127.02763 },
    destination: { lat: 37.39476, lng: 127.11121 },
  },
  {
    id: 'seoul-jamsil',
    title: '서울역 → 잠실역',
    subtitle: '1-1-1 의견 분열 + 연속성 바이어스 검증',
    badge: '1:1:1 동률',
    originName: '서울역',
    destinationName: '잠실역',
    origin: { lat: 37.55468, lng: 126.9706 },
    destination: { lat: 37.51326, lng: 127.10013 },
  },
  {
    id: 'yeouido-icn',
    title: '여의도 IFC → 인천공항 T2',
    subtitle: '1사 타임아웃 장애 시 2사 폴백 검증',
    badge: '장애 폴백',
    originName: '여의도 IFC',
    destinationName: '인천공항 T2',
    origin: { lat: 37.52516, lng: 126.9255 },
    destination: { lat: 37.46825, lng: 126.43375 },
  },
];

/** Local flat offset helper (meters) for deterministic realistic urban geometry. */
function offsetLatLng(base: LatLng, northM: number, eastM: number): LatLng {
  const latDeg = northM / 111_320;
  const lngDeg = eastM / (111_320 * Math.cos((base.lat * Math.PI) / 180));
  return {
    lat: Number((base.lat + latDeg).toFixed(6)),
    lng: Number((base.lng + lngDeg).toFixed(6)),
  };
}

function buildRoute(
  provider: ProviderId,
  preference: RoutePreference,
  polyline: LatLng[],
  stepDefs: Array<{
    vertexIdx: number;
    maneuver: ManeuverType;
    roadName: string;
    instruction: string;
    rawTypeCode?: number;
  }>,
  durationSec: number,
  tollFareKrw: number,
  fetchedAt: number,
  extra?: {
    trafficSegments?: TrafficSegment[];
    mockLaneObservation?: ProviderLaneObservation;
  },
): NormalizedRoute {
  const cumulativeDistancesM = computeCumulativeDistances(polyline);
  const totalDistanceM = Math.round(cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? 0);
  const adjustedDuration =
    preference === 'FASTEST'
      ? Math.max(60, Math.round(durationSec * 0.92))
      : preference === 'TOLL_FREE'
        ? Math.round(durationSec * 1.12)
        : preference === 'HIGHWAY_FIRST'
          ? Math.max(60, Math.round(durationSec * 0.95))
          : durationSec;
  const adjustedToll =
    preference === 'TOLL_FREE'
      ? 0
      : preference === 'HIGHWAY_FIRST'
        ? Math.max(1200, tollFareKrw)
        : tollFareKrw;

  let prevCum = 0;
  const steps: NormalizedStep[] = stepDefs.map((def, idx) => {
    const vIdx = Math.max(0, Math.min(polyline.length - 1, def.vertexIdx));
    const cumM = Math.round(cumulativeDistancesM[vIdx] ?? 0);
    const stepDist = Math.max(0, cumM - prevCum);
    prevCum = cumM;
    const ratio = totalDistanceM > 0 ? stepDist / totalDistanceM : 0;
    return {
      index: idx,
      point: polyline[vIdx],
      cumulativeDistanceM: cumM,
      stepDistanceM: stepDist,
      stepDurationSec: Math.round(adjustedDuration * ratio),
      maneuver: def.maneuver,
      rawTypeCode: def.rawTypeCode ?? 0,
      roadName: def.roadName,
      instruction: def.instruction,
    };
  });

  const defaultTraffic: TrafficSegment[] = extra?.trafficSegments ?? [
    { startRatio: 0, endRatio: 0.28, level: 'SMOOTH', speedKmh: 58 },
    { startRatio: 0.28, endRatio: 0.56, level: 'SLOW', speedKmh: 31 },
    { startRatio: 0.56, endRatio: 0.78, level: 'SMOOTH', speedKmh: 62 },
    { startRatio: 0.78, endRatio: 0.92, level: 'CONGESTED', speedKmh: 14 },
    { startRatio: 0.92, endRatio: 1, level: 'SLOW', speedKmh: 28 },
  ];

  return {
    provider,
    preference,
    fetchedAt,
    summary: {
      totalDistanceM,
      totalDurationSec: adjustedDuration,
      tollFareKrw: adjustedToll,
    },
    polyline,
    cumulativeDistancesM,
    steps,
    trafficSegments: defaultTraffic,
    mockLaneObservation: extra?.mockLaneObservation,
  };
}

/**
 * Real-drive regression scenario modeled on the 11:02 AM 서초구 양재2동 (청계산 지하차도 -> 양재대로/선암IC 좌회전)
 * screenshots toward 노팅힐 라운지 방배점:
 * - Kakao emits a 45m straight-through '청계산 지하차도' guide before the real 444m LEFT junction.
 * - All 3 providers agree on 444m LEFT (양재대로/선암IC) + secondary turn + 7-lane bar (lanes 2-4 recommended).
 */
function buildDongtanBangbaeRoutes(
  preference: RoutePreference,
  fetchedAt: number,
): NormalizedRoute[] {
  const origin = MOCK_SCENARIOS[0].origin;
  const dest = MOCK_SCENARIOS[0].destination;
  const underpass = offsetLatLng(origin, 45, 0); // 청계산 지하차도 입구
  const leftTurn = offsetLatLng(origin, 444, 0); // 양재대로/선암IC 좌회전
  const secondTurn = offsetLatLng(leftTurn, 0, -459); // 매헌지하차도/선암IC 다음 안내
  const mid = { lat: 37.4725, lng: 127.011 };

  const make7LaneObs = (
    provider: ProviderId,
    recommendedIndices: number[],
  ): ProviderLaneObservation => ({
    provider,
    observedAt: fetchedAt,
    distanceM: 444,
    source: 'MOCK_FIXTURE',
    lanes: [
      { arrows: ['UTURN'], recommended: recommendedIndices.includes(0) },
      { arrows: ['LEFT'], recommended: recommendedIndices.includes(1) },
      { arrows: ['LEFT'], recommended: recommendedIndices.includes(2) },
      { arrows: ['LEFT'], recommended: recommendedIndices.includes(3) },
      { arrows: ['STRAIGHT'], recommended: recommendedIndices.includes(4) },
      { arrows: ['RIGHT'], recommended: recommendedIndices.includes(5) },
      { arrows: ['RIGHT'], recommended: recommendedIndices.includes(6) },
    ],
  });

  const bangbaeTraffic: TrafficSegment[] = [
    { startRatio: 0, endRatio: 0.16, level: 'CONGESTED', speedKmh: 12 },
    { startRatio: 0.16, endRatio: 0.45, level: 'SLOW', speedKmh: 28 },
    { startRatio: 0.45, endRatio: 0.82, level: 'SMOOTH', speedKmh: 55 },
    { startRatio: 0.82, endRatio: 0.94, level: 'CONGESTED', speedKmh: 15 },
    { startRatio: 0.94, endRatio: 1, level: 'SMOOTH', speedKmh: 42 },
  ];

  return [
    buildRoute(
      'tmap',
      preference,
      [origin, underpass, leftTurn, secondTurn, mid, dest],
      [
        { vertexIdx: 2, maneuver: 'LEFT', roadName: '선암IC', instruction: '선암IC 양재대로 방면 좌회전' },
        { vertexIdx: 3, maneuver: 'SLIGHT_RIGHT', roadName: '양재대로', instruction: '양재대로 사당 방면 오른쪽 방향' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '노팅힐 라운지 방배점', instruction: '노팅힐 라운지 방배점 도착' },
      ],
      1800,
      0,
      fetchedAt,
      {
        trafficSegments: bangbaeTraffic,
        mockLaneObservation: make7LaneObs('tmap', [1, 2, 3]),
      },
    ),
    buildRoute(
      'naver',
      preference,
      [
        origin,
        offsetLatLng(underpass, 2, 2),
        offsetLatLng(leftTurn, 2, 2),
        offsetLatLng(secondTurn, 3, -3),
        mid,
        dest,
      ],
      [
        { vertexIdx: 2, maneuver: 'LEFT', roadName: '양재대로 방면', instruction: '양재대로 방면 좌회전' },
        { vertexIdx: 3, maneuver: 'SLIGHT_RIGHT', roadName: '동작대로', instruction: '동작대로 방면 오른쪽 방향' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '노팅힐 라운지 방배점', instruction: '목적지 도착' },
      ],
      1800,
      0,
      fetchedAt,
      {
        trafficSegments: bangbaeTraffic,
        mockLaneObservation: make7LaneObs('naver', [1, 2, 3]),
      },
    ),
    buildRoute(
      'kakao',
      preference,
      [
        origin,
        underpass,
        offsetLatLng(leftTurn, -2, -2),
        offsetLatLng(secondTurn, -2, 2),
        mid,
        dest,
      ],
      [
        { vertexIdx: 1, maneuver: 'OTHER', roadName: '청계산 지하차도', instruction: '청계산 지하차도 진입' },
        { vertexIdx: 2, maneuver: 'LEFT', roadName: '양재대로', instruction: '양재대로 방면 좌회전' },
        { vertexIdx: 3, maneuver: 'SLIGHT_RIGHT', roadName: '양재대로', instruction: '분기점 오른쪽 방향' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '노팅힐 라운지 방배점', instruction: '노팅힐 라운지 방배점 도착' },
      ],
      1780,
      0,
      fetchedAt,
      {
        trafficSegments: bangbaeTraffic,
        mockLaneObservation: make7LaneObs('kakao', [1, 2, 3]),
      },
    ),
  ];
}

function buildDongtanPangyoRoutes(
  preference: RoutePreference,
  fetchedAt: number,
): NormalizedRoute[] {
  const origin = MOCK_SCENARIOS[1].origin;
  const dest = MOCK_SCENARIOS[1].destination;
  const exitShindong = offsetLatLng(origin, 520, -140);
  const split = offsetLatLng(origin, 1100, -320);

  const tmapLine = [
    origin,
    exitShindong,
    split,
    { lat: 37.218, lng: 127.112 },
    { lat: 37.285, lng: 127.095 },
    { lat: 37.352, lng: 127.098 },
    dest,
  ];
  const naverLine = [
    origin,
    offsetLatLng(exitShindong, 6, -6),
    offsetLatLng(split, 5, -8),
    { lat: 37.2185, lng: 127.1125 },
    { lat: 37.2855, lng: 127.0955 },
    { lat: 37.3524, lng: 127.0984 },
    dest,
  ];
  const kakaoLine = [
    origin,
    offsetLatLng(exitShindong, -4, 4),
    split,
    offsetLatLng(split, 420, -480),
    { lat: 37.232, lng: 127.072 },
    { lat: 37.326, lng: 127.078 },
    dest,
  ];

  return [
    buildRoute(
      'tmap',
      preference,
      tmapLine,
      [
        { vertexIdx: 1, maneuver: 'STRAIGHT', roadName: '동탄신리천로', instruction: '동탄신리천로 방면 직진' },
        { vertexIdx: 2, maneuver: 'HIGHWAY_ENTER', roadName: '경부고속도로', instruction: '기흥동탄IC 방면 경부고속도로 진입' },
        { vertexIdx: 3, maneuver: 'STRAIGHT', roadName: '경부고속도로', instruction: '기흥휴게소 방면 직진' },
        { vertexIdx: 4, maneuver: 'STRAIGHT', roadName: '경부고속도로', instruction: '서울톨게이트 통과' },
        { vertexIdx: 5, maneuver: 'HIGHWAY_EXIT', roadName: '판교IC', instruction: '판교IC 출구 진출' },
        { vertexIdx: 6, maneuver: 'DESTINATION', roadName: '판교역', instruction: '판교역 신분당선 도착' },
      ],
      2220,
      1400,
      fetchedAt,
    ),
    buildRoute(
      'naver',
      preference,
      naverLine,
      [
        { vertexIdx: 2, maneuver: 'HIGHWAY_ENTER', roadName: '경부고속도로', instruction: '기흥동탄IC 방면 경부고속도로 진입' },
        { vertexIdx: 3, maneuver: 'STRAIGHT', roadName: '경부고속도로', instruction: '기흥휴게소 지나 직진' },
        { vertexIdx: 4, maneuver: 'STRAIGHT', roadName: '경부고속도로', instruction: '서울톨게이트 통과' },
        { vertexIdx: 5, maneuver: 'HIGHWAY_EXIT', roadName: '판교IC', instruction: '판교IC 오른쪽 출구' },
        { vertexIdx: 6, maneuver: 'DESTINATION', roadName: '판교역', instruction: '판교역 도착' },
      ],
      2280,
      1400,
      fetchedAt,
    ),
    buildRoute(
      'kakao',
      preference,
      kakaoLine,
      [
        { vertexIdx: 2, maneuver: 'LEFT', roadName: '용인서울고속도로', instruction: '용인서울고속도로 방면 좌회전' },
        { vertexIdx: 4, maneuver: 'STRAIGHT', roadName: '용인서울고속도로', instruction: '서수지톨게이트 통과' },
        { vertexIdx: 5, maneuver: 'HIGHWAY_EXIT', roadName: '서판교IC', instruction: '서판교IC 출구 진출' },
        { vertexIdx: 6, maneuver: 'DESTINATION', roadName: '판교역', instruction: '판교역 도착' },
      ],
      2040, // -180s faster -> highlights dissenter ETA delta
      1200,
      fetchedAt,
    ),
  ];
}

function buildGangnamPangyoRoutes(
  preference: RoutePreference,
  fetchedAt: number,
): NormalizedRoute[] {
  const origin = MOCK_SCENARIOS[2].origin;
  const dest = MOCK_SCENARIOS[2].destination;
  const p1 = offsetLatLng(origin, -350, 120); // 강남대로 남하 후 양재역 방향
  const split = offsetLatLng(origin, -750, 260); // 양재IC 분기점

  // TMAP & Naver share 경부고속도로 right/south-east corridor -> 2-1 MAJORITY
  const tmapLine = [
    origin,
    p1,
    split,
    offsetLatLng(split, -380, 320),
    offsetLatLng(split, -900, 620),
    { lat: 37.4495, lng: 127.0582 },
    { lat: 37.4201, lng: 127.0875 },
    dest,
  ];
  const naverLine = [
    origin,
    offsetLatLng(p1, 5, 8),
    offsetLatLng(split, 4, 10),
    offsetLatLng(split, -372, 330),
    offsetLatLng(split, -892, 632),
    { lat: 37.4493, lng: 127.0586 },
    { lat: 37.4204, lng: 127.0879 },
    dest,
  ];
  // Kakao dissents via 분당내곡간 (faster ETA so dissenter ETA delta highlights on HUD)
  const kakaoLine = [
    origin,
    offsetLatLng(p1, -4, -6),
    split,
    offsetLatLng(split, -420, -200),
    offsetLatLng(split, -920, -260),
    { lat: 37.4425, lng: 127.0398 },
    { lat: 37.4128, lng: 127.0825 },
    dest,
  ];

  return [
    buildRoute(
      'tmap',
      preference,
      tmapLine,
      [
        { vertexIdx: 1, maneuver: 'STRAIGHT', roadName: '강남대로', instruction: '강남대로를 따라 직진' },
        { vertexIdx: 2, maneuver: 'HIGHWAY_ENTER', roadName: '경부고속도로', instruction: '양재IC 방면 경부고속도로 진입' },
        { vertexIdx: 5, maneuver: 'HIGHWAY_EXIT', roadName: '판교IC', instruction: '판교IC 출구로 진출' },
        { vertexIdx: 7, maneuver: 'DESTINATION', roadName: '판교역', instruction: '판교역 신분당선 도착' },
      ],
      1680,
      1000,
      fetchedAt,
    ),
    buildRoute(
      'naver',
      preference,
      naverLine,
      [
        { vertexIdx: 2, maneuver: 'HIGHWAY_ENTER', roadName: '경부고속도로', instruction: '경부고속도로 부산 방면 진입' },
        { vertexIdx: 5, maneuver: 'HIGHWAY_EXIT', roadName: '판교IC', instruction: '판교IC 방면 오른쪽 출구' },
        { vertexIdx: 7, maneuver: 'DESTINATION', roadName: '판교역', instruction: '목적지 판교역 도착' },
      ],
      1710,
      1000,
      fetchedAt,
    ),
    buildRoute(
      'kakao',
      preference,
      kakaoLine,
      [
        { vertexIdx: 2, maneuver: 'LEFT', roadName: '분당내곡간도시고속화도로', instruction: '양재대로 좌회전 후 분당내곡간 진입' },
        { vertexIdx: 5, maneuver: 'SLIGHT_RIGHT', roadName: '판교역로', instruction: '판교역로 방면 오른쪽 도로' },
        { vertexIdx: 7, maneuver: 'DESTINATION', roadName: '판교역', instruction: '판교역 도착' },
      ],
      1540, // -140s faster than TMAP winner -> tests strict unweighted 2-1 majority + ETA delta UI
      0,
      fetchedAt,
    ),
  ];
}

function buildSeoulJamsilRoutes(
  preference: RoutePreference,
  fetchedAt: number,
): NormalizedRoute[] {
  const origin = MOCK_SCENARIOS[3].origin;
  const dest = MOCK_SCENARIOS[3].destination;
  const junc = offsetLatLng(origin, 0, 480); // 서울역 교차 분기점

  // 1-1-1 3-way split right after +480m
  const tmapLine = [
    origin,
    junc,
    offsetLatLng(junc, 280, 120),
    offsetLatLng(junc, 620, 480),
    { lat: 37.548, lng: 127.032 },
    dest,
  ];
  const naverLine = [
    origin,
    junc,
    offsetLatLng(junc, 0, 420),
    offsetLatLng(junc, 0, 950),
    { lat: 37.531, lng: 127.041 },
    dest,
  ];
  const kakaoLine = [
    origin,
    junc,
    offsetLatLng(junc, -300, 120),
    offsetLatLng(junc, -620, 520),
    { lat: 37.515, lng: 127.045 },
    dest,
  ];

  return [
    buildRoute(
      'tmap',
      preference,
      tmapLine,
      [
        { vertexIdx: 1, maneuver: 'LEFT', roadName: '을지로', instruction: '을지로 방면 좌회전 (강변북로 우회)' },
        { vertexIdx: 3, maneuver: 'RIGHT', roadName: '강변북로', instruction: '강변북로 잠실 방면 진입' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '잠실역', instruction: '잠실역 롯데월드타워 도착' },
      ],
      2010,
      0,
      fetchedAt,
    ),
    buildRoute(
      'naver',
      preference,
      naverLine,
      [
        { vertexIdx: 1, maneuver: 'STRAIGHT', roadName: '퇴계로', instruction: '퇴계로 방면 직진' },
        { vertexIdx: 3, maneuver: 'SLIGHT_RIGHT', roadName: '올림픽대로', instruction: '올림픽대로 잠실 방면 진입' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '잠실역', instruction: '잠실역 도착' },
      ],
      1890, // fastest ETA -> wins 1-1-1 without continuity hysteresis
      0,
      fetchedAt,
    ),
    buildRoute(
      'kakao',
      preference,
      kakaoLine,
      [
        { vertexIdx: 1, maneuver: 'RIGHT', roadName: '반포대로', instruction: '한강대로 우회전 (올림픽대로 진입)' },
        { vertexIdx: 3, maneuver: 'LEFT', roadName: '테헤란로', instruction: '테헤란로 잠실 방면 좌회전' },
        { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '잠실역', instruction: '잠실역 도착' },
      ],
      1950,
      0,
      fetchedAt,
    ),
  ];
}

function buildYeouidoIcnRoutes(
  preference: RoutePreference,
  fetchedAt: number,
): { routes: NormalizedRoute[]; defaultOutage: ProviderError[] } {
  const origin = MOCK_SCENARIOS[4].origin;
  const dest = MOCK_SCENARIOS[4].destination;
  const junc = offsetLatLng(origin, 420, -180);

  const tmapLine = [
    origin,
    junc,
    offsetLatLng(junc, 280, -400),
    { lat: 37.541, lng: 126.78 },
    { lat: 37.508, lng: 126.58 },
    dest,
  ];
  const naverLine = [
    origin,
    offsetLatLng(junc, 5, -5),
    offsetLatLng(junc, 275, -395),
    { lat: 37.54, lng: 126.779 },
    { lat: 37.509, lng: 126.582 },
    dest,
  ];

  return {
    routes: [
      buildRoute(
        'tmap',
        preference,
        tmapLine,
        [
          { vertexIdx: 1, maneuver: 'HIGHWAY_ENTER', roadName: '인천국제공항고속도로', instruction: '올림픽대로에서 인천공항고속도로 진입' },
          { vertexIdx: 3, maneuver: 'STRAIGHT', roadName: '인천국제공항고속도로', instruction: '영종대교 방면 직진' },
          { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '인천공항 T2', instruction: '제2여객터미널 도착' },
        ],
        3180,
        6600,
        fetchedAt,
      ),
      buildRoute(
        'naver',
        preference,
        naverLine,
        [
          { vertexIdx: 1, maneuver: 'HIGHWAY_ENTER', roadName: '인천국제공항고속도로', instruction: '인천국제공항고속도로 진입' },
          { vertexIdx: 5, maneuver: 'DESTINATION', roadName: '인천공항 T2', instruction: '인천국제공항 T2 도착' },
        ],
        3240,
        6600,
        fetchedAt,
      ),
    ],
    defaultOutage: [
      {
        provider: 'kakao',
        code: 'TIMEOUT',
        message: 'KAKAO 응답 시간 초과 (4000ms 시뮬레이션 장애)',
      },
    ],
  };
}

function buildGenericMockRoutes(
  origin: LatLng,
  destination: LatLng,
  preference: RoutePreference,
  fetchedAt: number,
): NormalizedRoute[] {
  const distM = Math.max(800, haversineDistanceM(origin, destination));
  const mid = {
    lat: (origin.lat + destination.lat) / 2,
    lng: (origin.lng + destination.lng) / 2,
  };
  const dLat = destination.lat - origin.lat;
  const dLng = destination.lng - origin.lng;
  const len = Math.hypot(dLat, dLng) || 1;
  const perpLat = (-dLng / len) * 0.0025;
  const perpLng = (dLat / len) * 0.0025;
  const baseEta = Math.round(distM / 11);

  const shared = offsetLatLng(origin, (destination.lat - origin.lat) * 111_320 * 0.25, (destination.lng - origin.lng) * 88_000 * 0.25);

  return [
    buildRoute(
      'tmap',
      preference,
      [origin, shared, mid, destination],
      [
        { vertexIdx: 1, maneuver: 'STRAIGHT', roadName: '주요간선도로', instruction: '추천 경로 직진' },
        { vertexIdx: 3, maneuver: 'DESTINATION', roadName: '목적지', instruction: '목적지 도착' },
      ],
      baseEta,
      0,
      fetchedAt,
    ),
    buildRoute(
      'naver',
      preference,
      [origin, shared, { lat: mid.lat + perpLat * 0.1, lng: mid.lng + perpLng * 0.1 }, destination],
      [
        { vertexIdx: 1, maneuver: 'STRAIGHT', roadName: '주요간선도로', instruction: '추천 경로 유지' },
        { vertexIdx: 3, maneuver: 'DESTINATION', roadName: '목적지', instruction: '목적지 도착' },
      ],
      baseEta + 25,
      0,
      fetchedAt,
    ),
    buildRoute(
      'kakao',
      preference,
      [origin, shared, { lat: mid.lat + perpLat * 2.2, lng: mid.lng + perpLng * 2.2 }, destination],
      [
        { vertexIdx: 1, maneuver: 'RIGHT', roadName: '우회도로', instruction: '우회도로 방면 우회전' },
        { vertexIdx: 3, maneuver: 'DESTINATION', roadName: '목적지', instruction: '목적지 도착' },
      ],
      Math.max(90, baseEta - 45),
      0,
      fetchedAt,
    ),
  ];
}

/** Forces a 3-way divergence right ahead of the caller's current origin for simulator testing. */
function applyForcedTie(
  routes: NormalizedRoute[],
  origin: LatLng,
  destination: LatLng,
): NormalizedRoute[] {
  const headingRad =
    routes[0]?.polyline.length >= 2
      ? (bearingDeg(origin, routes[0].polyline[routes[0].polyline.length - 1]) * Math.PI) / 180
      : 0;
  const fwdN = Math.cos(headingRad);
  const fwdE = Math.sin(headingRad);
  const rightN = -fwdE;
  const rightE = fwdN;

  const branchSpecs: Record<
    ProviderId,
    { side: number; maneuver: ManeuverType; roadName: string; instruction: string; etaOffset: number }
  > = {
    tmap: {
      side: 1,
      maneuver: 'RIGHT',
      roadName: '우측 우회로 (강제 동률)',
      instruction: '오른쪽 도로로 우회전',
      etaOffset: 60,
    },
    naver: {
      side: 0,
      maneuver: 'STRAIGHT',
      roadName: '중앙 직진로 (강제 동률)',
      instruction: '현재 도로로 계속 직진',
      etaOffset: 0,
    },
    kakao: {
      side: -1,
      maneuver: 'LEFT',
      roadName: '좌측 우회로 (강제 동률)',
      instruction: '왼쪽 도로로 좌회전',
      etaOffset: 30,
    },
  };

  return routes.map((route) => {
    const spec = branchSpecs[route.provider];
    const snap = snapPointToPolyline(origin, route.polyline, route.cumulativeDistancesM, route.summary.totalDurationSec);
    const startPt = snap.lateralDistanceM < 120 ? origin : route.polyline[0];
    const junc = offsetLatLng(startPt, fwdN * 240, fwdE * 240);
    const b1 = offsetLatLng(junc, fwdN * 220 + rightN * spec.side * 220, fwdE * 220 + rightE * spec.side * 220);
    const b2 = offsetLatLng(junc, fwdN * 520 + rightN * spec.side * 380, fwdE * 520 + rightE * spec.side * 380);
    return buildRoute(
      route.provider,
      route.preference,
      [startPt, junc, b1, b2, destination],
      [
        { vertexIdx: 1, maneuver: spec.maneuver, roadName: spec.roadName, instruction: spec.instruction },
        { vertexIdx: 4, maneuver: 'DESTINATION', roadName: '목적지', instruction: '목적지 도착' },
      ],
      Math.max(120, Math.round(route.summary.totalDurationSec) + spec.etaOffset),
      route.summary.tollFareKrw,
      route.fetchedAt,
    );
  });
}

function applyWaypointsToMockRoutes(
  routes: NormalizedRoute[],
  waypoints: WaypointInput[],
): NormalizedRoute[] {
  if (!waypoints.length) return routes;
  return routes.map((route) => {
    const dest = route.polyline[route.polyline.length - 1];
    const baseWithoutDest = route.polyline.slice(0, -1);
    const updatedPolyline: LatLng[] = [
      ...baseWithoutDest,
      ...waypoints.map((w) => ({ lat: w.lat, lng: w.lng })),
      dest,
    ];
    const cumulativeDistancesM = computeCumulativeDistances(updatedPolyline);
    const oldTotalM = Math.max(1, route.summary.totalDistanceM);
    const newTotalM = Math.round(cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? oldTotalM);
    const ratio = Math.max(1, newTotalM / oldTotalM);
    const newDurationSec = Math.round(route.summary.totalDurationSec * ratio + waypoints.length * 45);

    const nonDestSteps = route.steps.filter((s) => s.maneuver !== 'DESTINATION');
    const wpSteps: NormalizedStep[] = waypoints.map((wp, i) => {
      const vIdx = baseWithoutDest.length + i;
      const cumM = Math.round(cumulativeDistancesM[vIdx] ?? newTotalM);
      const prevCumM =
        i === 0
          ? nonDestSteps[nonDestSteps.length - 1]?.cumulativeDistanceM ?? 0
          : Math.round(cumulativeDistancesM[vIdx - 1] ?? 0);
      const stepDist = Math.max(0, cumM - prevCumM);
      return {
        index: nonDestSteps.length + i,
        point: { lat: wp.lat, lng: wp.lng },
        cumulativeDistanceM: cumM,
        stepDistanceM: stepDist,
        stepDurationSec: Math.max(30, Math.round(stepDist / 11)),
        maneuver: 'STRAIGHT',
        rawTypeCode: 0,
        roadName: wp.name || `경유지 ${i + 1}`,
        instruction: `${wp.name || `경유지 ${i + 1}`} 경유`,
      };
    });

    const lastPrevCum =
      wpSteps[wpSteps.length - 1]?.cumulativeDistanceM ??
      nonDestSteps[nonDestSteps.length - 1]?.cumulativeDistanceM ??
      0;
    const origDest = route.steps.find((s) => s.maneuver === 'DESTINATION');
    const destStep: NormalizedStep = {
      index: nonDestSteps.length + wpSteps.length,
      point: dest,
      cumulativeDistanceM: newTotalM,
      stepDistanceM: Math.max(0, newTotalM - lastPrevCum),
      stepDurationSec: Math.max(15, Math.round(Math.max(0, newTotalM - lastPrevCum) / 11)),
      maneuver: 'DESTINATION',
      rawTypeCode: 201,
      roadName: origDest?.roadName || '목적지',
      instruction: origDest?.instruction || '목적지 도착',
    };

    return {
      ...route,
      summary: {
        ...route.summary,
        totalDistanceM: newTotalM,
        totalDurationSec: newDurationSec,
      },
      polyline: updatedPolyline,
      cumulativeDistancesM,
      steps: [...nonDestSteps, ...wpSteps, destStep],
    };
  });
}

export function resolveMockScenario(params: {
  origin: LatLng;
  destination: LatLng;
  waypoints?: WaypointInput[];
  preference: RoutePreference;
  scenarioId?: string;
  forceOutage?: ProviderId[];
  forceTie?: boolean;
  fetchedAt?: number;
}): {
  scenarioId: string;
  routes: NormalizedRoute[];
  errors: ProviderError[];
} {
  const fetchedAt = params.fetchedAt ?? Date.now();
  const id = params.scenarioId ?? 'gangnam-pangyo';
  let routes: NormalizedRoute[];
  let errors: ProviderError[] = [];

  if (id === 'dongtan-bangbae') {
    routes = buildDongtanBangbaeRoutes(params.preference, fetchedAt);
  } else if (id === 'dongtan-pangyo') {
    routes = buildDongtanPangyoRoutes(params.preference, fetchedAt);
  } else if (id === 'gangnam-pangyo') {
    routes = buildGangnamPangyoRoutes(params.preference, fetchedAt);
  } else if (id === 'seoul-jamsil') {
    routes = buildSeoulJamsilRoutes(params.preference, fetchedAt);
  } else if (id === 'yeouido-icn') {
    const res = buildYeouidoIcnRoutes(params.preference, fetchedAt);
    routes = res.routes;
    errors = [...res.defaultOutage];
  } else {
    routes = buildGenericMockRoutes(params.origin, params.destination, params.preference, fetchedAt);
  }

  if (params.waypoints && params.waypoints.length > 0) {
    routes = applyWaypointsToMockRoutes(routes, params.waypoints);
  }

  if (params.forceTie) {
    // Re-add any missing providers only if not explicitly forced offline
    routes = applyForcedTie(routes, params.origin, params.destination);
  }

  if (params.forceOutage && params.forceOutage.length > 0) {
    const outageSet = new Set(params.forceOutage);
    routes = routes.filter((r) => !outageSet.has(r.provider));
    for (const p of outageSet) {
      if (!errors.some((e) => e.provider === p)) {
        errors.push({
          provider: p,
          code: 'FORCED_OUTAGE',
          message: `${p.toUpperCase()} 시뮬레이터 강제 장애 적용됨`,
        });
      }
    }
  }

  return { scenarioId: id, routes, errors };
}

export function searchMockPlaces(query: string, near?: LatLng): PlaceCandidate[] {
  const q = query.trim().toLowerCase();
  const filtered = MOCK_PLACES.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.address.toLowerCase().includes(q) ||
      (p.category ?? '').toLowerCase().includes(q),
  );
  return filtered.map((p) => ({
    ...p,
    distanceM: near ? Math.round(haversineDistanceM(near, p.location)) : undefined,
  }));
}

export function reverseGeocodeMock(point: LatLng): { label: string; regionType: 'H' } {
  let best = MOCK_REGIONS[0];
  let bestDist = Infinity;
  for (const reg of MOCK_REGIONS) {
    const d = haversineDistanceM(point, reg.location);
    if (d < bestDist) {
      bestDist = d;
      best = reg;
    }
  }
  return { label: best.label, regionType: 'H' };
}

const MOCK_NEARBY_BY_CATEGORY: Record<NearbyPoiCategory, PlaceCandidate[]> = {
  gas: [
    {
      id: 'mock:gas-dongtan-sk',
      name: 'SK엔크린 동탄신리천 셀프주유소',
      address: '경기 화성시 동탄구 동탄신리천로 210',
      roadAddress: '경기 화성시 동탄구 동탄신리천로 210',
      category: '주유소',
      location: { lat: 37.1778, lng: 127.1319 },
      source: 'mock',
    },
    {
      id: 'mock:gas-yangjae-gs',
      name: 'GS칼텍스 양재대로 직영주유소',
      address: '서울 서초구 양재대로 240',
      roadAddress: '서울 서초구 양재대로 240',
      category: '주유소',
      location: { lat: 37.4638, lng: 127.0398 },
      source: 'mock',
    },
    {
      id: 'mock:gas-gangnam-soil',
      name: 'S-OIL 서초 IC 셀프주유소',
      address: '서울 서초구 효령로 390',
      roadAddress: '서울 서초구 효령로 390',
      category: '주유소',
      location: { lat: 37.4882, lng: 127.0265 },
      source: 'mock',
    },
  ],
  ev: [
    {
      id: 'mock:ev-dongtan-e-pit',
      name: '동탄호수공원 초급속 전기차 충전소',
      address: '경기 화성시 동탄순환대로 69',
      roadAddress: '경기 화성시 동탄순환대로 69',
      category: '전기차 충전소',
      location: { lat: 37.1705, lng: 127.1058 },
      source: 'mock',
    },
    {
      id: 'mock:ev-yangjae-epit',
      name: '현대 E-pit 양재 하이브랜드 충전소',
      address: '서울 서초구 매헌로 16',
      roadAddress: '서울 서초구 매헌로 16',
      category: '전기차 충전소',
      location: { lat: 37.4631, lng: 127.0367 },
      source: 'mock',
    },
    {
      id: 'mock:ev-pangyo-tech',
      name: '판교 테크노밸리 급속 충전소',
      address: '경기 성남시 분당구 판교로 242',
      roadAddress: '경기 성남시 분당구 판교로 242',
      category: '전기차 충전소',
      location: { lat: 37.4018, lng: 127.1086 },
      source: 'mock',
    },
  ],
  parking: [
    {
      id: 'mock:park-dongtan-9',
      name: '동탄9동 신동 공영주차장',
      address: '경기 화성시 동탄구 동탄신리천로4길 22',
      roadAddress: '경기 화성시 동탄구 동탄신리천로4길 22',
      category: '주차장',
      location: { lat: 37.1762, lng: 127.1342 },
      source: 'mock',
    },
    {
      id: 'mock:park-maeheon',
      name: '매헌시민의숲 공영주차장',
      address: '서울 서초구 매헌로 99',
      roadAddress: '서울 서초구 매헌로 99',
      category: '주차장',
      location: { lat: 37.4706, lng: 127.0361 },
      source: 'mock',
    },
    {
      id: 'mock:park-bangbae',
      name: '방배역 남부 공영주차장',
      address: '서울 서초구 효령로 112',
      roadAddress: '서울 서초구 효령로 112',
      category: '주차장',
      location: { lat: 37.4822, lng: 126.9958 },
      source: 'mock',
    },
  ],
  rest: [
    {
      id: 'mock:rest-giheung',
      name: '기흥휴게소 (부산방향)',
      address: '경기 용인시 기흥구 공세로 173',
      roadAddress: '경기 용인시 기흥구 공세로 173',
      category: '휴게소',
      location: { lat: 37.2349, lng: 127.1052 },
      source: 'mock',
    },
    {
      id: 'mock:rest-jukjeon',
      name: '죽전휴게소 (서울방향)',
      address: '경기 용인시 수지구 경부고속도로 400',
      roadAddress: '경기 용인시 수지구 경부고속도로 400',
      category: '휴게소',
      location: { lat: 37.3324, lng: 127.1047 },
      source: 'mock',
    },
    {
      id: 'mock:rest-seoul-meeting',
      name: '서울 만남의광장 휴게소',
      address: '서울 서초구 양재대로12길 73-71',
      roadAddress: '서울 서초구 양재대로12길 73-71',
      category: '휴게소',
      location: { lat: 37.4599, lng: 127.0423 },
      source: 'mock',
    },
  ],
};

export function searchMockNearbyCategory(
  category: NearbyPoiCategory,
  near: LatLng,
): PlaceCandidate[] {
  const list = MOCK_NEARBY_BY_CATEGORY[category] ?? [];
  return list
    .map((item) => ({
      ...item,
      distanceM: Math.round(haversineDistanceM(near, item.location)),
    }))
    .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
}

const MOCK_SAFETY_FIXTURES: SafetyAlertItem[] = [
  // Dongtan 9-dong real-drive fixtures (4105동 앞 시립도담어린이집 30 + 과속방지턱 105m + 동탄신리천로 단속 50)
  {
    id: 'mock:school-dodam-daycare',
    type: 'SCHOOL_ZONE',
    location: { lat: 37.17535, lng: 127.1333 },
    speedLimitKmh: 30,
    name: '시립도담어린이집 어린이 보호구역',
    source: 'MOCK_FIXTURE',
  },
  {
    id: 'mock:bump-dongtan-4105',
    type: 'SPEED_BUMP',
    location: { lat: 37.1759, lng: 127.13325 },
    speedLimitKmh: 30,
    name: '동탄신리천로 과속방지턱',
    source: 'MOCK_FIXTURE',
  },
  {
    id: 'mock:school-shindong-es',
    type: 'SCHOOL_ZONE',
    location: { lat: 37.1765, lng: 127.1331 },
    speedLimitKmh: 30,
    name: '화성신동초등학교 어린이 보호구역',
    source: 'MOCK_FIXTURE',
  },
  {
    id: 'mock:cam-dongtan-sinri',
    type: 'CAMERA_SIGNAL_SPEED',
    location: { lat: 37.1792, lng: 127.1322 },
    speedLimitKmh: 50,
    name: '동탄신리천로 신호·과속 단속',
    source: 'MOCK_FIXTURE',
  },
  // Yangjae 2-dong / Cheonggyesan Underpass real-drive fixture (along dongtan-bangbae)
  {
    id: 'mock:cam-yangjae-seonam',
    type: 'CAMERA_SIGNAL_SPEED',
    location: { lat: 37.4624, lng: 127.0414 },
    speedLimitKmh: 50,
    name: '양재대로 선암IC 신호·과속 단속',
    source: 'MOCK_FIXTURE',
  },
  {
    id: 'mock:school-umyeon',
    type: 'SCHOOL_ZONE',
    location: { lat: 37.4638, lng: 127.0372 },
    speedLimitKmh: 30,
    name: '우면초등학교 어린이 보호구역',
    source: 'MOCK_FIXTURE',
  },
  // Gangnam-daero fixture (along gangnam-pangyo)
  {
    id: 'mock:cam-gangnam-yangjae',
    type: 'CAMERA_SIGNAL_SPEED',
    location: { lat: 37.4945, lng: 127.0291 },
    speedLimitKmh: 50,
    name: '강남대로 신호·과속 단속',
    source: 'MOCK_FIXTURE',
  },
  // Seoul Station fixture (along seoul-jamsil)
  {
    id: 'mock:cam-seoul-toegye',
    type: 'CAMERA_SPEED',
    location: { lat: 37.55468, lng: 126.9742 },
    speedLimitKmh: 50,
    name: '퇴계로 과속 단속',
    source: 'MOCK_FIXTURE',
  },
];

export function getMockSafetyAlerts(
  point: LatLng,
  radiusM: number,
): { alerts: SafetyAlertItem[]; osmMaxSpeedKmh: number | null } {
  const effectiveRadius = Math.max(500, Math.min(5000, radiusM));
  const nearby = MOCK_SAFETY_FIXTURES.filter(
    (item) => haversineDistanceM(point, item.location) <= effectiveRadius,
  );
  return {
    alerts: nearby,
    osmMaxSpeedKmh: nearby.some((a) => a.type === 'SCHOOL_ZONE') ? 30 : 50,
  };
}
