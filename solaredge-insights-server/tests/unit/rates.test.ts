import { readFile } from 'node:fs/promises';
import app from '@adonisjs/core/services/app';
import { test } from '@japa/runner';
import { assertValidRates, bandHoursAt, findRate } from '#lib/rates';
import { buildRate } from '../helpers.js';

const { schedule } = buildRate();

test.group('rates', () => {
  test('hour {hour} is {band}')
    .with([
      { hour: 0, band: 'offPeak' },
      { hour: 7, band: 'offPeak' },
      { hour: 8, band: 'shoulder' },
      { hour: 14, band: 'shoulder' },
      { hour: 15, band: 'peak' },
      { hour: 21, band: 'peak' },
      { hour: 22, band: 'shoulder' },
      { hour: 23, band: 'offPeak' },
    ])
    .run(({ assert }, { hour, band }) => {
      assert.equal(bandHoursAt(schedule, 'weekdays', hour).band, band);
    });

  test('finds a rate on the last day of its period', ({ assert }) => {
    const rate = buildRate();
    assert.equal(findRate([rate], '2021-12-31'), rate);
  });

  test('reports a date with no matching rate', ({ assert }) => {
    assert.throws(() => findRate([buildRate()], '2022-01-01'), /No electric rate covers 2022-01-01/);
  });

  test('rejects a schedule with an overlapping hour', ({ assert }) => {
    const rate = buildRate({ schedule: [...schedule, { band: 'peak', from: 7, to: 8 }] });
    assert.throws(() => assertValidRates([rate]), /hour 7 on weekdays is in 2 bands/);
  });

  test('rejects a schedule with a missing hour', ({ assert }) => {
    const rate = buildRate({ schedule: [{ band: 'peak', from: 1, to: 24 }] });
    assert.throws(() => assertValidRates([rate]), /hour 0 on weekdays is in 0 bands/);
  });

  test('rejects a schedule with a gap on weekends', ({ assert }) => {
    const rate = buildRate({ schedule: [{ band: 'peak', from: 0, to: 24, days: 'weekdays' }] });
    assert.throws(() => assertValidRates([rate]), /hour 0 on weekends is in 0 bands/);
  });

  test('accepts a schedule with one band all day', ({ assert }) => {
    const rate = buildRate({ schedule: [{ band: 'peak', from: 0, to: 24 }] });
    assert.doesNotThrow(() => assertValidRates([rate]));
  });

  test('rejects overlapping rate periods', ({ assert }) => {
    const next = buildRate({ startDate: '2021-12-31', endDate: '2022-06-30' });
    assert.throws(() => assertValidRates([next, buildRate()]), /overlaps/);
  });

  test('ships a valid example rates file', async ({ assert }) => {
    const rates = JSON.parse(await readFile(app.makePath('data/rates.example.json'), 'utf8'));
    assert.doesNotThrow(() => assertValidRates(rates));
  });
});
