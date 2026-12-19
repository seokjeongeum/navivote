import type { LatLng, NormalizedRoute, ProviderId } from '@navivote/consensus';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Layers, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PROVIDER_COLOR } from '../services/format';

// Explicitly configure worker URL so Vite dev & production builds resolve the MapLibre v6 worker cleanly
maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface MapCanvasProps {
  routes: NormalizedRoute[];
  winningProvider?: ProviderId | null;
  decisionPoint?: LatLng | null;
  vehiclePosition?: LatLng | null;
  vehicleHeadingDeg?: number;
  origin?: LatLng | null;
  destination?: LatLng | null;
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
}

const DEFAULT_CENTER: LatLng = { lat: 37.49795, lng: 127.02763 };
const FALLBACK_BOUNDS_PAD = 0.008;

function collectBoundsPoints(props: MapCanvasProps): LatLng[] {
  const pts: LatLng[] = [];
  for (const r of props.routes) {
    for (const p of r.polyline) pts.push(p);
  }
  if (props.origin) pts.push(props.origin);
  if (props.destination) pts.push(props.destination);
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

function SvgFallbackMap({
  routes,
  winningProvider,
  decisionPoint,
  vehiclePosition,
  vehicleHeadingDeg = 0,
  origin,
  destination,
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
  }, [routes, winningProvider, decisionPoint, vehiclePosition, origin, destination]);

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

  // Draw non-winning routes first so winning corridor sits on top
  const orderedRoutes = [...routes].sort((a, b) => {
    if (a.provider === winningProvider) return 1;
    if (b.provider === winningProvider) return -1;
    return 0;
  });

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
          aria-label="OSM 지도 다시 시도"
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
              stroke="rgba(148,163,184,0.1)"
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
                strokeOpacity={isWinner ? 1 : 0.65}
                strokeWidth={isWinner ? 5.5 : 3.2}
                strokeDasharray={isWinner ? undefined : '7 5'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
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
                fill="#cbd5e1"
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
                fill="#fecdd3"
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
            bottom: 8,
            left: 8,
            fontSize: 11,
            background: 'rgba(9,14,26,0.8)',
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
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<{
    origin?: maplibregl.Marker;
    dest?: maplibregl.Marker;
    dp?: maplibregl.Marker;
    vehicle?: maplibregl.Marker;
  }>({});
  const onPinDropRef = useRef(onPinDrop);
  const pinDropEnabledRef = useRef(pinDropEnabled);
  const onUserPanRef = useRef(onUserPan);
  onPinDropRef.current = onPinDrop;
  pinDropEnabledRef.current = pinDropEnabled;
  onUserPanRef.current = onUserPan;

  const [useFallback, setUseFallback] = useState(false);
  const [fallbackReason, setFallbackReason] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const [tilesLoaded, setTilesLoaded] = useState(false);

  // Initialize MapLibre GL map once (re-attempted when retryToken increments)
  useEffect(() => {
    if (useFallback || !containerRef.current) return;

    let errorCount = 0;
    let loadedAnyTile = false;
    let disposed = false;
    let map: maplibregl.Map | null = null;

    const triggerFallback = (reason: string) => {
      if (disposed) return;
      setFallbackReason(reason);
      setUseFallback(true);
    };

    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: {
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
        },
        center: [
          origin?.lng ?? DEFAULT_CENTER.lng,
          origin?.lat ?? DEFAULT_CENTER.lat,
        ],
        zoom: 12,
        pitch: pitchDeg,
        maxPitch,
        attributionControl: { compact: true },
      });
    } catch {
      triggerFallback('WebGL 지도를 초기화할 수 없어 SVG 폴백으로 전환했습니다.');
      return;
    }

    mapRef.current = map;

    map.on('load', () => {
      if (disposed || !map) return;
      if (!map.getSource('routes')) {
        map.addSource('routes', {
          type: 'geojson',
          data: buildRoutesGeoJson(routes, winningProvider),
        });
        map.addLayer({
          id: 'routes-other',
          type: 'line',
          source: 'routes',
          filter: ['==', ['get', 'isWinner'], 0],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4,
            'line-opacity': 0.72,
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
            'line-width': 13,
            'line-opacity': 0.25,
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
            'line-width': 6,
            'line-opacity': 0.98,
          },
        });
      }
    });

    map.on('data', (e) => {
      if (e.dataType === 'source' && e.sourceId === 'osm' && e.isSourceLoaded) {
        loadedAnyTile = true;
        setTilesLoaded(true);
      }
    });

    map.on('error', (evt) => {
      const msg = evt?.error?.message ?? '';
      if (/worker/i.test(msg)) {
        triggerFallback('지도 워커 초기화 실패로 SVG 폴백 지도로 전환했습니다.');
        return;
      }
      errorCount += 1;
      if (errorCount >= 3 && !loadedAnyTile) {
        triggerFallback('타일 서버 연결 실패로 SVG 폴백 지도로 전환했습니다.');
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

    const timeout = window.setTimeout(() => {
      if (!loadedAnyTile) {
        triggerFallback('지도 타일 응답 지연으로 SVG 폴백 지도로 전환했습니다.');
      }
    }, 4500);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      Object.values(markersRef.current).forEach((m) => m?.remove());
      markersRef.current = {};
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useFallback, retryToken]);

  // Sync GeoJSON routes & markers whenever props update
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallback) return;

    const updateSource = () => {
      const src = map.getSource('routes') as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(buildRoutesGeoJson(routes, winningProvider));
      }
    };

    if (map.isStyleLoaded()) {
      updateSource();
      if (map.getLayer('osm-tiles')) {
        map.setPaintProperty('osm-tiles', 'raster-brightness-max', theme === 'day' ? 1.0 : 0.58);
        map.setPaintProperty('osm-tiles', 'raster-brightness-min', theme === 'day' ? 0.0 : 0.04);
        map.setPaintProperty('osm-tiles', 'raster-saturation', theme === 'day' ? 0.0 : -0.55);
        map.setPaintProperty('osm-tiles', 'raster-contrast', theme === 'day' ? 0.05 : 0.18);
      }
    } else {
      map.once('load', updateSource);
    }

    const ensureMarker = (
      key: 'origin' | 'dest' | 'dp' | 'vehicle',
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
      } else {
        markersRef.current[key]!.setLngLat([point.lng, point.lat]);
        markersRef.current[key]!.getElement().innerHTML = html;
      }
    };

    ensureMarker(
      'origin',
      origin,
      '<div style="width:14px;height:14px;border-radius:999px;background:#0f172a;border:3px solid #e2e8f0;box-shadow:0 0 8px rgba(0,0,0,.6)"></div>',
    );
    ensureMarker(
      'dest',
      destination,
      '<div style="width:16px;height:16px;border-radius:999px;background:#f43f5e;border:3px solid #fff;box-shadow:0 0 10px rgba(244,63,94,.7)"></div>',
    );
    ensureMarker(
      'dp',
      decisionPoint,
      '<div style="width:20px;height:20px;border-radius:999px;background:rgba(56,189,248,.22);border:2px solid #38bdf8;display:flex;align-items:center;justify-content:center"><div style="width:6px;height:6px;border-radius:999px;background:#e0f2fe"></div></div>',
    );
    ensureMarker(
      'vehicle',
      vehiclePosition,
      `<div style="transform:rotate(${vehicleHeadingDeg}deg);width:24px;height:24px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 1px 4px rgba(0,0,0,.8))"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M12 2L20 21L12 16L4 21Z" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/></svg></div>`,
    );

    if (followVehicle && vehiclePosition) {
      map.easeTo({
        center: [vehiclePosition.lng, vehiclePosition.lat],
        zoom: Math.max(map.getZoom(), courseUp ? 15.2 : 14.3),
        pitch: pitchDeg,
        bearing: courseUp ? vehicleHeadingDeg : 0,
        padding: followPadding ?? { top: 0, bottom: 0, left: 0, right: 0 },
        duration: 500,
      });
    } else if (!followVehicle && routes.length > 0 && recenterNonce === 0) {
      // Keep user's panned view when followVehicle is turned off
      const pts = collectBoundsPoints({ routes, origin, destination, decisionPoint, vehiclePosition });
      if (pts.length >= 2 && !markersRef.current.vehicle) {
        const bounds = new maplibregl.LngLatBounds();
        for (const p of pts) bounds.extend([p.lng, p.lat]);
        map.fitBounds(bounds, { padding: 36, maxZoom: 15.5, duration: 350 });
      }
    } else {
      const pts = collectBoundsPoints({ routes, origin, destination, decisionPoint, vehiclePosition });
      if (pts.length >= 2) {
        const bounds = new maplibregl.LngLatBounds();
        for (const p of pts) bounds.extend([p.lng, p.lat]);
        map.fitBounds(bounds, { padding: 36, maxZoom: 15.5, duration: 350 });
      } else if (pts.length === 1) {
        map.easeTo({ center: [pts[0].lng, pts[0].lat], zoom: 14, duration: 250 });
      }
    }
  }, [
    routes,
    winningProvider,
    decisionPoint,
    vehiclePosition,
    vehicleHeadingDeg,
    origin,
    destination,
    followVehicle,
    pitchDeg,
    courseUp,
    followPadding,
    recenterNonce,
    theme,
    useFallback,
  ]);

  if (useFallback) {
    return (
      <SvgFallbackMap
        {...props}
        fallbackReason={fallbackReason}
        onRetryTiles={() => {
          setTilesLoaded(false);
          setUseFallback(false);
          setRetryToken((n) => n + 1);
        }}
      />
    );
  }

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
      <div
        className="map-badge-overlay"
        style={
          fullBleed
            ? { top: `calc(${badgeTopOffsetPx}px + env(safe-area-inset-top))`, left: 12, right: 'auto' }
            : undefined
        }
      >
        <span className="pill" style={{ fontSize: 10, padding: '3px 8px' }}>
          <Layers size={11} /> {tilesLoaded ? 'OSM 지도' : '지도 불러오는 중…'}
        </span>
      </div>
      {pinDropEnabled && (
        <div
          style={{
            position: 'absolute',
            bottom: 8,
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
