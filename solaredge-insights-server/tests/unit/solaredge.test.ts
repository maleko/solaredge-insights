import { test } from '@japa/runner';
import { type DayEnergy, SolarEdgeRequestError, fetchDayEnergy, toMeterReadings } from '#lib/solaredge';
import { captureError, readFixtureDay, readFixtureReplies, stubFetch, useTimeZone } from '../helpers.js';

const ZONE = 'Australia/Melbourne';
const SITE = {
  baseUrl: 'https://solaredge.test',
  siteId: '12345',
  timeZone: ZONE,
  getAccessToken: async (rejected?: string) => (rejected ? 'fake-token-2' : 'fake-token-1'),
};

async function stubReplies() {
  const { energy, meters } = await readFixtureReplies();
  return stubFetch(({ pathname }) => Response.json(pathname.endsWith('/telemetry') ? meters : energy));
}

function buildDay(production: Array<[string, number | null]>, feedIn: Array<[string, number | null]>): DayEnergy {
  const series = (values: Array<[string, number | null]>) => [
    { unit: 'WH', values: values.map(([timestamp, value]) => ({ timestamp, value })) },
  ];
  return { production: series(production), feedIn: series(feedIn), purchased: [] };
}

function valueAt(energy: DayEnergy, meterType: string, timestamp: string) {
  const readings = toMeterReadings(energy, timestamp.slice(0, 10), ZONE);
  return readings.find((reading) => reading.meterType === meterType && reading.timestamp === timestamp)?.value;
}

