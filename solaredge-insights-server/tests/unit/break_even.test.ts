import { test } from '@japa/runner';
import { estimateBreakEven } from '#lib/break_even';

test.group('estimateBreakEven', () => {
  test('adds the days that the remaining cost needs to the last day', ({ assert }) => {
    const savings = [
      { day: '2026-01-01', saving: 10 },
      { day: '2026-01-02', saving: 20 },
    ];
    assert.equal(estimateBreakEven(100, savings, '2026-01-02').date, '2026-01-07');
  });

  test('averages only the days of the last year', ({ assert }) => {
    const savings = [
      { day: '2025-01-02', saving: 1 },
      { day: '2025-01-03', saving: 5 },
      { day: '2026-01-02', saving: 7 },
    ];
    assert.equal(estimateBreakEven(100, savings, '2026-01-02').savingPerDay, 6);
  });

  test('counts the savings of all days', ({ assert }) => {
    const savings = [
      { day: '2020-01-02', saving: 1 },
      { day: '2026-01-02', saving: 7 },
    ];
    assert.equal(estimateBreakEven(100, savings, '2026-01-02').saved, 8);
  });

  test('has no date when the cost is already saved', ({ assert }) => {
    assert.isNull(estimateBreakEven(10, [{ day: '2026-01-02', saving: 10 }], '2026-01-02').date);
  });

  test('has no date when nothing is saved', ({ assert }) => {
    assert.isNull(estimateBreakEven(10, [], '2026-01-02').date);
  });
});
