import { OfferSchema } from './offers';
import { ContentIdSchema } from '@btb/core';
import {
  AbilitySchema,
  ActionPurposeSchema,
  AttitudeSchema,
  ConsequenceSchema,
  AdventureItemRefSchema as ItemRefSchema,
  ObjectStateSchema,
  ProvenanceSchema,
  SkillSchema,
  ToolSchema,
} from '@btb/rules';
import { MapDefinitionSchema } from '@btb/spatial';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { ConditionSchema, type Condition } from './conditions';

export const FactionSchema = z.enum(['party', 'hostile', 'neutral']);
export type Faction = z.infer<typeof FactionSchema>;

const CellTuple = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);

export const LocationSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  map: MapDefinitionSchema,
  /** Existing scenery can be shared by two independently projected floors. */
  worldPackId: ContentIdSchema.optional(),
  /** Once only, reassign the original floor cells and room history on old saves. */
  splitFrom: ContentIdSchema.optional(),
  /** A short connector between floors. Each landing is reached by ordinary validated movement. */
  stairs: z
    .array(
      z.strictObject({
        via: ContentIdSchema,
        from: ContentIdSchema,
        landing: z.tuple([z.number().int(), z.number().int().nonnegative()]),
        /** When absent, the ordinary second leg on this same map is retained. */
        toLocationId: ContentIdSchema.optional(),
        /** A shared hatch or door may guard the return leg on another board. */
        doorId: ContentIdSchema.optional(),
        /** Position on this side when the gate is authored on the far board. */
        gateEdge: z.tuple([CellTuple, CellTuple]).optional(),
        label: NonEmptyTextSchema,
      }),
    )
    .optional(),
});
export type LocationDefinition = z.infer<typeof LocationSchema>;

/** What an NPC can be asked about, by a short topic name unique to that NPC (ADR 0024, R4). */
export const NpcTopicNameSchema = z.string().trim().min(1).max(60);

/**
 * When an NPC shares a topic (ADR 0024, task #74; owner-approved 2026-12-16), all optional and
 * server-only. `about` says what questions the topic answers, so relevance does not hang on its
 * name; the GM judges it from the player's words. `shareWhen` is the condition (section 4.6 of
 * the authoring guide) under which the NPC tells it freely, with no roll. `guarded: true` lets a
 * successful check (Influence) get it told while `shareWhen` does not hold, or always, without
 * `shareWhen`; without `guarded`, an unmet `shareWhen` keeps the topic untold. A topic with none
 * of them keeps the R4 behaviour. The session enforces `shareWhen` and `guarded`.
 */
const TopicDisclosureFields = {
  about: z.string().trim().min(1).max(200).optional(),
  shareWhen: ConditionSchema.optional(),
  guarded: z.boolean().optional(),
};

/** The disclosure fields of a known or believed topic. */
export interface TopicDisclosure {
  readonly about?: string | undefined;
  readonly shareWhen?: Condition | undefined;
  readonly guarded?: boolean | undefined;
}

/**
 * Something an NPC knows, true in the adventure (ADR 0024, R4). `text` is what they say when they
 * tell it; `secretId` names the secret that telling it reveals. A version 1 entry is a bare secret
 * id: the topic is that id and the secret's clue is what they say.
 */
export const NpcKnowsSchema = z
  .strictObject({
    topic: NpcTopicNameSchema,
    text: z.string().trim().min(1).max(400).optional(),
    secretId: ContentIdSchema.optional(),
    ...TopicDisclosureFields,
  })
  .refine((entry) => entry.text !== undefined || entry.secretId !== undefined, {
    message: 'a known topic needs text, a secretId or both',
  });
export type NpcKnows = z.infer<typeof NpcKnowsSchema>;

/**
 * Something an NPC holds to be so and would say (ADR 0024, R4). `sincere: false` marks deliberate
 * misinformation: the NPC knows better and says it anyway. Either way the text is not true in the
 * adventure; only the server knows that.
 */
