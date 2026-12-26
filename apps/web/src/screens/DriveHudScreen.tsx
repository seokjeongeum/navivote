import {
  ALL_PROVIDERS,
  bearingDeg,
  computeTunnelDeadReckoning,
  evaluateSafetyAlerts,
  extractUpcomingHighwayFacilities,
  haversineDistanceM,
  interpolateAlongPolyline,
  NavigationTracker,
  parseKoreanDriveCommand,
  PROVIDER_LABEL_KO,
  resolveAutoDayNight,
  signedAngleDiffDeg,
  snapPointToPolyline,
  type LatLng,
  type NextTurnVote,
  type NormalizedRoute,
  type PlaceCandidate,
  type ProviderError,
  type ProviderId,
  type ProviderLaneObservation,
  type RoutePreference,
  type SafetyAlertItem,
  type TrackerTrigger,
  type WaypointInput,
} from '@navivote/consensus';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Compass,
  ExternalLink,
  Fuel,
  ListOrdered,
  Mic,
  MicOff,
  Moon,
  Pin,
  Radio,
  Route,
  SlidersHorizontal,
  Sun,
  SunMoon,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrivalSummaryModal } from '../components/ArrivalSummaryModal';
import { DeepLinkBar } from '../components/DeepLinkBar';
import { HighwayModeCard } from '../components/HighwayModeCard';
import { JunctionZoomCard, shouldShowJunctionZoom } from '../components/JunctionZoomCard';
import { LaneGuidanceBar } from '../components/LaneGuidanceBar';
import { MapCanvas } from '../components/MapCanvas';
import { NearbyPoiSheet } from '../components/NearbyPoiSheet';
import { SimulatorControls } from '../components/SimulatorControls';
import { SpeedLimitWidget } from '../components/SpeedLimitWidget';
import { TrafficProgressBar } from '../components/TrafficProgressBar';
import { TurnBanner } from '../components/TurnBanner';
import { TurnListSheet } from '../components/TurnListSheet';
import { VoterBadges } from '../components/VoterBadges';
import { fetchSafetyNearby, requestConsensus, reverseGeocode } from '../services/apiClient';
import { energyProfiler } from '../services/energyProfiler';
import {
  formatArrivalClockKo,
  formatDistanceKo,
  formatDurationKo,
  PREFERENCE_LABEL_KO,
  PROVIDER_COLOR,
} from '../services/format';
import {
  consumePendingNativeLiveActivityAction,
  endNativeLiveActivity,
  startNativeLiveActivity,
  updateNativeLiveActivity,
  watchPlatformPosition,
} from '../services/platform';
import {
  playArrivalChime,
  playOffRouteAlert,
  playOverspeedBeep,
  suspendSoundEffectsNow,
  unlockSoundEffects,
} from '../services/soundEffects';
import {
  SafetyAlertQueue,
  speakArrivalKo,
  speakKo,
  stopSpeech,
  TurnSpeechAnnouncer,
  unlockSpeechKo,
} from '../services/speech';
import { saveLastActiveTrip } from '../services/storage';
import { isVoiceSearchSupported, startKoreanVoiceSearch } from '../services/voiceSearch';
import { useScreenWakeLock } from '../services/wakeLock';
import type {
  AppSettings,
  DriveHistoryEntry,
  DriveMode,
  ThemeMode,
  TripPlan,
  VoteLogEntry,
} from '../types/app';

interface DriveHudScreenProps {
  trip: TripPlan;
  driveMode: DriveMode;
  settings: AppSettings;
  capturedLaneObservations: ProviderLaneObservation[];
  isDestinationFavorite: boolean;
  deepLinkAction?: { action: 'revote' | 'end'; nonce: number } | null;
  onSwitchToFavorite?: (slot: 'home' | 'work') => void;
  onToggleTts: () => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangePreference: (pref: RoutePreference) => void;
  onSaveDestinationFavorite: () => void;
  onRecordVote: (entry: VoteLogEntry) => void;
  onRecordDriveHistory: (entry: DriveHistoryEntry) => void;
  onOpenDiagnostics: () => void;
  onExit: () => void;
}

