import { z } from 'zod';

export const wrappedSearchSchema = z.object({
  card: z.coerce.number().int().min(1).optional().catch(undefined),
});

export function cardIndex(card: number | undefined, cardCount: number): number {
  return card !== undefined && card <= cardCount ? card - 1 : 0;
}
