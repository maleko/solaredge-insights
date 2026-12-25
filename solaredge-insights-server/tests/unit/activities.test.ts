import testUtils from '@adonisjs/core/services/test_utils';
import encryption from '@adonisjs/core/services/encryption';
import { type ApplicationFailure } from '@temporalio/common';
import { test } from '@japa/runner';
import { DateTime, Settings } from 'luxon';
import ElectricRate from '#models/electric_rate';
import FranklinDay from '#models/franklin_day';
import Reading from '#models/reading';
import SolaredgeConnection from '#models/solaredge_connection';
import SolaredgeDay from '#models/solaredge_day';
import {
  calculateCostsFromReadings,
  findDaysToRetrieve,
  findMonthsToRetrieve,
  retrieveMonthTotals,
  retrieveReadings,
  storeFranklinDay,
} from '#temporal/activities/index';
import {
  buildFranklinPower,
  buildFranklinTotals,
  buildRate,
  captureError,
  readFixtureReplies,
  stubFetch,
} from '../helpers.js';

const DAY = '2021-10-10';
const FIXTURE_DAY = { startDate: DAY, endDate: DAY };
const FIXTURE_SAVINGS = 0.57615 + 3.6323;

function setNow(time: string) {
  const now = DateTime.fromISO(time, { zone: 'Australia/Melbourne' }).toMillis();
  Settings.now = () => now;
}

async function stubFixture() {
  const { energy, meters } = await readFixtureReplies();
  return stubFetch(({ pathname }) => Response.json(pathname.endsWith('/telemetry') ? meters : energy));
}

// The two days are around the end of daylight saving, 2021-04-04.
function stubMonth(production: number[]) {
  const days = ['2021-04-03T00:00:00+11:00', '2021-04-04T00:00:00+11:00'];
  const series = (values: number[]) => ({
    unit: 'WH',
    values: values.map((value, index) => ({ timestamp: days[index], value })),
  });
  const meter = {
    exportEnergy: series(production.map(() => 1000)),
    importEnergy: series(production.map(() => 2000)),
  };
  return stubFetch(({ pathname }) =>
    Response.json(pathname.endsWith('/telemetry') ? { meters: { grid: meter } } : series(production)),
  );
}

