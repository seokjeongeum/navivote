export type AutoLaunchTarget = 'home' | 'work' | 'safety';
export type DeepLinkDriveAction = 'open' | 'revote' | 'end';

export interface ParsedAutoLaunch {
  target: AutoLaunchTarget | null;
  action: DeepLinkDriveAction | null;
}

export function parseLaunchUrl(rawUrl: string): ParsedAutoLaunch {
  try {
    const normalized = rawUrl.startsWith('navivote://')
      ? rawUrl.replace('navivote://', 'https://navivote.local/')
      : rawUrl;
    const url = new URL(normalized, 'https://navivote.local');
    const autoParam = (url.searchParams.get('auto') ?? '').toLowerCase();
    const actionParam = (url.searchParams.get('action') ?? '').toLowerCase();

    const target: AutoLaunchTarget | null =
      autoParam === 'home' || autoParam === 'work' || autoParam === 'safety'
        ? autoParam
        : null;
    const action: DeepLinkDriveAction | null =
      actionParam === 'open' || actionParam === 'revote' || actionParam === 'end'
        ? actionParam
        : null;

    return { target, action };
  } catch {
    return { target: null, action: null };
  }
}

export function readInitialAutoLaunch(): ParsedAutoLaunch {
  if (typeof window === 'undefined') return { target: null, action: null };
  const parsed = parseLaunchUrl(window.location.href);
  if (parsed.target || parsed.action) {
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('auto');
      nextUrl.searchParams.delete('action');
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    } catch {
      // Ignore history mutation errors
    }
  }
  return parsed;
}
