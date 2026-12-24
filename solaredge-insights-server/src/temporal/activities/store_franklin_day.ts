import db from '@adonisjs/lucid/services/db';
import type { FranklinDailyTotalsResult, FranklinPowerSamplesResult } from '#temporal/types';

export async function storeFranklinDay(
  { date, samples, raw: rawPower }: FranklinPowerSamplesResult,
  { totals, raw: rawTotals }: FranklinDailyTotalsResult,
): Promise<void> {
  await db.transaction(async (trx) => {
    if (samples.length > 0) {
      // When daylight saving ends, the repeated hour keeps only its second set of samples. The raw reply has both.
      await trx
        .insertQuery()
        .table('franklin_power_samples')
        .multiInsert(samples.map(({ ts, ...sample }) => ({ ...sample, timestamp: ts, day: date })))
        .onConflict('timestamp')
        .merge();
    }

    await trx
      .insertQuery()
      .table('franklin_days')
      .insert({ ...totals, day: date, raw_power: JSON.stringify(rawPower), raw_totals: JSON.stringify(rawTotals) })
      .onConflict('day')
      .merge();
  });
}
