import type { AppConfig } from '../config';
import { katecToWgs84, wgs84ToKatec } from './katec';

export type OpinetProdCode = 'B027' | 'B034' | 'D047' | 'K015';
export type OpinetFuelKey = 'gasoline' | 'premium_gasoline' | 'diesel' | 'lpg';

export interface OpinetFuelQuote {
  prodCode: OpinetProdCode;
  name: string;
  priceKrw: number;
  diffKrw: number;
  tradeDate: string;
}

export interface OpinetAvgPricesResult {
  ok: boolean;
  configured: boolean;
  source: 'opinet' | 'missing_key' | 'error';
  tradeDate: string | null;
  prices: Partial<Record<OpinetFuelKey, OpinetFuelQuote>> | null;
  latencyMs: number;
  fetchedAt: number;
  error?: { code: 'MISSING_KEY' | 'TIMEOUT' | 'HTTP_ERROR' | 'PARSE_ERROR'; message: string };
}

export interface OpinetNearbyStation {
  id: string;
  brandCode: string;
  brandNameKo: string;
  name: string;
  priceKrw: number;
  distanceM: number;
  lat: number;
  lng: number;
}

export interface OpinetNearbyResult {
  ok: boolean;
  configured: boolean;
  source: 'opinet' | 'missing_key' | 'error';
  prodCode: OpinetProdCode;
  radiusM: number;
  sort: 1 | 2;
  stations: OpinetNearbyStation[];
  latencyMs: number;
  fetchedAt: number;
  error?: { code: 'MISSING_KEY' | 'TIMEOUT' | 'HTTP_ERROR' | 'PARSE_ERROR'; message: string };
}

const PROD_TO_KEY: Record<string, OpinetFuelKey> = {
  B027: 'gasoline',
  B034: 'premium_gasoline',
  D047: 'diesel',
  K015: 'lpg',
};

const BRAND_LABEL_KO: Record<string, string> = {
  SKE: 'SK에너지',
  GSC: 'GS칼텍스',
  HDO: 'HD현대오일뱅크',
  SOL: 'S-OIL',
  RTE: '자영알뜰',
  RTX: '고속도로알뜰',
  NHO: '농협알뜰',
  ETC: '자가상표',
  E1G: 'E1',
  SKG: 'SK가스',
};

export const VALID_OPINET_PRODCODES = new Set<OpinetProdCode>(['B027', 'B034', 'D047', 'K015']);

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function formatTradeDate(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return raw;
}

