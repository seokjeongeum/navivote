import type { ProviderError, ProviderId } from '@navivote/consensus';

export class ProviderRequestError extends Error {
  public readonly detail: ProviderError;

  constructor(detail: ProviderError) {
    super(detail.message);
    this.name = 'ProviderRequestError';
    this.detail = detail;
  }
}

function extractUpstreamErrorDetail(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { code?: string; message?: string };
      code?: string | number;
      msg?: string;
      message?: string;
    };
    const code = parsed.error?.code ?? parsed.code;
    const msg = parsed.error?.message ?? parsed.msg ?? parsed.message;
    const joined = [code, msg].filter((v) => v !== undefined && String(v).trim() !== '').join(': ');
    if (joined) return joined.slice(0, 180);
  } catch {
    // Plain text fallback
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 140);
}

export async function fetchJsonWithTimeout(
  provider: ProviderId,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const detail = extractUpstreamErrorDetail(errBody);
      throw new ProviderRequestError({
        provider,
        code: 'HTTP_ERROR',
        message: detail
          ? `${provider.toUpperCase()} HTTP ${res.status} 오류 (${detail})`
          : `${provider.toUpperCase()} HTTP ${res.status} 오류`,
      });
    }
    try {
      return await res.json();
    } catch {
      throw new ProviderRequestError({
        provider,
        code: 'INVALID_RESPONSE',
        message: `${provider.toUpperCase()} JSON 응답 파싱 실패`,
      });
    }
  } catch (err) {
    if (err instanceof ProviderRequestError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderRequestError({
        provider,
        code: 'TIMEOUT',
        message: `${provider.toUpperCase()} 응답 시간 초과 (${timeoutMs}ms)`,
      });
    }
    throw new ProviderRequestError({
      provider,
      code: 'HTTP_ERROR',
      message: `${provider.toUpperCase()} 요청 실패: ${err instanceof Error ? err.message : String(err)}`,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function toProviderError(provider: ProviderId, err: unknown): ProviderError {
  if (err instanceof ProviderRequestError) return err.detail;
  return {
    provider,
    code: 'INVALID_RESPONSE',
    message: err instanceof Error ? err.message : String(err),
  };
}
