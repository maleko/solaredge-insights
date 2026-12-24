import type { Costs } from '../lib/costs.js';
import type { DateRange } from '../lib/dates.js';

export interface RunInput extends DateRange {
  refresh?: boolean;
}

export type TotalCosts = DateRange & Costs;

export interface FranklinPowerSample {
  ts: string;
  solar: number;
  grid: number;
  battery_discharge: number;
  battery_charge: number;
  generator: number;
  v2l: number;
  home: number;
  grid_import: number;
  grid_export: number;
  battery_soc: number;
  kwh_total: number;
  run_status: number;
}

export interface FranklinDailyTotals {
  day: string;
  solar: number;
  generator: number;
  grid_import: number;
  grid_export: number;
  battery_charge: number;
  battery_discharge: number;
  home: number;
  v2l_export: number;
  v2l_import: number;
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
