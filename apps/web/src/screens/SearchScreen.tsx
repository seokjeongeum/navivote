import {
  DEFAULT_PRIORITY_ORDER,
  PROVIDER_LABEL_KO,
  type LatLng,
  type PlaceCandidate,
  type ProviderError,
  type RoutePreference,
} from '@navivote/consensus';
import { Briefcase, Clock, Home, MapPin, Navigation, Search, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { MapCanvas } from '../components/MapCanvas';
import { searchPlaces } from '../services/apiClient';
import { formatDistanceKo, PREFERENCE_LABEL_KO } from '../services/format';
import type {
  AppSettings,
  FavoritePlace,
  HealthResponse,
  RecentPlace,
  ScenarioSummary,
} from '../types/app';

interface SearchScreenProps {
  settings: AppSettings;
  health: HealthResponse | null;
  favorites: FavoritePlace[];
  recents: RecentPlace[];
  loadingRoute: boolean;
  routeError: string | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSelectDestination: (dest: {
    name: string;
    address: string;
    location: LatLng;
    origin?: LatLng;
    originName?: string;
    scenarioId?: string;
  }) => void;
}

const DEFAULT_ORIGIN: LatLng = { lat: 37.49795, lng: 127.02763 }; // 강남역 기본 출발지

export function SearchScreen({
  settings,
  health,
  favorites,
  recents,
  loadingRoute,
  routeError,
  onUpdateSettings,
  onSelectDestination,
}: SearchScreenProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceCandidate[]>([]);
  const [searchErrors, setSearchErrors] = useState<ProviderError[]>([]);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [pinned, setPinned] = useState<LatLng | null>(null);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearching(true);
    setSearchAttempted(true);
    setSearchErrors([]);
    try {
      const res = await searchPlaces({
        apiBaseUrl: settings.apiBaseUrl,
        query: trimmed,
        mode: settings.mode,
        near: DEFAULT_ORIGIN,
      });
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

  const liveKeyCount = health
    ? Object.values(health.providers).filter(Boolean).length
    : 0;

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
          className={`pill ${settings.mode === 'mock' ? 'pill-majority' : liveKeyCount > 0 ? 'pill-unanimous' : 'pill-error'}`}
          style={{ cursor: 'pointer' }}
          onClick={() =>
            onUpdateSettings({ mode: settings.mode === 'mock' ? 'live' : 'mock' })
          }
        >
          {settings.mode === 'mock'
            ? '데모 모드'
            : liveKeyCount === 2
              ? '실시간 (2/3 · 2사)'
              : `실시간 (${liveKeyCount}/3 키)`}
        </button>
      </div>

      {settings.mode === 'live' && liveKeyCount === 0 && (
        <div className="alert-box">
          실시간 API 키가 아직 설정되지 않았습니다. 실시간 모드는 목 데이터를 대신 반환하지 않으며,
          <code>MISSING_KEY</code> 오류를 명시적으로 표시합니다. 키 없이 체험하려면 상단 배지를 눌러{' '}
          <strong>데모 모드</strong>로 전환하세요.
        </div>
      )}

      {routeError && <div className="alert-box">{routeError}</div>}

      <div className="segmented" role="group" aria-label="경로 탐색 옵션">
        {(['RECOMMENDED', 'FASTEST', 'TOLL_FREE'] as RoutePreference[]).map((pref) => (
          <button
            key={pref}
            type="button"
            className={settings.preference === pref ? 'active' : ''}
            onClick={() => onUpdateSettings({ preference: pref })}
          >
            {PREFERENCE_LABEL_KO[pref]}
          </button>
        ))}
      </div>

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
            className="input-field"
            style={{ paddingLeft: 38 }}
            placeholder="목적지 검색 (예: 판교역, 잠실역, 인천공항)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={searching || loadingRoute}>
          {searching ? '검색 중' : '검색'}
        </button>
      </form>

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
              <button
                key={place.id}
                type="button"
                className="card"
                disabled={loadingRoute}
                onClick={() =>
                  onSelectDestination({
                    name: place.name,
                    address: place.roadAddress || place.address,
                    location: place.location,
                    origin: DEFAULT_ORIGIN,
                    originName: '강남역',
                  })
                }
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{place.name}</div>
                  <div
                    className="muted"
                    style={{
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {place.roadAddress || place.address}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  {place.distanceM !== undefined && (
                    <div className="tabular" style={{ fontSize: 12, fontWeight: 700, color: '#93c5fd' }}>
                      {formatDistanceKo(place.distanceM)}
                    </div>
                  )}
                  <div className="muted" style={{ fontSize: 10 }}>
                    {place.source === 'mock' ? '데모 POI' : place.source.toUpperCase()}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      <div>
        <p className="section-label">자주 가는 곳</p>
        <div className="row">
          {favorites.map((fav) => (
            <button
              key={fav.slot}
              type="button"
              className="btn"
              style={{ flex: 1, justifyContent: 'flex-start' }}
              disabled={loadingRoute}
              onClick={() =>
                onSelectDestination({
                  name: fav.name,
                  address: fav.address,
                  location: fav.location,
                  origin: DEFAULT_ORIGIN,
                  originName: '강남역',
                })
              }
            >
              {fav.slot === 'home' ? <Home size={16} /> : <Briefcase size={16} />}
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                <span style={{ fontSize: 13 }}>{fav.label}</span>
                <span className="muted" style={{ fontSize: 11, fontWeight: 500 }}>
                  {fav.name}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {recents.length > 0 && (
        <div className="stack">
          <p className="section-label">최근 목적지</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {recents.slice(0, 5).map((rec) => (
              <button
                key={rec.id}
                type="button"
                className="pill"
                style={{ cursor: 'pointer', padding: '7px 12px' }}
                disabled={loadingRoute}
                onClick={() =>
                  onSelectDestination({
                    name: rec.name,
                    address: rec.address,
                    location: rec.location,
                    origin: DEFAULT_ORIGIN,
                    originName: '강남역',
                  })
                }
              >
                <Clock size={12} /> {rec.name}
              </button>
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
          지도 핀으로 목적지 선택
        </p>
        <MapCanvas
          routes={[]}
          origin={DEFAULT_ORIGIN}
          destination={pinned}
          pinDropEnabled
          onPinDrop={(pt) => setPinned(pt)}
          height={210}
        />
        {pinned && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={loadingRoute}
            onClick={() =>
              onSelectDestination({
                name: `지도 핀 (${pinned.lat.toFixed(4)}, ${pinned.lng.toFixed(4)})`,
                address: '사용자 지정 좌표',
                location: pinned,
                origin: DEFAULT_ORIGIN,
                originName: '강남역',
              })
            }
          >
            <Navigation size={16} /> 선택한 핀으로 다수결 경로 비교
          </button>
        )}
      </div>

      <div className="muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 4 }}>
        기본 우선순위: {DEFAULT_PRIORITY_ORDER.map((p) => PROVIDER_LABEL_KO[p]).join(' > ')}
      </div>
    </div>
  );
}
