import db from '@adonisjs/lucid/services/db';
import ElectricRate from '#models/electric_rate';
import { ratesValidator } from '#validators/rates';
import { assertValidRates } from './rates.js';
import { validateInput } from './validate_input.js';

export async function importRates(content: string): Promise<number> {
  const { rates } = await validateInput(ratesValidator, { rates: JSON.parse(content) });
  assertValidRates(rates);

  await db.transaction(async (trx) => {
    await ElectricRate.query({ client: trx }).delete();
    await ElectricRate.createMany(rates, { client: trx });
  });
  return rates.length;
}