export const NpcBeliefSchema = z.strictObject({
  topic: NpcTopicNameSchema,
  text: z.string().trim().min(1).max(400),
  sincere: z.boolean().default(true),
  ...TopicDisclosureFields,
});
export type NpcBelief = z.infer<typeof NpcBeliefSchema>;

/**
 * How something an NPC starts with looks while they still have it (ADR 0024, R4): "a heavy ring of
 * keys at his belt". Shown only while the engine says they hold the item; once it changes hands
 * it is no longer described on them, whatever the description or earlier narration said.
 */
export const NpcCarryingSchema = z.strictObject({
  item: ItemRefSchema,
  looks: z.string().trim().min(1).max(200),
});
export type NpcCarrying = z.infer<typeof NpcCarryingSchema>;

export const NpcSchema = z.object({
  attitude: AttitudeSchema,
  /**
   * What anyone meeting them can tell that does not change in play: build, face, clothes, manner.
   * Not what they carry, their condition or where they are; those are game state (ADR 0024, R4).
   */
  description: NonEmptyTextSchema,
  /** What they visibly carry at the start, described while they still hold it (R4). */
  carrying: z.array(NpcCarryingSchema).max(6).default([]),
  /** Server-only: motives, secrets and how they behave. Never sent to a client. */
  gmNotes: NonEmptyTextSchema,
  /**
   * Server-only: what this NPC knows and could tell (version 1: secret ids; version 2 also
   * `{ topic, text, secretId? }`). Anything not here or in `believes` they do not know.
   */
  knows: z.array(z.union([ContentIdSchema, NpcKnowsSchema])).default([]),
  /** Server-only (R4): what they hold to be so, wrongly or as a deliberate lie. */
  believes: z.array(NpcBeliefSchema).default([]),
  /** Server-only (R4): topics they are asked about and honestly cannot answer. */
  doesNotKnow: z.array(NpcTopicNameSchema).default([]),
  /** Server-only (R4): what they want, most important first. */
  goals: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
  /** Server-only (R4): what they will not do or say, and under what conditions. */
  limits: z.string().trim().min(1).max(400).optional(),
  /** Server-only (R4): what changes their mind. */
  movedBy: z.string().trim().min(1).max(400).optional(),
  /** Server-only (R4): sample lines in their own voice. */
  voice: z.array(z.string().trim().min(1).max(200)).max(4).default([]),
  /** Public manner of speech for narration. No motives, knowledge, plot facts or sample lines. */
  speechStyle: z.string().trim().min(1).max(220).optional(),
  /** Stable, freely shareable identity for this speaker. Never secrets, gated topics or current state. */
  publicRole: z.string().trim().min(1).max(320).optional(),
});
export type Npc = z.infer<typeof NpcSchema>;

/** An NPC's known topics, with version 1 secret ids read as topics named by the secret id. */
export function npcKnows(npc: Npc | undefined): NpcKnows[] {
  return (npc?.knows ?? []).map((entry) =>
    typeof entry === 'string' ? { topic: entry, secretId: entry } : entry,
  );
}

/** Whether an NPC knows a secret, and so can tell it. */
export function npcKnowsSecret(npc: Npc | undefined, secretId: string): boolean {
  return npcKnows(npc).some((entry) => entry.secretId === secretId);
}

/** What an NPC would say on a topic, true or not, if they hold anything on it. */
export function npcTopic(
  npc: Npc | undefined,
  topic: string,
):
  | { readonly kind: 'knows'; readonly entry: NpcKnows }
  | { readonly kind: 'believes'; readonly entry: NpcBelief }
  | undefined {
  const known = npcKnows(npc).find((entry) => entry.topic === topic);
  if (known) return { kind: 'knows', entry: known };
  const belief = npc?.believes.find((entry) => entry.topic === topic);
  return belief ? { kind: 'believes', entry: belief } : undefined;
}

