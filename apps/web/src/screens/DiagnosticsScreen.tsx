import {
  ALL_PROVIDERS,
  computeSolarElevationDeg,
  PROVIDER_LABEL_KO,
  resolveAutoDayNight,
  voteLaneGuidance,
  type LatLng,
  type ProviderId,
  type ProviderLaneObservation,
} from '@navivote/consensus';
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  Image as ImageIcon,
  LocateFixed,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import {
  computeBatteryDrainRatePerHour,
  type DevicePowerSnapshot,
} from '@navivote/native-bridge';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LaneGuidanceBar } from '../components/LaneGuidanceBar';
import {
  fetchProviderDiagnostics,
  pingProvider,
  requestConsensus,
  resetProviderBreakers,
  type ProviderDiagnosticsResponse,
  type ProviderPingResponse,
} from '../services/apiClient';
import { buildProviderDeepLinks } from '../services/deepLinks';
import {
  clearBatterySessions,
  energyProfiler,
  loadBatterySessions,
  probeFrameRateAndLowPower,
  saveBatterySession,
  type BatteryDriveSession,
  type EnergySnapshot,
} from '../services/energyProfiler';
import { formatDurationKo, PROVIDER_COLOR } from '../services/format';
import { analyzeLaneBarScreenshot } from '../services/laneScreenshotAnalyzer';
import {
  getDevicePowerSnapshot,
  getNativeBridgeCapabilities,
  getRuntimeLabelKo,
  isNativeRuntime,
  openAndroidAccessibilitySettings,
  openExternalNavLink,
  pullLatestIosReplayKitObservation,
  runLiveActivitySmokeTest,
  scheduleIosResignReminder,
  subscribeDevicePowerChanges,
  watchPlatformPosition,
  type PlatformWatchHandle,
} from '../services/platform';
import { getResignStatus, markResignedNow, type ResignStatus } from '../services/resignTracker';
import { getKoVoices, isSpeechSupported, isSpeechUnlocked, speakKo, unlockSpeechKo } from '../services/speech';
import { loadDiagChecklist, saveDiagChecklist } from '../services/storage';
import {
  checkLatestReleaseVersion,
  getAppBuildInfo,
  type ReleaseVersionStatus,
} from '../services/versionCheck';
import type {
  AppSettings,
  ConsensusResponse,
  DiagChecklist,
  DiagChecklistKey,
  HealthResponse,
} from '../types/app';

interface DiagnosticsScreenProps {
  settings: AppSettings;
  health: HealthResponse | null;
  capturedLaneObservations: ProviderLaneObservation[];
  onUpdateLaneObservations: (obs: ProviderLaneObservation[]) => void;
  onRefreshHealth: () => void;
  onBack: () => void;
}

const DONGTAN_ORIGIN: LatLng = { lat: 37.174961, lng: 127.133409 };
const PANGYO_DEST: LatLng = { lat: 37.39476, lng: 127.11121 };

const CHECKLIST_ITEMS: Array<{ key: DiagChecklistKey; label: string; group: string }> = [
  { key: 'tmapLive', label: 'TMAP 실시간 경로 응답 확인', group: 'API' },
  { key: 'naverLive', label: '네이버 Directions 5 실시간 응답 확인', group: 'API' },
  { key: 'kakaoLive', label: '카카오 길찾기 / 역지오코딩 실시간 확인', group: 'API' },
  { key: 'tmapLink', label: 'iOS 티맵 앱 실행 (tmap://)', group: '딥링크' },
  { key: 'naverLink', label: 'iOS 네이버지도 앱 실행 (nmap://)', group: '딥링크' },
  { key: 'kakaoLink', label: 'iOS 카카오맵 실행 (스킴/유니버설 링크)', group: '딥링크' },
  { key: 'ttsUnlock', label: 'iOS speechSynthesis 잠금 해제 및 ko-KR 음성 확인', group: '음성' },
  { key: 'gpsWatch', label: '실기기 GPS watchPosition 정확도·속도·방위각 확인', group: '센서' },
  { key: 'wakeLock', label: '주행 중 화면 꺼짐 방지(Wake Lock) 확인', group: '센서' },
];

