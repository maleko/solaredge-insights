import { type BatteryDay, type BatterySample, spread } from './battery_costs.js';
import { type MeterReading, getCost, getFeedInCost } from './costs.js';
import type { RatePeriod } from './rates.js';

export interface EnergyFlows {
  solarToHome: number;
  solarToBattery: number;
  solarToGrid: number;
  batteryToHome: number;
  gridToHome: number;
  gridImport: number;
}

export interface Money {
  solarSaving: number;
  batterySaving: number;
  feedInSaving: number;
  gridCost: number;
  freeGridImport: number;
}

export type Flows = EnergyFlows & Money;

export interface HourFlows extends Flows {
  timestamp: string;
}

export const NO_FLOWS: Flows = {
  solarToHome: 0,
  solarToBattery: 0,
  solarToGrid: 0,
  batteryToHome: 0,
  gridToHome: 0,
  gridImport: 0,
  solarSaving: 0,
  batterySaving: 0,
  feedInSaving: 0,
  gridCost: 0,
  freeGridImport: 0,
};

const FLOW_KEYS = Object.keys(NO_FLOWS) as Array<keyof Flows>;

export function sumFlows(items: Flows[]): Flows {
  const total = { ...NO_FLOWS };
  for (const item of items) for (const key of FLOW_KEYS) total[key] += item[key];
  return total;
}

function price(energy: EnergyFlows, notFromGrid: number, timestamp: string, rate: RatePeriod | undefined): Money {
  if (!rate) return { solarSaving: 0, batterySaving: 0, feedInSaving: 0, gridCost: 0, freeGridImport: 0 };
  const cost = getCost(rate, timestamp);
  return {
    solarSaving: energy.solarToHome * cost,
    // Negative while the battery charges from the grid.
    batterySaving: (notFromGrid - energy.solarToHome) * cost,
    feedInSaving: energy.solarToGrid * getFeedInCost(rate, timestamp),
    gridCost: energy.gridImport * cost,
    freeGridImport: cost === 0 ? energy.gridImport : 0,
  };
}

export function solarEdgeFlows(readings: MeterReading[], rate: RatePeriod | undefined): HourFlows[] {
  return [...Map.groupBy(readings, ({ timestamp }) => timestamp)].map(([timestamp, meters]) => {
    const kWh = (type: string) => (meters.find(({ meterType }) => meterType === type)?.value ?? 0) / 1000;
    const solarToHome = kWh('SelfConsumption');
    const gridImport = kWh('Purchased');
    const energy = {
      solarToHome,
      solarToBattery: 0,
      solarToGrid: kWh('FeedIn'),
      batteryToHome: 0,
      gridToHome: gridImport,
      gridImport,
    };
    return { timestamp, ...energy, ...price(energy, solarToHome, timestamp, rate) };
  });
}

export function batteryFlows(
  totals: BatteryDay & { solar: number | null; batteryDischarge: number | null },
  samples: Array<BatterySample & { solar: number | null; batteryDischarge: number | null }>,
  rate: RatePeriod | undefined,
): HourFlows[] {
  const shape = (total: number | null, pick: (sample: (typeof samples)[number]) => number | null) =>
    spread(total, samples.map(pick));
  const solar = shape(totals.solar, (sample) => sample.solar);
  const home = shape(totals.home, (sample) => sample.home);
  const gridImport = shape(totals.gridImport, (sample) => sample.gridImport);
  const gridExport = shape(totals.gridExport, (sample) => sample.gridExport);
  const discharge = shape(totals.batteryDischarge, (sample) => sample.batteryDischarge);
  const other = shape(
    (totals.generator ?? 0) + (totals.v2LExport ?? 0) + (totals.v2LImport ?? 0),
    (sample) => (sample.generator ?? 0) + (sample.v2L ?? 0),
  );

  const parts = samples.map(({ timestamp }, index) => {
    // FranklinWH does not say where each kWh went, so the home takes solar first, then the battery, then the grid.
    const solarToHome = Math.min(home[index], Math.max(0, solar[index] - gridExport[index]));
    const batteryToHome = Math.min(home[index] - solarToHome, discharge[index]);
    const energy = {
      solarToHome,
      solarToBattery: Math.max(0, solar[index] - gridExport[index] - solarToHome),
      solarToGrid: gridExport[index],
      batteryToHome,
      gridToHome: Math.min(home[index] - solarToHome - batteryToHome, gridImport[index]),
      gridImport: gridImport[index],
    };
    const notFromGrid = home[index] - gridImport[index] - other[index];
    return { timestamp, ...energy, ...price(energy, notFromGrid, timestamp, rate) };
  });

  return [...Map.groupBy(parts, ({ timestamp }) => `${timestamp.slice(0, 13)}:00:00`)].map(([timestamp, hour]) => ({
    timestamp,
    ...sumFlows(hour),
  }));
}
