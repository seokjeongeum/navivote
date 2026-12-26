import { App as CapApp } from '@capacitor/app';
import type {
  LatLng,
  PlaceCandidate,
  ProviderLaneObservation,
  WaypointInput,
} from '@navivote/consensus';
import { History, Navigation, Search, Settings } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { DriveHudScreen } from './screens/DriveHudScreen';
import { PreviewScreen } from './screens/PreviewScreen';
import { SearchScreen } from './screens/SearchScreen';
import { fetchHealth, requestConsensus } from './services/apiClient';
import { parseLaunchUrl, readInitialAutoLaunch, type AutoLaunchTarget } from './services/autoLaunch';
import {
  isNativeRuntime,
  subscribeNativeLaneObservations,
  subscribeNativeLiveActivityActions,
} from './services/platform';
import {
  appendDriveHistory,
  appendVoteLog,
  clearDriveHistory,
  clearRecents,
  clearVoteLog,
  hasSavedSettings,
  isFavoriteRegistered,
  loadDriveHistory,
  loadFavorites,
  loadLastActiveTrip,
  loadRecents,
  loadSettings,
  loadVoteLog,
  pushRecent,
  removeRecent,
  saveFavorites,
  saveLastActiveTrip,
  saveSettings,
} from './services/storage';
import type {
  AppSettings,
  DriveHistoryEntry,
  DriveMode,
  FavoritePlace,
  HealthResponse,
  RecentPlace,
  TabId,
  TripPlan,
  VoteLogEntry,
} from './types/app';

