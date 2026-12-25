import vine from '@vinejs/vine';

export const petrolValidator = vine.create({
  electricCar: vine.object({ name: vine.string(), kWhPer100Km: vine.number().positive().min(1) }),
  petrolCar: vine.object({ name: vine.string(), litresPer100Km: vine.number().positive().min(1) }),
  prices: vine
    .array(
      vine.object({
        month: vine.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        // A price in cents is the most likely mistake.
        dollarsPerLitre: vine.number().positive().max(10),
      }),
    )
    .minLength(1),
});
