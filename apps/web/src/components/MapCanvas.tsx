import {
  bearingDeg,
  buildTrafficColoredSegments,
  computeDynamicDriveZoom,
  haversineDistanceM,
  PROVIDER_LABEL_KO,
  resamplePolylineForward,
  signedAngleDiffDeg,
  snapPointToPolyline,
  type LatLng,
  type NormalizedRoute,
  type ProviderId,
  type SafetyAlertItem,
  type WaypointInput,
} from '@navivote/consensus';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Layers, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { energyProfiler } from '../services/energyProfiler';
import { formatDurationKo, PROVIDER_COLOR } from '../services/format';

// Explicitly configure worker URL so Vite dev & production builds resolve the MapLibre v6 worker cleanly
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const VECTOR_STYLE_DAY = 'https://tiles.openfreemap.org/styles/liberty';
const VECTOR_STYLE_NIGHT = 'https://tiles.openfreemap.org/styles/dark';

type RenderMode = 'vector' | 'raster' | 'svg';

interface MapCanvasProps {
  routes: NormalizedRoute[];
  winningProvider?: ProviderId | null;
  decisionPoint?: LatLng | null;
  vehiclePosition?: LatLng | null;
  vehicleHeadingDeg?: number;
  origin?: LatLng | null;
  destination?: LatLng | null;
  waypoints?: WaypointInput[];
  safetyAlerts?: SafetyAlertItem[];
  speedKmh?: number;
  distanceToTurnM?: number | null;
  trafficColorRoute?: boolean;
  pinDropEnabled?: boolean;
  onPinDrop?: (point: LatLng) => void;
  height?: string | number;
  followVehicle?: boolean;
  pitchDeg?: number;
  maxPitch?: number;
  courseUp?: boolean;
  followPadding?: { top: number; bottom: number; left: number; right: number };
  recenterNonce?: number;
  onUserPan?: () => void;
  fullBleed?: boolean;
  badgeTopOffsetPx?: number;
  theme?: 'day' | 'night';
  hideMapBadge?: boolean;
  showRouteEtaBubbles?: boolean;
}

const DEFAULT_CENTER: LatLng = { lat: 37.49795, lng: 127.02763 };
const FALLBACK_BOUNDS_PAD = 0.008;

const TRAFFIC_COLOR_MAP: Record<string, string> = {
  SMOOTH: '#22c55e',
  SLOW: '#f59e0b',
  CONGESTED: '#ef4444',
  BLOCKED: '#991b1b',
};

function applyNightContrastOverrides(map: maplibregl.Map): number {
  const styleLayers = map.getStyle()?.layers ?? [];
  let mutated = 0;
  for (const layer of styleLayers) {
    const id = layer.id.toLowerCase();
    const sourceLayer = (
      (layer as { 'source-layer'?: string })['source-layer'] ?? ''
    ).toLowerCase();

    try {
      if (layer.type === 'background') {
        map.setPaintProperty(layer.id, 'background-color', '#131d2e');
        mutated += 1;
      } else if (layer.type === 'fill') {
        if (sourceLayer === 'water' || /water/.test(id)) {
          map.setPaintProperty(layer.id, 'fill-color', '#0f2a47');
          mutated += 1;
        } else if (sourceLayer === 'park' || /park|forest|wood|grass/.test(id)) {
          map.setPaintProperty(layer.id, 'fill-color', '#162b26');
          mutated += 1;
        } else if (sourceLayer === 'landuse' || sourceLayer === 'landcover') {
          map.setPaintProperty(layer.id, 'fill-color', '#182336');
          mutated += 1;
        } else if (sourceLayer === 'building' && !/3d/.test(id)) {
          map.setPaintProperty(layer.id, 'fill-color', '#223047');
          map.setPaintProperty(layer.id, 'fill-opacity', 0.72);
          mutated += 2;
        }
      } else if (
        layer.type === 'line' &&
        sourceLayer === 'transportation' &&
        !/rail|aeroway|ferry/.test(id)
      ) {
        if (/casing/.test(id)) {
          map.setPaintProperty(layer.id, 'line-color', '#0c1424');
          mutated += 1;
        } else if (/motorway|trunk/.test(id)) {
          map.setPaintProperty(layer.id, 'line-color', '#64748b');
          map.setPaintProperty(layer.id, 'line-opacity', 0.96);
          mutated += 2;
        } else if (/primary|secondary/.test(id)) {
          map.setPaintProperty(layer.id, 'line-color', '#4d6382');
          map.setPaintProperty(layer.id, 'line-opacity', 0.94);
          mutated += 2;
        } else if (/tertiary|minor|street|service|residential|road|highway/.test(id)) {
          map.setPaintProperty(layer.id, 'line-color', '#384a63');
          map.setPaintProperty(layer.id, 'line-opacity', 0.92);
          mutated += 2;
        }
      } else if (
        layer.type === 'symbol' &&
        !/(shield|motorway|housenumber|routes-winner-arrows|turn-arrow)/i.test(layer.id)
      ) {
        map.setPaintProperty(
          layer.id,
          'text-color',
          sourceLayer === 'place' ? '#f1f5f9' : '#cbd5e1',
        );
        map.setPaintProperty(layer.id, 'text-halo-color', '#0b1222');
        map.setPaintProperty(layer.id, 'text-halo-width', 1.5);
        mutated += 3;
      }
    } catch {
      // Ignore layers whose paint properties don't accept the override
    }
  }
  return mutated;
}

function createRasterStyle(theme: 'day' | 'night'): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm',
        minzoom: 0,
        maxzoom: 19,
        paint: {
          'raster-brightness-max': theme === 'day' ? 1.0 : 0.58,
          'raster-brightness-min': theme === 'day' ? 0.0 : 0.04,
          'raster-saturation': theme === 'day' ? 0.0 : -0.55,
          'raster-contrast': theme === 'day' ? 0.05 : 0.18,
        },
      },
    ],
  };
}

function createChevronImageData(): { width: number; height: number; data: Uint8Array } | null {
  if (typeof document === 'undefined') return null;
  const size = 18;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(5, 4);
  ctx.lineTo(13, 9);
  ctx.lineTo(5, 14);
  ctx.stroke();
  const img = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(img.data.buffer) };
}

