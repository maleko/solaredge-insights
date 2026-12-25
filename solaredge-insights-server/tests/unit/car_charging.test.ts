import { test } from '@japa/runner';
import { sumCarCharging } from '#lib/car_charging';
import { buildRate } from '../helpers.js';

const rate = buildRate({
  schedule: [
    { band: 'offPeak', from: 11, to: 14, costInDollars: 0 },
    { band: 'peak', from: 14, to: 22 },
    { band: 'offPeak', from: 22, to: 11 },
  ],
});
const buildHour = (hour: string, gridImport: number, day = '2021-10-10') => ({
  timestamp: `${day} ${hour}:00:00`,
  charge_green: 1,
  charge_boost: 3,
  grid_import: gridImport,
});
const sum = (...hours: Array<ReturnType<typeof buildHour>>) => sumCarCharging(hours, () => rate);

test.group('car charging', () => {
  test('costs nothing from the grid in a free hour', ({ assert }) => {
    assert.equal(sum(buildHour('12', 9)).cost, 0);
  });

  test('counts the grid energy of a free hour as free', ({ assert }) => {
    assert.equal(sum(buildHour('12', 9)).freeGrid, 4);
  });

  test('costs the price of the hour in a paid hour', ({ assert }) => {
    assert.closeTo(sum(buildHour('02', 9)).cost, 4 * 0.1, 1e-9);
  });

  test('costs the lost feed-in credit without grid energy', ({ assert }) => {
    assert.closeTo(sum(buildHour('09', 0)).cost, 4 * 0.05, 1e-9);
  });

  test('divides an hour with some grid energy', ({ assert }) => {
    const { own, paidGrid } = sum(buildHour('09', 1));
    assert.deepEqual([own, paidGrid], [3, 1]);
  });

  test('compares every hour with the price at 18:00', ({ assert }) => {
    assert.closeTo(sum(buildHour('12', 9), buildHour('02', 9)).costAtReference, 8 * 0.3, 1e-9);
  });

  test('gives no cost to a day without a rate', ({ assert }) => {
    assert.equal(sumCarCharging([buildHour('02', 9)], () => undefined).costAtReference, 0);
  });
});
