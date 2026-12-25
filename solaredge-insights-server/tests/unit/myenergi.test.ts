import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import { type ApplicationFailure } from '@temporalio/common';
import ZappiDay from '#models/zappi_day';
import ZappiHour from '#models/zappi_hour';
import { type ZappiMinute, findZappi, toZappiHours } from '#lib/myenergi';
import { findZappiDaysToRetrieve, retrieveZappiDay } from '#temporal/activities/index';
import { captureError, stubFetch } from '../helpers.js';

const ACCOUNT = { hubSerial: '10000001', apiKey: 'fake-key' };
const TIME_ZONE = 'Australia/Melbourne';
const DAY = '2024-06-10';
// 02:00 UTC is noon in Melbourne in winter.
const MINUTE = { yr: 2024, mon: 6, dom: 10, hr: 2, min: 0 };
const KWH = 3_600_000;

const md5 = (text: string) => createHash('md5').update(text).digest('hex');

function isSignedIn({ pathname }: URL, { headers }: RequestInit, key: string): boolean {
  const header = (headers as Record<string, string>).Authorization ?? '';
  const field = (name: string) => new RegExp(`\\b${name}="?([^",]+)`).exec(header)?.[1];
  const secret = md5(`${ACCOUNT.hubSerial}:MyEnergi Telemetry:${key}`);
  const request = md5(`GET:${pathname}`);
  return field('response') === md5(`${secret}:abc=:${field('nc')}:${field('cnonce')}:auth:${request}`);
}

function stubMyenergi(minutes: ZappiMinute[], { host = 's18.myenergi.net', key = ACCOUNT.apiKey } = {}) {
  return stubFetch((url, init) => {
    if (!isSignedIn(url, init, key)) {
      const challenge = 'Digest realm="MyEnergi Telemetry", qop="auth", nonce="abc=", algorithm=MD5';
      return new Response('', { status: 401, headers: { 'www-authenticate': challenge } });
    }
    const body = url.pathname.includes('jstatus') ? { zappi: [{ sno: 20000002 }] } : { U20000002: minutes };
    return Response.json(body, { headers: { 'x_myenergi-asn': host } });
  });
}

test.group('myenergi', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('signs in and finds the server and the Zappi', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([]).restore);
    assert.deepEqual(await findZappi(ACCOUNT), { host: 's18.myenergi.net', serial: '20000002' });
  });

  test('does not sign in to a server outside myenergi', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([], { host: 'myenergi.net.example.com' }).restore);
    const { message } = await captureError(() => findZappi(ACCOUNT));
    assert.equal(message, 'myenergi did not name the server of the account');
  });

  test('converts the UTC minutes to local hours', ({ assert }) => {
    assert.equal(toZappiHours([MINUTE], TIME_ZONE)[0].timestamp, '2024-06-10 12:00:00');
  });

  test('puts both hours in one when the clock goes back', ({ assert }) => {
    // 15:00 and 16:00 UTC are both 02:00 in Melbourne on 7 April 2024.
    const minutes = [15, 16].map((hr) => ({ yr: 2024, mon: 4, dom: 6, hr, h1b: KWH }));
    assert.equal(toZappiHours(minutes, TIME_ZONE)[0].charge_boost, 2);
  });

  test('reads a missing hour and minute as zero', ({ assert }) => {
    const [{ timestamp }] = toZappiHours([{ yr: 2024, mon: 6, dom: 10 }], TIME_ZONE);
    assert.equal(timestamp, '2024-06-10 10:00:00');
  });

  test('adds the minutes and the phases in kWh', ({ assert }) => {
    const minutes = [
      { ...MINUTE, h1d: KWH, h2d: KWH },
      { ...MINUTE, min: 1, h1d: KWH },
    ];
    assert.equal(toZappiHours(minutes, TIME_ZONE)[0].charge_green, 3);
  });

  test('requests exactly one local day', async ({ assert, cleanup }) => {
    const { requests, restore } = stubMyenergi([MINUTE]);
    cleanup(restore);
    await retrieveZappiDay('2024-10-06');
    // Daylight saving starts on this day, so it has 23 hours.
    assert.equal(requests.at(-1)?.pathname, '/cgi-jday-Z20000002-2024-10-5-14-0-1380');
  });

  test('leaves out the first minute of the next day', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([MINUTE, { ...MINUTE, hr: 14 }]).restore);
    assert.equal(await retrieveZappiDay(DAY), 1);
  });

  test('stores each hour of the day', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([{ ...MINUTE, h1b: KWH }]).restore);
    await retrieveZappiDay(DAY);
    assert.equal((await ZappiHour.findByOrFail('day', DAY)).chargeBoost, 1);
  });

  test('keeps the values of each minute', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([MINUTE]).restore);
    await retrieveZappiDay(DAY);
    const { rawMinutes } = await ZappiDay.findByOrFail('day', DAY);
    assert.deepEqual(JSON.parse(gunzipSync(rawMinutes as Buffer).toString()), [MINUTE]);
  });

  test('keeps a stored day when myenergi no longer has it', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([MINUTE]).restore);
    await retrieveZappiDay(DAY);
    cleanup(stubMyenergi([]).restore);
    await retrieveZappiDay(DAY);
    assert.lengthOf(await ZappiHour.query().where('day', DAY), 1);
  });

  test('finds only the days that are missing', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([MINUTE]).restore);
    await retrieveZappiDay(DAY);
    assert.deepEqual(await findZappiDaysToRetrieve({ startDate: DAY, endDate: '2024-06-11' }), ['2024-06-11']);
  });

  test('stops when myenergi refuses the sign-in', async ({ assert, cleanup }) => {
    cleanup(stubMyenergi([MINUTE], { key: 'other-key' }).restore);
    const failure = (await captureError(() => retrieveZappiDay(DAY))) as ApplicationFailure;
    assert.isTrue(failure.nonRetryable);
  });
});
