import { DEFAULT_PRIORITY_ORDER } from '@navivote/consensus';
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
    slot: 'home',
    label: '집',
    name: '판교역 신분당선',
    address: '경기 성남시 분당구 판교역로 160',
    location: { lat: 37.39476, lng: 127.11121 },
  },
  {
    slot: 'work',
    label: '회사',
    name: '여의도 IFC몰',
    address: '서울 영등포구 국제금융로 10',
    location: { lat: 37.52516, lng: 126.9255 },
  },
];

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
  const saved = safeRead<FavoritePlace[]>(KEYS.favorites, DEFAULT_FAVORITES);
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_FAVORITES;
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
