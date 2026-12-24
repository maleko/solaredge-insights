import vine from '@vinejs/vine';
import { isoDate, notBeforeStart } from '#validators/run';

export const billsValidator = vine.create({
  bills: vine
    .array(
      vine.object({
        retailer: vine.string(),
        startDate: vine.string().use(isoDate()),
        endDate: vine.string().use(isoDate()).use(notBeforeStart()),
        amountInDollars: vine.number().nullable(),
        gridImportInKwh: vine.number().min(0).nullable(),
        feedInInKwh: vine.number().min(0).nullable(),
        note: vine.string().nullable().optional(),
      }),
    )
    .minLength(1),
});
