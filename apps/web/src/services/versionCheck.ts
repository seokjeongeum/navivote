import { isNativeRuntime } from './platform';

declare const __NAVIVOTE_APP_VERSION__: string;
declare const __NAVIVOTE_BUILD_SHA__: string;

const CACHE_KEY = 'navivote:release-check:v1';
const CACHE_TTL_MS = 30 * 60_000;
const RELEASE_API_URL = 'https://api.github.com/repos/seokjeongeum/navivote/releases/tags/ios-latest';
const RELEASE_PAGE_URL = 'https://github.com/seokjeongeum/navivote/releases/tag/ios-latest';

export interface ReleaseVersionStatus {
  currentVersion: string;
  buildSha: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  isNative: boolean;
  releaseUrl: string;
  checkedAt: number;
}

export function getAppBuildInfo(): { version: string; sha: string } {
  const version =
    typeof __NAVIVOTE_APP_VERSION__ === 'string' && __NAVIVOTE_APP_VERSION__.trim()
      ? __NAVIVOTE_APP_VERSION__.trim()
      : '1.0.0-web';
  const sha =
    typeof __NAVIVOTE_BUILD_SHA__ === 'string' && __NAVIVOTE_BUILD_SHA__.trim()
      ? __NAVIVOTE_BUILD_SHA__.trim()
      : '';
  return { version, sha };
}

function parseNumericSemver(raw: string): [number, number, number] | null {
  const m = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isVersionNewer(latest: string, current: string): boolean {
  const l = parseNumericSemver(latest);
  const c = parseNumericSemver(current);
  if (!l || !c) return false;
  for (let i = 0; i < 3; i += 1) {
    if (l[i] > c[i]) return true;
    if (l[i] < c[i]) return false;
  }
  return false;
}

export async function checkLatestReleaseVersion(force = false): Promise<ReleaseVersionStatus> {
  const { version: currentVersion, sha: buildSha } = getAppBuildInfo();
  const isNative = isNativeRuntime();
  const isWebBuild = !isNative && currentVersion.includes('web');
  const now = Date.now();

  if (!force) {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as { latestVersion?: string; checkedAt?: number };
        if (
          cached.latestVersion &&
          typeof cached.checkedAt === 'number' &&
          now - cached.checkedAt < CACHE_TTL_MS
        ) {
          return {
            currentVersion,
            buildSha,
            latestVersion: cached.latestVersion,
            hasUpdate: !isWebBuild && isVersionNewer(cached.latestVersion, currentVersion),
            isNative,
            releaseUrl: RELEASE_PAGE_URL,
            checkedAt: cached.checkedAt,
          };
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(RELEASE_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as { name?: string };
    const m = (data.name ?? '').match(/v?(\d+\.\d+\.\d+)/);
    const latestVersion = m ? m[1] : null;
    if (latestVersion) {
      try {
        window.localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ latestVersion, checkedAt: now }),
        );
      } catch {
        // Ignore storage write errors
      }
    }
    return {
      currentVersion,
      buildSha,
      latestVersion,
      hasUpdate: Boolean(latestVersion && !isWebBuild && isVersionNewer(latestVersion, currentVersion)),
      isNative,
      releaseUrl: RELEASE_PAGE_URL,
      checkedAt: now,
    };
  } catch {
    return {
      currentVersion,
      buildSha,
      latestVersion: null,
      hasUpdate: false,
      isNative,
      releaseUrl: RELEASE_PAGE_URL,
      checkedAt: now,
    };
  }
}
