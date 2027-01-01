import { ContentIdSchema } from '@btb/core';
import {
  AbilitySchema,
  ClassIdSchema,
  CreatureSizeSchema,
  DamageTypeSchema,
  hasVariants,
  LanguageSchema,
  ProvenanceSchema,
  SkillSchema,
  SpellSchoolSchema,
  ToolProficiencySchema,
  WeaponCategorySchema,
  type Ability,
} from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

/**
 * Character origins and feats as reusable content (C3a, ADR 0031): what a background or a feat
 * grants, which choices it asks for and how far the game automates it. A character never copies
 * these; it names the definitions and records only its answers to their choice points.
 */

/** Where the full rules text is: the SRD 5.2.1 PDF page, for SRD content. */
export const RulesReferenceSchema = z.strictObject({
  document: z.literal('srd-5.2.1'),
  page: z.number().int().min(1).max(400),
});

/**
 * Systems the game does not have yet. A benefit that needs one says so, which is how the game
 * tells players honestly what is not automated. When a system is built its id is removed from this
 * list, so every benefit that named it fails validation until its status is revised.
 */
export const MISSING_SYSTEMS = [
  'attacks',
  'damage',
  'combat',
  'action-economy',
  'reactions',
  'saving-throws',
  'conditions',
  'rests',
  'hit-points',
  'spellcasting',
  'rerolls',
  'level-advancement',
  /** Limited uses (Second Wind): definitions arrive with C3f, counters with C5. */
  'resources',
  /** Changing a check after its roll (Tactical Mind). */
  'post-roll-changes',
] as const;
export const MissingSystemSchema = z.enum(MISSING_SYSTEMS);
export type MissingSystem = z.infer<typeof MissingSystemSchema>;

/**
 * How far the game automates a benefit (ADR 0031): `applied` is used in play now; `calculated` is
 * derived and shown but no game system reads it yet; `described` is text the GM rules on;
 * `unavailable` needs a system that does not exist and names it.
 */
export const AutomationSchema = z
  .strictObject({
    status: z.enum(['applied', 'calculated', 'described', 'unavailable']),
    needs: z.array(MissingSystemSchema).max(MISSING_SYSTEMS.length).default([]),
  })
  .refine((automation) => automation.status !== 'unavailable' || automation.needs.length > 0, {
    message: 'an unavailable benefit names the systems it needs',
  });
export type Automation = z.infer<typeof AutomationSchema>;

