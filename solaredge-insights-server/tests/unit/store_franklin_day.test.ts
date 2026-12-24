import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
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
});
