import env from '#start/env';
import { test } from '@japa/runner';
import { InputError } from '#lib/input_error';
import { getPetrolCost, loadPetrol } from '#lib/petrol';
import { petrolValidator } from '#validators/petrol';
import { validateInput } from '#lib/validate_input';
import { captureError } from '../helpers.js';

const petrol = {
  electricCar: { name: 'EV', kWhPer100Km: 20 },
  petrolCar: { name: 'Petrol', litresPer100Km: 8 },
  prices: [
    { month: '2021-02', dollarsPerLitre: 1.5 },
    { month: '2021-11', dollarsPerLitre: 2 },
  ],
};

test.group('petrol', () => {
  test('costs the petrol for the same distance', ({ assert }) => {
    assert.closeTo(getPetrolCost(petrol, 10, '2021-11-30'), 50 * 0.08 * 2, 1e-9);
  });

  test('uses the last earlier price for a month without a price', ({ assert }) => {
    assert.closeTo(getPetrolCost(petrol, 10, '2021-10-31'), 50 * 0.08 * 1.5, 1e-9);
  });

  test('uses the first price for an earlier month', ({ assert }) => {
    assert.closeTo(getPetrolCost(petrol, 10, '2021-01-31'), 50 * 0.08 * 1.5, 1e-9);
  });

  test('has no comparison without a file', async ({ assert }) => {
    assert.isNull(await loadPetrol());
  });

  test('reads the example file', async ({ assert, cleanup }) => {
    env.set('PETROL_FILE', 'data/petrol.example.json');
    cleanup(() => env.set('PETROL_FILE', ''));
    assert.equal((await loadPetrol())?.electricCar.name, 'Example EV');
  });

  test('rejects a price in cents', async ({ assert }) => {
    const prices = [{ month: '2021-01', dollarsPerLitre: 189.9 }];
    const error = await captureError(() => validateInput(petrolValidator, { ...petrol, prices }));
    assert.instanceOf(error, InputError);
  });
});
