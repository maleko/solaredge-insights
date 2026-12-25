import env from '#start/env';
import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import Bill from '#models/bill';
import ElectricRate from '#models/electric_rate';
import Reading from '#models/reading';
import SolaredgeDay from '#models/solaredge_day';
import ZappiDay from '#models/zappi_day';
import ZappiHour from '#models/zappi_hour';
import { storeFranklinDay } from '#temporal/activities/store_franklin_day';
import { buildBill, buildFranklinPower, buildFranklinTotals, buildRate } from '../helpers.js';

const WATT_HOURS = { SelfConsumption: 2000, FeedIn: 3000, Purchased: 4000 };

function storeDay(day: string) {
  return Reading.createMany(
    Object.entries(WATT_HOURS).map(([meterType, value]) => ({
      siteId: '12345',
      meterType,
      timestamp: `${day} 12:00:00`,
      day,
      value,
      retrievedOn: '2021-12-01',
    })),
  );
}

function storeTotals(day: string, retrievedOn = '2021-12-01') {
  return SolaredgeDay.create({
    siteId: '12345',
    day,
    production: 10_000,
    feedIn: 6000,
    purchased: 8000,
    retrievedOn,
  });
}

async function storeCarDay(day: string, minutes = 1440) {
  await ZappiDay.create({ day, minutes, rawMinutes: Buffer.from(''), retrievedOn: '2021-12-01' });
  await ZappiHour.create({
    timestamp: `${day} 12:00:00`,
    day,
    chargeGreen: 0,
    chargeBoost: 5,
    gridImport: 5,
    gridExport: 0,
    solar: 0,
  });
}

