import { computeCumulativeDistances, haversineDistanceM, snapPointToPolyline } from './geometry';
import type {
  LatLng,
  ManeuverType,
  NormalizedRoute,
  NormalizedStep,
  RoutePreference,
  TrafficLevel,
  TrafficSegment,
} from './types';

const TUNNEL_OR_UNDERPASS_RE = /(지하차도|터널|지하도)/u;
const GENERIC_ROAD_PLACEHOLDER_RE = /^(교차로|이름\s*없음|무명도로|일반도로|미지정도로|도로)$/u;

/** Detects Korean tunnel or underpass guide text (e.g., 청계산 지하차도, 청명터널). */
export function isTunnelOrUnderpassText(roadName: string, instruction: string): boolean {
  return TUNNEL_OR_UNDERPASS_RE.test(`${roadName} ${instruction}`);
}

/** Strips meaningless placeholder road labels returned by providers (e.g., TMAP "교차로"). */
export function sanitizeRoadName(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || GENERIC_ROAD_PLACEHOLDER_RE.test(trimmed)) return '';
  return trimmed;
}

const HIGHWAY_LIKE_RE = /(고속도로|순환대로|간선|대로|IC|JC)/u;

function isHighwayLikeSegment(roadName: string, segLenM: number, speedKmh: number): boolean {
  return HIGHWAY_LIKE_RE.test(roadName) || segLenM > 1_500 || speedKmh >= 65;
}

function mapTmapCongestionCode(code: number | undefined): TrafficLevel | null {
  switch (code) {
    case 1:
      return 'SMOOTH';
    case 2:
      return 'SLOW';
    case 3:
    case 4:
      return 'CONGESTED';
    default:
      return null;
  }
}

function trafficLevelFromSpeedKmh(speedKmh: number, isHighway = false): TrafficLevel {
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) return 'UNKNOWN';
  if (isHighway) {
    if (speedKmh < 25) return 'CONGESTED';
    if (speedKmh < 55) return 'SLOW';
    return 'SMOOTH';
  }
  // Urban arterial / city street thresholds (e.g., 31 km/h on Dongtan city roads is normal flow)
  if (speedKmh < 12) return 'CONGESTED';
  if (speedKmh < 25) return 'SLOW';
  return 'SMOOTH';
}

function mapNaverCongestion(code: number | undefined): TrafficLevel {
  switch (code) {
    case 1:
      return 'SMOOTH';
    case 2:
      return 'SLOW';
    case 3:
      return 'CONGESTED';
    default:
      return 'UNKNOWN';
  }
}

function mapKakaoTrafficState(code: number | undefined): TrafficLevel {
  switch (code) {
    case 4:
      return 'SMOOTH';
    case 3:
      return 'SLOW';
    case 2:
      return 'CONGESTED';
    case 1:
    case 6:
      return 'BLOCKED';
    default:
      return 'UNKNOWN';
  }
}

function mergeAdjacentTrafficSegments(segments: TrafficSegment[]): TrafficSegment[] {
  const merged: Array<TrafficSegment & { _speedWeightSum: number; _speedDistSum: number }> = [];
  for (const seg of segments) {
    const span = seg.endRatio - seg.startRatio;
    if (span <= 1e-4) continue;
    const hasSpeed = typeof seg.speedKmh === 'number' && Number.isFinite(seg.speedKmh) && seg.speedKmh > 0;
    const prev = merged[merged.length - 1];
    if (prev && prev.level === seg.level && Math.abs(prev.endRatio - seg.startRatio) < 0.01) {
      prev.endRatio = seg.endRatio;
      if (hasSpeed) {
        prev._speedWeightSum += seg.speedKmh! * span;
        prev._speedDistSum += span;
        prev.speedKmh = Math.round(prev._speedWeightSum / prev._speedDistSum);
      }
    } else {
      merged.push({
        ...seg,
        _speedWeightSum: hasSpeed ? seg.speedKmh! * span : 0,
        _speedDistSum: hasSpeed ? span : 0,
      });
    }
  }
  return merged.map(({ _speedWeightSum: _sw, _speedDistSum: _sd, ...rest }) => rest);
}

