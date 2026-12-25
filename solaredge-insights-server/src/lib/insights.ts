import { DateTime, type DateTimeUnit } from 'luxon';
import db from '@adonisjs/lucid/services/db';
import env from '#start/env';
import Bill from '#models/bill';
import FranklinDay from '#models/franklin_day';
import Reading from '#models/reading';
import ZappiDay from '#models/zappi_day';
import { type BreakEven, estimateBreakEven } from './break_even.js';
import { type CarCharging, sumCarCharging } from './car_charging.js';
import { COSTED_METERS, findDaysWithoutReadings } from './costs.js';
import { type DateRange, getDateArray } from './dates.js';
import { type EstimateGroup, loadEnergyDays, loadEstimates } from './energy_days.js';
import type { EstimateTest } from './estimates.js';
import { type Flows, type HourFlows, batteryFlows, solarEdgeFlows, sumFlows } from './flows.js';
import { type PetrolComparison, loadPetrol } from './petrol.js';
import type { RatePeriod } from './rates.js';

export interface Bucket extends Flows {
  key: string;
  days: number;
  daysWithoutReadings: number;
  estimatedSaving: number;
}

export interface BillComparison extends DateRange {
  retailer: string;
  amount: number | null;
  billedImport: number | null;
  billedFeedIn: number | null;
  note: string | null;
  days: number;
  daysWithoutReadings: number;
  daysWithoutRate: number;
  gridImport: number;
  solarToGrid: number;
  saving: number;
}

export interface Insights {
  period: string | null;
  years: string[];
  buckets: Bucket[];
  totals: Flows;
  days: number;
  batteryDays: number;
  daysWithoutReadings: number;
  daysWithoutRate: number;
  bills: BillComparison[];
  breakEven: BreakEven | null;
  estimates: Array<{ name: EstimateGroup['name']; days: number; saving: number; test: EstimateTest }>;
  car: (CarCharging & { daysWithoutReadings: number; petrol: Omit<PetrolComparison, 'prices'> | null }) | null;
}

const UNIT_BY_LENGTH: Record<number, DateTimeUnit> = { 4: 'year', 7: 'month', 10: 'day' };

async function storedRange(): Promise<DateRange | null> {
  const readings = await Reading.query().where('siteId', env.get('SITE_ID')).min('day as first').max('day as last');
  const battery = await FranklinDay.query().min('day as first').max('day as last');
  const extents = [readings[0].$extras, battery[0].$extras].filter(({ first }) => first);
  if (extents.length === 0) return null;
  return {
    startDate: extents.map(({ first }) => first).toSorted()[0],
    endDate: extents
      .map(({ last }) => last)
      .toSorted()
      .at(-1),
  };
}

function periodRange(period: string): DateRange {
  const start = DateTime.fromISO(period);
  return { startDate: start.toISODate()!, endDate: start.endOf(UNIT_BY_LENGTH[period.length]).toISODate()! };
}

async function loadCar(days: string[], rateOf: (day: string) => RatePeriod | undefined): Promise<Insights['car']> {
  const stored = await ZappiDay.query().select('day').where('minutes', '>', 0).orderBy('day');
  const measured = new Set(stored.map(({ day }) => day));
  const chargerDays = days.filter((day) => stored.length > 0 && day >= stored[0].day);
  if (chargerDays.length === 0) return null;
  const hours = await db
    .from('zappi_hours')
    .select('timestamp', 'charge_green', 'charge_boost', 'grid_import')
    .whereBetween('day', [chargerDays[0], chargerDays.at(-1)!])
    .whereRaw('charge_green + charge_boost > 0');
  const petrol = await loadPetrol();
  return {
    ...sumCarCharging(hours, rateOf, petrol),
    petrol: petrol && { electricCar: petrol.electricCar, petrolCar: petrol.petrolCar },
    daysWithoutReadings: chargerDays.filter((day) => !measured.has(day)).length,
  };
}