/** A grant a benefit gives without a choice, or that an option of a choice gives. */
export const GrantSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('jack-of-all-trades') }),
  z.strictObject({
    kind: z.literal('combat-feature'),
    feature: z.enum([
      'sneak-attack',
      'steady-aim',
      'cunning-action',
      'fast-hands-kit',
      'uncanny-dodge',
      'cunning-trip',
      'cunning-poison',
      'cunning-withdraw',
      'action-surge',
      'improved-critical',
      'dark-ones-blessing',
      'remarkable-athlete',
      'extra-attack',
      'two-weapon-fighting',
      'great-weapon-fighting',
      'savage-attacker',
      'channel-divinity',
      'divine-spark',
      'preserve-life',
      'lay-on-hands',
      'tactical-shift',
      'danger-sense',
      'grappler-advantage',
      'fast-wrestler',
      'reckless-attack',
      'frenzy',
      'rage',
      'innate-sorcery',
      'primal-knowledge',
      'dwarven-resilience',
      'gnomish-cunning',
      'halfling-nimbleness',
      'powerful-build-escape',
      'second-wind',
      'tactical-mind',
    ]),
  }),
  z.strictObject({
    kind: z.literal('spell-feature'),
    feature: z.enum([
      'spellcasting',
      'disciple-of-life',
      'potent-cantrip',
      'arcane-recovery',
      'memorize-spell',
      'ritual-adept',
      'magical-cunning',
      'sorcerous-restoration',
      'font-of-inspiration',
      'font-of-magic',
    ]),
  }),
  /** A bonus to Initiative (Alert, C3a). */
  z.strictObject({
    kind: z.literal('initiative-bonus'),
    value: z.literal('proficiency-bonus'),
  }),
  z.strictObject({ kind: z.literal('damage-resistance'), damageType: DamageTypeSchema }),
  /** Hit Point maximum +1 per character level (Dwarven Toughness, C3b). */
  z.strictObject({
    kind: z.literal('hit-point-maximum'),
    value: z.literal('character-level'),
  }),
  /** Count as larger for carrying capacity (Powerful Build, C3b). */
  z.strictObject({
    kind: z.literal('carrying-size'),
    steps: z.literal(1),
  }),
  /** A fixed range. A lineage may extend it without adding two ranges together. */
  z.strictObject({
    kind: z.literal('darkvision'),
    feet: z.number().int().positive().multipleOf(5).max(600),
  }),
  /** The Speed becomes this many feet (Wood Elf, C3b). */
  z.strictObject({
    kind: z.literal('speed'),
    feet: z.number().int().positive().multipleOf(5).max(120),
  }),
  /** A language (Thieves' Cant, C3d). */
  z.strictObject({ kind: z.literal('language'), language: LanguageSchema }),
  /** A tool proficiency (the Rogue's Thieves' Tools, C3d); one variant for a category. */
  z.strictObject({
    kind: z.literal('tool-proficiency'),
    tool: ToolProficiencySchema.refine((tool) => !hasVariants(tool), {
      message: 'a fixed tool names one variant',
    }),
  }),
  /** Unarmored Defense and Fast Movement (Barbarian, SRD 5.2.1 p. 29). */
  z.strictObject({ kind: z.literal('barbarian-unarmored-defense') }),
  /** Draconic Resilience, SRD 5.2.1 p. 69. The HP grant uses the existing single-class level. */
  z.strictObject({ kind: z.literal('draconic-resilience') }),
  z.strictObject({ kind: z.literal('fast-movement'), feet: z.literal(10) }),
  /** +N Armor Class while wearing armour (Defense, C3d). */
  z.strictObject({
    kind: z.literal('armor-class-while-armored'),
    value: z.number().int().min(1).max(5),
  }),
  /** Advantage on Initiative or on one kind of check (Remarkable Athlete, C3d). */
  z.strictObject({ kind: z.literal('advantage'), on: z.literal('initiative') }),
  z.strictObject({
    kind: z.literal('check-advantage'),
    ability: AbilitySchema,
    skill: SkillSchema,
  }),
  /** A Climb Speed equal to the Speed (Second-Story Work, C3d). */
  z.strictObject({ kind: z.literal('climb-speed'), value: z.literal('speed') }),
  /** Proficiency with a category of weapons (Protector Divine Order: Martial, C3e). */
  z.strictObject({ kind: z.literal('weapon-proficiency'), category: WeaponCategorySchema }),
  /** Training with a kind of armour (Protector Divine Order: Heavy, C3e). */
  z.strictObject({
    kind: z.literal('armor-training'),
    armor: z.enum(['light', 'medium', 'heavy', 'shield']),
  }),
  /**
   * A bonus to checks of one ability with some skills, equal to another ability's modifier with a
   * minimum (Thaumaturge: Intelligence (Arcana or Religion) + Wisdom modifier, at least 1; C3e).
   */
  z.strictObject({
    kind: z.literal('check-bonus'),
    ability: AbilitySchema,
    skills: z
      .array(SkillSchema)
      .min(1)
      .max(18)
      .refine((skills) => new Set(skills).size === skills.length, {
        message: 'a check bonus lists each skill once',
      }),
    modifierOf: AbilitySchema,
    minimum: z.number().int().min(0).max(5),
  }),
  /** +N to attack rolls with Ranged weapons (Archery, C3d). */
  z.strictObject({
    kind: z.literal('ranged-attack-bonus'),
    value: z.number().int().min(1).max(5),
  }),
  /**
   * Spells the class's spellcaster always has prepared, outside the number it prepares (Life
   * Domain Spells, C3g; "Always-Prepared Spells", p. 104). Class and subclass features only.
   */
  z.strictObject({
    kind: z.literal('always-prepared'),
    spells: z.array(ContentIdSchema).min(1).max(10),
  }),
  /** More cantrips of the class's list known (Thaumaturge, C3g). Class and subclass features only. */
  z.strictObject({ kind: z.literal('extra-cantrips'), count: z.number().int().min(1).max(5) }),
]);
/** Grants that add to a class's Spellcasting feature, so only class and subclass features give them. */
export const CLASS_SPELL_GRANTS = new Set<Grant['kind']>([
  'always-prepared',
  'extra-cantrips',
  'spell-feature',
]);
export type Grant = z.infer<typeof GrantSchema>;

/** Kebab-case id of a choice point within its definition. */
export const ChoiceIdSchema = ContentIdSchema;

const Count = z.number().int().min(1).max(10);

/**
 * A choice a definition asks the player to make (ADR 0031). The answer is recorded in the
 * character's `choices` under the key of the place the definition is taken, plus this id.
 */
