import { DateTime } from 'luxon';
import { InputError } from './input_error.js';

export const BANDS = ['peak', 'shoulder', 'offPeak'] as const;
export type Band = (typeof BANDS)[number];

export const DAY_TYPES = ['weekdays', 'weekends'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export interface BandHours {
  band: Band;
  from: number;
  to: number;
  days?: DayType;
  costInDollars?: number;
  feedInCostInDollars?: number;
}

export type Schedule = BandHours[];

export interface RatePeriod {
  retailer: string;
  startDate: string;
  endDate: string;
  peakCostInDollars: number;
  shoulderCostInDollars: number;
  offPeakCostInDollars: number;
  feedInCostInDollars: number;
  schedule: Schedule;
}

export class NoMatchingRateError extends Error {
  constructor(day: string) {
    super(`No electric rate covers ${day}. Add one to the rates file and import it.`);
    this.name = 'NoMatchingRateError';
  }
}

function covers({ from, to }: BandHours, hour: number): boolean {
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export function dayTypeOf(day: string): DayType {
  return DateTime.fromISO(day).weekday > 5 ? 'weekends' : 'weekdays';
}

export function bandHoursAt(schedule: Schedule, dayType: DayType, hour: number): BandHours {
  const matches = schedule.filter((entry) => (entry.days ?? dayType) === dayType && covers(entry, hour));
  if (matches.length !== 1) {
    throw new Error(
      `hour ${hour} on ${dayType} is in ${matches.length} bands of the schedule; it must be in exactly one`,
    );
  }
  return matches[0];
}

export function findRate<T extends RatePeriod>(rates: T[], day: string): T {
  const rate = rates.find(({ startDate, endDate }) => startDate <= day && day <= endDate);
  if (!rate) throw new NoMatchingRateError(day);
  return rate;
}

export function assertValidRates(rates: RatePeriod[]): void {
  const sorted = rates.toSorted((a, b) => a.startDate.localeCompare(b.startDate));

  sorted.forEach((rate, index) => {
    const label = `${rate.retailer} ${rate.startDate} to ${rate.endDate}`;
    if (rate.endDate < rate.startDate) throw new InputError(`${label}: the end date is before the start date`);

    const next = sorted[index + 1];
    if (next && next.startDate <= rate.endDate) {
      throw new InputError(`${label}: overlaps ${next.retailer} ${next.startDate} to ${next.endDate}`);
    }

    try {
      for (const dayType of DAY_TYPES) {
        for (let hour = 0; hour < 24; hour++) bandHoursAt(rate.schedule, dayType, hour);
      }
    } catch (error) {
      const { message } = error as Error;
      throw new InputError(`${label}: ${message}`, { cause: error });
    }
  });
}
