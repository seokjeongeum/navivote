import type { DriveHistoryEntry } from '../types/app';

export type FuelType = 'gasoline' | 'premium_gasoline' | 'diesel' | 'lpg' | 'ev';

export interface FuelConfig {
  fuelType: FuelType;
  efficiencyKmPerUnit: number;
  pricePerUnitKrw: number;
}

export interface OpinetFuelQuote {
  prodCode: 'B027' | 'B034' | 'D047' | 'K015';
  name: string;
  priceKrw: number;
  diffKrw: number;
  tradeDate: string;
}

export interface OpinetAvgPricesResponse {
  ok: boolean;
  configured: boolean;
  source: 'opinet' | 'missing_key' | 'error';
  tradeDate: string | null;
  prices: Partial<Record<'gasoline' | 'premium_gasoline' | 'diesel' | 'lpg', OpinetFuelQuote>> | null;
  latencyMs: number;
  fetchedAt: number;
  error?: { code: string; message: string };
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

export interface OpinetNearbyResponse {
  ok: boolean;
  configured: boolean;
  source: 'opinet' | 'missing_key' | 'error';
  prodCode: 'B027' | 'B034' | 'D047' | 'K015';
  radiusM: number;
  sort: 1 | 2;
  stations: OpinetNearbyStation[];
  latencyMs: number;
  fetchedAt: number;
  error?: { code: string; message: string };
}

export const FUEL_META: Record<
  FuelType,
  {
    labelKo: string;
    unitKo: string;
    defaultEfficiency: number;
    defaultPriceKrw: number;
    opinetProdCode: 'B027' | 'B034' | 'D047' | 'K015' | null;
  }
> = {
  gasoline: { labelKo: '휘발유', unitKo: 'L', defaultEfficiency: 12.0, defaultPriceKrw: 1700, opinetProdCode: 'B027' },
  premium_gasoline: { labelKo: '고급휘발유', unitKo: 'L', defaultEfficiency: 11.0, defaultPriceKrw: 1930, opinetProdCode: 'B034' },
  diesel: { labelKo: '경유', unitKo: 'L', defaultEfficiency: 14.5, defaultPriceKrw: 1550, opinetProdCode: 'D047' },
  lpg: { labelKo: 'LPG', unitKo: 'L', defaultEfficiency: 9.0, defaultPriceKrw: 1050, opinetProdCode: 'K015' },
  ev: { labelKo: '전기(EV)', unitKo: 'kWh', defaultEfficiency: 5.5, defaultPriceKrw: 340, opinetProdCode: null },
};

export const DEFAULT_FUEL_CONFIG: FuelConfig = {
  fuelType: 'gasoline',
  efficiencyKmPerUnit: 12.0,
  pricePerUnitKrw: 1700,
};

export interface EffectiveFuelPrice {
  unitPriceKrw: number;
  diffKrw: number | null;
  tradeDate: string | null;
  source: 'opinet' | 'manual';
  labelKo: string;
}

export function resolveEffectiveFuelPrice(
  config: FuelConfig,
  livePrices: OpinetAvgPricesResponse | null,
): EffectiveFuelPrice {
  if (config.fuelType !== 'ev' && livePrices?.ok && livePrices.prices) {
    const quote = livePrices.prices[config.fuelType];
    if (quote && quote.priceKrw > 0) {
      return {
        unitPriceKrw: quote.priceKrw,
        diffKrw: quote.diffKrw,
        tradeDate: quote.tradeDate || livePrices.tradeDate,
        source: 'opinet',
        labelKo: `오피넷 실시간 ${quote.tradeDate || livePrices.tradeDate || ''}`.trim(),
      };
    }
  }
  const fallbackPrice =
    Number.isFinite(config.pricePerUnitKrw) && config.pricePerUnitKrw > 0
      ? config.pricePerUnitKrw
      : FUEL_META[config.fuelType].defaultPriceKrw;
  return {
    unitPriceKrw: fallbackPrice,
    diffKrw: null,
    tradeDate: null,
    source: 'manual',
    labelKo: config.fuelType === 'ev' ? '전기차 수동 단가' : '오피넷 미연결 · 수동 단가',
  };
}

export function estimateFuelCostKrw(
  distanceM: number,
  unitPriceKrw: number,
  efficiencyKmPerUnit: number,
): number {
  if (
    !Number.isFinite(distanceM) ||
    distanceM <= 0 ||
    !Number.isFinite(unitPriceKrw) ||
    unitPriceKrw <= 0 ||
    !Number.isFinite(efficiencyKmPerUnit) ||
    efficiencyKmPerUnit <= 0
  ) {
    return 0;
  }
  const units = distanceM / 1000 / efficiencyKmPerUnit;
  return Math.round((units * unitPriceKrw) / 10) * 10;
}

export function estimateTripTotalCostKrw(
  distanceM: number,
  tollFareKrw: number,
  unitPriceKrw: number,
  efficiencyKmPerUnit: number,
): { fuelCostKrw: number; tollFareKrw: number; totalCostKrw: number } {
  const safeToll = Number.isFinite(tollFareKrw) && tollFareKrw > 0 ? Math.round(tollFareKrw) : 0;
  const fuelCostKrw = estimateFuelCostKrw(distanceM, unitPriceKrw, efficiencyKmPerUnit);
  return {
    fuelCostKrw,
    tollFareKrw: safeToll,
    totalCostKrw: fuelCostKrw + safeToll,
  };
}

export type CommuteBucketId = 'morning' | 'midday' | 'evening' | 'night';

export const COMMUTE_BUCKET_LABEL_KO: Record<CommuteBucketId, string> = {
  morning: '출근 (06–10시)',
  midday: '낮 (10–17시)',
  evening: '퇴근 (17–21시)',
  night: '심야 (21–06시)',
};

export function getCommuteBucket(timestampMs: number): CommuteBucketId {
  const hour = new Date(timestampMs).getHours();
  if (hour >= 6 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 17) return 'midday';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export interface CommuteCorridorSummary {
  corridorKey: string;
  originName: string;
  destinationName: string;
  count: number;
  avgElapsedSec: number;
  bestElapsedSec: number;
  buckets: Array<{
    bucket: CommuteBucketId;
    labelKo: string;
    count: number;
    avgElapsedSec: number;
  }>;
}

export function summarizeCommuteCorridors(history: DriveHistoryEntry[]): CommuteCorridorSummary[] {
  const map = new Map<
    string,
    {
      originName: string;
      destinationName: string;
      elapsedList: number[];
      bucketMap: Map<CommuteBucketId, number[]>;
    }
  >();

  for (const d of history) {
    if (!d.originName || !d.destinationName || d.elapsedSec <= 0) continue;
    const key = `${d.originName} -> ${d.destinationName}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        originName: d.originName,
        destinationName: d.destinationName,
        elapsedList: [],
        bucketMap: new Map(),
      };
      map.set(key, entry);
    }
    entry.elapsedList.push(d.elapsedSec);
    const bucket = getCommuteBucket(d.startedAt || d.endedAt);
    const bList = entry.bucketMap.get(bucket) ?? [];
    bList.push(d.elapsedSec);
    entry.bucketMap.set(bucket, bList);
  }

  const summaries: CommuteCorridorSummary[] = [];
  for (const [corridorKey, v] of map.entries()) {
    const sum = v.elapsedList.reduce((acc, s) => acc + s, 0);
    const buckets: CommuteCorridorSummary['buckets'] = [];
    for (const bucket of ['morning', 'midday', 'evening', 'night'] as CommuteBucketId[]) {
      const list = v.bucketMap.get(bucket);
      if (!list || list.length === 0) continue;
      const bSum = list.reduce((acc, s) => acc + s, 0);
      buckets.push({
        bucket,
        labelKo: COMMUTE_BUCKET_LABEL_KO[bucket],
        count: list.length,
        avgElapsedSec: Math.round(bSum / list.length),
      });
    }
    summaries.push({
      corridorKey,
      originName: v.originName,
      destinationName: v.destinationName,
      count: v.elapsedList.length,
      avgElapsedSec: Math.round(sum / v.elapsedList.length),
      bestElapsedSec: Math.min(...v.elapsedList),
      buckets,
    });
  }

  summaries.sort((a, b) => b.count - a.count || a.corridorKey.localeCompare(b.corridorKey));
  return summaries.slice(0, 6);
}
