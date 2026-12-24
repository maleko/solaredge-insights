import { test } from '@japa/runner';
import { getDateArray, isIsoDate, splitByMonth } from '#lib/dates';
import { useTimeZone } from '../helpers.js';

test.group('dates', () => {
  test('lists every day of a range', ({ assert }) => {
    assert.deepEqual(getDateArray({ startDate: '2021-10-10', endDate: '2021-10-12' }), [
      '2021-10-10',
      '2021-10-11',
      '2021-10-12',
    ]);
  });

  test('lists each day once when daylight saving starts', ({ assert, cleanup }) => {
    cleanup(useTimeZone('Australia/Melbourne'));
    assert.deepEqual(getDateArray({ startDate: '2021-10-02', endDate: '2021-10-04' }), [
      '2021-10-02',
      '2021-10-03',
      '2021-10-04',
    ]);
  });

  test('lists each day once when daylight saving ends', ({ assert, cleanup }) => {
    cleanup(useTimeZone('Australia/Melbourne'));
    assert.deepEqual(getDateArray({ startDate: '2021-04-03', endDate: '2021-04-05' }), [
      '2021-04-03',
      '2021-04-04',
      '2021-04-05',
    ]);
  });

  test('lists no days when the end date is before the start date', ({ assert }) => {
    assert.deepEqual(getDateArray({ startDate: '2021-10-12', endDate: '2021-10-10' }), []);
  });

  test('splits a range at the month boundaries', ({ assert }) => {
    assert.deepEqual(splitByMonth({ startDate: '2019-12-30', endDate: '2020-02-02' }), [
      { startDate: '2019-12-30', endDate: '2019-12-31' },
      { startDate: '2020-01-01', endDate: '2020-01-31' },
      { startDate: '2020-02-01', endDate: '2020-02-02' },
    ]);
  });

  test('needs 12 requests for a full year', ({ assert }) => {
    assert.lengthOf(splitByMonth({ startDate: '2021-01-01', endDate: '2021-12-31' }), 12);
  });

  test('rejects a date that is not in the calendar', ({ assert }) => {
    assert.isFalse(isIsoDate('2021-02-30'));
  });
});
