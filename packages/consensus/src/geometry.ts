import type {
  LatLng,
  ManeuverBucket,
  ManeuverType,
  NormalizedRoute,
  SnapResult,
  TrafficColoredSegment,
} from './types';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Great-circle distance in meters between two WGS84 points. */
export function haversineDistanceM(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial forward azimuth in degrees [0, 360) from point a to point b. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/** Unsigned smallest angle difference in degrees [0, 180]. */
export function angleDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/** Signed turn angle from fromDeg to toDeg in (-180, 180]; positive = right, negative = left. */
export function signedAngleDiffDeg(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg) % 360 + 540) % 360 - 180;
  if (diff === -180) diff = 180;
  return diff;
}

/** Infers a canonical ManeuverType from a signed turn angle in degrees. */
export function maneuverFromAngle(deltaDeg: number): ManeuverType {
  const abs = Math.abs(deltaDeg);
  if (abs < 22) return 'STRAIGHT';
  if (abs >= 150) return 'UTURN';
  if (deltaDeg > 0) {
    if (abs < 55) return 'SLIGHT_RIGHT';
    if (abs < 120) return 'RIGHT';
    return 'SHARP_RIGHT';
  }
  if (abs < 55) return 'SLIGHT_LEFT';
  if (abs < 120) return 'LEFT';
  return 'SHARP_LEFT';
}

/** Maps fine-grained ManeuverType into a coarser bucket used for cross-provider vote matching. */
export function toManeuverBucket(maneuver: ManeuverType): ManeuverBucket {
  switch (maneuver) {
    case 'SLIGHT_LEFT':
    case 'LEFT':
    case 'SHARP_LEFT':
      return 'LEFT';
    case 'SLIGHT_RIGHT':
    case 'RIGHT':
    case 'SHARP_RIGHT':
      return 'RIGHT';
    case 'UTURN':
      return 'UTURN';
    case 'HIGHWAY_ENTER':
      return 'HIGHWAY_ENTER';
    case 'HIGHWAY_EXIT':
      return 'HIGHWAY_EXIT';
    case 'ROUNDABOUT':
      return 'ROUNDABOUT';
    case 'DESTINATION':
      return 'DESTINATION';
    case 'STRAIGHT':
    case 'OTHER':
    default:
      return 'STRAIGHT';
  }
}

/** Returns cumulative route distances in meters at each polyline vertex. */
export function computeCumulativeDistances(polyline: LatLng[]): number[] {
  if (polyline.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < polyline.length; i += 1) {
    cum.push(cum[i - 1] + haversineDistanceM(polyline[i - 1], polyline[i]));
  }
  return cum;
}

/** Interpolates a point, segment index, and local bearing at targetDistM along a polyline. */
export function interpolateAlongPolyline(
  polyline: LatLng[],
  cumDist: number[],
  targetDistM: number,
): { point: LatLng; segmentIndex: number; bearingDeg: number } {
  if (polyline.length === 0) {
    return { point: { lat: 0, lng: 0 }, segmentIndex: 0, bearingDeg: 0 };
  }
  if (polyline.length === 1 || targetDistM <= 0) {
    const b = polyline.length > 1 ? bearingDeg(polyline[0], polyline[1]) : 0;
    return { point: polyline[0], segmentIndex: 0, bearingDeg: b };
  }
  const total = cumDist[cumDist.length - 1] ?? 0;
  if (targetDistM >= total) {
    const n = polyline.length;
    return {
      point: polyline[n - 1],
      segmentIndex: n - 2,
      bearingDeg: bearingDeg(polyline[n - 2], polyline[n - 1]),
    };
  }
  // Binary search for segment containing targetDistM
  let lo = 0;
  let hi = cumDist.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumDist[mid] <= targetDistM) lo = mid;
    else hi = mid - 1;
  }
  const segLen = cumDist[lo + 1] - cumDist[lo];
  const t = segLen > 1e-6 ? (targetDistM - cumDist[lo]) / segLen : 0;
  const a = polyline[lo];
  const b = polyline[lo + 1];
  return {
    point: {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    },
    segmentIndex: lo,
    bearingDeg: bearingDeg(a, b),
  };
}

