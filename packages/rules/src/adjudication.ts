import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';
import { AbilitySchema, SkillSchema, ToolSchema } from './abilities';
import { ItemInstanceRefSchema } from './gear';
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

/**
 * Something that can change hands (ADR 0023): a portable object, or the key to an object's lock.
 * Custody is independent of an object's state: taking a casket does not open it, and receiving a
 * key does not unlock anything.
 */
export const AdventureItemRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('object'), objectId: ContentIdSchema }),
  z.object({ kind: z.literal('key'), objectId: ContentIdSchema }),
]);
export type AdventureItemRef = z.infer<typeof AdventureItemRefSchema>;
export const ItemRefSchema = z.union([AdventureItemRefSchema, ItemInstanceRefSchema]);
export type ItemRef = z.infer<typeof ItemRefSchema>;

export function itemKey(item: ItemRef): string {
  return item.kind === 'item' ? 'item:' + item.instanceId : `${item.kind}:${item.objectId}`;
}

/**
 * What the acting character is doing, as the GM reads the player's words (ADR 0023). The session
 * checks that every proposed effect follows from it: a request to acquire something never opens
 * or breaks it, a question never executes the interaction it asks about, and talking never moves
 * objects. `other` adds no restriction beyond the engine's own checks.
 */
export const ACTION_PURPOSES = [
  'converse',
  'question',
  'acquire',
  'give',
  'operate',
  'force',
  'search',
  'other',
] as const;
export const ActionPurposeSchema = z.enum(ACTION_PURPOSES);
export type ActionPurpose = z.infer<typeof ActionPurposeSchema>;

/** Who learns a discovery or a recorded fact (audit F8). */
export const KnownBySchema = z.enum(['party', 'actor']);
export type KnownBy = z.infer<typeof KnownBySchema>;

/**
 * Presentation, kept apart from who learns it (shared storytelling, ADR 0027): by default the
 * whole table hears the narration, even of a whisper to one character, while only the holder
 * learns it in character. `true` narrates it to the acting character's player alone: secret
 * instructions, personal objectives, deliberate GM discretion. Only knowledge the acting character
 * alone keeps (knownBy "actor") can be private.
 */
