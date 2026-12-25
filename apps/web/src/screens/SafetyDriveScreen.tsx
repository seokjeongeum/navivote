import {
  bearingDeg,
  computeCumulativeDistances,
  evaluateSafetyAlerts,
  haversineDistanceM,
  interpolateAlongPolyline,
  resolveAutoDayNight,
  signedAngleDiffDeg,
  type LatLng,
  type NearbyPoiCategory,
  type NormalizedRoute,
  type PlaceCandidate,
  type SafetyAlertItem,
} from '@navivote/consensus';

const EMPTY_ROUTES: NormalizedRoute[] = [];
import {
  Compass,
  Fuel,
  Moon,
  Navigation,
  ParkingSquare,
  Play,
  Square,
  Sun,
  SunMoon,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapCanvas } from '../components/MapCanvas';
import { NearbyPoiSheet } from '../components/NearbyPoiSheet';
import { SpeedLimitWidget } from '../components/SpeedLimitWidget';
import { fetchSafetyNearby, reverseGeocode } from '../services/apiClient';
import { energyProfiler } from '../services/energyProfiler';
import { watchPlatformPosition } from '../services/platform';
import { playOverspeedBeep, suspendSoundEffectsNow } from '../services/soundEffects';
import { speakCameraAlertKo, speakSchoolZoneAlertKo, stopSpeech } from '../services/speech';
import { useScreenWakeLock } from '../services/wakeLock';
import type { AppSettings, DriveMode, ThemeMode } from '../types/app';

interface SafetyDriveScreenProps {
  initialDriveMode: DriveMode;
  initialLocation: LatLng;
  settings: AppSettings;
  onToggleTts: () => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onSelectDestination: (place: PlaceCandidate) => void;
  onExit: () => void;
}

// Realistic Dongtan 9-dong loop passing 화성신동초등학교 (30km/h school zone) and 동탄신리천로 camera (50km/h)
const DONGTAN_SAFETY_LOOP: LatLng[] = [
  { lat: 37.174961, lng: 127.133409 },
  { lat: 37.1759, lng: 127.13325 },
  { lat: 37.1765, lng: 127.1331 }, // 화성신동초 스쿨존
  { lat: 37.1779, lng: 127.1326 },
  { lat: 37.1792, lng: 127.1322 }, // 동탄신리천로 신호·과속 단속 50
  { lat: 37.1806, lng: 127.1319 },
  { lat: 37.1812, lng: 127.1342 },
  { lat: 37.1782, lng: 127.1351 },
  { lat: 37.174961, lng: 127.133409 },
];
const LOOP_CUM = computeCumulativeDistances(DONGTAN_SAFETY_LOOP);
const LOOP_TOTAL_M = LOOP_CUM[LOOP_CUM.length - 1] || 1500;
const SAFETY_PADDING = { top: 120, bottom: 185, left: 16, right: 16 };
const COALESCED_CONTEXT_REFRESH_MS = 60_000;
const COALESCED_CONTEXT_MIN_MOVE_M = 500;