test.group('SolarEdge activities', (group) => {
  group.each.setup(() => testUtils.db().truncate());
  group.each.setup(async () => {
    setNow('2021-12-01T12:00:00');
    const tokens = { accessToken: 'fake', refreshToken: 'fake', expiresAt: Date.now() + 3_600_000 };
    await SolaredgeConnection.create({ siteId: '12345', tokens: encryption.encrypt(tokens) });
    return () => {
      Settings.now = () => Date.now();
    };
  });

  test('stores each hour of the four meters', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    assert.lengthOf(await Reading.all(), 4 * 24);
  });

  test('creates no duplicates when a day is stored twice', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    await retrieveReadings(DAY);
    assert.lengthOf(await Reading.all(), 4 * 24);
  });

  test('replaces a stored value', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    await Reading.query().update({ value: -1 });
    await retrieveReadings(DAY);
    assert.lengthOf(await Reading.query().where('value', -1), 0);
  });

  test('keeps a stored value when a later reply has none', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    const stored = (await Reading.all()).map(({ value }) => value);
    cleanup(
      stubFetch(({ pathname }) =>
        Response.json(pathname.endsWith('/telemetry') ? { meters: {} } : { unit: 'WH', values: [] }),
      ).restore,
    );
    await retrieveReadings(DAY);
    assert.deepEqual(
      (await Reading.all()).map(({ value }) => value),
      stored,
    );
  });

  test('finds only the days that are missing', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    assert.deepEqual(await findDaysToRetrieve({ startDate: DAY, endDate: '2021-10-12' }), ['2021-10-11', '2021-10-12']);
  });

  test('finds a stored day again on a refresh', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(DAY);
    assert.deepEqual(await findDaysToRetrieve({ ...FIXTURE_DAY, refresh: true }), [DAY]);
  });

  test('a day stored on {retrievedOn}, gap {gap}, is requested again: {again}')
    .with([
      { retrievedOn: '2021-10-11', gap: false, again: true },
      { retrievedOn: '2021-10-12', gap: false, again: false },
      { retrievedOn: '2021-10-12', gap: true, again: true },
      { retrievedOn: '2021-10-24', gap: true, again: false },
    ])
    .run(async ({ assert, cleanup }, { retrievedOn, gap, again }) => {
      cleanup((await stubFixture()).restore);
      await retrieveReadings(DAY);
      await Reading.query().update({ retrievedOn });
      if (gap)
        await Reading.query()
          .where({ meterType: 'FeedIn', timestamp: `${DAY} 12:00:00` })
          .update({ value: null });
      assert.deepEqual(await findDaysToRetrieve(FIXTURE_DAY), again ? [DAY] : []);
    });

  test('skips the days that are more than a year old or in the future', async ({ assert }) => {
    const old = await findDaysToRetrieve({ startDate: '2020-11-30', endDate: '2020-12-02' });
    const future = await findDaysToRetrieve({ startDate: '2021-12-01', endDate: '2021-12-02' });
    assert.deepEqual([...old, ...future], ['2020-12-02', '2021-12-01']);
  });

  test('stores the daily totals of a month', async ({ assert, cleanup }) => {
    cleanup(stubMonth([4000, 5000]).restore);
    await retrieveMonthTotals('2021-04');
    const { production, feedIn, purchased } = await SolaredgeDay.findByOrFail('day', '2021-04-04');
    assert.deepEqual([production, feedIn, purchased], [5000, 1000, 2000]);
  });

  test('keeps a stored daily total when SolarEdge no longer sends it', async ({ assert, cleanup }) => {
    cleanup(stubMonth([4000, 5000]).restore);
    await retrieveMonthTotals('2021-04');
    cleanup(stubMonth([]).restore);
    await retrieveMonthTotals('2021-04');
    assert.equal((await SolaredgeDay.findByOrFail('day', '2021-04-04')).production, 5000);
  });

  test('requests only the months with missing daily totals', async ({ assert, cleanup }) => {
    cleanup(stubMonth([4000, 5000]).restore);
    await retrieveMonthTotals('2021-04');
    assert.deepEqual(await findMonthsToRetrieve({ startDate: '2021-04-10', endDate: '2021-06-02' }), [
      '2021-05',
      '2021-06',
    ]);
  });

  test('requests the month of today again', async ({ assert, cleanup }) => {
    cleanup(stubMonth([]).restore);
    await retrieveMonthTotals('2021-12');
    assert.deepEqual(await findMonthsToRetrieve({ startDate: '2021-12-01', endDate: '2021-12-01' }), ['2021-12']);
  });

  test('lists a day for which SolarEdge sent no meters', async ({ assert, cleanup }) => {
    const { energy } = await readFixtureReplies();
    cleanup(
      stubFetch(({ pathname }) => Response.json(pathname.endsWith('/telemetry') ? { meters: {} } : energy)).restore,
    );
    await retrieveReadings(DAY);
    const { daysWithoutReadings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.deepEqual(daysWithoutReadings, [DAY]);
  });

  test('calculates the costs from the stored readings', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await ElectricRate.create(buildRate());
    await retrieveReadings(DAY);
    const { totalCostSavings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.closeTo(totalCostSavings, FIXTURE_SAVINGS, 1e-9);
  });

  test('gives the same total for one range and for its separate days', async ({ assert, cleanup }) => {
    const days = [DAY, '2021-10-11', '2021-10-12'];
    const { energy, meters } = await readFixtureReplies();
    // Each day has different values, so a value priced on the wrong day changes the total.
    const { restore } = stubFetch(({ pathname, searchParams }) => {
      const day = searchParams.get('to')!.slice(0, 10);
      const text = JSON.stringify(pathname.endsWith('/telemetry') ? meters : energy)
        .replaceAll(/"value":(\d+)/g, (_, value) => `"value":${Number(value) * (days.indexOf(day) + 1)}`)
        .replaceAll(DAY, day);
      return new Response(text);
    });
    cleanup(restore);
    await ElectricRate.create(buildRate());

    let perDay = 0;
    for (const day of days) {
      await retrieveReadings(day);
      const costs = await calculateCostsFromReadings({ startDate: day, endDate: day });
      perDay += costs.totalCostSavings;
    }
    const range = await calculateCostsFromReadings({ startDate: days[0], endDate: days[2] });
    assert.closeTo(range.totalCostSavings, perDay, 1e-9);
  });

  test('HTTP {status} is non-retryable: {nonRetryable}')
    .with([
      { status: 401, nonRetryable: true },
      { status: 403, nonRetryable: true },
      { status: 500, nonRetryable: false },
    ])
    .run(async ({ assert, cleanup }, { status, nonRetryable }) => {
      const { restore } = stubFetch(({ pathname }) =>
        pathname.endsWith('/token')
          ? Response.json({ access_token: 'new', refresh_token: 'new', expires_in: 7200 })
          : new Response('', { status }),
      );
      cleanup(restore);
      const error = (await captureError(() => retrieveReadings(DAY))) as ApplicationFailure;
      assert.deepEqual([error.type, error.nonRetryable], ['SolarEdgeRequestError', nonRetryable]);
    });

  test('waits for the time that SolarEdge asks for', async ({ assert, cleanup }) => {
    cleanup(stubFetch(() => new Response('', { status: 429, headers: { 'retry-after': '30' } })).restore);
    const error = (await captureError(() => retrieveReadings(DAY))) as ApplicationFailure;
    assert.equal(error.nextRetryDelay, '30 seconds');
  });

  test('does not retry when the site is not connected', async ({ assert }) => {
    await SolaredgeConnection.query().delete();
    const error = (await captureError(() => retrieveReadings(DAY))) as ApplicationFailure;
    assert.isTrue(error.nonRetryable);
  });
});

