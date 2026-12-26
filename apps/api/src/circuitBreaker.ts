import { ALL_PROVIDERS, PROVIDER_LABEL_KO, type ProviderError, type ProviderId } from '@navivote/consensus';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface ProviderBreakerStatus {
  provider: ProviderId;
  state: CircuitState;
  consecutiveFailures: number;
  openUntilMs: number | null;
  retryAfterSec: number;
  lastError: string | null;
  lastFailureAtMs: number | null;
  lastSuccessAtMs: number | null;
}

export interface CircuitBreakerConfig {
  failureThreshold?: number;
  cooldownMs?: number;
}

const TRANSIENT_ERROR_CODES = new Set<ProviderError['code']>([
  'TIMEOUT',
  'HTTP_ERROR',
  'INVALID_RESPONSE',
]);

export function isTransientProviderErrorCode(code: ProviderError['code']): boolean {
  return TRANSIENT_ERROR_CODES.has(code);
}

interface BreakerEntry {
  state: CircuitState;
  consecutiveFailures: number;
  openUntilMs: number | null;
  halfOpenInFlight: boolean;
  lastError: string | null;
  lastFailureAtMs: number | null;
  lastSuccessAtMs: number | null;
}

/**
 * Per-provider circuit breaker:
 * - Trips OPEN after 3 consecutive transient failures (TIMEOUT / HTTP_ERROR / INVALID_RESPONSE).
 * - MISSING_KEY, FORCED_OUTAGE, and NO_ROUTE never trip the breaker.
 * - After cooldown (default 60s), enters HALF_OPEN allowing 1 probe call.
 * - Probe success resets CLOSED; probe failure re-opens for another cooldown window.
 */
export class ProviderCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly entries: Record<ProviderId, BreakerEntry>;

  constructor(config: CircuitBreakerConfig = {}) {
    this.failureThreshold = Math.max(1, config.failureThreshold ?? 3);
    this.cooldownMs = Math.max(1_000, config.cooldownMs ?? 60_000);
    this.entries = {
      tmap: this.createFreshEntry(),
      naver: this.createFreshEntry(),
      kakao: this.createFreshEntry(),
    };
  }

  private createFreshEntry(): BreakerEntry {
    return {
      state: 'CLOSED',
      consecutiveFailures: 0,
      openUntilMs: null,
      halfOpenInFlight: false,
      lastError: null,
      lastFailureAtMs: null,
      lastSuccessAtMs: null,
    };
  }

  public canAttempt(
    provider: ProviderId,
    nowMs = Date.now(),
  ): { allowed: boolean; retryAfterSec: number; messageKo?: string } {
    const entry = this.entries[provider];
    if (entry.state === 'CLOSED') {
      return { allowed: true, retryAfterSec: 0 };
    }

    if (entry.state === 'OPEN') {
      const openUntil = entry.openUntilMs ?? 0;
      if (nowMs >= openUntil) {
        entry.state = 'HALF_OPEN';
        entry.halfOpenInFlight = true;
        return { allowed: true, retryAfterSec: 0 };
      }
      const retryAfterSec = Math.max(1, Math.ceil((openUntil - nowMs) / 1000));
      return {
        allowed: false,
        retryAfterSec,
        messageKo: `${PROVIDER_LABEL_KO[provider]} 일시 장애로 서킷 차단 중 (${retryAfterSec}초 후 자동 복구 시도)`,
      };
    }

    // HALF_OPEN: allow only 1 concurrent probe
    if (!entry.halfOpenInFlight) {
      entry.halfOpenInFlight = true;
      return { allowed: true, retryAfterSec: 0 };
    }
    return {
      allowed: false,
      retryAfterSec: 5,
      messageKo: `${PROVIDER_LABEL_KO[provider]} 복구 상태 점검 중 (잠시 후 재시도)`,
    };
  }

  public recordSuccess(provider: ProviderId, nowMs = Date.now()): void {
    const entry = this.entries[provider];
    entry.state = 'CLOSED';
    entry.consecutiveFailures = 0;
    entry.openUntilMs = null;
    entry.halfOpenInFlight = false;
    entry.lastSuccessAtMs = nowMs;
  }

  public recordFailure(
    provider: ProviderId,
    errorCode: ProviderError['code'],
    errorMessage: string,
    nowMs = Date.now(),
  ): void {
    const entry = this.entries[provider];
    entry.halfOpenInFlight = false;
    if (!isTransientProviderErrorCode(errorCode)) {
      return;
    }

    entry.consecutiveFailures += 1;
    entry.lastError = errorMessage.slice(0, 180);
    entry.lastFailureAtMs = nowMs;

    if (entry.state === 'HALF_OPEN' || entry.consecutiveFailures >= this.failureThreshold) {
      entry.state = 'OPEN';
      entry.openUntilMs = nowMs + this.cooldownMs;
    }
  }

  public reset(provider?: ProviderId): void {
    if (provider) {
      this.entries[provider] = this.createFreshEntry();
      return;
    }
    for (const p of ALL_PROVIDERS) {
      this.entries[p] = this.createFreshEntry();
    }
  }

  public getSnapshot(nowMs = Date.now()): Record<ProviderId, ProviderBreakerStatus> {
    const result = {} as Record<ProviderId, ProviderBreakerStatus>;
    for (const p of ALL_PROVIDERS) {
      const e = this.entries[p];
      let effectiveState: CircuitState = e.state;
      let retryAfterSec = 0;
      if (e.state === 'OPEN' && e.openUntilMs !== null) {
        if (nowMs >= e.openUntilMs) {
          effectiveState = 'HALF_OPEN';
        } else {
          retryAfterSec = Math.max(1, Math.ceil((e.openUntilMs - nowMs) / 1000));
        }
      }
      result[p] = {
        provider: p,
        state: effectiveState,
        consecutiveFailures: e.consecutiveFailures,
        openUntilMs: effectiveState === 'OPEN' ? e.openUntilMs : null,
        retryAfterSec,
        lastError: e.lastError,
        lastFailureAtMs: e.lastFailureAtMs,
        lastSuccessAtMs: e.lastSuccessAtMs,
      };
    }
    return result;
  }
}
