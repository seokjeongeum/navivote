import { haversineDistanceM } from './geometry';
import type { LatLng, WaypointInput } from './types';

export interface WaypointOptimizationResult {
  ordered: WaypointInput[];
  originalDistanceM: number;
  optimizedDistanceM: number;
  savedDistanceM: number;
  changed: boolean;
}

function pathDistanceM(origin: LatLng, waypoints: WaypointInput[], destination: LatLng): number {
  let total = 0;
  let prev: LatLng = origin;
  for (const wp of waypoints) {
    total += haversineDistanceM(prev, wp);
    prev = wp;
  }
  total += haversineDistanceM(prev, destination);
  return total;
}

function permute<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += 1) {
    const head = items[i];
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permute(rest)) {
      result.push([head, ...tail]);
    }
  }
  return result;
}

/**
 * Exact TSP permutation optimizer for up to 3 waypoints (max 3! = 6 paths, <0.05ms).
 * Keeps waypoints beyond index 2 appended unchanged.
 */
export function optimizeWaypointOrder(
  origin: LatLng,
  destination: LatLng,
  waypoints: WaypointInput[],
): WaypointOptimizationResult {
  if (waypoints.length < 2) {
    const d = Math.round(pathDistanceM(origin, waypoints, destination));
    return {
      ordered: waypoints.slice(),
      originalDistanceM: d,
      optimizedDistanceM: d,
      savedDistanceM: 0,
      changed: false,
    };
  }

  const head = waypoints.slice(0, 3);
  const tail = waypoints.slice(3);
  const originalDist = pathDistanceM(origin, head, destination);
  let bestOrder = head.slice();
  let bestDist = originalDist;
  let changed = false;

  const perms = permute(head.map((wp, idx) => ({ wp, idx })));
  for (const cand of perms) {
    const candWps = cand.map((c) => c.wp);
    const d = pathDistanceM(origin, candWps, destination);
    if (d + 10 < bestDist) {
      bestDist = d;
      bestOrder = candWps;
      changed = cand.some((c, pos) => c.idx !== pos);
    }
  }

  const fullOriginal = Math.round(pathDistanceM(origin, waypoints, destination));
  const fullOrdered = [...bestOrder, ...tail];
  const fullOptimized = Math.round(pathDistanceM(origin, fullOrdered, destination));
  const savedDistanceM = Math.max(0, fullOriginal - fullOptimized);

  return {
    ordered: fullOrdered,
    originalDistanceM: fullOriginal,
    optimizedDistanceM: fullOptimized,
    savedDistanceM,
    changed: changed && savedDistanceM > 0,
  };
}