const PrivateSchema = z.boolean().default(false);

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
    private: PrivateSchema,
  }),
  z.object({
    category: z.literal('environment'),
    objectId: ContentIdSchema,
    state: ObjectStateSchema,
    /**
     * Who does it, when not the acting character: an NPC the actor asks for help (ADR 0023). The
     * session checks that this creature can reach the object and hear the request.
     */
    by: ContentIdSchema.optional(),
  }),
  z.object({
    category: z.literal('custody'),
    item: AdventureItemRefSchema,
    /** The creature who ends up holding it. */
    to: ContentIdSchema,
    /** Who held it before; checked against the current holder. Omitted: the one holder. */
    from: ContentIdSchema.optional(),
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
  /**
   * Sets a value of the adventure's declared state (ADR 0024). Only declared ids and values, along
   * declared transitions, and only state the adventure lets a GM ruling set.
   */
  z.object({
    category: z.literal('set-state'),
    id: ContentIdSchema,
    value: ContentIdSchema,
  }),
  /**
   * An NPC tells what they know or believe on an authored topic (ADR 0024, R4). The session checks
   * that this NPC holds the topic and can be heard; the authored text, never the GM's, is what the
   * holder learns and what narration may repeat.
   */
  z.object({
    category: z.literal('tell'),
    npcId: ContentIdSchema,
    topic: z.string().trim().min(1).max(60),
    knownBy: KnownBySchema.default('party'),
    private: PrivateSchema,
  }),
  /**
   * A willing NPC goes with a party character, its leader (ADR 0024 §2, R6): the session walks it
   * after the leader whenever the leader changes room, over ways the party knows and can use, into
   * free space. Refused when the NPC is unwilling, unconscious, restrained, out of reach, or cannot
   * get to the leader. Not recruitment: no sheet, loyalty or tactics, and it ends with the
   * adventure.
   */
  z.object({
    category: z.literal('escort'),
    npcId: ContentIdSchema,
    leaderId: ContentIdSchema,
  }),
  /** The NPC stops going with its leader and stays where it is (ADR 0024 §2, R6). */
  z.object({
    category: z.literal('end-escort'),
    npcId: ContentIdSchema,
  }),
  ...FACT_CATEGORIES.map((category) =>
    z.object({
      category: z.literal(category),
      /** Creatures or objects the fact is about; NPC subjects remember it. */
      subjectIds: z.array(ContentIdSchema).max(4).default([]),
      text: GmText,
      knownBy: KnownBySchema.default('party'),
      private: PrivateSchema,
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
    category: z.literal('custody'),
    items: z.array(AdventureItemRefSchema).min(1).max(4),
    recipients: z.array(ContentIdSchema).min(1).max(4),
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
  z.object({
    category: z.literal('set-state'),
    id: ContentIdSchema,
    values: z.array(ContentIdSchema).min(1).max(8),
  }),
  z.object({
    category: z.literal('tell'),
    npcId: ContentIdSchema,
    topics: z.array(z.string().trim().min(1).max(60)).min(1).max(8),
  }),
  z.object({
    category: z.literal('escort'),
    npcId: ContentIdSchema,
    leaderIds: z.array(ContentIdSchema).min(1).max(4),
  }),
  z.object({ category: z.literal('end-escort'), npcId: ContentIdSchema }),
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
  /** A declared state value of the adventure is one of these (ADR 0024). */
  z.object({
    kind: z.literal('state-is'),
    id: ContentIdSchema,
    values: z.array(ContentIdSchema).min(1),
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
  /** A tool the check is made with (SRD 5.2.1): proficiency with it adds the proficiency bonus. */
  tool: ToolSchema.optional(),
  /** What the actor is doing (ADR 0023); every bound and outcome must follow from it. */
  purpose: ActionPurposeSchema.default('other'),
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

/**
 * Categories every GM may use: physical facts of the shared world, not a matter of GM style
 * (ADR 0023), and the adventure's declared state, whose limits the adventure itself sets (ADR
 * 0024), and an NPC telling what the adventure says they know (ADR 0024, R4): what an NPC knows is
 * content, not GM style. Escorting a willing NPC is one too (ADR 0024 §2, R6): leaving a rescued
 * NPC stranded is not a matter of GM style. A GM profile's allowed categories never need to list
 * them.
 */
export const ENGINE_CATEGORIES: ReadonlySet<string> = new Set([
  'custody',
  'set-state',
  'tell',
  'escort',
  'end-escort',
]);

/**
 * Which effects a purpose can produce (ADR 0023, provenance `implementation`). Conversation,
 * questions and searches never move or change objects; acquiring or giving changes who holds
 * something, never its state; operating does not break things. Undefined means allowed.
 */
export function purposeProblem(
  purpose: ActionPurpose,
  item: {
    readonly category: string;
    readonly state?: ObjectState | undefined;
    readonly states?: readonly ObjectState[] | undefined;
  },
): string | undefined {
  const physical = item.category === 'environment' || item.category === 'custody';
  if (item.category === 'escort' || item.category === 'end-escort') {
    // Asking whether someone would come is not their coming; a search moves no one. Anything
    // else, a spoken request included, may start or end an escort the NPC agrees to.
    if (purpose === 'question') {
      return `A question about whether someone would come along does not set them going: no ${item.category} follows from asking. Answer it with no change; if the player actually asked them to come (or to stay), use "converse" or "other".`;
    }
    if (purpose === 'search')
      return 'A search finds things; it never sets anyone going or stopping.';
    return undefined;
  }
  switch (purpose) {
    case 'converse':
    case 'question':
      // The purpose is what the action is for, not how it is delivered: a spoken request is a
      // request (R4b follow-up, live regression). Name the valid alternatives so a retry fixes it.
      return physical
        ? purpose === 'question'
          ? `A question about whether something could happen does not make it happen: no ${item.category} change follows from asking about it. Answer the question with no change. If the player actually asked for the thing or for it to be done, the purpose is "acquire" (asking for or borrowing an item: custody), "give" (offering one) or "operate" (asking someone to open, unlock or work something: environment with "by" set to them).`
          : `The purpose "converse" means talk with no physical result, so no ${item.category} change can follow. Purpose is what the action is for, not that it is spoken: if the player asked for an item (to have, borrow or be handed it), use "acquire" with the custody; if they offered one, "give"; if they asked someone to open, unlock or operate something, "operate" with an environment consequence whose "by" is that person, who must be able to reach it. If they only talked or asked about it, keep "converse" and change nothing.`
        : undefined;
    case 'search':
      return physical
        ? 'A search finds things; it never changes or moves an object. Use a discovery or a fact instead.'
        : undefined;
    case 'acquire':
    case 'give':
      return item.category === 'environment'
        ? `To ${purpose} something changes who holds it, never its state: use a custody consequence. Opening, unlocking or breaking it is a separate action the player has not taken.`
        : undefined;
    case 'operate':
    case 'other': {
      // Moving an item is acquiring or giving it, whatever else happens (post-R4b review): an
      // item changes hands only under a purpose that says so, so a request to do something
      // cannot quietly become a handover.
      if (item.category === 'custody') {
        return `An item changes hands only when the purpose is "acquire" (the actor takes, receives or borrows it), "give" (the actor hands it over) or "force" (taken by force). If the player asked for the item, use one of those. If they asked someone to do something for them, rule on that: "operate" with an environment consequence whose "by" is that person, if they can reach it, or no change while they talk it over; offering the item instead belongs in the NPC's words, not in a custody change.`;
      }
      if (purpose === 'other') return undefined;
      const breaks =
        item.category === 'environment' &&
        (item.state === 'broken' || (item.states ?? []).includes('broken'));
      return breaks
        ? 'Operating or opening something does not break it; breaking it takes force (purpose "force"), which the player must choose.'
        : undefined;
    }
    default:
      return undefined;
  }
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
    case 'custody': {
      const b = bound as Extract<ConsequenceBound, { category: 'custody' }>;
      return (
        b.items.some((item) => itemKey(item) === itemKey(consequence.item)) &&
        b.recipients.includes(consequence.to)
      );
    }
    case 'temporary-effect': {
      const b = bound as Extract<ConsequenceBound, { category: 'temporary-effect' }>;
      return b.targetIds.includes(consequence.targetId) && b.effects.includes(consequence.effect);
    }
    case 'rename-entity':
      return (bound as Extract<ConsequenceBound, { category: 'rename-entity' }>).entityIds.includes(
        consequence.entityId,
      );
    case 'set-state': {
      const b = bound as Extract<ConsequenceBound, { category: 'set-state' }>;
      return b.id === consequence.id && b.values.includes(consequence.value);
    }
    case 'tell': {
      const b = bound as Extract<ConsequenceBound, { category: 'tell' }>;
      return b.npcId === consequence.npcId && b.topics.includes(consequence.topic);
    }
    case 'escort': {
      const b = bound as Extract<ConsequenceBound, { category: 'escort' }>;
      return b.npcId === consequence.npcId && b.leaderIds.includes(consequence.leaderId);
    }
    case 'end-escort':
      return (
        (bound as Extract<ConsequenceBound, { category: 'end-escort' }>).npcId === consequence.npcId
      );
    default:
      return true;
  }
}