/** Whether an NPC placement uses any version 2 knowledge field. */
export function npcUsesV2(npc: Npc): boolean {
  return (
    npc.knows.some((entry) => typeof entry !== 'string') ||
    npc.believes.length > 0 ||
    npc.doesNotKnow.length > 0 ||
    npc.goals.length > 0 ||
    npc.limits !== undefined ||
    npc.movedBy !== undefined ||
    npc.voice.length > 0
  );
}

/**
 * How a creature looks until the party sees through it (ADR 0024 §2, R5): a creature that passes
 * for an object, an animal or someone else. Until a holder knows the secret `revealedBy`, every
 * player-facing surface (projection, room descriptions, narration contexts, grounding, rejection
 * messages) uses only `name` and `description`; the GM's ruling context keeps both. The secret is
 * found like any other (search, telltale, an NPC telling it). Version 2.
 */
export const DisguiseSchema = z.strictObject({
  /** What the party calls it while fooled: "an iron-bound chest". */
  name: NonEmptyTextSchema,
  /** What anyone looking at it sees while fooled. */
  description: NonEmptyTextSchema,
  /** A `lore` or `hidden-object` secret in the creature's location; knowing it lifts the disguise. */
  revealedBy: ContentIdSchema,
});
export type Disguise = z.infer<typeof DisguiseSchema>;

/**
 * When an NPC will go with the party (ADR 0024 §2, R6). The `escort` consequence and interaction
 * outcomes are refused, honestly, while the NPC is restrained or unwilling; an escort under way
 * ends by itself when either stops holding. Without this record, or without `willingWhen`, the NPC
 * is willing only while friendly. Version 2. Server-only.
 */
export const EscortSettingsSchema = z.strictObject({
  /** While this holds, the NPC is willing to go along (replaces "friendly"). */
  willingWhen: ConditionSchema.optional(),
  /** While this holds, the NPC cannot go, however willing: still tied up, chained, stuck. */
  restrainedWhen: ConditionSchema.optional(),
});
export type EscortSettings = z.infer<typeof EscortSettingsSchema>;

export const PlacementSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  locationId: ContentIdSchema,
  /** Anchor cell [column, row] of the creature's footprint. */
  cell: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  faction: FactionSchema,
  /** Non-player characters the GM can talk for. Server-only fields are marked. */
  npc: NpcSchema.optional(),
  /** Version 2 (R5): what it passes for until the party sees through it. Server-only. */
  disguise: DisguiseSchema.optional(),
  /** Version 2 (R6): when this NPC will go with the party. Server-only. */
  escort: EscortSettingsSchema.optional(),
  /**
   * Version 2 (R8 engine fixes): when this NPC leaves the scene for good (fled, gone home). Checked
   * after every accepted command, like objectives: once it holds, the NPC is taken off the board,
   * out of every view and context and out of reach of any action, with whatever it carries, and it
   * stays gone, also after a reload. Server-only.
   */
  departsWhen: ConditionSchema.optional(),
  /**
   * Version 2 (slice S3): the other characters a player may choose for this party slot before play
   * begins. `templateId` stays the default; each option is a public `character` template with the
   * same footprint, so it fits the same anchor. Without it the slot has only its authored character.
   */
  characterOptions: z.array(ContentIdSchema).min(1).max(8).optional(),
});
export type Placement = z.infer<typeof PlacementSchema>;

/**
 * A working control of an object that anyone who knows it is there can use, with no roll: an
 * authored story beat played locally (docs/AI_GM_SPEC.md, "Authored beats"). Using it sets the
 * object to `opensTo` and the table reads `text`.
 */
