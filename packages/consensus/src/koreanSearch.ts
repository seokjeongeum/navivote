const CHOSEONG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
] as const;

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const CHOSEONG_SET = new Set<string>(CHOSEONG);

/** Extracts Hangul initial consonants (choseong), preserving ASCII/digits and other chars. */
export function extractChoseong(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= HANGUL_START && code <= HANGUL_END) {
      const idx = Math.floor((code - HANGUL_START) / 588);
      out += CHOSEONG[idx] ?? text[i];
    } else {
      out += text[i].toLowerCase();
    }
  }
  return out;
}

/** Returns true if query uses Hangul choseong (optionally mixed with ASCII/digits) and no full Hangul syllables. */
export function isChoseongQuery(query: string): boolean {
  const stripped = query.replace(/\s+/g, '');
  if (!stripped) return false;
  let hasChoseong = false;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    const code = ch.charCodeAt(0);
    if (CHOSEONG_SET.has(ch)) {
      hasChoseong = true;
    } else if (code >= HANGUL_START && code <= HANGUL_END) {
      return false;
    } else if (!/[a-z0-9]/i.test(ch)) {
      return false;
    }
  }
  return hasChoseong;
}

function normalizeCompact(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '');
}

/** Returns bounded Levenshtein distance up to maxDist (returns maxDist + 1 if exceeded). */
function levenshteinBounded(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Scores a Korean/mixed place string against a query (higher is better, 0 = no match).
 * Supports exact substring, whitespace-insensitive match, choseong match (ㅍㄱㅇ -> 판교역),
 * and 1-character typo tolerance for queries of length >= 3.
 */
export function scoreKoreanQuery(target: string, query: string): number {
  const qCompact = normalizeCompact(query);
  if (!qCompact) return 1;
  const tCompact = normalizeCompact(target);
  if (!tCompact) return 0;

  if (tCompact === qCompact) return 100;
  if (tCompact.startsWith(qCompact)) return 90;
  if (tCompact.includes(qCompact)) return 75;

  if (isChoseongQuery(query)) {
    const tCho = normalizeCompact(extractChoseong(target));
    if (tCho.startsWith(qCompact)) return 65;
    if (tCho.includes(qCompact)) return 55;
    return 0;
  }

  // Sliding 1-edit typo tolerance on compact substrings for length >= 3
  if (qCompact.length >= 3) {
    const qLen = qCompact.length;
    for (const winLen of [qLen, qLen - 1, qLen + 1]) {
      if (winLen < 2 || winLen > tCompact.length) continue;
      for (let i = 0; i <= tCompact.length - winLen; i += 1) {
        if (levenshteinBounded(tCompact.slice(i, i + winLen), qCompact, 1) <= 1) {
          return i === 0 ? 40 : 30;
        }
      }
    }
  }

  return 0;
}

export function matchesKoreanQuery(target: string, query: string): boolean {
  return scoreKoreanQuery(target, query) > 0;
}

export function rankLocalPlaces<T extends { name: string; address?: string }>(
  items: T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) return items;
  const scored: Array<{ item: T; score: number; idx: number }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const nameScore = scoreKoreanQuery(item.name, trimmed);
    const addrScore = item.address ? Math.floor(scoreKoreanQuery(item.address, trimmed) * 0.65) : 0;
    const score = Math.max(nameScore, addrScore);
    if (score > 0) {
      scored.push({ item, score, idx: i });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((s) => s.item);
}
