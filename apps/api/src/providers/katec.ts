/**
 * Zero-dependency WGS84 (EPSG:4326) <-> Korea KATEC (TM128, Bessel 1841) converter
 * for Opinet aroundAll.do gas station radius queries.
 * Parameters match standard Korean TM128 / KATEC projection:
 *   lon0=128°E, lat0=38°N, k0=0.9999, x0=400000, y0=600000
 *   Bessel 1841 ellipsoid: a=6377397.155, 1/f=299.1528128
 *   7-param Helmert (Bessel -> WGS84): dx=-115.80, dy=474.99, dz=674.11,
 *     rx=1.16", ry=-2.31", rz=-1.63", ds=6.43 ppm (Position Vector sign convention)
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;

const BESSEL_A = 6377397.155;
const BESSEL_F = 1 / 299.1528128;
const BESSEL_E2 = 2 * BESSEL_F - BESSEL_F * BESSEL_F;
const BESSEL_EP2 = BESSEL_E2 / (1 - BESSEL_E2);

const KATEC_LON0 = 128.0 * DEG2RAD;
const KATEC_LAT0 = 38.0 * DEG2RAD;
const KATEC_K0 = 0.9999;
const KATEC_X0 = 400000.0;
const KATEC_Y0 = 600000.0;

// Bessel -> WGS84 Helmert parameters (standard Korea KATEC / proj4 +towgs84)
const DX = -115.8;
const DY = 474.99;
const DZ = 674.11;
const ARCSEC_TO_RAD = Math.PI / (180 * 3600);
const RX = 1.16 * ARCSEC_TO_RAD;
const RY = -2.31 * ARCSEC_TO_RAD;
const RZ = -1.63 * ARCSEC_TO_RAD;
const S = 1 + 6.43e-6;

function geodeticToEcef(lat: number, lon: number, h: number, a: number, e2: number): [number, number, number] {
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const n = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  return [
    (n + h) * cosLat * cosLon,
    (n + h) * cosLat * sinLon,
    (n * (1 - e2) + h) * sinLat,
  ];
}

function ecefToGeodetic(x: number, y: number, z: number, a: number, e2: number): { lat: number; lon: number; h: number } {
  const p = Math.hypot(x, y);
  const lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 8; i += 1) {
    const sinLat = Math.sin(lat);
    const n = a / Math.sqrt(1 - e2 * sinLat * sinLat);
    lat = Math.atan2(z + e2 * n * sinLat, p);
  }
  const sinLat = Math.sin(lat);
  const n = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const h = p / Math.cos(lat) - n;
  return { lat, lon, h };
}

function helmertBesselToWgs84(x: number, y: number, z: number): [number, number, number] {
  // proj4 Position Vector convention: X_wgs = D + s * R * X_bessel
  return [
    DX + S * (x - RZ * y + RY * z),
    DY + S * (RZ * x + y - RX * z),
    DZ + S * (-RY * x + RX * y + z),
  ];
}

function helmertWgs84ToBessel(x: number, y: number, z: number): [number, number, number] {
  const tx = (x - DX) / S;
  const ty = (y - DY) / S;
  const tz = (z - DZ) / S;
  return [
    tx + RZ * ty - RY * tz,
    -RZ * tx + ty + RX * tz,
    RY * tx - RX * ty + tz,
  ];
}

function meridianArc(lat: number): number {
  const e2 = BESSEL_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  return (
    BESSEL_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat))
  );
}

const M0 = meridianArc(KATEC_LAT0);

export interface KatecPoint {
  x: number;
  y: number;
}

export function wgs84ToKatec(latDeg: number, lngDeg: number): KatecPoint {
  const [wx, wy, wz] = geodeticToEcef(latDeg * DEG2RAD, lngDeg * DEG2RAD, 0, WGS84_A, WGS84_E2);
  const [bx, by, bz] = helmertWgs84ToBessel(wx, wy, wz);
  const { lat, lon } = ecefToGeodetic(bx, by, bz, BESSEL_A, BESSEL_E2);

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const n = BESSEL_A / Math.sqrt(1 - BESSEL_E2 * sinLat * sinLat);
  const t = tanLat * tanLat;
  const c = BESSEL_EP2 * cosLat * cosLat;
  const aTerm = cosLat * (lon - KATEC_LON0);
  const m = meridianArc(lat);

  const x =
    KATEC_X0 +
    KATEC_K0 *
      n *
      (aTerm +
        ((1 - t + c) * Math.pow(aTerm, 3)) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * BESSEL_EP2) * Math.pow(aTerm, 5)) / 120);
  const y =
    KATEC_Y0 +
    KATEC_K0 *
      (m -
        M0 +
        n *
          tanLat *
          ((aTerm * aTerm) / 2 +
            ((5 - t + 9 * c + 4 * c * c) * Math.pow(aTerm, 4)) / 24 +
            ((61 - 58 * t + t * t + 600 * c - 330 * BESSEL_EP2) * Math.pow(aTerm, 6)) / 720));

  return { x, y };
}

export function katecToWgs84(x: number, y: number): { lat: number; lng: number } {
  const e1 = (1 - Math.sqrt(1 - BESSEL_E2)) / (1 + Math.sqrt(1 - BESSEL_E2));
  const m = M0 + (y - KATEC_Y0) / KATEC_K0;
  const mu = m / (BESSEL_A * (1 - BESSEL_E2 / 4 - (3 * Math.pow(BESSEL_E2, 2)) / 64 - (5 * Math.pow(BESSEL_E2, 3)) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  const sinP = Math.sin(phi1);
  const cosP = Math.cos(phi1);
  const tanP = Math.tan(phi1);
  const n1 = BESSEL_A / Math.sqrt(1 - BESSEL_E2 * sinP * sinP);
  const r1 = (BESSEL_A * (1 - BESSEL_E2)) / Math.pow(1 - BESSEL_E2 * sinP * sinP, 1.5);
  const t1 = tanP * tanP;
  const c1 = BESSEL_EP2 * cosP * cosP;
  const d = (x - KATEC_X0) / (n1 * KATEC_K0);

  const bLat =
    phi1 -
    ((n1 * tanP) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * BESSEL_EP2) * Math.pow(d, 4)) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * BESSEL_EP2 - 3 * c1 * c1) * Math.pow(d, 6)) / 720);
  const bLon =
    KATEC_LON0 +
    (d -
      ((1 + 2 * t1 + c1) * Math.pow(d, 3)) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * BESSEL_EP2 + 24 * t1 * t1) * Math.pow(d, 5)) / 120) /
      cosP;

  const [bx, by, bz] = geodeticToEcef(bLat, bLon, 0, BESSEL_A, BESSEL_E2);
  const [wx, wy, wz] = helmertBesselToWgs84(bx, by, bz);
  const wgs = ecefToGeodetic(wx, wy, wz, WGS84_A, WGS84_E2);

  return {
    lat: wgs.lat * RAD2DEG,
    lng: wgs.lon * RAD2DEG,
  };
}