export const ChoicePointSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('ability-increase'),
    from: z.union([z.array(AbilitySchema).min(1), z.literal('any')]),
    /** Allowed distributions, largest first: [2, 1] is "+2 to one, +1 to another". */
    patterns: z
      .array(z.array(z.number().int().min(1).max(2)).min(1).max(6))
      .min(1)
      .max(4),
    /** The score the increase cannot exceed (20; 30 for Epic Boons). */
    maximum: z.number().int().min(20).max(30),
  }),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('skill-or-tool'),
    count: Count,
  }),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('option'),
    options: z
      .array(
        z.strictObject({
          id: ContentIdSchema,
          name: NonEmptyTextSchema,
          /** What choosing this option grants (Wood Elf's Speed); most grant nothing directly. */
          grants: z.array(GrantSchema).max(5).default([]),
        }),
      )
      .min(2)
      .max(20),
  }),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('instrument'),
    count: Count,
  }),
  // The build records these choices without enabling spell modifications.
  z
    .strictObject({
      id: ChoiceIdSchema,
      kind: z.literal('metamagic'),
      count: Count,
      from: z.array(ChoiceIdSchema).min(2).max(20),
    })
    .refine(
      (choice) =>
        new Set(choice.from).size === choice.from.length && choice.count <= choice.from.length,
      { message: 'Metamagic requires enough distinct options' },
    ),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('skill'),
    count: Count,
    /** The skills to choose from, or any skill (Skillful, C3b). */
    from: z.union([z.array(SkillSchema).min(2), z.literal('any')]),
  }),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('feat'),
    /**
     * The kind of feat to choose (Versatile: an Origin feat, C3b); omitted, any feat whose
     * prerequisites the character meets (Ability Score Improvement, C3d).
     */
    category: z.enum(['origin', 'general', 'fighting-style', 'epic-boon']).optional(),
  }),
  /** Expertise in skills the character is proficient in (Rogue, C3d). */
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('expertise'),
    count: Count,
    /** The skills it may be chosen from (Scholar, C3e); omitted, any skill proficiency. */
    from: z.array(SkillSchema).min(2).optional(),
  }),
  /** Languages from the Standard table, or from either table (Thieves' Cant, C3d). */
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('language'),
    count: Count,
    from: z.enum(['standard', 'any']),
  }),
  /**
   * Kinds of weapons whose mastery properties the character can use (Weapon Mastery, C3d):
   * weapon definition ids, with proficiency required when `proficientOnly`. Different from every
   * other Weapon Mastery choice of the character.
   */
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('weapon-mastery'),
    meleeOnly: z.literal(true).optional(),
    count: Count,
    proficientOnly: z.boolean().default(false),
  }),
  /** The subclass of a class (C3d). */
  z.strictObject({ id: ChoiceIdSchema, kind: z.literal('subclass') }),
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('ability'),
    from: z.array(AbilitySchema).min(1),
  }),
  /**
   * Spells from a class's spell list (C3g): Magic Initiate's cantrips and level 1 spell, Evocation
   * Savant's spellbook spells. Exactly one of `level` and `maxLevel`, of `listChoice` and `list`,
   * and of `abilityChoice` and `into` (checked with the definition's other choices).
   */
  z.strictObject({
    id: ChoiceIdSchema,
    kind: z.literal('spell'),
    count: Count,
    /** Spells of exactly this level; 0 for cantrips. */
    level: z.number().int().min(0).max(9).optional(),
    /** Or level 1+ spells up to this level (Evocation Savant: "no higher than level 2"). */
    maxLevel: z.number().int().min(1).max(9).optional(),
    /** The `option` choice of this definition whose option ids are class ids naming the list. */
    listChoice: ChoiceIdSchema.optional(),
    /** Or a fixed list. */
    list: ClassIdSchema.optional(),
    /** Only spells of this school (Evocation Savant: Evocation). */
    school: SpellSchoolSchema.optional(),
    /**
     * The `ability` choice naming the spellcasting ability for these spells (Magic Initiate). The
     * spells are then the source's own: cantrips known, level 1+ spells always prepared.
     */
    abilityChoice: ChoiceIdSchema.optional(),
    /** Or the spells are added to the class's spellbook (Evocation Savant), for its ability. */
    into: z.literal('spellbook').optional(),
  }),
]);
export type ChoicePoint = z.infer<typeof ChoicePointSchema>;

/**
 * One named benefit of a feat: a short player-facing summary, how far it is automated, what it
 * grants and which of the feat's choices it uses.
 */
export const BenefitSchema = z.strictObject({
  name: NonEmptyTextSchema,
  summary: z.string().trim().min(1).max(200),
  automation: AutomationSchema,
  grants: z.array(GrantSchema).max(10).default([]),
  /** Ids of the definition's choice points this benefit uses. */
  uses: z.array(ChoiceIdSchema).max(10).default([]),
  /** The character level from which the benefit applies (Draconic Flight: 5); omitted, 1. */
  level: z.number().int().min(1).max(20).optional(),
  /**
   * The benefit is the character's only when this option of an `option` choice it uses is chosen
   * (Divine Order's Protector or Thaumaturge, C3e): otherwise it is neither listed nor applied.
   */
  when: z.strictObject({ choice: ChoiceIdSchema, option: ChoiceIdSchema }).optional(),
});
export type Benefit = z.infer<typeof BenefitSchema>;

/** Choice kinds whose answers change derived numbers when the build applies them. */
const MECHANICAL_CHOICES = new Set<ChoicePoint['kind']>([
  'ability-increase',
  'skill-or-tool',
  'instrument',
  'skill',
  'feat',
  'expertise',
  'language',
  'subclass',
]);

function isAutomated(benefit: Benefit): boolean {
  return benefit.automation.status === 'applied' || benefit.automation.status === 'calculated';
}

/**
 * The character level from which a choice is asked: the lowest level of the benefits that use it
 * (a benefit without a level applies from 1). A choice no benefit uses is asked from level 1.
 */
export function choiceLevel(choice: ChoicePoint, benefits: readonly Benefit[]): number {
  const levels = benefits.filter((b) => b.uses.includes(choice.id)).map((b) => b.level ?? 1);
  return levels.length > 0 ? Math.min(...levels) : 1;
}

/**
 * Checks a definition's choices against its benefits (ADR 0031): ids are unique, every used id
 * exists, an applied or calculated benefit grants or uses something, a described or unavailable
 * one grants nothing and uses no mechanical choice, and every mechanical choice (or option choice
 * whose options grant) is used by an applied or calculated benefit, because the build applies
 * only what such a benefit uses.
 */
