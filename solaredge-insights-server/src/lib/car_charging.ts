import type { ZappiHour } from './myenergi.js';
import { getCost, getFeedInCost } from './costs.js';
import { type PetrolComparison, getPetrolCost } from './petrol.js';
import type { RatePeriod } from './rates.js';

export interface CarCharging {
  own: number;
  freeGrid: number;
  paidGrid: number;
  cost: number;
  costAtReference: number;
  petrolCost: number;
}

const REFERENCE_TIME = '18:00:00';

type ChargingHour = Pick<ZappiHour, 'timestamp' | 'charge_green' | 'charge_boost' | 'grid_import'>;

export function sumCarCharging(
  hours: ChargingHour[],
  rateOf: (day: string) => RatePeriod | undefined,
  petrol: PetrolComparison | null = null,
): CarCharging {
  const total = { own: 0, freeGrid: 0, paidGrid: 0, cost: 0, costAtReference: 0, petrolCost: 0 };
  for (const { timestamp, charge_green: green, charge_boost: boost, grid_import: gridImport } of hours) {
    const day = timestamp.slice(0, 10);
    const rate = rateOf(day);
    const charge = green + boost;
    // The car is the last load to be added, so it takes the grid energy of the hour first.
    const grid = Math.min(charge, gridImport);
    const own = charge - grid;
    const cost = rate && getCost(rate, timestamp);
    total.own += own;
    total[cost === 0 ? 'freeGrid' : 'paidGrid'] += grid;
    if (!rate) continue;
    total.cost += grid * getCost(rate, timestamp) + own * getFeedInCost(rate, timestamp);
    total.costAtReference += charge * getCost(rate, `${day} ${REFERENCE_TIME}`);
    if (petrol) total.petrolCost += getPetrolCost(petrol, charge, day);
  }
  return total;
}