export const MechanismSchema = z.object({
  /** What the players see once they know the object, such as "a worn square of stone". */
  name: NonEmptyTextSchema,
  /** Verbs that operate it ("press", "push"), lower case. Equivalent words still reach the GM. */
  verbs: z.array(NonEmptyTextSchema).min(1),
  /** Words for the control itself ("stone", "square", "button"), lower case. */
  words: z.array(NonEmptyTextSchema).min(1),
  opensTo: ObjectStateSchema,
  /** What the table reads when it works. */
  text: NonEmptyTextSchema,
  /**
   * Where the control is, when it is not on the object itself (a lever in one room that opens a
   * door in another): using it needs reach to this cell, not to the object (ADR 0023).
   */
  at: CellTuple.optional(),
});
export type Mechanism = z.infer<typeof MechanismSchema>;

/**
 * An interactive object. A door sits on a doorway edge and blocks movement and sight while it is
 * closed or locked; a feature sits in a cell. A door can also sit on a secret-door edge, concealed
 * by a secret: nobody sees it until the secret is discovered, and discovering it does not open it.
 * A feature can be concealed the same way, by a `hidden-object` secret (ADR 0024, R3), and a
 * portable feature can lie `inside` a container feature: it is seen and reached only while the
 * container is found and open, until someone takes it.
 */
export const InteractiveObjectSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  description: NonEmptyTextSchema,
  /** Server-only. */
  gmNotes: NonEmptyTextSchema.optional(),
  locationId: ContentIdSchema,
  place: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('door'), between: z.tuple([CellTuple, CellTuple]) }),
    z.object({ kind: z.literal('feature'), cell: CellTuple }),
  ]),
  state: ObjectStateSchema,
  /** Server-only. Creatures (placement ids) who carry a key to it. */
  keyHolders: z.array(ContentIdSchema).default([]),
  /** Optional public action for readable features and openings without a swinging door. */
  use: z.enum(['read', 'passage']).optional(),
  /** Other words players use for it ("seam", "stone door"), lower case. */
  aliases: z.array(NonEmptyTextSchema).default([]),
  /**
   * What anyone in the room sees, per state, for room descriptions. Only states listed here are
   * described; text is used only while it is true.
   */
  stateDescriptions: z.partialRecord(ObjectStateSchema, NonEmptyTextSchema).default({}),
  /** Scenery: rulings never change its state (a toppled altar stays as it is). */
  fixed: z.boolean().default(false),
  /**
   * A feature someone can pick up and carry (ADR 0023). Only portable objects change hands;
   * anything else stays where it is, whatever the prose says.
   */
  portable: z.boolean().default(false),
  /**
   * The secret that hides this object until the party discovers it: a `secret-door` secret for a
   * door, a `hidden-object` secret for a feature. Discovering it reveals the object as it is
   * (closed, with its contents inside); it never opens, moves or operates anything.
   */
  concealedBy: ContentIdSchema.optional(),
  /**
   * The container feature this portable object lies in, on the same cell. Until someone takes it,
   * it is seen and reached only while the container is visible and open (or broken).
   */
  inside: ContentIdSchema.optional(),
  mechanism: MechanismSchema.optional(),
});
export type InteractiveObject = z.infer<typeof InteractiveObjectSchema>;

/**
 * Something the party can discover. A secret door opens a secret-door edge of the map once
 * discovered and reveals the regions behind it. A hidden object (R3) makes the features it
 * conceals visible, as they are. Both are physical facts the whole party learns; lore can be one
 * character's. Everything but the name and the clue is server-only.
 */
export const SecretSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  kind: z.enum(['secret-door', 'hidden-object', 'lore']),
  locationId: ContentIdSchema,
  between: z.tuple([CellTuple, CellTuple]).optional(),
  revealsRegions: z.array(ContentIdSchema).default([]),
  /** Regions where searching can find it. NPCs who know it can tell it anywhere. */
  discoverableFrom: z.array(ContentIdSchema).default([]),
  /**
   * Version 2 (R8 engine fixes), lore only: the object it is found on or in (a letter, an
   * inscription, a ledger). It is then found by looking only by someone who can get at that
   * object as it is now: found, out of any shut container, and carried by them or within their
   * reach, wherever it has been carried; never while someone else carries it. Replaces
   * `discoverableFrom`. NPCs who know it can still tell it.
   */
  foundOn: ContentIdSchema.optional(),
  /** What the discoverer learns, shown to them when it is discovered. */
  clue: NonEmptyTextSchema,
  /**
   * Words for a visible telltale ("clean strip"). Deliberately inspecting it where the secret can
   * be found finds it with no roll; a general search still uses the authored check.
   */
  revealedByInspecting: z.array(NonEmptyTextSchema).default([]),
  gmNotes: NonEmptyTextSchema,
});
export type Secret = z.infer<typeof SecretSchema>;

