import { readFile } from 'node:fs/promises';
import type { RatePeriod } from '#lib/rates';
import type { DayEnergy } from '#lib/solaredge';
import type { FranklinDailyTotalsResult, FranklinPowerSamplesResult } from '#temporal/types';

export function buildRate(overrides: Partial<RatePeriod> = {}): RatePeriod {
  return {
    retailer: 'Test Energy',
    startDate: '2021-01-01',
    endDate: '2021-12-31',
    peakCostInDollars: 0.3,
    shoulderCostInDollars: 0.2,
    offPeakCostInDollars: 0.1,
    feedInCostInDollars: 0.05,
    schedule: [
      { band: 'peak', from: 15, to: 22 },
      { band: 'shoulder', from: 8, to: 15 },
      { band: 'shoulder', from: 22, to: 23 },
      { band: 'offPeak', from: 23, to: 8 },
    ],
    ...overrides,
  };
}

async function readFixture(name: string) {
  return JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

export async function readFixtureReplies() {
  return { energy: await readFixture('site-energy-day.json'), meters: await readFixture('meter-telemetry-day.json') };
}

export async function readFixtureDay(): Promise<DayEnergy> {
  const { energy, meters } = await readFixtureReplies();
  const { exportEnergy, importEnergy } = meters.meters['M-GRID-001'];
  return { production: [energy], feedIn: [exportEnergy], purchased: [importEnergy] };
}

export async function captureError(run: () => unknown): Promise<Error> {
  try {
    await run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected an error, but none was thrown');
}

export function useTimeZone(timeZone: string): () => void {
  const original = process.env.TZ;
  process.env.TZ = timeZone;
  return () => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  };
}

export function stubFetch(respond: (url: URL, init: RequestInit) => Response | Promise<Response>): {
  requests: URL[];
  restore: () => void;
} {
  const original = globalThis.fetch;
  const requests: URL[] = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    return respond(url, init);
  };
  return { requests, restore: () => (globalThis.fetch = original) };
}

export function buildFranklinPower(count: number, date = '2026-11-03'): FranklinPowerSamplesResult {
  const samples = Array.from({ length: count }, (_, index) => {
    const minutes = String((index * 5) % 60).padStart(2, '0');
    const hours = String(Math.floor(index / 12)).padStart(2, '0');
    return {
      ts: `${date} ${hours}:${minutes}:00`,
      solar: 1.8,
      grid: 0,
      battery_discharge: 0,
      battery_charge: 0.013,
      generator: 0,
      v2l: 0,
      home: 1.7,
      grid_import: 0,
      grid_export: 0.1,
      battery_soc: 99.8,
      kwh_total: 44.9,
      run_status: 0,
    };
  });
  return { date, samples, raw: { deviceTimeArray: samples.map(({ ts }) => ts) } };
}

export function buildFranklinTotals(date = '2026-11-03'): FranklinDailyTotalsResult {
  return {
    date,
    totals: {
      day: date,
      solar: 20.979,
      generator: 0,
      grid_import: 34.18,
      grid_export: 11.373,
      battery_charge: 8.118,
      battery_discharge: 5.044,
      home: 42.461,
      v2l_export: 0,
      v2l_import: 0,
    },
    raw: { kwhUtiInArray: [34.18] },
  };
}

export function buildBill(overrides: Record<string, unknown> = {}) {
  return {
    retailer: 'Test Energy',
    startDate: '2021-10-01',
    endDate: '2021-10-31',
    amountInDollars: 60,
    gridImportInKwh: 310,
    feedInInKwh: 420,
    ...overrides,
  };
}