export async function getInsights(period?: string): Promise<Insights | null> {
  const stored = await storedRange();
  if (!stored) return null;
  const years = getDateArray(stored).map((day) => day.slice(0, 4));
  const requested = period ? periodRange(period) : stored;
  // The time before the first reading and after the last one is not a gap.
  const range = {
    startDate: requested.startDate > stored.startDate ? requested.startDate : stored.startDate,
    endDate: requested.endDate < stored.endDate ? requested.endDate : stored.endDate,
  };

  const bills = await Bill.query()
    .if(period, (query) =>
      query.where('startDate', '<=', requested.endDate).where('endDate', '>=', requested.startDate),
    )
    .orderBy('startDate');
  const loaded = {
    startDate: [range.startDate, ...bills.map(({ startDate }) => startDate)].toSorted()[0],
    endDate: [range.endDate, ...bills.map(({ endDate }) => endDate)].toSorted().at(-1)!,
  };

  const { rates, batteryDays, solarOnlyDays, solarOnlyReadings } = await loadEnergyDays(loaded, [
    ...COSTED_METERS,
    'Purchased',
  ]);
  const rateOf = (day: string) => rates.find(({ startDate, endDate }) => startDate <= day && day <= endDate);
  const hours = new Map<string, HourFlows[]>();
  for (const [day, readings] of Map.groupBy(solarOnlyReadings, (reading) => reading.day)) {
    hours.set(day, solarEdgeFlows(readings, rateOf(day)));
  }
  for (const { totals, samples } of batteryDays) {
    hours.set(totals.day, batteryFlows(totals, samples, rateOf(totals.day)));
  }
  const missing = new Set(findDaysWithoutReadings(solarOnlyReadings, solarOnlyDays));

  const daily = new Map([...hours].map(([day, flows]) => [day, sumFlows(flows)]));
  const summarize = (days: string[]) => ({
    ...sumFlows(days.flatMap((day) => daily.get(day) ?? [])),
    days: days.length,
    daysWithoutReadings: days.filter((day) => missing.has(day)).length,
  });

  const days = getDateArray(range);
  const estimates = await loadEstimates(missing.intersection(new Set(days)));
  const estimatedDays = estimates.flatMap(({ savings }) => [...savings].map(([day, saving]) => ({ day, saving })));
  const savingByDay = new Map(estimatedDays.map(({ day, saving }) => [day, saving]));
  const estimatedSaving = (group: string[]) => group.reduce((sum, day) => sum + (savingByDay.get(day) ?? 0), 0);

  const cost = env.get('SYSTEM_COST_IN_DOLLARS');
  const daySavings = [...daily]
    .filter(([day]) => rateOf(day))
    .map(([day, flows]) => ({ day, saving: flows.solarSaving + flows.batterySaving + flows.feedInSaving }));

  const keyLength = period && period.length >= 7 ? 10 : 7;
  const buckets =
    period?.length === 10
      ? (hours.get(period) ?? []).map(({ timestamp, ...flows }) => ({
          key: timestamp,
          ...flows,
          days: 1,
          daysWithoutReadings: 0,
          estimatedSaving: 0,
        }))
      : [...Map.groupBy(days, (day) => day.slice(0, keyLength))].map(([key, group]) => ({
          key,
          ...summarize(group),
          estimatedSaving: estimatedSaving(group),
        }));

  return {
    breakEven: cost && !period ? estimateBreakEven(cost, [...daySavings, ...estimatedDays], stored.endDate) : null,
    estimates: estimates.map(({ name, savings, test }) => ({
      name,
      days: savings.size,
      saving: estimatedSaving([...savings.keys()]),
      test,
    })),
    car: await loadCar(days, rateOf),
    period: period ?? null,
    years: [...new Set(years)],
    buckets,
    totals: sumFlows(days.flatMap((day) => daily.get(day) ?? [])),
    days: days.length,
    batteryDays: batteryDays.filter(({ totals }) => days.includes(totals.day)).length,
    daysWithoutReadings: days.filter((day) => missing.has(day)).length,
    daysWithoutRate: days.filter((day) => daily.has(day) && !rateOf(day)).length,
    bills: bills.map((bill) => {
      const billDays = getDateArray(bill);
      const { gridImport, solarToGrid, solarSaving, batterySaving, feedInSaving, ...counts } = summarize(billDays);
      return {
        retailer: bill.retailer,
        startDate: bill.startDate,
        endDate: bill.endDate,
        amount: bill.amountInDollars,
        billedImport: bill.gridImportInKwh,
        billedFeedIn: bill.feedInInKwh,
        note: bill.note,
        days: counts.days,
        daysWithoutReadings: counts.daysWithoutReadings,
        daysWithoutRate: billDays.filter((day) => daily.has(day) && !rateOf(day)).length,
        gridImport,
        solarToGrid,
        saving: solarSaving + batterySaving + feedInSaving,
      };
    }),
  };
}
