import env from '#start/env';
import ElectricRate from '#models/electric_rate';
import FranklinDay from '#models/franklin_day';
import FranklinPowerSample from '#models/franklin_power_sample';
import Reading from '#models/reading';
import { isUsableBatteryDay } from './battery_costs.js';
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
