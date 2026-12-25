import { type Band, type RatePeriod, bandForHour, dayTypeOf, findRate } from './rates.js';

export interface MeterReading {
  meterType: string;
  timestamp: string;
  value: number | null;
}

export interface Costs {
  feedInCost: number;
  selfConsumptionCost: number;
  totalCostSavings: number;
}

export const COSTED_METERS = ['FeedIn', 'SelfConsumption'];

const COST_FIELD = {
  peak: 'peakCostInDollars',
  shoulder: 'shoulderCostInDollars',
  offPeak: 'offPeakCostInDollars',
} as const satisfies Record<Band, keyof RatePeriod>;

export function getCost(rate: RatePeriod, timestamp: string): number {
  // The timestamp is site-local text, so its hour is correct in any machine time zone.
  const hour = Number(timestamp.slice(11, 13));
  return rate[COST_FIELD[bandForHour(rate.schedule, dayTypeOf(timestamp.slice(0, 10)), hour)]];
}

export function findDaysWithoutReadings(readings: MeterReading[], days: string[]): string[] {
  const measured = new Set(
    readings
      .filter(({ value }) => value !== null)
      .map((reading) => `${reading.meterType} ${reading.timestamp.slice(0, 10)}`),
  );
  return days.filter((day) => COSTED_METERS.some((meterType) => !measured.has(`${meterType} ${day}`)));
}

export function addCosts(a: Costs, b: Costs): Costs {
  return {
    feedInCost: a.feedInCost + b.feedInCost,
    selfConsumptionCost: a.selfConsumptionCost + b.selfConsumptionCost,
    totalCostSavings: a.totalCostSavings + b.totalCostSavings,
  };
}

export function calculateCosts(readings: MeterReading[], rates: RatePeriod[]): Costs {
  let feedInCost = 0;
  let selfConsumptionCost = 0;

  for (const { meterType, timestamp, value } of readings) {
    if (value === null) continue;
    const kWh = value / 1000;
    const rate = findRate(rates, timestamp.slice(0, 10));
    if (meterType === 'FeedIn') feedInCost += kWh * rate.feedInCostInDollars;
    if (meterType === 'SelfConsumption') selfConsumptionCost += kWh * getCost(rate, timestamp);
  }

  return { feedInCost, selfConsumptionCost, totalCostSavings: feedInCost + selfConsumptionCost };
}
