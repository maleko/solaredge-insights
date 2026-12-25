import { test } from '@japa/runner';
import { calculateCosts, getCost, getFeedInCost } from '#lib/costs';
import type { Schedule } from '#lib/rates';
import { toMeterReadings } from '#lib/solaredge';
import { buildRate, readFixtureDay, useTimeZone } from '../helpers.js';

test.group('costs', () => {
  test('{time} costs {cost} per kWh')
    .with([
      { time: '15:00:00', cost: 0.3 },
      { time: '14:00:00', cost: 0.2 },
      { time: '03:00:00', cost: 0.1 },
    ])
    .run(({ assert }, { time, cost }) => {
      assert.equal(getCost(buildRate(), `2021-10-10 ${time}`), cost);
    });

  test('calculates the feed-in cost of a fixture day', async ({ assert }) => {
    const readings = toMeterReadings(await readFixtureDay(), '2021-10-10', 'Australia/Melbourne');
    assert.closeTo(calculateCosts(readings, [buildRate()]).feedInCost, 0.57615, 1e-9);
  });

  test('calculates the self-consumption cost of a fixture day', async ({ assert }) => {
    const readings = toMeterReadings(await readFixtureDay(), '2021-10-10', 'Australia/Melbourne');
    assert.closeTo(calculateCosts(readings, [buildRate()]).selfConsumptionCost, 3.6323, 1e-9);
  });

  test('uses the site-local hour when the machine is in another time zone', ({ assert, cleanup }) => {
    cleanup(useTimeZone('America/New_York'));
    assert.equal(getCost(buildRate(), '2021-10-10 15:00:00'), 0.3);
  });

  test('uses an hour that does not exist in the time zone of the machine', ({ assert, cleanup }) => {
    cleanup(useTimeZone('Australia/Melbourne'));
    const schedule = [
      { band: 'peak' as const, from: 2, to: 3 },
      { band: 'offPeak' as const, from: 3, to: 2 },
    ];
    assert.equal(getCost(buildRate({ schedule }), '2021-10-03 02:00:00'), 0.3);
  });

  test('uses the price of a schedule entry, even when it is zero', ({ assert }) => {
    const schedule: Schedule = [
      { band: 'offPeak', from: 11, to: 14, costInDollars: 0 },
      { band: 'offPeak', from: 14, to: 11 },
    ];
    assert.equal(getCost(buildRate({ schedule }), '2021-10-10 12:00:00'), 0);
  });

  test('exports at {time} earn {price}')
    .with([
      { time: '15:00:00', price: 0.05 },
      { time: '16:00:00', price: 0.03 },
    ])
    .run(({ assert }, { time, price }) => {
      const schedule: Schedule = [
        { band: 'peak', from: 16, to: 23, feedInCostInDollars: 0.03 },
        { band: 'offPeak', from: 23, to: 16 },
      ];
      assert.equal(getFeedInCost(buildRate({ schedule }), `2021-10-10 ${time}`), price);
    });

  test('{day} at 09:00 costs {cost}')
    .with([
      { day: '2021-10-08', cost: 0.3 },
      { day: '2021-10-09', cost: 0.1 },
      { day: '2021-10-10', cost: 0.1 },
      { day: '2021-10-11', cost: 0.3 },
    ])
    .run(({ assert }, { day, cost }) => {
      const schedule: Schedule = [
        { band: 'peak', from: 7, to: 23, days: 'weekdays' },
        { band: 'offPeak', from: 23, to: 7, days: 'weekdays' },
        { band: 'offPeak', from: 0, to: 24, days: 'weekends' },
      ];
      assert.equal(getCost(buildRate({ schedule }), `${day} 09:00:00`), cost);
    });

  test('ignores an hour with no value', ({ assert }) => {
    const readings = [{ meterType: 'FeedIn', timestamp: '2021-10-10 12:00:00', value: null }];
    assert.equal(calculateCosts(readings, [buildRate()]).totalCostSavings, 0);
  });

  test('reports a reading with no matching rate', ({ assert }) => {
    const readings = [{ meterType: 'FeedIn', timestamp: '2022-01-01 12:00:00', value: 1000 }];
    assert.throws(() => calculateCosts(readings, [buildRate()]), /No electric rate covers 2022-01-01/);
  });
});
