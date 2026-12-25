import { gzipSync } from 'node:zlib';
import { ApplicationFailure } from '@temporalio/common';
import db from '@adonisjs/lucid/services/db';
import env from '#start/env';
import ZappiDay from '#models/zappi_day';
import { type DateRange, getDateArray } from '#lib/dates';
import { MyenergiLoginError, type Zappi, fetchZappiDay, findZappi, toZappiHours } from '#lib/myenergi';
import { siteToday } from '#lib/site';

let zappi: Promise<Zappi> | undefined;

function account() {
  const hubSerial = env.get('MYENERGI_HUB_SERIAL');
  const apiKey = env.get('MYENERGI_API_KEY')?.release();
  if (!hubSerial || !apiKey) {
    throw ApplicationFailure.nonRetryable('Set MYENERGI_HUB_SERIAL and MYENERGI_API_KEY in .env');
  }
  return { hubSerial, apiKey };
}

export async function findZappiDaysToRetrieve(range: DateRange): Promise<string[]> {
  // The hub can upload late, so an empty day is accepted only after 14 days.
  const stored = await ZappiDay.query()
    .select('day')
    .whereBetween('day', [range.startDate, range.endDate])
    .whereRaw("retrieved_on > date(day, case when minutes > 0 then '+0 days' else '+14 days' end)");
  const complete = new Set(stored.map(({ day }) => day));
  return getDateArray(range).filter((day) => day <= siteToday() && !complete.has(day));
}

export async function retrieveZappiDay(day: string): Promise<number> {
  const timeZone = env.get('SITE_TIMEZONE');
  const signIn = account();
  let minutes;
  try {
    zappi ??= findZappi(signIn);
    minutes = await fetchZappiDay(signIn, await zappi, day, timeZone);
  } catch (error) {
    // The account can move to a different server.
    zappi = undefined;
    if (error instanceof MyenergiLoginError) throw ApplicationFailure.nonRetryable(error.message, error.name);
    throw error;
  }

  const stored = await ZappiDay.findBy('day', day);
  // myenergi can delete old data, so a shorter reply does not replace a stored day.
  if (stored && minutes.length < stored.minutes) return stored.minutes;
  await db.transaction(async (trx) => {
    await trx.query().from('zappi_hours').where('day', day).delete();
    const hours = toZappiHours(minutes, timeZone).map((hour) => ({ ...hour, day }));
    if (hours.length > 0) await trx.insertQuery().table('zappi_hours').multiInsert(hours);
    await trx
      .insertQuery()
      .table('zappi_days')
      .insert({
        day,
        minutes: minutes.length,
        raw_minutes: gzipSync(JSON.stringify(minutes)),
        retrieved_on: siteToday(),
      })
      .onConflict('day')
      .merge();
  });
  return minutes.length;
}
