import { z } from 'zod';

export const payoutsSearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  request: z.coerce.number().int().min(1).optional().catch(undefined),
});

export type PayoutsSearch = z.infer<typeof payoutsSearchSchema>;