const FOLLOW_PADDING = { top: 155, bottom: 150, left: 16, right: 16 };
// Coalesce dong + safety refreshes into a single 5G/LTE radio burst window (60s & 500m)
const COALESCED_CONTEXT_REFRESH_MS = 60_000;
const COALESCED_CONTEXT_MIN_MOVE_M = 500;
const PREFERENCES: RoutePreference[] = ['RECOMMENDED', 'FASTEST', 'TOLL_FREE', 'HIGHWAY_FIRST'];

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
  isDestinationFavorite,
  deepLinkAction,
  onSwitchToFavorite,
  onToggleTts,
  onChangeThemeMode,
  onChangePreference,
  onSaveDestinationFavorite,
  onRecordVote,
  onRecordDriveHistory,
  onOpenDiagnostics,
  onExit,
}: DriveHudScreenProps) {
  energyProfiler.recordHudRender();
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
  const startedAtRef = useRef(Date.now());
  const lastContextFetchRef = useRef<{ at: number; pt: LatLng | null }>({ at: 0, pt: null });
  const spokenSafetyRef = useRef<Set<string>>(new Set());
  const lastOverspeedBeepRef = useRef(0);
  const arrivedTriggeredRef = useRef(false);

  // Phase 17/18: Drive History, Tunnel Dead-Reckoning, Offline & Thermal Guard refs
  const historySavedRef = useRef(false);
  const drivenDistanceMRef = useRef(0);
  const prevTickPosRef = useRef<LatLng | null>(trip.origin);
  const voteStatsRef = useRef({ total: 0, unanimous: 0, majority: 0, tie: 0 });
  const providerWinsRef = useRef<Record<ProviderId, number>>({ tmap: 0, naver: 0, kakao: 0 });
  const providerAgreesRef = useRef<Record<ProviderId, number>>({ tmap: 0, naver: 0, kakao: 0 });
  const lastGoodFixRef = useRef<{ progressM: number; speedKmh: number; atMs: number } | null>(null);
  const simTunnelElapsedSecRef = useRef(0);
  const stopVoiceCmdRef = useRef<(() => void) | null>(null);
  const thermalGuardRef = useRef(false);

  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  const [listeningCmd, setListeningCmd] = useState(false);

  const [routes, setRoutes] = useState<NormalizedRoute[]>(trip.consensus.routes);
  const [waypoints, setWaypoints] = useState<WaypointInput[]>(trip.waypoints);
  const [activePref, setActivePref] = useState<RoutePreference>(trip.preference);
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
  const [simOpen, setSimOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [extAppsOpen, setExtAppsOpen] = useState(false);
  const [simTunnel, setSimTunnel] = useState(false);
  const [gpsTunnelOrWeak, setGpsTunnelOrWeak] = useState(false);
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const prevTunnelWeakRef = useRef(false);
  const safetyQueueRef = useRef(new SafetyAlertQueue(4_000, 12_000));
  const [deadReckoning, setDeadReckoning] = useState<{
    active: boolean;
    extrapolatedM: number;
    speedKmh: number;
    capped: boolean;
  } | null>(null);
  const [isLandscapeSplit, setIsLandscapeSplit] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(orientation: landscape) and (min-width: 600px) and (max-height: 540px)').matches;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const topOverlayRef = useRef<HTMLDivElement | null>(null);
  const [measuredTopHeight, setMeasuredTopHeight] = useState(145);
  const lastMovingRef = useRef<{ speedKmh: number; atMs: number }>({ speedKmh: 0, atMs: 0 });

  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlertItem[]>([]);
  const [osmMaxSpeedKmh, setOsmMaxSpeedKmh] = useState<number | null>(null);
  const [dismissedJunctionKey, setDismissedJunctionKey] = useState<string | null>(null);
  const [turnListOpen, setTurnListOpen] = useState(false);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [voteStats, setVoteStats] = useState({ total: 0, unanimous: 0, majority: 0, tie: 0 });

  const [cooldownMs, setCooldownMs] = useState(0);
  const [lastTrigger, setLastTrigger] = useState<TrackerTrigger>('INITIAL');
  const [loading, setLoading] = useState(false);
  const [hudNotice, setHudNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState(driveMode === 'sim');
  const [speed, setSpeed] = useState<1 | 2 | 5>(2);
  const [forceTie, setForceTie] = useState(false);
  const [forceOutage, setForceOutage] = useState<ProviderId[]>([]);
  const [pinnedProvider, setPinnedProvider] = useState<ProviderId | null>(null);

  const forceTieRef = useRef(forceTie);
  const forceOutageRef = useRef(forceOutage);
  const pinnedProviderRef = useRef(pinnedProvider);
  const settingsRef = useRef(settings);
  const vehiclePosRef = useRef(vehiclePos);
  const voteRef = useRef(vote);
  const routesRef = useRef(routes);
  const waypointsRef = useRef(waypoints);
  const activePrefRef = useRef(activePref);
  const laneObsRef = useRef(capturedLaneObservations);
  const simTunnelRef = useRef(simTunnel);

  forceTieRef.current = forceTie;
  forceOutageRef.current = forceOutage;
  pinnedProviderRef.current = pinnedProvider;
  settingsRef.current = settings;
  vehiclePosRef.current = vehiclePos;
  voteRef.current = vote;
  routesRef.current = routes;
  waypointsRef.current = waypoints;
  activePrefRef.current = activePref;
  laneObsRef.current = capturedLaneObservations;
  simTunnelRef.current = simTunnel;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(
      '(orientation: landscape) and (min-width: 600px) and (max-height: 540px)',
    );
    const onChange = () => setIsLandscapeSplit(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const followPadding = useMemo(() => {
    if (!isLandscapeSplit) return FOLLOW_PADDING;
    const leftPane =
      typeof window !== 'undefined' ? Math.min(332, Math.round(window.innerWidth * 0.37)) : 312;
    return { top: 24, bottom: 24, left: leftPane + 16, right: 56 };
  }, [isLandscapeSplit]);

  const handleUserPan = useCallback(() => setFollowMode(false), []);

  const recordVoteWithStats = useCallback(
    (nextVote: NextTurnVote, trigger: TrackerTrigger, timestamp: number) => {
      onRecordVote(makeLogEntry(nextVote, trigger, timestamp));
      if (nextVote.winningProvider) {
        providerWinsRef.current[nextVote.winningProvider] =
          (providerWinsRef.current[nextVote.winningProvider] ?? 0) + 1;
      }
      for (const p of nextVote.agreeingProviders) {
        providerAgreesRef.current[p] = (providerAgreesRef.current[p] ?? 0) + 1;
      }
      const nextStats = {
        total: voteStatsRef.current.total + 1,
        unanimous: voteStatsRef.current.unanimous + (nextVote.status === 'UNANIMOUS' ? 1 : 0),
        majority: voteStatsRef.current.majority + (nextVote.status === 'MAJORITY' ? 1 : 0),
        tie:
          voteStatsRef.current.tie +
          (nextVote.status === 'TIE_3WAY' || nextVote.status === 'TIE_2WAY' ? 1 : 0),
      };
      voteStatsRef.current = nextStats;
      setVoteStats(nextStats);
    },
    [onRecordVote],
  );

  const saveDriveHistoryOnce = useCallback(
    (arrived: boolean) => {
      if (historySavedRef.current) return;
      const endedAt = Date.now();
      const elapsedSec = Math.max(1, Math.round((endedAt - startedAtRef.current) / 1000));
      const activeWinRoute =
        routesRef.current.find((r) => r.provider === voteRef.current.winningProvider) ??
        routesRef.current[0];
      const plannedDistM = activeWinRoute?.summary.totalDistanceM ?? 0;
      const distanceM = Math.round(
        Math.max(drivenDistanceMRef.current, arrived ? plannedDistM : 0),
      );
      if (!arrived && distanceM < 200 && elapsedSec < 30) {
        return;
      }
      historySavedRef.current = true;
      onRecordDriveHistory({
        id: `drive:${startedAtRef.current}:${endedAt}`,
        startedAt: startedAtRef.current,
        endedAt,
        mode: settingsRef.current.mode,
        driveMode,
        originName: trip.originName || '출발지',
        destinationName: trip.destinationName,
        distanceM,
        elapsedSec,
        arrived,
        voteCounts: { ...voteStatsRef.current },
        providerWinCounts: { ...providerWinsRef.current },
        providerAgreeCounts: { ...providerAgreesRef.current },
      });
    },
    [driveMode, onRecordDriveHistory, trip.destinationName, trip.originName],
  );

  const handleExitDrive = useCallback(() => {
    saveDriveHistoryOnce(false);
    onExit();
  }, [onExit, saveDriveHistoryOnce]);

  useEffect(() => {
    trackerRef.current.updateConfig({
      tieBreakerPolicy: settings.tieBreakerPolicy,
      priorityOrder: settings.priorityOrder,
    });
  }, [settings.tieBreakerPolicy, settings.priorityOrder]);

  useEffect(() => {
    trackerRef.current.setLaneObservations(capturedLaneObservations);
  }, [capturedLaneObservations]);

  // Auto-dismiss transient HUD notice after 3.5s so map stays clear
  useEffect(() => {
    if (!hudNotice) return;
    const t = window.setTimeout(() => setHudNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [hudNotice]);

  // Arrival clock & solar elevation ticker every 30s (arrival clock only shows HH:MM; avoids 2s full HUD re-renders)
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Stale GPS check every 3s in real GPS mode only; updates state strictly when boolean flips
  useEffect(() => {
    if (driveMode !== 'gps') return;
    const id = window.setInterval(() => {
      const health = trackerRef.current.getGpsHealth(Date.now());
      setGpsTunnelOrWeak((prev) => (prev === health.isTunnelOrWeak ? prev : health.isTunnelOrWeak));
    }, 3000);
    return () => window.clearInterval(id);
  }, [driveMode]);

  // Coalesce reverse geocode + nearby safety alerts into ONE 5G/LTE radio burst (60s/500m, or 120s/1000m under auto highway thermal guard)
  const maybeRefreshDongAndSafety = useCallback(async (pt: LatLng, force = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    const prev = lastContextFetchRef.current;
    const moved = prev.pt ? haversineDistanceM(prev.pt, pt) : Infinity;
    const minMs = thermalGuardRef.current
      ? COALESCED_CONTEXT_REFRESH_MS * 2
      : COALESCED_CONTEXT_REFRESH_MS;
    const minMoveM = thermalGuardRef.current
      ? COALESCED_CONTEXT_MIN_MOVE_M * 2
      : COALESCED_CONTEXT_MIN_MOVE_M;
    if (!force && (now - prev.at < minMs || moved < minMoveM)) {
      return;
    }

    lastContextFetchRef.current = { at: now, pt };
    energyProfiler.recordCoalescedBurst();
    const { apiBaseUrl, mode } = settingsRef.current;
    const [dongRes, safetyRes] = await Promise.allSettled([
      reverseGeocode({ apiBaseUrl, point: pt, mode }),
      fetchSafetyNearby({ apiBaseUrl, point: pt, radiusM: 1800, mode }),
    ]);

    if (dongRes.status === 'fulfilled') {
      if (dongRes.value.label) {
        setDongLabel(dongRes.value.label);
      } else if (mode === 'live') {
        setDongLabel(`${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`);
      }
    }
    if (safetyRes.status === 'fulfilled') {
      setSafetyAlerts(safetyRes.value.alerts);
      setOsmMaxSpeedKmh(safetyRes.value.osmMaxSpeedKmh);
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
    recordVoteWithStats(initialVote, 'INITIAL', trip.consensus.timestamp);
    announcerRef.current.maybeSpeak(
      initialVote,
      settings.ttsEnabled,
      settings.soundEffectsEnabled,
    );

    const winRoute =
      trip.consensus.routes.find((r) => r.provider === initialVote.winningProvider) ??
      trip.consensus.routes[0];
    if (winRoute && winRoute.polyline.length >= 2) {
      setVehiclePos(winRoute.polyline[0]);
      prevTickPosRef.current = winRoute.polyline[0];
      setHeadingDeg(bearingDeg(winRoute.polyline[0], winRoute.polyline[1]));
      void maybeRefreshDongAndSafety(winRoute.polyline[0], true);
    } else {
      void maybeRefreshDongAndSafety(trip.origin, true);
    }

    return () => {
      stopSpeech();
      suspendSoundEffectsNow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerArrivalOnce = useCallback(() => {
    if (arrivedTriggeredRef.current) return;
    arrivedTriggeredRef.current = true;
    saveDriveHistoryOnce(true);
    setPlaying(false);
    setSpeedKmh(0);
    setDeadReckoning(null);
    setHudNotice('목적지에 도착했습니다.');
    setArrivalOpen(true);
    playArrivalChime(settingsRef.current.soundEffectsEnabled);
    if (settingsRef.current.ttsEnabled) {
      speakArrivalKo(trip.destinationName);
    }
  }, [saveDriveHistoryOnce, trip.destinationName]);

  const reQueryConsensus = useCallback(
    async (
      trigger: TrackerTrigger,
      override?: {
        forceTie?: boolean;
        forceOutage?: ProviderId[];
        waypoints?: WaypointInput[];
        preference?: RoutePreference;
        customNotice?: string;
      },
    ) => {
      if (inFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsOffline(true);
        setHudNotice('오프라인 상태 — 저장된 경로로 안내를 계속합니다');
        return;
      }
      inFlightRef.current = true;
      setLoading(true);
      setLastTrigger(trigger);

      if (trigger === 'OFF_ROUTE') {
        playOffRouteAlert(settingsRef.current.soundEffectsEnabled);
      }

      try {
        const curSettings = settingsRef.current;
        const curVote = voteRef.current;
        const nextWaypoints = override?.waypoints ?? waypointsRef.current;
        const nextPref = override?.preference ?? activePrefRef.current;

        const res = await requestConsensus({
          apiBaseUrl: curSettings.apiBaseUrl,
          origin: vehiclePosRef.current,
          destination: trip.destination,
          waypoints: nextWaypoints,
          preference: nextPref,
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
        saveLastActiveTrip({
          ...trip,
          waypoints: nextWaypoints,
          preference: nextPref,
          consensus: res,
        });

        const curPinned = pinnedProviderRef.current;
        let pinRevertNotice: string | null = null;
        if (curPinned && !res.routes.some((r) => r.provider === curPinned)) {
          setPinnedProvider(null);
          pinRevertNotice = `${PROVIDER_LABEL_KO[curPinned]} 응답 불가로 다수결 모드로 자동 복귀했습니다`;
        }

        if (driveMode === 'sim' && res.routes.length > 0) {
          const activeProvider =
            curPinned && res.routes.some((r) => r.provider === curPinned)
              ? curPinned
              : nextVote.winningProvider;
          const winRoute =
            res.routes.find((r) => r.provider === activeProvider) ?? res.routes[0];
          const snap = snapPointToPolyline(
            vehiclePosRef.current,
            winRoute.polyline,
            winRoute.cumulativeDistancesM,
            winRoute.summary.totalDurationSec,
          );
          simDistMRef.current = snap.lateralDistanceM < 250 ? snap.progressAlongRouteM : 0;
        }

        const triggerLabel =
          pinRevertNotice ??
          override?.customNotice ??
          (trigger === 'OFF_ROUTE'
            ? '경로 이탈 감지 — 재투표 완료'
            : trigger === 'SKIPPED_EARLIEST_TURN'
              ? '최단 회전 무시 통과 — 재경로 재투표 완료'
              : trigger === 'TURN_COMPLETED'
                ? '회전 통과 — 다음 분기 재투표 완료'
                : trigger === 'PERIODIC_REFRESH'
                  ? '정기 교통 정보 재투표 완료'
                  : '수동 재투표 완료');
        setHudNotice(triggerLabel);
        recordVoteWithStats(nextVote, trigger, res.timestamp);
        announcerRef.current.maybeSpeak(
          nextVote,
          curSettings.ttsEnabled,
          curSettings.soundEffectsEnabled,
        );
      } catch (err) {
        setHudNotice(err instanceof Error ? `재투표 실패: ${err.message}` : '재투표 실패');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [driveMode, recordVoteWithStats, trip.destination, trip.scenarioId],
  );

  const handleTick = useCallback(
    (pos: LatLng, heading: number, liveSpeedKmh: number, accuracyM?: number) => {
      const tickNow = Date.now();
      if (prevTickPosRef.current) {
        const deltaM = haversineDistanceM(prevTickPosRef.current, pos);
        if (deltaM > 0 && deltaM <= 250) {
          drivenDistanceMRef.current += deltaM;
        }
      }
      prevTickPosRef.current = pos;

      setVehiclePos(pos);
      setHeadingDeg(heading);
      setSpeedKmh(liveSpeedKmh);
      if (liveSpeedKmh >= 10) {
        lastMovingRef.current = { speedKmh: liveSpeedKmh, atMs: tickNow };
      }

      const isGoodFix = accuracyM === undefined || accuracyM <= 120;
      if (isGoodFix) {
        const targetProvider = pinnedProviderRef.current ?? voteRef.current.winningProvider;
        const activeRoute =
          routesRef.current.find((r) => r.provider === targetProvider) ?? routesRef.current[0];
        if (activeRoute && activeRoute.polyline.length >= 2) {
          const snap = snapPointToPolyline(
            pos,
            activeRoute.polyline,
            activeRoute.cumulativeDistancesM,
            activeRoute.summary.totalDurationSec,
          );
          lastGoodFixRef.current = {
            progressM: snap.progressAlongRouteM,
            speedKmh: liveSpeedKmh > 0 ? liveSpeedKmh : lastMovingRef.current.speedKmh,
            atMs: tickNow,
          };
        }
        setDeadReckoning((prev) => (prev ? null : prev));
      }

      void maybeRefreshDongAndSafety(pos);

      const tick = trackerRef.current.onGpsTick(pos, tickNow, accuracyM, liveSpeedKmh);
      setVote(tick.vote);
      setCooldownMs(tick.autoRefreshCooldownRemainingMs);
      setGpsAccuracyM(
        typeof accuracyM === 'number' && Number.isFinite(accuracyM)
          ? Math.round(accuracyM)
          : null,
      );
      if (prevTunnelWeakRef.current && !tick.gpsHealth.isTunnelOrWeak && (accuracyM === undefined || accuracyM <= 60)) {
        setHudNotice('터널 탈출 · GPS 복구됨');
      }
      prevTunnelWeakRef.current = tick.gpsHealth.isTunnelOrWeak;
      setGpsTunnelOrWeak(tick.gpsHealth.isTunnelOrWeak);
      announcerRef.current.maybeSpeak(
        tick.vote,
        settingsRef.current.ttsEnabled,
        settingsRef.current.soundEffectsEnabled,
      );

      if (
        tick.vote.status !== 'NO_ROUTE' &&
        tick.vote.remainingDistanceM <= 45 &&
        Date.now() - startedAtRef.current > 2000
      ) {
        triggerArrivalOnce();
        return;
      }

      if (
        tick.trigger === 'OFF_ROUTE' ||
        tick.trigger === 'SKIPPED_EARLIEST_TURN' ||
        tick.trigger === 'TURN_COMPLETED' ||
        tick.trigger === 'PERIODIC_REFRESH'
      ) {
        void reQueryConsensus(tick.trigger);
      }
    },
    [maybeRefreshDongAndSafety, reQueryConsensus, triggerArrivalOnce],
  );

  // Simulator 1 Hz loop (pauses cleanly when tab is hidden; uses tunnel dead-reckoning when simTunnel is ON)
  useEffect(() => {
    if (driveMode !== 'sim') return;
    if (!playing) {
      setSpeedKmh(0);
      return;
    }
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const curRoutes = routesRef.current;
      const targetProvider = pinnedProviderRef.current ?? voteRef.current.winningProvider;
      const winRoute =
        curRoutes.find((r) => r.provider === targetProvider) ?? curRoutes[0];
      if (!winRoute || winRoute.polyline.length < 2) return;

      const totalLen =
        winRoute.cumulativeDistancesM[winRoute.cumulativeDistancesM.length - 1] ?? 0;
      if (simDistMRef.current >= totalLen) {
        triggerArrivalOnce();
        return;
      }

      const stepM = 16 * speed;
      const approxKmh = Math.round(stepM * 3.6);

      if (simTunnelRef.current) {
        if (!lastGoodFixRef.current) {
          lastGoodFixRef.current = {
            progressM: simDistMRef.current,
            speedKmh: approxKmh,
            atMs: Date.now(),
          };
        }
        simTunnelElapsedSecRef.current += speed;
        const dr = computeTunnelDeadReckoning({
          route: winRoute,
          baseProgressM: lastGoodFixRef.current.progressM,
          speedKmh: lastGoodFixRef.current.speedKmh,
          elapsedMs: simTunnelElapsedSecRef.current * 1000,
        });
        if (dr.active) {
          if (prevTickPosRef.current) {
            const deltaM = haversineDistanceM(prevTickPosRef.current, dr.point);
            if (deltaM > 0 && deltaM <= 250) drivenDistanceMRef.current += deltaM;
          }
          prevTickPosRef.current = dr.point;
          simDistMRef.current = dr.progressAlongRouteM;
          setVehiclePos(dr.point);
          setHeadingDeg(dr.bearingDeg);
          setSpeedKmh(dr.clampedSpeedKmh);
          setDeadReckoning({
            active: true,
            extrapolatedM: dr.extrapolatedM,
            speedKmh: dr.clampedSpeedKmh,
            capped: dr.capped,
          });
          energyProfiler.recordGpsTick(false);
          return;
        }
      }

      simTunnelElapsedSecRef.current = 0;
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

      energyProfiler.recordGpsTick(false);
      handleTick(nextPt, interp.bearingDeg, approxKmh, 8);
    }, 1000);

    return () => window.clearInterval(id);
  }, [driveMode, handleTick, playing, speed, triggerArrivalOnce]);

  // Real GPS watchPosition loop (with stationary jitter filter to prevent idle HUD/WebGL churn)
  useEffect(() => {
    if (driveMode !== 'gps') return;

    let lastAccepted: { pt: LatLng; heading: number; atMs: number } | null = null;
    const handle = watchPlatformPosition(
      (fix) => {
        const now = Date.now();
        const pt: LatLng = { lat: fix.latitude, lng: fix.longitude };
        const heading = fix.headingDeg ?? lastAccepted?.heading ?? 0;
        const kmh = fix.speedMs !== null ? Math.max(0, Math.round(fix.speedMs * 3.6)) : 0;

        if (
          lastAccepted &&
          kmh < 3 &&
          haversineDistanceM(lastAccepted.pt, pt) < 4 &&
          Math.abs(signedAngleDiffDeg(lastAccepted.heading, heading)) < 8 &&
          now - lastAccepted.atMs < 5_000
        ) {
          const health = trackerRef.current.heartbeatGps(now, fix.accuracy, kmh);
          setGpsTunnelOrWeak((prev) =>
            prev === health.isTunnelOrWeak ? prev : health.isTunnelOrWeak,
          );
          energyProfiler.recordGpsTick(true);
          return;
        }

        lastAccepted = { pt, heading, atMs: now };
        energyProfiler.recordGpsTick(false);
        handleTick(pt, heading, kmh, fix.accuracy);
      },
      (msg) => {
        setHudNotice(`GPS 수신 오류: ${msg}`);
      },
    );

    return () => handle.stop();
  }, [driveMode, handleTick]);

  // Evaluate safety alerts (speed limit, forward cameras, school zone, overspeed)
  const safetyEval = useMemo(
    () =>
      evaluateSafetyAlerts({
        position: vehiclePos,
        headingDeg,
        speedKmh,
        alerts: safetyAlerts,
        osmMaxSpeedKmh,
        roadName: vote.roadName || dongLabel,
      }),
    [vehiclePos, headingDeg, speedKmh, safetyAlerts, osmMaxSpeedKmh, vote.roadName, dongLabel],
  );

  // Trigger overspeed beep & camera/school zone TTS
  useEffect(() => {
    const now = Date.now();
    if (safetyEval.overspeedLevel !== 'NONE' && now - lastOverspeedBeepRef.current > 4500) {
      lastOverspeedBeepRef.current = now;
      playOverspeedBeep(settings.soundEffectsEnabled);
    }
    if (!settings.ttsEnabled) return;
    if (safetyEval.upcomingCamera && safetyEval.upcomingCamera.distanceM <= 420) {
      const key = `cam:${safetyEval.upcomingCamera.item.id}`;
      if (!spokenSafetyRef.current.has(key)) {
        spokenSafetyRef.current.add(key);
        const roundedDist = Math.max(50, Math.round(safetyEval.upcomingCamera.distanceM / 50) * 50);
        const kind =
          safetyEval.upcomingCamera.item.type === 'CAMERA_SIGNAL_SPEED'
            ? '신호 및 과속 단속'
            : '과속 단속';
        const msg = `약 ${roundedDist}미터 앞 시속 ${safetyEval.upcomingCamera.item.speedLimitKmh}킬로미터 ${kind} 구간입니다.`;
        const speakNow = safetyQueueRef.current.enqueue(key, msg, 1, now);
        if (speakNow) speakKo(speakNow);
      }
    } else if (safetyEval.inSchoolZone || (safetyEval.upcomingSchoolZone && safetyEval.upcomingSchoolZone.distanceM <= 260)) {
      const key = `school:${safetyEval.upcomingSchoolZone?.item.id ?? 'zone'}`;
      if (!spokenSafetyRef.current.has(key)) {
        spokenSafetyRef.current.add(key);
        const dist = safetyEval.upcomingSchoolZone?.distanceM;
        const msg =
          dist && dist > 60
            ? `약 ${Math.max(50, Math.round(dist / 50) * 50)}미터 앞 어린이 보호구역입니다. 시속 30킬로미터 이하로 서행하세요.`
            : '어린이 보호구역입니다. 시속 30킬로미터 이하로 서행하세요.';
        const speakNow = safetyQueueRef.current.enqueue(key, msg, 2, now);
        if (speakNow) speakKo(speakNow);
      }
    }
    const queued = safetyQueueRef.current.flushDue(now);
    if (queued) speakKo(queued);
  }, [safetyEval, settings.ttsEnabled, settings.soundEffectsEnabled]);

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

  const effectiveVote = useMemo<NextTurnVote>(() => {
    if (!pinnedProvider) return vote;
    const hasRoute = routes.some((r) => r.provider === pinnedProvider);
    if (!hasRoute) return vote;
    const pv = vote.providerVotes.find((v) => v.provider === pinnedProvider);
    const roadName = pv?.roadName || vote.roadName;
    const instruction = pv?.instruction || vote.instruction;
    return {
      ...vote,
      winningProvider: pinnedProvider,
      maneuver: pv?.maneuver ?? vote.maneuver,
      bucket: pv?.bucket ?? vote.bucket,
      roadName,
      instruction,
      distanceToTurnM: pv?.distanceToTurnM ?? vote.distanceToTurnM,
      remainingDistanceM: pv?.remainingDistanceM ?? vote.remainingDistanceM,
      remainingDurationSec: pv?.remainingDurationSec ?? vote.remainingDurationSec,
      summaryKo: `${PROVIDER_LABEL_KO[pinnedProvider]} 고정 · ${roadName || '진행 방향'}`,
    };
  }, [pinnedProvider, routes, vote]);

  const winningRoute = useMemo(
    () => routes.find((r) => r.provider === effectiveVote.winningProvider) ?? routes[0] ?? null,
    [routes, effectiveVote.winningProvider],
  );
  const totalRouteDistM = Math.max(1, winningRoute?.summary.totalDistanceM ?? 1);
  const progressRatio = Math.max(
    0,
    Math.min(1, 1 - effectiveVote.remainingDistanceM / totalRouteDistM),
  );
  const currentDistAlongM = Math.max(0, totalRouteDistM - effectiveVote.remainingDistanceM);
  const highwayState = useMemo(
    () => extractUpcomingHighwayFacilities(winningRoute, currentDistAlongM, speedKmh, 3),
    [winningRoute, currentDistAlongM, speedKmh],
  );
  const topHighwayHint =
    highwayState.isHighwayMode && highwayState.facilities[0]
      ? `${highwayState.facilities[0].name} ${formatDistanceKo(highwayState.facilities[0].distanceAheadM)}`
      : '';

  const arrivalClockMinute = Math.floor(nowMs / 60_000);
  useEffect(() => {
    if (!liveActivityStartedRef.current) return;
    void updateNativeLiveActivity({
      vote: effectiveVote,
      routes,
      remainingDistanceM: effectiveVote.remainingDistanceM,
      remainingDurationSec: effectiveVote.remainingDurationSec,
      progressRatio,
      highwayHint: topHighwayHint,
    });
  }, [arrivalClockMinute, effectiveVote, progressRatio, routes, topHighwayHint]);

  const handleToggleTtsWithUnlock = () => {
    unlockSoundEffects();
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

  const handleAddNearbyWaypoint = (place: PlaceCandidate) => {
    const nextWps: WaypointInput[] = [
      ...waypoints.slice(0, 2),
      { lat: place.location.lat, lng: place.location.lng, name: place.name },
    ];
    setWaypoints(nextWps);
    void reQueryConsensus('MANUAL', {
      waypoints: nextWps,
      customNotice: `경유지 "${place.name}" 추가 — 재투표 완료`,
    });
  };

  const handleMoveMidDriveWaypoint = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= waypoints.length) return;
    const nextWps = [...waypoints];
    [nextWps[idx], nextWps[target]] = [nextWps[target], nextWps[idx]];
    setWaypoints(nextWps);
    void reQueryConsensus('MANUAL', {
      waypoints: nextWps,
      customNotice: '경유지 순서 변경 — 재투표 완료',
    });
  };

  const handleRemoveMidDriveWaypoint = (idx: number) => {
    const removed = waypoints[idx];
    const nextWps = waypoints.filter((_, i) => i !== idx);
    setWaypoints(nextWps);
    void reQueryConsensus('MANUAL', {
      waypoints: nextWps,
      customNotice: `경유지 "${removed?.name || idx + 1}" 건너뜀 — 재투표 완료`,
    });
  };

  const handleSwitchMidDrivePref = (pref: RoutePreference) => {
    if (pref === activePref) return;
    setActivePref(pref);
    onChangePreference(pref);
    void reQueryConsensus('MANUAL', {
      preference: pref,
      customNotice: `경로 옵션 "${PREFERENCE_LABEL_KO[pref]}" 변경 — 재투표 완료`,
    });
  };

  const handlePinProvider = (provider: ProviderId | null) => {
    if (provider === null || provider === pinnedProvider) {
      if (pinnedProvider !== null) {
        setPinnedProvider(null);
        setHudNotice('공급자 고정 해제 — 3사 다수결로 복귀');
      }
      return;
    }
    if (!routes.some((r) => r.provider === provider)) return;
    setPinnedProvider(provider);
    setHudNotice(`${PROVIDER_LABEL_KO[provider]} 경로로 임시 고정됨 (오류 시 자동 복귀)`);
  };

  // Online/offline tracking + automatic single re-vote on reconnect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = () => {
      setIsOffline(true);
      setHudNotice('네트워크 연결 끊김 — 저장된 경로로 안내를 유지합니다');
    };
    const onOnline = () => {
      setIsOffline(false);
      setHudNotice('네트워크 복구 — 경로를 재확인합니다');
      void reQueryConsensus('MANUAL', { customNotice: '네트워크 복구 — 최신 교통 정보 반영 완료' });
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      stopVoiceCmdRef.current?.();
    };
  }, [reQueryConsensus]);

  // Execute iOS Live Activity Link actions (navivote://drive?action=revote|end)
  const lastDeepLinkNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!deepLinkAction || lastDeepLinkNonceRef.current === deepLinkAction.nonce) return;
    lastDeepLinkNonceRef.current = deepLinkAction.nonce;
    if (deepLinkAction.action === 'revote') {
      void reQueryConsensus('MANUAL', { customNotice: 'Live Activity — 재투표 완료' });
    } else if (deepLinkAction.action === 'end') {
      handleExitDrive();
    }
  }, [deepLinkAction, handleExitDrive, reQueryConsensus]);

  // Consume pending iOS 17 LiveActivityIntent end action when app resumes from Lock Screen
  useEffect(() => {
    let active = true;
    const onVisibility = () => {
      if (document.hidden || !liveActivityStartedRef.current) return;
      void consumePendingNativeLiveActivityAction().then((action) => {
        if (active && action === 'end') {
          handleExitDrive();
        }
      });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [handleExitDrive]);

  const handleToggleVoiceCommand = () => {
    if (listeningCmd) {
      stopVoiceCmdRef.current?.();
      stopVoiceCmdRef.current = null;
      setListeningCmd(false);
      return;
    }
    if (!isVoiceSearchSupported()) {
      setHudNotice('이 브라우저는 음성 명령을 지원하지 않습니다.');
      return;
    }
    setListeningCmd(true);
    setHudNotice('듣는 중… (재투표 · 주유소 · 음소거 · 집 · 회사 · 종료)');
    stopVoiceCmdRef.current = startKoreanVoiceSearch({
      onResult: (transcript) => {
        const cmd = parseKoreanDriveCommand(transcript);
        if (cmd.type === 'REVOTE') {
          void reQueryConsensus('MANUAL', { customNotice: '음성 명령: 재투표 완료' });
        } else if (cmd.type === 'NEARBY_FUEL') {
          setNearbyOpen(true);
          setHudNotice('음성 명령: 주변 주유소·충전소 검색');
        } else if (cmd.type === 'MUTE_ON') {
          if (settingsRef.current.ttsEnabled) onToggleTts();
          setHudNotice('음성 명령: 음성 안내 꺼짐');
        } else if (cmd.type === 'MUTE_OFF') {
          if (!settingsRef.current.ttsEnabled) onToggleTts();
          setHudNotice('음성 명령: 음성 안내 켜짐');
        } else if (cmd.type === 'TOGGLE_MUTE') {
          onToggleTts();
          setHudNotice('음성 명령: 음성 안내 전환');
        } else if (cmd.type === 'GO_HOME' && onSwitchToFavorite) {
          onSwitchToFavorite('home');
        } else if (cmd.type === 'GO_WORK' && onSwitchToFavorite) {
          onSwitchToFavorite('work');
        } else if (cmd.type === 'END_DRIVE') {
          handleExitDrive();
        } else {
          setHudNotice(cmd.labelKo);
        }
      },
      onError: (msg) => setHudNotice(msg),
      onEnd: () => {
        stopVoiceCmdRef.current = null;
        setListeningCmd(false);
      },
    });
  };

  // Only treat weak GPS as a tunnel dark-mode trigger when actually moving into/inside a tunnel
  const hasTunnelRoadContext = Boolean(
    effectiveVote.tunnelContext || /(터널|지하차도)/u.test(effectiveVote.roadName || ''),
  );
  const recentlyMovingFast =
    speedKmh >= 15 ||
    (lastMovingRef.current.speedKmh >= 15 && nowMs - lastMovingRef.current.atMs < 20_000);
  const inTunnel = simTunnel || (gpsTunnelOrWeak && recentlyMovingFast && hasTunnelRoadContext);
  const isWeakGpsOnly = gpsTunnelOrWeak && !inTunnel;

  // Automatic highway straight-cruising thermal/battery guard (no Eco Mode toggle)
  const thermalGuardActive =
    speedKmh >= 70 && effectiveVote.distanceToTurnM >= 5000 && !inTunnel;
  thermalGuardRef.current = thermalGuardActive;
  useEffect(() => {
    energyProfiler.setThermalGuardActive(thermalGuardActive);
    return () => energyProfiler.setThermalGuardActive(false);
  }, [thermalGuardActive]);

  // Real-GPS 1 Hz tunnel dead-reckoning when GPS goes stale/weak inside a tunnel (never calls onGpsTick)
  useEffect(() => {
    if (driveMode !== 'gps' || !inTunnel) return;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const lastGood = lastGoodFixRef.current;
      if (!lastGood) return;
      const elapsedSec = (Date.now() - lastGood.atMs) / 1000;
      if (elapsedSec < 3) return;
      const targetProvider = pinnedProviderRef.current ?? voteRef.current.winningProvider;
      const activeRoute =
        routesRef.current.find((r) => r.provider === targetProvider) ?? routesRef.current[0];
      if (!activeRoute || activeRoute.polyline.length < 2) return;
      const dr = computeTunnelDeadReckoning({
        route: activeRoute,
        baseProgressM: lastGood.progressM,
        speedKmh: lastGood.speedKmh,
        elapsedMs: elapsedSec * 1000,
      });
      if (!dr.active || dr.extrapolatedM <= 0) return;
      setVehiclePos(dr.point);
      setHeadingDeg(dr.bearingDeg);
      setSpeedKmh(dr.clampedSpeedKmh);
      setDeadReckoning({
        active: true,
        extrapolatedM: dr.extrapolatedM,
        speedKmh: dr.clampedSpeedKmh,
        capped: dr.capped,
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [driveMode, inTunnel]);

  const effectiveTheme: 'day' | 'night' =
    settings.themeMode === 'day'
      ? 'day'
      : settings.themeMode === 'night'
        ? 'night'
        : resolveAutoDayNight(vehiclePos.lat, vehiclePos.lng, new Date(nowMs), inTunnel);

  const junctionKey = effectiveVote.decisionPoint
    ? `${effectiveVote.decisionPoint.lat.toFixed(4)},${effectiveVote.decisionPoint.lng.toFixed(4)}:${effectiveVote.maneuver}`
    : null;
  // Suppress junction zoom card while stationary (<8 km/h) so parked map view stays wide open
  const isActivelyMoving = speedKmh >= 8 || (driveMode === 'sim' && playing);
  const showJunctionZoom =
    isActivelyMoving &&
    Boolean(junctionKey) &&
    dismissedJunctionKey !== junctionKey &&
    shouldShowJunctionZoom(effectiveVote.maneuver, effectiveVote.distanceToTurnM);

  // Measure top overlay dynamically so left/right HUD rails never drift or overlap
  useEffect(() => {
    const el = topOverlayRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) setMeasuredTopHeight(h);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const topRailOffsetPx = measuredTopHeight + 6;

  const isOverspeed = safetyEval.overspeedLevel !== 'NONE';

  return (
    <div className={`hud-fullbleed ${effectiveTheme === 'day' ? 'hud-day' : ''}`}>
      <MapCanvas
        fullBleed
        hideMapBadge
        theme={effectiveTheme}
        routes={routes}
        winningProvider={effectiveVote.winningProvider}
        decisionPoint={effectiveVote.decisionPoint}
        vehiclePosition={vehiclePos}
        vehicleHeadingDeg={headingDeg}
        origin={trip.origin}
        destination={trip.destination}
        waypoints={waypoints}
        safetyAlerts={safetyAlerts}
        speedKmh={speedKmh}
        distanceToTurnM={effectiveVote.distanceToTurnM}
        trafficColorRoute
        followVehicle={followMode}
        pitchDeg={is3D ? 56 : 0}
        courseUp={is3D}
        followPadding={followPadding}
        recenterNonce={recenterNonce}
        onUserPan={handleUserPan}
        height="100%"
      />

      {/* Top TurnBanner + VoterBadges + Pinned Banner + Auto JunctionZoomCard */}
      <div className="hud-top-overlay" ref={topOverlayRef}>
        <TurnBanner
          vote={effectiveVote}
          cooldownRemainingMs={cooldownMs}
          loading={loading}
          ttsEnabled={settings.ttsEnabled}
          theme={effectiveTheme}
          onToggleTts={handleToggleTtsWithUnlock}
          onManualRevote={() => {
            unlockSoundEffects();
            void reQueryConsensus('MANUAL');
          }}
        />
        <VoterBadges vote={effectiveVote} errors={errors} compact />

        {pinnedProvider && (
          <button
            type="button"
            className="hud-pin-banner"
            onClick={() => handlePinProvider(null)}
            aria-label="공급자 고정 해제하고 다수결로 복귀"
          >
            <Pin size={12} />
            <span>{PROVIDER_LABEL_KO[pinnedProvider]} 고정 중 · 탭해 해제</span>
            <X size={12} />
          </button>
        )}

        {showJunctionZoom && junctionKey && (
          <JunctionZoomCard
            maneuver={effectiveVote.maneuver}
            roadName={effectiveVote.roadName}
            distanceToTurnM={effectiveVote.distanceToTurnM}
            secondaryRoadName={effectiveVote.secondaryTurn?.roadName}
            onDismiss={() => setDismissedJunctionKey(junctionKey)}
          />
        )}

        {quotaWarnings.length > 0 && (
          <div
            className="alert-box"
            style={{
              padding: '5px 10px',
              fontSize: 11,
              borderColor: 'rgba(245,158,11,0.6)',
              background: 'rgba(120,53,15,0.92)',
              color: '#fde68a',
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
              background: 'rgba(15, 23, 42, 0.94)',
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

      {/* Left floating column: Speedometer + SpeedLimitWidget + Auto HighwayModeCard */}
      <div
        className="hud-left-column"
        style={{ top: `${topRailOffsetPx}px` }}
      >
        <div className="hud-speed-row">
          <div
            className={`hud-speed-badge compact ${isOverspeed ? 'overspeed' : ''}`}
            style={{ position: 'static' }}
            aria-label={`현재 속도 ${speedKmh} km/h`}
          >
            <span className="hud-speed-value">{speedKmh}</span>
            <span className="hud-speed-unit">km/h</span>
          </div>
          <SpeedLimitWidget evaluation={safetyEval} theme={effectiveTheme} compact />
        </div>
        <HighwayModeCard highwayState={highwayState} theme={effectiveTheme} />
      </div>

      {/* Right floating quick rail (5 compact FABs so zero overlap even with JunctionZoom open) */}
      <div
        className="hud-right-rail compact"
        style={{ top: `${topRailOffsetPx}px` }}
      >
        <button
          type="button"
          className="hud-fab"
          onClick={() => setNearbyOpen(true)}
          aria-label="주변 주유소·충전소·주차장 검색"
          title="주변 검색 (경유지 추가)"
        >
          <Fuel size={16} />
        </button>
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
            <SunMoon size={16} />
          ) : settings.themeMode === 'day' ? (
            <Sun size={16} />
          ) : (
            <Moon size={16} />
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
          <Compass size={17} />
        </button>
        {driveMode === 'sim' ? (
          <button
            type="button"
            className={`hud-fab ${simOpen ? 'active' : ''}`}
            onClick={() => setSimOpen((v) => !v)}
            aria-label="시뮬레이터 제어 토글"
          >
            <SlidersHorizontal size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="hud-fab"
            onClick={onOpenDiagnostics}
            aria-label="실기기 진단 열기"
          >
            <Activity size={16} />
          </button>
        )}
        <button
          type="button"
          className={`hud-fab ${listeningCmd ? 'active' : ''}`}
          style={listeningCmd ? { background: '#dc2626', borderColor: '#fda4af' } : undefined}
          onClick={handleToggleVoiceCommand}
          aria-label={listeningCmd ? '음성 명령 듣기 중지' : '음성 명령 실행 (재투표·주유소·음소거·집·회사·종료)'}
          title="음성 명령 (Push-to-Talk)"
        >
          {listeningCmd ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
      </div>

      {/* Bottom dock: Offline pill + Tunnel pill + Dong pill + 3-provider Lane Bar + Simulator + Dock Card */}
      <div className="hud-bottom-dock">
        {isOffline && (
          <div className="hud-offline-pill" role="status">
            <WifiOff size={12} color="#fde68a" />
            <span>오프라인 안내 중 · 저장 경로 사용</span>
          </div>
        )}

        {inTunnel && (
          <div className="hud-tunnel-pill" role="status">
            <Radio size={13} color="#f87171" />
            <span>
              {deadReckoning?.active
                ? `터널 추정 주행중 (+${formatDistanceKo(deadReckoning.extrapolatedM)} · ${deadReckoning.speedKmh} km/h)`
                : '터널 주행중 · GPS 이탈 보호'}
            </span>
          </div>
        )}

        {isWeakGpsOnly && (
          <div className="hud-weak-gps-pill" role="status">
            <WifiOff size={12} color={effectiveTheme === 'day' ? '#64748b' : '#fbbf24'} />
            <span>
              {gpsAccuracyM !== null && gpsAccuracyM > 120
                ? `GPS 신호 약함 · ±${gpsAccuracyM}m`
                : 'GPS 신호 대기 중'}
            </span>
          </div>
        )}

        <div className="hud-dong-pill" aria-label={`현재 위치 ${dongLabel}`}>
          <Compass size={12} color="#2563eb" />
          <span>{dongLabel}</span>
        </div>

        {effectiveVote.laneVote && <LaneGuidanceBar laneVote={effectiveVote.laneVote} theme={effectiveTheme} />}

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
            onToggleTunnel={() =>
              setSimTunnel((t) => {
                const next = !t;
                if (!next) {
                  simTunnelElapsedSecRef.current = 0;
                  setDeadReckoning(null);
                }
                return next;
              })
            }
          />
        )}

        <div className="hud-dock-card slim">
          <div className="row-between" style={{ gap: 8 }}>
            <button type="button" className="hud-end-btn slim" onClick={handleExitDrive}>
              안내종료
            </button>
            <div style={{ textAlign: 'right', flex: 1, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}>
                <strong className="tabular" style={{ fontSize: 16.5, whiteSpace: 'nowrap' }}>
                  {formatArrivalClockKo(effectiveVote.remainingDurationSec, nowMs)}
                </strong>
                <span className="tabular" style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {formatDistanceKo(effectiveVote.remainingDistanceM)}
                </span>
              </div>
              <div
                className="row"
                style={{
                  justifyContent: 'flex-end',
                  gap: 4,
                  minWidth: 0,
                }}
              >
                <span
                  className="muted tabular"
                  style={{
                    fontSize: 11,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {formatDurationKo(effectiveVote.remainingDurationSec)} 남음 · {trip.destinationName}
                </span>
                {wakeLocked && (
                  <span
                    className="pill"
                    style={{ fontSize: 9, padding: '0 4px', flexShrink: 0, whiteSpace: 'nowrap' }}
                    title="주행 중 화면 꺼짐 방지 활성"
                  >
                    <Moon size={8} /> 유지
                  </span>
                )}
              </div>
            </div>
            <div className="row" style={{ gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                className={`hud-dock-mini-btn ${prefsOpen ? 'active' : ''}`}
                onClick={() => {
                  setPrefsOpen((v) => !v);
                  setExtAppsOpen(false);
                }}
                aria-label="경로 옵션 및 공급자 고정"
                title={`경로 옵션 (${PREFERENCE_LABEL_KO[activePref]}) · 공급자 고정`}
              >
                <Route size={14} />
              </button>
              {winningRoute && (
                <button
                  type="button"
                  className="hud-dock-mini-btn"
                  onClick={() => setTurnListOpen(true)}
                  aria-label="전체 경로 턴 리스트"
                  title="전체 경로 상세"
                >
                  <ListOrdered size={14} />
                </button>
              )}
              <button
                type="button"
                className={`hud-dock-mini-btn ${extAppsOpen ? 'active' : ''}`}
                onClick={() => {
                  setExtAppsOpen((v) => !v);
                  setPrefsOpen(false);
                }}
                aria-label="외부 내비 앱 열기"
                title="외부 내비 앱 열기"
              >
                <ExternalLink size={14} />
              </button>
            </div>
          </div>

          <TrafficProgressBar
            segments={winningRoute?.trafficSegments}
            progressRatio={progressRatio}
            theme={effectiveTheme}
          />

          {prefsOpen && (
            <div className="hud-drawer-stack">
              <div className="hud-pref-chips">
                {PREFERENCES.map((pref) => (
                  <button
                    key={pref}
                    type="button"
                    className={`hud-pref-chip ${activePref === pref ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center' }}
                    disabled={loading}
                    onClick={() => {
                      handleSwitchMidDrivePref(pref);
                      setPrefsOpen(false);
                    }}
                  >
                    {PREFERENCE_LABEL_KO[pref]}
                  </button>
                ))}
              </div>
              <div className="hud-pin-row" role="group" aria-label="공급자 임시 고정">
                <button
                  type="button"
                  className={`hud-pin-chip ${pinnedProvider === null ? 'active' : ''}`}
                  onClick={() => {
                    handlePinProvider(null);
                    setPrefsOpen(false);
                  }}
                >
                  다수결
                </button>
                {ALL_PROVIDERS.map((p) => {
                  const available = routes.some((r) => r.provider === p);
                  const active = pinnedProvider === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      className={`hud-pin-chip ${active ? 'active' : ''}`}
                      disabled={!available}
                      onClick={() => {
                        handlePinProvider(p);
                        setPrefsOpen(false);
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 999,
                          background: active ? '#ffffff' : PROVIDER_COLOR[p],
                          flexShrink: 0,
                        }}
                      />
                      {PROVIDER_LABEL_KO[p]} 고정
                    </button>
                  );
                })}
              </div>
              {waypoints.length > 0 && (
                <div className="hud-wp-row" role="group" aria-label="주행 중 경유지 순서 조정 및 건너뛰기">
                  {waypoints.map((wp, idx) => (
                    <span key={`${wp.lat}-${wp.lng}-${idx}`} className="hud-wp-chip">
                      <strong style={{ color: '#818cf8' }}>경유{idx + 1}</strong>
                      <span>{wp.name || `${wp.lat.toFixed(3)},${wp.lng.toFixed(3)}`}</span>
                      {waypoints.length > 1 && (
                        <>
                          <button
                            type="button"
                            className="hud-wp-btn"
                            disabled={loading || idx === 0}
                            aria-label={`경유지 ${idx + 1} 앞으로`}
                            onClick={() => handleMoveMidDriveWaypoint(idx, -1)}
                          >
                            <ArrowLeft size={10} />
                          </button>
                          <button
                            type="button"
                            className="hud-wp-btn"
                            disabled={loading || idx === waypoints.length - 1}
                            aria-label={`경유지 ${idx + 1} 뒤로`}
                            onClick={() => handleMoveMidDriveWaypoint(idx, 1)}
                          >
                            <ArrowRight size={10} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="hud-wp-btn"
                        disabled={loading}
                        aria-label={`경유지 ${idx + 1} 건너뛰기`}
                        onClick={() => handleRemoveMidDriveWaypoint(idx)}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {extAppsOpen && (
            <DeepLinkBar
              origin={vehiclePos}
              originName={dongLabel}
              destination={trip.destination}
              destinationName={trip.destinationName}
            />
          )}
        </div>
      </div>

      <TurnListSheet
        open={turnListOpen}
        route={winningRoute}
        destinationName={trip.destinationName}
        onClose={() => setTurnListOpen(false)}
      />

      <NearbyPoiSheet
        open={nearbyOpen}
        near={vehiclePos}
        apiBaseUrl={settings.apiBaseUrl}
        mode={settings.mode}
        actionLabel="경유지 추가"
        onSelectPlace={handleAddNearbyWaypoint}
        onClose={() => setNearbyOpen(false)}
      />

      <ArrivalSummaryModal
        open={arrivalOpen}
        destinationName={trip.destinationName}
        elapsedSec={Math.round((Date.now() - startedAtRef.current) / 1000)}
        totalDistanceM={totalRouteDistM}
        voteCounts={voteStats}
        savedFavorite={isDestinationFavorite}
        onSaveFavorite={onSaveDestinationFavorite}
        onFinish={handleExitDrive}
      />
    </div>
  );
}