/** Normalizes Korean road names for fuzzy cross-provider comparison. */
export function normalizeRoadName(raw: string): string {
  return raw
    .replace(/방면.*$/u, '')
    .replace(/\(.*?\)/gu, '')
    .replace(/\s+/gu, '')
    .trim();
}

function appendDedupedVertex(list: LatLng[], point: LatLng): void {
  const prev = list[list.length - 1];
  if (!prev || haversineDistanceM(prev, point) > 0.5) {
    list.push(point);
  }
}

function mapTmapTurnType(turnType: number): ManeuverType {
  switch (turnType) {
    case 11:
    case 51:
      return 'STRAIGHT';
    case 12:
      return 'LEFT';
    case 13:
      return 'RIGHT';
    case 14:
    case 15:
      return 'UTURN';
    case 16:
      return 'SHARP_LEFT';
    case 17:
      return 'SLIGHT_LEFT';
    case 18:
      return 'SLIGHT_RIGHT';
    case 19:
      return 'SHARP_RIGHT';
    case 101:
    case 102:
    case 103:
      return 'HIGHWAY_ENTER';
    case 104:
    case 105:
    case 106:
      return 'HIGHWAY_EXIT';
    case 131:
    case 132:
      return 'ROUNDABOUT';
    case 201:
      return 'DESTINATION';
    default:
      return 'OTHER';
  }
}

function mapNaverGuideType(type: number): ManeuverType {
  switch (type) {
    case 1:
      return 'STRAIGHT';
    case 2:
    case 8:
      return 'LEFT';
    case 3:
      return 'RIGHT';
    case 4:
      return 'SLIGHT_LEFT';
    case 5:
      return 'SLIGHT_RIGHT';
    case 6:
      return 'UTURN';
    case 50:
    case 51:
    case 52:
    case 53:
      return 'HIGHWAY_ENTER';
    case 54:
    case 55:
    case 56:
    case 57:
      return 'HIGHWAY_EXIT';
    case 91:
    case 92:
      return 'ROUNDABOUT';
    case 88:
      return 'DESTINATION';
    default:
      return 'OTHER';
  }
}

function mapKakaoGuideType(type: number): ManeuverType {
  switch (type) {
    case 0:
      return 'STRAIGHT';
    case 1:
      return 'LEFT';
    case 2:
      return 'RIGHT';
    case 3:
      return 'UTURN';
    case 5:
      return 'SLIGHT_LEFT';
    case 6:
      return 'SLIGHT_RIGHT';
    case 7:
    case 8:
    case 9:
      return 'HIGHWAY_EXIT';
    case 10:
    case 11:
    case 12:
      return 'HIGHWAY_ENTER';
    case 100:
    case 101:
      return 'DESTINATION';
    default:
      return 'OTHER';
  }
}

interface TmapFeature {
  type: 'Feature';
  geometry?: {
    type: 'Point' | 'LineString';
    coordinates: number[] | number[][];
  };
  properties?: {
    totalDistance?: number;
    totalTime?: number;
    totalFare?: number;
    turnType?: number;
    pointType?: string;
    description?: string;
    name?: string;
    roadName?: string;
    distance?: number;
    time?: number;
    speed?: number;
    congestion?: number;
    roadType?: number | string;
    traffic?: number[][];
  };
}

