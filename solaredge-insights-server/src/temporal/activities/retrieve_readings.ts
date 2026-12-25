import { ApplicationFailure } from '@temporalio/common';
import db from '@adonisjs/lucid/services/db';
import env from '#start/env';
import Reading from '#models/reading';
import { COSTED_METERS } from '#lib/costs';
import { getDateArray } from '#lib/dates';
import { siteToday, siteYearAgo } from '#lib/site';
import { type DayEnergy, SolarEdgeRequestError, fetchDayEnergy, toMeterReadings } from '#lib/solaredge';
import { SolarEdgeConnectionError, getAccessToken } from '#lib/solaredge_auth';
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

async function requestDay(siteId: string, day: string): Promise<DayEnergy> {
  try {
    return await fetchDayEnergy(
      { baseUrl: env.get('BASE_SOLAREDGE_URL'), siteId, timeZone: env.get('SITE_TIMEZONE'), getAccessToken },
      day,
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
  const rows = toMeterReadings(await requestDay(siteId, day), day, env.get('SITE_TIMEZONE')).map((reading) => ({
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