function checkChoicesAndBenefits(
  choices: readonly ChoicePoint[],
  benefits: readonly Benefit[],
  benefitsKey: string,
  context: z.RefinementCtx,
): void {
  const ids = new Set<string>();
  choices.forEach((choice, index) => {
    if (ids.has(choice.id)) {
      context.addIssue({
        code: 'custom',
        message: `choice "${choice.id}" is declared twice`,
        path: ['choices', index, 'id'],
      });
    }
    ids.add(choice.id);
    if (choice.kind === 'option') {
      // One answer must mean one option: a repeated id would make the build depend on order.
      const optionIds = new Set<string>();
      choice.options.forEach((option, optionIndex) => {
        if (optionIds.has(option.id)) {
          context.addIssue({
            code: 'custom',
            message: `choice "${choice.id}" lists option "${option.id}" twice`,
            path: ['choices', index, 'options', optionIndex, 'id'],
          });
        }
        optionIds.add(option.id);
      });
    }
  });
  choices.forEach((choice, index) => {
    if (choice.kind !== 'spell') return;
    const problem = (message: string) =>
      context.addIssue({ code: 'custom', message, path: ['choices', index] });
    if ((choice.level === undefined) === (choice.maxLevel === undefined)) {
      problem('a spell choice gives exactly one of level and maxLevel');
    }
    if ((choice.listChoice === undefined) === (choice.list === undefined)) {
      problem('a spell choice gives exactly one of listChoice and list');
    }
    if ((choice.abilityChoice === undefined) === (choice.into === undefined)) {
      problem('a spell choice gives exactly one of abilityChoice and into');
    }
    if (choice.into === 'spellbook' && choice.level === 0) {
      problem('a spellbook holds level 1+ spells, not cantrips');
    }
    if (choice.listChoice !== undefined) {
      const list = choices.find((c) => c.id === choice.listChoice);
      if (list?.kind !== 'option') {
        problem(`spell list choice "${choice.listChoice}" is not an option choice`);
      } else if (!list.options.every((o) => ClassIdSchema.safeParse(o.id).success)) {
        problem(`the options of spell list choice "${choice.listChoice}" are class ids`);
      }
    }
    if (choice.abilityChoice !== undefined) {
      const ability = choices.find((c) => c.id === choice.abilityChoice);
      if (ability?.kind !== 'ability') {
        problem(`spellcasting ability choice "${choice.abilityChoice}" is not an ability choice`);
      }
    }
  });
  benefits.forEach((benefit, index) => {
    if (benefit.when) {
      const choice = choices.find((c) => c.id === benefit.when!.choice);
      const valid =
        choice?.kind === 'option' &&
        choice.options.some((o) => o.id === benefit.when!.option) &&
        benefit.uses.includes(choice.id);
      if (!valid) {
        context.addIssue({
          code: 'custom',
          message: `"when" names an option of an option choice the benefit uses`,
          path: [benefitsKey, index, 'when'],
        });
      }
      // Choices are asked whatever option is chosen: a conditional benefit may use only its own
      // option selector, or an unchosen option's choice would still grant (C3e review).
      if (benefit.uses.some((used) => used !== benefit.when!.choice)) {
        context.addIssue({
          code: 'custom',
          message: `a benefit with "when" uses only its option choice "${benefit.when.choice}"`,
          path: [benefitsKey, index, 'uses'],
        });
      }
    }
    for (const used of benefit.uses) {
      if (!ids.has(used)) {
        context.addIssue({
          code: 'custom',
          message: `benefit uses unknown choice "${used}"`,
          path: [benefitsKey, index, 'uses'],
        });
      }
    }
    if (isAutomated(benefit) && benefit.grants.length === 0 && benefit.uses.length === 0) {
      context.addIssue({
        code: 'custom',
        message: `an ${benefit.automation.status} benefit grants something or uses a choice`,
        path: [benefitsKey, index, 'automation'],
      });
    }
    // A described or unavailable benefit changes no number: it may not grant a bonus or use a
    // choice that grants one (an ability increase, proficiencies, a feat). Choices that only
    // record what a missing system will need (a spell list, spells, a lineage) are allowed.
    if (!isAutomated(benefit)) {
      if (benefit.grants.length > 0) {
        context.addIssue({
          code: 'custom',
          message: `a ${benefit.automation.status} benefit cannot grant a mechanical bonus`,
          path: [benefitsKey, index, 'grants'],
        });
      }
      for (const used of benefit.uses) {
        const choice = choices.find((c) => c.id === used);
        if (choice && MECHANICAL_CHOICES.has(choice.kind)) {
          context.addIssue({
            code: 'custom',
            message: `a ${benefit.automation.status} benefit cannot use the ${choice.kind} choice "${used}"`,
            path: [benefitsKey, index, 'uses'],
          });
        }
      }
    }
  });
  // The build applies every answer to a mechanical choice, so one must be what an applied or
  // calculated benefit uses: otherwise a described or unavailable benefit could still grant
  // proficiencies or increases by leaving `uses` out.
  const automatedUses = new Set(benefits.filter(isAutomated).flatMap((b) => b.uses));
  choices.forEach((choice, index) => {
    const grantingOption =
      choice.kind === 'option' && choice.options.some((o) => o.grants.length > 0);
    if ((MECHANICAL_CHOICES.has(choice.kind) || grantingOption) && !automatedUses.has(choice.id)) {
      context.addIssue({
        code: 'custom',
        message: `the ${choice.kind} choice "${choice.id}" is not used by an applied or calculated benefit`,
        path: ['choices', index, 'id'],
      });
    }
  });
}

/**
 * A feat or species is not part of a class, so it cannot add to a class's Spellcasting feature:
 * no always-prepared spells or extra cantrips, no spells into a spellbook (C3g).
 */
function classOnlyProblems(
  choices: readonly ChoicePoint[],
  benefits: readonly Benefit[],
  benefitsKey: string,
  context: z.RefinementCtx,
): void {
  benefits.forEach((benefit, index) => {
    const grants = [
      ...benefit.grants,
      ...benefit.uses.flatMap((used) => {
        const choice = choices.find((c) => c.id === used);
        return choice?.kind === 'option' ? choice.options.flatMap((o) => o.grants) : [];
      }),
    ];
    for (const grant of grants) {
      if (CLASS_SPELL_GRANTS.has(grant.kind)) {
        context.addIssue({
          code: 'custom',
          message: `only a class or subclass feature can grant ${grant.kind}`,
          path: [benefitsKey, index, 'grants'],
        });
      }
    }
  });
  choices.forEach((choice, index) => {
    if (choice.kind === 'spell' && choice.into !== undefined) {
      context.addIssue({
        code: 'custom',
        message: 'only a subclass can add spells to its class spellbook',
        path: ['choices', index, 'into'],
      });
    }
  });
}