/**
 * A significant room: a map region whose first entry is described to the table with no roll and
 * no model call. The description is the room's lasting features; the engine adds what is true now
 * (objects with state descriptions, exits, who is there).
 */
export const RoomSchema = z.object({
  locationId: ContentIdSchema,
  regionId: ContentIdSchema,
  /** Read on first entry. Lasting features only: anything that can change belongs to an object. */
  description: NonEmptyTextSchema,
  /**
   * Version 2 (ADR 0024, R4b). Player-facing lines added to the description while their
   * condition holds, in order: what the room looks like now, never what it looked like once.
   */
  lines: z
    .array(z.strictObject({ when: ConditionSchema, text: NonEmptyTextSchema }))
    .max(8)
    .default([]),
  /** Version 2. Server-only advice for the GM about this room. */
  gmNotes: NonEmptyTextSchema.optional(),
  /**
   * Version 2. Server-only: what a general search of the room turns up (mundane finds, and that
   * there is nothing more). Secrets keep their own checks; this never reveals one.
   */
  searchFinds: NonEmptyTextSchema.optional(),
});
export type Room = z.infer<typeof RoomSchema>;

/** Whether a room uses version 2 fields. */
export function roomUsesV2(room: Room): boolean {
  return room.lines.length > 0 || room.gmNotes !== undefined || room.searchFinds !== undefined;
}

/** What an authored interaction is attached to (ADR 0024 §2): an object, an NPC or a room. */
export const InteractionTargetSchema = z.union([
  z.strictObject({ object: ContentIdSchema }),
  z.strictObject({ npc: ContentIdSchema }),
  z.strictObject({
    room: z.strictObject({ locationId: ContentIdSchema, regionId: ContentIdSchema }),
  }),
]);
export type InteractionTarget = z.infer<typeof InteractionTargetSchema>;

/**
 * An authored check: ability, optional skill or tool, and the DC. Fixed: only the campaign
 * difficulty adjusts the DC (ADR 0024, owner decision D6).
 */
export const AuthoredCheckSchema = z.strictObject({
  ability: AbilitySchema,
  skill: SkillSchema.optional(),
  tool: ToolSchema.optional(),
  dc: z.number().int().min(1).max(30),
});
export type AuthoredCheck = z.infer<typeof AuthoredCheckSchema>;

/**
 * Who an authored consequence names when it means the acting character, such as the one who takes
 * what a check frees (`{ "category": "custody", "to": "actor", ... }`). Reserved in version 2.
 */
export const ACTOR_PLACEHOLDER = 'actor';

/**
 * An authored interaction (ADR 0024 §2, R3): something a character can do with an object, an NPC
 * or a room, with its availability, its resolution and its outcomes written by the author. The GM
 * cites it by id; the session checks it is available and applies exactly what is authored. Players
 * never need its words: they only help recognize an obvious action without a model call.
 */
