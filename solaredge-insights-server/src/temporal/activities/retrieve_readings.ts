import { ApplicationFailure } from '@temporalio/common';
import db from '@adonisjs/lucid/services/db';
import env from '#start/env';
import Reading from '#models/reading';
import { COSTED_METERS } from '#lib/costs';
import { getDateArray } from '#lib/dates';
import { siteToday, siteYearAgo } from '#lib/site';
import {
  type SolarEdgeSite,
  SolarEdgeRequestError,
  fetchDayEnergy,
  fetchMonthTotals,
  toMeterReadings,
} from '#lib/solaredge';
import { SolarEdgeConnectionError, getAccessToken } from '#lib/solaredge_auth';
import SolaredgeDay from '#models/solaredge_day';
import type { DateRange } from '#lib/dates';
import type { RunInput } from '#temporal/types';

export async function findDaysToRetrieve({ startDate, endDate, refresh }: RunInput): Promise<string[]> {
  const today = siteToday();
  // SolarEdge rejects an hourly request that starts more than one year ago.
  const oldest = siteYearAgo();
  const days = getDateArray({ startDate, endDate }).filter((day) => day > oldest && day <= today);
  if (refresh) return days;

  // An inverter can upload its readings late. A gap that is still there after 14 days is accepted.
  const rows = await Reading.query()
    .select('day')
    .where('siteId', env.get('SITE_ID'))
    .whereBetween('day', [startDate, endDate])
    .whereIn('meterType', COSTED_METERS)
    .groupBy('day')
    .havingRaw("min(retrieved_on) >= date(day, case when count(value) = count(*) then '+2 days' else '+14 days' end)");
  const complete = new Set(rows.map(({ day }) => day));
  return days.filter((day) => !complete.has(day));
}

async function request<T>(
  fetchEnergy: (site: SolarEdgeSite, period: string) => Promise<T>,
  period: string,
): Promise<T> {
  try {
    return await fetchEnergy(
      {
        baseUrl: env.get('BASE_SOLAREDGE_URL'),
        siteId: env.get('SITE_ID'),
        timeZone: env.get('SITE_TIMEZONE'),
        getAccessToken,
      },
      period,
    );
  } catch (error) {
    if (error instanceof SolarEdgeConnectionError) throw ApplicationFailure.nonRetryable(error.message, error.name);
    if (error instanceof SolarEdgeRequestError) {
      throw ApplicationFailure.create({
        message: error.message,
        type: error.name,
        nonRetryable: !error.retryable,
        nextRetryDelay: error.retryAfterSeconds ? `${error.retryAfterSeconds} seconds` : undefined,
      });
    }
    throw error;
  }
}

export async function retrieveReadings(day: string): Promise<void> {
  const siteId = env.get('SITE_ID');
  const today = siteToday();
  const rows = toMeterReadings(await request(fetchDayEnergy, day), day, env.get('SITE_TIMEZONE')).map((reading) => ({
    site_id: siteId,
    meter_type: reading.meterType,
    timestamp: reading.timestamp,
    day,
    value: reading.value,
    retrieved_on: today,
  }));

  await db
    .insertQuery()
    .table('readings')
    .multiInsert(rows)
    .onConflict(['site_id', 'meter_type', 'timestamp'])
    .merge({
      // SolarEdge deletes old data, so an empty reply must not replace a stored value.
      value: db.raw('coalesce(excluded.value, readings.value)'),
      retrieved_on: db.raw('excluded.retrieved_on'),
    });
}

export async function findMonthsToRetrieve(range: DateRange): Promise<string[]> {
  const stored = await SolaredgeDay.query()
    .where('siteId', env.get('SITE_ID'))
    .whereRaw('retrieved_on > day')
    .whereBetween('day', [range.startDate, range.endDate]);
  const complete = new Set(stored.map(({ day }) => day));
  const missing = getDateArray(range).filter((day) => day <= siteToday() && !complete.has(day));
  return [...new Set(missing.map((day) => day.slice(0, 7)))];
}

export async function retrieveMonthTotals(month: string): Promise<void> {
  const totals = await request(fetchMonthTotals, month);
  const rows = totals.map(({ day, production, feedIn, purchased }) => ({
    site_id: env.get('SITE_ID'),
    day,
    production,
    feed_in: feedIn,
    purchased,
    retrieved_on: siteToday(),
  }));
  const keep = (column: string) => db.raw(`coalesce(excluded.${column}, solaredge_days.${column})`);
  await db
    .insertQuery()
    .table('solaredge_days')
    .multiInsert(rows)
    .onConflict(['site_id', 'day'])
    .merge({
      production: keep('production'),
      feed_in: keep('feed_in'),
      purchased: keep('purchased'),
      retrieved_on: db.raw('excluded.retrieved_on'),
    });
}