export function DiagnosticsScreen({
  settings,
  health,
  capturedLaneObservations,
  onUpdateLaneObservations,
  onRefreshHealth,
  onBack,
}: DiagnosticsScreenProps) {
  const [testingLive, setTestingLive] = useState(false);
  const [liveResult, setLiveResult] = useState<{
    latencyMs: number;
    data: ConsensusResponse;
  } | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [ttsStatus, setTtsStatus] = useState<string>(
    isSpeechUnlocked() ? '이미 잠금 해제됨' : '잠금 해제 대기 중',
  );
  const [koVoices, setKoVoices] = useState<string[]>(() =>
    getKoVoices().map((v) => `${v.name} (${v.lang})`),
  );

  const [watchingGps, setWatchingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsSample, setGpsSample] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    speedKmh: number | null;
    heading: number | null;
    ticks: number;
    at: number;
  } | null>(null);
  const watchHandleRef = useRef<PlatformWatchHandle | null>(null);
  const [nativeCaps, setNativeCaps] = useState<{
    platform: 'web' | 'ios' | 'android';
    liveActivitySupported: boolean;
    accessibilityCapture: boolean;
    replayKitAppGroup: boolean;
  } | null>(null);

  const [checklist, setChecklist] = useState<DiagChecklist>(() => loadDiagChecklist());
  const [laneNote, setLaneNote] = useState<string | null>(null);
  const [laneCountInput, setLaneCountInput] = useState<number>(7);

  // Section 8: iPhone Battery & Energy Profiler state
  const [energySnap, setEnergySnap] = useState<EnergySnapshot>(() => energyProfiler.getSnapshot());
  const [devicePower, setDevicePower] = useState<DevicePowerSnapshot | null>(null);
  const [probingFps, setProbingFps] = useState(false);
  const [energyNote, setEnergyNote] = useState<string | null>(null);
  const [batterySessions, setBatterySessions] = useState<BatteryDriveSession[]>(() =>
    loadBatterySessions(),
  );
  const [sessionStartPct, setSessionStartPct] = useState<string>('');
  const [sessionEndPct, setSessionEndPct] = useState<string>('');
  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);

  const [liveActivityBusy, setLiveActivityBusy] = useState(false);
  const buildInfo = useMemo(() => getAppBuildInfo(), []);
  const [releaseStatus, setReleaseStatus] = useState<ReleaseVersionStatus | null>(null);
  const [providerDiag, setProviderDiag] = useState<ProviderDiagnosticsResponse | null>(null);
  const [resettingBreakers, setResettingBreakers] = useState(false);
  const [pingingProvider, setPingingProvider] = useState<ProviderId | 'opinet' | null>(null);
  const [pingResults, setPingResults] = useState<Partial<Record<ProviderId | 'opinet', ProviderPingResponse>>>({});
  const [resignStatus, setResignStatus] = useState<ResignStatus>(() => getResignStatus());

  useEffect(() => {
    let active = true;
    void checkLatestReleaseVersion(false).then((status) => {
      if (active) setReleaseStatus(status);
    });
    void fetchProviderDiagnostics(settings.apiBaseUrl)
      .then((diag) => {
        if (active) setProviderDiag(diag);
      })
      .catch(() => {
        if (active) setProviderDiag(null);
      });
    return () => {
      active = false;
    };
  }, [settings.apiBaseUrl]);

  const handleResetBreakers = async () => {
    setResettingBreakers(true);
    try {
      const res = await resetProviderBreakers(settings.apiBaseUrl, 'all');
      setProviderDiag((prev) =>
        prev ? { ...prev, circuitBreakers: res.circuitBreakers, timestamp: res.timestamp } : prev,
      );
      const fresh = await fetchProviderDiagnostics(settings.apiBaseUrl).catch(() => null);
      if (fresh) setProviderDiag(fresh);
    } finally {
      setResettingBreakers(false);
    }
  };

  const handlePingProvider = async (target: ProviderId | 'opinet') => {
    setPingingProvider(target);
    try {
      const res = await pingProvider(settings.apiBaseUrl, target);
      setPingResults((prev) => ({ ...prev, [target]: res }));
      const fresh = await fetchProviderDiagnostics(settings.apiBaseUrl).catch(() => null);
      if (fresh) setProviderDiag(fresh);
    } catch (err) {
      setPingResults((prev) => ({
        ...prev,
        [target]: {
          ok: false,
          provider: target,
          latencyMs: 0,
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : '요청 실패',
          hintKo: null,
          timestamp: Date.now(),
        },
      }));
    } finally {
      setPingingProvider(null);
    }
  };

  const handleMarkResignedInDiag = async () => {
    setResignStatus(markResignedNow());
    const notif = await scheduleIosResignReminder(6 * 86400);
    setEnergyNote(
      notif.scheduled
        ? '7일 재서명 기록 리셋 및 D+6 로컬 알림 예약 완료'
        : '7일 재서명 기록 리셋 완료',
    );
  };

  useEffect(() => {
    const applyPower = (snap: DevicePowerSnapshot) => {
      setDevicePower(snap);
      if (snap.batteryLevelPct !== null && sessionStartedAt === null) {
        setSessionStartPct((prev) => (prev === '' ? String(snap.batteryLevelPct) : prev));
      }
    };
    void getDevicePowerSnapshot().then(applyPower);
    const unsubscribePower = subscribeDevicePowerChanges(applyPower);
    const id = window.setInterval(() => {
      setEnergySnap(energyProfiler.getSnapshot());
    }, 1000);
    return () => {
      window.clearInterval(id);
      unsubscribePower();
    };
  }, [sessionStartedAt]);

  // Auto-run 1.2s FPS / iOS Low Power Mode cadence probe once on Diagnostics open if unmeasured
  useEffect(() => {
    if (energyProfiler.getSnapshot().frameProbe !== null) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setProbingFps(true);
      void probeFrameRateAndLowPower(1200)
        .then(() => {
          if (!cancelled) {
            setEnergySnap(energyProfiler.getSnapshot());
          }
        })
        .finally(() => {
          if (!cancelled) setProbingFps(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const handleRunFpsProbe = async () => {
    setProbingFps(true);
    setEnergyNote('1.2초 동안 프레임 주기를 측정 중…');
    try {
      const probe = await probeFrameRateAndLowPower(1200);
      setEnergySnap(energyProfiler.getSnapshot());
      setEnergyNote(
        probe.lowPowerSuspected
          ? `측정 완료: 평균 ${probe.avgFps} fps — iOS 저전력 모드(30fps 상한) 감지됨`
          : `측정 완료: 평균 ${probe.avgFps} fps (정상 주사율)`,
      );
    } finally {
      setProbingFps(false);
    }
  };

  const handleLiveActivityTest = async (action: 'start' | 'update' | 'end') => {
    setLiveActivityBusy(true);
    try {
      const res = await runLiveActivitySmokeTest(action);
      setEnergySnap(energyProfiler.getSnapshot());
      setEnergyNote(res.message);
    } finally {
      setLiveActivityBusy(false);
    }
  };

  const handleCopyEnergyJson = async () => {
    const json = energyProfiler.exportReportJson(devicePower);
    try {
      await navigator.clipboard?.writeText(json);
      setEnergyNote('에너지 프로파일 JSON을 클립보드에 복사했습니다.');
    } catch {
      setEnergyNote('클립보드 복사 권한이 없어 JSON 저장 버튼을 이용해 주세요.');
    }
  };

  const handleDownloadEnergyJson = () => {
    const json = energyProfiler.exportReportJson(devicePower);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `navivote-energy-profile-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setEnergyNote('에너지 프로파일 JSON 파일을 저장했습니다.');
  };

  const handleStartBatterySession = () => {
    const parsed = Number(sessionStartPct);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setEnergyNote('시작 배터리(%)를 0~100 사이 숫자로 입력해 주세요.');
      return;
    }
    energyProfiler.reset();
    setEnergySnap(energyProfiler.getSnapshot());
    setSessionStartedAt(Date.now());
    setEnergyNote(`실주행 배터리 측정 시작 (${parsed}%) — 주행 후 종료 %를 입력해 주세요.`);
  };

  const handleFinishBatterySession = () => {
    if (sessionStartedAt === null) return;
    const startVal = Number(sessionStartPct);
    const endVal = Number(sessionEndPct);
    const endedAt = Date.now();
    const durationMs = Math.max(30_000, endedAt - sessionStartedAt);
    const rate = computeBatteryDrainRatePerHour(startVal, endVal, durationMs);
    if (rate === null) {
      setEnergyNote('시작/종료 배터리(%)를 0~100 사이 숫자로 확인해 주세요.');
      return;
    }
    const next = saveBatterySession({
      id: `bat:${endedAt}`,
      startedAt: sessionStartedAt,
      endedAt,
      durationMs,
      startPct: startVal,
      endPct: endVal,
      drainPctPerHour: rate,
      runtime: getRuntimeLabelKo(),
    });
    setBatterySessions(next);
    setSessionStartedAt(null);
    setSessionEndPct('');
    setEnergyNote(`측정 완료: ${startVal}% → ${endVal}% (시간당 약 ${rate}%/h 소모)`);
  };

  const laneVotePreview = useMemo(
    () => voteLaneGuidance(capturedLaneObservations, settings.priorityOrder),
    [capturedLaneObservations, settings.priorityOrder],
  );

  const handleScreenshotUpload = async (provider: ProviderId, file: File | undefined) => {
    if (!file) return;
    try {
      const analyzed = await analyzeLaneBarScreenshot(file, provider, laneCountInput);
      const next = [
        ...capturedLaneObservations.filter((o) => o.provider !== provider),
        analyzed.observation,
      ];
      onUpdateLaneObservations(next);
      setLaneNote(`${PROVIDER_LABEL_KO[provider]}: ${analyzed.confidenceNote}`);
    } catch (err) {
      setLaneNote(err instanceof Error ? err.message : '스크린샷 차로 분석 실패');
    }
  };

  const toggleLaneSlot = (provider: ProviderId, slotIndex: number) => {
    const next = capturedLaneObservations.map((obs) => {
      if (obs.provider !== provider) return obs;
      return {
        ...obs,
        observedAt: Date.now(),
        lanes: obs.lanes.map((slot, idx) =>
          idx === slotIndex ? { ...slot, recommended: !slot.recommended } : slot,
        ),
      };
    });
    onUpdateLaneObservations(next);
  };

  const loadBangbaeSampleLanes = () => {
    const now = Date.now();
    const make7 = (provider: ProviderId, rec: number[]): ProviderLaneObservation => ({
      provider,
      observedAt: now,
      distanceM: 444,
      source: 'MOCK_FIXTURE',
      lanes: [
        { arrows: ['UTURN'], recommended: rec.includes(0) },
        { arrows: ['LEFT'], recommended: rec.includes(1) },
        { arrows: ['LEFT'], recommended: rec.includes(2) },
        { arrows: ['LEFT'], recommended: rec.includes(3) },
        { arrows: ['STRAIGHT'], recommended: rec.includes(4) },
        { arrows: ['RIGHT'], recommended: rec.includes(5) },
        { arrows: ['RIGHT'], recommended: rec.includes(6) },
      ],
    });
    onUpdateLaneObservations([
      make7('tmap', [1, 2, 3]),
      make7('naver', [1, 2, 3]),
      make7('kakao', [1, 2, 3]),
    ]);
    setLaneNote('11:02 양재2동 3사 7차로 샘플 적용됨 (주행 HUD에도 연동됩니다)');
  };

  const native = isNativeRuntime();
  const runtimeLabel = getRuntimeLabelKo();
  const secure = native || (typeof window !== 'undefined' && window.isSecureContext);
  const hasGeo = native || (typeof navigator !== 'undefined' && 'geolocation' in navigator);
  const hasWakeLock = native || (typeof navigator !== 'undefined' && 'wakeLock' in navigator);
  const hasSpeech = isSpeechSupported();

  useEffect(() => {
    void getNativeBridgeCapabilities().then(setNativeCaps);
  }, []);

  useEffect(() => {
    if (!hasSpeech || native) return;
    const onVoicesChanged = () => {
      setKoVoices(getKoVoices().map((v) => `${v.name} (${v.lang})`));
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
    };
  }, [hasSpeech, native]);

  useEffect(() => {
    return () => {
      watchHandleRef.current?.stop();
      watchHandleRef.current = null;
    };
  }, []);

  const toggleCheck = (key: DiagChecklistKey) => {
    setChecklist((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveDiagChecklist(next);
      return next;
    });
  };

  const runLiveSmokeTest = async () => {
    setTestingLive(true);
    setLiveError(null);
    const origin = gpsSample ? { lat: gpsSample.lat, lng: gpsSample.lng } : DONGTAN_ORIGIN;
    const started = Date.now();
    try {
      const data = await requestConsensus({
        apiBaseUrl: settings.apiBaseUrl,
        origin,
        destination: PANGYO_DEST,
        preference: 'RECOMMENDED',
        mode: 'live',
        tieBreakerPolicy: settings.tieBreakerPolicy,
        priorityOrder: settings.priorityOrder,
      });
      setLiveResult({ latencyMs: Date.now() - started, data });
      onRefreshHealth();
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : '실시간 스모크 테스트 실패');
    } finally {
      setTestingLive(false);
    }
  };

  const toggleGpsWatch = () => {
    if (watchingGps) {
      watchHandleRef.current?.stop();
      watchHandleRef.current = null;
      setWatchingGps(false);
      return;
    }
    if (!hasGeo) {
      setGpsError('이 환경에서는 Geolocation을 지원하지 않습니다.');
      return;
    }
    setGpsError(null);
    setWatchingGps(true);
    watchHandleRef.current = watchPlatformPosition(
      (fix) => {
        setGpsSample((prev) => ({
          lat: fix.latitude,
          lng: fix.longitude,
          accuracy: fix.accuracy,
          speedKmh: fix.speedMs !== null ? Math.max(0, Math.round(fix.speedMs * 3.6)) : null,
          heading: fix.headingDeg !== null ? Math.round(fix.headingDeg) : null,
          ticks: (prev?.ticks ?? 0) + 1,
          at: fix.timestamp,
        }));
      },
      (msg) => {
        setGpsError(msg);
        setWatchingGps(false);
      },
    );
  };

  const handleUnlockSpeech = () => {
    const res = unlockSpeechKo();
    setTtsStatus(res.message);
    setKoVoices(getKoVoices().map((v) => `${v.name} (${v.lang})`));
  };

  const testOrigin = gpsSample ? { lat: gpsSample.lat, lng: gpsSample.lng } : DONGTAN_ORIGIN;
  const links = buildProviderDeepLinks(testOrigin, '동탄9동', PANGYO_DEST, '판교역');
  const doneCount = Object.values(checklist).filter(Boolean).length;

  return (
    <div className="screen-scroll">
      <div className="row-between">
        <button type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={16} /> 뒤로
        </button>
        <div className="row" style={{ gap: 6 }}>
          <span className="pill tabular" style={{ fontSize: 11 }}>
            v{buildInfo.version}
          </span>
          {releaseStatus?.hasUpdate && releaseStatus.latestVersion && (
            <a
              href="/ios/index.html"
              target="_blank"
              rel="noreferrer"
              className="pill pill-tie"
              style={{ textDecoration: 'none', fontSize: 11 }}
            >
              업데이트 v{releaseStatus.latestVersion}
            </a>
          )}
          <span className="pill pill-majority">
            <Activity size={12} /> 실기기 진단
          </span>
        </div>
      </div>

      <div>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>크로스 플랫폼 · 실시간 API 진단</h2>
        <div className="muted" style={{ fontSize: 12 }}>
          런타임: {runtimeLabel} · 기준 출발지: {gpsSample ? '실시간 GPS 좌표' : '동탄9동 시립도담어린이집'} → 판교역
        </div>
      </div>

      {/* 1. Runtime & capabilities */}
      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 0 }}>
          1. 크로스 플랫폼 런타임 & 네이티브 브리지
        </p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className="pill pill-majority">{runtimeLabel}</span>
          <span className={`pill ${secure ? 'pill-unanimous' : 'pill-error'}`}>
            {secure ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
            {native ? '네이티브 앱 보안 컨텍스트' : secure ? 'HTTPS / 보안 출처' : '비보안 HTTP (iOS GPS 제한)'}
          </span>
          <span className={`pill ${hasGeo ? 'pill-unanimous' : 'pill-error'}`}>
            GPS {hasGeo ? '지원' : '미지원'}
          </span>
          <span className={`pill ${hasSpeech ? 'pill-unanimous' : 'pill-error'}`}>
            음성 {native ? '네이티브 TTS' : hasSpeech ? '지원' : '미지원'}
          </span>
          <span className={`pill ${hasWakeLock ? 'pill-unanimous' : 'pill-tie'}`}>
            WakeLock {native ? 'KeepAwake' : hasWakeLock ? '지원' : '미지원'}
          </span>
          <span className="pill tabular">
            태양 고도 {computeSolarElevationDeg(testOrigin.lat, testOrigin.lng).toFixed(1)}° (
            {resolveAutoDayNight(testOrigin.lat, testOrigin.lng) === 'day' ? '주간' : '야간'})
          </span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className={`pill ${nativeCaps?.liveActivitySupported ? 'pill-unanimous' : ''}`}>
            iOS Live Activity v3: {nativeCaps?.liveActivitySupported ? '활성 (딥링크 액션)' : native ? '비활성' : 'iOS 앱 전용'}
          </span>
          <span className={`pill ${nativeCaps?.platform === 'android' ? 'pill-unanimous' : ''}`}>
            Android Auto · FGS 알림: {nativeCaps?.platform === 'android' ? '연동됨' : 'Android 앱 전용'}
          </span>
          <span className={`pill ${nativeCaps?.accessibilityCapture ? 'pill-unanimous' : ''}`}>
            Android 차로 접근성: {nativeCaps?.accessibilityCapture ? '준비됨' : 'Android 앱 전용'}
          </span>
          <span className={`pill ${nativeCaps?.replayKitAppGroup ? 'pill-unanimous' : ''}`}>
            iOS ReplayKit 그룹: {nativeCaps?.replayKitAppGroup ? '연결됨' : 'iOS 앱 전용'}
          </span>
          <span
            className={`pill tabular ${
              resignStatus.level === 'expired'
                ? 'pill-error'
                : resignStatus.level === 'warn_d5' || resignStatus.level === 'urgent_d6'
                  ? 'pill-tie'
                  : 'pill-unanimous'
            }`}
          >
            iOS 재서명: {resignStatus.badgeTextKo}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void handleMarkResignedInDiag()}
          style={{ alignSelf: 'flex-start' }}
        >
          7일 재서명 완료 기록 (D-7 리셋)
        </button>
        {native && nativeCaps?.accessibilityCapture && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void openAndroidAccessibilitySettings()}
          >
            Android 접근성 설정 열기 (3사 차로 자동 수신)
          </button>
        )}
        {native && nativeCaps?.replayKitAppGroup && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              void pullLatestIosReplayKitObservation().then((obs) => {
                if (obs) {
                  onUpdateLaneObservations([
                    ...capturedLaneObservations.filter((o) => o.provider !== obs.provider),
                    obs,
                  ]);
                  setLaneNote(`iOS ReplayKit 관측치 반영 (${PROVIDER_LABEL_KO[obs.provider]})`);
                } else {
                  setLaneNote('아직 App Group에 저장된 ReplayKit 차로 프레임이 없습니다.');
                }
              });
            }}
          >
            iOS ReplayKit 최신 차로 관측 불러오기
          </button>
        )}
        {!secure && (
          <div className="alert-box">
            현재 비보안 HTTP 환경입니다. iPhone Safari에서는 Vercel/Render <strong>HTTPS</strong> 주소로
            접속해야 <code>watchPosition</code>, Wake Lock, 홈 화면 설치가 정상 동작합니다.
          </div>
        )}
      </div>

      {/* 2. Live API smoke test */}
      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0 }}>
            2. 실시간 API 스모크 테스트 (mode=live)
          </p>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={testingLive}
            onClick={() => void runLiveSmokeTest()}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            <RefreshCw size={13} className={testingLive ? 'spin' : undefined} />
            {testingLive ? '호출 중…' : '실시간 테스트'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
          {ALL_PROVIDERS.map((p) => {
            const ok = Boolean(health?.providers?.[p]);
            return (
              <div
                key={p}
                className={`pill ${ok ? 'pill-unanimous' : 'pill-error'}`}
                style={{ justifyContent: 'center' }}
              >
                {PROVIDER_LABEL_KO[p]}: {ok ? '키 있음' : '키 없음'}
              </div>
            );
          })}
          <div
            className={`pill ${health?.opinet || providerDiag?.opinet ? 'pill-unanimous' : 'pill-tie'}`}
            style={{ justifyContent: 'center' }}
          >
            오피넷 유가: {health?.opinet || providerDiag?.opinet ? '키 있음' : '키 없음'}
          </div>
        </div>

        <div
          className="stack"
          style={{
            background: '#0b1222',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '8px 10px',
            gap: 6,
            fontSize: 11,
          }}
        >
          <span className="muted" style={{ fontWeight: 700 }}>
            공급자별 1회 수동 핑 진단 (버튼 탭 시 1건 호출)
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
            {(['tmap', 'naver', 'kakao', 'opinet'] as Array<ProviderId | 'opinet'>).map((target) => {
              const label = target === 'opinet' ? '오피넷' : PROVIDER_LABEL_KO[target];
              const pr = pingResults[target];
              return (
                <button
                  key={`ping-${target}`}
                  type="button"
                  className="btn btn-sm"
                  disabled={pingingProvider !== null}
                  onClick={() => void handlePingProvider(target)}
                  style={{ minHeight: 30, fontSize: 11, justifyContent: 'space-between', padding: '0 8px' }}
                >
                  <span>{label} 1회 핑</span>
                  <span className="tabular muted">
                    {pingingProvider === target
                      ? '확인중…'
                      : pr
                        ? `${pr.ok ? 'OK' : pr.code} ${pr.latencyMs}ms`
                        : '실행'}
                  </span>
                </button>
              );
            })}
          </div>
          {Object.values(pingResults).map((pr) => {
            if (!pr) return null;
            const label = pr.provider === 'opinet' ? '오피넷' : PROVIDER_LABEL_KO[pr.provider];
            return (
              <div
                key={`ping-res-${pr.provider}`}
                className="muted"
                style={{
                  fontSize: 10.5,
                  color: pr.ok ? '#86efac' : '#fde68a',
                  lineHeight: 1.4,
                }}
              >
                <strong>{label}</strong> ({pr.code} · {pr.latencyMs}ms): {pr.message}
                {pr.hintKo ? ` — ${pr.hintKo}` : ''}
              </div>
            );
          })}
        </div>

        {providerDiag && (
          <div
            className="stack"
            style={{
              background: '#0b1222',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '8px 10px',
              gap: 6,
              fontSize: 11,
            }}
          >
            <div className="row-between">
              <span className="muted" style={{ fontWeight: 700 }}>
                서킷 브레이커 상태 (연속 3회 장애 → 60초 차단)
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={resettingBreakers}
                onClick={() => void handleResetBreakers()}
                style={{ minHeight: 24, padding: '0 8px', fontSize: 10.5 }}
              >
                서킷 초기화
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {ALL_PROVIDERS.map((p) => {
                const b = providerDiag.circuitBreakers[p];
                const cls =
                  b.state === 'OPEN'
                    ? 'pill-error'
                    : b.state === 'HALF_OPEN'
                      ? 'pill-tie'
                      : 'pill-unanimous';
                return (
                  <div key={p} className={`pill ${cls}`} style={{ justifyContent: 'center', fontSize: 10 }}>
                    {PROVIDER_LABEL_KO[p]} · {b.state === 'OPEN' ? `OPEN ${b.retryAfterSec}s` : b.state}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {health && !health.providers.naver && (
          <div
            className="alert-box"
            style={{
              borderColor: 'rgba(16,185,129,0.45)',
              background: 'rgba(6,78,59,0.28)',
              color: '#a7f3d0',
              fontSize: 11.5,
              lineHeight: 1.48,
            }}
          >
            <strong>3사 완전체 안내 (네이버 미연결)</strong>: 구 <code>AI NAVER API</code>(2026-11-24 종료) 대신{' '}
            <a
              href="https://console.ncloud.com/maps/subscription"
              target="_blank"
              rel="noreferrer"
              style={{ color: '#6ee7b7', textDecoration: 'underline' }}
            >
              신규 Maps 콘솔
            </a>
            에서 <strong>Directions 5 + Reverse Geocoding</strong> 활성화 및{' '}
            <strong>월 60,000건 한도(일 2,000건 경고)</strong> 설정 후{' '}
            <code>NAVER_CLIENT_ID</code> / <code>NAVER_CLIENT_SECRET</code>을 Vercel 환경 변수에 등록하세요.
            (계정 이용 불가 시 결제수단·청구서 확인 또는 1544-5876 복구 요청)
          </div>
        )}

        {health &&
          health.providers.tmap &&
          health.providers.naver &&
          health.providers.kakao &&
          health.opinet &&
          (() => {
            const values = Object.values(pingResults).filter(Boolean);
            const hasFail = values.some((pr) => pr && !pr.ok);
            const allFourOk = (['tmap', 'naver', 'kakao', 'opinet'] as Array<ProviderId | 'opinet'>).every(
              (k) => pingResults[k]?.ok === true,
            );
            if (hasFail) {
              return (
                <div
                  className="alert-box"
                  style={{
                    borderColor: 'rgba(245,158,11,0.55)',
                    background: 'rgba(120,53,15,0.28)',
                    color: '#fde68a',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  일부 공급자 인증 실패 — 아래 1회 핑 결과를 확인하세요
                </div>
              );
            }
            return (
              <div
                className="alert-box"
                style={{
                  borderColor: 'rgba(34,197,94,0.45)',
                  background: 'rgba(20,83,45,0.28)',
                  color: '#bbf7d0',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {allFourOk
                  ? '4사 모두 1회 핑 인증 성공 (TMAP · 네이버 · 카카오 · 오피넷)'
                  : '4사 API 키 등록 완료 — 1회 핑으로 인증 상태 확인'}
              </div>
            );
          })()}

        {(liveResult?.data.quota ?? health?.quota) && (() => {
          const q = (liveResult?.data.quota ?? health?.quota)!;
          return (
            <div
              className="stack"
              style={{
                background: '#0b1222',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '8px 10px',
                gap: 6,
                fontSize: 11,
              }}
            >
              <div className="row-between muted tabular" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span style={{ whiteSpace: 'nowrap' }}>KST {q.dateKst} 호출량 (메모리)</span>
                <span style={{ whiteSpace: 'nowrap' }}>
                  캐시 히트 {q.cacheHits}건 ({Math.round(q.cacheTtlMs / 1000)}초)
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {ALL_PROVIDERS.map((p) => {
                  const st = q.providers[p];
                  const color =
                    st.level === 'warn_100'
                      ? '#fda4af'
                      : st.level === 'warn_90'
                        ? '#fcd34d'
                        : 'var(--text-secondary)';
                  return (
                    <div key={p} className="tabular" style={{ color, textAlign: 'center', fontWeight: 700 }}>
                      {PROVIDER_LABEL_KO[p]} {st.used.toLocaleString('ko-KR')}/{st.limit.toLocaleString('ko-KR')}
                    </div>
                  );
                })}
              </div>
              {q.warnings.length > 0 && (
                <div
                  className="alert-box"
                  style={{
                    borderColor: 'rgba(245,158,11,0.55)',
                    background: 'rgba(245,158,11,0.14)',
                    color: '#fde68a',
                    fontSize: 11,
                    padding: '6px 8px',
                  }}
                >
                  {q.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {liveError && <div className="alert-box">{liveError}</div>}

        {liveResult && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="muted tabular" style={{ fontSize: 12 }}>
              응답 시간: {liveResult.latencyMs}ms · 합의 상태: {liveResult.data.vote.status}
            </div>
            {liveResult.data.routes.map((r) => (
              <div
                key={r.provider}
                className="row-between"
                style={{
                  background: '#0b1222',
                  border: `1px solid ${PROVIDER_COLOR[r.provider]}`,
                  borderRadius: 8,
                  padding: '6px 10px',
                  fontSize: 12,
                }}
              >
                <strong style={{ color: PROVIDER_COLOR[r.provider] }}>
                  {PROVIDER_LABEL_KO[r.provider]} PASS
                </strong>
                <span className="tabular">
                  {(r.summary.totalDistanceM / 1000).toFixed(1)}km ·{' '}
                  {formatDurationKo(r.summary.totalDurationSec)}
                </span>
              </div>
            ))}
            {liveResult.data.errors.map((e, idx) => (
              <div key={`${e.provider}-${idx}`} className="alert-box" style={{ fontSize: 12 }}>
                <strong>{PROVIDER_LABEL_KO[e.provider]}</strong> ({e.code}): {e.message}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Native / Mobile Deep-Link tester */}
      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 0 }}>
          3. 외부 내비 딥링크 테스트 (티맵 / 네이버 / 카카오)
        </p>
        {links.map((item) => (
          <div
            key={item.provider}
            className="stack"
            style={{
              background: '#0b1222',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 10,
              gap: 6,
            }}
          >
            <strong style={{ color: PROVIDER_COLOR[item.provider], fontSize: 13 }}>
              {item.label}
            </strong>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <a
                href={item.appUrl}
                onClick={
                  native
                    ? (e) => {
                        e.preventDefault();
                        void openExternalNavLink(item);
                      }
                    : undefined
                }
                className="btn btn-sm btn-primary"
                style={{ flex: 1, minWidth: 96, textDecoration: 'none' }}
              >
                <ExternalLink size={12} /> 앱 스킴
              </a>
              {item.universalUrl && (
                <a
                  href={item.universalUrl}
                  className="btn btn-sm btn-warning"
                  style={{ flex: 1, minWidth: 118, textDecoration: 'none' }}
                >
                  <ExternalLink size={12} /> 유니버설 링크
                </a>
              )}
              <a
                href={item.webUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
                style={{ flex: 1, minWidth: 88, textDecoration: 'none' }}
              >
                <Globe size={12} /> 웹 폴백
              </a>
            </div>
          </div>
        ))}
      </div>

      {/* 4. iOS speechSynthesis tester */}
      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 0 }}>
          4. iOS 음성 안내 (speechSynthesis) 테스트
        </p>
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm btn-success"
            style={{ flex: 1 }}
            onClick={handleUnlockSpeech}
          >
            <Volume2 size={14} /> 음성 잠금 해제 (Unlock)
          </button>
          <button
            type="button"
            className="btn btn-sm"
            style={{ flex: 1 }}
            onClick={() =>
              speakKo('500미터 앞 경부고속도로 방면 진입입니다. 티맵과 네이버가 일치합니다.')
            }
          >
            안내 문구 재생
          </button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          상태: {ttsStatus} · 감지된 한국어 음성: {koVoices.length}개
        </div>
        {koVoices.length > 0 && (
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {koVoices.slice(0, 6).join(', ')}
          </div>
        )}
      </div>

      {/* 5. Live GPS watchPosition monitor */}
      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0 }}>
            5. 실시간 GPS watchPosition 모니터
          </p>
          <button
            type="button"
            className={`btn btn-sm ${watchingGps ? 'btn-danger' : 'btn-primary'}`}
            onClick={toggleGpsWatch}
          >
            <LocateFixed size={14} /> {watchingGps ? '감시 중지' : 'GPS 시작'}
          </button>
        </div>
        {gpsError && <div className="alert-box">{gpsError}</div>}
        {gpsSample ? (
          <div
            className="tabular"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              fontSize: 12,
              background: '#0b1222',
              padding: 10,
              borderRadius: 10,
              border: '1px solid var(--border)',
            }}
          >
            <div>위도: {gpsSample.lat.toFixed(6)}</div>
            <div>경도: {gpsSample.lng.toFixed(6)}</div>
            <div>정확도: ±{Math.round(gpsSample.accuracy)} m</div>
            <div>속도: {gpsSample.speedKmh ?? '—'} km/h</div>
            <div>방위각: {gpsSample.heading ?? '—'}°</div>
            <div>수신 틱: {gpsSample.ticks}회</div>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>
            아직 수신된 GPS 좌표가 없습니다.
          </div>
        )}
      </div>

      {/* 6. Persistent real-device checklist */}
      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0 }}>
            6. 실기기 검증 체크리스트
          </p>
          <span className="pill pill-majority tabular">
            {doneCount} / {CHECKLIST_ITEMS.length} 완료
          </span>
        </div>
        {CHECKLIST_ITEMS.map((item) => {
          const checked = checklist[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleCheck(item.key)}
              className="row-between"
              style={{
                background: checked ? 'rgba(16,185,129,0.1)' : '#0b1222',
                border: `1px solid ${checked ? 'rgba(16,185,129,0.45)' : 'var(--border)'}`,
                borderRadius: 10,
                padding: '10px 12px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div className="row" style={{ gap: 8 }}>
                {checked ? (
                  <CheckCircle2 size={16} color="#34d399" />
                ) : (
                  <Circle size={16} color="#64748b" />
                )}
                <span style={{ fontSize: 13, fontWeight: 600 }}>{item.label}</span>
              </div>
              <span className="pill" style={{ fontSize: 10, padding: '2px 7px' }}>
                {item.group}
              </span>
            </button>
          );
        })}
      </div>

      {/* 7. On-device 3-provider screenshot lane bar analyzer & majority voter (zero REST APIs) */}
      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0 }}>
            7. 3사 스크린샷 차로 다수결 (온디바이스 분석 · REST API 미사용)
          </p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={loadBangbaeSampleLanes}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            양재2동 샘플
          </button>
        </div>

        <div className="muted" style={{ fontSize: 12 }}>
          TMAP · 네이버지도 · 카카오내비 화면 캡처를 올리면 브라우저 <code>&lt;canvas&gt;</code>가 하단 차로 바를
          분석해 3사 다수결 차로를 계산합니다. (iOS 백그라운드 화면 캡처는 OS 샌드박스로 제한되므로 스크린샷 분석 또는
          Android Accessibility / iOS ReplayKit 포그라운드 브로드캐스트로 입력합니다.)
        </div>

        <div className="row-between" style={{ gap: 8 }}>
          <span className="muted" style={{ fontSize: 12 }}>분석 차로 수</span>
          <div className="row" style={{ gap: 4 }}>
            {[5, 6, 7].map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`btn btn-sm ${laneCountInput === cnt ? 'btn-primary' : ''}`}
                onClick={() => setLaneCountInput(cnt)}
                style={{ minWidth: 42, padding: '0 8px' }}
              >
                {cnt}차로
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {ALL_PROVIDERS.map((p) => (
            <label
              key={p}
              className="btn btn-sm"
              style={{
                cursor: 'pointer',
                borderColor: PROVIDER_COLOR[p],
                fontSize: 12,
                padding: '0 6px',
              }}
            >
              <ImageIcon size={12} />
              {PROVIDER_LABEL_KO[p]}
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleScreenshotUpload(p, e.target.files?.[0])}
              />
            </label>
          ))}
        </div>

        {laneNote && (
          <div className="alert-box alert-info" style={{ fontSize: 12, padding: '6px 10px' }}>
            {laneNote}
          </div>
        )}

        {capturedLaneObservations.map((obs) => (
          <div
            key={obs.provider}
            className="stack"
            style={{
              background: '#0b1222',
              border: `1px solid ${PROVIDER_COLOR[obs.provider]}`,
              borderRadius: 10,
              padding: 8,
              gap: 6,
            }}
          >
            <div className="row-between" style={{ fontSize: 12 }}>
              <strong style={{ color: PROVIDER_COLOR[obs.provider] }}>
                {PROVIDER_LABEL_KO[obs.provider]} ({obs.lanes.length}차로)
              </strong>
              <span className="muted" style={{ fontSize: 10 }}>
                {obs.source}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {obs.lanes.map((slot, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`btn btn-sm ${slot.recommended ? 'btn-primary' : ''}`}
                  onClick={() => toggleLaneSlot(obs.provider, idx)}
                  style={{ minHeight: 30, minWidth: 34, padding: '0 6px', fontSize: 11 }}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>
        ))}

        {laneVotePreview && <LaneGuidanceBar laneVote={laneVotePreview} theme="night" />}

        {capturedLaneObservations.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => {
              onUpdateLaneObservations([]);
              setLaneNote('입력된 차로 관측을 초기화했습니다.');
            }}
          >
            차로 관측 초기화
          </button>
        )}
      </div>

      {/* 8. iPhone Battery & Energy Profiler (live telemetry + native power/thermal + real-drive %/h logger) */}
      <div className="card stack" data-testid="energy-profiler-section">
        <div className="row-between" style={{ gap: 6, flexWrap: 'wrap' }}>
          <p className="section-label" style={{ margin: 0 }}>
            8. iPhone 배터리 &amp; 에너지 프로파일러
          </p>
          <span
            className={`pill tabular ${
              energySnap.grade === 'LOW'
                ? 'pill-unanimous'
                : energySnap.grade === 'MODERATE'
                  ? 'pill-majority'
                  : energySnap.grade === 'HIGH'
                    ? 'pill-tie'
                    : 'pill-error'
            }`}
            style={{ whiteSpace: 'nowrap' }}
          >
            <BatteryCharging size={12} /> {energySnap.gradeKo} ({energySnap.energyScore}/100)
          </span>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className="pill tabular">
            배터리:{' '}
            {devicePower?.batteryLevelPct !== null && devicePower?.batteryLevelPct !== undefined
              ? `${devicePower.batteryLevelPct}% (${
                  devicePower.batteryState === 'charging'
                    ? '충전중'
                    : devicePower.batteryState === 'full'
                      ? '완충'
                      : '방전중'
                })`
              : 'Safari 미제공 (하단 수동 기록)'}
          </span>
          <span className={`pill ${devicePower?.lowPowerMode || energySnap.frameProbe?.lowPowerSuspected ? 'pill-tie' : ''}`}>
            저전력:{' '}
            {devicePower?.lowPowerMode
              ? 'ON (OS)'
              : energySnap.frameProbe
                ? energySnap.frameProbe.lowPowerSuspected
                  ? `의심 (${energySnap.frameProbe.avgFps}fps)`
                  : `OFF (${energySnap.frameProbe.avgFps}fps)`
                : '미측정'}
          </span>
          {devicePower && devicePower.thermalState !== 'unknown' && (
            <span
              className={`pill ${
                devicePower.thermalState === 'nominal'
                  ? 'pill-unanimous'
                  : devicePower.thermalState === 'fair'
                    ? 'pill-tie'
                    : 'pill-error'
              }`}
            >
              발열:{' '}
              {devicePower.thermalState === 'nominal'
                ? '정상'
                : devicePower.thermalState === 'fair'
                  ? '경미'
                  : devicePower.thermalState === 'serious'
                    ? '주의'
                    : '심각'}
            </span>
          )}
        </div>

        <div className="energy-metric-grid tabular">
          <div className="energy-metric-cell">
            <span className="muted">WebGL 해상도</span>
            <strong>
              {energySnap.gpu.canvasWidth > 0
                ? `${energySnap.gpu.canvasWidth}×${energySnap.gpu.canvasHeight}`
                : '대기'}
            </strong>
            <span className="muted">
              dpr {energySnap.gpu.pixelRatio}x / {energySnap.gpu.backingMegapixels}MP (화면 {energySnap.gpu.devicePixelRatio}x)
            </span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">스타일 변경 (주행 중)</span>
            <strong>{energySnap.ratesPerMin.styleMutations}/분</strong>
            <span className="muted">
              주행 중 {energySnap.counts.styleMutations}회 · 초기 {energySnap.counts.initStyleMutations}회
            </span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">GeoJSON setData</span>
            <strong>{energySnap.ratesPerMin.geojsonSetData}/분</strong>
            <span className="muted">누적 {energySnap.counts.geojsonSetData}회</span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">DOM 마커 생성</span>
            <strong>{energySnap.ratesPerMin.domMarkerChurn}/분</strong>
            <span className="muted">누적 {energySnap.counts.domMarkerCreates}회 · HTML 0</span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">카메라 easeTo</span>
            <strong>{energySnap.ratesPerMin.cameraEaseCalls}/분</strong>
            <span className="muted">정차 스킵 {energySnap.counts.cameraSkippedStationary}회</span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">HUD 리렌더</span>
            <strong>{energySnap.ratesPerMin.hudRenders}/분</strong>
            <span className="muted">GPS 정차스킵 {energySnap.counts.gpsTicksSkippedStationary}회</span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">네트워크 · 5G 기상</span>
            <strong>{energySnap.ratesPerMin.networkTotal}/분</strong>
            <span className="muted">버스트 병합 {energySnap.counts.coalescedNetworkBursts}회</span>
          </div>
          <div className="energy-metric-cell">
            <span className="muted">AudioContext DSP</span>
            <strong>{energySnap.audio.state}</strong>
            <span className="muted">
              가동 {energySnap.audio.awakePct}% · 절전 {energySnap.audio.suspendCount}회
            </span>
          </div>
        </div>

        <div className="muted tabular" style={{ fontSize: 11 }}>
          측정 경과 {energySnap.elapsedSec}초 · Live Activity 갱신 {energySnap.counts.liveActivityUpdates}회
          (쓰로틀 {energySnap.counts.liveActivitySkippedThrottle}회) · WakeLock{' '}
          {energySnap.wakeLockActive ? '활성' : '해제'} · 발열가드(자동){' '}
          {energySnap.thermalGuardActive ? '작동 중' : '대기'} · 백그라운드 숨김{' '}
          {energySnap.counts.visibilityHiddenTransitions}회 · 오프라인 타일 캐시 (최대 250개 · 7일)
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={probingFps}
            onClick={() => void handleRunFpsProbe()}
          >
            <Gauge size={13} /> {probingFps ? '측정 중…' : 'FPS/저전력 측정'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopyEnergyJson()}
          >
            <Copy size={13} /> JSON 복사
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDownloadEnergyJson}
          >
            <Download size={13} /> JSON 저장
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              energyProfiler.reset();
              setEnergySnap(energyProfiler.getSnapshot());
              setEnergyNote('에너지 카운터를 초기화했습니다.');
            }}
          >
            <RotateCcw size={13} /> 초기화
          </button>
        </div>

        <div className="energy-session-box stack" data-testid="live-activity-test-box">
          <div className="row-between" style={{ fontSize: 12 }}>
            <strong>iOS 잠금화면 Live Activity 테스트</strong>
            <span
              className={`pill ${nativeCaps?.liveActivitySupported ? 'pill-unanimous' : ''}`}
              style={{ fontSize: 10, padding: '2px 7px' }}
            >
              {nativeCaps?.liveActivitySupported
                ? 'ActivityKit 활성'
                : native
                  ? '권한/확장 확인 필요'
                  : 'iOS 네이티브 앱 전용'}
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ flex: 1 }}
              disabled={liveActivityBusy}
              onClick={() => void handleLiveActivityTest('start')}
            >
              시작
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              disabled={liveActivityBusy}
              onClick={() => void handleLiveActivityTest('update')}
            >
              갱신
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              style={{ flex: 1 }}
              disabled={liveActivityBusy}
              onClick={() => void handleLiveActivityTest('end')}
            >
              종료
            </button>
          </div>
        </div>

        {energyNote && (
          <div className="alert-box alert-info" style={{ fontSize: 11.5, padding: '6px 10px' }}>
            {energyNote}
          </div>
        )}

        <div className="energy-session-box stack">
          <div className="row-between" style={{ fontSize: 12 }}>
            <strong>실주행 배터리 소모율 (%/시간) 기록기</strong>
            {sessionStartedAt !== null && (
              <span className="pill pill-majority tabular" style={{ fontSize: 10 }}>
                측정 중 ({Math.max(1, Math.round((Date.now() - sessionStartedAt) / 60_000))}분)
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 6 }}>
            <input
              type="number"
              min={0}
              max={100}
              inputMode="numeric"
              className="input-field"
              placeholder="시작 %"
              value={sessionStartPct}
              onChange={(e) => setSessionStartPct(e.target.value)}
              style={{ flex: 1, minHeight: 34, padding: '4px 8px', fontSize: 12 }}
            />
            <input
              type="number"
              min={0}
              max={100}
              inputMode="numeric"
              className="input-field"
              placeholder="종료 %"
              value={sessionEndPct}
              disabled={sessionStartedAt === null}
              onChange={(e) => setSessionEndPct(e.target.value)}
              style={{ flex: 1, minHeight: 34, padding: '4px 8px', fontSize: 12 }}
            />
            {sessionStartedAt === null ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleStartBatterySession}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                기록 시작
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-success"
                onClick={handleFinishBatterySession}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                종료·계산
              </button>
            )}
          </div>

          {batterySessions.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {batterySessions.slice(0, 4).map((s) => (
                <div
                  key={s.id}
                  className="row-between tabular"
                  style={{
                    fontSize: 11,
                    background: '#090e1a',
                    padding: '5px 8px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                  }}
                >
                  <span>
                    {s.startPct}% → {s.endPct}% ({Math.max(1, Math.round(s.durationMs / 60_000))}분 · {s.runtime})
                  </span>
                  <strong style={{ color: s.drainPctPerHour <= 15 ? '#34d399' : '#fbbf24' }}>
                    {s.drainPctPerHour}%/h
                  </strong>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setBatterySessions(clearBatterySessions())}
                style={{ alignSelf: 'flex-end', fontSize: 11, minHeight: 26, padding: '0 8px' }}
              >
                기록 비우기
              </button>
            </div>
          )}
        </div>

        <a
          href="/ios/index.html"
          className="btn btn-sm"
          style={{ textDecoration: 'none', justifyContent: 'center' }}
        >
          <Download size={13} /> iOS 앱 설치 허브 열기 (/ios · .ipa &amp; Sideloadly)
        </a>
      </div>
    </div>
  );
}