export const FeatCategorySchema = z.enum(['origin', 'general', 'fighting-style', 'epic-boon']);

/** A feat ("Feats", Parts of a Feat, SRD 5.2.1 p. 87). */
export const FeatDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    category: FeatCategorySchema,
    provenance: ProvenanceSchema,
    reference: RulesReferenceSchema.optional(),
    /** The complete rules text (verbatim for SRD feats). */
    description: NonEmptyTextSchema,
    /**
     * Whether the feat can be taken more than once. `different-option` names an `option` choice
     * whose answer must differ each time (Magic Initiate's spell list, p. 87).
     */
    repeatable: z
      .union([z.boolean(), z.strictObject({ differentOption: ChoiceIdSchema })])
      .default(false),
    /**
     * What a character needs to take the feat, checked at the level it is taken ("Parts of a
     * Feat", Prerequisite, p. 87): a character level, a score of 13+ in one of some abilities,
     * the Fighting Style feature.
     */
    prerequisite: z
      .strictObject({
        level: z.number().int().min(1).max(20).optional(),
        abilityAtLeast: z
          .strictObject({
            anyOf: z.array(AbilitySchema).min(1).max(6),
            score: z.number().int().min(1).max(30),
          })
          .optional(),
        feature: z.enum(['fighting-style']).optional(),
      })
      .optional(),
    choices: z.array(ChoicePointSchema).max(10).default([]),
    benefits: z.array(BenefitSchema).min(1).max(10),
  })
  .superRefine((feat, context) => {
    checkChoicesAndBenefits(feat.choices, feat.benefits, 'benefits', context);
    const options = new Set(feat.choices.filter((c) => c.kind === 'option').map((c) => c.id));
    classOnlyProblems(feat.choices, feat.benefits, 'benefits', context);
    feat.choices.forEach((choice, index) => {
      if (choice.kind === 'feat') {
        // A feat that grants a feat would need nested answer keys and cycle checks: not in C3.
        context.addIssue({
          code: 'custom',
          message: 'a feat cannot ask for another feat',
          path: ['choices', index, 'kind'],
        });
      }
    });
    if (typeof feat.repeatable === 'object' && !options.has(feat.repeatable.differentOption)) {
      context.addIssue({
        code: 'custom',
        message: `"${feat.repeatable.differentOption}" is not an option choice of this feat`,
        path: ['repeatable'],
      });
    }
  });
export type FeatDefinition = z.infer<typeof FeatDefinitionSchema>;

/**
 * A background's tool: a specific tool, or one chosen from a category ("Character Origins",
 * Parts of a Background, Tool Proficiency, p. 83). Categories with variants require a variant.
 */
export const BackgroundToolSchema = z.union([
  z.strictObject({
    tool: ToolProficiencySchema.refine((tool) => !hasVariants(tool), {
      message: 'a fixed tool names one variant; use { "choose": ... } for a category',
    }),
  }),
  z.strictObject({ choose: z.enum(['artisans-tools', 'gaming-set', 'musical-instrument']) }),
]);

/** An answer that a definition fixes for one of its feat's choices (Magic Initiate (Cleric)). */
export const PresetAnswerSchema = z.union([ContentIdSchema, z.array(ContentIdSchema).max(10)]);

/** A background ("Character Origins", Parts of a Background, SRD 5.2.1 p. 83). */
export const BackgroundDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    provenance: ProvenanceSchema,
    reference: RulesReferenceSchema.optional(),
    summary: z.string().trim().min(1).max(200),
    /** The complete entry (verbatim for SRD backgrounds). */
    description: NonEmptyTextSchema,
    /** The three abilities the background may increase: +2 and +1, or +1 to all three. */
    abilityScores: z.tuple([AbilitySchema, AbilitySchema, AbilitySchema]),
    /** The Origin feat it gives, with any choice the background fixes. */
    feat: z.strictObject({
      id: ContentIdSchema,
      preset: z.record(ChoiceIdSchema, PresetAnswerSchema).default({}),
    }),
    skillProficiencies: z.tuple([SkillSchema, SkillSchema]),
    tool: BackgroundToolSchema,
  })
  .superRefine((background, context) => {
    if (new Set<Ability>(background.abilityScores).size !== 3) {
      context.addIssue({
        code: 'custom',
        message: 'a background lists three different abilities',
        path: ['abilityScores'],
      });
    }
    if (background.skillProficiencies[0] === background.skillProficiencies[1]) {
      context.addIssue({
        code: 'custom',
        message: 'a background gives two different skills',
        path: ['skillProficiencies'],
      });
    }
  });
export type BackgroundDefinition = z.infer<typeof BackgroundDefinitionSchema>;

/** The background's ability increase as a choice point: +2/+1 or +1/+1/+1, at most 20 (p. 83). */
export function backgroundAbilityChoice(background: BackgroundDefinition): ChoicePoint {
  return {
    id: 'ability-scores',
    kind: 'ability-increase',
    from: [...background.abilityScores],
    patterns: [
      [2, 1],
      [1, 1, 1],
    ],
    maximum: 20,
  };
}

