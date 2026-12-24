import { z } from 'zod';

export interface WriteOffTarget {
  id: number;
  name: string;
  debtCents: number;
}

export const writeOffFormSchema = z.object({
  understood: z.boolean().refine((understood) => understood),
});

export type WriteOffFormValues = z.infer<typeof writeOffFormSchema>;

export function formatWriteOffNumber(id: number): string {
  return `SDS-WR-${String(id).padStart(4, '0')}`;
}