/** Returns polyline points starting from startDistM forward. */
export function slicePolylineFromDistance(
  polyline: LatLng[],
  cumDist: number[],
  startDistM: number,
): LatLng[] {
  if (polyline.length === 0) return [];
  const total = cumDist[cumDist.length - 1] ?? 0;
  if (startDistM <= 0) return [...polyline];
  if (startDistM >= total) return [polyline[polyline.length - 1]];
  const start = interpolateAlongPolyline(polyline, cumDist, startDistM);
  const sliced: LatLng[] = [start.point];
  for (let i = start.segmentIndex + 1; i < polyline.length; i += 1) {
    sliced.push(polyline[i]);
  }
  return sliced;
}

/** Resamples a polyline uniformly starting at startDistM in increments of stepM up to maxAheadM. */
export function resamplePolylineForward(
  polyline: LatLng[],
  cumDist: number[],
  startDistM: number,
  stepM: number,
  maxAheadM: number,
): Array<{ distAheadM: number; point: LatLng }> {
  const total = cumDist[cumDist.length - 1] ?? 0;
  const remaining = Math.max(0, total - startDistM);
  const limit = Math.min(maxAheadM, remaining);
  const result: Array<{ distAheadM: number; point: LatLng }> = [];
  if (polyline.length === 0) return result;
  for (let d = 0; d <= limit; d += stepM) {
    const interp = interpolateAlongPolyline(polyline, cumDist, startDistM + d);
    result.push({ distAheadM: d, point: interp.point });
  }
  if (limit > 0 && (result.length === 0 || result[result.length - 1].distAheadM < limit)) {
    const endInterp = interpolateAlongPolyline(polyline, cumDist, startDistM + limit);
    result.push({ distAheadM: limit, point: endInterp.point });
  }
  return result;
}

/** Projects point p onto segment [a, b] using local equirectangular coordinates (fast & accurate <50km). */
export function pointToSegmentDistanceM(
  p: LatLng,
  a: LatLng,
  b: LatLng,
): { distanceM: number; closest: LatLng; t: number } {
  const cosLat = Math.cos(p.lat * DEG_TO_RAD);
  const metersPerDegLat = EARTH_RADIUS_M * DEG_TO_RAD;
  const metersPerDegLng = metersPerDegLat * cosLat;

  const ax = (a.lng - p.lng) * metersPerDegLng;
  const ay = (a.lat - p.lat) * metersPerDegLat;
  const bx = (b.lng - p.lng) * metersPerDegLng;
  const by = (b.lat - p.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 1e-9 ? -(ax * dx + ay * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));

  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return {
    distanceM: Math.hypot(cx, cy),
    closest: {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    },
    t,
  };
}

/** Snaps point p to the nearest point on a polyline, optionally biasing search near hintSegmentIdx. */
export function snapPointToPolyline(
  p: LatLng,
  polyline: LatLng[],
  cumDist: number[],
  totalDurationSec: number,
  hintSegmentIdx?: number,
): SnapResult {
  if (polyline.length === 0) {
    return {
      snappedPoint: p,
      segmentIndex: 0,
      lateralDistanceM: Infinity,
      progressAlongRouteM: 0,
      remainingDistanceM: 0,
      remainingDurationSec: 0,
    };
  }
  if (polyline.length === 1) {
    return {
      snappedPoint: polyline[0],
      segmentIndex: 0,
      lateralDistanceM: haversineDistanceM(p, polyline[0]),
      progressAlongRouteM: 0,
      remainingDistanceM: 0,
      remainingDurationSec: 0,
    };
  }

  const totalDist = cumDist[cumDist.length - 1] ?? 0;

  const searchRange = (startIdx: number, endIdx: number) => {
    let bestDist = Infinity;
    let bestSeg = startIdx;
    let bestClosest = polyline[startIdx];
    let bestT = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      const proj = pointToSegmentDistanceM(p, polyline[i], polyline[i + 1]);
      if (proj.distanceM < bestDist) {
        bestDist = proj.distanceM;
        bestSeg = i;
        bestClosest = proj.closest;
        bestT = proj.t;
      }
    }
    return { bestDist, bestSeg, bestClosest, bestT };
  };

  let match =
    hintSegmentIdx !== undefined && hintSegmentIdx >= 0 && hintSegmentIdx < polyline.length - 1
      ? searchRange(
          Math.max(0, hintSegmentIdx - 5),
          Math.min(polyline.length - 2, hintSegmentIdx + 40),
        )
      : searchRange(0, polyline.length - 2);

  // Fall back to full polyline scan if local window missed or is far off-route
  if (hintSegmentIdx !== undefined && match.bestDist > 35) {
    const full = searchRange(0, polyline.length - 2);
    if (full.bestDist < match.bestDist) {
      match = full;
    }
  }

  const segLen = (cumDist[match.bestSeg + 1] ?? 0) - (cumDist[match.bestSeg] ?? 0);
  const progress = (cumDist[match.bestSeg] ?? 0) + segLen * match.bestT;
  const remainingDist = Math.max(0, totalDist - progress);
  const remainingRatio = totalDist > 0 ? remainingDist / totalDist : 0;

  return {
    snappedPoint: match.bestClosest,
    segmentIndex: match.bestSeg,
    lateralDistanceM: match.bestDist,
    progressAlongRouteM: progress,
    remainingDistanceM: remainingDist,
    remainingDurationSec: Math.round(totalDurationSec * remainingRatio),
  };
}

