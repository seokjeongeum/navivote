import {
  bearingDeg,
  haversineDistanceM,
  interpolateAlongPolyline,
  NavigationTracker,
  resolveAutoDayNight,
  snapPointToPolyline,
  type LatLng,
  type NextTurnVote,
  type NormalizedRoute,
  type ProviderError,
  type ProviderId,
  type ProviderLaneObservation,
  type TrackerTrigger,
} from '@navivote/consensus';
import {
  Activity,
  Compass,
  Moon,
  Radio,
  SlidersHorizontal,
  Sun,
  SunMoon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DeepLinkBar } from '../components/DeepLinkBar';
import { LaneGuidanceBar } from '../components/LaneGuidanceBar';
import { MapCanvas } from '../components/MapCanvas';
import { SimulatorControls } from '../components/SimulatorControls';
import { TrafficProgressBar } from '../components/TrafficProgressBar';
import { TurnBanner } from '../components/TurnBanner';
import { VoterBadges } from '../components/VoterBadges';
import { requestConsensus, reverseGeocode } from '../services/apiClient';
import { formatArrivalClockKo, formatDistanceKo, formatDurationKo } from '../services/format';
import {
  endNativeLiveActivity,
  startNativeLiveActivity,
  updateNativeLiveActivity,
  watchPlatformPosition,
} from '../services/platform';
import { stopSpeech, TurnSpeechAnnouncer, unlockSpeechKo } from '../services/speech';
import { useScreenWakeLock } from '../services/wakeLock';
import type { AppSettings, DriveMode, ThemeMode, TripPlan, VoteLogEntry } from '../types/app';

interface DriveHudScreenProps {
  trip: TripPlan;
  driveMode: DriveMode;
  settings: AppSettings;
  capturedLaneObservations: ProviderLaneObservation[];
  onToggleTts: () => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onRecordVote: (entry: VoteLogEntry) => void;
  onOpenDiagnostics: () => void;
  onExit: () => void;
}

const FOLLOW_PADDING = { top: 215, bottom: 210, left: 16, right: 16 };
const DONG_REFRESH_MIN_MS = 45_000;
const DONG_REFRESH_MIN_MOVE_M = 350;

function offsetPerpendicular(pt: LatLng, headingDeg: number, rightMeters: number): LatLng {
  const rad = ((headingDeg + 90) * Math.PI) / 180;
  const dNorth = Math.cos(rad) * rightMeters;
  const dEast = Math.sin(rad) * rightMeters;
  return {
    lat: pt.lat + dNorth / 111_320,
    lng: pt.lng + dEast / (111_320 * Math.cos((pt.lat * Math.PI) / 180)),
  };
}

