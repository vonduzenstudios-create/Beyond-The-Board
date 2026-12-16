import { ContentIdSchema } from '@btb/core';
import { ArmorSpecSchema, ProvenanceSchema, ShieldSpecSchema } from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

/**
 * A reusable item definition (C2a, ADR 0029): what a kind of item is, never who holds one or
 * where it is. Creatures' starting equipment and, later, adventure objects and runtime item
 * instances refer to definitions by id. Kinds are added as a system first needs them: armour and
 * Shields now, weapons, gear, ammunition and coins with C2b.
 */
const ItemDefinitionBase = {
  schemaVersion: z.literal(1),
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  provenance: ProvenanceSchema,
  /** Pounds (SRD 5.2.1 Equipment tables). */
  weightLb: z.number().nonnegative().max(10_000),
  /** Copper pieces: 100 CP = 1 GP (SRD 5.2.1, Coins, p. 89). */
  costCp: z.number().int().nonnegative(),
};

export const ItemDefinitionSchema = z.discriminatedUnion('kind', [
  z.object({ ...ItemDefinitionBase, kind: z.literal('armor'), armor: ArmorSpecSchema }),
  z.object({ ...ItemDefinitionBase, kind: z.literal('shield'), shield: ShieldSpecSchema }),
]);
export type ItemDefinition = z.infer<typeof ItemDefinitionSchema>;