/** Minimum lateral distance from point p to any segment of polyline. */
export function minDistanceToPolylineM(p: LatLng, polyline: LatLng[]): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) return haversineDistanceM(p, polyline[0]);
  let minD = Infinity;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const d = pointToSegmentDistanceM(p, polyline[i], polyline[i + 1]).distanceM;
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Slices a route's polyline into colored sub-polylines matching `route.trafficSegments`
 * so the live map can paint real-time congestion directly onto the road path.
 */
export function buildTrafficColoredSegments(route: NormalizedRoute): TrafficColoredSegment[] {
  const { polyline, cumulativeDistancesM, trafficSegments } = route;
  if (polyline.length < 2) return [];
  const totalDist = cumulativeDistancesM[cumulativeDistancesM.length - 1] ?? 0;
  if (totalDist <= 0 || !trafficSegments || trafficSegments.length === 0) {
    return [{ level: 'SMOOTH', coordinates: polyline }];
  }

  const out: TrafficColoredSegment[] = [];
  for (const seg of trafficSegments) {
    const startM = Math.max(0, Math.min(totalDist, seg.startRatio * totalDist));
    const endM = Math.max(startM, Math.min(totalDist, seg.endRatio * totalDist));
    if (endM - startM < 2) continue;

    const coords: LatLng[] = [];
    const startPt = interpolateAlongPolyline(polyline, cumulativeDistancesM, startM).point;
    coords.push(startPt);

    for (let i = 0; i < polyline.length; i += 1) {
      const d = cumulativeDistancesM[i] ?? 0;
      if (d > startM && d < endM) {
        coords.push(polyline[i]);
      }
    }

    const endPt = interpolateAlongPolyline(polyline, cumulativeDistancesM, endM).point;
    const last = coords[coords.length - 1];
    if (!last || haversineDistanceM(last, endPt) > 0.5) {
      coords.push(endPt);
    }

    if (coords.length >= 2) {
      out.push({ level: seg.level, coordinates: coords });
    }
  }

  return out.length > 0 ? out : [{ level: 'SMOOTH', coordinates: polyline }];
}

/**
 * Speed- and junction-reactive zoom curve inspired by TMAP / Naver Map / KakaoNavi:
 * zooms in near complex turns or low speed, zooms out smoothly on highways.
 */
export function computeDynamicDriveZoom(
  speedKmh: number,
  distanceToTurnM: number | null,
  is3D: boolean,
): number {
  const base3dBonus = is3D ? 0.5 : -0.3;
  let zoom = 15.8;

  if (distanceToTurnM !== null && Number.isFinite(distanceToTurnM) && distanceToTurnM <= 180) {
    zoom = 16.8;
  } else if (distanceToTurnM !== null && Number.isFinite(distanceToTurnM) && distanceToTurnM <= 350) {
    zoom = 16.3;
  } else if (speedKmh >= 95) {
    zoom = 14.3;
  } else if (speedKmh >= 70) {
    zoom = 14.9;
  } else if (speedKmh >= 45) {
    zoom = 15.5;
  } else if (speedKmh >= 20) {
    zoom = 16.1;
  } else {
    zoom = 16.4;
  }

  return Number(Math.max(13.8, Math.min(17.4, zoom + base3dBonus)).toFixed(2));
}
