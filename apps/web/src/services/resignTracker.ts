import { getAppBuildInfo } from './versionCheck';

const RESIGN_KEY = 'navivote:resign-tracker:v1';
const DAY_MS = 24 * 60 * 60 * 1000;
export const FREE_APPLE_SIGN_DAYS = 7;

export type ResignLevel = 'ok' | 'warn_d5' | 'urgent_d6' | 'expired';

export interface ResignRecord {
  signedAtMs: number;
  version: string;
  buildSha: string;
}

export interface ResignStatus {
  signedAtMs: number;
  version: string;
  daysElapsed: number;
  daysRemaining: number;
  level: ResignLevel;
  badgeTextKo: string;
}

function readRecord(): ResignRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RESIGN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResignRecord>;
    if (typeof parsed.signedAtMs !== 'number' || !Number.isFinite(parsed.signedAtMs)) {
      return null;
    }
    return {
      signedAtMs: parsed.signedAtMs,
      version: typeof parsed.version === 'string' ? parsed.version : '1.0.0-web',
      buildSha: typeof parsed.buildSha === 'string' ? parsed.buildSha : '',
    };
  } catch {
    return null;
  }
}

function writeRecord(record: ResignRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESIGN_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota
  }
}

/**
 * Tracks the 7-day free Apple ID sideloading expiration window.
 * Auto-resets signedAtMs whenever the installed build version or SHA changes.
 */
export function getResignStatus(nowMs = Date.now()): ResignStatus {
  const info = getAppBuildInfo();
  let rec = readRecord();
  if (!rec || rec.version !== info.version || (info.sha && rec.buildSha !== info.sha)) {
    rec = {
      signedAtMs: nowMs,
      version: info.version,
      buildSha: info.sha,
    };
    writeRecord(rec);
  }

  const daysElapsed = Math.max(0, (nowMs - rec.signedAtMs) / DAY_MS);
  const daysRemaining = Math.max(0, Math.ceil(FREE_APPLE_SIGN_DAYS - daysElapsed));

  let level: ResignLevel = 'ok';
  let badgeTextKo = `D-${daysRemaining} 남음`;
  if (daysElapsed >= FREE_APPLE_SIGN_DAYS) {
    level = 'expired';
    badgeTextKo = '만료됨 · 재서명 필요';
  } else if (daysElapsed >= 6) {
    level = 'urgent_d6';
    badgeTextKo = '내일 만료 (D-1)';
  } else if (daysElapsed >= 5) {
    level = 'warn_d5';
    badgeTextKo = `D-${daysRemaining} · 재서명 권장`;
  }

  return {
    signedAtMs: rec.signedAtMs,
    version: rec.version,
    daysElapsed: Math.floor(daysElapsed * 10) / 10,
    daysRemaining,
    level,
    badgeTextKo,
  };
}

export function markResignedNow(nowMs = Date.now()): ResignStatus {
  const info = getAppBuildInfo();
  writeRecord({
    signedAtMs: nowMs,
    version: info.version,
    buildSha: info.sha,
  });
  return getResignStatus(nowMs);
}
