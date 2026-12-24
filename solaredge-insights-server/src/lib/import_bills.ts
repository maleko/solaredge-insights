import db from '@adonisjs/lucid/services/db';
import Bill from '#models/bill';
import { billsValidator } from '#validators/bills';
import { InputError } from './input_error.js';
import { validateInput } from './validate_input.js';

export async function importBills(content: string): Promise<number> {
  const { bills } = await validateInput(billsValidator, { bills: JSON.parse(content) });
  const sorted = bills.toSorted((a, b) => a.startDate.localeCompare(b.startDate));
  for (const [index, { retailer, startDate, endDate }] of sorted.entries()) {
    const next = sorted[index + 1];
    if (next && next.startDate <= endDate) {
      throw new InputError(
        `${retailer} ${startDate} to ${endDate}: overlaps the bill that starts on ${next.startDate}`,
      );
    }
  }

  await db.transaction(async (trx) => {
    await Bill.query({ client: trx }).delete();
    await Bill.createMany(sorted, { client: trx });
  });
  return bills.length;
}
