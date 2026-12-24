import { type Band, type RatePeriod, bandForHour, findRate } from './rates.js';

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

const COST_FIELD = {
  peak: 'peakCostInDollars',
  shoulder: 'shoulderCostInDollars',
  offPeak: 'offPeakCostInDollars',
} as const satisfies Record<Band, keyof RatePeriod>;

export function getCost(rate: RatePeriod, timestamp: string): number {
  // The timestamp is site-local text, so its hour is correct in any machine time zone.
  const hour = Number(timestamp.slice(11, 13));
  return rate[COST_FIELD[bandForHour(rate.schedule, hour)]];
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
