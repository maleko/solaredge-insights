import { test } from '@japa/runner';
import { calculateBatteryCosts } from '#lib/battery_costs';
import { calculateCosts } from '#lib/costs';
import { batteryFlows, solarEdgeFlows, sumFlows } from '#lib/flows';
import { toMeterReadings } from '#lib/solaredge';
import { buildRate, readFixtureDay } from '../helpers.js';

const TOTALS = {
  day: '2021-10-10',
  retrievedOn: '2021-10-12',
  solar: 10,
  home: 8,
  gridImport: 2,
  gridExport: 3,
  batteryDischarge: 5,
  generator: 0,
  v2LExport: 0,
  v2LImport: 0,
};
const NO_POWER = { home: 0, solar: 0, gridImport: 0, gridExport: 0, batteryDischarge: 0, generator: 0, v2L: 0 };
const SAMPLES = [
  { ...NO_POWER, timestamp: '2021-10-10 12:00:00', solar: 10, home: 2, gridExport: 3 },
  { ...NO_POWER, timestamp: '2021-10-10 18:00:00', home: 5, batteryDischarge: 5 },
  { ...NO_POWER, timestamp: '2021-10-10 23:00:00', home: 1, gridImport: 2 },
];
const flows = () => batteryFlows(TOTALS, SAMPLES, buildRate());

test.group('Energy flows', () => {
  test('SolarEdge savings equal the savings of a run', async ({ assert }) => {
    const readings = toMeterReadings(await readFixtureDay(), '2021-10-10', 'Australia/Melbourne');
    const { solarSaving, feedInSaving } = sumFlows(solarEdgeFlows(readings, buildRate()));
    assert.closeTo(solarSaving + feedInSaving, calculateCosts(readings, [buildRate()]).totalCostSavings, 1e-9);
  });

  test('battery savings equal the savings of a run', ({ assert }) => {
    const { solarSaving, batterySaving, feedInSaving } = sumFlows(flows());
    assert.closeTo(
      solarSaving + batterySaving + feedInSaving,
      calculateBatteryCosts(TOTALS, SAMPLES, [buildRate()]).totalCostSavings,
      1e-9,
    );
  });

  test('sends the solar energy that is not used or exported to the battery', ({ assert }) => {
    assert.equal(flows()[0].solarToBattery, 5);
  });

  test('takes the evening energy of the home from the battery', ({ assert }) => {
    assert.equal(flows()[1].batteryToHome, 5);
  });

  test('does not count the grid energy that charges the battery as home use', ({ assert }) => {
    assert.equal(flows()[2].gridToHome, 1);
  });

  test('counts the grid energy of the free hours apart', ({ assert }) => {
    const schedule = [
      { band: 'offPeak' as const, from: 22, to: 24, costInDollars: 0 },
      { band: 'peak' as const, from: 0, to: 22 },
    ];
    assert.equal(sumFlows(batteryFlows(TOTALS, SAMPLES, buildRate({ schedule }))).freeGridImport, 2);
  });

  test('counts no free energy when each hour has a price', ({ assert }) => {
    assert.equal(sumFlows(flows()).freeGridImport, 0);
  });

  test('gives no savings to a day without a rate', ({ assert }) => {
    assert.equal(sumFlows(batteryFlows(TOTALS, SAMPLES, undefined)).batterySaving, 0);
  });
});
