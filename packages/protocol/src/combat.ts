import { ContentIdSchema } from '@btb/core';
import { DamageTypeSchema, DiceRequestSchema, RawDieSchema, RollMethodSchema } from '@btb/rules';
import { z } from 'zod';

/**
 * Shapes shared by combat commands, events and views (ADR 0035). An encounter is one authored
 * fight; a roll is identified by the sequence number of the event that requested it.
 */
export const CombatSideSchema = z.enum(['party', 'foes']);
export type CombatSide = z.infer<typeof CombatSideSchema>;

export const CombatRollIdSchema = z.number().int().positive();

export const CombatRollKindSchema = z.enum(['initiative', 'attack', 'damage', 'healing']);

export const CombatSpellSchema = z.object({
  id: ContentIdSchema,
  name: z.string(),
  source: z.string(),
  level: z.number().int(),
  slots: z.array(z.number().int()),
  rangeFeet: z.number().int(),
  bonus: z.boolean(),
  healing: z.boolean(),
  summary: z.string(),
  targets: z.array(ContentIdSchema).optional(),
});
export type CombatSpell = z.infer<typeof CombatSpellSchema>;

export const CombatEffectSchema = z.object({
  kind: z.enum(['dodge', 'help', 'guiding-bolt', 'ray-of-frost', 'reaction']),
  creatureId: ContentIdSchema,
  targetId: ContentIdSchema,
  round: z.number().int(),
});
export type CombatRollKind = z.infer<typeof CombatRollKindSchema>;

export const EncounterOutcomeSchema = z.enum([
  /** Every foe is down or gone, at least one down. */
  'victory',
  /** Every foe that was still standing fled. */
  'foes-fled',
  /** Every combatant on the party's side is down. */
  'defeat',
  /** The GM or the host stopped the fight. */
  'stopped',
]);
export type EncounterOutcome = z.infer<typeof EncounterOutcomeSchema>;

/** A rolled d20 or damage roll as the table sees it. */
export const CombatDiceSchema = z.object({
  method: RollMethodSchema,
  initiatedBy: z.enum(['player', 'system']),
  rawDice: z.array(RawDieSchema),
  kept: z.array(z.number().int()),
  modifierTotal: z.number().int(),
  total: z.number().int(),
});
export type CombatDice = z.infer<typeof CombatDiceSchema>;

export const PendingCombatRollSchema = z.object({
  rollId: CombatRollIdSchema,
  kind: CombatRollKindSchema,
  creatureId: ContentIdSchema,
  targetId: ContentIdSchema.optional(),
  attackId: ContentIdSchema.optional(),
  attackName: z.string().optional(),
  /** Server-selected prepared source, paid level and remaining attacks against this target. */
  spell: z
    .object({
      source: z.string(),
      level: z.number().int(),
      rays: z.number().int(),
      potent: z.boolean().optional(),
      half: z.boolean().optional(),
    })
    .optional(),
  critical: z.boolean().optional(),
  request: DiceRequestSchema,
  /** When the system rolls it virtually; null when the campaign sets no roll timeout. */
  deadlineAt: z.number().int().nonnegative().nullable(),
});
export type PendingCombatRoll = z.infer<typeof PendingCombatRollSchema>;

/** One way a character you control can attack, for the combat panel. */
export const AttackOptionSchema = z.object({
  attackId: ContentIdSchema,
  name: z.string(),
  type: z.enum(['melee', 'ranged']),
  attackBonus: z.number().int(),
  /** "1d6 + 3 piercing" or "4 piercing". */
  damage: z.string(),
  damageType: DamageTypeSchema,
  reachFeet: z.number().int().optional(),
  range: z.object({ normal: z.number().int(), long: z.number().int() }).optional(),
});
export type AttackOption = z.infer<typeof AttackOptionSchema>;
