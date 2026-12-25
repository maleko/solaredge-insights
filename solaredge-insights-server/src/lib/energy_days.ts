import env from '#start/env';
import db from '@adonisjs/lucid/services/db';
import ElectricRate from '#models/electric_rate';
import FranklinDay from '#models/franklin_day';
import FranklinPowerSample from '#models/franklin_power_sample';
import Reading from '#models/reading';
import { type BatterySample, isUsableBatteryDay } from './battery_costs.js';
import { type EstimateTest, estimateSaving, testEstimates } from './battery_estimates.js';
import { type DateRange, getDateArray } from './dates.js';

export async function loadEnergyDays({ startDate, endDate }: DateRange, meterTypes: string[]) {
  const days = [startDate, endDate] as [string, string];
  const rates = await ElectricRate.query().where('startDate', '<=', endDate).where('endDate', '>=', startDate);
  const powerSamples = await FranklinPowerSample.query().whereBetween('day', days);
  const samples = Map.groupBy(powerSamples, ({ day }) => day);
  const franklinDays = await FranklinDay.query().whereBetween('day', days);
  const batteryDays = franklinDays
    .filter((totals) => isUsableBatteryDay(totals) && samples.has(totals.day))
    .map((totals) => ({ totals, samples: samples.get(totals.day)! }));

  // Each day comes from one source, so energy that both systems measure is counted once.
  const solarOnlyDays = new Set(getDateArray({ startDate, endDate })).difference(
    new Set(batteryDays.map(({ totals }) => totals.day)),
  );
  const readings = await Reading.query()
    .where('siteId', env.get('SITE_ID'))
    .whereBetween('day', days)
    .whereIn('meterType', meterTypes);

  return {
    rates,
    batteryDays,
    solarOnlyDays: [...solarOnlyDays],
    solarOnlyReadings: readings.filter(({ day }) => solarOnlyDays.has(day)),
  };
}

export interface BatteryEstimates {
  savings: Map<string, number>;
  test: EstimateTest;
}

export async function loadBatteryEstimates(daysWithoutReadings: Set<string>): Promise<BatteryEstimates | null> {
  const columns = FranklinDay.$columnsDefinitions.keys().filter((name) => !name.startsWith('raw'));
  const franklinDays = await FranklinDay.query().select(...columns);
  const totals = franklinDays.filter(isUsableBatteryDay);
  const hours: Array<BatterySample & { day: string }> = await db
    .from('franklin_power_samples')
    .select('day', db.raw("substr(timestamp, 1, 13) || ':00:00' as timestamp"))
    .sum({ home: 'home', gridImport: 'grid_import', gridExport: 'grid_export', generator: 'generator', v2L: 'v2l' })
    .groupByRaw('day, substr(timestamp, 1, 13)');
  const samples = Map.groupBy(hours, ({ day }) => day);
  const rates = await ElectricRate.all();
  const priced = totals.filter(({ day }) => rates.some(({ startDate, endDate }) => startDate <= day && day <= endDate));
  const references = priced
    .filter(({ day }) => samples.has(day))
    .map((day) => ({ totals: day, samples: samples.get(day.day)! }));
  const estimated = priced.filter(({ day }) => daysWithoutReadings.has(day) && !samples.has(day));
  if (references.length === 0 || estimated.length === 0) return null;

  return {
    savings: new Map(estimated.map((day) => [day.day, estimateSaving(day, references, rates)])),
    test: testEstimates(
      estimated.map(({ day }) => day),
      references,
      rates,
    ),
  };
}