export const InteractionSchema = z.object({
  id: ContentIdSchema,
  on: InteractionTargetSchema,
  /** What the action is, as the GM and the players would put it ("Free the jammed winch"). */
  label: NonEmptyTextSchema,
  /** Plain verbs and nouns that recognize an obvious action locally, lower case. Never required. */
  words: z.array(NonEmptyTextSchema).default([]),
  /** Unambiguous full sentences for an authored response. Never substring matched. */
  phrases: z.array(NonEmptyTextSchema).max(32).optional(),
  /** Server-only: when the interaction is available. Always, if omitted. */
  requires: ConditionSchema.optional(),
  /** What the actor is doing (ADR 0023), for the roll and the record. Never a question. */
  purpose: ActionPurposeSchema.exclude(['question']).default('other'),
  resolution: z.union([z.literal('no-roll'), z.strictObject({ check: AuthoredCheckSchema })]),
  /** Applied on success, or always for a no-roll interaction. Server-only until it happens. */
  success: z.array(ConsequenceSchema).max(6),
  /** Applied on a failed check. Server-only until it happens. */
  failure: z.array(ConsequenceSchema).max(6).default([]),
  /** Read to the table for the result that happened; never shown otherwise. */
  text: z
    .strictObject({
      success: NonEmptyTextSchema.optional(),
      failure: NonEmptyTextSchema.optional(),
    })
    .default({}),
  provenance: ProvenanceSchema,
});
export type Interaction = z.infer<typeof InteractionSchema>;

/**
 * A declared state variable (ADR 0024 §2): a named fact of the adventure with a closed set of
 * values, such as whether a winch is jammed or a deal was struck. `party` values are projected to
 * players; `gm` values never reach a client. `authored` values change only through an authored
 * interaction (ADR 0024, R3); `gm` values may also be set by a GM ruling, within the declared
 * values and transitions.
 */
export const StateVariableSchema = z
  .object({
    id: ContentIdSchema,
    /** A player-facing name, for party-visible state. */
    label: NonEmptyTextSchema,
    values: z.array(ContentIdSchema).min(2),
    initial: ContentIdSchema,
    visibility: z.enum(['party', 'gm']),
    setBy: z.enum(['authored', 'gm']),
    /** Values reserved for an interaction even when other rulings are allowed. */
    authoredValues: z.array(ContentIdSchema).min(1).optional(),
    /** Allowed changes as [from, to] pairs. Omitted: any declared value to any other. */
    transitions: z.array(z.tuple([ContentIdSchema, ContentIdSchema])).optional(),
  })
  .superRefine((variable, context) => {
    const values = new Set(variable.values);
    if (
      variable.authoredValues &&
      (variable.setBy !== 'gm' ||
        new Set(variable.authoredValues).size !== variable.authoredValues.length ||
        variable.authoredValues.some((value) => !values.has(value)))
    ) {
      context.addIssue({
        code: 'custom',
        message: `state "${variable.id}" requires distinct declared authoredValues and setBy gm`,
      });
    }
    if (values.size !== variable.values.length) {
      context.addIssue({ code: 'custom', message: `state "${variable.id}" repeats a value` });
    }
    if (!values.has(variable.initial)) {
      context.addIssue({
        code: 'custom',
        message: `state "${variable.id}" starts at undeclared value "${variable.initial}"`,
      });
    }
    for (const [from, to] of variable.transitions ?? []) {
      if (!values.has(from) || !values.has(to) || from === to) {
        context.addIssue({
          code: 'custom',
          message: `state "${variable.id}" has an invalid transition ${from} -> ${to}`,
        });
      }
    }
  });
export type StateVariable = z.infer<typeof StateVariableSchema>;

/** A goal recorded once, the first time its condition holds (ADR 0024 §2, generalizing ADR 0023). */
export const ObjectiveSchema = z.object({
  id: ContentIdSchema,
  text: NonEmptyTextSchema,
  /** `gm` objectives are tracked for the GM and never shown to players. */
  visibility: z.enum(['party', 'gm']).default('party'),
  optional: z.boolean().default(false),
  completeWhen: ConditionSchema,
});
export type Objective = z.infer<typeof ObjectiveSchema>;

/**
 * An authored outcome (ADR 0024 §2). The first ending whose condition holds is recorded once and
 * its text is read to the table and given to the closing narration; play does not stop.
 */
export const EndingSchema = z.object({
  id: ContentIdSchema,
  when: ConditionSchema,
  text: NonEmptyTextSchema,
});
export type Ending = z.infer<typeof EndingSchema>;