test.group('solaredge', () => {
  test('stores the energy that the meters import as purchased', async ({ assert }) => {
    assert.equal(valueAt(await readFixtureDay(), 'Purchased', '2021-10-10 00:00:00'), 613);
  });

  test('requests the site energy and the meters of a day', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubReplies();
    cleanup(restore);
    await fetchDayEnergy(SITE, '2021-10-10');
    assert.deepEqual(
      requests.map(({ pathname }) => pathname),
      ['/v2/sites/12345/energy', '/v2/sites/12345/meters/telemetry'],
    );
  });

  test('accepts a base URL that already has the site path', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubReplies();
    cleanup(restore);
    await fetchDayEnergy({ ...SITE, baseUrl: 'https://solaredge.test/site/' }, '2021-10-10');
    assert.equal(requests[0].pathname, '/v2/sites/12345/energy');
  });

  test('requests site-local midnight to midnight in any machine time zone', async ({ assert, cleanup }) => {
    cleanup(useTimeZone('America/New_York'));
    const { requests, restore } = await stubReplies();
    cleanup(restore);
    await fetchDayEnergy(SITE, '2021-10-10');
    assert.deepEqual(
      [requests[0].searchParams.get('from'), requests[0].searchParams.get('to')],
      ['2021-10-09T13:00:00Z', '2021-10-10T13:00:00Z'],
    );
  });

  test('splits the day with 25 hours, because one request covers 24', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubReplies();
    cleanup(restore);
    await fetchDayEnergy(SITE, '2021-04-04');
    assert.deepEqual(
      requests.filter(({ pathname }) => pathname.endsWith('/energy')).map(({ searchParams }) => searchParams.get('to')),
      ['2021-04-04T13:00:00Z', '2021-04-04T14:00:00Z'],
    );
  });

  test('keeps the token out of the URL', async ({ assert, cleanup }) => {
    const { requests, restore } = await stubReplies();
    cleanup(restore);
    await fetchDayEnergy(SITE, '2021-10-10');
    assert.notInclude(requests.join(' '), 'fake-token');
  });

  test('gets a new token when SolarEdge refuses the current one', async ({ assert, cleanup }) => {
    const { energy, meters } = await readFixtureReplies();
    const { restore } = stubFetch(({ pathname }, { headers }) => {
      if (new Headers(headers).get('authorization') !== 'Bearer fake-token-2') return new Response('', { status: 401 });
      return Response.json(pathname.endsWith('/telemetry') ? meters : energy);
    });
    cleanup(restore);
    assert.lengthOf((await fetchDayEnergy(SITE, '2021-10-10')).production, 1);
  });

  test('keeps the token out of the error', async ({ assert, cleanup }) => {
    cleanup(stubFetch(() => new Response('', { status: 503 })).restore);
    const error = await captureError(() => fetchDayEnergy(SITE, '2021-10-10'));
    assert.notInclude(`${error.stack}${JSON.stringify(error)}`, 'fake-token');
  });

  test('HTTP {status} with {headers} is retryable: {retryable}')
    .with([
      { status: 400, headers: {}, retryable: false },
      { status: 403, headers: {}, retryable: false },
      { status: 503, headers: {}, retryable: true },
      { status: 429, headers: { 'retry-after': '30', 'x-ratelimit-remaining-minute': '0' }, retryable: true },
      { status: 429, headers: { 'x-ratelimit-remaining-minute': '7' }, retryable: false },
    ])
    .run(({ assert }, { status, headers, retryable }) => {
      const response = new Response('', { status, headers: headers as Record<string, string> });
      assert.equal(new SolarEdgeRequestError('energy', response).retryable, retryable);
    });

  test('keeps the wait time that SolarEdge asks for', ({ assert }) => {
    const response = new Response('', { status: 429, headers: { 'retry-after': '30' } });
    assert.equal(new SolarEdgeRequestError('energy', response).retryAfterSeconds, 30);
  });

  test('converts a UTC timestamp to the site-local hour', ({ assert }) => {
    const energy = buildDay([['2021-10-10T01:00:00Z', 500]], [['2021-10-10T01:00:00Z', 200]]);
    assert.equal(valueAt(energy, 'SelfConsumption', '2021-10-10 12:00:00'), 300);
  });

  test('converts kWh to Wh', ({ assert }) => {
    const energy = buildDay([['2021-10-10T12:00:00+11:00', 2]], []);
    energy.production[0].unit = 'KWH';
    assert.equal(valueAt(energy, 'Production', '2021-10-10 12:00:00'), 2000);
  });

  test('rejects an unknown unit', ({ assert }) => {
    const energy = buildDay([], []);
    energy.production[0].unit = 'GWH';
    assert.throws(() => toMeterReadings(energy, '2021-10-10', ZONE), /GWH/);
  });

  test('adds the export of every meter', ({ assert }) => {
    const energy = buildDay([], [['2021-10-10T12:00:00+11:00', 1]]);
    energy.feedIn.push({ unit: 'WH', values: [{ timestamp: '2021-10-10T12:00:00+11:00', value: 2 }] });
    assert.equal(valueAt(energy, 'FeedIn', '2021-10-10 12:00:00'), 3);
  });

  test('adds the two values of the hour that repeats when daylight saving ends', ({ assert }) => {
    const hours: Array<[string, number]> = [
      ['2021-04-04T02:00:00+11:00', 1],
      ['2021-04-04T02:00:00+10:00', 2],
    ];
    assert.equal(valueAt(buildDay([], hours), 'FeedIn', '2021-04-04 02:00:00'), 3);
  });

  test('stores an hour that SolarEdge did not send as null', ({ assert }) => {
    assert.isNull(valueAt(buildDay([], []), 'FeedIn', '2021-10-10 12:00:00'));
  });

  test('has no self-consumption value when the production of an exporting hour is missing', ({ assert }) => {
    const energy = buildDay([], [['2021-10-10T12:00:00+11:00', 5]]);
    assert.isNull(valueAt(energy, 'SelfConsumption', '2021-10-10 12:00:00'));
  });

  test('has zero self-consumption at night', ({ assert }) => {
    const energy = buildDay([], [['2021-10-10T01:00:00+11:00', 0]]);
    assert.equal(valueAt(energy, 'SelfConsumption', '2021-10-10 01:00:00'), 0);
  });
});
