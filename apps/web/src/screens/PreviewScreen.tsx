import {
  haversineDistanceM,
  optimizeWaypointOrder,
  PROVIDER_LABEL_KO,
  summarizeRouteTraffic,
  type LatLng,
  type RoutePreference,
  type WaypointInput,
} from '@navivote/consensus';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Fuel,
  GitCompareArrows,
  ListOrdered,
  MapPin,
  Navigation,
  PlayCircle,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DeepLinkBar } from '../components/DeepLinkBar';
import { MapCanvas } from '../components/MapCanvas';
import { TurnListSheet } from '../components/TurnListSheet';
import { VoterBadges } from '../components/VoterBadges';
import {
  fetchNearbyCheapStations,
  fetchOpinetPrices,
  requestConsensus,
} from '../services/apiClient';
import {
  formatArrivalClockKo,
  formatConsensusStatusKo,
  formatDistanceKo,
  formatDurationKo,
  formatEtaDeltaKo,
  formatTollKo,
  PREFERENCE_LABEL_KO,
  PROVIDER_COLOR,
} from '../services/format';
import {
  DEFAULT_FUEL_CONFIG,
  estimateTripTotalCostKrw,
  FUEL_META,
  resolveEffectiveFuelPrice,
  type OpinetAvgPricesResponse,
  type OpinetNearbyResponse,
} from '../services/tripCost';
import type {
  AppSettings,
  ConsensusResponse,
  DriveMode,
  FavoritePlace,
  TripPlan,
} from '../types/app';

function resolveFavoriteLabel(
  rawName: string,
  point: LatLng,
  favorites: FavoritePlace[],
): string {
  const match = favorites.find(
    (f) => f.location && haversineDistanceM(f.location, point) <= 120,
  );
  return match?.label?.trim() || rawName;
}

interface PreviewScreenProps {
  trip: TripPlan;
  settings: AppSettings;
  favorites?: FavoritePlace[];
  isDestinationFavorite: boolean;
  onToggleDestinationFavorite: () => void;
  onUpdateTripPlan: (next: TripPlan) => void;
  onBack: () => void;
  onStartDrive: (driveMode: DriveMode) => void;
}

const PREFERENCES: RoutePreference[] = ['RECOMMENDED', 'FASTEST', 'TOLL_FREE', 'HIGHWAY_FIRST'];
const CACHE_TTL_MS = 60_000;