const DiagnosticsScreen = lazy(() =>
  import('./screens/DiagnosticsScreen').then((m) => ({ default: m.DiagnosticsScreen })),
);
const SettingsScreen = lazy(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
const VoteLogScreen = lazy(() =>
  import('./screens/VoteLogScreen').then((m) => ({ default: m.VoteLogScreen })),
);
const SafetyDriveScreen = lazy(() =>
  import('./screens/SafetyDriveScreen').then((m) => ({ default: m.SafetyDriveScreen })),
);

const LazyScreenFallback = (
  <div className="screen-scroll">
    <div className="card muted" style={{ textAlign: 'center', padding: 24, fontSize: 13 }}>
      화면 불러오는 중…
    </div>
  </div>
);

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const modeLockedByUserRef = useRef<boolean>(hasSavedSettings());
  const [favorites, setFavorites] = useState<FavoritePlace[]>(() => loadFavorites());
  const [recents, setRecents] = useState<RecentPlace[]>(() => loadRecents());
  const [voteLog, setVoteLog] = useState<VoteLogEntry[]>(() => loadVoteLog());
  const [driveHistory, setDriveHistory] = useState<DriveHistoryEntry[]>(() => loadDriveHistory());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [tab, setTab] = useState<TabId>('search');
  const [diagReturnTab, setDiagReturnTab] = useState<TabId>('settings');
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(() => loadLastActiveTrip());
  const [capturedLaneObservations, setCapturedLaneObservations] = useState<ProviderLaneObservation[]>([]);
  const [activeDriveMode, setActiveDriveMode] = useState<DriveMode | null>(null);
  const [pendingAutoLaunch] = useState<AutoLaunchTarget | null>(() => readInitialAutoLaunch().target);
  const autoLaunchDoneRef = useRef(false);
  const [deepLinkActionNonce, setDeepLinkActionNonce] = useState<{
    action: 'revote' | 'end';
    nonce: number;
  } | null>(null);
  const [safetyDrive, setSafetyDrive] = useState<{
    mode: DriveMode;
    initialLocation: LatLng;
  } | null>(null);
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

  const updateFavorites = useCallback((next: FavoritePlace[]) => {
    setFavorites(next);
    saveFavorites(next);
  }, []);

  const handleSelectDestination = async (dest: {
    name: string;
    address: string;
    location: LatLng;
    origin?: LatLng;
    originName?: string;
    waypoints?: WaypointInput[];
    scenarioId?: string;
  }) => {
    const origin = dest.origin ?? { lat: 37.49795, lng: 127.02763 };
    const originName = dest.originName ?? '강남역';
    const waypoints = dest.waypoints ?? [];
    setLoadingRoute(true);
    setRouteError(null);
    try {
      const consensus = await requestConsensus({
        apiBaseUrl: settings.apiBaseUrl,
        origin,
        destination: dest.location,
        waypoints,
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
      const nextTrip: TripPlan = {
        originName,
        destinationName: dest.name,
        origin,
        destination: dest.location,
        waypoints,
        preference: settings.preference,
        scenarioId: dest.scenarioId,
        consensus,
      };
      saveLastActiveTrip(nextTrip);
      setTripPlan(nextTrip);
      setSafetyDrive(null);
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

  // Auto-launch from Bluetooth / iOS Shortcuts URL (?auto=home|work|safety)
  useEffect(() => {
    if (!pendingAutoLaunch || autoLaunchDoneRef.current) return;
    if (pendingAutoLaunch === 'safety') {
      autoLaunchDoneRef.current = true;
      setSafetyDrive({
        mode: 'gps',
        initialLocation: { lat: 37.49795, lng: 127.02763 },
      });
      return;
    }
    if (!health) return;
    autoLaunchDoneRef.current = true;
    const fav = favorites.find(
      (f) => f.slot === pendingAutoLaunch && isFavoriteRegistered(f) && f.location !== null,
    );
    if (!fav || !fav.location) {
      setRouteError(
        pendingAutoLaunch === 'home'
          ? '자동 실행(집): 먼저 "집" 즐겨찾기를 등록해 주세요.'
          : '자동 실행(회사): 먼저 "회사" 즐겨찾기를 등록해 주세요.',
      );
      setTab('search');
      return;
    }
    void handleSelectDestination({
      name: fav.name,
      address: fav.address,
      location: fav.location,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoLaunch, health, favorites]);

  // Listen for native Live Activity Link deep links (navivote://drive?action=revote|end) & iOS 17 LiveActivityIntent
  useEffect(() => {
    if (!isNativeRuntime()) return;
    let disposed = false;
    let removeUrlFn: (() => Promise<void>) | null = null;

    const handleUrl = (rawUrl: string | undefined) => {
      if (disposed || !rawUrl) return;
      const parsed = parseLaunchUrl(rawUrl);
      if (parsed.action === 'revote' || parsed.action === 'end') {
        setDeepLinkActionNonce({ action: parsed.action, nonce: Date.now() });
      }
    };

    void CapApp.getLaunchUrl()
      .then((res) => handleUrl(res?.url))
      .catch(() => {});

    void CapApp.addListener('appUrlOpen', (ev) => handleUrl(ev?.url))
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          removeUrlFn = () => handle.remove();
        }
      })
      .catch(() => {});

    const unsubIntent = subscribeNativeLiveActivityActions((action) => {
      if (!disposed && action === 'end') {
        setDeepLinkActionNonce({ action: 'end', nonce: Date.now() });
      }
    });

    return () => {
      disposed = true;
      unsubIntent();
      if (removeUrlFn) void removeUrlFn().catch(() => {});
    };
  }, []);

  const handleSafetySelectDestination = (place: PlaceCandidate) => {
    const start = safetyDrive?.initialLocation ?? { lat: 37.174961, lng: 127.133409 };
    void handleSelectDestination({
      name: place.name,
      address: place.roadAddress || place.address,
      location: place.location,
      origin: start,
      originName: '현재 위치',
    });
  };

  const handleRecordVote = useCallback((entry: VoteLogEntry) => {
    setVoteLog(appendVoteLog(entry));
  }, []);

  const handleRecordDriveHistory = useCallback((entry: DriveHistoryEntry) => {
    setDriveHistory(appendDriveHistory(entry));
  }, []);

  const openDiagnosticsFrom = useCallback((from: TabId) => {
    setDiagReturnTab(from);
    setTab('diagnostics');
  }, []);

  const matchesTripDestination = (f: FavoritePlace, plan: TripPlan): boolean => {
    if (!isFavoriteRegistered(f)) return false;
    return (
      f.name === plan.destinationName ||
      (Math.abs(f.location.lat - plan.destination.lat) < 0.0005 &&
        Math.abs(f.location.lng - plan.destination.lng) < 0.0005)
    );
  };

  const isTripDestFavorite = Boolean(
    tripPlan && favorites.some((f) => matchesTripDestination(f, tripPlan)),
  );

  const handleSaveTripDestFavorite = () => {
    if (!tripPlan || isTripDestFavorite) return;
    updateFavorites([
      ...favorites,
      {
        id: `custom:${Date.now()}`,
        slot: 'custom',
        label: tripPlan.destinationName.slice(0, 10),
        name: tripPlan.destinationName,
        address: '자주 가는 곳 저장',
        location: tripPlan.destination,
      },
    ]);
  };

  const handleToggleTripDestFavorite = () => {
    if (!tripPlan) return;
    const customMatchIdx = favorites.findIndex(
      (f) => f.slot === 'custom' && matchesTripDestination(f, tripPlan),
    );
    if (customMatchIdx >= 0) {
      updateFavorites(favorites.filter((_, i) => i !== customMatchIdx));
      return;
    }
    if (!isTripDestFavorite) {
      handleSaveTripDestFavorite();
    }
  };

  const inActiveHud = tab === 'drive' && tripPlan !== null && activeDriveMode !== null;
  const hideBottomNav = inActiveHud || safetyDrive !== null || tab === 'diagnostics';

  return (
    <div className="app-frame">
      {safetyDrive && (
        <Suspense fallback={LazyScreenFallback}>
          <SafetyDriveScreen
            initialDriveMode={safetyDrive.mode}
            initialLocation={safetyDrive.initialLocation}
            settings={settings}
            onToggleTts={() => updateSettings({ ttsEnabled: !settings.ttsEnabled })}
            onChangeThemeMode={(themeMode) => updateSettings({ themeMode })}
            onSelectDestination={handleSafetySelectDestination}
            onExit={() => setSafetyDrive(null)}
          />
        </Suspense>
      )}

      {!safetyDrive && tab === 'search' && (
        <SearchScreen
          settings={settings}
          health={health}
          checkingHealth={checkingHealth}
          favorites={favorites}
          recents={recents}
          loadingRoute={loadingRoute}
          routeError={routeError}
          onUpdateSettings={updateSettings}
          onUpdateFavorites={updateFavorites}
          onRemoveRecent={(id) => setRecents(removeRecent(id))}
          onClearRecents={() => setRecents(clearRecents())}
          onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
          onOpenSettings={() => setTab('settings')}
          onStartSafetyDrive={(mode, initialLocation) =>
            setSafetyDrive({ mode, initialLocation })
          }
          onSelectDestination={(dest) => void handleSelectDestination(dest)}
        />
      )}

      {!safetyDrive && tab === 'drive' && tripPlan && activeDriveMode === null && (
        <PreviewScreen
          trip={tripPlan}
          settings={settings}
          favorites={favorites}
          isDestinationFavorite={isTripDestFavorite}
          onToggleDestinationFavorite={handleToggleTripDestFavorite}
          onUpdateTripPlan={(next) => {
            saveLastActiveTrip(next);
            setTripPlan(next);
            updateSettings({ preference: next.preference });
          }}
          onBack={() => setTab('search')}
          onStartDrive={(mode) => setActiveDriveMode(mode)}
        />
      )}

      {!safetyDrive && tab === 'drive' && tripPlan && activeDriveMode !== null && (
        <DriveHudScreen
          trip={tripPlan}
          driveMode={activeDriveMode}
          settings={settings}
          capturedLaneObservations={capturedLaneObservations}
          isDestinationFavorite={isTripDestFavorite}
          deepLinkAction={deepLinkActionNonce}
          onSwitchToFavorite={(slot) => {
            const fav = favorites.find(
              (f) => f.slot === slot && isFavoriteRegistered(f) && f.location !== null,
            );
            if (!fav || !fav.location) return;
            void handleSelectDestination({
              name: fav.name,
              address: fav.address,
              location: fav.location,
            });
          }}
          onToggleTts={() => updateSettings({ ttsEnabled: !settings.ttsEnabled })}
          onChangeThemeMode={(themeMode) => updateSettings({ themeMode })}
          onChangePreference={(preference) => updateSettings({ preference })}
          onSaveDestinationFavorite={handleSaveTripDestFavorite}
          onRecordVote={handleRecordVote}
          onRecordDriveHistory={handleRecordDriveHistory}
          onOpenDiagnostics={() => openDiagnosticsFrom('drive')}
          onExit={() => setActiveDriveMode(null)}
        />
      )}

      {!safetyDrive && tab === 'log' && (
        <Suspense fallback={LazyScreenFallback}>
          <VoteLogScreen
            entries={voteLog}
            driveHistory={driveHistory}
            onClear={() => setVoteLog(clearVoteLog())}
            onClearDriveHistory={() => setDriveHistory(clearDriveHistory())}
          />
        </Suspense>
      )}

      {!safetyDrive && tab === 'settings' && (
        <Suspense fallback={LazyScreenFallback}>
          <SettingsScreen
            settings={settings}
            health={health}
            checkingHealth={checkingHealth}
            onUpdateSettings={updateSettings}
            onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
            onOpenDiagnostics={() => openDiagnosticsFrom('settings')}
          />
        </Suspense>
      )}

      {!safetyDrive && tab === 'diagnostics' && (
        <Suspense fallback={LazyScreenFallback}>
          <DiagnosticsScreen
            settings={settings}
            health={health}
            capturedLaneObservations={capturedLaneObservations}
            onUpdateLaneObservations={setCapturedLaneObservations}
            onRefreshHealth={() => void refreshHealth(settings.apiBaseUrl)}
            onBack={() => setTab(diagReturnTab)}
          />
        </Suspense>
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
