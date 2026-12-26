import { interpolateAlongPolyline } from './geometry';
import type {
  TunnelDeadReckoningInput,
  TunnelDeadReckoningResult,
} from './types';

const MIN_DR_SPEED_KMH = 15;
const MAX_DR_SPEED_KMH = 110;
const DEFAULT_MAX_DURATION_MS = 90_000;
const DEFAULT_MAX_EXTRAPOLATION_M = 2_000;

/**
 * Pure polyline dead-reckoning estimator for tunnel / underpass GPS dropouts.
 * Extrapolates along the winning route using the driver's last reliable moving speed
 * up to safe bounds (default 90s / 2,000m) without mutating tracker state or firing OFF_ROUTE.
 */
export function computeTunnelDeadReckoning(
  input: TunnelDeadReckoningInput,
): TunnelDeadReckoningResult {
  const {
    route,
    baseProgressM,
    speedKmh,
    elapsedMs,
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
    maxExtrapolationM = DEFAULT_MAX_EXTRAPOLATION_M,
  } = input;

  if (!route || route.polyline.length < 2 || route.cumulativeDistancesM.length < 2) {
    return {
      active: false,
      point: { lat: 0, lng: 0 },
      bearingDeg: 0,
      progressAlongRouteM: 0,
      extrapolatedM: 0,
      remainingDistanceM: 0,
      remainingDurationSec: 0,
      clampedSpeedKmh: 0,
      capped: false,
    };
  }

  const totalLenM =
    route.cumulativeDistancesM[route.cumulativeDistancesM.length - 1] ??
    route.summary.totalDistanceM;
  const safeBaseM = Math.max(0, Math.min(totalLenM, Number.isFinite(baseProgressM) ? baseProgressM : 0));

  if (
    !Number.isFinite(speedKmh) ||
    speedKmh < MIN_DR_SPEED_KMH ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs <= 0
  ) {
    const baseInterp = interpolateAlongPolyline(
      route.polyline,
      route.cumulativeDistancesM,
      safeBaseM,
    );
    const remM = Math.max(0, Math.round(totalLenM - safeBaseM));
    const remRatio = totalLenM > 0 ? remM / totalLenM : 0;
    return {
      active: false,
      point: baseInterp.point,
      bearingDeg: baseInterp.bearingDeg,
      progressAlongRouteM: safeBaseM,
      extrapolatedM: 0,
      remainingDistanceM: remM,
      remainingDurationSec: Math.max(0, Math.round(route.summary.totalDurationSec * remRatio)),
      clampedSpeedKmh: 0,
      capped: false,
    };
  }

  const clampedSpeedKmh = Math.min(MAX_DR_SPEED_KMH, Math.max(MIN_DR_SPEED_KMH, speedKmh));
  const safeMaxDurationMs = Math.max(1_000, maxDurationMs);
  const safeMaxExtrapM = Math.max(100, maxExtrapolationM);
  const clampedElapsedMs = Math.min(safeMaxDurationMs, elapsedMs);
  const rawExtrapM = (clampedSpeedKmh / 3.6) * (clampedElapsedMs / 1000);
  const extrapolatedM = Math.min(safeMaxExtrapM, rawExtrapM);
  const capped = elapsedMs >= safeMaxDurationMs || rawExtrapM >= safeMaxExtrapM;

  const nextProgressM = Math.min(totalLenM, safeBaseM + extrapolatedM);
  const interp = interpolateAlongPolyline(
    route.polyline,
    route.cumulativeDistancesM,
    nextProgressM,
  );
  const remainingDistanceM = Math.max(0, Math.round(totalLenM - nextProgressM));
  const remainingRatio = totalLenM > 0 ? remainingDistanceM / totalLenM : 0;
  const remainingDurationSec = Math.max(
    0,
    Math.round(route.summary.totalDurationSec * remainingRatio),
  );

  return {
    active: true,
    point: interp.point,
    bearingDeg: interp.bearingDeg,
    progressAlongRouteM: nextProgressM,
    extrapolatedM: Math.round(nextProgressM - safeBaseM),
    remainingDistanceM,
    remainingDurationSec,
    clampedSpeedKmh: Math.round(clampedSpeedKmh),
    capped,
  };
}
