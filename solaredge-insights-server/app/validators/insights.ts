import vine from '@vinejs/vine';
import { isIsoDate } from '#lib/dates';

const period = vine.createRule((value: unknown, _, field) => {
  if (typeof value === 'string' && /^\d{4}(-\d{2}){0,2}$/.test(value) && isIsoDate(`${value}-01-01`.slice(0, 10)))
    return;
  field.report(
    'The {{ field }} field must be a year, a month or a day, such as 2022, 2022-03 or 2022-03-14',
    'period',
    field,
  );
});

export const insightsValidator = vine.create({
  period: vine.string().use(period()).optional(),
});
