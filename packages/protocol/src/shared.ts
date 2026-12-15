import { z } from 'zod';

export const GridCellSchema = z.object({
  col: z.number().int(),
  row: z.number().int(),
});
