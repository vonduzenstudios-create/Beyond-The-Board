import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';
import { AbilitySchema, SkillSchema } from './abilities';
import type { Provenance } from './provenance';
import type { RulesLeniency } from './campaign-settings';

/**
 * The data a GM ruling is made of (ADR 0009, ADR 0016): what a player intends, the preconditions
 * an answer depends on, the consequences a ruling may apply and the bounds committed before the
 * roll. All of it is closed vocabulary validated with Zod; the session evaluates and applies it.
 */

/**
 * What kind of action a player declares. Each type declares engine preconditions. The type is the
 * player's label (often suggested by the interface); the GM rules on the player's words.
 * `talk` is conversation: the GM answers in character and asks for a check only when the outcome
 * is uncertain and matters (SRD 5.2.1 Influence is for changing a mind, not for every word).
 */
export const IntentTypeSchema = z.enum([
  'talk',
  'persuade',
  'deceive',
  'intimidate',
  'insight',
  'search',
  'interact',
  'improvise',
]);
export type IntentType = z.infer<typeof IntentTypeSchema>;

export const SOCIAL_INTENTS: ReadonlySet<IntentType> = new Set([
  'talk',
  'persuade',
  'deceive',
  'intimidate',
  'insight',
]);

/** NPC attitudes (SRD 5.2.1, "Influence" action), worst to best. */
export const ATTITUDES = ['hostile', 'indifferent', 'friendly'] as const;
export const AttitudeSchema = z.enum(ATTITUDES);
export type Attitude = z.infer<typeof AttitudeSchema>;
export const ATTITUDE_PROVENANCE: Provenance = 'srd-5.2.1';

export function attitudeRank(attitude: Attitude): number {
  return ATTITUDES.indexOf(attitude);
}

/**
 * Temporary effects a ruling may place on a creature. Labelled `gm-ruling`: they are bounded
 * stand-ins until SRD conditions arrive with the rules engine (phase 6). `inspired` and `hindered`
 * give advantage or disadvantage on the creature's next ability check and are then used up;
 * the others are narrative states that preconditions can test.
 */
export const TemporaryEffectSchema = z.enum([
  'inspired',
  'hindered',
  'distracted',
  'fleeing',
  'knocked-out',
]);
export type TemporaryEffect = z.infer<typeof TemporaryEffectSchema>;

/** States an interactive object can be in. Doors block movement and sight unless open or broken. */
export const ObjectStateSchema = z.enum(['open', 'closed', 'locked', 'broken']);
export type ObjectState = z.infer<typeof ObjectStateSchema>;

export function objectBlocksPassage(state: ObjectState): boolean {
  return state === 'closed' || state === 'locked';
}

/** Who learns a discovery or a recorded fact (audit F8). */
export const KnownBySchema = z.enum(['party', 'actor']);
export type KnownBy = z.infer<typeof KnownBySchema>;

const GmText = z.string().trim().min(1).max(280);

/** Categories whose consequence is a recorded fact: campaign memory with no other mechanics. */
export const FACT_CATEGORIES = [
  'promise',
  'relationship',
  'faction',
  'quest-path',
  'narrative-event',
  'distraction',
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

export const ConsequenceSchema = z.discriminatedUnion('category', [
  z.object({
    category: z.literal('npc-attitude'),
    npcId: ContentIdSchema,
    attitude: AttitudeSchema,
  }),
  z.object({
    category: z.literal('discovery'),
    secretId: ContentIdSchema,
    knownBy: KnownBySchema.default('party'),
  }),
  z.object({
    category: z.literal('environment'),
    objectId: ContentIdSchema,
    state: ObjectStateSchema,
  }),
  z.object({
    category: z.literal('temporary-effect'),
    targetId: ContentIdSchema,
    effect: TemporaryEffectSchema,
    /** False removes the effect. */
    apply: z.boolean().default(true),
  }),
  z.object({
    category: z.literal('rename-entity'),
    entityId: ContentIdSchema,
    name: z.string().trim().min(1).max(40),
  }),
  ...FACT_CATEGORIES.map((category) =>
    z.object({
      category: z.literal(category),
      /** Creatures or objects the fact is about; NPC subjects remember it. */
      subjectIds: z.array(ContentIdSchema).max(4).default([]),
      text: GmText,
      knownBy: KnownBySchema.default('party'),
    }),
  ),
]);
export type Consequence = z.infer<typeof ConsequenceSchema>;
export type ConsequenceInput = z.input<typeof ConsequenceSchema>;

/** Bounds committed with a check: the only consequences interpretation may apply. */
export const ConsequenceBoundSchema = z.discriminatedUnion('category', [
  z.object({
    category: z.literal('npc-attitude'),
    npcId: ContentIdSchema,
    maxSteps: z.number().int().min(1).max(2),
  }),
  z.object({ category: z.literal('discovery'), secretIds: z.array(ContentIdSchema).min(1).max(4) }),
  z.object({
    category: z.literal('environment'),
    objectId: ContentIdSchema,
    states: z.array(ObjectStateSchema).min(1),
  }),
  z.object({
    category: z.literal('temporary-effect'),
    targetIds: z.array(ContentIdSchema).min(1).max(4),
    effects: z.array(TemporaryEffectSchema).min(1),
  }),
  z.object({
    category: z.literal('rename-entity'),
    entityIds: z.array(ContentIdSchema).min(1).max(4),
  }),
  ...FACT_CATEGORIES.map((category) => z.object({ category: z.literal(category) })),
]);
export type ConsequenceBound = z.infer<typeof ConsequenceBoundSchema>;

export const PreconditionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('present'), entityId: ContentIdSchema, locationId: ContentIdSchema }),
  /** Not knocked out. */
  z.object({ kind: z.literal('conscious'), entityId: ContentIdSchema }),
  z.object({
    kind: z.literal('not-effect'),
    entityId: ContentIdSchema,
    effect: TemporaryEffectSchema,
  }),
  z.object({
    kind: z.literal('within-range'),
    a: ContentIdSchema,
    b: ContentIdSchema,
    feet: z.number().int().min(5).max(300),
  }),
  z.object({
    kind: z.literal('attitude-at-least'),
    npcId: ContentIdSchema,
    attitude: AttitudeSchema,
  }),
  z.object({
    kind: z.literal('object-state'),
    objectId: ContentIdSchema,
    states: z.array(ObjectStateSchema).min(1),
  }),
]);
export type Precondition = z.infer<typeof PreconditionSchema>;

