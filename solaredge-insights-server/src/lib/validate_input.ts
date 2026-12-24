import { errors } from '@vinejs/vine';
import { InputError } from './input_error.js';

export async function validateInput<T>(validator: { validate(data: unknown): Promise<T> }, data: unknown): Promise<T> {
  try {
    return await validator.validate(data);
  } catch (error) {
    if (!(error instanceof errors.E_VALIDATION_ERROR)) throw error;
    const messages = (error.messages as Array<{ message: string; field: string }>).map(
      ({ field, message }) => `${field}: ${message}`,
    );
    throw new InputError(messages.join('\n'), { cause: error });
  }
}
