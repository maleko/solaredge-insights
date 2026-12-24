import db from '@adonisjs/lucid/services/db';
import { siteToday } from '#lib/site';
import type { FranklinDailyTotalsResult, FranklinPowerSamplesResult } from '#temporal/types';

export async function storeFranklinDay(
  { date, samples, raw: rawPower }: FranklinPowerSamplesResult,
  { totals, raw: rawTotals }: FranklinDailyTotalsResult,
): Promise<void> {
  const energy = Object.fromEntries(Object.entries(totals ?? {}).filter(([field]) => field !== 'day'));

  // An empty reply keeps the stored values, and their date, from an earlier pull.
  const updated = [
    ...(samples.length > 0 ? ['raw_power'] : []),
    ...(totals ? ['raw_totals', ...Object.keys(energy)] : []),
    ...(samples.length > 0 && totals ? ['retrieved_on'] : []),
  ];

  await db.transaction(async (trx) => {
    if (samples.length > 0) {
      await trx.query().from('franklin_power_samples').where('day', date).delete();
      // When daylight saving ends, the repeated hour keeps only its second set of samples. The raw reply has both.
      await trx
        .insertQuery()
        .table('franklin_power_samples')
        .multiInsert(samples.map(({ ts, ...sample }) => ({ ...sample, timestamp: ts, day: date })))
        .onConflict('timestamp')
        .merge();
    }

    const insert = trx
      .insertQuery()
      .table('franklin_days')
      .insert({
        ...energy,
        day: date,
        raw_power: JSON.stringify(rawPower),
        raw_totals: JSON.stringify(rawTotals),
        retrieved_on: siteToday(),
      })
      .onConflict('day');
    await (updated.length > 0 ? insert.merge(updated) : insert.ignore());
  });
}