/** Normalizes a TMAP Routes GeoJSON FeatureCollection response. */
export function normalizeTmapRoute(
  raw: unknown,
  preference: RoutePreference,
  fetchedAt = Date.now(),
): NormalizedRoute {
  const fc = raw as { features?: TmapFeature[] } | null;
  const features = fc?.features;
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('Invalid TMAP route response: missing features');
  }

  let totalDistanceM = 0;
  let totalDurationSec = 0;
  let tollFareKrw = 0;
  const polyline: LatLng[] = [];
  const rawPoints: Array<{ point: LatLng; props: NonNullable<TmapFeature['properties']> }> = [];
  const rawTmapTraffic: Array<{ distM: number; level: TrafficLevel; speedKmh?: number }> = [];

  for (const f of features) {
    const props = f.properties ?? {};
    if (typeof props.totalDistance === 'number' && totalDistanceM === 0) {
      totalDistanceM = props.totalDistance;
    }
    if (typeof props.totalTime === 'number' && totalDurationSec === 0) {
      totalDurationSec = props.totalTime;
    }
    if (typeof props.totalFare === 'number' && tollFareKrw === 0) {
      tollFareKrw = props.totalFare;
    }

    if (f.geometry?.type === 'LineString') {
      const coords = f.geometry.coordinates as number[][];
      let segLenM = typeof props.distance === 'number' && props.distance > 0 ? props.distance : 0;
      let segStart = polyline.length;
      for (const pair of coords) {
        if (Array.isArray(pair) && pair.length >= 2) {
          appendDedupedVertex(polyline, { lng: pair[0], lat: pair[1] });
        }
      }
      if (segLenM === 0 && polyline.length > segStart + 1) {
        for (let k = segStart + 1; k < polyline.length; k += 1) {
          segLenM += haversineDistanceM(polyline[k - 1], polyline[k]);
        }
      }
      if (segLenM > 0) {
        const speedKmh =
          typeof props.speed === 'number' && props.speed > 0
            ? props.speed
            : typeof props.time === 'number' && props.time > 0
              ? (segLenM / props.time) * 3.6
              : 0;
        const explicitCode =
          typeof props.congestion === 'number'
            ? mapTmapCongestionCode(props.congestion)
            : Array.isArray(props.traffic) && props.traffic.length > 0 && Array.isArray(props.traffic[0])
              ? mapTmapCongestionCode(props.traffic[0][2])
              : null;
        const segRoadName = `${props.roadName ?? ''} ${props.name ?? ''} ${props.description ?? ''}`;
        const isHighway = isHighwayLikeSegment(segRoadName, segLenM, speedKmh);
        rawTmapTraffic.push({
          distM: segLenM,
          level: explicitCode ?? trafficLevelFromSpeedKmh(speedKmh, isHighway),
          speedKmh: speedKmh > 0 ? Math.round(speedKmh) : undefined,
        });
      }
    } else if (f.geometry?.type === 'Point') {
      const coord = f.geometry.coordinates as number[];
      if (Array.isArray(coord) && coord.length >= 2) {
        rawPoints.push({
          point: { lng: coord[0], lat: coord[1] },
          props,
        });
      }
    }
  }

  const cumulativeDistancesM = computeCumulativeDistances(polyline);
  if (totalDistanceM === 0) {
    totalDistanceM = Math.round(cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? 0);
  }

  const steps: NormalizedStep[] = [];
  let hintSeg = 0;
  let prevCum = 0;
  rawPoints.forEach((entry, idx) => {
    const turnType = typeof entry.props.turnType === 'number' ? entry.props.turnType : 0;
    const isOrigin = entry.props.pointType === 'SP' || turnType === 200;
    if (isOrigin) return;

    const snap = snapPointToPolyline(
      entry.point,
      polyline,
      cumulativeDistancesM,
      totalDurationSec,
      hintSeg,
    );
    hintSeg = snap.segmentIndex;
    const cumDist = Math.max(prevCum, Math.round(snap.progressAlongRouteM));
    const stepDistanceM = typeof entry.props.distance === 'number'
      ? entry.props.distance
      : Math.max(0, cumDist - prevCum);
    prevCum = cumDist;

    const maneuver =
      entry.props.pointType === 'EP' ? 'DESTINATION' : mapTmapTurnType(turnType);
    const roadName = sanitizeRoadName(entry.props.roadName) || sanitizeRoadName(entry.props.name);
    const instruction = entry.props.description || roadName || maneuver;

    steps.push({
      index: idx,
      point: entry.point,
      cumulativeDistanceM: cumDist,
      stepDistanceM,
      stepDurationSec: typeof entry.props.time === 'number' ? entry.props.time : 0,
      maneuver,
      rawTypeCode: turnType,
      roadName,
      instruction,
    });
  });

  const totalTrafficM = rawTmapTraffic.reduce((acc, s) => acc + s.distM, 0);
  let cursorM = 0;
  const trafficSegments = mergeAdjacentTrafficSegments(
    totalTrafficM > 0
      ? rawTmapTraffic.map((s) => {
          const startRatio = cursorM / totalTrafficM;
          cursorM += s.distM;
          return {
            startRatio,
            endRatio: Math.min(1, cursorM / totalTrafficM),
            level: s.level,
            speedKmh: s.speedKmh,
          };
        })
      : [],
  );

  return {
    provider: 'tmap',
    preference,
    fetchedAt,
    summary: {
      totalDistanceM,
      totalDurationSec,
      tollFareKrw,
    },
    polyline,
    cumulativeDistancesM,
    steps,
    trafficSegments: trafficSegments.length > 0 ? trafficSegments : undefined,
  };
}

