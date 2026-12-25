export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Lightweight in-memory sliding-window per-key rate limiter.
 * Bounded to maxBuckets keys so memory cannot grow indefinitely across long-running instances.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = 2_000) {
    this.maxBuckets = Math.max(64, maxBuckets);
  }

  check(
    key: string,
    limit: number,
    windowMs = 60_000,
    nowMs = Date.now(),
  ): RateLimitDecision {
    const safeLimit = Math.max(1, Math.floor(limit));
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= safeLimit) {
      this.buckets.set(key, active);
      const oldestMs = active[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestMs + windowMs - nowMs) / 1000));
      return {
        allowed: false,
        limit: safeLimit,
        remaining: 0,
        retryAfterSec,
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);

    if (this.buckets.size > this.maxBuckets) {
      this.evictStale(cutoff);
    }

    return {
      allowed: true,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - active.length),
      retryAfterSec: 0,
    };
  }

  private evictStale(cutoff: number): void {
    for (const [k, stamps] of this.buckets) {
      if (stamps.length === 0 || stamps[stamps.length - 1] <= cutoff) {
        this.buckets.delete(k);
      }
    }
    while (this.buckets.size > this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  fallbackIp: string | undefined,
): string {
  const xff = headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(xff) && xff[0]) {
    const first = xff[0].split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return fallbackIp?.trim() || 'unknown';
}