/**
 * Problems with backgrounds against the feats: the feat must exist and be an Origin feat ("A
 * background gives your character a specified Origin feat", p. 83), and a preset must answer one
 * of the feat's `option` choices with one of its options.
 */
export function backgroundProblems(
  backgrounds: ReadonlyMap<string, BackgroundDefinition>,
  feats: ReadonlyMap<string, FeatDefinition>,
): { readonly id: string; readonly message: string }[] {
  const problems: { id: string; message: string }[] = [];
  for (const background of backgrounds.values()) {
    const feat = feats.get(background.feat.id);
    if (!feat) {
      problems.push({ id: background.id, message: `unknown feat "${background.feat.id}"` });
      continue;
    }
    if (feat.category !== 'origin') {
      problems.push({
        id: background.id,
        message: `a background gives an Origin feat, not the ${feat.category} feat "${feat.id}"`,
      });
    }
    for (const [choiceId, answer] of Object.entries(background.feat.preset)) {
      const choice = feat.choices.find((c) => c.id === choiceId);
      if (choice?.kind !== 'option') {
        problems.push({
          id: background.id,
          message: `feat.preset.${choiceId}: "${feat.id}" has no option choice "${choiceId}"`,
        });
      } else if (typeof answer !== 'string' || !choice.options.some((o) => o.id === answer)) {
        problems.push({
          id: background.id,
          message: `feat.preset.${choiceId}: not one of ${choice.options.map((o) => o.id).join(', ')}`,
        });
      }
    }
  }
  return problems;
}

/** A species ("Character Species", Parts of a Species, SRD 5.2.1 pp. 83-84). */
export const SpeciesDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    provenance: ProvenanceSchema,
    reference: RulesReferenceSchema.optional(),
    summary: z.string().trim().min(1).max(200),
    /** The complete entry (verbatim for SRD species). */
    description: NonEmptyTextSchema,
    /** Every species in the SRD is Humanoid (p. 83). */
    creatureType: z.enum(['humanoid']),
    /** The sizes a member can be; with two, the player chooses (Human, Tiefling). */
    sizes: z.array(CreatureSizeSchema).min(1).max(2),
    speedFeet: z.number().int().positive().multipleOf(5),
    choices: z.array(ChoicePointSchema).max(10).default([]),
    /** The special traits, each with how far the game automates it. */
    traits: z.array(BenefitSchema).min(1).max(12),
  })
  .superRefine((species, context) => {
    if (new Set(species.sizes).size !== species.sizes.length) {
      context.addIssue({ code: 'custom', message: 'a size is listed twice', path: ['sizes'] });
    }
    checkChoicesAndBenefits(species.choices, species.traits, 'traits', context);
    classOnlyProblems(species.choices, species.traits, 'traits', context);
    species.choices.forEach((choice, index) => {
      if (choice.kind === 'spell' || choice.kind === 'ability-increase') {
        // SRD species ask for neither: their spells are fixed by level and stay unavailable (C3g).
        context.addIssue({
          code: 'custom',
          message: `a species cannot ask for a ${choice.kind} choice`,
          path: ['choices', index, 'kind'],
        });
      }
    });
  });
export type SpeciesDefinition = z.infer<typeof SpeciesDefinitionSchema>;

/** A value by level: each entry applies from its level until the next (C3f). */
const breakpoints = (ceiling: number) =>
  z
    .array(
      z.strictObject({
        level: z.number().int().min(1).max(20),
        value: z.number().int().min(1).max(ceiling),
      }),
    )
    .min(1)
    .max(20)
    .refine(
      (points) =>
        points.every(
          (point, i) =>
            i === 0 || (point.level > points[i - 1]!.level && point.value >= points[i - 1]!.value),
        ),
      { message: 'breakpoints go up in level, and their values never go down' },
    );
const BreakpointsSchema = breakpoints(20);
// Lay On Hands grows to 100 points by class level 20. Slot and spell schedules keep the smaller limit.
const ResourceUsesSchema = breakpoints(100);

/**
 * A limited-use resource of a class feature (C3f, ADR 0031 §14): how many uses it has at each
 * level and what a rest restores. Definitions only: the session keeps no counters and runs no
 * rests yet (C5), so the features that spend uses stay `unavailable`.
 */
export const ResourceDefinitionSchema = z.strictObject({
  id: ChoiceIdSchema,
  name: NonEmptyTextSchema,
  /** The class feature the resource belongs to, by name; its level is the first breakpoint's. */
  feature: NonEmptyTextSchema,
  reference: RulesReferenceSchema,
  /** Uses by class level (the class's features table). */
  uses: ResourceUsesSchema,
  /** When present, uses are the final ability modifier with the table value as a floor. */
  usesAbility: AbilitySchema.optional(),
  /** From this class level a Short Rest restores every use (Font of Inspiration). */
  shortRestAllFrom: z.number().int().min(2).max(20).optional(),
  /** What finishing a rest restores: `one` expended use, `all` of them, or `none`. */
  recovery: z.strictObject({
    shortRest: z.enum(['none', 'one', 'all']),
    longRest: z.enum(['all']),
  }),
  /**
   * A second value by level that a use gives (Arcane Recovery: the combined level of the spell
   * slots recovered, half the Wizard level rounded up).
   */
  amount: z
    .strictObject({ label: z.string().trim().min(1).max(80), byLevel: BreakpointsSchema })
    .optional(),
});
export type ResourceDefinition = z.infer<typeof ResourceDefinitionSchema>;