function makeLogEntry(
  vote: NextTurnVote,
  trigger: TrackerTrigger,
  timestamp: number,
): VoteLogEntry {
  return {
    id: `${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    trigger,
    status: vote.status,
    tieBreakReason: vote.tieBreakReason,
    winningProvider: vote.winningProvider,
    agreeingCount: vote.agreeingProviders.length,
    maneuver: vote.maneuver,
    roadName: vote.roadName,
    distanceToTurnM: vote.distanceToTurnM,
    summaryKo: vote.summaryKo,
    providerVotes: vote.providerVotes.map((v) => ({
      provider: v.provider,
      maneuver: v.maneuver,
      roadName: v.roadName,
      remainingDurationSec: v.remainingDurationSec,
      etaDeltaFromWinnerSec: v.etaDeltaFromWinnerSec,
    })),
    offlineProviders: vote.offlineProviders,
  };
}

export function DriveHudScreen({
  trip,
  driveMode,
  settings,
  capturedLaneObservations,
  onToggleTts,
  onChangeThemeMode,
  onRecordVote,
  onOpenDiagnostics,
  onExit,
}: DriveHudScreenProps) {
  const wakeLocked = useScreenWakeLock(true);
  const trackerRef = useRef<NavigationTracker>(
    new NavigationTracker({
      tieBreakerPolicy: settings.tieBreakerPolicy,
      priorityOrder: settings.priorityOrder,
    }),
  );
  const announcerRef = useRef(new TurnSpeechAnnouncer());
  const inFlightRef = useRef(false);
  const simDistMRef = useRef(0);
  const offRouteTicksLeftRef = useRef(0);
  const initializedRef = useRef(false);
  const lastDongFetchRef = useRef<{ at: number; pt: LatLng | null }>({ at: 0, pt: null });

  const [routes, setRoutes] = useState<NormalizedRoute[]>(trip.consensus.routes);
  const [errors, setErrors] = useState<ProviderError[]>(trip.consensus.errors);
  const [quotaWarnings, setQuotaWarnings] = useState<string[]>(
    trip.consensus.quota?.warnings ?? [],
  );
  const [vote, setVote] = useState<NextTurnVote>(trip.consensus.vote);
  const [vehiclePos, setVehiclePos] = useState<LatLng>(trip.origin);
  const [headingDeg, setHeadingDeg] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [dongLabel, setDongLabel] = useState<string>(trip.originName || '현재 위치');
  const [is3D, setIs3D] = useState(true);
  const [followMode, setFollowMode] = useState(true);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [simOpen, setSimOpen] = useState(driveMode === 'sim');
  const [simTunnel, setSimTunnel] = useState(false);
  const [gpsTunnelOrWeak, setGpsTunnelOrWeak] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [cooldownMs, setCooldownMs] = useState(0);
  const [lastTrigger, setLastTrigger] = useState<TrackerTrigger>('INITIAL');
  const [loading, setLoading] = useState(false);
  const [hudNotice, setHudNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState(driveMode === 'sim');
  const [speed, setSpeed] = useState<1 | 2 | 5>(2);
  const [forceTie, setForceTie] = useState(false);
  const [forceOutage, setForceOutage] = useState<ProviderId[]>([]);

  const forceTieRef = useRef(forceTie);
  const forceOutageRef = useRef(forceOutage);
  const settingsRef = useRef(settings);
  const vehiclePosRef = useRef(vehiclePos);
  const voteRef = useRef(vote);
  const routesRef = useRef(routes);
  const laneObsRef = useRef(capturedLaneObservations);
  const simTunnelRef = useRef(simTunnel);

  forceTieRef.current = forceTie;
  forceOutageRef.current = forceOutage;
  settingsRef.current = settings;
  vehiclePosRef.current = vehiclePos;
  voteRef.current = vote;
  routesRef.current = routes;
  laneObsRef.current = capturedLaneObservations;
  simTunnelRef.current = simTunnel;

  const followPadding = useMemo(() => FOLLOW_PADDING, []);

  useEffect(() => {
    trackerRef.current.updateConfig({
      tieBreakerPolicy: settings.tieBreakerPolicy,
      priorityOrder: settings.priorityOrder,
    });
  }, [settings.tieBreakerPolicy, settings.priorityOrder]);

  useEffect(() => {
    trackerRef.current.setLaneObservations(capturedLaneObservations);
  }, [capturedLaneObservations]);

  // Periodic clock & stale GPS check (every 2s)
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (driveMode === 'gps') {
        const health = trackerRef.current.getGpsHealth(now);
        setGpsTunnelOrWeak(health.isTunnelOrWeak);
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [driveMode]);

  const maybeRefreshDongLabel = useCallback(async (pt: LatLng, force = false) => {
    const now = Date.now();
    const prev = lastDongFetchRef.current;
    const movedM = prev.pt ? haversineDistanceM(prev.pt, pt) : Infinity;
    if (!force && now - prev.at < DONG_REFRESH_MIN_MS && movedM < DONG_REFRESH_MIN_MOVE_M) {
      return;
    }
    lastDongFetchRef.current = { at: now, pt };
    try {
      const res = await reverseGeocode({
        apiBaseUrl: settingsRef.current.apiBaseUrl,
        point: pt,
        mode: settingsRef.current.mode,
      });
      if (res.label) {
        setDongLabel(res.label);
      } else if (settingsRef.current.mode === 'live') {
        setDongLabel(`${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`);
      }
    } catch {
      // Keep last displayed label on transient reverse-geocode failure
    }
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    trackerRef.current.setLaneObservations(capturedLaneObservations);
    const initialVote = trackerRef.current.setRoutes(
      trip.consensus.routes,
      trip.consensus.vote.offlineProviders,
      trip.consensus.timestamp,
    );
    setVote(initialVote);
    onRecordVote(makeLogEntry(initialVote, 'INITIAL', trip.consensus.timestamp));
    announcerRef.current.maybeSpeak(initialVote, settings.ttsEnabled);

    const winRoute =
      trip.consensus.routes.find((r) => r.provider === initialVote.winningProvider) ??
      trip.consensus.routes[0];
    if (winRoute && winRoute.polyline.length >= 2) {
      setVehiclePos(winRoute.polyline[0]);
      setHeadingDeg(bearingDeg(winRoute.polyline[0], winRoute.polyline[1]));
      void maybeRefreshDongLabel(winRoute.polyline[0], true);
    } else {
      void maybeRefreshDongLabel(trip.origin, true);
    }

    return () => {
      stopSpeech();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reQueryConsensus = useCallback(
    async (
      trigger: TrackerTrigger,
      override?: { forceTie?: boolean; forceOutage?: ProviderId[] },
    ) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoading(true);
      setLastTrigger(trigger);

      try {
        const curSettings = settingsRef.current;
        const curVote = voteRef.current;
        const res = await requestConsensus({
          apiBaseUrl: curSettings.apiBaseUrl,
          origin: vehiclePosRef.current,
          destination: trip.destination,
          preference: curSettings.preference,
          mode: curSettings.mode,
          scenarioId: trip.scenarioId,
          previousWinner: curVote.winningProvider,
          previousDecisionPoint: curVote.decisionPoint,
          tieBreakerPolicy: curSettings.tieBreakerPolicy,
          priorityOrder: curSettings.priorityOrder,
          forceTie: override?.forceTie ?? forceTieRef.current,
          forceOutage: override?.forceOutage ?? forceOutageRef.current,
          laneObservations: laneObsRef.current.length > 0 ? laneObsRef.current : undefined,
        });

        const nextVote = trackerRef.current.setRoutes(
          res.routes,
          res.vote.offlineProviders,
          res.timestamp,
        );
        setRoutes(res.routes);
        setErrors(res.errors);
        setQuotaWarnings(res.quota?.warnings ?? []);
        setVote(nextVote);
        setCooldownMs(0);

        if (driveMode === 'sim' && res.routes.length > 0) {
          const winRoute =
            res.routes.find((r) => r.provider === nextVote.winningProvider) ?? res.routes[0];
          const snap = snapPointToPolyline(
            vehiclePosRef.current,
            winRoute.polyline,
            winRoute.cumulativeDistancesM,
            winRoute.summary.totalDurationSec,
          );
          simDistMRef.current = snap.lateralDistanceM < 250 ? snap.progressAlongRouteM : 0;
        }

        const triggerLabel =
          trigger === 'OFF_ROUTE'
            ? '경로 이탈 감지 — 재투표 완료'
            : trigger === 'SKIPPED_EARLIEST_TURN'
              ? '최단 회전 무시 통과 — 재경로 재투표 완료'
              : trigger === 'TURN_COMPLETED'
                ? '회전 통과 — 다음 분기 재투표 완료'
                : trigger === 'PERIODIC_REFRESH'
                  ? '정기 교통 정보 재투표 완료'
                  : '수동 재투표 완료';
        setHudNotice(triggerLabel);
        onRecordVote(makeLogEntry(nextVote, trigger, res.timestamp));
        announcerRef.current.maybeSpeak(nextVote, curSettings.ttsEnabled);
      } catch (err) {
        setHudNotice(err instanceof Error ? `재투표 실패: ${err.message}` : '재투표 실패');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [driveMode, onRecordVote, trip.destination, trip.scenarioId],
  );

  const handleTick = useCallback(
    (pos: LatLng, heading: number, liveSpeedKmh: number, accuracyM?: number) => {
      setVehiclePos(pos);
      setHeadingDeg(heading);
      setSpeedKmh(liveSpeedKmh);
      void maybeRefreshDongLabel(pos);

      const tick = trackerRef.current.onGpsTick(pos, Date.now(), accuracyM);
      setVote(tick.vote);
      setCooldownMs(tick.autoRefreshCooldownRemainingMs);
      setGpsTunnelOrWeak(tick.gpsHealth.isTunnelOrWeak);
      announcerRef.current.maybeSpeak(tick.vote, settingsRef.current.ttsEnabled);

      if (
        tick.trigger === 'OFF_ROUTE' ||
        tick.trigger === 'SKIPPED_EARLIEST_TURN' ||
        tick.trigger === 'TURN_COMPLETED' ||
        tick.trigger === 'PERIODIC_REFRESH'
      ) {
        void reQueryConsensus(tick.trigger);
      }
    },
    [maybeRefreshDongLabel, reQueryConsensus],
  );

  // Simulator 1 Hz loop
  useEffect(() => {
    if (driveMode !== 'sim') return;
    if (!playing) {
      setSpeedKmh(0);
      return;
    }
    const id = window.setInterval(() => {
      const curRoutes = routesRef.current;
      const winRoute =
        curRoutes.find((r) => r.provider === voteRef.current.winningProvider) ?? curRoutes[0];
      if (!winRoute || winRoute.polyline.length < 2) return;

      const totalLen =
        winRoute.cumulativeDistancesM[winRoute.cumulativeDistancesM.length - 1] ?? 0;
      if (simDistMRef.current >= totalLen) {
        setPlaying(false);
        setSpeedKmh(0);
        setHudNotice('목적지에 도착했습니다.');
        return;
      }

      const stepM = 16 * speed;
      const approxKmh = Math.round(stepM * 3.6);
      simDistMRef.current = Math.min(totalLen, simDistMRef.current + stepM);
      const interp = interpolateAlongPolyline(
        winRoute.polyline,
        winRoute.cumulativeDistancesM,
        simDistMRef.current,
      );

      let nextPt = interp.point;
      if (offRouteTicksLeftRef.current > 0) {
        offRouteTicksLeftRef.current -= 1;
        nextPt = offsetPerpendicular(interp.point, interp.bearingDeg, 65);
        setHudNotice(
          offRouteTicksLeftRef.current > 0
            ? '경로 이탈 1/2틱 감지 중…'
            : '경로 이탈 2/2틱 — 재투표 요청',
        );
      }

      handleTick(nextPt, interp.bearingDeg, approxKmh, simTunnelRef.current ? 180 : 8);
    }, 1000);

    return () => window.clearInterval(id);
  }, [driveMode, handleTick, playing, speed]);

  // Real GPS watchPosition loop (unified Web Geolocation + Capacitor Geolocation)
  useEffect(() => {
    if (driveMode !== 'gps') return;

    const handle = watchPlatformPosition(
      (fix) => {
        const heading = fix.headingDeg ?? 0;
        const kmh = fix.speedMs !== null ? Math.max(0, Math.round(fix.speedMs * 3.6)) : 0;
        handleTick({ lat: fix.latitude, lng: fix.longitude }, heading, kmh, fix.accuracy);
      },
      (msg) => {
        setHudNotice(`GPS 수신 오류: ${msg}`);
      },
    );

    return () => handle.stop();
  }, [driveMode, handleTick]);

  // Native iOS Live Activity lifecycle (no-op on Web PWA & Android)
  const liveActivityStartedRef = useRef(false);
  useEffect(() => {
    let active = true;
    const initialRoute =
      routesRef.current.find((r) => r.provider === voteRef.current.winningProvider) ??
      routesRef.current[0];
    const totalM = Math.max(1, initialRoute?.summary.totalDistanceM ?? 1);
    const ratio = Math.max(0, Math.min(1, 1 - voteRef.current.remainingDistanceM / totalM));

    void startNativeLiveActivity({
      destinationName: trip.destinationName,
      vote: voteRef.current,
      routes: routesRef.current,
      remainingDistanceM: voteRef.current.remainingDistanceM,
      remainingDurationSec: voteRef.current.remainingDurationSec,
      progressRatio: ratio,
    }).then((res) => {
      if (active && res.started) {
        liveActivityStartedRef.current = true;
      }
    });

    return () => {
      active = false;
      liveActivityStartedRef.current = false;
      void endNativeLiveActivity();
    };
  }, [trip.destinationName]);

  useEffect(() => {
    if (!liveActivityStartedRef.current) return;
    const winRoute = routes.find((r) => r.provider === vote.winningProvider) ?? routes[0];
    const totalM = Math.max(1, winRoute?.summary.totalDistanceM ?? 1);
    const ratio = Math.max(0, Math.min(1, 1 - vote.remainingDistanceM / totalM));

    void updateNativeLiveActivity({
      vote,
      routes,
      remainingDistanceM: vote.remainingDistanceM,
      remainingDurationSec: vote.remainingDurationSec,
      progressRatio: ratio,
    });
  }, [routes, vote]);

  const handleToggleTtsWithUnlock = () => {
    if (!settings.ttsEnabled) {
      unlockSpeechKo();
    }
    onToggleTts();
  };

  const handleCycleTheme = () => {
    const next: ThemeMode =
      settings.themeMode === 'auto'
        ? 'day'
        : settings.themeMode === 'day'
          ? 'night'
          : 'auto';
    onChangeThemeMode(next);
  };

  const handleToggleForceTie = () => {
    const next = !forceTie;
    setForceTie(next);
    void reQueryConsensus('MANUAL', { forceTie: next });
  };

  const handleToggleOutage = (provider: ProviderId) => {
    const next = forceOutage.includes(provider)
      ? forceOutage.filter((p) => p !== provider)
      : [...forceOutage, provider];
    setForceOutage(next);
    void reQueryConsensus('MANUAL', { forceOutage: next });
  };

  const inTunnel = simTunnel || gpsTunnelOrWeak;
  const effectiveTheme: 'day' | 'night' =
    settings.themeMode === 'day'
      ? 'day'
      : settings.themeMode === 'night'
        ? 'night'
        : resolveAutoDayNight(vehiclePos.lat, vehiclePos.lng, new Date(nowMs), inTunnel);

  const winningRoute =
    routes.find((r) => r.provider === vote.winningProvider) ?? routes[0];
  const totalRouteDistM = Math.max(1, winningRoute?.summary.totalDistanceM ?? 1);
  const progressRatio = Math.max(
    0,
    Math.min(1, 1 - vote.remainingDistanceM / totalRouteDistM),
  );

  const topRailOffsetPx =
    (vote.secondaryTurn || vote.tunnelContext ? 256 : 228) +
    (hudNotice ? 34 : 0) +
    (quotaWarnings.length > 0 ? 34 : 0);

  return (
    <div className={`hud-fullbleed ${effectiveTheme === 'day' ? 'hud-day' : ''}`}>
      <MapCanvas
        fullBleed
        badgeTopOffsetPx={topRailOffsetPx + 66}
        theme={effectiveTheme}
        routes={routes}
        winningProvider={vote.winningProvider}
        decisionPoint={vote.decisionPoint}
        vehiclePosition={vehiclePos}
        vehicleHeadingDeg={headingDeg}
        origin={trip.origin}
        destination={trip.destination}
        followVehicle={followMode}
        pitchDeg={is3D ? 55 : 0}
        courseUp={is3D}
        followPadding={followPadding}
        recenterNonce={recenterNonce}
        onUserPan={() => setFollowMode(false)}
        height="100%"
      />

      {/* Top TurnBanner (Primary + Secondary + Tunnel tag) + VoterBadges */}
      <div className="hud-top-overlay">
        <TurnBanner
          vote={vote}
          cooldownRemainingMs={cooldownMs}
          loading={loading}
          ttsEnabled={settings.ttsEnabled}
          theme={effectiveTheme}
          onToggleTts={handleToggleTtsWithUnlock}
          onManualRevote={() => void reQueryConsensus('MANUAL')}
        />
        <VoterBadges vote={vote} errors={errors} />
        {quotaWarnings.length > 0 && (
          <div
            className="alert-box"
            style={{
              padding: '5px 10px',
              fontSize: 11,
              borderColor: 'rgba(245,158,11,0.6)',
              background: 'rgba(120,53,15,0.78)',
              color: '#fde68a',
              backdropFilter: 'blur(8px)',
            }}
          >
            {quotaWarnings.join(' · ')}
          </div>
        )}
        {hudNotice && (
          <div
            className="alert-box alert-info"
            style={{
              padding: '5px 10px',
              fontSize: 11,
              backdropFilter: 'blur(8px)',
              background: 'rgba(15, 23, 42, 0.85)',
            }}
          >
            <div className="row-between" style={{ gap: 6 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {hudNotice}
              </span>
              <span className="pill" style={{ fontSize: 10, padding: '1px 6px' }}>
                {lastTrigger}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Left floating speedometer badge (upper-left below TurnBanner/VoterBadges, like Korean nav apps) */}
      <div
        className="hud-speed-badge"
        style={{ top: `calc(${topRailOffsetPx}px + env(safe-area-inset-top))` }}
        aria-label={`현재 속도 ${speedKmh} km/h`}
      >
        <span className="hud-speed-value">{speedKmh}</span>
        <span className="hud-speed-unit">km/h</span>
      </div>

      {/* Right floating quick rail (anchored below top overlays so it never collides with VoterBadges) */}
      <div
        className="hud-right-rail"
        style={{ top: `calc(${topRailOffsetPx}px + env(safe-area-inset-top))` }}
      >
        <button
          type="button"
          className={`hud-fab ${is3D ? 'active' : ''}`}
          onClick={() => {
            setIs3D((v) => !v);
            setFollowMode(true);
            setRecenterNonce((n) => n + 1);
          }}
          aria-label="3D / 2D 시점 전환"
        >
          {is3D ? '3D' : '2D'}
        </button>
        <button
          type="button"
          className="hud-fab"
          onClick={handleCycleTheme}
          aria-label={`테마 전환 (현재: ${settings.themeMode})`}
          title={`테마: ${settings.themeMode === 'auto' ? '자동(일출·일몰)' : settings.themeMode === 'day' ? '주간' : '야간'}`}
        >
          {settings.themeMode === 'auto' ? (
            <SunMoon size={18} />
          ) : settings.themeMode === 'day' ? (
            <Sun size={18} />
          ) : (
            <Moon size={18} />
          )}
        </button>
        <button
          type="button"
          className={`hud-fab ${followMode ? 'active' : ''}`}
          onClick={() => {
            setFollowMode(true);
            setRecenterNonce((n) => n + 1);
          }}
          aria-label="현위치 재정렬"
        >
          <Compass size={19} />
        </button>
        <button
          type="button"
          className="hud-fab"
          onClick={onOpenDiagnostics}
          aria-label="실기기 진단 열기"
        >
          <Activity size={18} />
        </button>
        {driveMode === 'sim' && (
          <button
            type="button"
            className={`hud-fab ${simOpen ? 'active' : ''}`}
            onClick={() => setSimOpen((v) => !v)}
            aria-label="시뮬레이터 제어 토글"
          >
            <SlidersHorizontal size={17} />
          </button>
        )}
      </div>

      {/* Bottom dock: Tunnel pill + Dong pill + 3-provider Lane Bar + Simulator + Arrival Clock + Traffic Bar */}
      <div className="hud-bottom-dock">
        {inTunnel && (
          <div className="hud-tunnel-pill" role="status">
            <Radio size={13} color="#f87171" />
            <span>터널 주행중 · GPS 이탈 보호</span>
          </div>
        )}

        <div className="hud-dong-pill" aria-label={`현재 위치 ${dongLabel}`}>
          <Compass size={12} color="#2563eb" />
          <span>{dongLabel}</span>
        </div>

        {vote.laneVote && <LaneGuidanceBar laneVote={vote.laneVote} theme={effectiveTheme} />}

        {driveMode === 'sim' && simOpen && (
          <SimulatorControls
            playing={playing}
            speed={speed}
            forceTie={forceTie}
            forceOutage={forceOutage}
            simTunnel={simTunnel}
            onTogglePlay={() => setPlaying((p) => !p)}
            onChangeSpeed={setSpeed}
            onInjectOffRoute={() => {
              offRouteTicksLeftRef.current = 2;
              setPlaying(true);
              setHudNotice('경로 이탈 65m 오프셋 주입됨 (다음 2틱 확인)');
            }}
            onToggleForceTie={handleToggleForceTie}
            onToggleOutage={handleToggleOutage}
            onToggleTunnel={() => setSimTunnel((t) => !t)}
          />
        )}

        <div className="hud-dock-card">
          <div className="row-between" style={{ gap: 10 }}>
            <button type="button" className="hud-end-btn" onClick={onExit}>
              안내종료
            </button>
            <div style={{ textAlign: 'right', flex: 1, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
                <strong className="tabular" style={{ fontSize: 18 }}>
                  {formatArrivalClockKo(vote.remainingDurationSec, nowMs)}
                </strong>
                <span className="tabular" style={{ fontSize: 15, fontWeight: 700 }}>
                  {formatDistanceKo(vote.remainingDistanceM)}
                </span>
                {wakeLocked && (
                  <span className="pill" style={{ fontSize: 10, padding: '2px 6px' }}>
                    <Moon size={10} /> 유지
                  </span>
                )}
              </div>
              <div
                className="muted tabular"
                style={{
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {formatDurationKo(vote.remainingDurationSec)} 남음 · {trip.destinationName}
              </div>
            </div>
          </div>

          <TrafficProgressBar
            segments={winningRoute?.trafficSegments}
            progressRatio={progressRatio}
            theme={effectiveTheme}
          />

          <DeepLinkBar
            origin={vehiclePos}
            originName={dongLabel}
            destination={trip.destination}
            destinationName={trip.destinationName}
          />
        </div>
      </div>
    </div>
  );
}
