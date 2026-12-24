import vine from '@vinejs/vine';
import type { FieldContext } from '@vinejs/vine/types';
import { isIsoDate } from '#lib/dates';

export const isoDate = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
  if (typeof value === 'string' && !isIsoDate(value)) {
    field.report('The {{ field }} field must be a valid date in the YYYY-MM-DD format', 'isoDate', field);
  }
});

export const notBeforeStart = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
  if (typeof value === 'string' && value < field.parent.startDate) {
    field.report('The {{ field }} field must not be before the startDate field', 'notBeforeStart', field);
  }
});

export const dateRangeValidator = vine.create({
  startDate: vine.string().use(isoDate()),
  endDate: vine.string().use(isoDate()).use(notBeforeStart()),
});

export const runValidator = vine.create({
  startDate: vine.string().use(isoDate()),
  endDate: vine.string().use(isoDate()).use(notBeforeStart()),
  refresh: vine.boolean().optional(),
});
