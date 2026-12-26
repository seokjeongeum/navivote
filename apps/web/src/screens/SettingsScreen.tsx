import {
  ALL_PROVIDERS,
  computeSolarElevationDeg,
  PROVIDER_LABEL_KO,
  resolveAutoDayNight,
  type ProviderId,
} from '@navivote/consensus';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BellRing,
  CalendarClock,
  CalendarPlus,
  Check,
  Copy,
  Fuel,
  KeyRound,
  RefreshCw,
  Smartphone,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchOpinetPrices } from '../services/apiClient';
import { PROVIDER_COLOR } from '../services/format';
import { scheduleIosResignReminder } from '../services/platform';
import {
  downloadResignIcs,
  getResignStatus,
  markResignedNow,
  type ResignStatus,
} from '../services/resignTracker';
import { playTurnChime } from '../services/soundEffects';
import { speakKo } from '../services/speech';
import { resetWebAppCachesAndReload } from '../services/swReset';
import {
  DEFAULT_FUEL_CONFIG,
  FUEL_META,
  resolveEffectiveFuelPrice,
  type FuelConfig,
  type FuelType,
  type OpinetAvgPricesResponse,
} from '../services/tripCost';
import {
  checkLatestReleaseVersion,
  getAppBuildInfo,
  type ReleaseVersionStatus,
} from '../services/versionCheck';
import type { AppSettings, HealthResponse, ThemeMode } from '../types/app';

interface SettingsScreenProps {
  settings: AppSettings;
  health: HealthResponse | null;
  checkingHealth: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshHealth: () => void;
  onOpenDiagnostics: () => void;
}

