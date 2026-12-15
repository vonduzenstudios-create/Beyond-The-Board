import { ContentIdSchema } from '@btb/core';
import { AttitudeSchema, ObjectStateSchema, ProvenanceSchema } from '@btb/rules';
import { MapDefinitionSchema } from '@btb/spatial';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { ConditionSchema, type Condition } from './conditions';

export const FactionSchema = z.enum(['party', 'hostile', 'neutral']);
export type Faction = z.infer<typeof FactionSchema>;

export const LocationSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  map: MapDefinitionSchema,
});
export type LocationDefinition = z.infer<typeof LocationSchema>;

export const PlacementSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  locationId: ContentIdSchema,
  /** Anchor cell [column, row] of the creature's footprint. */
  cell: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  faction: FactionSchema,
  /** Non-player characters the GM can talk for. Server-only fields are marked. */
  npc: z
    .object({
      attitude: AttitudeSchema,
      /** What anyone meeting them can tell. */
      description: NonEmptyTextSchema,
      /** Server-only: motives, secrets and how they behave. Never sent to a client. */
      gmNotes: NonEmptyTextSchema,
      /** Server-only: secrets this NPC knows and could reveal. */
      knows: z.array(ContentIdSchema).default([]),
    })
    .optional(),
});
export type Placement = z.infer<typeof PlacementSchema>;

const CellTuple = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);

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
  /** A secret-door secret that hides this door until the party discovers it. */
  concealedBy: ContentIdSchema.optional(),
  mechanism: MechanismSchema.optional(),
});
export type InteractiveObject = z.infer<typeof InteractiveObjectSchema>;

/**
 * Something the party can discover. A secret door opens a secret-door edge of the map once
 * discovered and reveals the regions behind it. Everything but the name and the clue is
 * server-only.
 */
export const SecretSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  kind: z.enum(['secret-door', 'lore']),
  locationId: ContentIdSchema,
  between: z.tuple([CellTuple, CellTuple]).optional(),
  revealsRegions: z.array(ContentIdSchema).default([]),
  /** Regions where searching can find it. NPCs who know it can tell it anywhere. */
  discoverableFrom: z.array(ContentIdSchema).default([]),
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
});
export type Room = z.infer<typeof RoomSchema>;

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
    /** Allowed changes as [from, to] pairs. Omitted: any declared value to any other. */
    transitions: z.array(z.tuple([ContentIdSchema, ContentIdSchema])).optional(),
  })
  .superRefine((variable, context) => {
    const values = new Set(variable.values);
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
 * An adventure: locations, maps and initial placements. Secret facts (hidden regions today; NPC
 * motives and clues later) are marked in the data so the server can withhold them from clients.
 */
export const AdventureSchema = z.object({
  /** 2 adds declared state, objectives and endings (ADR 0024); version 1 files load unchanged. */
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
  /** Version 2. Declared state; values marked `gm` are server-only. */
  state: z.array(StateVariableSchema).default([]),
  /** Version 2. Several objectives; not together with `objective`. */
  objectives: z.array(ObjectiveSchema).default([]),
  /** Version 2. Server-only until one is reached. */
  endings: z.array(EndingSchema).default([]),
});
export type Adventure = z.infer<typeof AdventureSchema>;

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