function createTurnHeadImageData(): { width: number; height: number; data: Uint8Array } | null {
  if (typeof document === 'undefined') return null;
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(14, 3);
  ctx.lineTo(24, 22);
  ctx.lineTo(14, 17);
  ctx.lineTo(4, 22);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  const img = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(img.data.buffer) };
}

function buildOffroadConnectorGeoJson(
  vehiclePosition: LatLng | null | undefined,
  routes: NormalizedRoute[],
  winningProvider: ProviderId | null | undefined,
) {
  if (!vehiclePosition || routes.length === 0) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const winner =
    routes.find((r) => r.provider === winningProvider) ?? (routes.length === 1 ? routes[0] : null);
  if (!winner || winner.polyline.length < 2) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const snap = snapPointToPolyline(
    vehiclePosition,
    winner.polyline,
    winner.cumulativeDistancesM,
    winner.summary.totalDurationSec,
  );
  if (!Number.isFinite(snap.lateralDistanceM) || snap.lateralDistanceM <= 18) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [vehiclePosition.lng, vehiclePosition.lat],
            [snap.snappedPoint.lng, snap.snappedPoint.lat],
          ],
        },
      },
    ],
  };
}

function buildTurnArrowGeoJson(
  decisionPoint: LatLng | null | undefined,
  routes: NormalizedRoute[],
  winningProvider: ProviderId | null | undefined,
) {
  const emptyLine = { type: 'FeatureCollection' as const, features: [] };
  const emptyHead = { type: 'FeatureCollection' as const, features: [] };
  if (!decisionPoint || routes.length === 0) {
    return { line: emptyLine, head: emptyHead };
  }
  const winner =
    routes.find((r) => r.provider === winningProvider) ?? (routes.length === 1 ? routes[0] : null);
  if (!winner || winner.polyline.length < 2) {
    return { line: emptyLine, head: emptyHead };
  }
  const totalLen = winner.cumulativeDistancesM[winner.cumulativeDistancesM.length - 1] ?? 0;
  if (totalLen < 40) return { line: emptyLine, head: emptyHead };

  const snap = snapPointToPolyline(
    decisionPoint,
    winner.polyline,
    winner.cumulativeDistancesM,
    winner.summary.totalDurationSec,
  );
  if (snap.lateralDistanceM > 60) return { line: emptyLine, head: emptyHead };

  const startM = Math.max(0, snap.progressAlongRouteM - 38);
  const lengthM = Math.min(76, totalLen - startM);
  if (lengthM < 18) return { line: emptyLine, head: emptyHead };

  const pts = resamplePolylineForward(
    winner.polyline,
    winner.cumulativeDistancesM,
    startM,
    6,
    lengthM,
  ).map((r) => r.point);
  if (pts.length < 2) return { line: emptyLine, head: emptyHead };

  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const bearing = bearingDeg(prev, last);

  return {
    line: {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'LineString' as const,
            coordinates: pts.map((p) => [p.lng, p.lat]),
          },
        },
      ],
    },
    head: {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: { bearing },
          geometry: {
            type: 'Point' as const,
            coordinates: [last.lng, last.lat],
          },
        },
      ],
    },
  };
}

function collectBoundsPoints(props: MapCanvasProps): LatLng[] {
  const pts: LatLng[] = [];
  for (const r of props.routes) {
    for (const p of r.polyline) pts.push(p);
  }
  if (props.origin) pts.push(props.origin);
  if (props.destination) pts.push(props.destination);
  if (props.waypoints) {
    for (const wp of props.waypoints) pts.push({ lat: wp.lat, lng: wp.lng });
  }
  if (props.decisionPoint) pts.push(props.decisionPoint);
  if (props.vehiclePosition) pts.push(props.vehiclePosition);
  return pts;
}

function buildRoutesGeoJson(
  routes: NormalizedRoute[],
  winningProvider: ProviderId | null | undefined,
) {
  return {
    type: 'FeatureCollection' as const,
    features: routes.map((r) => ({
      type: 'Feature' as const,
      properties: {
        provider: r.provider,
        color: PROVIDER_COLOR[r.provider],
        isWinner: r.provider === winningProvider ? 1 : 0,
      },
      geometry: {
        type: 'LineString' as const,
        coordinates: r.polyline.map((p) => [p.lng, p.lat]),
      },
    })),
  };
}

function buildTrafficGeoJson(
  routes: NormalizedRoute[],
  winningProvider: ProviderId | null | undefined,
  enabled: boolean,
) {
  if (!enabled) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const winner =
    routes.find((r) => r.provider === winningProvider) ?? (routes.length === 1 ? routes[0] : null);
  if (!winner || !winner.trafficSegments || winner.trafficSegments.length === 0) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const fallbackColor = PROVIDER_COLOR[winner.provider];
  const segments = buildTrafficColoredSegments(winner);
  return {
    type: 'FeatureCollection' as const,
    features: segments
      .filter((seg) => seg.coordinates.length >= 2)
      .map((seg) => ({
        type: 'Feature' as const,
        properties: {
          level: seg.level,
          color: TRAFFIC_COLOR_MAP[seg.level] ?? fallbackColor,
        },
        geometry: {
          type: 'LineString' as const,
          coordinates: seg.coordinates.map((p) => [p.lng, p.lat]),
        },
      })),
  };
}

