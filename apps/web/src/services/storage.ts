import { DEFAULT_PRIORITY_ORDER, type LatLng } from '@navivote/consensus';
import type { AppSettings, DiagChecklist, FavoritePlace, RecentPlace, VoteLogEntry } from '../types/app';

const KEYS = {
  settings: 'navivote:settings:v1',
  favorites: 'navivote:favorites:v1',
  recents: 'navivote:recents:v1',
  voteLog: 'navivote:vote-log:v1',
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
  mode: 'mock',
  preference: 'RECOMMENDED',
  tieBreakerPolicy: 'FASTEST_ETA',
  priorityOrder: [...DEFAULT_PRIORITY_ORDER],
  ttsEnabled: true,
  soundEffectsEnabled: true,
  themeMode: 'auto',
  apiBaseUrl: '',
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
