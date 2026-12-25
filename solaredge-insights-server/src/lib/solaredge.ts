import { DateTime } from 'luxon';
import type { MeterReading } from './costs.js';
import { getDateArray } from './dates.js';

interface EnergySeries {
  unit: string;
  values: Array<{ timestamp: string; value: number | null }>;
}

export interface MeterTelemetry {
  meters: Record<string, { exportEnergy?: EnergySeries; importEnergy?: EnergySeries }>;
}

export interface DayEnergy {
  production: EnergySeries[];
  feedIn: EnergySeries[];
  purchased: EnergySeries[];
}

export interface SolarEdgeSite {
  baseUrl: string;
  siteId: string;
  timeZone: string;
  getAccessToken: (rejectedToken?: string) => Promise<string>;
}

const MAX_HOURS_PER_REQUEST = 24;

const WATT_HOURS = new Map([
  ['WH', 1],
  ['KWH', 1000],
  ['MWH', 1_000_000],
]);

export class SolarEdgeRequestError extends Error {
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(resource: string, { status, headers }: Response) {
    // SolarEdge sends retry-after for the limit per minute, but not when the credits of the month are used.
    const retryAfter = Number(headers.get('retry-after'));
    const outOfCredits = status === 429 && !retryAfter && Number(headers.get('x-ratelimit-remaining-minute')) > 0;
    super(
      `SolarEdge ${resource} request failed with HTTP status ${status}${outOfCredits ? ': the monthly credits are used' : ''}`,
    );
    this.name = 'SolarEdgeRequestError';
    this.retryable = status >= 500 || (status === 429 && !outOfCredits);
    if (status === 429 && retryAfter > 0) this.retryAfterSeconds = retryAfter;
  }
}

async function get<T>(
  site: SolarEdgeSite,
  resource: string,
  from: DateTime,
  to: DateTime,
  resolution = 'HOUR',
): Promise<T> {
  const url = new URL(`/v2/sites/${encodeURIComponent(site.siteId)}/${resource}`, site.baseUrl);
  url.search = new URLSearchParams({
    from: from.toUTC().toISO({ suppressMilliseconds: true })!,
    to: to.toUTC().toISO({ suppressMilliseconds: true })!,
    resolution,
  }).toString();

  const send = (token: string) =>
    fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });

  const token = await site.getAccessToken();
  let response = await send(token);
  if (response.status === 401) response = await send(await site.getAccessToken(token));
  if (!response.ok) throw new SolarEdgeRequestError(resource, response);
  return (await response.json()) as T;
}

async function addEnergy(energy: DayEnergy, site: SolarEdgeSite, from: DateTime, to: DateTime, resolution?: string) {
  energy.production.push(await get<EnergySeries>(site, 'energy', from, to, resolution));
  const { meters } = await get<MeterTelemetry>(site, 'meters/telemetry', from, to, resolution);
  energy.feedIn.push(...Object.values(meters).flatMap(({ exportEnergy }) => exportEnergy ?? []));
  energy.purchased.push(...Object.values(meters).flatMap(({ importEnergy }) => importEnergy ?? []));
}

export async function fetchDayEnergy(site: SolarEdgeSite, day: string): Promise<DayEnergy> {
  const start = DateTime.fromISO(day, { zone: site.timeZone });
  const end = DateTime.min(start.plus({ days: 1 }), DateTime.now().setZone(site.timeZone));
  const energy: DayEnergy = { production: [], feedIn: [], purchased: [] };

  // The day on which daylight saving ends has 25 hours, so it needs a second request.
  for (let from = start; from < end; from = from.plus({ hours: MAX_HOURS_PER_REQUEST })) {
    const to = DateTime.min(from.plus({ hours: MAX_HOURS_PER_REQUEST }), end);
    await addEnergy(energy, site, from, to);
  }
  return energy;
}

function sumByLocalHour(series: EnergySeries[], timeZone: string): Map<string, number> {
  const hours = new Map<string, number>();
  for (const { unit, values } of series) {
    const wattHours = WATT_HOURS.get(unit);
    if (!wattHours) throw new Error(`SolarEdge sent energy in an unknown unit: ${unit}`);
    for (const { timestamp, value } of values) {
      if (value === null) continue;
      // The hour that repeats when daylight saving ends has one local timestamp, so its two values are added.
      const hour = DateTime.fromISO(timestamp, { zone: timeZone }).toFormat('yyyy-MM-dd HH:00:00');
      hours.set(hour, (hours.get(hour) ?? 0) + value * wattHours);
    }
  }
  return hours;
}

export function toMeterReadings(energy: DayEnergy, day: string, timeZone: string): MeterReading[] {
  const production = sumByLocalHour(energy.production, timeZone);
  const feedIn = sumByLocalHour(energy.feedIn, timeZone);
  const purchased = sumByLocalHour(energy.purchased, timeZone);
  const readings: MeterReading[] = [];

  const start = DateTime.fromISO(day, { zone: timeZone });
  const hours = new Set<string>();
  for (let hour = start; hour < start.plus({ days: 1 }); hour = hour.plus({ hours: 1 })) {
    hours.add(hour.toFormat('yyyy-MM-dd HH:00:00'));
  }

  for (const timestamp of hours) {
    const exported = feedIn.get(timestamp) ?? null;
    // SolarEdge sends no production at night. With an export in the same hour, a missing value is a gap.
    const produced = production.get(timestamp) ?? (exported === 0 ? 0 : null);
    const selfConsumed = produced === null || exported === null ? null : Math.max(0, produced - exported);
    readings.push(
      { meterType: 'Production', timestamp, value: produced },
      { meterType: 'FeedIn', timestamp, value: exported },
      { meterType: 'SelfConsumption', timestamp, value: selfConsumed },
      { meterType: 'Purchased', timestamp, value: purchased.get(timestamp) ?? null },
    );
  }
  return readings;
}

export interface SolarDayTotals {
  day: string;
  production: number | null;
  feedIn: number | null;
  purchased: number | null;
}

// SolarEdge keeps the daily totals for the life of the site, and sends one month for each request.
export async function fetchMonthTotals(site: SolarEdgeSite, month: string): Promise<SolarDayTotals[]> {
  const start = DateTime.fromISO(month, { zone: site.timeZone });
  const end = DateTime.min(start.plus({ months: 1 }), DateTime.now().setZone(site.timeZone));
  const energy: DayEnergy = { production: [], feedIn: [], purchased: [] };
  await addEnergy(energy, site, start, end, 'DAY');

  const byDay = (series: EnergySeries[]) =>
    new Map([...sumByLocalHour(series, site.timeZone)].map(([hour, value]) => [hour.slice(0, 10), value]));
  const [production, feedIn, purchased] = [energy.production, energy.feedIn, energy.purchased].map(byDay);
  return getDateArray({ startDate: start.toISODate()!, endDate: end.minus({ milliseconds: 1 }).toISODate()! }).map(
    (day) => ({
      day,
      production: production.get(day) ?? null,
      feedIn: feedIn.get(day) ?? null,
      purchased: purchased.get(day) ?? null,
    }),
  );
}