async function fetchOpinetJson(url: string, timeoutMs: number): Promise<{
  data: unknown;
  latencyMs: number;
}> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      throw Object.assign(new Error(`오피넷 HTTP ${res.status} 오류`), {
        code: 'HTTP_ERROR' as const,
        latencyMs,
      });
    }
    const text = await res.text();
    try {
      return { data: JSON.parse(text), latencyMs };
    } catch {
      throw Object.assign(new Error('오피넷 JSON 응답 파싱 실패 (인증키/호출 한도 확인)'), {
        code: 'PARSE_ERROR' as const,
        latencyMs,
      });
    }
  } catch (err) {
    const latencyMs = Date.now() - start;
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code) {
      throw err;
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw Object.assign(
      new Error(isAbort ? `오피넷 응답 시간 초과 (${timeoutMs}ms)` : (err instanceof Error ? err.message : '오피넷 요청 실패')),
      { code: isAbort ? ('TIMEOUT' as const) : ('HTTP_ERROR' as const), latencyMs },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOpinetAvgPrices(
  config: Pick<AppConfig, 'opinetApiKey' | 'providerTimeoutMs'>,
): Promise<OpinetAvgPricesResult> {
  const fetchedAt = Date.now();
  if (!config.opinetApiKey) {
    return {
      ok: false,
      configured: false,
      source: 'missing_key',
      tradeDate: null,
      prices: null,
      latencyMs: 0,
      fetchedAt,
      error: {
        code: 'MISSING_KEY',
        message: 'OPINET_API_KEY가 설정되지 않았습니다 (opinet.co.kr 무료 인증키 발급 필요).',
      },
    };
  }

  const url = `https://www.opinet.co.kr/api/avgAllPrice.do?out=json&certkey=${encodeURIComponent(config.opinetApiKey)}`;
  try {
    const { data, latencyMs } = await fetchOpinetJson(url, config.providerTimeoutMs);
    const root = data as { RESULT?: { OIL?: Record<string, unknown> | Array<Record<string, unknown>> } };
    const oils = toArray(root?.RESULT?.OIL);
    const prices: Partial<Record<OpinetFuelKey, OpinetFuelQuote>> = {};
    let tradeDate: string | null = null;

    for (const row of oils) {
      const code = String(row.PRODCD ?? '').trim() as OpinetProdCode;
      const fuelKey = PROD_TO_KEY[code];
      if (!fuelKey) continue;
      const priceKrw = Number(row.PRICE);
      const diffKrw = Number(row.DIFF);
      const rowDate = formatTradeDate(String(row.TRADE_DT ?? '').trim());
      if (!Number.isFinite(priceKrw) || priceKrw <= 0) continue;
      if (!tradeDate && rowDate) tradeDate = rowDate;
      prices[fuelKey] = {
        prodCode: code,
        name: String(row.PRODNM ?? fuelKey),
        priceKrw: Math.round(priceKrw * 100) / 100,
        diffKrw: Number.isFinite(diffKrw) ? Math.round(diffKrw * 100) / 100 : 0,
        tradeDate: rowDate,
      };
    }

    if (Object.keys(prices).length === 0) {
      return {
        ok: false,
        configured: true,
        source: 'error',
        tradeDate: null,
        prices: null,
        latencyMs,
        fetchedAt,
        error: {
          code: 'PARSE_ERROR',
          message: '오피넷 응답에서 유효한 유가 항목을 찾지 못했습니다 (인증키 상태 확인).',
        },
      };
    }

    return {
      ok: true,
      configured: true,
      source: 'opinet',
      tradeDate,
      prices,
      latencyMs,
      fetchedAt,
    };
  } catch (err) {
    const e = err as { code?: 'TIMEOUT' | 'HTTP_ERROR' | 'PARSE_ERROR'; message?: string; latencyMs?: number };
    return {
      ok: false,
      configured: true,
      source: 'error',
      tradeDate: null,
      prices: null,
      latencyMs: e.latencyMs ?? 0,
      fetchedAt,
      error: {
        code: e.code ?? 'HTTP_ERROR',
        message: e.message ?? '오피넷 평균 유가 조회 실패',
      },
    };
  }
}

export async function fetchOpinetNearbyStations(
  params: {
    lat: number;
    lng: number;
    prodCode: OpinetProdCode;
    radiusM: number;
    sort: 1 | 2;
  },
  config: Pick<AppConfig, 'opinetApiKey' | 'providerTimeoutMs'>,
): Promise<OpinetNearbyResult> {
  const fetchedAt = Date.now();
  const clampedRadius = Math.max(500, Math.min(5000, Math.round(params.radiusM)));
  if (!config.opinetApiKey) {
    return {
      ok: false,
      configured: false,
      source: 'missing_key',
      prodCode: params.prodCode,
      radiusM: clampedRadius,
      sort: params.sort,
      stations: [],
      latencyMs: 0,
      fetchedAt,
      error: {
        code: 'MISSING_KEY',
        message: 'OPINET_API_KEY가 설정되지 않았습니다.',
      },
    };
  }

  const katec = wgs84ToKatec(params.lat, params.lng);
  const qs = new URLSearchParams({
    certkey: config.opinetApiKey,
    out: 'json',
    x: katec.x.toFixed(2),
    y: katec.y.toFixed(2),
    radius: String(clampedRadius),
    prodcd: params.prodCode,
    sort: String(params.sort),
  });
  const url = `https://www.opinet.co.kr/api/aroundAll.do?${qs.toString()}`;

  try {
    const { data, latencyMs } = await fetchOpinetJson(url, config.providerTimeoutMs);
    const root = data as { RESULT?: { OIL?: Record<string, unknown> | Array<Record<string, unknown>> } };
    const rows = toArray(root?.RESULT?.OIL);
    const stations: OpinetNearbyStation[] = [];

    for (const row of rows) {
      const priceKrw = Number(row.PRICE);
      const distanceM = Number(row.DISTANCE);
      const gx = Number(row.GIS_X_COOR);
      const gy = Number(row.GIS_Y_COOR);
      if (!Number.isFinite(priceKrw) || priceKrw <= 0) continue;
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
      const wgs = katecToWgs84(gx, gy);
      const brandCode = String(row.POLL_DIV_CD ?? 'ETC').trim();
      stations.push({
        id: String(row.UNI_ID ?? `${brandCode}-${gx}-${gy}`),
        brandCode,
        brandNameKo: BRAND_LABEL_KO[brandCode] ?? brandCode,
        name: String(row.OS_NM ?? '주유소'),
        priceKrw: Math.round(priceKrw),
        distanceM: Number.isFinite(distanceM) ? Math.round(distanceM) : 0,
        lat: Math.round(wgs.lat * 1e6) / 1e6,
        lng: Math.round(wgs.lng * 1e6) / 1e6,
      });
    }

    return {
      ok: true,
      configured: true,
      source: 'opinet',
      prodCode: params.prodCode,
      radiusM: clampedRadius,
      sort: params.sort,
      stations: stations.slice(0, 20),
      latencyMs,
      fetchedAt,
    };
  } catch (err) {
    const e = err as { code?: 'TIMEOUT' | 'HTTP_ERROR' | 'PARSE_ERROR'; message?: string; latencyMs?: number };
    return {
      ok: false,
      configured: true,
      source: 'error',
      prodCode: params.prodCode,
      radiusM: clampedRadius,
      sort: params.sort,
      stations: [],
      latencyMs: e.latencyMs ?? 0,
      fetchedAt,
      error: {
        code: e.code ?? 'HTTP_ERROR',
        message: e.message ?? '오피넷 반경 내 주유소 조회 실패',
      },
    };
  }
}