/**
 * What the GM commits before the player rolls (ADR 0016 section 6): the check, its stakes, the
 * consequences interpretation may choose from and the default outcome for each result.
 */
export const CheckSpecSchema = z.object({
  ability: AbilitySchema,
  skill: SkillSchema.optional(),
  dc: z.number().int().min(1).max(30),
  advantage: z.enum(['none', 'advantage', 'disadvantage']).default('none'),
  /** A situational bonus or penalty, labelled as a GM ruling. */
  situational: z
    .object({ value: z.number().int().min(-5).max(5), label: z.string().trim().min(1).max(80) })
    .optional(),
  /** Whether the DC is shown when the campaign's DC visibility leaves it to the GM. */
  revealDc: z.boolean().default(false),
  successText: GmText,
  failureText: GmText,
  permitted: z.array(ConsequenceBoundSchema).max(8),
  /** Applied if interpretation cannot be obtained, or as the outcome on path B. */
  outcomes: z.object({
    success: z.array(ConsequenceSchema).max(6),
    failure: z.array(ConsequenceSchema).max(6),
  }),
  /**
   * `gm`: the GM interprets the confirmed result (paths A and C). `committed`: the engine applies
   * the committed outcome for the result in the same batch as the roll (path B).
   */
  interpretation: z.enum(['gm', 'committed']).default('gm'),
  /** Narrower preconditions than the engine's, labelled as a GM ruling. */
  preconditions: z.array(PreconditionSchema).max(6).default([]),
});
export type CheckSpec = z.infer<typeof CheckSpecSchema>;
export type CheckSpecInput = z.input<typeof CheckSpecSchema>;

/**
 * Largest attitude change one ruling may make, by rules leniency. A campaign mechanic
 * (provenance `campaign`), documented in docs/RULES_COVERAGE.md.
 */
export function maxAttitudeSteps(leniency: RulesLeniency): number {
  return leniency === 'strict' || leniency === 'balanced' ? 1 : 2;
}

/** Whether a consequence falls inside a bound. */
export function consequenceWithinBound(
  consequence: Consequence,
  bound: ConsequenceBound,
  currentAttitude?: Attitude,
): boolean {
  if (consequence.category !== bound.category) return false;
  switch (consequence.category) {
    case 'npc-attitude': {
      const b = bound as Extract<ConsequenceBound, { category: 'npc-attitude' }>;
      if (b.npcId !== consequence.npcId || currentAttitude === undefined) return false;
      return (
        Math.abs(attitudeRank(consequence.attitude) - attitudeRank(currentAttitude)) <= b.maxSteps
      );
    }
    case 'discovery':
      return (bound as Extract<ConsequenceBound, { category: 'discovery' }>).secretIds.includes(
        consequence.secretId,
      );
    case 'environment': {
      const b = bound as Extract<ConsequenceBound, { category: 'environment' }>;
      return b.objectId === consequence.objectId && b.states.includes(consequence.state);
    }
    case 'temporary-effect': {
      const b = bound as Extract<ConsequenceBound, { category: 'temporary-effect' }>;
      return b.targetIds.includes(consequence.targetId) && b.effects.includes(consequence.effect);
    }
    case 'rename-entity':
      return (bound as Extract<ConsequenceBound, { category: 'rename-entity' }>).entityIds.includes(
        consequence.entityId,
      );
    default:
      return true;
  }
}
