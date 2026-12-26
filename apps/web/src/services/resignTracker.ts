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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsUtcStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

/**
 * Generates an RFC 5545 .ics calendar event at D+6 09:00 KST (00:00 UTC) so free
 * Apple ID users receive a native OS notification 1 day before 7-day expiration ($0).
 */
export function buildResignIcsContent(status: ResignStatus, nowMs = Date.now()): string {
  const reminderStartMs = status.signedAtMs + 6 * DAY_MS;
  const kstDate = new Date(reminderStartMs + 9 * 3600_000);
  const y = kstDate.getUTCFullYear();
  const m = pad2(kstDate.getUTCMonth() + 1);
  const d = pad2(kstDate.getUTCDate());
  // 09:00–09:30 KST == 00:00–00:30 UTC
  const dtStart = `${y}${m}${d}T000000Z`;
  const dtEnd = `${y}${m}${d}T003000Z`;
  const dtStamp = formatIcsUtcStamp(nowMs);
  const uid = `navivote-resign-${status.signedAtMs}@navivote.vercel.app`;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NaviVote//iOS 7-Day Resign Reminder//KO',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    'SUMMARY:[NaviVote] 무료 Apple ID 재서명 알림 (D-1)',
    'DESCRIPTION:내일 무료 Apple ID 7일 서명이 만료됩니다. Windows Sideloadly(Local Anisette) 또는 SideStore로 재서명하세요. https://navivote.vercel.app/ios/index.html',
    'URL:https://navivote.vercel.app/ios/index.html',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:NaviVote iOS 앱 재서명 시점입니다 (만료 D-1).',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadResignIcs(status: ResignStatus): void {
  if (typeof document === 'undefined') return;
  const content = buildResignIcsContent(status);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `navivote-resign-reminder.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
