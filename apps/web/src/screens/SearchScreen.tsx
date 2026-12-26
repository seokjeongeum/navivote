import {
  DEFAULT_PRIORITY_ORDER,
  PROVIDER_LABEL_KO,
  rankLocalPlaces,
  resolveAutoDayNight,
  type LatLng,
  type NormalizedRoute,
  type PlaceCandidate,
  type ProviderError,
  type RoutePreference,
  type WaypointInput,
} from '@navivote/consensus';

const EMPTY_ROUTES: NormalizedRoute[] = [];
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Clock,
  Edit3,
  Home,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Navigation,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FavoriteEditorModal,
  type FavoriteEditorDraft,
} from '../components/FavoriteEditorModal';
import { MapCanvas } from '../components/MapCanvas';
import { requestConsensus, reverseGeocode, searchPlaces } from '../services/apiClient';
import {
  formatArrivalClockKo,
  formatDistanceKo,
  formatDurationKo,
  PREFERENCE_LABEL_KO,
} from '../services/format';
import { getCurrentPlatformPosition, isNativeRuntime } from '../services/platform';
import { getCachedPoiSearch, saveCachedPoiSearch } from '../services/poiCache';
import {
  buildFavoriteEtaCacheKey,
  isFavoriteRegistered,
  loadFavoriteEtaCache,
  saveFavoriteEtaCache,
} from '../services/storage';
import { isVoiceSearchSupported, startKoreanVoiceSearch } from '../services/voiceSearch';
import type {
  AppSettings,
  DriveMode,
  FavoriteEtaSnapshot,
  FavoritePlace,
  HealthResponse,
  RecentPlace,
  ScenarioSummary,
} from '../types/app';

interface SearchScreenProps {
  settings: AppSettings;
  health: HealthResponse | null;
  checkingHealth: boolean;
  favorites: FavoritePlace[];
  recents: RecentPlace[];
  loadingRoute: boolean;
  routeError: string | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdateFavorites: (next: FavoritePlace[]) => void;
  onRemoveRecent: (id: string) => void;
  onClearRecents: () => void;
  onRefreshHealth: () => void;
  onOpenSettings: () => void;
  onStartSafetyDrive: (mode: DriveMode, startPoint: LatLng) => void;
  onSelectDestination: (dest: {
    name: string;
    address: string;
    location: LatLng;
    origin?: LatLng;
    originName?: string;
    waypoints?: WaypointInput[];
    scenarioId?: string;
  }) => void;
}

type PickMode = 'destination' | 'origin' | 'waypoint';

const DEFAULT_ORIGIN: LatLng = { lat: 37.49795, lng: 127.02763 }; // 강남역 기본 출발지
const ALL_PREFERENCES: RoutePreference[] = [
  'RECOMMENDED',
  'FASTEST',
  'TOLL_FREE',
  'HIGHWAY_FIRST',
];