/** The value of breakpoints at a level; undefined below the first. */
export function valueAtLevel(
  points: readonly { readonly level: number; readonly value: number }[],
  level: number,
): number | undefined {
  let value: number | undefined;
  for (const point of points) if (point.level <= level) value = point.value;
  return value;
}

/**
 * A class's Spellcasting feature as data (C3g, ADR 0031 §15): the spellcasting ability and, by
 * class level, the cantrips known, the number of level 1+ spells prepared and the spell slots of
 * each spell level, from the class's features table. The class's own spell list is every spell
 * whose `classes` names the class. With `spellbook` (Wizard), prepared spells come from a
 * spellbook that starts with `initial` level 1 spells and gains `perLevel` spells, each of a level
 * the class has slots for, at every class level after 1. Definitions only: slots are not spent
 * and spells are not cast yet, so the feature itself stays `unavailable`.
 */
export const SpellcastingDefinitionSchema = z.strictObject({
  /** The class feature, by name: one feature every character of the class has. */
  feature: NonEmptyTextSchema,
  reference: RulesReferenceSchema,
  ability: AbilitySchema,
  // Ranger and Paladin use one explicit zero for no base cantrips.
  // Values for spell slots, preparation and resources stay positive.
  cantrips: z.union([
    BreakpointsSchema,
    z.tuple([z.strictObject({ level: z.literal(1), value: z.literal(0) })]),
  ]),
  prepared: BreakpointsSchema,
  /** Spell slots by class level: the first entry for level 1 slots, the next for level 2, ... */
  slots: z.array(BreakpointsSchema).min(1).max(9),
  /** SRD 5.2.1 p. 71. Only the highest unlocked slot column is active.
   * Pact slots recover on a Short Rest as well as a Long Rest. */
  pactMagic: z.literal(true).optional(),
  spellbook: z
    .strictObject({
      initial: z.number().int().min(1).max(20),
      perLevel: z.number().int().min(1).max(5),
    })
    .optional(),
});
export type SpellcastingDefinition = z.infer<typeof SpellcastingDefinitionSchema>;

/** The answer keys of a class's spells, under the class id: `cleric.cantrips` (C3g). */
export const SPELLCASTING_CHOICES = ['cantrips', 'prepared', 'spellbook'] as const;

/** The highest spell level a class has slots for at a class level; 0 with none. */
export function highestSlotLevel(spellcasting: SpellcastingDefinition, level: number): number {
  let highest = 0;
  spellcasting.slots.forEach((points, index) => {
    if (valueAtLevel(points, level) !== undefined) highest = index + 1;
  });
  return highest;
}

/**
 * Why a class feature named by a resource or the Spellcasting definition is not one feature every
 * character of the class has at `level` (C3f review), or undefined when it is.
 */
function namedFeatureProblem(
  features: readonly Benefit[],
  name: string,
  level: number | undefined,
): { message: string; key: 'feature' | 'level' } | undefined {
  const named = features.filter((f) => f.name === name);
  const feature = named[0];
  if (named.length === 0) return { message: `no feature named "${name}"`, key: 'feature' };
  if (named.length > 1) {
    return { message: `${named.length} features are named "${name}"; name one`, key: 'feature' };
  }
  if (feature!.when) {
    return {
      message: `"${name}" applies only with one option; this needs a feature every character of the class has`,
      key: 'feature',
    };
  }
  if (level !== undefined && level !== (feature!.level ?? 1)) {
    return {
      message: `start at the feature's level ${feature!.level ?? 1}, not ${level}`,
      key: 'level',
    };
  }
  return undefined;
}

/**
 * A class's features and choices (C3d, ADR 0031 §12). Core traits (Hit Point Die, saving throws,
 * armour training, weapon proficiencies) stay in `rules/src/classes.ts`; this adds the skill
 * choice, fixed tools and the features by level, each with its automation status. Features are
 * defined through `featuresThroughLevel`; a character above it is built with a coverage note,
 * never rejected (owner amendment: levels 1 to 20 stay valid).
 */
