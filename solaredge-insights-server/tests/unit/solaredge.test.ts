import { test } from '@japa/runner';
import { type SolarReading, fetchEnergyDetails, toMeterReadings } from '#lib/solaredge';
import { captureError, stubFetch, useTimeZone } from '../helpers.js';

const SITE = { baseUrl: 'https://solaredge.test', siteId: '12345', apiKey: 'fake-key' };
const RANGE = { startDate: '2021-10-01', endDate: '2021-10-31' };

function buildReading(values: Array<{ date: string; value?: number }>): SolarReading {
  return { energyDetails: { timeUnit: 'HOUR', unit: 'Wh', meters: [{ type: 'FeedIn', values }] } };
}

test.group('solaredge', () => {
  test('builds the site path itself', async ({ assert, cleanup }) => {
    const { requests, restore } = stubFetch(() => Response.json(buildReading([])));
    cleanup(restore);
    await fetchEnergyDetails(SITE, RANGE);
    assert.equal(requests[0].pathname, '/site/12345/energyDetails');
  });

  test('accepts a base URL that already has the site path', async ({ assert, cleanup }) => {
    const { requests, restore } = stubFetch(() => Response.json(buildReading([])));
    cleanup(restore);
    await fetchEnergyDetails({ ...SITE, baseUrl: 'https://solaredge.test/site/' }, RANGE);
    assert.equal(requests[0].pathname, '/site/12345/energyDetails');
  });

  test('requests site-local midnight to midnight in any machine time zone', async ({ assert, cleanup }) => {
    cleanup(useTimeZone('America/New_York'));
    const { requests, restore } = stubFetch(() => Response.json(buildReading([])));
    cleanup(restore);
    await fetchEnergyDetails(SITE, RANGE);
    assert.deepEqual(
      [requests[0].searchParams.get('startTime'), requests[0].searchParams.get('endTime')],
      ['2021-10-01 00:00:00', '2021-11-01 00:00:00'],
    );
  });

  test('names the HTTP status of a failed request', async ({ assert, cleanup }) => {
    cleanup(stubFetch(() => new Response('', { status: 503 })).restore);
    const error = await captureError(() => fetchEnergyDetails(SITE, RANGE));
    assert.include(error.message, '503');
  });

  test('keeps the API key out of the error', async ({ assert, cleanup }) => {
    cleanup(stubFetch(() => new Response('', { status: 503 })).restore);
    const error = await captureError(() => fetchEnergyDetails(SITE, RANGE));
    assert.notInclude(`${error.stack}${JSON.stringify(error)}`, SITE.apiKey);
  });

  test('drops values outside the requested days', ({ assert }) => {
    const reading = buildReading([
      { date: '2021-10-31 23:00:00', value: 1 },
      { date: '2021-11-01 00:00:00', value: 2 },
    ]);
    assert.deepEqual(toMeterReadings(reading, RANGE), [
      { meterType: 'FeedIn', timestamp: '2021-10-31 23:00:00', value: 1 },
    ]);
  });

  test('adds the two values of the hour that repeats when daylight saving ends', ({ assert }) => {
    const reading = buildReading([
      { date: '2021-04-04 02:00:00', value: 1 },
      { date: '2021-04-04 02:00:00', value: 2 },
    ]);
    const day = { startDate: '2021-04-04', endDate: '2021-04-04' };
    assert.equal(toMeterReadings(reading, day)[0].value, 3);
  });
});