export function SettingsScreen({
  settings,
  health,
  checkingHealth,
  onUpdateSettings,
  onRefreshHealth,
  onOpenDiagnostics,
}: SettingsScreenProps) {
  const buildInfo = getAppBuildInfo();
  const [releaseStatus, setReleaseStatus] = useState<ReleaseVersionStatus | null>(null);
  const [resignStatus, setResignStatus] = useState<ResignStatus>(() => getResignStatus());
  const [resignNote, setResignNote] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [resettingCaches, setResettingCaches] = useState(false);
  const [fuelPrices, setFuelPrices] = useState<OpinetAvgPricesResponse | null>(null);
  const [loadingFuel, setLoadingFuel] = useState(false);

  const fuelConfig: FuelConfig = settings.fuelConfig ?? DEFAULT_FUEL_CONFIG;
  const effectiveFuel = resolveEffectiveFuelPrice(fuelConfig, fuelPrices);

  const refreshFuelPrices = useCallback(async () => {
    setLoadingFuel(true);
    try {
      const res = await fetchOpinetPrices(settings.apiBaseUrl);
      setFuelPrices(res);
    } catch {
      setFuelPrices(null);
    } finally {
      setLoadingFuel(false);
    }
  }, [settings.apiBaseUrl]);

  useEffect(() => {
    let active = true;
    void checkLatestReleaseVersion(false).then((status) => {
      if (active) setReleaseStatus(status);
    });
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

  const handleCopyAutoUrl = async (key: string, url: string) => {
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleMarkResigned = async () => {
    const updated = markResignedNow();
    setResignStatus(updated);
    const notif = await scheduleIosResignReminder(6 * 86400);
    setResignNote(
      notif.scheduled
        ? '재서명 시각이 기록되었으며 D+6 로컬 알림이 예약되었습니다.'
        : '재서명 시각이 기록되었습니다 (웹/비권한 환경: 아래 .ics 캘린더 알림 권장).',
    );
  };

  const handleResetCaches = async () => {
    setResettingCaches(true);
    try {
      await resetWebAppCachesAndReload();
    } catch {
      setResettingCaches(false);
    }
  };

  const updateFuelConfig = (patch: Partial<FuelConfig>) => {
    onUpdateSettings({
      fuelConfig: {
        ...fuelConfig,
        ...patch,
      },
    });
  };

  const movePriority = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= settings.priorityOrder.length) return;
    const copy = [...settings.priorityOrder] as ProviderId[];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    onUpdateSettings({ priorityOrder: copy });
  };

  const naverUnconnected = health !== null && !health.providers.naver;

  return (
    <div className="screen-scroll">
      <div className="row-between">
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>설정</h2>
        <span className="pill tabular" style={{ fontSize: 10.5 }}>
          v{buildInfo.version}
          {buildInfo.sha ? ` · ${buildInfo.sha}` : ''}
        </span>
      </div>

      <button
        type="button"
        className="card-elevated row-between"
        onClick={onOpenDiagnostics}
        style={{ cursor: 'pointer', textAlign: 'left', borderColor: 'rgba(56,189,248,0.45)' }}
      >
        <div>
          <div style={{ fontWeight: 800, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Activity size={16} color="#38bdf8" />
            실기기 진단 열기 (iOS / 실시간 API)
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            HTTPS 체크, 딥링크, 음성 잠금 해제, GPS 모니터, 체크리스트
          </div>
        </div>
        <span className="pill pill-majority">열기</span>
      </button>

      <a
        href="/ios/index.html"
        className="card-elevated row-between"
        style={{
          textDecoration: 'none',
          color: 'inherit',
          borderColor: releaseStatus?.hasUpdate
            ? 'rgba(245, 158, 11, 0.7)'
            : 'rgba(16, 185, 129, 0.4)',
        }}
      >
        <div>
          <div style={{ fontWeight: 800, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>iOS 네이티브 앱 설치 허브 (/ios)</span>
            {releaseStatus?.hasUpdate && (
              <span className="pill pill-tie" style={{ fontSize: 10, padding: '1px 6px' }}>
                <Sparkles size={10} /> v{releaseStatus.latestVersion} 출시
              </span>
            )}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {releaseStatus?.latestVersion
              ? `최신 ios-latest: v${releaseStatus.latestVersion} · .ipa 2종 & Sideloadly 4단계`
              : '무료 Apple ID용 .ipa 2종 다운로드 · Sideloadly Local Anisette 4단계'}
          </div>
        </div>
        <span className={`pill ${releaseStatus?.hasUpdate ? 'pill-tie' : 'pill-unanimous'}`}>
          {releaseStatus?.hasUpdate ? '업데이트' : '이동'}
        </span>
      </a>

      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 2 }}>
          동작 모드 및 API 키 상태
        </p>
        <div className="segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <button
            type="button"
            className={settings.mode === 'mock' ? 'active' : ''}
            onClick={() => onUpdateSettings({ mode: 'mock' })}
          >
            데모 모드 (Mock)
          </button>
          <button
            type="button"
            className={settings.mode === 'live' ? 'active' : ''}
            onClick={() => onUpdateSettings({ mode: 'live' })}
          >
            실시간 모드 (Live)
          </button>
        </div>

        <div className="row-between" style={{ marginTop: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            실시간 API 키 상태 (서버 기준)
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={checkingHealth}
            onClick={onRefreshHealth}
          >
            <RefreshCw size={13} /> 상태 확인
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {ALL_PROVIDERS.map((p) => {
            const ok = Boolean(health?.providers?.[p]);
            return (
              <div
                key={p}
                className={`pill ${ok ? 'pill-unanimous' : 'pill-error'}`}
                style={{ justifyContent: 'center' }}
              >
                {PROVIDER_LABEL_KO[p]}: {ok ? '연결' : '키 없음'}
              </div>
            );
          })}
        </div>

        {naverUnconnected && (
          <div
            className="alert-box alert-info stack"
            style={{ fontSize: 11.5, gap: 5, marginTop: 2 }}
          >
            <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5, color: '#bbf7d0' }}>
              <KeyRound size={13} color="#22c55e" />
              네이버 신규 Maps 연결 점검 (3사 완전체 · 역지오코딩 폴백)
            </div>
            <div style={{ lineHeight: 1.48 }}>
              현재 2사 모드로 동작 중입니다. 구 <code>AI NAVER API</code>(2026-11-24 종료) 대신{' '}
              <a
                href="https://console.ncloud.com/maps/subscription"
                target="_blank"
                rel="noreferrer"
                style={{ color: '#86efac', textDecoration: 'underline' }}
              >
                신규 Maps 콘솔
              </a>
              에서 Application을 등록해 <strong>Directions 5</strong>(월 6만·일 2,000건 무료) +{' '}
              <strong>Reverse Geocoding</strong>(월 300만 건 무료 폴백)을 체크하고 한도를{' '}
              <strong>60,000건</strong>으로 설정한 뒤 <code>NAVER_CLIENT_ID</code>와{' '}
              <code>NAVER_CLIENT_SECRET</code>을 Vercel에 등록·재배포하세요.
            </div>
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.42 }}>
              계정 이용 불가 시: 콘솔 <code>결제수단 관리</code>(개인 신용카드 24시간, 체크/계좌 23~09시 제한) ·{' '}
              <code>청구서</code> 미납 확인 후 <code>고객지원</code>(1544-5876) 복구 요청 (장기 미사용 탈퇴 계정은 재가입).
            </div>
          </div>
        )}

        {health &&
          health.providers.tmap &&
          health.providers.naver &&
          health.providers.kakao &&
          health.opinet && (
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
              3사 완전체 + 오피넷 실시간 연결됨 (TMAP · 네이버 · 카카오 · 오피넷)
            </div>
          )}

        {settings.mode === 'live' && (
          <div className="muted" style={{ fontSize: 12 }}>
            실시간 모드에서는 키가 없는 공급자에 대해 목 데이터로 대체하지 않고 명시적{' '}
            <code>MISSING_KEY</code> 오류를 반환합니다.
          </div>
        )}
      </div>

      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 2 }}>
          동률(1-1-1 / 1-1) 타이브레이커 정책
        </p>
        <div className="segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <button
            type="button"
            className={settings.tieBreakerPolicy === 'FASTEST_ETA' ? 'active' : ''}
            onClick={() => onUpdateSettings({ tieBreakerPolicy: 'FASTEST_ETA' })}
          >
            연속성 + 최단ETA
          </button>
          <button
            type="button"
            className={settings.tieBreakerPolicy === 'PROVIDER_PRIORITY' ? 'active' : ''}
            onClick={() => onUpdateSettings({ tieBreakerPolicy: 'PROVIDER_PRIORITY' })}
          >
            연속성 + 우선순위
          </button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          기존 선택 경로가 최단 동률 경로 대비 120초 이내면 연속성 바이어스를 우선 유지합니다.
          2-1 다수결은 항상 비가중 다수가 승리하며 이탈 ETA 델타를 배지에 표시합니다.
        </div>
      </div>

      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 2 }}>
          공급자 우선순위 (동률 및 5초 이내 근접 ETA 시 적용)
        </p>
        {settings.priorityOrder.map((provider, idx) => (
          <div
            key={provider}
            className="row-between"
            style={{
              background: '#0b1222',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '8px 12px',
            }}
          >
            <div className="row">
              <span className="tabular muted" style={{ fontWeight: 700, width: 20 }}>
                {idx + 1}.
              </span>
              <strong style={{ color: PROVIDER_COLOR[provider] }}>
                {PROVIDER_LABEL_KO[provider]}
              </strong>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={idx === 0}
                onClick={() => movePriority(idx, -1)}
                aria-label={`${PROVIDER_LABEL_KO[provider]} 우선순위 올리기`}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={idx === settings.priorityOrder.length - 1}
                onClick={() => movePriority(idx, 1)}
                aria-label={`${PROVIDER_LABEL_KO[provider]} 우선순위 내리기`}
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 2 }}>
          주행 지도 주간 / 야간 테마 (일출·일몰 천문 계산)
        </p>
        <div className="segmented">
          {([
            ['auto', '자동(일출·일몰)'],
            ['day', '주간'],
            ['night', '야간'],
          ] as Array<[ThemeMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={settings.themeMode === mode ? 'active' : ''}
              onClick={() => onUpdateSettings({ themeMode: mode })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="muted tabular" style={{ fontSize: 12 }}>
          고정 시간표 대신 현재 GPS 위·경도와 날짜의 태양 고도(현재 동탄 기준{' '}
          {computeSolarElevationDeg(37.174961, 127.133409).toFixed(1)}° →{' '}
          {resolveAutoDayNight(37.174961, 127.133409) === 'day' ? '주간' : '야간'}) 및 터널 진입 여부로 자동 전환됩니다.
        </div>
      </div>

      <div className="card stack">
        <div className="row-between">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>한국어 음성 안내 (TTS)</div>
            <div className="muted" style={{ fontSize: 12 }}>
              500m / 200m / 60m 기준 및 의견 분열 안내
            </div>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${settings.ttsEnabled ? 'btn-success' : ''}`}
            onClick={() => onUpdateSettings({ ttsEnabled: !settings.ttsEnabled })}
          >
            {settings.ttsEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() =>
            speakKo('300미터 앞 경부고속도로 방면 우회전입니다. 티맵과 네이버가 일치합니다.')
          }
        >
          <Volume2 size={14} /> 음성 테스트 재생
        </button>

        <div className="row-between" style={{ marginTop: 6, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>효과음 (차임 · 과속 · 도착)</div>
            <div className="muted" style={{ fontSize: 12 }}>
              회전 안내 차임, 단속 과속 경고음, 목적지 도착 멜로디
            </div>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${settings.soundEffectsEnabled ? 'btn-success' : ''}`}
            onClick={() => {
              const next = !settings.soundEffectsEnabled;
              onUpdateSettings({ soundEffectsEnabled: next });
              if (next) playTurnChime(true);
            }}
          >
            <BellRing size={13} /> {settings.soundEffectsEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div className="card stack">
        <p className="section-label" style={{ marginBottom: 2 }}>
          API 프록시 서버 주소 (선택)
        </p>
        <input
          className="input-field"
          placeholder="비워두면 기본 프록시(/api) 사용"
          value={settings.apiBaseUrl}
          onChange={(e) => onUpdateSettings({ apiBaseUrl: e.target.value })}
        />
        <div className="muted" style={{ fontSize: 11 }}>
          외부 Fastify 서버에 연결할 때만 예: <code>http://192.168.0.10:8787</code> 입력
        </div>
      </div>

      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Smartphone size={13} color="#38bdf8" />
            차량 블루투스 자동 실행 (iOS 단축어 · Android)
          </p>
        </div>
        <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
          iOS CarPlay(유료 개발자 승인 필요) 대신 <strong>iOS 단축어 → 자동화 → 차량 블루투스 연결 시 URL 열기</strong>로 무료 자동 실행을 설정하세요.
        </div>
        <div className="stack" style={{ gap: 6 }}>
          {[
            { key: 'home', label: '귀가 자동 시작', url: 'https://navivote.vercel.app/?auto=home' },
            { key: 'work', label: '출근 자동 시작', url: 'https://navivote.vercel.app/?auto=work' },
            { key: 'safety', label: '안전주행 자동 시작', url: 'https://navivote.vercel.app/?auto=safety' },
          ].map((item) => (
            <div
              key={item.key}
              className="row-between"
              style={{
                background: '#0b1222',
                border: '1px solid var(--border)',
                borderRadius: 9,
                padding: '6px 10px',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{item.label}</div>
                <div
                  className="muted tabular"
                  style={{
                    fontSize: 10.5,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {item.url}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: 28, padding: '0 8px', flexShrink: 0 }}
                onClick={() => void handleCopyAutoUrl(item.key, item.url)}
              >
                {copiedKey === item.key ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                {copiedKey === item.key ? '복사됨' : '복사'}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
            <CalendarClock size={13} color="#f59e0b" />
            iOS 무료 Apple ID 7일 재서명 관리
          </p>
          <span
            className={`pill tabular ${
              resignStatus.level === 'expired'
                ? 'pill-error'
                : resignStatus.level === 'urgent_d6' || resignStatus.level === 'warn_d5'
                  ? 'pill-tie'
                  : 'pill-unanimous'
            }`}
            style={{ fontSize: 10.5 }}
          >
            {resignStatus.badgeTextKo}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
          앱 빌드 변경 시 자동으로 D-7로 초기화됩니다. SideStore/Sideloadly로 재서명한 직후 아래 버튼을 누르면 D+6 로컬 알림이 예약됩니다.
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ flex: 1, minWidth: 160 }}
            onClick={() => void handleMarkResigned()}
          >
            재서명 완료 기록 (D-7 리셋)
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadResignIcs(resignStatus)}
          >
            <CalendarPlus size={13} /> D+6 알림 (.ics)
          </button>
          <a href="/ios/index.html" className="btn btn-sm" style={{ textDecoration: 'none' }}>
            /ios 허브
          </a>
        </div>
        {resignNote && (
          <div className="alert-box alert-info" style={{ fontSize: 11, padding: '6px 8px' }}>
            {resignNote}
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Fuel size={13} color="#34d399" />
            유종 · 연비 · 실시간 유가 (오피넷)
          </p>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loadingFuel}
            onClick={() => void refreshFuelPrices()}
            style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
          >
            <RefreshCw size={12} className={loadingFuel ? 'spin' : undefined} />
            새로고침
          </button>
        </div>

        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span
            className={`pill ${effectiveFuel.source === 'opinet' ? 'pill-unanimous' : 'pill-tie'}`}
            style={{ fontSize: 10.5 }}
          >
            {effectiveFuel.labelKo}
          </span>
          <span className="muted tabular" style={{ fontSize: 11.5 }}>
            적용 단가: <strong>{effectiveFuel.unitPriceKrw.toLocaleString('ko-KR')}원/{FUEL_META[fuelConfig.fuelType].unitKo}</strong>
            {effectiveFuel.diffKrw !== null && (
              <span>
                {' '}({effectiveFuel.diffKrw > 0 ? '+' : ''}
                {effectiveFuel.diffKrw.toFixed(2)})
              </span>
            )}
          </span>
        </div>

        <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
          {(Object.keys(FUEL_META) as FuelType[]).map((ft) => (
            <button
              key={ft}
              type="button"
              className={`btn btn-sm ${fuelConfig.fuelType === ft ? 'btn-primary' : ''}`}
              style={{ flex: '1 1 auto', minHeight: 30, fontSize: 11.5, padding: '0 8px' }}
              onClick={() =>
                updateFuelConfig({
                  fuelType: ft,
                  efficiencyKmPerUnit: FUEL_META[ft].defaultEfficiency,
                  pricePerUnitKrw: FUEL_META[ft].defaultPriceKrw,
                })
              }
            >
              {FUEL_META[ft].labelKo}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <label className="stack" style={{ gap: 3, fontSize: 11.5 }}>
            <span className="muted">연비 (km/{FUEL_META[fuelConfig.fuelType].unitKo})</span>
            <input
              type="number"
              step="0.1"
              min="1"
              className="text-input tabular"
              value={fuelConfig.efficiencyKmPerUnit}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n > 0) updateFuelConfig({ efficiencyKmPerUnit: n });
              }}
            />
          </label>
          <label className="stack" style={{ gap: 3, fontSize: 11.5 }}>
            <span className="muted">수동 단가 (원/{FUEL_META[fuelConfig.fuelType].unitKo})</span>
            <input
              type="number"
              step="10"
              min="50"
              className="text-input tabular"
              value={fuelConfig.pricePerUnitKrw}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n > 0) updateFuelConfig({ pricePerUnitKrw: Math.round(n) });
              }}
            />
          </label>
        </div>

        <div className="muted" style={{ fontSize: 11, lineHeight: 1.45 }}>
          {fuelConfig.fuelType === 'ev'
            ? '전기차(EV) 충전 단가는 오피넷에서 제공하지 않아 수동 단가로 계산됩니다.'
            : fuelPrices?.source === 'missing_key'
              ? '오피넷 무료 인증키(OPINET_API_KEY)가 아직 Vercel에 등록되지 않아 수동 단가로 계산됩니다. opinet.co.kr에서 무료 발급 후 등록하면 매 요청 실시간 유가·최저가 주유소가 활성화됩니다.'
              : fuelPrices?.source === 'error'
                ? `오피넷 호출 오류(${fuelPrices.error?.message ?? '응답 실패'}) — 수동 단가를 표시 중입니다.`
                : '매 조회 시 캐시 없이 한국석유공사 오피넷 전국 평균 유가를 실시간 반영합니다.'}
        </div>
      </div>

      <div className="card stack">
        <div className="row-between">
          <p className="section-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
            <RefreshCw size={13} color="#38bdf8" />
            웹앱 캐시 · 버전 관리
          </p>
          <span className="pill tabular" style={{ fontSize: 10.5 }}>
            v{buildInfo.version}
            {buildInfo.sha ? ` · ${buildInfo.sha}` : ''}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
          구형 Service Worker가 <code>/ios</code> 이동을 가로채거나 오래된 화면이 보일 때 실행하세요. 즐겨찾기·투표 기록·재서명 시각·설정은 보존되며, 오프라인 지도 타일은 주행 시 자동 재캐시됩니다.
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={resettingCaches}
          onClick={() => void handleResetCaches()}
        >
          <RefreshCw size={13} className={resettingCaches ? 'spin' : undefined} />
          {resettingCaches ? '캐시 정리 및 새로고침 중…' : '웹 캐시 초기화 및 최신 버전 새로고침'}
        </button>
      </div>
    </div>
  );
}
