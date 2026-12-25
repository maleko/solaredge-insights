import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import { importRates } from '#lib/import_rates';
import type { Schedule } from '#lib/rates';
import ElectricRate from '#models/electric_rate';
import { buildRate, captureError } from '../helpers.js';

test.group('importRates', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('stores the prices of a schedule entry', async ({ assert }) => {
    const schedule: Schedule = [{ band: 'peak', from: 0, to: 24, costInDollars: 0, feedInCostInDollars: 0.03 }];
    await importRates(JSON.stringify([buildRate({ schedule })]));
    assert.deepEqual((await ElectricRate.firstOrFail()).schedule, schedule);
  });

  test('stores the days of a schedule entry', async ({ assert }) => {
    const schedule: Schedule = [
      { band: 'peak', from: 0, to: 24, days: 'weekdays' },
      { band: 'offPeak', from: 0, to: 24, days: 'weekends' },
    ];
    await importRates(JSON.stringify([buildRate({ schedule })]));
    assert.deepEqual((await ElectricRate.firstOrFail()).schedule, schedule);
  });

  test('stores the schedule of a rate', async ({ assert }) => {
    await importRates(JSON.stringify([buildRate()]));
    assert.deepEqual((await ElectricRate.firstOrFail()).schedule, buildRate().schedule);
  });

  test('replaces the stored rates', async ({ assert }) => {
    await importRates(JSON.stringify([buildRate()]));
    await importRates(JSON.stringify([buildRate()]));
    assert.lengthOf(await ElectricRate.all(), 1);
  });

  test('keeps the stored rates when the new file is invalid', async ({ assert }) => {
    await importRates(JSON.stringify([buildRate()]));
    await captureError(() => importRates(JSON.stringify([buildRate({ schedule: [] })])));
    assert.lengthOf(await ElectricRate.all(), 1);
  });

  test('names the field that is invalid', async ({ assert }) => {
    const error = await captureError(() => importRates(JSON.stringify([buildRate({ startDate: '01/01/2021' })])));
    assert.include(error.message, 'rates.0.startDate');
  });
});
