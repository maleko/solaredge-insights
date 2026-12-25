import vine from '@vinejs/vine';
import { BANDS, DAY_TYPES } from '#lib/rates';
import { isoDate } from '#validators/run';

export const ratesValidator = vine.create({
  rates: vine
    .array(
      vine.object({
        retailer: vine.string(),
        startDate: vine.string().use(isoDate()),
        endDate: vine.string().use(isoDate()),
        peakCostInDollars: vine.number().min(0),
        shoulderCostInDollars: vine.number().min(0),
        offPeakCostInDollars: vine.number().min(0),
        feedInCostInDollars: vine.number().min(0),
        schedule: vine
          .array(
            vine.object({
              band: vine.enum(BANDS),
              from: vine.number().withoutDecimals().range([0, 23]),
              to: vine.number().withoutDecimals().range([1, 24]),
              days: vine.enum(DAY_TYPES).optional(),
              costInDollars: vine.number().min(0).optional(),
              feedInCostInDollars: vine.number().min(0).optional(),
            }),
          )
          .minLength(1),
      }),
    )
    .minLength(1),
});
