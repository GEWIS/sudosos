import { z } from 'zod';

const PIN = /^[0-9]{4}$/;

export const pinFormSchema = z
  .object({
    pin: z.string().regex(PIN, 'till.pinFormat'),
    repeat: z.string().regex(PIN, 'till.pinFormat'),
  })
  .refine(({ pin, repeat }) => !PIN.test(pin) || !PIN.test(repeat) || pin === repeat, {
    message: 'till.pinMismatch',
    path: ['repeat'],
  });

export type PinFormInput = z.infer<typeof pinFormSchema>;
