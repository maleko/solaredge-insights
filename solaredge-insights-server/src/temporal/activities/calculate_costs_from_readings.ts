import env from '#start/env';
import ElectricRate from '#models/electric_rate';
import Reading from '#models/reading';
import { type Costs, calculateCosts } from '#lib/costs';
import type { DateRange } from '#lib/dates';

export async function calculateCostsFromReadings({ startDate, endDate }: DateRange): Promise<Costs> {
  const rates = await ElectricRate.query().where('startDate', '<=', endDate).where('endDate', '>=', startDate);
  const readings = await Reading.query()
    .where('siteId', env.get('SITE_ID'))
    .whereBetween('day', [startDate, endDate])
    .whereIn('meterType', ['FeedIn', 'SelfConsumption']);

  return calculateCosts(readings, rates);
}