export function SafetyDriveScreen({
  initialDriveMode,
  initialLocation,
  settings,
  onToggleTts,
  onChangeThemeMode,
  onSelectDestination,
  onExit,
}: SafetyDriveScreenProps) {
  energyProfiler.recordHudRender();
  useScreenWakeLock(true);

  const [driveMode, setDriveMode] = useState<DriveMode>(initialDriveMode);
  const [vehiclePos, setVehiclePos] = useState<LatLng>(
    initialDriveMode === 'sim' ? DONGTAN_SAFETY_LOOP[0] : initialLocation,
  );
  const [headingDeg, setHeadingDeg] = useState(352);
  const [speedKmh, setSpeedKmh] = useState(initialDriveMode === 'sim' ? 38 : 0);
  const [simTargetSpeedKmh, setSimTargetSpeedKmh] = useState<28 | 48 | 64>(48);
  const [simPlaying, setSimPlaying] = useState(initialDriveMode === 'sim');
  const [dongLabel, setDongLabel] = useState('화성시 동탄구 동탄9동');
  const [is3D, setIs3D] = useState(true);
  const [followMode, setFollowMode] = useState(true);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlertItem[]>([]);
  const [osmMaxSpeedKmh, setOsmMaxSpeedKmh] = useState<number | null>(null);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [nearbyInitialCat, setNearbyInitialCat] = useState<NearbyPoiCategory>('gas');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const simDistRef = useRef(0);
  const lastContextFetchRef = useRef<{ at: number; pt: LatLng | null }>({ at: 0, pt: null });
  const spokenAlertsRef = useRef<Set<string>>(new Set());
  const lastBeepAtRef = useRef(0);

  const handleUserPan = useCallback(() => setFollowMode(false), []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      window.clearInterval(id);
      stopSpeech();
      suspendSoundEffectsNow();
    };
  }, []);

  // Coalesce safety alerts + dong reverse geocode into a single radio burst (60s & 500m)
  useEffect(() => {
    const now = Date.now();
    const last = lastContextFetchRef.current;
    if (
      !last.pt ||
      (now - last.at >= COALESCED_CONTEXT_REFRESH_MS &&
        haversineDistanceM(last.pt, vehiclePos) >= COALESCED_CONTEXT_MIN_MOVE_M)
    ) {
      lastContextFetchRef.current = { at: now, pt: vehiclePos };
      energyProfiler.recordCoalescedBurst();
      const apiMode = driveMode === 'sim' ? 'mock' : settings.mode;
      void Promise.allSettled([
        fetchSafetyNearby({
          apiBaseUrl: settings.apiBaseUrl,
          point: vehiclePos,
          radiusM: 1800,
          mode: apiMode,
        }),
        reverseGeocode({
          apiBaseUrl: settings.apiBaseUrl,
          point: vehiclePos,
          mode: apiMode,
        }),
      ]).then(([safetyRes, dongRes]) => {
        if (safetyRes.status === 'fulfilled') {
          setSafetyAlerts(safetyRes.value.alerts);
          setOsmMaxSpeedKmh(safetyRes.value.osmMaxSpeedKmh);
        }
        if (dongRes.status === 'fulfilled' && dongRes.value.label) {
          setDongLabel(dongRes.value.label);
        }
      });
    }
  }, [vehiclePos, settings.apiBaseUrl, settings.mode, driveMode]);

  // Real GPS watch mode (with stationary jitter filter to prevent idle HUD/WebGL wakeups)
  useEffect(() => {
    if (driveMode !== 'gps') return;
    let prevPos: LatLng | null = null;
    let prevHeading = 0;
    let prevAcceptedAt = 0;
    const handle = watchPlatformPosition(
      (fix) => {
        const now = Date.now();
        const nextPt = { lat: fix.latitude, lng: fix.longitude };
        const speed =
          fix.speedMs !== null && Number.isFinite(fix.speedMs)
            ? Math.max(0, Math.round(fix.speedMs * 3.6))
            : 0;
        let nextHeading = prevHeading;
        if (fix.headingDeg !== null && Number.isFinite(fix.headingDeg)) {
          nextHeading = fix.headingDeg;
        } else if (prevPos && haversineDistanceM(prevPos, nextPt) > 4) {
          nextHeading = bearingDeg(prevPos, nextPt);
        }

        if (
          prevPos &&
          speed < 3 &&
          haversineDistanceM(prevPos, nextPt) < 4 &&
          Math.abs(signedAngleDiffDeg(prevHeading, nextHeading)) < 8 &&
          now - prevAcceptedAt < 5_000
        ) {
          energyProfiler.recordGpsTick(true);
          return;
        }

        energyProfiler.recordGpsTick(false);
        prevPos = nextPt;
        prevHeading = nextHeading;
        prevAcceptedAt = now;
        setVehiclePos(nextPt);
        setSpeedKmh(speed);
        setHeadingDeg(nextHeading);
      },
      () => {},
    );
    return () => handle.stop();
  }, [driveMode]);

  // Simulated 1 Hz free-drive loop along Dongtan 9-dong (aligned with real 1 Hz GPS cadence)
  useEffect(() => {
    if (driveMode !== 'sim' || !simPlaying) return;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const mps = simTargetSpeedKmh / 3.6;
      const nextDist = (simDistRef.current + mps * 1.0) % LOOP_TOTAL_M;
      simDistRef.current = nextDist;
      const interp = interpolateAlongPolyline(DONGTAN_SAFETY_LOOP, LOOP_CUM, nextDist);
      energyProfiler.recordGpsTick(false);
      setVehiclePos(interp.point);
      setHeadingDeg(interp.bearingDeg);
      setSpeedKmh(simTargetSpeedKmh);
    }, 1000);
    return () => window.clearInterval(id);
  }, [driveMode, simPlaying, simTargetSpeedKmh]);

  const safetyEval = useMemo(
    () =>
      evaluateSafetyAlerts({
        position: vehiclePos,
        headingDeg,
        speedKmh,
        alerts: safetyAlerts,
        osmMaxSpeedKmh,
        roadName: dongLabel,
      }),
    [vehiclePos, headingDeg, speedKmh, safetyAlerts, osmMaxSpeedKmh, dongLabel],
  );

  // Trigger voice & chime warnings cleanly without spam
  useEffect(() => {
    const now = Date.now();
    if (safetyEval.overspeedLevel !== 'NONE' && now - lastBeepAtRef.current > 4000) {
      lastBeepAtRef.current = now;
      playOverspeedBeep(settings.soundEffectsEnabled);
    }

    if (!settings.ttsEnabled) return;
    if (safetyEval.upcomingCamera && safetyEval.upcomingCamera.distanceM <= 420) {
      const key = `cam:${safetyEval.upcomingCamera.item.id}`;
      if (!spokenAlertsRef.current.has(key)) {
        spokenAlertsRef.current.add(key);
        speakCameraAlertKo(
          safetyEval.upcomingCamera.item.speedLimitKmh,
          safetyEval.upcomingCamera.distanceM,
          safetyEval.upcomingCamera.item.type === 'CAMERA_SIGNAL_SPEED',
        );
      }
    } else if (safetyEval.inSchoolZone || (safetyEval.upcomingSchoolZone && safetyEval.upcomingSchoolZone.distanceM <= 260)) {
      const id = safetyEval.upcomingSchoolZone?.item.id ?? 'zone';
      const key = `school:${id}`;
      if (!spokenAlertsRef.current.has(key)) {
        spokenAlertsRef.current.add(key);
        speakSchoolZoneAlertKo(safetyEval.upcomingSchoolZone?.distanceM);
      }
    }
  }, [safetyEval, settings.ttsEnabled, settings.soundEffectsEnabled]);

  const effectiveTheme = useMemo(() => {
    if (settings.themeMode === 'day') return 'day';
    if (settings.themeMode === 'night') return 'night';
    return resolveAutoDayNight(vehiclePos.lat, vehiclePos.lng, new Date(nowMs), false);
  }, [settings.themeMode, vehiclePos, nowMs]);

  const cycleTheme = () => {
    const order: ThemeMode[] = ['auto', 'day', 'night'];
    const idx = order.indexOf(settings.themeMode);
    onChangeThemeMode(order[(idx + 1) % order.length]);
  };

  const openNearby = (cat: NearbyPoiCategory) => {
    setNearbyInitialCat(cat);
    setNearbyOpen(true);
  };

  const isOverspeed = safetyEval.overspeedLevel !== 'NONE';

  return (
    <div className={`hud-fullbleed ${effectiveTheme === 'day' ? 'hud-day theme-day' : 'theme-night'}`}>
      <div className="hud-map-bg">
        <MapCanvas
          routes={EMPTY_ROUTES}
          vehiclePosition={vehiclePos}
          vehicleHeadingDeg={headingDeg}
          safetyAlerts={safetyAlerts}
          speedKmh={speedKmh}
          followVehicle={followMode}
          pitchDeg={is3D ? 58 : 0}
          courseUp={followMode}
          followPadding={SAFETY_PADDING}
          recenterNonce={recenterNonce}
          onUserPan={handleUserPan}
          fullBleed
          hideMapBadge
          height="100%"
          theme={effectiveTheme}
        />
      </div>

      {/* Top floating Safety Drive header */}
      <div className="safety-top-bar">
        <div className="safety-top-pill">
          <span className="safety-dot" />
          <strong>안전운전 모드</strong>
          <span className="muted" style={{ fontSize: 11 }}>
            {driveMode === 'gps' ? '실시간 GPS' : '동탄9동 모의주행'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="safety-mode-switch"
            onClick={() => {
              const next: DriveMode = driveMode === 'gps' ? 'sim' : 'gps';
              setDriveMode(next);
              if (next === 'sim') {
                setSimPlaying(true);
                setVehiclePos(DONGTAN_SAFETY_LOOP[0]);
              }
            }}
          >
            {driveMode === 'gps' ? '모의 주행' : '실시간 GPS'}
          </button>
          {driveMode === 'sim' && (
            <button
              type="button"
              className="safety-mode-switch"
              onClick={() => setSimPlaying((p) => !p)}
              aria-label={simPlaying ? '일시정지' : '재생'}
            >
              {simPlaying ? <Square size={12} /> : <Play size={12} />}
            </button>
          )}
        </div>
      </div>

      {/* Simulated speed presets when in simulator safety drive */}
      {driveMode === 'sim' && (
        <div className="safety-sim-speed-bar">
          {([28, 48, 64] as const).map((spd) => (
            <button
              key={spd}
              type="button"
              className={`safety-spd-chip ${simTargetSpeedKmh === spd ? 'active' : ''} ${
                spd === 64 ? 'warn' : ''
              }`}
              onClick={() => {
                setSimTargetSpeedKmh(spd);
                setSpeedKmh(spd);
              }}
            >
              {spd === 28 ? '서행 28' : spd === 48 ? '규정 48' : '과속 테스트 64'}
            </button>
          ))}
        </div>
      )}

      {/* Left floating speedometer + SpeedLimitWidget */}
      <div className="safety-left-overlay">
        <div className={`hud-speedo-floating ${isOverspeed ? 'overspeed' : ''}`}>
          <div className="hud-speedo-num">{speedKmh}</div>
          <div className="hud-speedo-unit">km/h</div>
        </div>
        <SpeedLimitWidget evaluation={safetyEval} theme={effectiveTheme} />
      </div>

      {/* Right quick rail matching TMAP / Naver / Kakao safety drive */}
      <div className="hud-right-rail" style={{ top: 'auto', bottom: 138 }}>
        <button
          type="button"
          className="hud-fab"
          onClick={() => openNearby('parking')}
          aria-label="주변 주차장"
          title="주변 주차장"
        >
          <ParkingSquare size={18} />
        </button>
        <button
          type="button"
          className="hud-fab"
          onClick={() => openNearby('gas')}
          aria-label="주변 주유소"
          title="주변 주유소"
        >
          <Fuel size={18} />
        </button>
        <button
          type="button"
          className="hud-fab"
          onClick={() => openNearby('ev')}
          aria-label="주변 전기차 충전소"
          title="주변 전기차 충전소"
        >
          <Zap size={18} />
        </button>
        <button
          type="button"
          className={`hud-fab ${is3D ? 'active' : ''}`}
          onClick={() => setIs3D((v) => !v)}
          aria-label="3D 시점 전환"
        >
          <span style={{ fontSize: 11, fontWeight: 900 }}>{is3D ? '3D' : '2D'}</span>
        </button>
        <button
          type="button"
          className="hud-fab"
          onClick={cycleTheme}
          aria-label="주간/야간 테마"
        >
          {settings.themeMode === 'auto' ? (
            <SunMoon size={17} />
          ) : effectiveTheme === 'day' ? (
            <Sun size={17} />
          ) : (
            <Moon size={17} />
          )}
        </button>
        <button
          type="button"
          className={`hud-fab ${settings.ttsEnabled ? 'active' : ''}`}
          onClick={onToggleTts}
          aria-label="음성 안내 토글"
        >
          {settings.ttsEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
        {!followMode && (
          <button
            type="button"
            className="hud-fab active"
            onClick={() => {
              setFollowMode(true);
              setRecenterNonce((n) => n + 1);
            }}
            aria-label="내 위치로 복귀"
          >
            <Compass size={18} />
          </button>
        )}
      </div>

      {/* Bottom Dong Pill + Safety Drive Exit Dock */}
      <div className="safety-bottom-dock">
        <div className="dong-pill">
          <Navigation size={13} />
          <span>{dongLabel}</span>
        </div>

        <div className="safety-dock-bar">
          <button
            type="button"
            className="safety-exit-cta"
            onClick={onExit}
          >
            안전운전 종료
          </button>
        </div>
      </div>

      <NearbyPoiSheet
        open={nearbyOpen}
        near={vehiclePos}
        apiBaseUrl={settings.apiBaseUrl}
        mode={driveMode === 'sim' ? 'mock' : settings.mode}
        actionLabel="목적지 안내"
        initialCategory={nearbyInitialCat}
        onSelectPlace={onSelectDestination}
        onClose={() => setNearbyOpen(false)}
      />
    </div>
  );
}