interface NaverDirectionsResponse {
  route?: Record<
    string,
    Array<{
      summary?: { distance?: number; duration?: number; tollFare?: number };
      path?: Array<[number, number]>;
      section?: Array<{
        pointIndex?: number;
        pointCount?: number;
        name?: string;
        congestion?: number;
        speed?: number;
      }>;
      guide?: Array<{
        pointIndex?: number;
        point?: [number, number];
        distance?: number;
        duration?: number;
        instructions?: string;
        type?: number;
      }>;
    }>
  >;
}

/** Normalizes a Naver Cloud Platform Directions 5 API response (duration ms -> sec). */
export function normalizeNaverRoute(
  raw: unknown,
  preference: RoutePreference,
  fetchedAt = Date.now(),
  preferredOption?: string,
): NormalizedRoute {
  const res = raw as NaverDirectionsResponse | null;
  const routeGroups = res?.route;
  if (!routeGroups || typeof routeGroups !== 'object') {
    throw new Error('Invalid Naver route response: missing route object');
  }
  const preferredKeys = [
    ...(preferredOption ? [preferredOption] : []),
    'traoptimal',
    'trafast',
    'traavoidtoll',
    'tracomfort',
  ];
  const optionKey =
    preferredKeys.find((k) => Array.isArray(routeGroups[k]) && routeGroups[k].length > 0) ??
    Object.keys(routeGroups).find((k) => Array.isArray(routeGroups[k]) && routeGroups[k].length > 0);
  const candidate = optionKey ? routeGroups[optionKey]?.[0] : undefined;
  if (!candidate || !Array.isArray(candidate.path) || candidate.path.length === 0) {
    throw new Error('Invalid Naver route response: missing path');
  }

  const polyline: LatLng[] = [];
  const origToDeduped: number[] = [];
  for (const pair of candidate.path) {
    if (Array.isArray(pair) && pair.length >= 2) {
      appendDedupedVertex(polyline, { lng: pair[0], lat: pair[1] });
    }
    origToDeduped.push(Math.max(0, polyline.length - 1));
  }
  const cumulativeDistancesM = computeCumulativeDistances(polyline);
  const totalDistanceM =
    candidate.summary?.distance ?? Math.round(cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? 0);
  const totalDurationSec = Math.round((candidate.summary?.duration ?? 0) / 1000);
  const tollFareKrw = candidate.summary?.tollFare ?? 0;

  const sections = candidate.section ?? [];
  const findSectionRoadName = (pointIndex: number): string => {
    const match = sections.find(
      (s) =>
        typeof s.pointIndex === 'number' &&
        typeof s.pointCount === 'number' &&
        pointIndex >= s.pointIndex &&
        pointIndex <= s.pointIndex + s.pointCount,
    );
    return match?.name ?? '';
  };

  const guides = candidate.guide ?? [];
  const steps: NormalizedStep[] = guides.map((g, idx) => {
    const pIdx = Math.max(0, Math.min(candidate.path!.length - 1, g.pointIndex ?? 0));
    const rawCoord = g.point ?? candidate.path![pIdx];
    const point: LatLng = { lng: rawCoord[0], lat: rawCoord[1] };
    const mappedIdx = origToDeduped[pIdx] ?? Math.min(cumulativeDistancesM.length - 1, pIdx);
    const cumIdx = Math.max(0, Math.min(cumulativeDistancesM.length - 1, mappedIdx));
    const cumDist = Math.round(cumulativeDistancesM[cumIdx] ?? 0);
    const rawType = g.type ?? 0;
    const isLast = idx === guides.length - 1 && (rawType === 88 || (g.instructions ?? '').includes('목적지'));
    return {
      index: idx,
      point,
      cumulativeDistanceM: cumDist,
      stepDistanceM: g.distance ?? 0,
      stepDurationSec: Math.round((g.duration ?? 0) / 1000),
      maneuver: isLast ? 'DESTINATION' : mapNaverGuideType(rawType),
      rawTypeCode: rawType,
      roadName: findSectionRoadName(pIdx),
      instruction: g.instructions ?? '',
    };
  });

  const totalCumM = cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? totalDistanceM;
  const naverTraffic = mergeAdjacentTrafficSegments(
    totalCumM > 0
      ? sections
          .filter(
            (s) =>
              typeof s.pointIndex === 'number' &&
              typeof s.pointCount === 'number' &&
              s.pointCount > 0,
          )
          .map((s) => {
            const startIdx = origToDeduped[Math.max(0, Math.min(origToDeduped.length - 1, s.pointIndex!))] ?? 0;
            const endRaw = Math.max(0, Math.min(origToDeduped.length - 1, s.pointIndex! + s.pointCount!));
            const endIdx = origToDeduped[endRaw] ?? cumulativeDistancesM.length - 1;
            return {
              startRatio: Math.max(0, Math.min(1, (cumulativeDistancesM[startIdx] ?? 0) / totalCumM)),
              endRatio: Math.max(0, Math.min(1, (cumulativeDistancesM[endIdx] ?? totalCumM) / totalCumM)),
              level: mapNaverCongestion(s.congestion),
              speedKmh: typeof s.speed === 'number' && s.speed > 0 ? Math.round(s.speed) : undefined,
            };
          })
      : [],
  );

  return {
    provider: 'naver',
    preference,
    fetchedAt,
    summary: {
      totalDistanceM,
      totalDurationSec,
      tollFareKrw,
    },
    polyline,
    cumulativeDistancesM,
    steps,
    trafficSegments: naverTraffic.length > 0 ? naverTraffic : undefined,
  };
}

