import { ContentIdSchema } from '@btb/core';
import { ClassIdSchema, ProvenanceSchema, SpellSchoolSchema } from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { RulesReferenceSchema } from './origins';

/**
 * A spell definition (C3g, ADR 0031 §15): the entries of a spell description ("Spells", Casting
 * Spells, SRD 5.2.1 pp. 104-106) as data, a short summary, and the complete description. What a
 * character knows or prepares is resolved by the build from these definitions; casting and spell
 * effects are not modelled yet (MISSING_SYSTEMS `spellcasting`).
 */
export const SpellDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    /** 0 for a cantrip (p. 104). */
    level: z.number().int().min(0).max(9),
    school: SpellSchoolSchema,
    /**
     * The classes whose spell lists include the spell: the names in parentheses after its school
     * ("Spells", Class Spell Lists, p. 105).
     */
    classes: z.array(ClassIdSchema).min(1).max(8),
    /** The Casting Time entry as printed ("Action", "1 minute or Ritual", a Reaction trigger). */
    castingTime: z.string().trim().min(1).max(200),
    /** Whether the spell has the Ritual tag (p. 104); must agree with the Casting Time entry. */
    ritual: z.boolean(),
    range: z.string().trim().min(1).max(80),
    components: z.strictObject({
      verbal: z.boolean(),
      somatic: z.boolean(),
      /** The Material component as printed in parentheses, with any cost and consumption. */
      material: z.string().trim().min(1).max(200).optional(),
    }),
    /** The Duration entry as printed. */
    duration: z.string().trim().min(1).max(80),
    /** Whether the spell needs Concentration; must agree with the Duration entry. */
    concentration: z.boolean(),
    provenance: ProvenanceSchema,
    /** The page of the spell description. */
    reference: RulesReferenceSchema.optional(),
    summary: z.string().trim().min(1).max(200),
    /** The complete description (verbatim for SRD spells). */
    description: NonEmptyTextSchema,
  })
  .superRefine((spell, context) => {
    if (new Set(spell.classes).size !== spell.classes.length) {
      context.addIssue({ code: 'custom', message: 'a class is listed twice', path: ['classes'] });
    }
    if (spell.ritual !== /\bRitual\b/.test(spell.castingTime)) {
      context.addIssue({
        code: 'custom',
        message: 'ritual must match the Ritual tag in the Casting Time entry',
        path: ['ritual'],
      });
    }
    if (spell.concentration !== spell.duration.startsWith('Concentration')) {
      context.addIssue({
        code: 'custom',
        message: 'concentration must match the Duration entry',
        path: ['concentration'],
      });
    }
    const { verbal, somatic, material } = spell.components;
    if (!verbal && !somatic && material === undefined) {
      context.addIssue({
        code: 'custom',
        message: 'a spell has at least one component',
        path: ['components'],
      });
    }
  });
export type SpellDefinition = z.infer<typeof SpellDefinitionSchema>;
