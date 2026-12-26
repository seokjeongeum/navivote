import { DEFAULT_PRIORITY_ORDER, type LatLng } from '@navivote/consensus';
import { DEFAULT_FUEL_CONFIG } from './tripCost';
import type {
  ApiMode,
  AppSettings,
  DiagChecklist,
  DriveHistoryEntry,
  FavoriteEtaSnapshot,
  FavoritePlace,
  RecentPlace,
  TripPlan,
  VoteLogEntry,
} from '../types/app';

const KEYS = {
  settings: 'navivote:settings:v1',
  favorites: 'navivote:favorites:v1',
  recents: 'navivote:recents:v1',
  voteLog: 'navivote:vote-log:v1',
  driveHistory: 'navivote:drive-history:v1',
  favoriteEtaCache: 'navivote:fav-eta-cache:v1',
  lastActiveTrip: 'navivote:last-trip:v1',
  diagChecklist: 'navivote:diag-checklist:v1',
} as const;

export const DEFAULT_DIAG_CHECKLIST: DiagChecklist = {
  tmapLive: false,
  naverLive: false,
  kakaoLive: false,
  tmapLink: false,
  naverLink: false,
  kakaoLink: false,
  ttsUnlock: false,
  gpsWatch: false,
  wakeLock: false,
};

export const DEFAULT_SETTINGS: AppSettings = {
  mode: 'live',
  preference: 'RECOMMENDED',
  tieBreakerPolicy: 'FASTEST_ETA',
  priorityOrder: [...DEFAULT_PRIORITY_ORDER],
  ttsEnabled: true,
  soundEffectsEnabled: true,
  themeMode: 'auto',
  apiBaseUrl: '',
  fuelConfig: { ...DEFAULT_FUEL_CONFIG },
};

export const DEFAULT_FAVORITES: FavoritePlace[] = [
  {
    id: 'slot:home',
    slot: 'home',
    label: '집',
    name: '',
    address: '',
    location: null,
  },
  {
    id: 'slot:work',
    slot: 'work',
    label: '회사',
    name: '',
    address: '',
    location: null,
  },
];

export function isFavoriteRegistered(
  fav: FavoritePlace,
): fav is FavoritePlace & { location: LatLng } {
  return (
    fav.location !== null &&
    typeof fav.location.lat === 'number' &&
    typeof fav.location.lng === 'number' &&
    Number.isFinite(fav.location.lat) &&
    Number.isFinite(fav.location.lng) &&
    fav.name.trim().length > 0
  );
}

