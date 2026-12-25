import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import { siteToday } from '#lib/site';
import FranklinDay from '#models/franklin_day';
import FranklinPowerSample from '#models/franklin_power_sample';
import { storeFranklinDay } from '#temporal/activities/index';
import { buildFranklinPower, buildFranklinTotals } from '../helpers.js';

test.group('storeFranklinDay', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('stores a day with fewer than 288 samples', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    assert.lengthOf(await FranklinPowerSample.all(), 3);
  });

  test('stores a full day of samples', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(288), buildFranklinTotals());
    assert.lengthOf(await FranklinPowerSample.all(), 288);
  });

  test('creates no duplicate samples when a day is stored twice', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    assert.lengthOf(await FranklinPowerSample.all(), 3);
  });

  test('creates no duplicate totals when a day is stored twice', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    assert.lengthOf(await FranklinDay.all(), 1);
  });

  test('stores the daily totals', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    assert.equal((await FranklinDay.firstOrFail()).gridImport, 34.18);
  });

  test('stores the raw reply', async ({ assert }) => {
    const totals = buildFranklinTotals();
    await storeFranklinDay(buildFranklinPower(3), totals);
    assert.deepEqual(JSON.parse((await FranklinDay.firstOrFail()).rawTotals), totals.raw);
  });

  test('stores a day with no samples and no totals', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(0), { ...buildFranklinTotals(), totals: null });
    assert.isNull((await FranklinDay.firstOrFail()).solar);
  });

  test('replaces the samples of a day', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(2), buildFranklinTotals());
    await storeFranklinDay(buildFranklinPower(5), buildFranklinTotals());
    assert.lengthOf(await FranklinPowerSample.all(), 5);
  });

  test('keeps the stored samples when a later reply has fewer', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(5), buildFranklinTotals());
    await storeFranklinDay(buildFranklinPower(2), buildFranklinTotals());
    assert.lengthOf(await FranklinPowerSample.all(), 5);
  });

  test('keeps the raw totals with the stored totals when a later reply is empty', async ({ assert }) => {
    const totals = buildFranklinTotals();
    await storeFranklinDay(buildFranklinPower(3), totals);
    await storeFranklinDay(buildFranklinPower(3), { ...totals, totals: null, raw: {} });
    assert.deepEqual(JSON.parse((await FranklinDay.firstOrFail()).rawTotals), totals.raw);
  });

  test('keeps the stored day when a later reply is empty', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    await storeFranklinDay(buildFranklinPower(0), { ...buildFranklinTotals(), totals: null, raw: {} });
    assert.lengthOf(await FranklinPowerSample.all(), 3);
  });

  test('stores the site-local date of the pull', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3), buildFranklinTotals());
    assert.equal((await FranklinDay.firstOrFail()).retrievedOn, siteToday());
  });

  test('stores a missing sample value as null', async ({ assert }) => {
    const power = buildFranklinPower(1);
    power.samples[0].battery_soc = null;
    await storeFranklinDay(power, buildFranklinTotals());
    assert.isNull((await FranklinPowerSample.firstOrFail()).batterySoc);
  });
});
