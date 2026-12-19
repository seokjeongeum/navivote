const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Official civil sunrise/sunset horizon angle accounting for solar radius & atmospheric refraction. */
const SUNRISE_ELEVATION_THRESHOLD_DEG = -0.833;

function getUtcDayOfYear(date: Date): number {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const currentDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor((currentDay - startOfYear) / 86_400_000) + 1;
}

/**
 * Computes astronomical solar elevation angle in degrees using NOAA solar equations
 * from GPS latitude, longitude, and calendar date (zero API calls, zero hardcoded hours).
 */
export function computeSolarElevationDeg(
  lat: number,
  lng: number,
  date: Date = new Date(),
): number {
  const dayOfYear = getUtcDayOfYear(date);
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);

  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin =
    (((utcHours * 60 + eqTimeMin + 4 * lng) % 1440) + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;

  const latRad = lat * DEG_TO_RAD;
  const haRad = hourAngleDeg * DEG_TO_RAD;
  const sinElev =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const clamped = Math.max(-1, Math.min(1, sinElev));

  return Math.asin(clamped) * RAD_TO_DEG;
}

/**
 * Determines automatic Day vs Night theme strictly from solar geometry at the driver's
 * GPS position and date, dimming automatically to 'night' whenever inside a tunnel.
 */
export function resolveAutoDayNight(
  lat: number,
  lng: number,
  date: Date = new Date(),
  inTunnel = false,
): 'day' | 'night' {
  if (inTunnel) return 'night';
  return computeSolarElevationDeg(lat, lng, date) < SUNRISE_ELEVATION_THRESHOLD_DEG
    ? 'night'
    : 'day';
}
