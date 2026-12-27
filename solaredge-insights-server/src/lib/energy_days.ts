import env from '#start/env';
import db from '@adonisjs/lucid/services/db';
import type { ModelAttributes } from '@adonisjs/lucid/types/model';
import ElectricRate from '#models/electric_rate';
import FranklinDay from '#models/franklin_day';
import SolaredgeDay from '#models/solaredge_day';
import { type BatterySample, isUsableBatteryDay } from './battery_costs.js';
import { type MeterReading, getCost } from './costs.js';
import { type DateRange, getDateArray } from './dates.js';
import { type DayTotals, type EstimateTest, type ReferenceDay, estimateSaving, testEstimates } from './estimates.js';

// Plain objects without the raw replies, because the estimates read each day thousands of times.
async function loadFranklinDays(range?: [string, string]) {
  const columns = FranklinDay.$columnsDefinitions.keys().filter((name) => !name.startsWith('raw'));
  const days = await FranklinDay.query()
    .select(...columns)
    .if(range, (query) => query.whereBetween('day', range!));
  return days.map(({ $attributes }) => $attributes as Omit<ModelAttributes<FranklinDay>, 'rawPower' | 'rawTotals'>);
}

type PowerSample = BatterySample & { day: string; solar: number | null; batteryDischarge: number | null };

export async function loadEnergyDays({ startDate, endDate }: DateRange, meterTypes: string[]) {
  const days = [startDate, endDate] as [string, string];
  const rates = await ElectricRate.query().where('startDate', '<=', endDate).where('endDate', '>=', startDate);
  // Models make this load several times slower, because a year has about 100,000 samples.
  const powerSamples: PowerSample[] = await db
    .from('franklin_power_samples')
    .select('day', 'timestamp', 'solar', 'home', 'generator')
    .select({ gridImport: 'grid_import', gridExport: 'grid_export', batteryDischarge: 'battery_discharge', v2L: 'v2l' })
    .whereBetween('day', days);
  const samples = Map.groupBy(powerSamples, ({ day }) => day);
  const franklinDays = await loadFranklinDays(days);
  const batteryDays = franklinDays
    .filter((totals) => isUsableBatteryDay(totals) && samples.has(totals.day))
    .map((totals) => ({ totals, samples: samples.get(totals.day)! }));

  // Each day comes from one source, so energy that both systems measure is counted once.
  const solarOnlyDays = new Set(getDateArray({ startDate, endDate })).difference(
    new Set(batteryDays.map(({ totals }) => totals.day)),
  );
  const readings: Array<MeterReading & { day: string }> = await db
    .from('readings')
    .select('day', 'timestamp', 'value')
    .select({ meterType: 'meter_type' })
    .where('site_id', env.get('SITE_ID'))
    .whereBetween('day', days)
    .whereIn('meter_type', meterTypes);

  return {
    rates,
    batteryDays,
    solarOnlyDays: [...solarOnlyDays],
    solarOnlyReadings: readings.filter(({ day }) => solarOnlyDays.has(day)),
  };
}

export interface EstimateGroup {
  name: 'battery' | 'solar' | 'solarFreeHours';
  savings: Map<string, number>;
  test: EstimateTest;
}

type HourSample = BatterySample & { day: string };

