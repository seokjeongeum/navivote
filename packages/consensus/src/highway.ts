import type {
  HighwayFacilityItem,
  HighwayFacilityKind,
  HighwayModeState,
  NormalizedRoute,
  NormalizedStep,
} from './types';

const HIGHWAY_ROAD_RE =
  /(?:^|[\s,·(])([가-힣0-9]{1,14}(?:고속도로|고속국도|도시고속도로|도시고속|순환고속도로|순환로|외곽순환|경부선|영동선|서해안선|중부선|호남선|남해선))/u;

const FACILITY_PATTERNS: ReadonlyArray<{
  kind: HighwayFacilityKind;
  regex: RegExp;
}> = [
  {
    kind: 'REST_AREA',
    regex: /(?:^|[\s,·(])([가-힣][가-힣0-9]{0,11}\s?(?:휴게소|졸음쉼터))/u,
  },
  {
    kind: 'TOLLGATE',
    regex: /(?:^|[\s,·(])([가-힣][가-힣0-9]{0,11}\s?(?:톨게이트|요금소|영업소|TG))/iu,
  },
  {
    kind: 'JC',
    regex: /(?:^|[\s,·(])([가-힣][가-힣0-9]{0,11}\s?(?:JCT|JC|분기점))/iu,
  },
  {
    kind: 'IC',
    regex: /(?:^|[\s,·(])([가-힣][가-힣0-9]{0,11}\s?(?:IC|나들목))/iu,
  },
];

function normalizeFacilityName(raw: string): string {
  return raw
    .replace(/\s+/g, '')
    .replace(/jct$/i, 'JC')
    .replace(/jc$/i, 'JC')
    .replace(/ic$/i, 'IC')
    .replace(/tg$/i, 'TG');
}

function extractFacilityFromText(
  text: string,
): { kind: HighwayFacilityKind; name: string } | null {
  if (!text) return null;
  for (const { kind, regex } of FACILITY_PATTERNS) {
    const m = text.match(regex);
    if (m?.[1]) {
      const normalized = normalizeFacilityName(m[1]);
      if (normalized.length >= 2) {
        return { kind, name: normalized };
      }
    }
  }
  return null;
}

function extractFacilityFromStep(
  step: NormalizedStep,
): { kind: HighwayFacilityKind; name: string } | null {
  if (step.maneuver === 'DESTINATION') return null;
  return (
    extractFacilityFromText(step.roadName) ??
    extractFacilityFromText(step.instruction)
  );
}

function extractHighwayRoadName(text: string): string | null {
  if (!text) return null;
  const m = text.match(HIGHWAY_ROAD_RE);
  return m?.[1]?.trim() ?? null;
}

function resolveEffectiveHighwaySpeedKmh(
  route: NormalizedRoute,
  speedKmh?: number,
): number {
  if (typeof speedKmh === 'number' && Number.isFinite(speedKmh) && speedKmh >= 25) {
    return Math.min(130, speedKmh);
  }
  if (route.summary.totalDistanceM > 0 && route.summary.totalDurationSec > 0) {
    const avgKmh = (route.summary.totalDistanceM / route.summary.totalDurationSec) * 3.6;
    return Math.max(45, Math.min(100, avgKmh));
  }
  return 75;
}

/**
 * Extracts upcoming Korean expressway/highway facilities (IC, JC, Tollgate, Rest Area)
 * from a normalized route relative to the driver's current progress along the route.
 * Automatically stays inactive on regular urban streets (isHighwayMode = false).
 */
export function extractUpcomingHighwayFacilities(
  route: NormalizedRoute | null | undefined,
  currentDistAlongM: number,
  speedKmh?: number,
  maxItems = 3,
): HighwayModeState {
  if (!route || !Array.isArray(route.steps) || route.steps.length === 0) {
    return { isHighwayMode: false, currentHighwayName: null, facilities: [] };
  }

  const clampedDistM = Math.max(0, Number.isFinite(currentDistAlongM) ? currentDistAlongM : 0);
  const limit = Math.max(1, Math.min(6, Math.floor(maxItems)));
  const effectiveSpeedKmh = resolveEffectiveHighwaySpeedKmh(route, speedKmh);

  let currentHighwayName: string | null = null;
  let onHighwayNow = false;

  // Determine whether the driver is currently on a highway segment by checking the most recent step
  // and the immediate upcoming step within 1.5 km.
  let lastPassedStep: NormalizedStep | null = null;
  let nextStep: NormalizedStep | null = null;
  for (const step of route.steps) {
    if (step.cumulativeDistanceM <= clampedDistM + 60) {
      lastPassedStep = step;
    } else if (!nextStep) {
      nextStep = step;
    }
  }

  if (lastPassedStep) {
    const passedHw =
      extractHighwayRoadName(lastPassedStep.roadName) ??
      extractHighwayRoadName(lastPassedStep.instruction);
    if (passedHw && lastPassedStep.maneuver !== 'HIGHWAY_EXIT') {
      currentHighwayName = passedHw;
      onHighwayNow = true;
    } else if (lastPassedStep.maneuver === 'HIGHWAY_ENTER') {
      onHighwayNow = true;
    }
  }

  if (!currentHighwayName && nextStep && nextStep.cumulativeDistanceM - clampedDistM <= 2500) {
    const nextHw =
      extractHighwayRoadName(nextStep.roadName) ??
      extractHighwayRoadName(nextStep.instruction);
    if (nextHw) {
      currentHighwayName = nextHw;
    }
  }

  const seenKeys = new Set<string>();
  const facilities: HighwayFacilityItem[] = [];

  for (const step of route.steps) {
    if (step.cumulativeDistanceM < clampedDistM - 30) continue;
    const match = extractFacilityFromStep(step);
    if (!match) continue;

    const dedupeKey = `${match.kind}:${match.name}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const distanceAheadM = Math.max(0, Math.round(step.cumulativeDistanceM - clampedDistM));
    const etaMin = Math.max(1, Math.round((distanceAheadM / 1000 / effectiveSpeedKmh) * 60));

    facilities.push({
      id: `${dedupeKey}:${Math.round(step.cumulativeDistanceM)}`,
      kind: match.kind,
      name: match.name,
      distanceAheadM,
      etaMin,
      cumulativeDistanceM: Math.round(step.cumulativeDistanceM),
    });

    if (facilities.length >= limit) break;
  }

  const nearestFacility = facilities[0] ?? null;
  const approachingHighwayFacility =
    nearestFacility !== null && nearestFacility.distanceAheadM <= 3_000;

  // Activate Highway Mode when already on a highway (with upcoming facilities or highway name)
  // OR approaching a highway facility within 3 km (e.g., entering IC / tollgate).
  const isHighwayMode =
    facilities.length > 0 && (onHighwayNow || approachingHighwayFacility);

  return {
    isHighwayMode,
    currentHighwayName,
    facilities: isHighwayMode ? facilities : [],
  };
}
