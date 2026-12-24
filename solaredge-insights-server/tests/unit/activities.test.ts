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
      assert.equal(error instanceof ApplicationFailure && error.nonRetryable === true, nonRetryable);
    });

  test('calculates the costs from the stored readings', async ({ assert, cleanup }) => {
    cleanup((await stubFixture()).restore);
    await ElectricRate.create(buildRate());
    await retrieveReadings(FIXTURE_DAY);
    const { totalCostSavings } = await calculateCostsFromReadings(FIXTURE_DAY);
    assert.closeTo(totalCostSavings, 0.57615 + 3.6323, 1e-9);
  });
});