test.group('insights', (group) => {
  group.each.setup(() => testUtils.db().truncate());
  group.each.setup(async () => {
    await ElectricRate.create(buildRate());
    await storeDay('2021-10-10');
    await storeDay('2021-10-12');
  });

  test('GET /insights returns one bucket per month', async ({ client, assert }) => {
    await storeDay('2021-11-01');
    const response = await client.get('/insights');
    assert.deepEqual(
      response.body().buckets.map(({ key }: { key: string }) => key),
      ['2021-10', '2021-11'],
    );
  });

  test('GET /insights returns the energy in kWh', async ({ client, assert }) => {
    const { totals } = (await client.get('/insights')).body();
    assert.deepEqual([totals.solarToHome, totals.solarToGrid, totals.gridToHome], [4, 6, 8]);
  });

  test('GET /insights returns the savings', async ({ client, assert }) => {
    const { totals } = (await client.get('/insights')).body();
    assert.closeTo(totals.solarSaving + totals.feedInSaving, 4 * 0.2 + 6 * 0.05, 1e-9);
  });

  test('GET /insights returns one bucket per hour for a day', async ({ client, assert }) => {
    const { buckets } = (await client.get('/insights').qs({ period: '2021-10-10' })).body();
    assert.equal(buckets[0].key, '2021-10-10 12:00:00');
  });

  test('GET /insights counts the days without readings', async ({ client, assert }) => {
    const response = await client.get('/insights').qs({ period: '2021-10' });
    assert.equal(response.body().daysWithoutReadings, 1);
  });

  test('GET /insights counts the days without a rate', async ({ client, assert }) => {
    await ElectricRate.query().delete();
    const response = await client.get('/insights');
    assert.equal(response.body().daysWithoutRate, 2);
  });

  test('GET /insights compares a bill with the savings of its whole period', async ({ client, assert }) => {
    await Bill.create(buildBill());
    const { bills } = (await client.get('/insights').qs({ period: '2021-10-12' })).body();
    assert.closeTo(bills[0].saving, 4 * 0.2 + 6 * 0.05, 1e-9);
  });

  test('GET /insights returns the bills after the last reading', async ({ client, assert }) => {
    await Bill.create(buildBill({ startDate: '2024-01-01', endDate: '2024-01-31' }));
    const { bills } = (await client.get('/insights')).body();
    assert.equal(bills[0].daysWithoutReadings, 31);
  });

  test('GET /insights leaves out the bills of other periods', async ({ client, assert }) => {
    await Bill.create(buildBill({ startDate: '2024-01-01', endDate: '2024-01-31' }));
    const { bills } = (await client.get('/insights').qs({ period: '2021' })).body();
    assert.lengthOf(bills, 0);
  });

  test('GET /insights uses the battery readings of a day that has both', async ({ client, assert }) => {
    await storeFranklinDay(buildFranklinPower(3, '2021-10-10'), buildFranklinTotals('2021-10-10'));
    const { totals } = (await client.get('/insights').qs({ period: '2021-10-10' })).body();
    assert.closeTo(totals.solarToGrid, 11.373, 1e-9);
  });

  test('GET /insights estimates the break-even from the system cost', async ({ client, assert, cleanup }) => {
    env.set('SYSTEM_COST_IN_DOLLARS', 11);
    cleanup(() => env.set('SYSTEM_COST_IN_DOLLARS', 0));
    const { breakEven } = (await client.get('/insights')).body();
    assert.equal(breakEven.date, '2021-10-30');
  });

  test('GET /insights estimates a battery day that has only daily totals', async ({ client, assert }) => {
    await storeFranklinDay(buildFranklinPower(3, '2021-10-10'), buildFranklinTotals('2021-10-10'));
    await storeFranklinDay(buildFranklinPower(0, '2021-10-11'), buildFranklinTotals('2021-10-11'));
    const { estimates, totals } = (await client.get('/insights')).body();
    const [battery] = estimates;
    const measured = totals.solarSaving + totals.batterySaving + totals.feedInSaving;
    assert.closeTo(battery.saving, measured - 2 * 0.2 - 3 * 0.05, 1e-9);
  });

  test('GET /insights keeps an estimate out of the measured savings', async ({ client, assert }) => {
    await storeFranklinDay(buildFranklinPower(3, '2021-10-14'), buildFranklinTotals('2021-10-14'));
    await storeFranklinDay(buildFranklinPower(0, '2021-10-11'), buildFranklinTotals('2021-10-11'));
    const { totals } = (await client.get('/insights').qs({ period: '2021-10-11' })).body();
    assert.equal(totals.solarSaving + totals.batterySaving + totals.feedInSaving, 0);
  });

  test('GET /insights does not estimate a day that has readings', async ({ client, assert }) => {
    await storeFranklinDay(buildFranklinPower(3, '2021-10-10'), buildFranklinTotals('2021-10-10'));
    await storeFranklinDay(buildFranklinPower(0, '2021-10-12'), buildFranklinTotals('2021-10-12'));
    assert.isEmpty((await client.get('/insights')).body().estimates);
  });

  test('GET /insights estimates a day without a battery from the SolarEdge totals', async ({ client, assert }) => {
    await storeTotals('2021-10-11');
    const [solar] = (await client.get('/insights')).body().estimates;
    // The stored days have all their energy at noon.
    assert.closeTo(solar.saving, 4 * 0.2 + 6 * 0.05, 1e-9);
  });

  test('GET /insights does not estimate from the totals of a day that had not ended', async ({ client, assert }) => {
    await storeTotals('2021-10-11', '2021-10-11');
    assert.isEmpty((await client.get('/insights')).body().estimates);
  });

  test('GET /insights compares a day with free hours only with other days with free hours', async ({
    client,
    assert,
  }) => {
    const [rate] = await ElectricRate.all();
    const schedule = [
      { band: 'peak' as const, from: 0, to: 12, costInDollars: 0 },
      { band: 'peak' as const, from: 12, to: 24 },
    ];
    await rate.merge({ schedule }).save();
    await storeFranklinDay(buildFranklinPower(3, '2021-10-12'), buildFranklinTotals('2021-10-12'));
    await storeTotals('2021-10-11');
    const { estimates } = (await client.get('/insights')).body();
    // The battery day has all its use in the free hours, so only the feed-in credit stays.
    assert.closeTo(estimates[0].saving, 6 * 0.05, 1e-9);
  });

  test('GET /insights returns the cost of the car charging', async ({ client, assert }) => {
    await storeCarDay('2021-10-10');
    const { car } = (await client.get('/insights')).body();
    assert.closeTo(car.cost, 5 * 0.2, 1e-9);
  });

  test('GET /insights counts the days without charger readings after the first one', async ({ client, assert }) => {
    await storeCarDay('2021-10-11');
    const { car } = (await client.get('/insights')).body();
    assert.equal(car.daysWithoutReadings, 1);
  });

  test('GET /insights has no car charging before the first charger reading', async ({ client, assert }) => {
    await storeCarDay('2021-10-12');
    assert.isNull((await client.get('/insights').qs({ period: '2021-10-10' })).body().car);
  });

  test('GET /insights compares the car charging with petrol', async ({ client, assert, cleanup }) => {
    env.set('PETROL_FILE', 'data/petrol.example.json');
    cleanup(() => env.set('PETROL_FILE', ''));
    await storeCarDay('2021-10-10');
    const { car } = (await client.get('/insights')).body();
    assert.closeTo(car.petrolCost, 25 * 0.08 * 1.5, 1e-9);
  });

  test('GET /insights has no break-even without a system cost', async ({ client, assert }) => {
    assert.isNull((await client.get('/insights')).body().breakEven);
  });

  test('GET /insights rejects the period {$self}')
    .with(['2021-13', 'last-year', '2021-02-30'])
    .run(async ({ client, assert }, period) => {
      const response = await client.get('/insights').qs({ period });
      assert.equal(response.status(), 422);
    });

  test('GET /insights reports that no readings are stored', async ({ client, assert }) => {
    await Reading.query().delete();
    const response = await client.get('/insights');
    assert.equal(response.status(), 404);
  });

  test('GET / returns the dashboard', async ({ client, assert }) => {
    const response = await client.get('/');
    assert.include(response.header('content-type'), 'text/html');
  });

  test('GET {$self} makes the browser check for a new version')
    .with(['/', '/dashboard.js'])
    .run(async ({ client, assert }, path) => {
      const response = await client.get(path);
      assert.equal(response.header('cache-control'), 'no-cache');
    });

  test('GET /dashboard.js returns the script', async ({ client, assert }) => {
    const response = await client.get('/dashboard.js');
    assert.include(response.header('content-type'), 'javascript');
  });
});