const NO_BATTERY = {
  retrievedOn: null,
  generator: null,
  v2LExport: null,
  v2LImport: null,
  batteryCharge: null,
  batteryDischarge: null,
};

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00:00`);

async function loadBatteryReferences() {
  const franklinDays = await loadFranklinDays();
  const hours: Array<HourSample & { solar: number; missingSolar: number; spareSolar: number }> = await db
    .from('franklin_power_samples')
    .select('day', db.raw("substr(timestamp, 1, 13) || ':00:00' as timestamp"))
    .select(db.raw('sum(max(home - solar, 0)) as missingSolar'), db.raw('sum(max(solar - home, 0)) as spareSolar'))
    .sum({
      solar: 'solar',
      home: 'home',
      gridImport: 'grid_import',
      gridExport: 'grid_export',
      generator: 'generator',
      v2L: 'v2l',
    })
    .groupByRaw('day, substr(timestamp, 1, 13)');
  return {
    firstDay: franklinDays.map(({ day }) => day).toSorted()[0] ?? null,
    days: franklinDays.filter(isUsableBatteryDay),
    samples: Map.groupBy(hours, ({ day }) => day),
  };
}

type BatteryReferences = Awaited<ReturnType<typeof loadBatteryReferences>>;

// What the grid would have supplied and taken on a battery day if the home had only the panels.
function withoutBattery({ days, samples }: BatteryReferences): ReferenceDay[] {
  return days.flatMap(({ day, home, solar }) => {
    const hours = samples.get(day);
    if (!hours || !home || !solar) return [];
    const measured = hours.reduce((sum, hour) => sum + hour.solar, 0);
    const spare = hours.reduce((sum, hour) => sum + hour.spareSolar, 0);
    const gridExport = measured > 0 ? (solar * spare) / measured : 0;
    return {
      totals: { ...NO_BATTERY, day, solar, home, gridExport, gridImport: Math.max(home - (solar - gridExport), 0) },
      samples: hours.map(({ timestamp, home: used, missingSolar, spareSolar }) => ({
        timestamp,
        home: used,
        gridImport: missingSolar,
        gridExport: spareSolar,
        generator: null,
        v2L: null,
      })),
    };
  });
}

async function loadSolarReferences(firstBatteryDay: string | null): Promise<ReferenceDay[]> {
  const meter = (type: string) => db.raw(`sum(case when meter_type = '${type}' then value end) / 1000.0 as ${type}`);
  const hours: Array<{ day: string; timestamp: string } & Record<string, number | null>> = await db
    .from('readings')
    .select('day', 'timestamp', meter('SelfConsumption'), meter('Purchased'), meter('FeedIn'))
    .where('site_id', env.get('SITE_ID'))
    .if(firstBatteryDay, (query) => query.where('day', '<', firstBatteryDay!))
    .groupBy('day', 'timestamp');
  return [...Map.groupBy(hours, ({ day }) => day)].flatMap(([day, rows]) => {
    const total = (field: string) => rows.reduce((sum, row) => sum + (row[field] ?? 0), 0);
    if (rows.every(({ SelfConsumption }) => SelfConsumption === null)) return [];
    return {
      totals: {
        ...NO_BATTERY,
        day,
        solar: total('SelfConsumption') + total('FeedIn'),
        home: total('SelfConsumption') + total('Purchased'),
        gridImport: total('Purchased'),
        gridExport: total('FeedIn'),
      },
      samples: rows.map(({ timestamp, SelfConsumption, Purchased, FeedIn }) => ({
        timestamp,
        home: (SelfConsumption ?? 0) + (Purchased ?? 0),
        gridImport: Purchased,
        gridExport: FeedIn,
        generator: null,
        v2L: null,
      })),
    };
  });
}

async function loadSolarTotals(firstBatteryDay: string | null): Promise<DayTotals[]> {
  const days = await SolaredgeDay.query()
    .where('siteId', env.get('SITE_ID'))
    .whereColumn('retrievedOn', '>', 'day')
    .whereNotNull('production')
    .whereNotNull('feedIn')
    .whereNotNull('purchased')
    .if(firstBatteryDay, (query) => query.where('day', '<', firstBatteryDay!));
  return days.map(({ day, production, feedIn, purchased }) => ({
    ...NO_BATTERY,
    day,
    solar: production! / 1000,
    home: (production! - feedIn! + purchased!) / 1000,
    gridImport: purchased! / 1000,
    gridExport: feedIn! / 1000,
  }));
}

export async function loadEstimates(daysWithoutReadings: Set<string>): Promise<EstimateGroup[]> {
  if (daysWithoutReadings.size === 0) return [];
  const rates = await ElectricRate.all();
  const rateOf = (day: string) => rates.find(({ startDate, endDate }) => startDate <= day && day <= endDate);
  const hasFreeHours = (day: string) => HOURS.some((hour) => getCost(rateOf(day)!, `${day} ${hour}`) === 0);
  const isPriced = ({ day }: { day: string }) => rateOf(day) !== undefined;

  const battery = await loadBatteryReferences();
  const isMissing = (totals: DayTotals) => daysWithoutReadings.has(totals.day) && isPriced(totals);
  const batteryDays = battery.days.filter((totals) => isMissing(totals) && !battery.samples.has(totals.day));
  const solarTotals = await loadSolarTotals(battery.firstDay);
  const solarDays = solarTotals.filter(isMissing);
  const [freeHourDays, paidDays] = [
    solarDays.filter(({ day }) => hasFreeHours(day)),
    solarDays.filter(({ day }) => !hasFreeHours(day)),
  ];

  const estimate = (
    name: EstimateGroup['name'],
    days: DayTotals[],
    references: ReferenceDay[],
    isTested: (day: string) => boolean = () => true,
  ): EstimateGroup[] => {
    const priced = references.filter(({ totals }) => isPriced(totals));
    if (days.length === 0 || priced.length === 0) return [];
    return [
      {
        name,
        savings: new Map(days.map((totals) => [totals.day, estimateSaving(totals, priced, rates)])),
        test: testEstimates(
          priced.filter(({ totals }) => isTested(totals.day)),
          priced,
          rates,
        ),
      },
    ];
  };

  const batteryReferences = battery.days.flatMap((totals) => {
    const samples = battery.samples.get(totals.day);
    return samples ? { totals, samples } : [];
  });
  const batteryRates = new Set(batteryDays.map(({ day }) => rateOf(day)));
  // Free hours at midday change when the home uses energy, so days without them are not similar.
  const freeHourReferences = withoutBattery(battery).filter(
    ({ totals }) => isPriced(totals) && hasFreeHours(totals.day),
  );
  return [
    ...estimate('solar', paidDays, paidDays.length > 0 ? await loadSolarReferences(battery.firstDay) : []),
    ...estimate('solarFreeHours', freeHourDays, freeHourReferences),
    ...estimate('battery', batteryDays, batteryReferences, (day) => batteryRates.has(rateOf(day))),
  ];
}
