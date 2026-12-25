import { DateTime } from 'luxon';
import { type BatteryDay, type BatterySample, calculateBatteryCosts } from './battery_costs.js';
import { type RatePeriod, findRate } from './rates.js';

export interface DayTotals extends BatteryDay {
  solar: number | null;
  batteryCharge: number | null;
  batteryDischarge: number | null;
}

export interface ReferenceDay {
  totals: DayTotals;
  samples: BatterySample[];
}

export interface EstimateTest {
  days: number;
  measured: number;
  estimated: number;
  errorPerDay: number;
}

const SIMILAR_DAYS = 10;
// The estimated days are weeks away from the measured ones, so a test must not use the neighbours of its own day.
const DAYS_LEFT_OUT = 15;
const COMPARED = ['solar', 'home', 'gridImport', 'gridExport', 'batteryCharge', 'batteryDischarge'] as const;

const dayNumber = (day: string) => DateTime.fromISO(day, { zone: 'utc' }).toMillis() / 86_400_000;

function similarDays(totals: DayTotals, references: ReferenceDay[]): ReferenceDay[] {
  const scales = COMPARED.map((field) => {
    const values = references.map((reference) => reference.totals[field] ?? 0);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length || 1;
  });
  const distance = (reference: ReferenceDay) =>
    COMPARED.reduce(
      (sum, field, index) => sum + ((totals[field] ?? 0) - (reference.totals[field] ?? 0)) ** 2 / scales[index],
      0,
    );
  return references
    .map((reference) => ({ reference, distance: distance(reference) }))
    .toSorted((a, b) => a.distance - b.distance)
    .slice(0, SIMILAR_DAYS)
    .map(({ reference }) => reference);
}

// The totals of the day are measured. Only their spread over the hours comes from the most similar days.
export function estimateSaving(totals: DayTotals, references: ReferenceDay[], rates: RatePeriod[]): number {
  const samples = similarDays(totals, references).flatMap((reference) =>
    reference.samples.map((sample) => ({ ...sample, timestamp: `${totals.day}${sample.timestamp.slice(10)}` })),
  );
  return calculateBatteryCosts(totals, samples, rates).totalCostSavings;
}

export function testEstimates(days: string[], references: ReferenceDay[], rates: RatePeriod[]): EstimateTest {
  const plans = new Set(days.map((day) => findRate(rates, day)));
  const results = references
    .filter(({ totals: { day } }) =>
      rates.some((rate) => plans.has(rate) && rate.startDate <= day && day <= rate.endDate),
    )
    .flatMap(({ totals, samples }) => {
      const day = dayNumber(totals.day);
      const others = references.filter((other) => Math.abs(dayNumber(other.totals.day) - day) > DAYS_LEFT_OUT);
      if (others.length === 0) return [];
      return {
        measured: calculateBatteryCosts(totals, samples, rates).totalCostSavings,
        estimated: estimateSaving(totals, others, rates),
      };
    });
  const sum = (value: (result: (typeof results)[number]) => number) =>
    results.reduce((total, result) => total + value(result), 0);
  return {
    days: results.length,
    measured: sum(({ measured }) => measured),
    estimated: sum(({ estimated }) => estimated),
    errorPerDay: results.length > 0 ? sum((r) => Math.abs(r.estimated - r.measured)) / results.length : 0,
  };
}
