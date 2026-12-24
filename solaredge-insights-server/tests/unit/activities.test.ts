import testUtils from '@adonisjs/core/services/test_utils';
import { ApplicationFailure } from '@temporalio/common';
import { test } from '@japa/runner';
import { DateTime, Settings } from 'luxon';
import ElectricRate from '#models/electric_rate';
import Reading from '#models/reading';
import { calculateCostsFromReadings, retrieveReadings } from '#temporal/activities/index';
import { buildRate, captureError, readFixtureDay, stubFetch } from '../helpers.js';

const FIXTURE_DAY = { startDate: '2021-10-10', endDate: '2021-10-10' };
const FIXTURE_VALUES = 5 * 24;

async function stubFixture() {
  const fixture = await readFixtureDay();
  return stubFetch(() => Response.json(fixture));
}

test.group('SolarEdge activities', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('stores every meter value', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(await Reading.all(), FIXTURE_VALUES);
  });

  test('creates no duplicates when a day is stored twice', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(FIXTURE_DAY);
    await retrieveReadings({ ...FIXTURE_DAY, refresh: true });
    assert.lengthOf(await Reading.all(), FIXTURE_VALUES);
  });

  test('replaces a stored value on a refresh', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await retrieveReadings(FIXTURE_DAY);
    await Reading.query().update({ value: -1 });
    await retrieveReadings({ ...FIXTURE_DAY, refresh: true });
    assert.lengthOf(await Reading.query().where('value', -1), 0);
  });

  test('makes no request for a day that is stored', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(requests, 1);
  });

  test('requests a stored day again on a refresh', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await retrieveReadings({ ...FIXTURE_DAY, refresh: true });
    assert.lengthOf(requests, 2);
  });

  test('requests only the days that are missing', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await retrieveReadings({ startDate: '2021-10-10', endDate: '2021-10-12' });
    assert.equal(requests[1].searchParams.get('startTime'), '2021-10-11 00:00:00');
  });

  test('requests a day again when it was stored before the site-local day ended', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    cleanup(() => {
      Settings.now = () => Date.now();
    });
    const lateEvening = DateTime.fromISO('2021-10-10T23:30:00', { zone: 'Australia/Melbourne' });
    Settings.now = () => lateEvening.toMillis();
    await retrieveReadings(FIXTURE_DAY);
    Settings.now = () => lateEvening.plus({ hours: 1 }).toMillis();
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(requests, 2);
  });

  test('requests a day again when it was retrieved less than two days later', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await Reading.query().update({ retrievedOn: '2021-10-11' });
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(requests, 2);
  });

  test('requests a day again when an hour has no value', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await Reading.query().where({ meterType: 'FeedIn', timestamp: '2021-10-10 12:00:00' }).update({ value: null });
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(requests, 2);
  });

  test('requests a day again when a priced meter is missing', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings(FIXTURE_DAY);
    await Reading.query().where('meterType', 'FeedIn').delete();
    await retrieveReadings(FIXTURE_DAY);
    assert.lengthOf(requests, 2);
  });

  test('lists a day for which SolarEdge sent no meters', async ({ assert, cleanup }) => {
    const empty = { energyDetails: { timeUnit: 'HOUR', unit: 'Wh', meters: [] } };
    cleanup(stubFetch(() => Response.json(empty)).restore);
    await retrieveReadings(FIXTURE_DAY);
    const { daysWithoutReadings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.deepEqual(daysWithoutReadings, ['2021-10-10']);
  });

  test('lists no days when the readings are present', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await ElectricRate.create(buildRate());
    await retrieveReadings(FIXTURE_DAY);
    const { daysWithoutReadings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.deepEqual(daysWithoutReadings, []);
  });

  test('gives the same total for one range and for its separate days', async ({ assert, cleanup }) => {
    const { energyDetails } = await readFixtureDay();
    const days = ['2021-10-10', '2021-10-11', '2021-10-12'];
    // Each day has different values, so a value priced on the wrong day changes the total.
    const respond = (url: URL) => {
      const from = url.searchParams.get('startTime')!;
      const to = url.searchParams.get('endTime')!;
      const meters = energyDetails.meters.map(({ type, values }) => ({
        type,
        values: days
          .flatMap((day, index) =>
            values.map(({ date, value }) => ({ date: day + date.slice(10), value: (value ?? 0) * (index + 1) })),
          )
          .filter(({ date }) => date >= from && date <= to),
      }));
      return Response.json({ energyDetails: { ...energyDetails, meters } });
    };
    cleanup(stubFetch(respond).restore);
    await ElectricRate.create(buildRate());

    let perDay = 0;
    for (const day of days) {
      const range = { startDate: day, endDate: day };
      await retrieveReadings(range);
      const costs = await calculateCostsFromReadings(range);
      perDay += costs.totalCostSavings;
    }
    await Reading.query().delete();
    const range = { startDate: days[0], endDate: days[2] };
    await retrieveReadings(range);
    const costs = await calculateCostsFromReadings(range);
    assert.closeTo(costs.totalCostSavings, perDay, 1e-9);
  });

  test('makes no request for a future day', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubFixture();
    cleanup(restore);
    await retrieveReadings({ startDate: '2999-01-01', endDate: '2999-01-31' });
    assert.lengthOf(requests, 0);
  });

  test('HTTP {status} is non-retryable: {nonRetryable}')
    .with([
      { status: 401, nonRetryable: true },
      { status: 403, nonRetryable: true },
      { status: 410, nonRetryable: true },
      { status: 429, nonRetryable: false },
      { status: 500, nonRetryable: false },
    ])
    .run(async ({ assert, cleanup }, { status, nonRetryable }) => {
      cleanup(stubFetch(() => new Response('', { status })).restore);
      const error = await captureError(() => retrieveReadings(FIXTURE_DAY));
      assert.deepEqual(
        [error instanceof ApplicationFailure ? error.type : error.name, error instanceof ApplicationFailure],
        ['SolarEdgeRequestError', nonRetryable],
      );
    });

  test('calculates the costs from the stored readings', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await ElectricRate.create(buildRate());
    await retrieveReadings(FIXTURE_DAY);
    const { totalCostSavings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.closeTo(totalCostSavings, 0.57615 + 3.6323, 1e-9);
  });
});