/**
 * A fight the module plans (ADR 0035): who the foes are, where, and their authored tactics. It
 * starts when a player attacks or the GM calls for Initiative, and runs once. Version 2.
 */
export const EncounterSchema = z.strictObject({
  id: ContentIdSchema,
  /** What the table calls it: "Rats in the cellar". Shown to players once it starts. */
  name: NonEmptyTextSchema,
  locationId: ContentIdSchema,
  /** Placed creatures that fight the party, each with combat numbers. */
  foes: z.array(ContentIdSchema).min(1).max(12),
  /** Entering the guarded area while this state holds provokes the encounter. */
  approach: z
    .strictObject({
      cells: z.array(CellTuple).min(1),
      when: z.tuple([ContentIdSchema, ContentIdSchema]),
    })
    .optional(),
  /**
   * When the foes give up: once at least this share of them is down, the rest flee toward the
   * region on their turns, and each that reaches it leaves the scene. One still cornered fights.
   */
  retreat: z
    .strictObject({
      whenDownAtLeastPercent: z.number().int().min(1).max(100),
      toRegion: ContentIdSchema,
    })
    .optional(),
  /**
   * Declared state the end of the fight sets, by how it ended: rats that fled set "fled". Applied
   * when the transition is allowed from the current value; otherwise left as it is.
   */
  onEnd: z
    .array(
      z.strictObject({
        when: z.array(z.enum(['victory', 'foes-fled', 'defeat', 'stopped'])).min(1),
        setState: z.tuple([ContentIdSchema, ContentIdSchema]),
      }),
    )
    .max(4)
    .default([]),
  /** Server-only notes: what starts it, what ends it, what the GM should say. */
  gmNotes: NonEmptyTextSchema.optional(),
  provenance: ProvenanceSchema,
});
export type Encounter = z.infer<typeof EncounterSchema>;

/**
 * An adventure: locations, maps and initial placements. Secret facts (hidden regions today; NPC
 * motives and clues later) are marked in the data so the server can withhold them from clients.
 */
export const AdventureSchema = z.object({
  /**
   * 2 adds declared state, objectives, endings and authored interactions (ADR 0024); version 1
   * files load unchanged.
   */
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  id: ContentIdSchema,
  title: NonEmptyTextSchema,
  summary: NonEmptyTextSchema,
  provenance: ProvenanceSchema,
  startLocationId: ContentIdSchema,
  locations: z.array(LocationSchema).min(1),
  placements: z.array(PlacementSchema),
  /**
   * The party's goal, shown to players, and when it counts as achieved. Shorthand for one
   * objective with the id `objective` (see `adventureObjectives`).
   */
  objective: z
    .object({
      text: NonEmptyTextSchema,
      completeWhen: z.object({
        objectId: ContentIdSchema,
        states: z.array(ObjectStateSchema).min(1),
        /** Also requires a party character to carry the object (it must be portable). */
        carriedByParty: z.boolean().default(false),
      }),
    })
    .optional(),
  objects: z.array(InteractiveObjectSchema).default([]),
  secrets: z.array(SecretSchema).default([]),
  rooms: z.array(RoomSchema).default([]),
  /** Server-only briefing for the GM: premise, tone, what matters. */
  gmBriefing: NonEmptyTextSchema.optional(),
  /**
   * Version 2 (ADR 0024, R4b). The adventure primer, cached with the persona on every call: at
   * most about 600 tokens in all. `premise`, `rules` and `offMap` are server-only; `tone` also
   * guides narration, so it must give nothing away. Without it, `gmBriefing` (or the summary) is
   * the premise.
   */
  primer: z
    .strictObject({
      /** What the adventure is about and what matters most, for the GM. */
      premise: NonEmptyTextSchema,
      /** The voice and mood to keep. Player-safe. */
      tone: NonEmptyTextSchema.optional(),
      /** Rules particular to this module, each one short. */
      rules: z.array(NonEmptyTextSchema).max(8).default([]),
      /** What happens when players go, or ask about, beyond the map. */
      offMap: NonEmptyTextSchema.optional(),
    })
    .optional(),
  /** Version 2. Declared state; values marked `gm` are server-only. */
  state: z.array(StateVariableSchema).default([]),
  /** Version 2. Several objectives; not together with `objective`. */
  objectives: z.array(ObjectiveSchema).default([]),
  /** Version 2. Server-only until one is reached. */
  endings: z.array(EndingSchema).default([]),
  /** Public offers only after the addressed NPC and availability conditions permit it. */
  offers: z.array(OfferSchema).max(128).optional(),
  /** Version 2. Authored interactions (R3); everything but what happened is server-only. */
  interactions: z.array(InteractionSchema).default([]),
  /** Version 2. Planned fights (ADR 0035); server-only until one starts. */
  encounters: z.array(EncounterSchema).default([]),
});
export type Adventure = z.infer<typeof AdventureSchema>;

