import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';
import type { ArmorCategory } from './armor';

/** ADR 0029. One instance for a stack. Changing what is worn never mints items. */
export const ItemInstanceRefSchema = z.strictObject({
  kind: z.literal('item'),
  instanceId: z.string().min(1).max(512),
});
export const EquipmentRecordSchema = z.strictObject({
  instanceId: ItemInstanceRefSchema.shape.instanceId,
  item: ContentIdSchema,
  quantity: z.number().int().positive().max(1000),
  equipped: z.boolean(),
  /** Expended pieces and the part fired in the current or just-finished encounter. */
  spent: z.number().int().nonnegative().optional(),
  fired: z.number().int().positive().optional(),
});
export type EquipmentRecord = z.infer<typeof EquipmentRecordSchema>;

/** SRD 5.2.1 p. 92. The player confirms fictional time between encounters. */
export function armorChangeCost(kind: ArmorCategory | 'shield', equip: boolean): string {
  if (kind === 'shield') return 'Utilize action';
  const minutes = kind === 'heavy' ? (equip ? 10 : 5) : kind === 'medium' && equip ? 5 : 1;
  return minutes + ' min';
}
