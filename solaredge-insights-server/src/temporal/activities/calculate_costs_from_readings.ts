import env from '#start/env';
import ElectricRate from '#models/electric_rate';
import FranklinDay from '#models/franklin_day';
import FranklinPowerSample from '#models/franklin_power_sample';
import Reading from '#models/reading';
import { calculateBatteryCosts, isUsableBatteryDay } from '#lib/battery_costs';
import { COSTED_METERS, addCosts, calculateCosts, findDaysWithoutReadings } from '#lib/costs';
import { type DateRange, getDateArray } from '#lib/dates';
import type { RangeCosts } from '#temporal/types';

export async function calculateCostsFromReadings({ startDate, endDate }: DateRange): Promise<RangeCosts> {
  const days = [startDate, endDate] as [string, string];
  const rates = await ElectricRate.query().where('startDate', '<=', endDate).where('endDate', '>=', startDate);
  const powerSamples = await FranklinPowerSample.query().whereBetween('day', days);
  const samples = Map.groupBy(powerSamples, ({ day }) => day);
  const franklinDays = await FranklinDay.query().whereBetween('day', days);
  const batteryDays = franklinDays.filter((totals) => isUsableBatteryDay(totals) && samples.has(totals.day));

  // Each day comes from one source, so energy that both systems measure is counted once.
  const solarOnlyDays = new Set(getDateArray({ startDate, endDate })).difference(
    new Set(batteryDays.map(({ day }) => day)),
  );
  const readings = await Reading.query()
    .where('siteId', env.get('SITE_ID'))
    .whereBetween('day', days)
    .whereIn('meterType', COSTED_METERS);
  const solarOnlyReadings = readings.filter(({ day }) => solarOnlyDays.has(day));

  const costs = batteryDays.map((totals) => calculateBatteryCosts(totals, samples.get(totals.day)!, rates));
  return {
    ...[calculateCosts(solarOnlyReadings, rates), ...costs].reduce(addCosts),
    batteryDays: batteryDays.length,
    daysWithoutReadings: findDaysWithoutReadings(solarOnlyReadings, [...solarOnlyDays]),
  };
}
