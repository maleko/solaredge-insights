import testUtils from '@adonisjs/core/services/test_utils';
import { test } from '@japa/runner';
import { importBills } from '#lib/import_bills';
import Bill from '#models/bill';
import { buildBill, captureError } from '../helpers.js';

test.group('importBills', (group) => {
  group.each.setup(() => testUtils.db().truncate());

  test('replaces the stored bills', async ({ assert }) => {
    await importBills(JSON.stringify([buildBill()]));
    await importBills(JSON.stringify([buildBill()]));
    assert.lengthOf(await Bill.all(), 1);
  });

  test('stores a bill with a net credit', async ({ assert }) => {
    await importBills(JSON.stringify([buildBill({ amountInDollars: -8.2 })]));
    assert.equal((await Bill.firstOrFail()).amountInDollars, -8.2);
  });

  test('rejects bills that overlap', async ({ assert }) => {
    const bills = [buildBill(), buildBill({ startDate: '2021-10-31', endDate: '2021-11-30' })];
    const error = await captureError(() => importBills(JSON.stringify(bills)));
    assert.include(error.message, 'overlaps the bill that starts on 2021-10-31');
  });

  test('names the field that is invalid', async ({ assert }) => {
    const error = await captureError(() => importBills(JSON.stringify([buildBill({ endDate: '31/10/2021' })])));
    assert.include(error.message, 'bills.0.endDate');
  });
});
