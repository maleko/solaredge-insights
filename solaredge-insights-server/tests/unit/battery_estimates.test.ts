import { test } from '@japa/runner';
import { type DayTotals, type ReferenceDay, estimateSaving, testEstimates } from '#lib/battery_estimates';
import { buildRate } from '../helpers.js';

function buildTotals(day: string, overrides: Partial<DayTotals> = {}): DayTotals {
  return {
    day,
    retrievedOn: '2022-01-01',
    solar: 0,
    home: 10,
    gridImport: 0,
    gridExport: 0,
    generator: 0,
    v2LExport: 0,
    v2LImport: 0,
    batteryCharge: 0,
    batteryDischarge: 0,
    ...overrides,
  };
}

function buildReference(day: string, hour: string, overrides: Partial<DayTotals> = {}): ReferenceDay {
  const sample = { home: 1, gridImport: 0, gridExport: 0, generator: 0, v2L: 0 };
  return { totals: buildTotals(day, overrides), samples: [{ ...sample, timestamp: `${day} ${hour}:00:00` }] };
}

const EVENING = '18';
const NIGHT = '02';

test.group('battery estimates', () => {
  test('prices the home use at the hours of a similar day', ({ assert }) => {
    const references = [buildReference('2021-05-01', EVENING)];
    assert.closeTo(estimateSaving(buildTotals('2021-10-10'), references, [buildRate()]), 10 * 0.3, 1e-9);
  });

  test('uses the ten most similar days', ({ assert }) => {
    const similar = Array.from({ length: 10 }, (_, index) => buildReference(`2021-05-${index + 10}`, EVENING));
    const references = [buildReference('2021-05-01', NIGHT, { solar: 40 }), ...similar];
    assert.closeTo(estimateSaving(buildTotals('2021-10-10'), references, [buildRate()]), 10 * 0.3, 1e-9);
  });

  test('uses the rate of the estimated day', ({ assert }) => {
    const rates = [buildRate(), buildRate({ startDate: '2022-01-01', endDate: '2022-12-31', peakCostInDollars: 0.5 })];
    const references = [buildReference('2021-05-01', EVENING)];
    assert.closeTo(estimateSaving(buildTotals('2022-10-10'), references, rates), 10 * 0.5, 1e-9);
  });

  test('tests each measured day without the days around it', ({ assert }) => {
    const references = [
      buildReference('2021-05-01', EVENING),
      buildReference('2021-05-02', EVENING),
      buildReference('2021-08-01', NIGHT),
    ];
    const { estimated } = testEstimates(['2021-10-10'], references, [buildRate()]);
    assert.closeTo(estimated, 10 * 0.1 + 10 * 0.1 + 10 * 0.3, 1e-9);
  });

  test('reports the average error of a day', ({ assert }) => {
    const references = [buildReference('2021-05-01', EVENING), buildReference('2021-08-01', NIGHT)];
    assert.closeTo(testEstimates(['2021-10-10'], references, [buildRate()]).errorPerDay, 10 * 0.2, 1e-9);
  });

  test('tests only the days with the rates of the estimated days', ({ assert }) => {
    const rates = [buildRate(), buildRate({ startDate: '2022-01-01', endDate: '2022-12-31' })];
    const references = [buildReference('2021-05-01', EVENING), buildReference('2022-05-01', EVENING)];
    assert.equal(testEstimates(['2021-10-10'], references, rates).days, 1);
  });
});
