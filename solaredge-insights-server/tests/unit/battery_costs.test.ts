import { test } from '@japa/runner';
import { type BatteryDay, type BatterySample, calculateBatteryCosts, isUsableBatteryDay } from '#lib/battery_costs';
import { buildRate } from '../helpers.js';

const DAY = '2021-10-10';

function buildTotals(overrides: Partial<BatteryDay> = {}): BatteryDay {
  return {
    day: DAY,
    retrievedOn: '2021-10-11',
    home: 0,
    gridImport: 0,
    gridExport: 0,
    generator: 0,
    v2LExport: 0,
    v2LImport: 0,
    ...overrides,
  };
}

function buildSample(hour: string, overrides: Partial<BatterySample> = {}): BatterySample {
  return {
    timestamp: `${DAY} ${hour}:00:00`,
    home: 0,
    gridImport: 0,
    gridExport: 0,
    generator: 0,
    v2L: 0,
    ...overrides,
  };
}

test.group('battery costs', () => {
  test('credits solar that charges the battery when the battery returns it', ({ assert }) => {
    // Midday: 2 kWh to the home, 5 to the battery, 3 exported. Evening: 5 from the battery. Night: 1 from the grid.
    const samples = [
      buildSample('12', { home: 2, gridExport: 3 }),
      buildSample('18', { home: 5 }),
      buildSample('02', { home: 1, gridImport: 1 }),
    ];
    const costs = calculateBatteryCosts(buildTotals({ home: 8, gridImport: 1, gridExport: 3 }), samples, [buildRate()]);
    assert.closeTo(costs.totalCostSavings, 2 * 0.2 + 5 * 0.3 + 3 * 0.05, 1e-9);
  });

  test('subtracts the cost of energy that charges the battery from the grid', ({ assert }) => {
    const samples = [buildSample('02', { gridImport: 4 }), buildSample('18', { home: 4 })];
    const costs = calculateBatteryCosts(buildTotals({ home: 4, gridImport: 4 }), samples, [buildRate()]);
    assert.closeTo(costs.totalCostSavings, 4 * 0.3 - 4 * 0.1, 1e-9);
  });

  test('scales the samples to the metered total', ({ assert }) => {
    const samples = [buildSample('12', { home: 1 }), buildSample('18', { home: 3 })];
    const costs = calculateBatteryCosts(buildTotals({ home: 8 }), samples, [buildRate()]);
    assert.closeTo(costs.selfConsumptionCost, 2 * 0.2 + 6 * 0.3, 1e-9);
  });

  test('prices each export at the feed-in price of its hour', ({ assert }) => {
    const samples = [buildSample('12', { gridExport: 3 }), buildSample('18', { gridExport: 1 })];
    const rate = buildRate({
      schedule: [
        { band: 'peak', from: 16, to: 23, feedInCostInDollars: 0.5 },
        { band: 'offPeak', from: 23, to: 16 },
      ],
    });
    const costs = calculateBatteryCosts(buildTotals({ gridExport: 8 }), samples, [rate]);
    assert.closeTo(costs.feedInCost, 6 * 0.05 + 2 * 0.5, 1e-9);
  });

  test('does not credit energy from a generator', ({ assert }) => {
    const samples = [buildSample('18', { home: 3, generator: 3 })];
    const costs = calculateBatteryCosts(buildTotals({ home: 3, generator: 3 }), samples, [buildRate()]);
    assert.closeTo(costs.totalCostSavings, 0, 1e-9);
  });

  test('{title} is usable: {usable}')
    .with([
      { title: 'a complete day', totals: buildTotals(), usable: true },
      { title: 'a day pulled before it ended', totals: buildTotals({ retrievedOn: DAY }), usable: false },
      { title: 'a day with no pull date', totals: buildTotals({ retrievedOn: null }), usable: false },
      { title: 'a day with no home total', totals: buildTotals({ home: null }), usable: false },
    ])
    .run(({ assert }, { totals, usable }) => {
      assert.equal(isUsableBatteryDay(totals), usable);
    });
});
