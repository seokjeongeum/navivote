import type { NormalizedRoute, RouteTrafficSummary } from './types';

/**
 * Aggregates route trafficSegments into normalized smooth / slow / congested / unknown percentages
 * totaling 100%, used for the PreviewScreen 3-provider congestion comparison table.
 */
export function summarizeRouteTraffic(
  route: NormalizedRoute | null | undefined,
): RouteTrafficSummary {
  const segments = route?.trafficSegments;
  if (!segments || segments.length === 0) {
    return {
      hasTrafficData: false,
      smoothPct: 0,
      slowPct: 0,
      congestedPct: 0,
      unknownPct: 100,
    };
  }

  let smooth = 0;
  let slow = 0;
  let congested = 0;
  let unknown = 0;

  for (const seg of segments) {
    const start = Math.max(0, Math.min(1, seg.startRatio));
    const end = Math.max(start, Math.min(1, seg.endRatio));
    const span = end - start;
    if (span <= 0) continue;

    if (seg.level === 'SMOOTH') {
      smooth += span;
    } else if (seg.level === 'SLOW') {
      slow += span;
    } else if (seg.level === 'CONGESTED' || seg.level === 'BLOCKED') {
      congested += span;
    } else {
      unknown += span;
    }
  }

  const total = smooth + slow + congested + unknown;
  if (total <= 0) {
    return {
      hasTrafficData: false,
      smoothPct: 0,
      slowPct: 0,
      congestedPct: 0,
      unknownPct: 100,
    };
  }

  const known = smooth + slow + congested;
  const raw = [
    { key: 'smooth' as const, val: (smooth / total) * 100 },
    { key: 'slow' as const, val: (slow / total) * 100 },
    { key: 'congested' as const, val: (congested / total) * 100 },
    { key: 'unknown' as const, val: (unknown / total) * 100 },
  ];

  // Largest-remainder rounding so percentages always sum cleanly to 100
  const floored = raw.map((item) => ({
    key: item.key,
    floor: Math.floor(item.val),
    rem: item.val - Math.floor(item.val),
  }));
  let diff = 100 - floored.reduce((acc, item) => acc + item.floor, 0);
  const byRem = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < diff && i < byRem.length; i += 1) {
    byRem[i].floor += 1;
  }

  const result: Record<'smooth' | 'slow' | 'congested' | 'unknown', number> = {
    smooth: 0,
    slow: 0,
    congested: 0,
    unknown: 0,
  };
  for (const item of floored) {
    result[item.key] = item.floor;
  }

  return {
    hasTrafficData: known > 0,
    smoothPct: result.smooth,
    slowPct: result.slow,
    congestedPct: result.congested,
    unknownPct: result.unknown,
  };
}
