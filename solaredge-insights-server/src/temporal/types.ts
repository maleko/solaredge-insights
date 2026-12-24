import type { Costs } from '../lib/costs.js';
import type { DateRange } from '../lib/dates.js';

export interface RunInput extends DateRange {
  refresh?: boolean;
}

export type RangeCosts = Costs & { batteryDays: number; daysWithoutReadings: string[] };

export type TotalCosts = DateRange & RangeCosts;

export interface FranklinPowerSample {
  ts: string;
  solar: number | null;
  grid: number | null;
  battery_discharge: number | null;
  battery_charge: number | null;
  generator: number | null;
  v2l: number | null;
  home: number | null;
  grid_import: number | null;
  grid_export: number | null;
  battery_soc: number | null;
  kwh_total: number | null;
  run_status: number | null;
}

export interface FranklinDailyTotals {
  day: string;
  solar: number | null;
  generator: number | null;
  grid_import: number | null;
  grid_export: number | null;
  battery_charge: number | null;
  battery_discharge: number | null;
  home: number | null;
  v2l_export: number | null;
  v2l_import: number | null;
}

export interface FranklinPowerSamplesResult {
  date: string;
  samples: FranklinPowerSample[];
  raw: Record<string, unknown>;
}

export interface FranklinDailyTotalsResult {
  date: string;
  totals: FranklinDailyTotals | null;
  raw: Record<string, unknown>;
}

// The names and shapes match the activities that franklinwh-worker/worker.py registers.
export interface FranklinActivities {
  fetch_franklinwh_power_samples(input: { date: string }): Promise<FranklinPowerSamplesResult>;
  fetch_franklinwh_daily_totals(input: { date: string }): Promise<FranklinDailyTotalsResult>;
}
