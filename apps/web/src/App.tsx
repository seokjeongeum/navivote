import type { LatLng, ProviderLaneObservation } from '@navivote/consensus';
import { History, Navigation, Search, Settings } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DiagnosticsScreen } from './screens/DiagnosticsScreen';
import { DriveHudScreen } from './screens/DriveHudScreen';
import { PreviewScreen } from './screens/PreviewScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { VoteLogScreen } from './screens/VoteLogScreen';
import { fetchHealth, requestConsensus } from './services/apiClient';
import { subscribeNativeLaneObservations } from './services/platform';
import {
  appendVoteLog,
  clearVoteLog,
  hasSavedSettings,
  loadFavorites,
  loadRecents,
  loadSettings,
  loadVoteLog,
  pushRecent,
  saveSettings,
} from './services/storage';
import type {
  AppSettings,
  DriveMode,
  HealthResponse,
  RecentPlace,
  TabId,
  TripPlan,
  VoteLogEntry,
} from './types/app';

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const modeLockedByUserRef = useRef<boolean>(hasSavedSettings());
  const [favorites] = useState(() => loadFavorites());
  const [recents, setRecents] = useState<RecentPlace[]>(() => loadRecents());
  const [voteLog, setVoteLog] = useState<VoteLogEntry[]>(() => loadVoteLog());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [tab, setTab] = useState<TabId>('search');
  const [diagReturnTab, setDiagReturnTab] = useState<TabId>('settings');
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(null);
  const [capturedLaneObservations, setCapturedLaneObservations] = useState<ProviderLaneObservation[]>([]);
  const [activeDriveMode, setActiveDriveMode] = useState<DriveMode | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const refreshHealth = useCallback(async (baseUrl: string) => {
    setCheckingHealth(true);
    try {
      const data = await fetchHealth(baseUrl);
      setHealth(data);
      const hasAnyLiveKey = Object.values(data.providers).some(Boolean);
      if (hasAnyLiveKey && !modeLockedByUserRef.current) {
        modeLockedByUserRef.current = true;
        setSettings((prev) => (prev.mode === 'live' ? prev : { ...prev, mode: 'live' }));
      }
    } catch {
      setHealth(null);
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth(settings.apiBaseUrl);
  }, [refreshHealth, settings.apiBaseUrl]);

  useEffect(() => {
    return subscribeNativeLaneObservations((obs) => {
      setCapturedLaneObservations((prev) => [
        ...prev.filter((o) => o.provider !== obs.provider),
        obs,
      ]);
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    if ('mode' in patch) {
      modeLockedByUserRef.current = true;
    }
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectDestination = async (dest: {
    name: string;
    address: string;
    location: LatLng;
    origin?: LatLng;
    originName?: string;
    scenarioId?: string;
  }) => {
    const origin = dest.origin ?? { lat: 37.49795, lng: 127.02763 };
    const originName = dest.originName ?? '강남역';
    setLoadingRoute(true);
    setRouteError(null);
    try {
      const consensus = await requestConsensus({
        apiBaseUrl: settings.apiBaseUrl,
        origin,
        destination: dest.location,
        preference: settings.preference,
        mode: settings.mode,
        scenarioId: dest.scenarioId,
        tieBreakerPolicy: settings.tieBreakerPolicy,
        priorityOrder: settings.priorityOrder,
      });

      setRecents(
        pushRecent({
          id: dest.scenarioId ? `scenario:${dest.scenarioId}` : `${dest.location.lat},${dest.location.lng}`,
          name: dest.name,
          address: dest.address,
          location: dest.location,
        }),
      );
      setTripPlan({
        originName,
        destinationName: dest.name,
        origin,
        destination: dest.location,
        scenarioId: dest.scenarioId,
        consensus,
      });
      setActiveDriveMode(null);
      setTab('drive');
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? `경로 비교 요청 실패: ${err.message}`
          : '경로 비교 요청 중 오류가 발생했습니다.',
      );
    } finally {
      setLoadingRoute(false);
    }
  };

  const handleRecordVote = useCallback((entry: VoteLogEntry) => {
    setVoteLog(appendVoteLog(entry));
  }, []);

  const openDiagnosticsFrom = useCallback((from: TabId) => {
    setDiagReturnTab(from);
    setTab('diagnostics');
  }, []);

  const inActiveHud = tab === 'drive' && tripPlan !== null && activeDriveMode !== null;
  const hideBottomNav = inActiveHud || tab === 'diagnostics';

  return (
    <div className="app-frame">
      {tab === 'search' && (
        <SearchScreen
          settings={settings}
          health={health}
          checkingHealth={checkingHealth}
          favorites={favorites}
          recents={recents}
          loadingRoute={loadingRoute}
          routeError={routeError}
          onUpdateSettings={updateSettings}
          onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
          onOpenSettings={() => setTab('settings')}
          onSelectDestination={(dest) => void handleSelectDestination(dest)}
        />
      )}

      {tab === 'drive' && tripPlan && activeDriveMode === null && (
        <PreviewScreen
          trip={tripPlan}
          onBack={() => setTab('search')}
          onStartDrive={(mode) => setActiveDriveMode(mode)}
        />
      )}

      {tab === 'drive' && tripPlan && activeDriveMode !== null && (
        <DriveHudScreen
          trip={tripPlan}
          driveMode={activeDriveMode}
          settings={settings}
          capturedLaneObservations={capturedLaneObservations}
          onToggleTts={() => updateSettings({ ttsEnabled: !settings.ttsEnabled })}
          onChangeThemeMode={(themeMode) => updateSettings({ themeMode })}
          onRecordVote={handleRecordVote}
          onOpenDiagnostics={() => openDiagnosticsFrom('drive')}
          onExit={() => setActiveDriveMode(null)}
        />
      )}

      {tab === 'log' && (
        <VoteLogScreen
          entries={voteLog}
          onClear={() => setVoteLog(clearVoteLog())}
        />
      )}

      {tab === 'settings' && (
        <SettingsScreen
          settings={settings}
          health={health}
          checkingHealth={checkingHealth}
          onUpdateSettings={updateSettings}
          onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
          onOpenDiagnostics={() => openDiagnosticsFrom('settings')}
        />
      )}

      {tab === 'diagnostics' && (
        <DiagnosticsScreen
          settings={settings}
          health={health}
          capturedLaneObservations={capturedLaneObservations}
          onUpdateLaneObservations={setCapturedLaneObservations}
          onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
          onBack={() => setTab(diagReturnTab)}
        />
      )}

      {!hideBottomNav && (
        <nav className="bottom-nav" aria-label="주요 화면 이동">
          <button
            type="button"
            className={tab === 'search' ? 'active' : ''}
            onClick={() => setTab('search')}
          >
            <Search size={18} />
            검색
          </button>
          <button
            type="button"
            className={tab === 'drive' ? 'active' : ''}
            disabled={!tripPlan}
            onClick={() => setTab('drive')}
          >
            <Navigation size={18} />
            주행
          </button>
          <button
            type="button"
            className={tab === 'log' ? 'active' : ''}
            onClick={() => setTab('log')}
          >
            <History size={18} />
            투표 기록
          </button>
          <button
            type="button"
            className={tab === 'settings' ? 'active' : ''}
            onClick={() => setTab('settings')}
          >
            <Settings size={18} />
            설정
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
