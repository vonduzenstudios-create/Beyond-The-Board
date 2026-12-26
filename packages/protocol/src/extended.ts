import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';
import { CombatSpellSchema } from './combat';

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
export const PreparationSchema = z.object({
  key: z.enum(['cleric.prepared', 'wizard.prepared']),
  ids: z.array(ContentIdSchema).max(30),
});
export const RestSchema = z.object({
  interrupted: z.boolean().optional(),
  hours: z.number().int().positive(),
  restId: z.number().int().positive(),
});
export const CampSchema = z.object({
  characterId: ContentIdSchema,
  hours: z.number().int().positive(),
  rested: z.boolean(),
  pending: RestSchema.optional(),
  preparation: PreparationSchema.extend({
    choices: z.array(z.object({ id: ContentIdSchema, name: z.string() })),
  }).optional(),
});
export type Camp = z.infer<typeof CampSchema>;
export const CompanionSchema = z.object({
  characterId: ContentIdSchema,
  familiar: FamiliarSchema,
  entityId: ContentIdSchema.optional(),
  bearing: z.string().optional(),
  feet: z.number().optional(),
  speed: z.number().optional(),
  turn: z.boolean(),
  helpTargets: z.array(ContentIdSchema).optional(),
  steps: z.array(z.string()),
});
export type Companion = z.infer<typeof CompanionSchema>;
export const ExtendedBookSchema = z.object({
  characterId: ContentIdSchema,
  spells: z.array(CombatSpellSchema),
  pending: PendingCastingSchema.optional(),
  familiar: FamiliarSchema.optional(),
});
export type ExtendedBook = z.infer<typeof ExtendedBookSchema>;