/** About 600 tokens at four characters a token (ADR 0024 §3): the primer's whole size. */
export const PRIMER_MAX_CHARS = 2400;

export interface Primer {
  readonly premise: string;
  readonly tone?: string | undefined;
  readonly rules: readonly string[];
  readonly offMap?: string | undefined;
}

/** The primer as the GM receives it: `primer`, or before version 2 the briefing as premise. */
export function adventurePrimer(adventure: Adventure): Primer {
  return adventure.primer ?? { premise: adventure.gmBriefing ?? adventure.summary, rules: [] };
}

/**
 * Whether everything the primer tells the GM is already public (R4b review): only when the
 * adventure authors no primer and no `gmBriefing`, so the premise is the player-facing summary.
 * An authored premise, module rules and off-map policy are GM information, and a combined call
 * that writes player-facing narration must not see them.
 */
export function primerIsPublic(adventure: Adventure): boolean {
  return adventure.primer === undefined && adventure.gmBriefing === undefined;
}

/** The id the single `objective` shorthand takes as one of the adventure's objectives. */
export const SHORTHAND_OBJECTIVE_ID = 'objective';

/**
 * The adventure's objectives, with the version 1 `objective` shorthand written out as the
 * equivalent condition: the object is in one of the states and, where asked, a party character
 * carries it.
 */
export function adventureObjectives(adventure: Adventure): Objective[] {
  const shorthand = adventure.objective;
  if (!shorthand) return adventure.objectives;
  const { objectId, states, carriedByParty } = shorthand.completeWhen;
  const inState: Condition =
    states.length === 1
      ? { 'object-state': [objectId, states[0]!] }
      : { any: states.map((state): Condition => ({ 'object-state': [objectId, state] })) };
  const completeWhen: Condition = carriedByParty
    ? { all: [inState, { 'holds-item': { holder: 'party', item: { kind: 'object', objectId } } }] }
    : inState;
  return [
    {
      id: SHORTHAND_OBJECTIVE_ID,
      text: shorthand.text,
      visibility: 'party',
      optional: false,
      completeWhen,
    },
    ...adventure.objectives,
  ];
}

/**
 * The entity ids of the adventure's party characters, in authored order (R7). An adventure with
 * none can be validated and inspected, but nobody can play it: the picker leaves it out and the
 * server refuses to start it.
 */
export function partyCharacterIds(adventure: Adventure): string[] {
  return adventure.placements
    .filter((placement) => placement.faction === 'party')
    .map((placement) => placement.entityId);
}

/**
 * The characters a party slot can be played as (slice S3): the authored default first, then the
 * adventure's options in authored order. A slot without options, or a placement that is not a party
 * character, has only its authored template.
 */
export function eligibleCharacterTemplates(placement: Placement): string[] {
  if (placement.faction !== 'party') return [placement.templateId];
  return [placement.templateId, ...(placement.characterOptions ?? [])];
}