export function SearchScreen({
  settings,
  health,
  checkingHealth,
  favorites,
  recents,
  loadingRoute,
  routeError,
  onUpdateSettings,
  onUpdateFavorites,
  onRemoveRecent,
  onClearRecents,
  onRefreshHealth,
  onOpenSettings,
  onStartSafetyDrive,
  onSelectDestination,
}: SearchScreenProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceCandidate[]>([]);
  const [autocompleteResults, setAutocompleteResults] = useState<PlaceCandidate[]>([]);
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [searchErrors, setSearchErrors] = useState<ProviderError[]>([]);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [pinned, setPinned] = useState<LatLng | null>(null);
  const [origin, setOrigin] = useState<LatLng>(DEFAULT_ORIGIN);
  const [originName, setOriginName] = useState<string>('강남역');
  const [originFromGps, setOriginFromGps] = useState(false);
  const [locatingOrigin, setLocatingOrigin] = useState(false);

  const [waypoints, setWaypoints] = useState<WaypointInput[]>([]);
  const [pickMode, setPickMode] = useState<PickMode>('destination');
  const [editingFavorites, setEditingFavorites] = useState(false);
  const [favDraft, setFavDraft] = useState<FavoriteEditorDraft | null>(null);

  const [listeningVoice, setListeningVoice] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [favEtas, setFavEtas] = useState<Record<string, FavoriteEtaSnapshot>>(() =>
    loadFavoriteEtaCache(),
  );
  const [loadingFavEtas, setLoadingFavEtas] = useState(false);

  const homeWorkFavorites = useMemo(
    () =>
      favorites
        .filter(
          (f): f is FavoritePlace & { location: LatLng } =>
            (f.slot === 'home' || f.slot === 'work') &&
            isFavoriteRegistered(f) &&
            f.location !== null,
        )
        .slice(0, 2),
    [favorites],
  );
  const homeWorkSig = useMemo(
    () =>
      homeWorkFavorites
        .map((f) => `${f.slot}:${f.location.lat.toFixed(4)},${f.location.lng.toFixed(4)}`)
        .join('|'),
    [homeWorkFavorites],
  );
  const originGridKey = `${Math.round(origin.lat / 0.005)}:${Math.round(origin.lng / 0.005)}`;

  const refreshFavoriteEtas = useCallback(
    async (force = false) => {
      if (!health || homeWorkFavorites.length === 0) return;
      if (settings.mode === 'live' && !Object.values(health.providers).some(Boolean)) return;

      const cached = loadFavoriteEtaCache();
      const targets = homeWorkFavorites
        .map((fav) => ({
          fav,
          cacheKey: buildFavoriteEtaCacheKey(settings.mode, origin, fav.location),
        }))
        .filter((item) => force || !cached[item.cacheKey]);

      if (targets.length === 0) {
        setFavEtas(cached);
        return;
      }

      setLoadingFavEtas(true);
      try {
        const settled = await Promise.allSettled(
          targets.map(async ({ fav, cacheKey }) => {
            const res = await requestConsensus({
              apiBaseUrl: settings.apiBaseUrl,
              origin,
              destination: fav.location,
              preference: settings.preference,
              mode: settings.mode,
              tieBreakerPolicy: settings.tieBreakerPolicy,
              priorityOrder: settings.priorityOrder,
            });
            if (res.routes.length === 0) return null;
            const primary =
              res.routes.find((r) => r.provider === res.vote.winningProvider) ?? res.routes[0];
            return {
              cacheKey,
              snapshot: {
                durationSec: primary.summary.totalDurationSec,
                distanceM: primary.summary.totalDistanceM,
                status: res.vote.status,
                agreeingCount: res.vote.agreeingProviders.length,
                activeCount: res.routes.length,
                fetchedAt: Date.now(),
              } satisfies FavoriteEtaSnapshot,
            };
          }),
        );

        const nextCache: Record<string, FavoriteEtaSnapshot> = { ...cached };
        let updated = false;
        for (const outcome of settled) {
          if (outcome.status === 'fulfilled' && outcome.value) {
            nextCache[outcome.value.cacheKey] = outcome.value.snapshot;
            updated = true;
          }
        }
        if (updated) {
          saveFavoriteEtaCache(nextCache);
          setFavEtas(nextCache);
        }
      } finally {
        setLoadingFavEtas(false);
      }
    },
    [
      health,
      homeWorkFavorites,
      origin,
      settings.apiBaseUrl,
      settings.mode,
      settings.preference,
      settings.priorityOrder,
      settings.tieBreakerPolicy,
    ],
  );

  useEffect(() => {
    if (!health || !homeWorkSig) return;
    void refreshFavoriteEtas(false);
  }, [health, homeWorkSig, originGridKey, settings.mode, settings.preference, refreshFavoriteEtas]);

  const moveWaypoint = (idx: number, delta: -1 | 1) => {
    setWaypoints((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const locateCurrentOrigin = useCallback(async () => {
    setLocatingOrigin(true);
    try {
      const fix = await getCurrentPlatformPosition(7000);
      if (!fix) return;
      const pt: LatLng = { lat: fix.latitude, lng: fix.longitude };
      setOrigin(pt);
      setOriginFromGps(true);
      setOriginName('현재 위치');
      if (health) {
        const rev = await reverseGeocode({
          apiBaseUrl: settings.apiBaseUrl,
          point: pt,
          mode: settings.mode,
        }).catch(() => null);
        if (rev?.label) {
          setOriginName(rev.label);
        }
      }
    } finally {
      setLocatingOrigin(false);
    }
  }, [health, settings.apiBaseUrl, settings.mode]);

  const didAutoLocateRef = useRef(false);

  useEffect(() => {
    if (isNativeRuntime() && !didAutoLocateRef.current) {
      didAutoLocateRef.current = true;
      void locateCurrentOrigin();
    }
    return () => {
      stopVoiceRef.current?.();
    };
  }, [locateCurrentOrigin]);

  const [poiCacheHit, setPoiCacheHit] = useState(false);

  // Local immediate filter for autocomplete with choseong/whitespace/typo support (0 quota)
  const localMatches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    const seen = new Set<string>();
    const candidates: Array<{ id: string; name: string; address: string; location: LatLng; tag: string }> = [];
    for (const fav of favorites) {
      if (!isFavoriteRegistered(fav)) continue;
      const key = `${fav.name}:${fav.location.lat.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({
        id: `fav:${fav.label}`,
        name: `${fav.label} ${fav.name}`,
        address: fav.address,
        location: fav.location,
        tag: fav.label,
      });
    }
    for (const rec of recents) {
      const key = `${rec.name}:${rec.location.lat.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({
        id: `rec:${rec.id}`,
        name: rec.name,
        address: rec.address,
        location: rec.location,
        tag: '최근',
      });
    }
    return rankLocalPlaces(candidates, q)
      .slice(0, 4)
      .map((item) => ({
        ...item,
        name:
          item.tag !== '최근' && item.name.startsWith(`${item.tag} `)
            ? item.name.slice(item.tag.length + 1)
            : item.name,
      }));
  }, [query, favorites, recents]);

  // 350ms debounced remote autocomplete at >= 2 chars with 5-min local POI cache
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || !showAutocomplete) {
      setAutocompleteResults([]);
      setPoiCacheHit(false);
      return;
    }
    const cached = getCachedPoiSearch(settings.mode, trimmed, origin);
    if (cached) {
      setAutocompleteResults(cached.slice(0, 5));
      setPoiCacheHit(true);
      return;
    }
    setPoiCacheHit(false);
    let active = true;
    const timer = window.setTimeout(() => {
      searchPlaces({
        apiBaseUrl: settings.apiBaseUrl,
        query: trimmed,
        mode: settings.mode,
        near: origin,
      })
        .then((res) => {
          if (res.errors.length === 0 && res.places.length > 0) {
            saveCachedPoiSearch(settings.mode, trimmed, res.places, origin);
          }
          if (active) setAutocompleteResults(res.places.slice(0, 5));
        })
        .catch(() => {
          if (active) setAutocompleteResults([]);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, showAutocomplete, settings.apiBaseUrl, settings.mode, origin]);

  const executeSearch = async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setShowAutocomplete(false);
    setSearchAttempted(true);
    setSearchErrors([]);
    const cached = getCachedPoiSearch(settings.mode, trimmed, origin);
    if (cached) {
      setResults(cached);
      setPoiCacheHit(true);
      return;
    }
    setPoiCacheHit(false);
    setSearching(true);
    try {
      const res = await searchPlaces({
        apiBaseUrl: settings.apiBaseUrl,
        query: trimmed,
        mode: settings.mode,
        near: origin,
      });
      if (res.errors.length === 0 && res.places.length > 0) {
        saveCachedPoiSearch(settings.mode, trimmed, res.places, origin);
      }
      setResults(res.places);
      setSearchErrors(res.errors);
    } catch (err) {
      setResults([]);
      setSearchErrors([
        {
          provider: 'kakao',
          code: 'HTTP_ERROR',
          message: err instanceof Error ? err.message : '검색 요청 실패',
        },
      ]);
    } finally {
      setSearching(false);
    }
  };

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await executeSearch(query);
  };

  const handleVoiceSearchToggle = () => {
    if (listeningVoice) {
      stopVoiceRef.current?.();
      setListeningVoice(false);
      return;
    }
    setVoiceMessage(null);
    setListeningVoice(true);
    stopVoiceRef.current = startKoreanVoiceSearch({
      onResult: (transcript) => {
        setQuery(transcript);
        setVoiceMessage(`"${transcript}" 음성 인식됨`);
        void executeSearch(transcript);
      },
      onError: (msg) => {
        setVoiceMessage(msg);
        searchInputRef.current?.focus();
      },
      onEnd: () => {
        setListeningVoice(false);
      },
    });
  };

  const handlePickedPlace = (place: {
    name: string;
    address: string;
    location: LatLng;
    scenarioId?: string;
  }) => {
    setShowAutocomplete(false);
    if (pickMode === 'origin') {
      setOrigin(place.location);
      setOriginName(place.name);
      setOriginFromGps(false);
      setPickMode('destination');
      return;
    }
    if (pickMode === 'waypoint') {
      if (waypoints.length < 3) {
        setWaypoints((prev) => [...prev, { ...place.location, name: place.name }]);
      }
      setPickMode('destination');
      return;
    }
    onSelectDestination({
      name: place.name,
      address: place.address,
      location: place.location,
      origin,
      originName,
      waypoints,
      scenarioId: place.scenarioId,
    });
  };

  const openAddFavoriteForPlace = (place: { name: string; address: string; location: LatLng }) => {
    setFavDraft({
      mode: 'create',
      slot: 'custom',
      label: place.name.slice(0, 10),
      name: place.name,
      address: place.address,
      location: place.location,
    });
  };

  const handleSaveFavorite = (next: FavoritePlace, editIndex?: number) => {
    if (editIndex !== undefined && editIndex >= 0 && editIndex < favorites.length) {
      const existing = favorites[editIndex];
      const updated = favorites.map((f, i) =>
        i === editIndex ? { ...next, id: existing.id ?? next.id } : f,
      );
      onUpdateFavorites(updated);
    } else {
      onUpdateFavorites([...favorites, next]);
    }
    setFavDraft(null);
  };

  const handleResetSlot = (editIndex: number) => {
    const updated = favorites.map((f, i) =>
      i === editIndex ? { ...f, name: '', address: '', location: null } : f,
    );
    onUpdateFavorites(updated);
    setFavDraft(null);
  };

  const handleDeleteCustom = (editIndex: number) => {
    onUpdateFavorites(favorites.filter((_, i) => i !== editIndex));
    setFavDraft(null);
  };

  const serverConnected = health !== null;
  const liveKeyCount = health
    ? Object.values(health.providers).filter(Boolean).length
    : 0;

  const pickBannerKo =
    pickMode === 'origin'
      ? '출발지 변경 모드 — 검색 결과·즐겨찾기·지도 핀을 탭하면 출발지로 설정됩니다.'
      : pickMode === 'waypoint'
        ? `경유지 추가 모드 (${waypoints.length}/3) — 장소를 탭하면 경유지에 추가됩니다.`
        : null;

  return (
    <div className="screen-scroll">
      <div className="row-between">
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>
            NaviVote
          </h1>
          <div className="muted" style={{ fontSize: 12 }}>
            티맵 · 네이버 · 카카오 다음 회전 다수결 내비
          </div>
        </div>
        <button
          type="button"
          className={`pill ${
            settings.mode === 'mock'
              ? 'pill-majority'
              : !serverConnected
                ? checkingHealth
                  ? 'pill-tie'
                  : 'pill-error'
                : liveKeyCount > 0
                  ? 'pill-unanimous'
                  : 'pill-error'
          }`}
          style={{ cursor: 'pointer' }}
          onClick={() =>
            onUpdateSettings({ mode: settings.mode === 'mock' ? 'live' : 'mock' })
          }
        >
          {settings.mode === 'mock'
            ? '데모 모드'
            : !serverConnected
              ? checkingHealth
                ? '서버 연결 중…'
                : '서버 미연결'
              : liveKeyCount === 2
                ? '실시간 (2/3 · 2사)'
                : `실시간 (${liveKeyCount}/3 키)`}
        </button>
      </div>

      {/* Quick Safety Driving Mode Launch Card */}
      <div className="safety-launch-card">
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <div className="safety-launch-icon">
            <ShieldCheck size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800 }}>목적지 없이 안전운전</div>
            <div className="muted" style={{ fontSize: 11 }}>
              3D 벡터 지도 · 제한속도 · 단속 · 스쿨존 경고
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
            onClick={() => onStartSafetyDrive('gps', origin)}
          >
            안전운전
          </button>
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 32, padding: '0 9px', fontSize: 11.5 }}
            onClick={() => onStartSafetyDrive('sim', origin)}
          >
            모의
          </button>
        </div>
      </div>

      {!serverConnected && !checkingHealth && (
        <div className="alert-box stack" style={{ gap: 8 }}>
          <div>
            <strong>백엔드 API 서버에 연결할 수 없습니다.</strong> 설정에서 원격 HTTPS 백엔드 주소를
            입력하거나 네트워크 상태를 확인해 주세요.
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={onOpenSettings}>
              <Settings size={13} /> 설정에서 서버 연결
            </button>
            <button type="button" className="btn btn-sm" onClick={onRefreshHealth}>
              <RefreshCw size={13} /> 다시 연결
            </button>
          </div>
        </div>
      )}

      {serverConnected && settings.mode === 'live' && liveKeyCount === 0 && (
        <div className="alert-box">
          실시간 API 키가 아직 설정되지 않았습니다. 실시간 모드는 목 데이터를 대신 반환하지 않으며,
          <code>MISSING_KEY</code> 오류를 명시적으로 표시합니다. 키 없이 체험하려면 상단 배지를 눌러{' '}
          <strong>데모 모드</strong>로 전환하세요.
        </div>
      )}

      {routeError && <div className="alert-box">{routeError}</div>}

      {pickBannerKo && (
        <div className="alert-box alert-info row-between" style={{ fontSize: 12 }}>
          <span>{pickBannerKo}</span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
            onClick={() => setPickMode('destination')}
          >
            취소
          </button>
        </div>
      )}

      {/* 4 Route Preferences */}
      <div
        className="segmented"
        role="group"
        aria-label="경로 탐색 옵션"
        style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}
      >
        {ALL_PREFERENCES.map((pref) => (
          <button
            key={pref}
            type="button"
            className={settings.preference === pref ? 'active' : ''}
            style={{ fontSize: 12.5 }}
            onClick={() => onUpdateSettings({ preference: pref })}
          >
            {PREFERENCE_LABEL_KO[pref]}
          </button>
        ))}
      </div>

      {/* Search Bar with Voice Mic + Autocomplete */}
      <div style={{ position: 'relative' }}>
        <form onSubmit={runSearch} className="row">
          <div style={{ position: 'relative', flex: 1 }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              ref={searchInputRef}
              className="input-field"
              style={{ paddingLeft: 38, paddingRight: 42 }}
              placeholder={
                pickMode === 'origin'
                  ? '출발지 검색…'
                  : pickMode === 'waypoint'
                    ? '경유지 검색…'
                    : '목적지 검색 (판교역, 잠실역 등)'
              }
              value={query}
              onFocus={() => setShowAutocomplete(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowAutocomplete(true);
              }}
            />
            <button
              type="button"
              className={`voice-mic-btn ${listeningVoice ? 'listening' : ''}`}
              onClick={handleVoiceSearchToggle}
              aria-label={listeningVoice ? '음성 검색 중지' : '한국어 음성 검색'}
              title={isVoiceSearchSupported() ? '한국어 음성 검색' : '음성 검색 (미지원 시 안내)'}
            >
              {listeningVoice ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          </div>
          <button type="submit" className="btn btn-primary" disabled={searching || loadingRoute}>
            {searching ? '검색 중' : '검색'}
          </button>
        </form>

        {voiceMessage && (
          <div className="muted" style={{ fontSize: 11.5, marginTop: 4, paddingLeft: 4 }}>
            {voiceMessage}
          </div>
        )}

        {showAutocomplete && (localMatches.length > 0 || autocompleteResults.length > 0) && (
          <div className="autocomplete-dropdown">
            {poiCacheHit && autocompleteResults.length > 0 && (
              <div className="muted" style={{ fontSize: 10.5, padding: '4px 10px 0' }}>
                캐시됨 (5분 · 무료 쿼터 절약)
              </div>
            )}
            {localMatches.map((m) => (
              <button
                key={m.id}
                type="button"
                className="autocomplete-item"
                onClick={() => handlePickedPlace(m)}
              >
                <span className="pill" style={{ fontSize: 10, padding: '1px 6px' }}>{m.tag}</span>
                <span style={{ flex: 1, textAlign: 'left', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.name}
                </span>
              </button>
            ))}
            {autocompleteResults.map((p) => (
              <button
                key={`ac:${p.id}`}
                type="button"
                className="autocomplete-item"
                onClick={() =>
                  handlePickedPlace({
                    name: p.name,
                    address: p.roadAddress || p.address,
                    location: p.location,
                  })
                }
              >
                <Search size={12} color="#94a3b8" />
                <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </div>
                  <div className="muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.roadAddress || p.address}
                  </div>
                </div>
                {p.distanceM !== undefined && (
                  <span className="muted tabular" style={{ fontSize: 11 }}>
                    {formatDistanceKo(p.distanceM)}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Origin + Waypoints Bar */}
      <div className="card stack" style={{ padding: '10px 12px', gap: 8 }}>
        <div className="row-between" style={{ fontSize: 12 }}>
          <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            출발: <strong style={{ color: 'var(--text-primary)' }}>{originName}</strong>
            {originFromGps ? ' (GPS)' : ''}
          </span>
          <div className="row" style={{ gap: 5, flexShrink: 0 }}>
            <button
              type="button"
              className={`btn btn-sm ${pickMode === 'origin' ? 'btn-primary' : ''}`}
              style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
              onClick={() => setPickMode(pickMode === 'origin' ? 'destination' : 'origin')}
            >
              변경
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={locatingOrigin}
              onClick={() => void locateCurrentOrigin()}
              style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
            >
              <LocateFixed size={11} /> {locatingOrigin ? '측위…' : '내 위치'}
            </button>
          </div>
        </div>

        <div className="row-between" style={{ fontSize: 12 }}>
          <span className="muted">경유지 ({waypoints.length}/3)</span>
          <button
            type="button"
            className={`btn btn-sm ${pickMode === 'waypoint' ? 'btn-primary' : ''}`}
            disabled={waypoints.length >= 3 && pickMode !== 'waypoint'}
            style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
            onClick={() => setPickMode(pickMode === 'waypoint' ? 'destination' : 'waypoint')}
          >
            <Plus size={11} /> 경유지 추가
          </button>
        </div>

        {waypoints.length > 0 && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {waypoints.map((wp, idx) => (
              <span key={`${wp.lat}-${wp.lng}-${idx}`} className="pill" style={{ gap: 5, padding: '4px 8px' }}>
                <strong style={{ color: '#818cf8' }}>{idx + 1}</strong>
                <span>{wp.name || `${wp.lat.toFixed(3)},${wp.lng.toFixed(3)}`}</span>
                {waypoints.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        opacity: idx === 0 ? 0.35 : 0.9,
                        display: 'flex',
                      }}
                      aria-label={`경유지 ${idx + 1} 앞으로 이동`}
                      onClick={() => moveWaypoint(idx, -1)}
                    >
                      <ArrowLeft size={11} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === waypoints.length - 1}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        cursor: idx === waypoints.length - 1 ? 'default' : 'pointer',
                        opacity: idx === waypoints.length - 1 ? 0.35 : 0.9,
                        display: 'flex',
                      }}
                      aria-label={`경유지 ${idx + 1} 뒤로 이동`}
                      onClick={() => moveWaypoint(idx, 1)}
                    >
                      <ArrowRight size={11} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex' }}
                  aria-label={`경유지 ${idx + 1} 삭제`}
                  onClick={() => setWaypoints((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {searchErrors.length > 0 && (
        <div className="alert-box">
          {searchErrors.map((err, i) => (
            <div key={`${err.provider}-${i}`}>
              <strong>{PROVIDER_LABEL_KO[err.provider]}</strong> ({err.code}): {err.message}
            </div>
          ))}
        </div>
      )}

      {searchAttempted && (
        <div className="stack">
          <p className="section-label">검색 결과 ({results.length}건)</p>
          {results.length === 0 ? (
            <div className="card muted" style={{ fontSize: 13 }}>
              일치하는 장소가 없습니다.
            </div>
          ) : (
            results.map((place) => (
              <div
                key={place.id}
                className="card row-between"
                style={{ gap: 8, padding: '10px 12px' }}
              >
                <button
                  type="button"
                  disabled={loadingRoute}
                  onClick={() =>
                    handlePickedPlace({
                      name: place.name,
                      address: place.roadAddress || place.address,
                      location: place.location,
                    })
                  }
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{place.name}</div>
                  <div
                    className="muted"
                    style={{
                      fontSize: 11.5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {place.roadAddress || place.address}
                    {place.distanceM !== undefined ? ` · ${formatDistanceKo(place.distanceM)}` : ''}
                  </div>
                </button>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  {waypoints.length < 3 && pickMode === 'destination' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 30, padding: '0 7px', fontSize: 11 }}
                      title="경유지 추가"
                      onClick={() =>
                        setWaypoints((prev) => [
                          ...prev,
                          { ...place.location, name: place.name },
                        ])
                      }
                    >
                      +경유
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ minHeight: 30, padding: '0 7px' }}
                    aria-label={`${place.name} 즐겨찾기 저장`}
                    title="즐겨찾기 저장"
                    onClick={() =>
                      openAddFavoriteForPlace({
                        name: place.name,
                        address: place.roadAddress || place.address,
                        location: place.location,
                      })
                    }
                  >
                    <Star size={13} color="#fbbf24" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Editable Favorites */}
      <div>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <p className="section-label" style={{ margin: 0 }}>자주 가는 곳</p>
          <div className="row" style={{ gap: 5 }}>
            {homeWorkFavorites.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={loadingFavEtas}
                style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
                title="집/회사 예상 소요시간 새로고침 (5분 캐시)"
                onClick={() => void refreshFavoriteEtas(true)}
              >
                <RefreshCw size={11} className={loadingFavEtas ? 'spin' : undefined} /> ETA
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              style={{ minHeight: 26, padding: '0 9px', fontSize: 11 }}
              onClick={() =>
                setFavDraft({
                  mode: 'create',
                  slot: 'custom',
                  label: '',
                  name: '',
                  address: '',
                  location: null,
                })
              }
            >
              <Plus size={11} /> 추가
            </button>
            <button
              type="button"
              className={`btn btn-sm ${editingFavorites ? 'btn-primary' : ''}`}
              style={{ minHeight: 26, padding: '0 9px', fontSize: 11 }}
              onClick={() => setEditingFavorites((v) => !v)}
            >
              <Edit3 size={11} /> {editingFavorites ? '완료' : '편집'}
            </button>
          </div>
        </div>

        <div className="favorites-grid">
          {favorites.map((fav, idx) => {
            const registered = isFavoriteRegistered(fav);
            const isHomeOrWork = fav.slot === 'home' || fav.slot === 'work';
            const favEta =
              registered && isHomeOrWork
                ? favEtas[buildFavoriteEtaCacheKey(settings.mode, origin, fav.location)]
                : undefined;
            return (
              <div key={fav.id ?? `${fav.slot}-${idx}`} className="favorite-item-wrap">
                <button
                  type="button"
                  className={`btn ${!registered ? 'favorite-card-unset' : ''}`}
                  style={{
                    width: '100%',
                    justifyContent: 'flex-start',
                    paddingRight: editingFavorites && fav.slot === 'custom' ? 46 : 12,
                  }}
                  disabled={loadingRoute}
                  onClick={() => {
                    if (editingFavorites || !registered) {
                      setFavDraft({
                        mode: 'edit',
                        editIndex: idx,
                        slot: fav.slot,
                        label: fav.label,
                        name: fav.name,
                        address: fav.address,
                        location: fav.location,
                      });
                    } else {
                      handlePickedPlace({
                        name: fav.name,
                        address: fav.address,
                        location: fav.location,
                      });
                    }
                  }}
                >
                  {fav.slot === 'home' ? (
                    <Home size={16} color={registered ? undefined : '#60a5fa'} />
                  ) : fav.slot === 'work' ? (
                    <Briefcase size={16} color={registered ? undefined : '#60a5fa'} />
                  ) : (
                    <Star size={16} color="#fbbf24" />
                  )}
                  <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
                    <span style={{ fontSize: 13 }}>{fav.label}</span>
                    <span
                      className="muted"
                      style={{
                        fontSize: 11,
                        fontWeight: 500,
                        color: !registered ? '#93c5fd' : undefined,
                        maxWidth: 112,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {editingFavorites
                        ? registered
                          ? '탭해 수정·초기화'
                          : '+ 탭하여 등록'
                        : registered
                          ? fav.name
                          : '+ 탭하여 등록'}
                    </span>
                    {!editingFavorites && favEta && (
                      <span className="fav-eta-pill tabular">
                        {formatDurationKo(favEta.durationSec)} · {formatArrivalClockKo(favEta.durationSec)}
                      </span>
                    )}
                  </span>
                </button>
                {editingFavorites && fav.slot === 'custom' && (
                  <button
                    type="button"
                    className="fav-delete-btn"
                    aria-label={`${fav.label} 삭제`}
                    onClick={() => onUpdateFavorites(favorites.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Destinations with individual delete */}
      {recents.length > 0 && (
        <div className="stack">
          <div className="row-between">
            <p className="section-label" style={{ margin: 0 }}>최근 목적지</p>
            <button
              type="button"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                fontSize: 11,
                cursor: 'pointer',
              }}
              onClick={onClearRecents}
            >
              전체 삭제
            </button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {recents.slice(0, 6).map((rec) => (
              <span key={rec.id} className="pill" style={{ padding: '4px 8px 4px 10px', gap: 6 }}>
                <button
                  type="button"
                  disabled={loadingRoute}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                  onClick={() =>
                    handlePickedPlace({
                      name: rec.name,
                      address: rec.address,
                      location: rec.location,
                    })
                  }
                >
                  <Clock size={12} /> {rec.name}
                </button>
                <button
                  type="button"
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', color: 'var(--text-muted)' }}
                  aria-label={`${rec.name} 최근 기록 삭제`}
                  onClick={() => onRemoveRecent(rec.id)}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {settings.mode === 'mock' && health?.scenarios && health.scenarios.length > 0 && (
        <div className="stack">
          <p className="section-label">
            <Sparkles size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            데모 시나리오 바로 실행
          </p>
          {health.scenarios.map((sc: ScenarioSummary) => (
            <button
              key={sc.id}
              type="button"
              className="card-elevated"
              disabled={loadingRoute}
              onClick={() =>
                onSelectDestination({
                  name: sc.destinationName,
                  address: sc.subtitle,
                  location: sc.destination,
                  origin: sc.origin,
                  originName: sc.originName,
                  waypoints,
                  scenarioId: sc.id,
                })
              }
              style={{ textAlign: 'left', cursor: 'pointer' }}
            >
              <div className="row-between" style={{ marginBottom: 4 }}>
                <strong style={{ fontSize: 15 }}>{sc.title}</strong>
                <span className="pill pill-majority">{sc.badge}</span>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {sc.subtitle}
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="stack">
        <p className="section-label">
          <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          3D 벡터 지도 핀으로 위치 선택
        </p>
        <MapCanvas
          routes={EMPTY_ROUTES}
          origin={origin}
          destination={pinned}
          waypoints={waypoints}
          pinDropEnabled
          onPinDrop={(pt) => setPinned(pt)}
          theme={
            settings.themeMode === 'day'
              ? 'day'
              : settings.themeMode === 'night'
                ? 'night'
                : resolveAutoDayNight(origin.lat, origin.lng, new Date(), false)
          }
          height={210}
        />
        {pinned && (
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              disabled={loadingRoute}
              onClick={() =>
                handlePickedPlace({
                  name: `지도 핀 (${pinned.lat.toFixed(4)}, ${pinned.lng.toFixed(4)})`,
                  address: '사용자 지정 좌표',
                  location: pinned,
                })
              }
            >
              <Navigation size={15} />
              {pickMode === 'origin'
                ? '핀을 출발지로 설정'
                : pickMode === 'waypoint'
                  ? '핀을 경유지로 추가'
                  : '선택한 핀으로 다수결 비교'}
            </button>
            <button
              type="button"
              className="btn"
              title="핀을 즐겨찾기에 저장"
              onClick={() =>
                openAddFavoriteForPlace({
                  name: `지도 핀 (${pinned.lat.toFixed(4)}, ${pinned.lng.toFixed(4)})`,
                  address: '사용자 지정 좌표',
                  location: pinned,
                })
              }
            >
              <Star size={16} color="#fbbf24" />
            </button>
          </div>
        )}
      </div>

      <div className="muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 4 }}>
        기본 우선순위: {DEFAULT_PRIORITY_ORDER.map((p) => PROVIDER_LABEL_KO[p]).join(' > ')}
      </div>

      <FavoriteEditorModal
        draft={favDraft}
        apiBaseUrl={settings.apiBaseUrl}
        apiMode={settings.mode}
        near={origin}
        onSave={handleSaveFavorite}
        onResetSlot={handleResetSlot}
        onDeleteCustom={handleDeleteCustom}
        onClose={() => setFavDraft(null)}
      />
    </div>
  );
}
