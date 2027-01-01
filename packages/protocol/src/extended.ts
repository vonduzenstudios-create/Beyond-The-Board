import { ContentIdSchema } from '@btb/core';
import { WeaponMasterySchema } from '@btb/rules';
import { z } from 'zod';
import { CombatSpellSchema } from './combat';

/** Font of Magic. The controller sees the actual gain after the cap. */
export const MagicSlotsSchema = z
  .array(
    z.object({
      level: z.number().int().min(1).max(5),
      gain: z.number().int().min(1).max(5),
    }),
  )
  .min(1)
  .max(5);

export const FamiliarSchema = z.object({
  form: z.enum([
    'bat',
    'cat',
    'frog',
    'hawk',
    'lizard',
    'octopus',
    'owl',
    'rat',
    'raven',
    'spider',
    'weasel',
  ]),
  spirit: z.enum(['celestial', 'fey', 'fiend']),
});
export const ExtendedChoiceSchema = z.discriminatedUnion('spellId', [
  z.object({
    spellId: z.literal('mending'),
    repair: z.string().trim().min(1).max(100),
    inches: z.number().int().min(1).max(12),
  }),
  z.object({
    spellId: z.literal('prayer-of-healing'),
    level: z.number().int().min(2).max(9),
    targets: z.array(ContentIdSchema).min(1).max(5),
  }),
  z.object({ spellId: z.literal('find-familiar'), ritual: z.boolean(), familiar: FamiliarSchema }),
]);
export type ExtendedChoice = z.infer<typeof ExtendedChoiceSchema>;
export const CastingSchema = z.object({
  characterId: ContentIdSchema,
  choice: ExtendedChoiceSchema,
  minutes: z.number().int().positive(),
});
export const PendingCastingSchema = CastingSchema.extend({
  castingId: z.number().int().positive(),
});
export const MasteryWeaponsSchema = z.array(ContentIdSchema).min(2).max(4);
export const PreparationSchema = z.object({
  key: z.enum(['cleric.prepared', 'wizard.prepared', 'paladin.prepared', 'ranger.prepared']),
  ids: z.array(ContentIdSchema).max(30),
});
export const RestSchema = z.object({
  interrupted: z.boolean().optional(),
  hours: z.number().int().positive(),
  restId: z.number().int().positive(),
});
export const CampSchema = z.object({
  recovery: z
    .object({
      short: z.enum(['resting', 'spending']).optional(),
      memorize: z.literal(true).optional(),
      fontSlots: z.array(z.number().int().min(1).max(5)).min(1).max(5).optional(),
      magicSlots: MagicSlotsSchema.optional(),
      cunning: z
        .object({
          level: z.number().int().min(1).max(5),
          count: z.number().int().min(0).max(4),
          unavailable: z.string().optional(),
        })
        .optional(),
      sorcery: z
        .object({ count: z.number().int().min(0).max(10), unavailable: z.string().optional() })
        .optional(),
      arcane: z
        .object({
          budget: z.number().int().min(1).max(10),
          options: z.array(z.array(z.number().int().min(1).max(5)).min(1).max(10)),
          unavailable: z.string().optional(),
        })
        .optional(),
      dice: z.array(
        z.object({ die: z.number().int(), count: z.number().int(), left: z.number().int() }),
      ),
      constitution: z.number().int(),
      missing: z.number().int().nonnegative(),
      exhaustion: z.number().int().min(0).max(6),
    })
    .optional(),
  characterId: ContentIdSchema,
  hours: z.number().int().positive(),
  rested: z.boolean(),
  pending: RestSchema.optional(),
  practice: z
    .object({
      ids: MasteryWeaponsSchema,
      limit: z.number().int().min(1).max(2),
      choices: z.array(
        z.object({ id: ContentIdSchema, name: z.string(), mastery: WeaponMasterySchema }),
      ),
    })
    .optional(),
  preparation: PreparationSchema.extend({
    /** Only ordinary preparations can change. The host derives this limit. */
    limit: z.literal(1).optional(),
    choices: z.array(
      z.object({ id: ContentIdSchema, name: z.string(), sheetOnly: z.literal(true).optional() }),
    ),
  }).optional(),
});
export type Camp = z.infer<typeof CampSchema>;
export const CompanionSchema = z.object({
  senses: z
    .object({
      special: z.string(),
      available: z.boolean(),
      active: z.boolean(),
      canSee: z.boolean(),
      canHear: z.boolean(),
      region: z.string().optional(),
      visible: z.array(z.string()).optional(),
      earshot: z.array(z.string()).optional(),
    })
    .optional(),
  reactionReady: z.boolean().optional(),
  characterId: ContentIdSchema,
  familiar: FamiliarSchema,
  entityId: ContentIdSchema.optional(),
  bearing: z.string().optional(),
  feet: z.number().optional(),
  speed: z.number().optional(),
  turn: z.boolean(),
  helpTargets: z.array(ContentIdSchema).optional(),
  steps: z.array(z.string()),
  /** The first open landing beyond visible allies, separately from a single step. */
  passages: z
    .array(
      z.object({
        direction: z.string(),
        distance: z.number().int().min(10).max(25).multipleOf(5),
        cost: z.number().int().positive(),
      }),
    )
    .max(8)
    .optional(),
  /** Prices for a single known five-foot step. Only steps is permission to move. */
  stepCosts: z
    .array(z.object({ direction: z.string(), feet: z.number().int().positive() }))
    .max(8)
    .optional(),
});
export type Companion = z.infer<typeof CompanionSchema>;
export const ExtendedBookSchema = z.object({
  characterId: ContentIdSchema,
  spells: z.array(CombatSpellSchema),
  pending: PendingCastingSchema.optional(),
  familiar: FamiliarSchema.optional(),
});
export type ExtendedBook = z.infer<typeof ExtendedBookSchema>;
