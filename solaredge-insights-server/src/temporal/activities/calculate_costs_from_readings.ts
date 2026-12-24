import env from '#start/env';
import ElectricRate from '#models/electric_rate';
import Reading from '#models/reading';
import { COSTED_METERS, calculateCosts, findDaysWithoutReadings } from '#lib/costs';
import { type DateRange, getDateArray } from '#lib/dates';
import type { RangeCosts } from '#temporal/types';

export async function calculateCostsFromReadings({ startDate, endDate }: DateRange): Promise<RangeCosts> {
  const rates = await ElectricRate.query().where('startDate', '<=', endDate).where('endDate', '>=', startDate);
  const readings = await Reading.query()
    .where('siteId', env.get('SITE_ID'))
    .whereBetween('day', [startDate, endDate])
    .whereIn('meterType', COSTED_METERS);

  return {
    ...calculateCosts(readings, rates),
    daysWithoutReadings: findDaysWithoutReadings(readings, getDateArray({ startDate, endDate })),
  };
}