function isLegacyHardcodedFavorite(fav: FavoritePlace): boolean {
  if (!fav.location) return false;
  if (
    fav.slot === 'home' &&
    fav.name === '판교역 신분당선' &&
    Math.abs(fav.location.lat - 37.39476) < 0.0002 &&
    Math.abs(fav.location.lng - 127.11121) < 0.0002
  ) {
    return true;
  }
  if (
    fav.slot === 'work' &&
    fav.name === '여의도 IFC몰' &&
    Math.abs(fav.location.lat - 37.52516) < 0.0002 &&
    Math.abs(fav.location.lng - 126.9255) < 0.0002
  ) {
    return true;
  }
  return false;
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function hasSavedSettings(): boolean {
  try {
    return window.localStorage.getItem(KEYS.settings) !== null;
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  const saved = safeRead<Partial<AppSettings>>(KEYS.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    priorityOrder:
      Array.isArray(saved.priorityOrder) && saved.priorityOrder.length === 3
        ? saved.priorityOrder
        : [...DEFAULT_PRIORITY_ORDER],
    fuelConfig: {
      ...DEFAULT_FUEL_CONFIG,
      ...(saved.fuelConfig ?? {}),
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  safeWrite(KEYS.settings, settings);
}

export function loadFavorites(): FavoritePlace[] {
  const saved = safeRead<FavoritePlace[] | null>(KEYS.favorites, null);
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_FAVORITES.map((f) => ({ ...f }));
  }

  let migrated = false;
  let home: FavoritePlace = { ...DEFAULT_FAVORITES[0] };
  let work: FavoritePlace = { ...DEFAULT_FAVORITES[1] };
  const customs: FavoritePlace[] = [];

  for (const item of saved) {
    if (!item || typeof item !== 'object') continue;
    if (isLegacyHardcodedFavorite(item)) {
      migrated = true;
      continue;
    }
    if (item.slot === 'home') {
      home = { ...item, id: item.id ?? 'slot:home', slot: 'home', label: item.label || '집' };
    } else if (item.slot === 'work') {
      work = { ...item, id: item.id ?? 'slot:work', slot: 'work', label: item.label || '회사' };
    } else if (isFavoriteRegistered(item)) {
      customs.push({
        ...item,
        id: item.id ?? `custom:${item.name}:${item.location.lat.toFixed(4)}`,
        slot: 'custom',
      });
    }
  }

  const normalized = [home, work, ...customs];
  if (migrated) {
    safeWrite(KEYS.favorites, normalized);
  }
  return normalized;
}

export function saveFavorites(favorites: FavoritePlace[]): void {
  safeWrite(KEYS.favorites, favorites);
}

export function loadRecents(): RecentPlace[] {
  const saved = safeRead<RecentPlace[]>(KEYS.recents, []);
  return Array.isArray(saved) ? saved : [];
}

export function pushRecent(place: Omit<RecentPlace, 'visitedAt'>): RecentPlace[] {
  const existing = loadRecents().filter((r) => r.id !== place.id && r.name !== place.name);
  const next = [{ ...place, visitedAt: Date.now() }, ...existing].slice(0, 10);
  safeWrite(KEYS.recents, next);
  return next;
}

export function removeRecent(id: string): RecentPlace[] {
  const next = loadRecents().filter((r) => r.id !== id);
  safeWrite(KEYS.recents, next);
  return next;
}

export function clearRecents(): RecentPlace[] {
  safeWrite(KEYS.recents, []);
  return [];
}

export function loadVoteLog(): VoteLogEntry[] {
  const saved = safeRead<VoteLogEntry[]>(KEYS.voteLog, []);
  return Array.isArray(saved) ? saved : [];
}

export function appendVoteLog(entry: VoteLogEntry): VoteLogEntry[] {
  const next = [entry, ...loadVoteLog()].slice(0, 500);
  safeWrite(KEYS.voteLog, next);
  return next;
}

export function clearVoteLog(): VoteLogEntry[] {
  safeWrite(KEYS.voteLog, []);
  return [];
}

export function downloadVoteLogJson(entries: VoteLogEntry[]): void {
  const blob = new Blob([JSON.stringify(entries, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `navivote-log-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function loadDiagChecklist(): DiagChecklist {
  const saved = safeRead<Partial<DiagChecklist>>(KEYS.diagChecklist, {});
  return { ...DEFAULT_DIAG_CHECKLIST, ...saved };
}

export function saveDiagChecklist(checklist: DiagChecklist): void {
  safeWrite(KEYS.diagChecklist, checklist);
}

export function loadDriveHistory(): DriveHistoryEntry[] {
  const saved = safeRead<DriveHistoryEntry[]>(KEYS.driveHistory, []);
  return Array.isArray(saved) ? saved : [];
}

export function appendDriveHistory(entry: DriveHistoryEntry): DriveHistoryEntry[] {
  const next = [entry, ...loadDriveHistory()].slice(0, 50);
  safeWrite(KEYS.driveHistory, next);
  return next;
}

export function clearDriveHistory(): DriveHistoryEntry[] {
  safeWrite(KEYS.driveHistory, []);
  return [];
}

export function downloadDriveHistoryJson(entries: DriveHistoryEntry[]): void {
  const blob = new Blob([JSON.stringify(entries, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `navivote-drives-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, rows: Array<Array<string | number | boolean | null | undefined>>): void {
  // Include UTF-8 BOM so Windows Excel renders Korean text without mojibake
  const csv = '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDriveHistoryCsv(entries: DriveHistoryEntry[]): void {
  const header = [
    '종료시각',
    '모드',
    '주행방식',
    '출발지',
    '목적지',
    '거리(m)',
    '소요시간(초)',
    '도착여부',
    '총투표',
    '만장일치',
    '다수결',
    '동률',
    '티맵채택',
    '네이버채택',
    '카카오채택',
  ];
  const rows = entries.map((d) => [
    new Date(d.endedAt).toISOString(),
    d.mode,
    d.driveMode,
    d.originName,
    d.destinationName,
    d.distanceM,
    d.elapsedSec,
    d.arrived ? 'Y' : 'N',
    d.voteCounts.total,
    d.voteCounts.unanimous,
    d.voteCounts.majority,
    d.voteCounts.tie,
    d.providerWinCounts?.tmap ?? 0,
    d.providerWinCounts?.naver ?? 0,
    d.providerWinCounts?.kakao ?? 0,
  ]);
  triggerCsvDownload(`navivote-drives-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
}

export function downloadVoteLogCsv(entries: VoteLogEntry[]): void {
  const header = [
    '시각',
    '트리거',
    '상태',
    '동률해소',
    '채택공급자',
    '도로명',
    '회전',
    '남은거리(m)',
    '요약',
    '미연결',
  ];
  const rows = entries.map((e) => [
    new Date(e.timestamp).toISOString(),
    e.trigger,
    e.status,
    e.tieBreakReason,
    e.winningProvider ?? '',
    e.roadName,
    e.maneuver,
    e.distanceToTurnM,
    e.summaryKo,
    e.offlineProviders.join('|'),
  ]);
  triggerCsvDownload(`navivote-votes-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
}

export const FAVORITE_ETA_CACHE_TTL_MS = 5 * 60_000;

export function buildFavoriteEtaCacheKey(
  mode: ApiMode,
  origin: LatLng,
  destination: LatLng,
): string {
  // Quantize origin to ~500m grid (0.005 deg) so slight GPS drift reuses 5-minute ETA cache
  const oLat = (Math.round(origin.lat / 0.005) * 0.005).toFixed(3);
  const oLng = (Math.round(origin.lng / 0.005) * 0.005).toFixed(3);
  const dLat = destination.lat.toFixed(4);
  const dLng = destination.lng.toFixed(4);
  return `${mode}:${oLat},${oLng}->${dLat},${dLng}`;
}

export function loadFavoriteEtaCache(
  nowMs = Date.now(),
): Record<string, FavoriteEtaSnapshot> {
  const raw = safeRead<Record<string, FavoriteEtaSnapshot>>(KEYS.favoriteEtaCache, {});
  const valid: Record<string, FavoriteEtaSnapshot> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v.fetchedAt === 'number' && nowMs - v.fetchedAt < FAVORITE_ETA_CACHE_TTL_MS) {
      valid[k] = v;
    }
  }
  return valid;
}

export function saveFavoriteEtaCache(
  entries: Record<string, FavoriteEtaSnapshot>,
  nowMs = Date.now(),
): void {
  const pruned: Record<string, FavoriteEtaSnapshot> = {};
  const list = Object.entries(entries)
    .filter(([, v]) => v && nowMs - v.fetchedAt < FAVORITE_ETA_CACHE_TTL_MS)
    .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
    .slice(0, 12);
  for (const [k, v] of list) {
    pruned[k] = v;
  }
  safeWrite(KEYS.favoriteEtaCache, pruned);
}

export function saveLastActiveTrip(trip: TripPlan): void {
  safeWrite(KEYS.lastActiveTrip, trip);
}

export function loadLastActiveTrip(): TripPlan | null {
  const saved = safeRead<TripPlan | null>(KEYS.lastActiveTrip, null);
  if (!saved || !saved.consensus || !saved.origin || !saved.destination) return null;
  return saved;
}

export function clearLastActiveTrip(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEYS.lastActiveTrip);
  } catch {
    // Ignore storage error
  }
}
