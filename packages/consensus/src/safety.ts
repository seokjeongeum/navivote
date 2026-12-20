import { bearingDeg, haversineDistanceM, signedAngleDiffDeg } from './geometry';
import type {
  ActiveSafetyAlert,
  LatLng,
  OverspeedLevel,
  SafetyAlertItem,
  SafetyEvaluationResult,
} from './types';

const HIGHWAY_RE = /(고속도로|경부고속|영동고속|서해안고속|중부고속|수도권제[12]순환|외곽순환|JC|분기점)/u;
const EXPRESSWAY_RE = /(용인.?서울|분당.?내곡|분당.?수서|올림픽대로|강변북로|동부간선|서부간선|북부간선|내부순환|자동차전용|도시고속|수원북부순환)/u;
const ARTERIAL_RE = /(대로|국도|우회도로)/u;
const SCHOOL_RE = /(어린이\s*보호|스쿨존|초등학교|유치원)/u;

/**
 * Infers a baseline Korean speed limit (km/h) from road naming conventions when
 * explicit camera / OSM maxspeed metadata is unavailable.
 */
export function inferKoreanRoadSpeedLimitKmh(roadName = '', instruction = ''): number {
  const combined = `${roadName} ${instruction}`;
  if (SCHOOL_RE.test(combined)) return 30;
  if (HIGHWAY_RE.test(combined)) return 100;
  if (EXPRESSWAY_RE.test(combined)) return 80;
  if (ARTERIAL_RE.test(combined)) return 60;
  return 50; // Korean Safety Speed 5030 default urban road limit
}

export interface EvaluateSafetyParams {
  position: LatLng;
  headingDeg: number;
  speedKmh: number;
  roadName?: string;
  instruction?: string;
  osmMaxSpeedKmh?: number | null;
  alerts: SafetyAlertItem[];
  maxLookaheadM?: number;
}

/**
 * Evaluates upcoming speed/signal cameras, school zones, active speed limit, and overspeed state
 * along the vehicle's forward heading corridor (±55° ahead, or omnidirectional within 120m when stopped).
 */
export function evaluateSafetyAlerts(params: EvaluateSafetyParams): SafetyEvaluationResult {
  const {
    position,
    headingDeg,
    speedKmh,
    roadName = '',
    instruction = '',
    osmMaxSpeedKmh,
    alerts,
    maxLookaheadM = 700,
  } = params;

  const isStationary = speedKmh < 5;
  let nearestCamera: ActiveSafetyAlert | null = null;
  let nearestSchool: ActiveSafetyAlert | null = null;
  let nearestSpeedBump: ActiveSafetyAlert | null = null;
  let inSchoolZone = false;

  for (const item of alerts) {
    const distM = haversineDistanceM(position, item.location);
    if (!Number.isFinite(distM) || distM > maxLookaheadM) continue;

    // Korean 어린이 보호구역 extends up to 300m around elementary schools/daycares/kindergartens
    if (item.type === 'SCHOOL_ZONE' && distM <= 180) {
      inSchoolZone = true;
    }

    // Check whether alert lies ahead in the vehicle's travel corridor
    const bearingToItem = bearingDeg(position, item.location);
    const angleDiff = Math.abs(signedAngleDiffDeg(headingDeg, bearingToItem));
    const inCorridor =
      distM <= 55 ||
      (isStationary && distM <= 220) ||
      angleDiff <= 55;

    if (!inCorridor) continue;

    // If camera has explicit enforcement direction, ignore opposite-direction cameras
    if (
      item.bearingDeg !== undefined &&
      !isStationary &&
      Math.abs(signedAngleDiffDeg(headingDeg, item.bearingDeg)) > 75
    ) {
      continue;
    }

    if (item.type === 'SCHOOL_ZONE') {
      if (!nearestSchool || distM < nearestSchool.distanceM) {
        nearestSchool = { item, distanceM: Math.round(distM) };
      }
    } else if (item.type === 'SPEED_BUMP') {
      if (distM <= 250 && (!nearestSpeedBump || distM < nearestSpeedBump.distanceM)) {
        nearestSpeedBump = { item, distanceM: Math.round(distM) };
      }
    } else {
      if (!nearestCamera || distM < nearestCamera.distanceM) {
        nearestCamera = { item, distanceM: Math.round(distM) };
      }
    }
  }

  let speedLimitKmh = inferKoreanRoadSpeedLimitKmh(roadName, instruction);
  let limitSource: SafetyEvaluationResult['limitSource'] = 'ROAD_DEFAULT';

  if (osmMaxSpeedKmh && Number.isFinite(osmMaxSpeedKmh) && osmMaxSpeedKmh >= 20 && osmMaxSpeedKmh <= 120) {
    speedLimitKmh = Math.round(osmMaxSpeedKmh);
    limitSource = 'OSM_MAXSPEED';
  }
  if (nearestCamera && nearestCamera.item.speedLimitKmh > 0) {
    speedLimitKmh = nearestCamera.item.speedLimitKmh;
    limitSource = 'CAMERA';
  }
  if (inSchoolZone || (nearestSchool && nearestSchool.distanceM <= 280)) {
    speedLimitKmh = Math.min(speedLimitKmh, 30);
    limitSource = 'SCHOOL_ZONE';
  }

  const overspeedDeltaKmh = Math.max(0, Math.round(speedKmh - speedLimitKmh));
  let overspeedLevel: OverspeedLevel = 'NONE';
  if (speedKmh > speedLimitKmh + 10) {
    overspeedLevel = 'HIGH';
  } else if (speedKmh > speedLimitKmh + 3) {
    overspeedLevel = 'MILD';
  }

  let primaryAlertKo: string | null = null;
  if (inSchoolZone) {
    primaryAlertKo = `어린이 보호구역 (${speedLimitKmh}km/h 서행)`;
  } else if (nearestCamera) {
    const kind =
      nearestCamera.item.type === 'CAMERA_SIGNAL_SPEED' ? '신호·과속 단속' : '과속 단속';
    primaryAlertKo = `${nearestCamera.distanceM}m 앞 ${kind} (${nearestCamera.item.speedLimitKmh}km/h)`;
  } else if (nearestSchool) {
    primaryAlertKo = `${nearestSchool.distanceM}m 앞 어린이 보호구역 (30km/h)`;
  } else if (nearestSpeedBump) {
    primaryAlertKo = `${nearestSpeedBump.distanceM}m 앞 과속방지턱`;
  }

  return {
    speedLimitKmh,
    limitSource,
    inSchoolZone,
    upcomingCamera: nearestCamera,
    upcomingSchoolZone: nearestSchool,
    upcomingSpeedBump: nearestSpeedBump,
    overspeedLevel,
    overspeedDeltaKmh,
    primaryAlertKo,
  };
}