export function PreviewScreen({
  trip,
  settings,
  favorites = [],
  isDestinationFavorite,
  onToggleDestinationFavorite,
  onUpdateTripPlan,
  onBack,
  onStartDrive,
}: PreviewScreenProps) {
  const { routes, errors, vote } = trip.consensus;
  const winnerEta = vote.remainingDurationSec;
  const runtimeErrors = errors.filter((e) => e.code !== 'MISSING_KEY' || routes.length === 0);
  const missingKeyErrors =
    routes.length > 0 ? errors.filter((e) => e.code === 'MISSING_KEY') : [];

  const cacheRef = useRef<
    Partial<Record<RoutePreference, { consensus: ConsensusResponse; fetchedAt: number }>>
  >({});
  const [cachedOptions, setCachedOptions] = useState<
    Partial<Record<RoutePreference, ConsensusResponse>>
  >({ [trip.preference]: trip.consensus });
  const [switchingPref, setSwitchingPref] = useState<RoutePreference | null>(null);
  const [updatingWaypoints, setUpdatingWaypoints] = useState(false);
  const [swappingRoute, setSwappingRoute] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [batchComparing, setBatchComparing] = useState(false);
  const [turnListOpen, setTurnListOpen] = useState(false);
  const [fuelPrices, setFuelPrices] = useState<OpinetAvgPricesResponse | null>(null);
  const [nearbyFuel, setNearbyFuel] = useState<OpinetNearbyResponse | null>(null);
  const [loadingNearbyFuel, setLoadingNearbyFuel] = useState(false);
  const [nearbyRadiusM, setNearbyRadiusM] = useState<3000 | 5000>(3000);
  const [nearbySort, setNearbySort] = useState<1 | 2>(1);

  const originDisplayName = useMemo(
    () => resolveFavoriteLabel(trip.originName, trip.origin, favorites),
    [trip.originName, trip.origin, favorites],
  );
  const destDisplayName = useMemo(
    () => resolveFavoriteLabel(trip.destinationName, trip.destination, favorites),
    [trip.destinationName, trip.destination, favorites],
  );

  const fuelConfig = settings.fuelConfig ?? DEFAULT_FUEL_CONFIG;
  const effectiveFuel = useMemo(
    () => resolveEffectiveFuelPrice(fuelConfig, fuelPrices),
    [fuelConfig, fuelPrices],
  );

  useEffect(() => {
    let active = true;
    void fetchOpinetPrices(settings.apiBaseUrl)
      .then((res) => {
        if (active) setFuelPrices(res);
      })
      .catch(() => {
        if (active) setFuelPrices(null);
      });
    return () => {
      active = false;
    };
  }, [settings.apiBaseUrl]);

  const handleLoadNearbyFuel = async (radiusM = nearbyRadiusM, sort = nearbySort) => {
    const prodCode = FUEL_META[fuelConfig.fuelType].opinetProdCode ?? 'B027';
    setLoadingNearbyFuel(true);
    try {
      const res = await fetchNearbyCheapStations({
        apiBaseUrl: settings.apiBaseUrl,
        lat: trip.origin.lat,
        lng: trip.origin.lng,
        prodCode,
        radiusM,
        sort,
      });
      setNearbyFuel(res);
    } catch {
      setNearbyFuel(null);
    } finally {
      setLoadingNearbyFuel(false);
    }
  };

  useEffect(() => {
    cacheRef.current[trip.preference] = {
      consensus: trip.consensus,
      fetchedAt: Date.now(),
    };
    setCachedOptions((prev) => ({ ...prev, [trip.preference]: trip.consensus }));
  }, [trip.preference, trip.consensus]);

  const fetchOption = async (pref: RoutePreference): Promise<ConsensusResponse> => {
    const entry = cacheRef.current[pref];
    if (entry && Date.now() - entry.fetchedAt < CACHE_TTL_MS) {
      return entry.consensus;
    }
    const res = await requestConsensus({
      apiBaseUrl: settings.apiBaseUrl,
      origin: trip.origin,
      destination: trip.destination,
      waypoints: trip.waypoints,
      preference: pref,
      mode: settings.mode,
      scenarioId: trip.scenarioId,
      tieBreakerPolicy: settings.tieBreakerPolicy,
      priorityOrder: settings.priorityOrder,
    });
    cacheRef.current[pref] = { consensus: res, fetchedAt: Date.now() };
    setCachedOptions((prev) => ({ ...prev, [pref]: res }));
    return res;
  };

  const handleSelectPreference = async (pref: RoutePreference) => {
    if (pref === trip.preference) return;
    setSwitchingPref(pref);
    try {
      const consensus = await fetchOption(pref);
      onUpdateTripPlan({ ...trip, preference: pref, consensus });
    } finally {
      setSwitchingPref(null);
    }
  };

  const handleUpdateWaypoints = async (nextWaypoints: WaypointInput[]) => {
    if (updatingWaypoints) return;
    setUpdatingWaypoints(true);
    try {
      const consensus = await requestConsensus({
        apiBaseUrl: settings.apiBaseUrl,
        origin: trip.origin,
        destination: trip.destination,
        waypoints: nextWaypoints,
        preference: trip.preference,
        mode: settings.mode,
        scenarioId: trip.scenarioId,
        tieBreakerPolicy: settings.tieBreakerPolicy,
        priorityOrder: settings.priorityOrder,
      });
      cacheRef.current = { [trip.preference]: { consensus, fetchedAt: Date.now() } };
      setCachedOptions({ [trip.preference]: consensus });
      onUpdateTripPlan({ ...trip, waypoints: nextWaypoints, consensus });
    } finally {
      setUpdatingWaypoints(false);
    }
  };

  const handleSwapOriginDestination = async () => {
    if (swappingRoute || updatingWaypoints || switchingPref !== null) return;
    setSwappingRoute(true);
    setSwapError(null);
    const nextOrigin = trip.destination;
    const nextOriginName = trip.destinationName;
    const nextDestination = trip.origin;
    const nextDestinationName = trip.originName;
    const nextWaypoints = [...trip.waypoints].reverse();
    try {
      const consensus = await requestConsensus({
        apiBaseUrl: settings.apiBaseUrl,
        origin: nextOrigin,
        destination: nextDestination,
        waypoints: nextWaypoints,
        preference: trip.preference,
        mode: settings.mode,
        scenarioId: trip.scenarioId,
        tieBreakerPolicy: settings.tieBreakerPolicy,
        priorityOrder: settings.priorityOrder,
      });
      cacheRef.current = { [trip.preference]: { consensus, fetchedAt: Date.now() } };
      setCachedOptions({ [trip.preference]: consensus });
      setNearbyFuel(null);
      onUpdateTripPlan({
        ...trip,
        origin: nextOrigin,
        originName: nextOriginName,
        destination: nextDestination,
        destinationName: nextDestinationName,
        waypoints: nextWaypoints,
        consensus,
      });
    } catch (err) {
      setSwapError(
        err instanceof Error ? `출발·도착 전환 실패: ${err.message}` : '출발·도착 전환에 실패했습니다.',
      );
    } finally {
      setSwappingRoute(false);
    }
  };

  const moveWaypoint = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= trip.waypoints.length) return;
    const copy = [...trip.waypoints];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    void handleUpdateWaypoints(copy);
  };

  const removeWaypoint = (idx: number) => {
    void handleUpdateWaypoints(trip.waypoints.filter((_, i) => i !== idx));
  };

  const handleOptimizeWaypoints = () => {
    if (trip.waypoints.length < 2) return;
    const result = optimizeWaypointOrder(trip.origin, trip.destination, trip.waypoints);
    if (!result.changed) {
      setOptNotice('이미 최적 경유지 순서입니다.');
      window.setTimeout(() => setOptNotice(null), 2600);
      return;
    }
    setOptNotice(`경유지 최적화 완료 (직선 약 ${(result.savedDistanceM / 1000).toFixed(1)}km 단축)`);
    window.setTimeout(() => setOptNotice(null), 3500);
    void handleUpdateWaypoints(result.ordered);
  };

  const [optNotice, setOptNotice] = useState<string | null>(null);

  const handleBatchCompare = async () => {
    setBatchComparing(true);
    try {
      const targets: RoutePreference[] = ['RECOMMENDED', 'FASTEST', 'TOLL_FREE'];
      await Promise.allSettled(targets.map((p) => fetchOption(p)));
    } finally {
      setBatchComparing(false);
    }
  };

  const winningRoute =
    routes.find((r) => r.provider === vote.winningProvider) ?? routes[0] ?? null;

  const routeMetrics = useMemo(() => {
    if (routes.length === 0) {
      return { minDurationSec: Infinity, minTollKrw: Infinity, minTotalCostKrw: Infinity };
    }
    let minDurationSec = Infinity;
    let minTollKrw = Infinity;
    let minTotalCostKrw = Infinity;
    for (const r of routes) {
      if (r.summary.totalDurationSec < minDurationSec) minDurationSec = r.summary.totalDurationSec;
      if (r.summary.tollFareKrw < minTollKrw) minTollKrw = r.summary.tollFareKrw;
      const cost = estimateTripTotalCostKrw(
        r.summary.totalDistanceM,
        r.summary.tollFareKrw,
        effectiveFuel.unitPriceKrw,
        fuelConfig.efficiencyKmPerUnit,
      );
      if (cost.totalCostKrw < minTotalCostKrw) minTotalCostKrw = cost.totalCostKrw;
    }
    return { minDurationSec, minTollKrw, minTotalCostKrw };
  }, [routes, effectiveFuel.unitPriceKrw, fuelConfig.efficiencyKmPerUnit]);

  return (
    <div className="preview-shell">
      <div className="screen-scroll" style={{ paddingBottom: 16, minHeight: 0 }}>
      <div className="row-between">
        <button type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={16} /> 뒤로
        </button>
        <div className="row" style={{ gap: 6 }}>
          {vote.providerVotes.length === 2 && vote.offlineProviders.length === 1 && (
            <span className="pill">2사 모드</span>
          )}
          <span
            className={`pill ${
              vote.status === 'UNANIMOUS'
                ? 'pill-unanimous'
                : vote.status === 'MAJORITY'
                  ? 'pill-majority'
                  : vote.status === 'NO_ROUTE'
                    ? 'pill-error'
                    : 'pill-tie'
            }`}
          >
            {formatConsensusStatusKo(
              vote.status,
              vote.agreeingProviders.length,
              vote.providerVotes.length,
            )}
          </span>
        </div>
      </div>

      <div>
        <div className="muted" style={{ fontSize: 12 }}>
          {originDisplayName} →{swappingRoute ? ' · 전환 중…' : ''}
        </div>
        <div className="row-between" style={{ marginTop: 2, gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, minWidth: 0, flex: 1 }}>
            {destDisplayName}
          </h2>
          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="preview-swap-btn"
              disabled={swappingRoute || updatingWaypoints || switchingPref !== null}
              onClick={() => void handleSwapOriginDestination()}
              aria-label="출발지와 도착지 바꾸기"
              title="출발 ↔ 도착 전환"
            >
              <ArrowLeftRight size={15} />
            </button>
            <button
              type="button"
              className={`preview-star-btn ${isDestinationFavorite ? 'saved' : ''}`}
              onClick={onToggleDestinationFavorite}
              aria-label={isDestinationFavorite ? '즐겨찾기 해제' : '즐겨찾기 저장'}
              title={isDestinationFavorite ? '자주 가는 곳에 저장됨 (탭해 해제)' : '자주 가는 곳에 저장'}
            >
              <Star
                size={17}
                fill={isDestinationFavorite ? '#fbbf24' : 'none'}
                color={isDestinationFavorite ? '#fbbf24' : '#94a3b8'}
              />
            </button>
          </div>
        </div>
        {swapError && (
          <div className="alert-box" style={{ fontSize: 11.5, marginTop: 8 }}>
            {swapError}
          </div>
        )}
        {trip.waypoints.length > 0 && (
          <div className="stack" style={{ gap: 5, marginTop: 8 }}>
            <div className="row-between" style={{ fontSize: 11 }}>
              <span className="muted">
                경유지 순서 편집 ({trip.waypoints.length}/3)
                {updatingWaypoints ? ' · 재탐색 중…' : ''}
              </span>
              {trip.waypoints.length >= 2 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={updatingWaypoints}
                  onClick={handleOptimizeWaypoints}
                  style={{ minHeight: 24, padding: '0 8px', fontSize: 10.5 }}
                >
                  <Sparkles size={11} color="#34d399" /> 최적 순서 정렬
                </button>
              )}
            </div>
            {optNotice && (
              <div className="pill pill-unanimous" style={{ alignSelf: 'flex-start', fontSize: 10.5 }}>
                {optNotice}
              </div>
            )}
            <div className="row" style={{ flexWrap: 'wrap', gap: 5 }}>
              {trip.waypoints.map((wp, idx) => (
                <span
                  key={`${wp.lat}-${wp.lng}-${idx}`}
                  className="pill"
                  style={{ fontSize: 11, gap: 4, padding: '4px 7px' }}
                >
                  <MapPin size={11} color="#818cf8" />
                  <span>
                    {idx + 1}. {wp.name || `${wp.lat.toFixed(3)},${wp.lng.toFixed(3)}`}
                  </span>
                  {trip.waypoints.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={updatingWaypoints || idx === 0}
                        onClick={() => moveWaypoint(idx, -1)}
                        aria-label={`경유지 ${idx + 1} 앞으로 이동`}
                        style={{ border: 'none', background: 'transparent', padding: 0, cursor: idx === 0 ? 'default' : 'pointer', opacity: idx === 0 ? 0.35 : 0.9, display: 'inline-flex', color: 'inherit' }}
                      >
                        <ArrowLeft size={11} />
                      </button>
                      <button
                        type="button"
                        disabled={updatingWaypoints || idx === trip.waypoints.length - 1}
                        onClick={() => moveWaypoint(idx, 1)}
                        aria-label={`경유지 ${idx + 1} 뒤로 이동`}
                        style={{ border: 'none', background: 'transparent', padding: 0, cursor: idx === trip.waypoints.length - 1 ? 'default' : 'pointer', opacity: idx === trip.waypoints.length - 1 ? 0.35 : 0.9, display: 'inline-flex', color: 'inherit' }}
                      >
                        <ArrowRight size={11} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={updatingWaypoints}
                    onClick={() => removeWaypoint(idx)}
                    aria-label={`경유지 ${idx + 1} 삭제`}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#fda4af' }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* On-demand 4-option comparison bar (quota-safe 60s client cache) */}
      <div className="stack" style={{ gap: 6 }}>
        <div className="row-between">
          <span className="section-label" style={{ margin: 0 }}>경로 옵션 선택 · 비교</span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 28, fontSize: 11.5, padding: '0 9px' }}
            disabled={batchComparing || switchingPref !== null}
            onClick={() => void handleBatchCompare()}
          >
            <GitCompareArrows size={13} /> {batchComparing ? '비교 조회 중…' : '3종 일괄 비교'}
          </button>
        </div>

        <div className="option-compare-grid">
          {PREFERENCES.map((pref) => {
            const cached = cachedOptions[pref];
            const active = trip.preference === pref;
            const win = cached?.routes.find((r) => r.provider === cached.vote.winningProvider) ?? cached?.routes[0];
            return (
              <button
                key={pref}
                type="button"
                className={`option-card-btn ${active ? 'active' : ''}`}
                disabled={switchingPref !== null}
                onClick={() => void handleSelectPreference(pref)}
              >
                <span className="option-card-title">{PREFERENCE_LABEL_KO[pref]}</span>
                {switchingPref === pref ? (
                  <span className="muted" style={{ fontSize: 11 }}>조회 중…</span>
                ) : win ? (
                  <>
                    <strong className="tabular" style={{ fontSize: 13.5 }}>
                      {formatDurationKo(win.summary.totalDurationSec)}
                    </strong>
                    <span className="muted tabular" style={{ fontSize: 10.5 }}>
                      {formatTollKo(win.summary.tollFareKrw)}
                    </span>
                  </>
                ) : (
                  <span className="muted" style={{ fontSize: 10.5 }}>탭하여 조회</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <MapCanvas
        routes={routes}
        winningProvider={vote.winningProvider}
        decisionPoint={vote.decisionPoint}
        origin={trip.origin}
        destination={trip.destination}
        waypoints={trip.waypoints}
        trafficColorRoute
        showRouteEtaBubbles
        height={240}
      />

      {runtimeErrors.length > 0 && (
        <div className="alert-box">
          {runtimeErrors.map((err, i) => (
            <div key={`${err.provider}-${i}`}>
              <strong>{PROVIDER_LABEL_KO[err.provider]}</strong> ({err.code}): {err.message}
            </div>
          ))}
        </div>
      )}

      {missingKeyErrors.length > 0 && (
        <div className="alert-box alert-info" style={{ fontSize: 12 }}>
          {routes.length}사 모드로 동작 중 ·{' '}
          {missingKeyErrors.map((e) => PROVIDER_LABEL_KO[e.provider]).join('·')} 키 미연결
          (설정/실기기 진단에서 상세 확인)
        </div>
      )}

      {trip.consensus.quota && trip.consensus.quota.warnings.length > 0 && (
        <div
          className="alert-box"
          style={{
            borderColor: 'rgba(245,158,11,0.55)',
            background: 'rgba(245,158,11,0.14)',
            color: '#fde68a',
            fontSize: 12,
          }}
        >
          {trip.consensus.quota.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      <div className="stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0 }}>첫 분기점 투표 요약</p>
          {winningRoute && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ minHeight: 28, fontSize: 11.5, padding: '0 9px' }}
              onClick={() => setTurnListOpen(true)}
            >
              <ListOrdered size={13} /> 전체 턴 · IC/JC 상세 ({winningRoute.steps.length})
            </button>
          )}
        </div>
        <div className="card" style={{ padding: 12, fontSize: 13 }}>
          <strong>{vote.summaryKo}</strong>
          <div className="muted" style={{ marginTop: 4 }}>
            {vote.instruction}
          </div>
        </div>
        <VoterBadges vote={vote} errors={errors} />
      </div>

      <div className="stack">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
          <p className="section-label" style={{ margin: 0 }}>공급자별 ETA · 총 비용 · 혼잡도 비교</p>
          <span
            className={`pill ${effectiveFuel.source === 'opinet' ? 'pill-unanimous' : 'pill-tie'}`}
            style={{ fontSize: 10 }}
          >
            {effectiveFuel.labelKo} · {FUEL_META[fuelConfig.fuelType].labelKo}{' '}
            {effectiveFuel.unitPriceKrw.toLocaleString('ko-KR')}원
          </span>
        </div>
        {routes.length >= 2 && (
          <div className="card compare-matrix-card" aria-label="3사 경로 비교 요약표">
            <div className="compare-matrix-row header muted">
              <span>내비</span>
              <span>소요시간</span>
              <span>총 비용(통행+유류)</span>
              <span>혼잡 구간</span>
            </div>
            {routes.map((route) => {
              const isFastest = route.summary.totalDurationSec === routeMetrics.minDurationSec;
              const cost = estimateTripTotalCostKrw(
                route.summary.totalDistanceM,
                route.summary.tollFareKrw,
                effectiveFuel.unitPriceKrw,
                fuelConfig.efficiencyKmPerUnit,
              );
              const isCheapestTotal = cost.totalCostKrw === routeMetrics.minTotalCostKrw;
              const ts = summarizeRouteTraffic(route);
              return (
                <div key={`mx-${route.provider}`} className="compare-matrix-row tabular">
                  <strong style={{ color: PROVIDER_COLOR[route.provider] }}>
                    {PROVIDER_LABEL_KO[route.provider]}
                  </strong>
                  <span>
                    {formatDurationKo(route.summary.totalDurationSec)}
                    {isFastest && <em className="compare-tag fast"> 최단</em>}
                  </span>
                  <span>
                    {cost.totalCostKrw.toLocaleString('ko-KR')}원
                    {isCheapestTotal && routeMetrics.minTotalCostKrw < Infinity && (
                      <em className="compare-tag cheap"> 최저</em>
                    )}
                  </span>
                  <span>
                    {ts.hasTrafficData ? `정체 ${ts.congestedPct}% · 서행 ${ts.slowPct}%` : '정보 없음'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {routes.map((route) => {
          const isWinner = route.provider === vote.winningProvider;
          const delta = route.summary.totalDurationSec - winnerEta;
          const ts = summarizeRouteTraffic(route);
          const cost = estimateTripTotalCostKrw(
            route.summary.totalDistanceM,
            route.summary.tollFareKrw,
            effectiveFuel.unitPriceKrw,
            fuelConfig.efficiencyKmPerUnit,
          );
          return (
            <div
              key={route.provider}
              className="card"
              style={{
                borderColor: isWinner ? PROVIDER_COLOR[route.provider] : 'var(--border)',
              }}
            >
              <div className="row-between">
                <div className="row">
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      background: PROVIDER_COLOR[route.provider],
                      display: 'inline-block',
                    }}
                  />
                  <strong style={{ fontSize: 15 }}>
                    {PROVIDER_LABEL_KO[route.provider]}
                  </strong>
                  {isWinner && <span className="pill pill-majority">선택됨</span>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: 16, lineHeight: 1.15 }}>
                    {formatDurationKo(route.summary.totalDurationSec)}
                  </div>
                  <div className="muted tabular" style={{ fontSize: 11, marginTop: 2 }}>
                    {formatArrivalClockKo(route.summary.totalDurationSec)} 도착
                  </div>
                </div>
              </div>
              <div className="row-between muted tabular" style={{ fontSize: 12, marginTop: 6, flexWrap: 'wrap', gap: 4 }}>
                <span>
                  {formatDistanceKo(route.summary.totalDistanceM)} · 통행료{' '}
                  {formatTollKo(route.summary.tollFareKrw)} · 유류 약{' '}
                  {cost.fuelCostKrw.toLocaleString('ko-KR')}원 (총{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {cost.totalCostKrw.toLocaleString('ko-KR')}원
                  </strong>
                  )
                </span>
                <span
                  style={{
                    color: !isWinner && delta <= -30 ? '#fcd34d' : 'var(--text-secondary)',
                    fontWeight: !isWinner && delta <= -30 ? 700 : 500,
                  }}
                >
                  {formatEtaDeltaKo(delta, isWinner)}
                </span>
              </div>
              {ts.hasTrafficData && (
                <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                  <div className="traffic-mini-stack" aria-label="구간별 혼잡도 비율">
                    {ts.smoothPct > 0 && (
                      <span style={{ width: `${ts.smoothPct}%`, background: '#22c55e' }} />
                    )}
                    {ts.slowPct > 0 && (
                      <span style={{ width: `${ts.slowPct}%`, background: '#f59e0b' }} />
                    )}
                    {ts.congestedPct > 0 && (
                      <span style={{ width: `${ts.congestedPct}%`, background: '#ef4444' }} />
                    )}
                    {ts.unknownPct > 0 && (
                      <span style={{ width: `${ts.unknownPct}%`, background: '#475569' }} />
                    )}
                  </div>
                  <div className="row-between muted tabular" style={{ fontSize: 10.5 }}>
                    <span style={{ color: '#86efac' }}>원활 {ts.smoothPct}%</span>
                    <span style={{ color: '#fcd34d' }}>서행 {ts.slowPct}%</span>
                    <span style={{ color: '#fca5a5' }}>정체 {ts.congestedPct}%</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div className="card stack" style={{ gap: 8 }}>
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
            <strong style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Fuel size={14} color="#34d399" />
              출발지 반경 내 최저가 주유소 (오피넷)
            </strong>
            <div className="row" style={{ gap: 5 }}>
              <button
                type="button"
                className={`btn btn-sm ${nearbyRadiusM === 3000 ? 'btn-primary' : ''}`}
                style={{ minHeight: 26, padding: '0 7px', fontSize: 10.5 }}
                onClick={() => {
                  setNearbyRadiusM(3000);
                  if (nearbyFuel) void handleLoadNearbyFuel(3000, nearbySort);
                }}
              >
                3km
              </button>
              <button
                type="button"
                className={`btn btn-sm ${nearbyRadiusM === 5000 ? 'btn-primary' : ''}`}
                style={{ minHeight: 26, padding: '0 7px', fontSize: 10.5 }}
                onClick={() => {
                  setNearbyRadiusM(5000);
                  if (nearbyFuel) void handleLoadNearbyFuel(5000, nearbySort);
                }}
              >
                5km
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: 26, padding: '0 7px', fontSize: 10.5 }}
                onClick={() => {
                  const nextSort: 1 | 2 = nearbySort === 1 ? 2 : 1;
                  setNearbySort(nextSort);
                  if (nearbyFuel) void handleLoadNearbyFuel(nearbyRadiusM, nextSort);
                }}
              >
                {nearbySort === 1 ? '가격순' : '거리순'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={loadingNearbyFuel}
                style={{ minHeight: 26, padding: '0 9px', fontSize: 11 }}
                onClick={() => void handleLoadNearbyFuel(nearbyRadiusM, nearbySort)}
              >
                {loadingNearbyFuel ? '조회 중…' : '최저가 주유소 조회'}
              </button>
            </div>
          </div>

          {nearbyFuel && !nearbyFuel.ok && (
            <div className="alert-box alert-info" style={{ fontSize: 11.5 }}>
              {nearbyFuel.source === 'missing_key'
                ? '오피넷 무료 인증키(OPINET_API_KEY)가 설정되지 않아 반경 내 주유소를 조회할 수 없습니다.'
                : nearbyFuel.error?.message ?? '주유소 조회 실패'}
            </div>
          )}

          {nearbyFuel?.ok && nearbyFuel.stations.length === 0 && (
            <div className="muted" style={{ fontSize: 12 }}>
              반경 {nearbyFuel.radiusM / 1000}km 내 조건에 맞는 주유소가 없습니다.
            </div>
          )}

          {nearbyFuel?.ok && nearbyFuel.stations.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              {nearbyFuel.stations.slice(0, 6).map((st) => (
                <div
                  key={st.id}
                  className="row-between"
                  style={{
                    background: '#0b1222',
                    border: '1px solid var(--border)',
                    borderRadius: 9,
                    padding: '7px 10px',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {st.name}
                    </div>
                    <div className="muted tabular" style={{ fontSize: 10.5 }}>
                      {st.brandNameKo} · {formatDistanceKo(st.distanceM)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    <strong className="tabular" style={{ color: '#6ee7b7' }}>
                      {st.priceKrw.toLocaleString('ko-KR')}원
                    </strong>
                    {trip.waypoints.length < 3 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ minHeight: 26, padding: '0 7px', fontSize: 10.5 }}
                        disabled={updatingWaypoints}
                        onClick={() =>
                          void handleUpdateWaypoints([
                            ...trip.waypoints,
                            { name: st.name, lat: st.lat, lng: st.lng },
                          ])
                        }
                      >
                        경유지 추가
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="stack">
        <p className="section-label">외부 내비 앱으로 열기</p>
        <DeepLinkBar
          origin={trip.origin}
          originName={trip.originName}
          destination={trip.destination}
          destinationName={trip.destinationName}
        />
      </div>

      </div>

      <div className="preview-sticky-cta">
        <button
          type="button"
          className="btn btn-primary"
          disabled={routes.length === 0}
          onClick={() => onStartDrive('sim')}
          style={{ flex: '0 0 auto', padding: '0 14px', minHeight: 46, whiteSpace: 'nowrap' }}
        >
          <PlayCircle size={17} /> 시뮬
        </button>
        <button
          type="button"
          className="btn btn-success"
          disabled={routes.length === 0}
          onClick={() => onStartDrive('gps')}
          style={{ flex: 1, minHeight: 46, whiteSpace: 'nowrap' }}
        >
          <Navigation size={17} /> 안내 시작 (GPS)
          {winningRoute ? ` · ${formatDurationKo(winningRoute.summary.totalDurationSec)}` : ''}
        </button>
      </div>

      <TurnListSheet
        open={turnListOpen}
        route={winningRoute}
        destinationName={destDisplayName}
        onClose={() => setTurnListOpen(false)}
      />
    </div>
  );
}
