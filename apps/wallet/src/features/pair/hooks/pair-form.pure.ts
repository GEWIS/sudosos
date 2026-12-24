import { z } from 'zod';

const TILL_CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

export function normalizeTillCode(input: string): string {
  return input.replace(/[\s\p{Dash_Punctuation}]/gu, '').toUpperCase();
}

export function pairFormSchema(tillIds: readonly number[]) {
  return z.object({
    tillId: z
      .string()
      .refine((value) => tillIds.some((id) => String(id) === value), 'tillRequired')
      .transform(Number),
    code: z.string().transform(normalizeTillCode).pipe(z.string().regex(TILL_CODE, 'codeFormat')),
  });
}

export type PairFormInput = z.input<ReturnType<typeof pairFormSchema>>;
export type PairFormValues = z.output<ReturnType<typeof pairFormSchema>>;
