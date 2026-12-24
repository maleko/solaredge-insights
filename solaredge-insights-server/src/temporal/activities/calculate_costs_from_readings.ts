import { calculateBatteryCosts } from '#lib/battery_costs';
import { COSTED_METERS, addCosts, calculateCosts, findDaysWithoutReadings } from '#lib/costs';
import type { DateRange } from '#lib/dates';
import { loadEnergyDays } from '#lib/energy_days';
import type { RangeCosts } from '#temporal/types';

export async function calculateCostsFromReadings(range: DateRange): Promise<RangeCosts> {
  const { rates, batteryDays, solarOnlyDays, solarOnlyReadings } = await loadEnergyDays(range, COSTED_METERS);
  const costs = batteryDays.map(({ totals, samples }) => calculateBatteryCosts(totals, samples, rates));
  return {
    ...[calculateCosts(solarOnlyReadings, rates), ...costs].reduce(addCosts),
    batteryDays: batteryDays.length,
    daysWithoutReadings: findDaysWithoutReadings(solarOnlyReadings, solarOnlyDays),
  };
}
