import { ContentIdSchema } from '@btb/core';
import { ArmorSpecSchema, isExactWeight, ProvenanceSchema, ShieldSpecSchema } from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

/**
 * A reusable item definition (C2a, ADR 0029): what a kind of item is, never who holds one or
 * where it is. Creatures' starting equipment and, later, adventure objects and runtime item
 * instances refer to definitions by id. Kinds are added as a system first needs them: armour and
 * Shields (C2a), adventuring gear and equipment packs (C2b). Weapons, tools, ammunition and
 * spellcasting foci arrive when something reads them.
 */
const ItemDefinitionBase = {
  schemaVersion: z.literal(1),
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  provenance: ProvenanceSchema,
  /**
   * Pounds (SRD 5.2.1 Equipment tables): 0 for the table's "—", in hundredths at finest (½ lb).
   * A pack's weight is its contents' and is checked against them; it is never added on top.
   */
  weightLb: z
    .number()
    .nonnegative()
    .max(10_000)
    .refine(isExactWeight, 'weight must be a whole number of hundredths of a pound'),
  /** Copper pieces: 100 CP = 1 GP (SRD 5.2.1, Coins, p. 89). */
  costCp: z.number().int().nonnegative(),
};

/** Strict: a misspelled key is an error, never silently dropped. */
const PackContentSchema = z.strictObject({
  item: ContentIdSchema,
  quantity: z.number().int().min(1).max(1000),
});

/**
 * Problems with packs against the other definitions: unknown contents, a pack inside a pack, the
 * same item listed twice, and a pack weight that is not the sum of its contents (the SRD's pack
 * weights all are).
 */
export function itemDefinitionProblems(
  items: ReadonlyMap<string, ItemDefinition>,
): { readonly id: string; readonly message: string }[] {
  const problems: { id: string; message: string }[] = [];
  for (const item of items.values()) {
    if (item.kind !== 'pack') continue;
    const seen = new Set<string>();
    let hundredths = 0;
    let complete = true;
    item.contents.forEach((content, index) => {
      const where = `contents.${index}`;
      const inner = items.get(content.item);
      if (seen.has(content.item))
        problems.push({ id: item.id, message: `${where}: "${content.item}" listed twice` });
      seen.add(content.item);
      if (!inner) {
        problems.push({ id: item.id, message: `${where}: unknown item "${content.item}"` });
        complete = false;
      } else if (inner.kind === 'pack') {
        problems.push({ id: item.id, message: `${where}: a pack cannot contain another pack` });
        complete = false;
      } else {
        hundredths += Math.round(inner.weightLb * 100) * content.quantity;
      }
    });
    if (complete && hundredths !== Math.round(item.weightLb * 100)) {
      problems.push({
        id: item.id,
        message: `weight ${item.weightLb} lb is not the sum of its contents (${hundredths / 100} lb)`,
      });
    }
  }
  return problems;
}

export const ItemDefinitionSchema = z.discriminatedUnion('kind', [
  z.object({ ...ItemDefinitionBase, kind: z.literal('armor'), armor: ArmorSpecSchema }),
  z.object({ ...ItemDefinitionBase, kind: z.literal('shield'), shield: ShieldSpecSchema }),
  /** Adventuring gear (pp. 94 to 101): a catalog entry; its uses are not modelled yet. */
  z.object({ ...ItemDefinitionBase, kind: z.literal('gear') }),
  /**
   * An equipment pack (pp. 95 to 99): a bundle of other definitions, bought together. Carrying a
   * pack means carrying its contents; the pack is never weighed or counted as an item of its own.
   */
  z.object({
    ...ItemDefinitionBase,
    kind: z.literal('pack'),
    contents: z.array(PackContentSchema).min(1).max(50),
  }),
]);
export type ItemDefinition = z.infer<typeof ItemDefinitionSchema>;
