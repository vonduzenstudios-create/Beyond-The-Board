import { ContentIdSchema } from '@btb/core';
import { DamageTypeSchema, WeaponRangeSchema } from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

/**
 * One attack in a stat block (ADR 0035): its attack bonus and the average damage the stat block
 * states, which combat always deals ("Use average damage for speed"). A melee attack has a reach,
 * a ranged attack a range.
 */
export const StatBlockAttackSchema = z
  .strictObject({
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    type: z.enum(['melee', 'ranged']),
    bonus: z.number().int().min(-5).max(20),
    /** Melee only: 5 ft unless stated. */
    reachFeet: z.number().int().min(5).max(30).multipleOf(5).optional(),
    /** Ranged only: normal and long range in feet. */
    range: WeaponRangeSchema.optional(),
    damage: z.strictObject({
      average: z.number().int().min(0).max(300),
      type: DamageTypeSchema,
    }),
    /**
     * Advantage on the attack roll while a conscious ally of the attacker is within 5 feet of the
     * target (a pack rule, such as the Ratcatcher's giant rats).
     */
    allyAdjacentAdvantage: z.boolean().default(false),
  })
  .superRefine((attack, context) => {
    if (attack.type === 'melee' && attack.range) {
      context.addIssue({
        code: 'custom',
        message: 'a melee attack has a reach, not a range',
        path: ['range'],
      });
    }
    if (attack.type === 'ranged' && !attack.range) {
      context.addIssue({
        code: 'custom',
        message: 'a ranged attack needs a range',
        path: ['range'],
      });
    }
    if (attack.type === 'ranged' && attack.reachFeet !== undefined) {
      context.addIssue({
        code: 'custom',
        message: 'a ranged attack has a range, not a reach',
        path: ['reachFeet'],
      });
    }
  });
export type StatBlockAttack = z.infer<typeof StatBlockAttackSchema>;

/**
 * The combat numbers of a stat block (ADR 0035): Armor Class, Hit Point maximum, the Initiative
 * modifier and its attacks, as the module writes them, with the template's provenance. A creature
 * with a `character` section derives these instead and must not have one.
 */
export const CombatStatBlockSchema = z
  .strictObject({
    armorClass: z.number().int().min(1).max(30),
    hitPoints: z.number().int().min(1).max(999),
    damageDefenses: z
      .strictObject({
        resistances: z.array(DamageTypeSchema).max(DamageTypeSchema.options.length).optional(),
        immunities: z.array(DamageTypeSchema).max(DamageTypeSchema.options.length).optional(),
        vulnerabilities: z.array(DamageTypeSchema).max(DamageTypeSchema.options.length).optional(),
      })
      .optional(),
    /** The Initiative modifier as written; omitted, the Dexterity modifier. */
    initiative: z.number().int().min(-10).max(20).optional(),
    attacks: z.array(StatBlockAttackSchema).min(1).max(6),
  })
  .superRefine((block, context) => {
    const seen = new Set<string>();
    block.attacks.forEach((attack, index) => {
      if (seen.has(attack.id)) {
        context.addIssue({
          code: 'custom',
          message: `attack "${attack.id}" is listed twice`,
          path: ['attacks', index, 'id'],
        });
      }
      seen.add(attack.id);
    });
  });
export type CombatStatBlock = z.infer<typeof CombatStatBlockSchema>;