function SvgFallbackMap({
  routes,
  winningProvider,
  decisionPoint,
  vehiclePosition,
  vehicleHeadingDeg = 0,
  origin,
  destination,
  waypoints = [],
  safetyAlerts = [],
  pinDropEnabled,
  onPinDrop,
  height,
  fullBleed,
  theme = 'night',
  onRetryTiles,
  fallbackReason,
}: MapCanvasProps & { onRetryTiles: () => void; fallbackReason: string }) {
  const width = 420;
  const vbHeight = 320;
  const pad = 28;

  const bounds = useMemo(() => {
    const pts = collectBoundsPoints({
      routes,
      winningProvider,
      decisionPoint,
      vehiclePosition,
      origin,
      destination,
      waypoints,
    });
    if (pts.length === 0) {
      return {
        minLat: DEFAULT_CENTER.lat - 0.03,
        maxLat: DEFAULT_CENTER.lat + 0.03,
        minLng: DEFAULT_CENTER.lng - 0.04,
        maxLng: DEFAULT_CENTER.lng + 0.04,
      };
    }
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const latSpan = maxLat - minLat;
    const lngSpan = maxLng - minLng;
    const extraLat = latSpan < 0.002 ? FALLBACK_BOUNDS_PAD : latSpan * 0.14;
    const extraLng = lngSpan < 0.002 ? FALLBACK_BOUNDS_PAD : lngSpan * 0.14;
    return {
      minLat: minLat - extraLat,
      maxLat: maxLat + extraLat,
      minLng: minLng - extraLng,
      maxLng: maxLng + extraLng,
    };
  }, [routes, winningProvider, decisionPoint, vehiclePosition, origin, destination, waypoints]);

  const project = (pt: LatLng) => {
    const x =
      pad +
      ((pt.lng - bounds.minLng) / Math.max(1e-6, bounds.maxLng - bounds.minLng)) *
        (width - pad * 2);
    const y =
      pad +
      (1 - (pt.lat - bounds.minLat) / Math.max(1e-6, bounds.maxLat - bounds.minLat)) *
        (vbHeight - pad * 2);
    return { x, y };
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pinDropEnabled || !onPinDrop) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * width;
    const ry = ((e.clientY - rect.top) / rect.height) * vbHeight;
    const lng =
      bounds.minLng +
      ((rx - pad) / (width - pad * 2)) * (bounds.maxLng - bounds.minLng);
    const lat =
      bounds.minLat +
      (1 - (ry - pad) / (vbHeight - pad * 2)) * (bounds.maxLat - bounds.minLat);
    onPinDrop({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
  };

  const orderedRoutes = [...routes].sort((a, b) => {
    if (a.provider === winningProvider) return 1;
    if (b.provider === winningProvider) return -1;
    return 0;
  });

  const winnerRoute = routes.find((r) => r.provider === winningProvider);
  const trafficSegs = winnerRoute ? buildTrafficColoredSegments(winnerRoute) : [];

  return (
    <div
      className="map-shell"
      style={{
        height: typeof height === 'number' ? `${height}px` : height ?? '260px',
        borderRadius: fullBleed ? 0 : undefined,
        border: fullBleed ? 'none' : undefined,
        background:
          theme === 'day'
            ? 'radial-gradient(circle at 50% 35%, #f1f5f9 0%, #e2e8f0 70%, #cbd5e1 100%)'
            : 'radial-gradient(circle at 50% 35%, #16223d 0%, #0b1222 70%, #070b15 100%)',
      }}
    >
      <div className="map-badge-overlay">
        <span className="pill" title={fallbackReason}>
          <Layers size={12} /> SVG 폴백 지도
        </span>
        <button
          type="button"
          className="pill"
          style={{ cursor: 'pointer' }}
          onClick={onRetryTiles}
          aria-label="3D 벡터 지도 다시 시도"
        >
          <RotateCcw size={12} /> 재시도
        </button>
      </div>

      <svg
        viewBox={`0 0 ${width} ${vbHeight}`}
        preserveAspectRatio="xMidYMid meet"
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: pinDropEnabled ? 'crosshair' : 'default',
        }}
        onClick={handleSvgClick}
      >
        <defs>
          <pattern id="nv-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="rgba(148,163,184,0.12)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={width} height={vbHeight} fill="url(#nv-grid)" />

        {orderedRoutes.map((route) => {
          const isWinner = route.provider === winningProvider;
          const d = route.polyline
            .map((pt, i) => {
              const p = project(pt);
              return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <g key={route.provider}>
              {isWinner && (
                <path
                  d={d}
                  fill="none"
                  stroke={PROVIDER_COLOR[route.provider]}
                  strokeOpacity={0.28}
                  strokeWidth={14}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <path
                d={d}
                fill="none"
                stroke={PROVIDER_COLOR[route.provider]}
                strokeOpacity={isWinner ? 0.95 : 0.65}
                strokeWidth={isWinner ? 5.5 : 3.2}
                strokeDasharray={isWinner ? undefined : '7 5'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {trafficSegs.map((seg, idx) => {
          const d = seg.coordinates
            .map((pt, i) => {
              const p = project(pt);
              return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke={TRAFFIC_COLOR_MAP[seg.level] ?? '#38bdf8'}
              strokeWidth={5.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {waypoints.map((wp, idx) => {
          const p = project(wp);
          return (
            <g key={`wp-${idx}`} transform={`translate(${p.x}, ${p.y})`}>
              <circle r={8} fill="#6366f1" stroke="#ffffff" strokeWidth={2} />
              <text x={0} y={3.5} textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800">
                {idx + 1}
              </text>
            </g>
          );
        })}

        {safetyAlerts.slice(0, 8).map((alert) => {
          const p = project(alert.location);
          const isSchool = alert.type === 'SCHOOL_ZONE';
          return (
            <g key={alert.id} transform={`translate(${p.x}, ${p.y})`}>
              <circle
                r={7}
                fill={isSchool ? '#facc15' : '#ffffff'}
                stroke={isSchool ? '#a16207' : '#ef4444'}
                strokeWidth={2}
              />
              <text
                x={0}
                y={3}
                textAnchor="middle"
                fill="#0f172a"
                fontSize="8"
                fontWeight="800"
              >
                {alert.speedLimitKmh}
              </text>
            </g>
          );
        })}

        {origin && (() => {
          const p = project(origin);
          return (
            <g transform={`translate(${p.x}, ${p.y})`}>
              <circle r={7} fill="#0f172a" stroke="#e2e8f0" strokeWidth={2.5} />
              <text
                x={0}
                y={-12}
                textAnchor="middle"
                fill={theme === 'day' ? '#1e293b' : '#cbd5e1'}
                fontSize="11"
                fontWeight="700"
              >
                출발
              </text>
            </g>
          );
        })()}

        {destination && (() => {
          const p = project(destination);
          return (
            <g transform={`translate(${p.x}, ${p.y})`}>
              <circle r={8} fill="#f43f5e" stroke="#ffffff" strokeWidth={2.5} />
              <text
                x={0}
                y={-13}
                textAnchor="middle"
                fill={theme === 'day' ? '#be123c' : '#fecdd3'}
                fontSize="11"
                fontWeight="700"
              >
                도착
              </text>
            </g>
          );
        })()}

        {decisionPoint && (() => {
          const p = project(decisionPoint);
          return (
            <g transform={`translate(${p.x}, ${p.y})`}>
              <circle r={12} fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth={2} />
              <circle r={4} fill="#e0f2fe" />
            </g>
          );
        })()}

        {vehiclePosition && (() => {
          const p = project(vehiclePosition);
          return (
            <g transform={`translate(${p.x}, ${p.y}) rotate(${vehicleHeadingDeg})`}>
              <circle r={13} fill="rgba(255,255,255,0.22)" />
              <path
                d="M 0 -10 L 8 9 L 0 4 L -8 9 Z"
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={1.5}
              />
            </g>
          );
        })()}
      </svg>

      {pinDropEnabled && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            fontSize: 11,
            background: 'rgba(9,14,26,0.82)',
            padding: '4px 8px',
            borderRadius: 999,
            border: '1px solid var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          지도를 탭해 목적지 핀 지정
        </div>
      )}
    </div>
  );
}

export function MapCanvas(props: MapCanvasProps) {
  const {
    routes,
    winningProvider,
    decisionPoint,
    vehiclePosition,
    vehicleHeadingDeg = 0,
    origin,
    destination,
    waypoints = [],
    safetyAlerts = [],
    speedKmh,
    distanceToTurnM = null,
    trafficColorRoute = true,
    pinDropEnabled = false,
    onPinDrop,
    height = '260px',
    followVehicle = false,
    pitchDeg = 0,
    maxPitch = 68,
    courseUp = false,
    followPadding,
    recenterNonce = 0,
    onUserPan,
    fullBleed = false,
    badgeTopOffsetPx = 338,
    theme = 'night',
    hideMapBadge = false,
    showRouteEtaBubbles = false,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<{
    origin?: maplibregl.Marker;
    dest?: maplibregl.Marker;
    dp?: maplibregl.Marker;
    vehicle?: maplibregl.Marker;
    vehicleArrowEl?: HTMLDivElement | null;
  }>({});
  const dynamicMarkersRef = useRef<maplibregl.Marker[]>([]);

  // Latest prop refs for event callbacks
  const themeRef = useRef(theme);
  const onPinDropRef = useRef(onPinDrop);
  const pinDropEnabledRef = useRef(pinDropEnabled);
  const onUserPanRef = useRef(onUserPan);
  const lastAppliedVectorThemeRef = useRef<'day' | 'night'>(theme);
  const offroadVisibleRef = useRef(false);
  const lastVehiclePoseRef = useRef<{ lat: number; lng: number; rot: number } | null>(null);
  const lastCameraRef = useRef<{
    lat: number;
    lng: number;
    zoom: number;
    bearing: number;
    pitch: number;
    recenterNonce: number;
  } | null>(null);
  const lastBoundsKeyRef = useRef('');

  themeRef.current = theme;
  onPinDropRef.current = onPinDrop;
  pinDropEnabledRef.current = pinDropEnabled;
  onUserPanRef.current = onUserPan;

  const [renderMode, setRenderMode] = useState<RenderMode>('vector');
  const [fallbackReason, setFallbackReason] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [styleEpoch, setStyleEpoch] = useState(0);

  // Runs STRICTLY ONCE per style.load (never on GPS ticks): patches Korean labels, 3D buildings, icons & base layers
  const setupStyleLayersOnce = (map: maplibregl.Map, mode: RenderMode) => {
    const activeTheme = themeRef.current;

    // 1. Force pure Korean vector labels (avoid Romanized English 'DONGTANSILLICHEON-RO') & soften 3D buildings
    if (mode === 'vector') {
      try {
        const styleLayers = map.getStyle()?.layers ?? [];
        let mutated = 0;
        for (const layer of styleLayers) {
          if (
            layer.type === 'symbol' &&
            layer.layout &&
            'text-field' in layer.layout &&
            !/(shield|motorway|housenumber|routes-winner-arrows|turn-arrow)/i.test(layer.id)
          ) {
            map.setLayoutProperty(layer.id, 'text-field', [
              'coalesce',
              ['get', 'name:ko'],
              ['get', 'name:nonlatin'],
              ['get', 'name'],
              ['get', 'name:latin'],
            ]);
            mutated += 1;
          }
        }
        if (activeTheme === 'night') {
          mutated += applyNightContrastOverrides(map);
        }
        if (map.getLayer('building-3d')) {
          map.setPaintProperty(
            'building-3d',
            'fill-extrusion-opacity',
            activeTheme === 'day' ? 0.26 : 0.22,
          );
          if (activeTheme === 'night') {
            map.setPaintProperty('building-3d', 'fill-extrusion-height', [
              'min',
              ['coalesce', ['get', 'render_height'], 10],
              24,
            ]);
            mutated += 1;
          }
          map.setLayerZoomRange('building-3d', 16.2, 24);
          mutated += 2;
        }
        if (mutated > 0) {
          energyProfiler.recordStyleMutation(mutated, 'init');
        }
      } catch {
        // Ignore if style schema differs
      }
    }

    // 2. Inject subtle 3D buildings into dark OpenFreeMap style (liberty already includes building-3d)
    if (
      mode === 'vector' &&
      activeTheme === 'night' &&
      !map.getLayer('building-3d') &&
      map.getSource('openmaptiles')
    ) {
      try {
        const layers = map.getStyle()?.layers ?? [];
        const firstSymbolId = layers.find((l) => l.type === 'symbol')?.id;
        map.addLayer(
          {
            id: 'building-3d',
            type: 'fill-extrusion',
            source: 'openmaptiles',
            'source-layer': 'building',
            minzoom: 16.2,
            paint: {
              'fill-extrusion-color': [
                'interpolate',
                ['linear'],
                ['coalesce', ['get', 'render_height'], 12],
                0,
                '#2a3a52',
                16,
                '#3b4f6e',
                24,
                '#4b6385',
              ],
              'fill-extrusion-height': ['min', ['coalesce', ['get', 'render_height'], 10], 24],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.22,
            },
          },
          firstSymbolId,
        );
        energyProfiler.recordStyleMutation(1, 'init');
      } catch {
        // Ignore if style schema lacks openmaptiles building source-layer
      }
    }

    // 3. Register chevron & corner turn arrowhead images
    if (!map.hasImage('nv-chevron')) {
      const chevron = createChevronImageData();
      if (chevron) {
        try {
          map.addImage('nv-chevron', chevron);
        } catch {
          // Ignore duplicate addImage race
        }
      }
    }
    if (!map.hasImage('nv-turn-head')) {
      const head = createTurnHeadImageData();
      if (head) {
        try {
          map.addImage('nv-turn-head', head);
        } catch {
          // Ignore duplicate addImage race
        }
      }
    }

    const emptyFc = { type: 'FeatureCollection' as const, features: [] };

    if (!map.getSource('offroad-connector')) {
      map.addSource('offroad-connector', { type: 'geojson', data: emptyFc });
      map.addLayer({
        id: 'offroad-connector-line',
        type: 'line',
        source: 'offroad-connector',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': activeTheme === 'day' ? '#64748b' : '#cbd5e1',
          'line-width': 3,
          'line-opacity': 0.85,
          'line-dasharray': [2, 2],
        },
      });
    }

    if (!map.getSource('routes')) {
      map.addSource('routes', { type: 'geojson', data: emptyFc });
      map.addLayer({
        id: 'routes-other',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'isWinner'], 0],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 4,
          'line-opacity': 0.65,
          'line-dasharray': [2, 1.4],
        },
      });
      map.addLayer({
        id: 'routes-winner-glow',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'isWinner'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 15,
          'line-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'routes-winner-casing',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'isWinner'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': activeTheme === 'day' ? '#ffffff' : '#0f172a',
          'line-width': 10.5,
          'line-opacity': 0.9,
        },
      });
      map.addLayer({
        id: 'routes-winner',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'isWinner'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 7,
          'line-opacity': 0.98,
        },
      });
    }

    if (!map.getSource('routes-traffic')) {
      map.addSource('routes-traffic', { type: 'geojson', data: emptyFc });
      map.addLayer({
        id: 'routes-traffic-line',
        type: 'line',
        source: 'routes-traffic',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 7,
          'line-opacity': 0.98,
        },
      });
    }

    if (!map.getLayer('routes-winner-arrows') && map.hasImage('nv-chevron')) {
      try {
        map.addLayer({
          id: 'routes-winner-arrows',
          type: 'symbol',
          source: 'routes',
          filter: ['==', ['get', 'isWinner'], 1],
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 56,
            'icon-image': 'nv-chevron',
            'icon-size': 0.72,
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: {
            'icon-opacity': 0.92,
          },
        });
      } catch {
        // Ignore symbol placement failure on unsupported styles
      }
    }

    if (!map.getSource('turn-arrow-line')) {
      map.addSource('turn-arrow-line', { type: 'geojson', data: emptyFc });
      map.addLayer({
        id: 'turn-arrow-casing',
        type: 'line',
        source: 'turn-arrow-line',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0f172a',
          'line-width': 11,
          'line-opacity': 0.88,
        },
      });
      map.addLayer({
        id: 'turn-arrow-body',
        type: 'line',
        source: 'turn-arrow-line',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 6.5,
          'line-opacity': 0.98,
        },
      });
    }

    if (!map.getSource('turn-arrow-head')) {
      map.addSource('turn-arrow-head', { type: 'geojson', data: emptyFc });
      if (map.hasImage('nv-turn-head')) {
        try {
          map.addLayer({
            id: 'turn-arrow-head-symbol',
            type: 'symbol',
            source: 'turn-arrow-head',
            layout: {
              'icon-image': 'nv-turn-head',
              'icon-size': 0.85,
              'icon-rotate': ['get', 'bearing'],
              'icon-rotation-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            },
          });
        } catch {
          // ignore
        }
      }
    }

    offroadVisibleRef.current = false;
  };

  // Initialize MapLibre GL map (re-initializes only when renderMode degrades or user retries)
  useEffect(() => {
    if (renderMode === 'svg') {
      energyProfiler.setGpuMetrics({
        pixelRatio: 1,
        canvasWidth: 0,
        canvasHeight: 0,
        renderMode: 'svg',
      });
      return;
    }
    if (!containerRef.current) return;

    let errorCount = 0;
    let loadedAny = false;
    let disposed = false;
    let map: maplibregl.Map | null = null;
    setMapReady(false);
    lastVehiclePoseRef.current = null;
    lastCameraRef.current = null;
    lastBoundsKeyRef.current = '';

    const degrade = (reason: string, forceSvg = false) => {
      if (disposed) return;
      if (forceSvg || renderMode === 'raster') {
        setFallbackReason(reason);
        setRenderMode('svg');
      } else {
        setFallbackReason(reason);
        setRenderMode('raster');
      }
    };

    // Cap pixelRatio at 2x to cut iPhone 3x Retina WebGL fragment load by 55.6% while preserving crisp vector text
    const cappedPixelRatio = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      2,
    );

    const initialStyle =
      renderMode === 'vector'
        ? themeRef.current === 'day'
          ? VECTOR_STYLE_DAY
          : VECTOR_STYLE_NIGHT
        : createRasterStyle(themeRef.current);
    lastAppliedVectorThemeRef.current = themeRef.current;

    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: initialStyle,
        center: [
          vehiclePosition?.lng ?? origin?.lng ?? DEFAULT_CENTER.lng,
          vehiclePosition?.lat ?? origin?.lat ?? DEFAULT_CENTER.lat,
        ],
        zoom: followVehicle ? 15.6 : 12.5,
        pitch: pitchDeg,
        maxPitch,
        pixelRatio: cappedPixelRatio,
        fadeDuration: 0,
        maxTileCacheSize: 40,
        attributionControl: { compact: true },
      });
    } catch {
      degrade('WebGL 지도를 초기화할 수 없어 SVG 폴백으로 전환했습니다.', true);
      return;
    }

    mapRef.current = map;

    const reportCanvasSize = () => {
      if (!map) return;
      const canvas = map.getCanvas();
      energyProfiler.setGpuMetrics({
        pixelRatio: cappedPixelRatio,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        renderMode,
      });
    };

    map.on('style.load', () => {
      if (disposed || !map) return;
      loadedAny = true;
      setMapReady(true);
      setupStyleLayersOnce(map, renderMode);
      if (fullBleed) {
        map
          .getContainer()
          .querySelector('.maplibregl-ctrl-attrib')
          ?.classList.remove('maplibregl-compact-show');
      }
      reportCanvasSize();
      setStyleEpoch((n) => n + 1);
    });

    map.on('resize', reportCanvasSize);

    map.on('data', (e) => {
      if (e.dataType === 'source' && e.isSourceLoaded) {
        if (renderMode === 'raster' && e.sourceId === 'osm') {
          loadedAny = true;
          setMapReady(true);
        } else if (renderMode === 'vector' && e.sourceId !== 'routes' && e.sourceId !== 'routes-traffic') {
          loadedAny = true;
          setMapReady(true);
        }
      }
    });

    map.on('error', (evt) => {
      const msg = evt?.error?.message ?? '';
      if (/worker/i.test(msg)) {
        degrade('지도 워커 초기화 실패로 SVG 폴백 지도로 전환했습니다.', true);
        return;
      }
      errorCount += 1;
      if (errorCount >= 3 && !loadedAny) {
        degrade(
          renderMode === 'vector'
            ? '3D 벡터 스타일 연결 실패로 OSM 래스터 지도로 폴백했습니다.'
            : '타일 서버 연결 실패로 SVG 폴백 지도로 전환했습니다.',
        );
      }
    });

    map.on('click', (e) => {
      if (!pinDropEnabledRef.current || !onPinDropRef.current) return;
      onPinDropRef.current({
        lat: Number(e.lngLat.lat.toFixed(6)),
        lng: Number(e.lngLat.lng.toFixed(6)),
      });
    });

    map.on('dragstart', (e) => {
      if (e.originalEvent) onUserPanRef.current?.();
    });

    const onVisibility = () => {
      if (disposed || !map) return;
      if (document.hidden) {
        map.stop();
        energyProfiler.setMapPausedHidden(true);
      } else {
        energyProfiler.setMapPausedHidden(false);
        map.resize();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    const timeout = window.setTimeout(() => {
      if (!loadedAny) {
        degrade(
          renderMode === 'vector'
            ? '3D 벡터 타일 응답 지연으로 OSM 래스터 지도로 폴백했습니다.'
            : '지도 타일 응답 지연으로 SVG 폴백 지도로 전환했습니다.',
        );
      }
    }, renderMode === 'vector' ? 6000 : 4500);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      markersRef.current.origin?.remove();
      markersRef.current.dest?.remove();
      markersRef.current.dp?.remove();
      markersRef.current.vehicle?.remove();
      markersRef.current = {};
      dynamicMarkersRef.current.forEach((m) => m.remove());
      dynamicMarkersRef.current = [];
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderMode, retryToken]);

  // Switch OpenFreeMap day/night vector style cleanly only when theme actually changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg') return;
    if (renderMode === 'vector' && lastAppliedVectorThemeRef.current !== theme) {
      lastAppliedVectorThemeRef.current = theme;
      map.setStyle(theme === 'day' ? VECTOR_STYLE_DAY : VECTOR_STYLE_NIGHT);
    } else if (renderMode === 'raster' && map.isStyleLoaded() && map.getLayer('osm-tiles')) {
      map.setPaintProperty('osm-tiles', 'raster-brightness-max', theme === 'day' ? 1.0 : 0.58);
      map.setPaintProperty('osm-tiles', 'raster-brightness-min', theme === 'day' ? 0.0 : 0.04);
      map.setPaintProperty('osm-tiles', 'raster-saturation', theme === 'day' ? 0.0 : -0.55);
      map.setPaintProperty('osm-tiles', 'raster-contrast', theme === 'day' ? 0.05 : 0.18);
      energyProfiler.recordStyleMutation(4);
    }
  }, [theme, renderMode]);

  // Effect A: Sync routes + traffic GeoJSON ONLY when route content, winner, traffic flag, or styleEpoch actually change
  const routesSig = useMemo(
    () =>
      routes
        .map(
          (r) =>
            `${r.provider}:${r.fetchedAt}:${r.polyline.length}:${r.summary.totalDistanceM}:${r.trafficSegments?.length ?? 0}`,
        )
        .join('|'),
    [routes],
  );
  const routesPopulatedRef = useRef(false);
  const turnArrowPopulatedRef = useRef(false);

  useEffect(() => {
    routesPopulatedRef.current = false;
    turnArrowPopulatedRef.current = false;
    offroadVisibleRef.current = false;
  }, [styleEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg' || styleEpoch === 0) return;
    const routesSrc = map.getSource('routes') as maplibregl.GeoJSONSource | undefined;
    const trafficSrc = map.getSource('routes-traffic') as maplibregl.GeoJSONSource | undefined;
    if (!routesSrc || !trafficSrc) return;

    const hasRoutes = routes.length > 0;
    if (!hasRoutes && !routesPopulatedRef.current) return;
    routesPopulatedRef.current = hasRoutes;

    routesSrc.setData(buildRoutesGeoJson(routes, winningProvider));
    trafficSrc.setData(buildTrafficGeoJson(routes, winningProvider, trafficColorRoute));
    energyProfiler.recordGeoJsonSetData(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routesSig, winningProvider, trafficColorRoute, renderMode, styleEpoch]);

  // Effect B: Sync road-surface corner turn arrow ONLY when decisionPoint or routes actually change
  const decisionPointKey = decisionPoint
    ? `${decisionPoint.lat.toFixed(5)},${decisionPoint.lng.toFixed(5)}`
    : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg' || styleEpoch === 0) return;
    const lineSrc = map.getSource('turn-arrow-line') as maplibregl.GeoJSONSource | undefined;
    const headSrc = map.getSource('turn-arrow-head') as maplibregl.GeoJSONSource | undefined;
    if (!lineSrc || !headSrc) return;

    const turnArrow = buildTurnArrowGeoJson(decisionPoint, routes, winningProvider);
    const hasArrow = turnArrow.line.features.length > 0 || turnArrow.head.features.length > 0;
    if (!hasArrow && !turnArrowPopulatedRef.current) return;
    turnArrowPopulatedRef.current = hasArrow;

    lineSrc.setData(turnArrow.line);
    headSrc.setData(turnArrow.head);
    energyProfiler.recordGeoJsonSetData(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decisionPointKey, routesSig, winningProvider, renderMode, styleEpoch]);

  // Effect C: Sync dashed offroad connector ONLY when off-road (>18m) or clearing back onto road
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg' || styleEpoch === 0) return;
    const src = map.getSource('offroad-connector') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;

    const connectorData = buildOffroadConnectorGeoJson(vehiclePosition, routes, winningProvider);
    const hasConnector = connectorData.features.length > 0;
    if (!hasConnector && !offroadVisibleRef.current) {
      return;
    }
    offroadVisibleRef.current = hasConnector;
    src.setData(connectorData);
    energyProfiler.recordGeoJsonSetData(1);
  }, [vehiclePosition, routes, winningProvider, renderMode, styleEpoch]);

  // Effect D: Sync static markers (origin/dest/dp) & vehicle marker without innerHTML rewrites
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg') return;

    const ensureStaticMarker = (
      key: 'origin' | 'dest' | 'dp',
      point: LatLng | null | undefined,
      html: string,
    ) => {
      if (!point) {
        markersRef.current[key]?.remove();
        delete markersRef.current[key];
        return;
      }
      if (!markersRef.current[key]) {
        const el = document.createElement('div');
        el.innerHTML = html;
        markersRef.current[key] = new maplibregl.Marker({ element: el })
          .setLngLat([point.lng, point.lat])
          .addTo(map);
        energyProfiler.recordDomMarkerCreate(1);
      } else {
        markersRef.current[key]!.setLngLat([point.lng, point.lat]);
      }
    };

    ensureStaticMarker(
      'origin',
      origin,
      '<div style="width:14px;height:14px;border-radius:999px;background:#0f172a;border:3px solid #e2e8f0;box-shadow:0 0 8px rgba(0,0,0,.6)"></div>',
    );
    ensureStaticMarker(
      'dest',
      destination,
      '<div style="width:16px;height:16px;border-radius:999px;background:#f43f5e;border:3px solid #fff;box-shadow:0 0 10px rgba(244,63,94,.7)"></div>',
    );
    ensureStaticMarker(
      'dp',
      decisionPoint,
      '<div style="width:20px;height:20px;border-radius:999px;background:rgba(56,189,248,.22);border:2px solid #38bdf8;display:flex;align-items:center;justify-content:center"><div style="width:6px;height:6px;border-radius:999px;background:#e0f2fe"></div></div>',
    );

    if (!vehiclePosition) {
      markersRef.current.vehicle?.remove();
      delete markersRef.current.vehicle;
      markersRef.current.vehicleArrowEl = null;
      lastVehiclePoseRef.current = null;
      return;
    }

    const arrowRotation = Math.round(courseUp ? 0 : vehicleHeadingDeg);
    if (!markersRef.current.vehicle) {
      const outer = document.createElement('div');
      const inner = document.createElement('div');
      inner.style.cssText = `transform:rotate(${arrowRotation}deg);width:34px;height:34px;border-radius:999px;background:rgba(255,255,255,0.92);border:2.5px solid #2563eb;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(15,23,42,0.55);will-change:transform`;
      inner.innerHTML =
        '<svg width="20" height="20" viewBox="0 0 24 24"><path d="M12 3L19 20L12 16L5 20Z" fill="#2563eb" stroke="#0f172a" stroke-width="1.2"/></svg>';
      outer.appendChild(inner);
      markersRef.current.vehicle = new maplibregl.Marker({ element: outer })
        .setLngLat([vehiclePosition.lng, vehiclePosition.lat])
        .addTo(map);
      markersRef.current.vehicleArrowEl = inner;
      lastVehiclePoseRef.current = {
        lat: vehiclePosition.lat,
        lng: vehiclePosition.lng,
        rot: arrowRotation,
      };
      energyProfiler.recordDomMarkerCreate(1);
    } else {
      const prev = lastVehiclePoseRef.current;
      const moved = prev ? haversineDistanceM(prev, vehiclePosition) : Infinity;
      const rotDiff = prev ? Math.abs(signedAngleDiffDeg(prev.rot, arrowRotation)) : Infinity;
      if (moved >= 0.5) {
        markersRef.current.vehicle.setLngLat([vehiclePosition.lng, vehiclePosition.lat]);
      }
      if (rotDiff >= 2 && markersRef.current.vehicleArrowEl) {
        markersRef.current.vehicleArrowEl.style.transform = `rotate(${arrowRotation}deg)`;
      }
      if (moved >= 0.5 || rotDiff >= 2) {
        lastVehiclePoseRef.current = {
          lat: vehiclePosition.lat,
          lng: vehiclePosition.lng,
          rot: arrowRotation,
        };
      }
    }
  }, [origin, destination, decisionPoint, vehiclePosition, vehicleHeadingDeg, courseUp, renderMode, retryToken]);

  // Effect E: Sync waypoint & safety alert DOM markers ONLY when waypoints or safetyAlerts actually change
  const dynamicMarkersKey = useMemo(() => {
    const wpPart = waypoints.map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`).join('|');
    const safePart = safetyAlerts
      .slice(0, 14)
      .map((a) => `${a.id}:${a.type}:${a.speedLimitKmh}`)
      .join('|');
    const bubblePart = showRouteEtaBubbles
      ? routes
          .map(
            (r) =>
              `${r.provider}:${Math.round(r.summary.totalDurationSec)}:${r.provider === winningProvider ? 1 : 0}:${r.polyline.length}`,
          )
          .join(',')
      : '';
    return `${wpPart}#${safePart}#${bubblePart}`;
  }, [waypoints, safetyAlerts, showRouteEtaBubbles, routes, winningProvider]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg') return;

    dynamicMarkersRef.current.forEach((m) => m.remove());
    dynamicMarkersRef.current = [];

    waypoints.forEach((wp, idx) => {
      const el = document.createElement('div');
      el.innerHTML = `<div style="width:22px;height:22px;border-radius:999px;background:#4f46e5;color:#fff;font-size:11px;font-weight:800;border:2px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.45)">${idx + 1}</div>`;
      dynamicMarkersRef.current.push(
        new maplibregl.Marker({ element: el }).setLngLat([wp.lng, wp.lat]).addTo(map),
      );
    });

    const cappedAlerts = safetyAlerts.slice(0, 14);
    cappedAlerts.forEach((alert) => {
      const el = document.createElement('div');
      const isSchool = alert.type === 'SCHOOL_ZONE';
      const isBump = alert.type === 'SPEED_BUMP';
      el.innerHTML = isSchool
        ? `<div title="${alert.name}" style="width:24px;height:24px;border-radius:6px;background:#facc15;color:#0f172a;font-size:10px;font-weight:900;border:2px solid #dc2626;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.4)">30</div>`
        : isBump
          ? `<div title="${alert.name}" style="width:20px;height:20px;border-radius:5px;background:#facc15;color:#0f172a;font-size:10px;font-weight:900;border:2px solid #dc2626;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 5px rgba(0,0,0,0.35)">▲</div>`
          : `<div title="${alert.name}" style="width:24px;height:24px;border-radius:999px;background:#ffffff;color:#0f172a;font-size:10px;font-weight:900;border:3px solid #ef4444;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.45)">${alert.speedLimitKmh}</div>`;
      dynamicMarkersRef.current.push(
        new maplibregl.Marker({ element: el })
          .setLngLat([alert.location.lng, alert.location.lat])
          .addTo(map),
      );
    });

    let bubbleCount = 0;
    if (showRouteEtaBubbles && routes.length > 0) {
      const fractions = [0.28, 0.52, 0.74];
      routes.forEach((route, idx) => {
        if (route.polyline.length < 2) return;
        const frac = fractions[idx % fractions.length];
        const ptIdx = Math.max(
          0,
          Math.min(route.polyline.length - 1, Math.floor((route.polyline.length - 1) * frac)),
        );
        const pt = route.polyline[ptIdx];
        const isWin = route.provider === winningProvider;
        const color = PROVIDER_COLOR[route.provider];
        const label = `${PROVIDER_LABEL_KO[route.provider]} ${formatDurationKo(route.summary.totalDurationSec)}`;
        const el = document.createElement('div');
        el.className = `route-eta-bubble${isWin ? ' winner' : ''}`;
        el.style.borderColor = color;
        el.style.color = isWin ? '#f8fafc' : '#e2e8f0';
        el.textContent = label;
        dynamicMarkersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat([pt.lng, pt.lat])
            .addTo(map),
        );
        bubbleCount += 1;
      });
    }

    const createdCount = waypoints.length + cappedAlerts.length + bubbleCount;
    if (createdCount > 0) {
      energyProfiler.recordDomMarkerCreate(createdCount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dynamicMarkersKey, renderMode, retryToken]);

  // Effect F: Camera tracking (with stationary jitter gate & hidden-tab pause) or overview fitBounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderMode === 'svg') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (followVehicle && vehiclePosition) {
      const dynamicZoom = computeDynamicDriveZoom(
        typeof speedKmh === 'number' ? speedKmh : 45,
        distanceToTurnM,
        pitchDeg > 0,
      );
      const targetBearing = courseUp ? vehicleHeadingDeg : 0;
      const prev = lastCameraRef.current;
      if (prev) {
        const movedM = haversineDistanceM(prev, vehiclePosition);
        const bearingDiff = Math.abs(signedAngleDiffDeg(prev.bearing, targetBearing));
        const zoomDiff = Math.abs(prev.zoom - dynamicZoom);
        if (
          prev.recenterNonce === recenterNonce &&
          prev.pitch === pitchDeg &&
          movedM < 2.5 &&
          bearingDiff < 4 &&
          zoomDiff < 0.15
        ) {
          energyProfiler.recordCameraEase(true);
          return;
        }
      }
      lastCameraRef.current = {
        lat: vehiclePosition.lat,
        lng: vehiclePosition.lng,
        zoom: dynamicZoom,
        bearing: targetBearing,
        pitch: pitchDeg,
        recenterNonce,
      };
      map.easeTo({
        center: [vehiclePosition.lng, vehiclePosition.lat],
        zoom: dynamicZoom,
        pitch: pitchDeg,
        bearing: targetBearing,
        padding: followPadding ?? { top: 0, bottom: 0, left: 0, right: 0 },
        duration: 320,
      });
      energyProfiler.recordCameraEase(false);
    } else if (!followVehicle) {
      const pts = collectBoundsPoints({
        routes,
        origin,
        destination,
        waypoints,
        decisionPoint,
        vehiclePosition,
      });
      if (pts.length === 0) return;
      const boundsKey = `${recenterNonce}:${pts.length}:${pts[0].lat.toFixed(4)},${pts[0].lng.toFixed(4)}:${pts[pts.length - 1].lat.toFixed(4)},${pts[pts.length - 1].lng.toFixed(4)}`;
      if (boundsKey === lastBoundsKeyRef.current) return;

      if (routes.length > 0 && recenterNonce === 0 && markersRef.current.vehicle) {
        return;
      }
      lastBoundsKeyRef.current = boundsKey;
      if (pts.length >= 2) {
        const bounds = new maplibregl.LngLatBounds();
        for (const p of pts) bounds.extend([p.lng, p.lat]);
        map.fitBounds(bounds, { padding: 36, maxZoom: 15.5, duration: 300 });
        energyProfiler.recordCameraEase(false);
      } else if (pts.length === 1) {
        map.easeTo({ center: [pts[0].lng, pts[0].lat], zoom: 14.8, duration: 220 });
        energyProfiler.recordCameraEase(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    followVehicle,
    vehiclePosition,
    vehicleHeadingDeg,
    speedKmh,
    distanceToTurnM,
    pitchDeg,
    courseUp,
    followPadding,
    recenterNonce,
    routes,
    origin,
    destination,
    waypoints,
    decisionPoint,
    renderMode,
    retryToken,
  ]);

  if (renderMode === 'svg') {
    return (
      <SvgFallbackMap
        {...props}
        fallbackReason={fallbackReason}
        onRetryTiles={() => {
          setMapReady(false);
          setRenderMode('vector');
          setRetryToken((n) => n + 1);
        }}
      />
    );
  }

  const badgeLabel = !mapReady
    ? '3D 지도 불러오는 중…'
    : renderMode === 'vector'
      ? pitchDeg > 0
        ? '3D 벡터'
        : '2D 벡터'
      : 'OSM 지도';

  return (
    <div
      className="map-shell"
      style={{
        height: typeof height === 'number' ? `${height}px` : height,
        borderRadius: fullBleed ? 0 : undefined,
        border: fullBleed ? 'none' : undefined,
      }}
    >
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          cursor: pinDropEnabled ? 'crosshair' : 'grab',
        }}
      />
      {!hideMapBadge && (
        <div
          className="map-badge-overlay"
          style={
            fullBleed
              ? { top: `calc(${badgeTopOffsetPx}px + env(safe-area-inset-top))`, left: 12, right: 'auto' }
              : undefined
          }
        >
          <span className="pill" style={{ fontSize: 10, padding: '3px 8px' }}>
            <Layers size={11} /> {badgeLabel}
          </span>
        </div>
      )}
      {pinDropEnabled && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            zIndex: 5,
            fontSize: 11,
            background: 'rgba(9,14,26,0.85)',
            padding: '4px 8px',
            borderRadius: 999,
            border: '1px solid var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          지도를 탭해 목적지 핀 지정
        </div>
      )}
    </div>
  );
}