test.group('Savings with a battery', (group) => {
  const BATTERY_ONLY = 42.461 * 0.1 - 34.18 * 0.1 + 11.373 * 0.05;

  group.each.setup(() => testUtils.db().truncate());
  group.each.setup(async () => {
    await ElectricRate.create(buildRate());
  });

  async function storeSolarReadings() {
    await Reading.createMany(
      ['FeedIn', 'SelfConsumption'].map((meterType) => ({
        siteId: '12345',
        meterType,
        timestamp: `${DAY} 12:00:00`,
        day: DAY,
        value: 1000,
        retrievedOn: '2021-12-01',
      })),
    );
  }

  test('uses only the battery data on a day that has both', async ({ assert }) => {
    await storeSolarReadings();
    await storeFranklinDay(buildFranklinPower(3, DAY), buildFranklinTotals(DAY));
    const { totalCostSavings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.closeTo(totalCostSavings, BATTERY_ONLY, 1e-9);
  });

  test('counts the days that used the battery data', async ({ assert }) => {
    await storeFranklinDay(buildFranklinPower(3, DAY), buildFranklinTotals(DAY));
    const { batteryDays, daysWithoutReadings } = await calculateCostsFromReadings({
      startDate: DAY,
      endDate: '2021-10-11',
    });
    assert.deepEqual({ batteryDays, daysWithoutReadings }, { batteryDays: 1, daysWithoutReadings: ['2021-10-11'] });
  });

  test('uses the SolarEdge readings on a day with no battery data', async ({ assert }) => {
    await storeSolarReadings();
    const { totalCostSavings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.closeTo(totalCostSavings, 0.05 + 0.2, 1e-9);
  });

  test('uses the SolarEdge readings when the battery day is incomplete', async ({ assert }) => {
    await storeSolarReadings();
    await storeFranklinDay(buildFranklinPower(3, DAY), buildFranklinTotals(DAY));
    await FranklinDay.query().update({ retrievedOn: DAY });
    const { batteryDays } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.equal(batteryDays, 0);
  });
});
