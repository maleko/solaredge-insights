import { ApplicationFailure } from '@temporalio/common';
import db from '@adonisjs/lucid/services/db';
import env from '#start/env';
import Reading from '#models/reading';
import { COSTED_METERS } from '#lib/costs';
import { type DateRange, getDateArray } from '#lib/dates';
import { siteToday } from '#lib/site';
import { SolarEdgeRequestError, type SolarReading, fetchEnergyDetails, toMeterReadings } from '#lib/solaredge';
import type { RunInput } from '#temporal/types';

const ROWS_PER_INSERT = 400;

async function findCompleteDays(siteId: string, { startDate, endDate }: DateRange): Promise<Set<string>> {
  // An inverter can upload its readings late, so a day is complete only when it was retrieved two days later with no gaps.
  const rows = await Reading.query()
    .select('day')
    .where('siteId', siteId)
    .whereBetween('day', [startDate, endDate])
    .whereIn('meterType', COSTED_METERS)
    .groupBy('day')
    .havingRaw("min(retrieved_on) >= date(day, '+2 days')")
    .havingRaw('count(value) = count(*)')
    .havingRaw('count(distinct meter_type) = ?', [COSTED_METERS.length]);
  return new Set(rows.map(({ day }) => day));
}

async function requestReadings(siteId: string, range: DateRange): Promise<SolarReading> {
  try {
    return await fetchEnergyDetails(
      { baseUrl: env.get('BASE_SOLAREDGE_URL'), siteId, apiKey: env.get('API_KEY').release() },
      range,
    );
  } catch (error) {
    if (error instanceof SolarEdgeRequestError && error.status < 500 && error.status !== 429) {
      throw ApplicationFailure.nonRetryable(error.message, error.name);
    }
    throw error;
  }
}

export async function retrieveReadings({ startDate, endDate, refresh }: RunInput): Promise<DateRange | null> {
  const siteId = env.get('SITE_ID');
  const today = siteToday();

  const completeDays = refresh ? new Set<string>() : await findCompleteDays(siteId, { startDate, endDate });
  const missingDays = getDateArray({ startDate, endDate }).filter((day) => day <= today && !completeDays.has(day));
  if (missingDays.length === 0) return null;

  const range = { startDate: missingDays[0], endDate: missingDays[missingDays.length - 1] };
  const rows = toMeterReadings(await requestReadings(siteId, range), range).map((reading) => ({
    site_id: siteId,
    meter_type: reading.meterType,
    timestamp: reading.timestamp,
    day: reading.timestamp.slice(0, 10),
    value: reading.value,
    retrieved_on: today,
  }));

  await db.transaction(async (trx) => {
    for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
      await trx
        .insertQuery()
        .table('readings')
        .multiInsert(rows.slice(start, start + ROWS_PER_INSERT))
        .onConflict(['site_id', 'meter_type', 'timestamp'])
        .merge(['value', 'retrieved_on']);
    }
  });

  return range;
}