interface KakaoDirectionsResponse {
  routes?: Array<{
    result_code?: number;
    summary?: {
      distance?: number;
      duration?: number;
      fare?: { taxi?: number; toll?: number };
    };
    sections?: Array<{
      roads?: Array<{
        name?: string;
        distance?: number;
        traffic_state?: number;
        traffic_speed?: number;
        vertexes?: number[];
      }>;
      guides?: Array<{
        name?: string;
        x?: number;
        y?: number;
        distance?: number;
        duration?: number;
        type?: number;
        guidance?: string;
        road_index?: number;
      }>;
    }>;
  }>;
}

/** Normalizes a Kakao Mobility Directions API response. */
export function normalizeKakaoRoute(
  raw: unknown,
  preference: RoutePreference,
  fetchedAt = Date.now(),
): NormalizedRoute {
  const res = raw as KakaoDirectionsResponse | null;
  const route = res?.routes?.[0];
  if (!route || !Array.isArray(route.sections) || route.sections.length === 0) {
    throw new Error('Invalid Kakao route response: missing routes[0].sections');
  }

  const polyline: LatLng[] = [];
  const rawKakaoTraffic: Array<{ distM: number; level: TrafficLevel; speedKmh?: number }> = [];
  for (const section of route.sections) {
    for (const road of section.roads ?? []) {
      const verts = road.vertexes ?? [];
      const segStart = polyline.length;
      for (let i = 0; i + 1 < verts.length; i += 2) {
        appendDedupedVertex(polyline, { lng: verts[i], lat: verts[i + 1] });
      }
      let segLenM = typeof road.distance === 'number' && road.distance > 0 ? road.distance : 0;
      if (segLenM === 0 && polyline.length > segStart + 1) {
        for (let k = segStart + 1; k < polyline.length; k += 1) {
          segLenM += haversineDistanceM(polyline[k - 1], polyline[k]);
        }
      }
      if (segLenM > 0 && road.traffic_state !== undefined) {
        rawKakaoTraffic.push({
          distM: segLenM,
          level: mapKakaoTrafficState(road.traffic_state),
          speedKmh:
            typeof road.traffic_speed === 'number' && road.traffic_speed > 0
              ? Math.round(road.traffic_speed)
              : undefined,
        });
      }
    }
  }

  if (polyline.length === 0) {
    throw new Error('Invalid Kakao route response: empty polyline');
  }

  const cumulativeDistancesM = computeCumulativeDistances(polyline);
  const totalDistanceM =
    route.summary?.distance ?? Math.round(cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? 0);
  const totalDurationSec = route.summary?.duration ?? 0;
  const tollFareKrw = route.summary?.fare?.toll ?? 0;

  const steps: NormalizedStep[] = [];
  let hintSeg = 0;
  let prevCum = 0;
  let stepCounter = 0;
  let skippedOrigin = false;
  for (const section of route.sections) {
    for (const g of section.guides ?? []) {
      if (typeof g.x !== 'number' || typeof g.y !== 'number') continue;
      const rawType = g.type ?? 0;
      // Skip origin guide type 100
      if (rawType === 100 && stepCounter === 0 && !skippedOrigin) {
        skippedOrigin = true;
        continue;
      }
      const point: LatLng = { lng: g.x, lat: g.y };
      const snap = snapPointToPolyline(point, polyline, cumulativeDistancesM, totalDurationSec, hintSeg);
      hintSeg = snap.segmentIndex;
      const cumDist = Math.max(prevCum, Math.round(snap.progressAlongRouteM));
      prevCum = cumDist;

      const roadName =
        (typeof g.road_index === 'number' ? section.roads?.[g.road_index]?.name : undefined) ||
        g.name ||
        '';
      const maneuver =
        rawType === 101 || (g.guidance ?? '').includes('목적지')
          ? 'DESTINATION'
          : mapKakaoGuideType(rawType);

      steps.push({
        index: stepCounter,
        point,
        cumulativeDistanceM: cumDist,
        stepDistanceM: g.distance ?? 0,
        stepDurationSec: g.duration ?? 0,
        maneuver,
        rawTypeCode: rawType,
        roadName,
        instruction: g.guidance || roadName || maneuver,
      });
      stepCounter += 1;
    }
  }

  const totalKakaoTrafficM = rawKakaoTraffic.reduce((acc, s) => acc + s.distM, 0);
  let kCursorM = 0;
  const kakaoTraffic = mergeAdjacentTrafficSegments(
    totalKakaoTrafficM > 0
      ? rawKakaoTraffic.map((s) => {
          const startRatio = kCursorM / totalKakaoTrafficM;
          kCursorM += s.distM;
          return {
            startRatio,
            endRatio: Math.min(1, kCursorM / totalKakaoTrafficM),
            level: s.level,
            speedKmh: s.speedKmh,
          };
        })
      : [],
  );

  return {
    provider: 'kakao',
    preference,
    fetchedAt,
    summary: {
      totalDistanceM,
      totalDurationSec,
      tollFareKrw,
    },
    polyline,
    cumulativeDistancesM,
    steps,
    trafficSegments: kakaoTraffic.length > 0 ? kakaoTraffic : undefined,
  };
}
