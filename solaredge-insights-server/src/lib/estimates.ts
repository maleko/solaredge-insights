import { type BatteryDay, type BatterySample, calculateBatteryCosts } from './battery_costs.js';
import type { RatePeriod } from './rates.js';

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
// The test compares each tested day with all the references, so a page load tests only a part of a long history.
const MOST_DAYS_TESTED = 400;
const COMPARED = ['solar', 'home', 'gridImport', 'gridExport', 'batteryCharge', 'batteryDischarge'] as const;

const DAYS_IN_SEASON = 90;

const dayNumber = (day: string) => Date.parse(day) / 86_400_000;

// In quarters of a year, so that a day of the opposite season counts like a total that is two deviations away.
function seasonDistance(a: string, b: string): number {
  const days = Math.abs(dayNumber(a) - dayNumber(b)) % 365;
  return Math.min(days, 365 - days) / DAYS_IN_SEASON;
}

function similarDays(totals: DayTotals, references: ReferenceDay[]): ReferenceDay[] {
  const scales = COMPARED.map((field) => {
    const values = references.map((reference) => reference.totals[field] ?? 0);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length || 1;
  });
  const distance = (reference: ReferenceDay) =>
    COMPARED.reduce(
      (sum, field, index) => sum + ((totals[field] ?? 0) - (reference.totals[field] ?? 0)) ** 2 / scales[index],
      seasonDistance(totals.day, reference.totals.day) ** 2,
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

export function testEstimates(tested: ReferenceDay[], references: ReferenceDay[], rates: RatePeriod[]): EstimateTest {
  const step = Math.ceil(tested.length / MOST_DAYS_TESTED);
  const results = tested
    .filter((_, index) => index % step === 0)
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
