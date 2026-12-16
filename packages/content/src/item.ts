import { ContentIdSchema } from '@btb/core';
import {
  AbilitySchema,
  AmmunitionTypeSchema,
  ArmorSpecSchema,
  hasVariants,
  isExactWeight,
  ProvenanceSchema,
  ShieldSpecSchema,
  ToolProficiencySchema,
  WeaponSpecSchema,
} from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

/**
 * A reusable item definition (C2a, ADR 0029): what a kind of item is, never who holds one or
 * where it is. Creatures' starting equipment and, later, adventure objects and runtime item
 * instances refer to definitions by id. Kinds are added as a system first needs them: armour and
 * Shields (C2a), adventuring gear and equipment packs (C2b), weapons, ammunition, tools and
 * spellcasting foci (C3c).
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
  /**
   * Copper pieces: 100 CP = 1 GP (SRD 5.2.1, Coins, p. 89). `null` where the SRD gives no price
   * (the Wizard's spellbook, p. 78, C3e): written out, so a forgotten price is still an error.
   */
  costCp: z.number().int().nonnegative().nullable(),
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
    if (item.kind === 'focus' && item.focus.weapon !== undefined) {
      const weapon = items.get(item.focus.weapon);
      if (weapon?.kind !== 'weapon') {
        problems.push({
          id: item.id,
          message: `focus.weapon: "${item.focus.weapon}" is not a weapon definition`,
        });
      }
    }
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
  /** A weapon (Weapons table, p. 91). */
  z.object({ ...ItemDefinitionBase, kind: z.literal('weapon'), weapon: WeaponSpecSchema }),
  /** Ammunition as sold: a bundle of `count` pieces of one type (Ammunition table, p. 96). */
  z.object({
    ...ItemDefinitionBase,
    kind: z.literal('ammunition'),
    ammunition: z.strictObject({
      type: AmmunitionTypeSchema,
      count: z.number().int().min(1).max(100),
    }),
  }),
  /**
   * A tool (pp. 93 to 94): the proficiency it uses (one variant for a Gaming Set or Musical
   * Instrument, which each need their own), its ability, its Utilize uses with their DCs and what
   * it can craft, by name. Crafting and Utilize are not modelled; the GM reads them.
   */
  z.object({
    ...ItemDefinitionBase,
    kind: z.literal('tool'),
    tool: z.strictObject({
      proficiency: ToolProficiencySchema.refine((tool) => !hasVariants(tool), {
        message: 'a tool item is one variant, such as "dice-set", not the category',
      }),
      ability: AbilitySchema,
      utilize: z
        .array(z.strictObject({ action: NonEmptyTextSchema, dc: z.number().int().min(5).max(30) }))
        .min(1)
        .max(4),
      craft: z.array(NonEmptyTextSchema).max(30).default([]),
    }),
  }),
  /**
   * A spellcasting focus (Arcane Focus, p. 96; Druidic Focus and Holy Symbol, p. 97): who can use it is
   * the class's Spellcasting feature (C3g). A staff is also a Quarterstaff (`weapon`).
   */
  z.object({
    ...ItemDefinitionBase,
    kind: z.literal('focus'),
    focus: z.strictObject({
      /** `spellbook`: the Wizard's spellbook, a focus for Wizard spells only (p. 78, C3e). */
      type: z.enum(['arcane', 'druidic', 'holy-symbol', 'spellbook']),
      /** How a Holy Symbol is used (p. 97); other foci are held. */
      use: z.enum(['held', 'worn-or-held', 'borne']).default('held'),
      weapon: ContentIdSchema.optional(),
    }),
  }),
]);
export type ItemDefinition = z.infer<typeof ItemDefinitionSchema>;