export const ClassDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ClassIdSchema,
    name: NonEmptyTextSchema,
    provenance: ProvenanceSchema,
    reference: RulesReferenceSchema.optional(),
    summary: z.string().trim().min(1).max(200),
    /** The rules text of the features defined here (verbatim for SRD classes). */
    description: NonEmptyTextSchema,
    featuresThroughLevel: z.number().int().min(1).max(20),
    choices: z.array(ChoicePointSchema).max(20).default([]),
    features: z.array(BenefitSchema).min(1).max(40),
    /** Limited-use resources of the features (C3f), defined through `featuresThroughLevel`. */
    resources: z.array(ResourceDefinitionSchema).max(10).default([]),
    /** The Spellcasting feature's numbers (C3g), defined through `featuresThroughLevel`. */
    spellcasting: SpellcastingDefinitionSchema.optional(),
  })
  .superRefine((definition, context) => {
    checkChoicesAndBenefits(definition.choices, definition.features, 'features', context);
    const resourceIds = new Set<string>();
    definition.resources.forEach((resource, index) => {
      const problem = (message: string, path: (string | number)[]) =>
        context.addIssue({ code: 'custom', message, path: ['resources', index, ...path] });
      if (resourceIds.has(resource.id))
        problem(`resource "${resource.id}" is declared twice`, ['id']);
      resourceIds.add(resource.id);
      // One unconditional feature: a resource of a feature the character may not have (an
      // option's, through `when`) or of one of several same-named features would be granted
      // by level alone (C3f review).
      const firstUse = resource.uses[0];
      if (
        resource.shortRestAllFrom !== undefined &&
        firstUse &&
        (resource.shortRestAllFrom <= firstUse.level ||
          resource.shortRestAllFrom > definition.featuresThroughLevel ||
          resource.recovery.shortRest === 'all')
      )
        problem(
          'Short Rest upgrade must improve recovery after uses begin and within covered levels',
          ['shortRestAllFrom'],
        );
      const firstAmount = resource.amount?.byLevel[0];
      const featureProblem = namedFeatureProblem(
        definition.features,
        resource.feature,
        firstUse?.level,
      );
      if (featureProblem) {
        problem(
          featureProblem.key === 'level'
            ? `uses ${featureProblem.message}`
            : featureProblem.message,
          [featureProblem.key === 'level' ? 'uses' : 'feature'],
        );
      }
      for (const [key, points] of [
        ['uses', resource.uses],
        ['amount', resource.amount?.byLevel ?? []],
      ] as const) {
        if (points.some((p) => p.level > definition.featuresThroughLevel)) {
          problem(`a breakpoint is past featuresThroughLevel`, [key]);
        }
      }
      if (firstUse && firstAmount && firstAmount.level !== firstUse.level) {
        problem('the amount starts at the same level as the uses', ['amount']);
      }
    });
    const spellcasting = definition.spellcasting;
    if (spellcasting) {
      const problem = (message: string, path: (string | number)[]) =>
        context.addIssue({ code: 'custom', message, path: ['spellcasting', ...path] });
      if (
        spellcasting.cantrips[0]?.value === 0 &&
        definition.id !== 'ranger' &&
        definition.id !== 'paladin'
      ) {
        problem('Only Ranger and Paladin use the zero base cantrip schedule.', ['cantrips']);
      }
      if (spellcasting.pactMagic && (definition.id !== 'warlock' || spellcasting.spellbook)) {
        problem('Pact Magic requires a Warlock without a spellbook', ['pactMagic']);
      }
      const featureProblem = namedFeatureProblem(
        definition.features,
        spellcasting.feature,
        spellcasting.cantrips[0]?.level,
      );
      if (featureProblem) {
        problem(
          featureProblem.key === 'level'
            ? `cantrips ${featureProblem.message}`
            : featureProblem.message,
          [featureProblem.key === 'level' ? 'cantrips' : 'feature'],
        );
      }
      const columns: [string, readonly { level: number }[]][] = [
        ['cantrips', spellcasting.cantrips],
        ['prepared', spellcasting.prepared],
        ...spellcasting.slots.map((points, index): [string, readonly { level: number }[]] => [
          `slots.${index}`,
          points,
        ]),
      ];
      for (const [key, points] of columns) {
        if (points.some((p) => p.level > definition.featuresThroughLevel)) {
          problem('a breakpoint is past featuresThroughLevel', key.split('.'));
        }
      }
      // Every column starts with the feature; a higher slot level never comes before a lower one.
      const start = spellcasting.cantrips[0]?.level;
      for (const [key, points] of columns.slice(1, 3)) {
        if (points[0] && points[0].level !== start) {
          problem(`${key} start at level ${start}, like the cantrips`, key.split('.'));
        }
      }
      spellcasting.slots.forEach((points, index) => {
        const previous = spellcasting.slots[index - 1];
        if (index > 0 && previous?.[0] && points[0] && points[0].level < previous[0].level) {
          problem('slots of a spell level start no earlier than the level below', ['slots', index]);
        }
      });
      definition.choices.forEach((choice, index) => {
        if ((SPELLCASTING_CHOICES as readonly string[]).includes(choice.id)) {
          context.addIssue({
            code: 'custom',
            message: `"${choice.id}" is the answer key of the class's spells`,
            path: ['choices', index, 'id'],
          });
        }
      });
    }
    definition.features.forEach((feature, index) => {
      if (feature.level === undefined) {
        context.addIssue({
          code: 'custom',
          message: 'a class feature names its level',
          path: ['features', index, 'level'],
        });
      } else if (feature.level > definition.featuresThroughLevel) {
        context.addIssue({
          code: 'custom',
          message: `a feature at level ${feature.level} is past featuresThroughLevel`,
          path: ['features', index, 'level'],
        });
      }
    });
  });
export type ClassDefinition = z.infer<typeof ClassDefinitionSchema>;

/** A subclass (C3d): features by class level, defined through `featuresThroughLevel`. */
export const SubclassDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    class: ClassIdSchema,
    provenance: ProvenanceSchema,
    reference: RulesReferenceSchema.optional(),
    summary: z.string().trim().min(1).max(200),
    description: NonEmptyTextSchema,
    featuresThroughLevel: z.number().int().min(1).max(20),
    choices: z.array(ChoicePointSchema).max(10).default([]),
    features: z.array(BenefitSchema).min(1).max(20),
  })
  .superRefine((definition, context) => {
    checkChoicesAndBenefits(definition.choices, definition.features, 'features', context);
    definition.features.forEach((feature, index) => {
      if (feature.level === undefined || feature.level > definition.featuresThroughLevel) {
        context.addIssue({
          code: 'custom',
          message: 'a subclass feature names a level within featuresThroughLevel',
          path: ['features', index, 'level'],
        });
      }
    });
  });
export type SubclassDefinition = z.infer<typeof SubclassDefinitionSchema>;
