import { type Costs, getCost, getFeedInCost } from './costs.js';
import { type RatePeriod, findRate } from './rates.js';

export interface BatteryDay {
  day: string;
  retrievedOn: string | null;
  home: number | null;
  gridImport: number | null;
  gridExport: number | null;
  generator: number | null;
  v2LExport: number | null;
  v2LImport: number | null;
}

export interface BatterySample {
  timestamp: string;
  home: number | null;
  gridImport: number | null;
  gridExport: number | null;
  generator: number | null;
  v2L: number | null;
}

export function isUsableBatteryDay({ day, retrievedOn, home, gridImport, gridExport }: BatteryDay): boolean {
  // A day that was pulled before it ended has partial totals.
  const ended = retrievedOn !== null && retrievedOn > day;
  return ended && home !== null && gridImport !== null && gridExport !== null;
}

// The samples are instants in kW, so they give the shape of the day and the metered total gives the amount.
export function spread(total: number | null, power: Array<number | null>): number[] {
  const sum = power.reduce<number>((acc, value) => acc + (value ?? 0), 0);
  return power.map((value) => (total ?? 0) * (sum > 0 ? (value ?? 0) / sum : 1 / power.length));
}

export function calculateBatteryCosts(totals: BatteryDay, samples: BatterySample[], rates: RatePeriod[]): Costs {
  const rate = findRate(rates, totals.day);
  const home = spread(
    totals.home,
    samples.map((sample) => sample.home),
  );
  const gridImport = spread(
    totals.gridImport,
    samples.map((sample) => sample.gridImport),
  );
  const gridExport = spread(
    totals.gridExport,
    samples.map((sample) => sample.gridExport),
  );
  // Energy from a generator or a car did not come from the panels, so it is not a saving.
  const other = spread(
    (totals.generator ?? 0) + (totals.v2LExport ?? 0) + (totals.v2LImport ?? 0),
    samples.map((sample) => (sample.generator ?? 0) + (sample.v2L ?? 0)),
  );

  const feedInCost = samples.reduce(
    (sum, { timestamp }, index) => sum + gridExport[index] * getFeedInCost(rate, timestamp),
    0,
  );
  const selfConsumptionCost = samples.reduce(
    (sum, { timestamp }, index) => sum + (home[index] - gridImport[index] - other[index]) * getCost(rate, timestamp),
    0,
  );
  return { feedInCost, selfConsumptionCost, totalCostSavings: feedInCost + selfConsumptionCost };
}
