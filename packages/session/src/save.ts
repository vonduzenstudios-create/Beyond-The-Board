import { separateMaps } from './separate-maps';
import { restoreIntroductions } from './introductions';
import { restoreFloor } from './restore-floor';
import { migrateToVersion, type Migration } from '@btb/core';
import { z } from 'zod';
import { RecordedEventSchema } from './audience';
import { checkInvariants } from './invariants';
import { CommandLedgerSchema, emptyLedger } from './ledger';
import { createGameSession, type CommittedBatch, type GameSession } from './session';
import { conditionHolds } from './adventure-state';
import { SHORTHAND_OBJECTIVE_ID } from '@btb/content';
import { DEFAULT_TIMING, SessionStateSchema, type SessionState } from './state';
import { createWorld, type SessionWorld } from './world';
import type { ContentBundle } from '@btb/content';

/**
 * Versioned save format: a state snapshot, the event log and the command ledger. Loading never
 * replays events to rebuild state; the log is history (UI, debugging, replays in tests). The
 * ledger is saved so a command resent after a load is recognized and not applied twice.
 * Checkpoints use the same format.
 */
export const SAVE_FORMAT = 'beyond-the-board-save';
export const SAVE_SCHEMA_VERSION = 3;

export const SaveFileSchema = z.object({
  format: z.literal(SAVE_FORMAT),
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  state: SessionStateSchema,
  events: z.array(RecordedEventSchema),
  commandLedger: CommandLedgerSchema,
});
export type SaveFile = z.infer<typeof SaveFileSchema>;

/** migrations[n] upgrades a version-n save to n + 1. */
const SAVE_MIGRATIONS: Readonly<Record<number, Migration>> = {
  // v1 recorded the issuer as a bare player id and kept no command ledger. Commands handled
  // before a v1 save are not known after loading it.
  1: (save) => ({
    ...save,
    events: Array.isArray(save['events'])
      ? (save['events'] as unknown[]).map((recorded) =>
          typeof recorded === 'object' && recorded !== null
            ? {
                ...recorded,
                issuer:
                  typeof (recorded as { issuer?: unknown }).issuer === 'string'
                    ? { kind: 'player', playerId: (recorded as { issuer: string }).issuer }
                    : (recorded as { issuer?: unknown }).issuer,
              }
            : recorded,
        )
      : save['events'],
    commandLedger: emptyLedger(),
  }),
  // v3 (session state v2, ADR 0016 and audit F8): revisions, knowledge holders, objects, attention,
  // the action queue and adjudication records. Objects and NPC attitudes are filled in from
  // content on restore.
  2: (save) => {
    const state = (save['state'] ?? {}) as Record<string, unknown>;
    const { partyKnowledge, ...rest } = state as { partyKnowledge?: { revealedRegions?: unknown } };
    const creatures = Object.fromEntries(
      Object.entries((state['creatures'] ?? {}) as Record<string, Record<string, unknown>>).map(
        ([id, creature]) => [id, { ...creature, rev: 0, effects: [], memory: [] }],
      ),
    );
    return {
      ...save,
      state: {
        ...rest,
        schemaVersion: 2,
        creatures,
        objects: {},
        knowledge: {
          party: {
            revealedRegions: partyKnowledge?.revealedRegions ?? {},
            discoveredSecrets: [],
            facts: [],
          },
        },
        presence: {},
        attention: null,
        actionQueue: [],
        adjudications: {},
        adjudicationWatermark: 0,
        chronicle: [],
        transcript: [],
        timing: DEFAULT_TIMING,
      },
    };
  },
};

export function createSaveFile(session: GameSession): SaveFile {
  return {
    format: SAVE_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    // State and events are plain JSON data by design; a JSON round trip is the deep copy.
    state: JSON.parse(JSON.stringify(session.getState())) as SaveFile['state'],
    events: JSON.parse(JSON.stringify(session.getEventLog())) as SaveFile['events'],
    commandLedger: JSON.parse(
      JSON.stringify(session.getCommandLedger()),
    ) as SaveFile['commandLedger'],
  };
}

export type RestoreResult =
  | { readonly ok: true; readonly session: GameSession; readonly separatedMaps?: true }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Restore a snapshot and any subsequent validated journal entries as one unit. */
export function restoreSession(
  data: unknown,
  content: ContentBundle,
  journal: readonly {
    readonly journalPos: number;
    readonly batches: readonly CommittedBatch[];
  }[] = [],
): RestoreResult {
  let migrated: unknown;
  try {
    migrated = migrateToVersion(data, SAVE_SCHEMA_VERSION, SAVE_MIGRATIONS);
  } catch (error) {
    return { ok: false, problems: [error instanceof Error ? error.message : String(error)] };
  }
  const parsed = SaveFileSchema.safeParse(migrated);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    };
  }
  const { events, commandLedger } = parsed.data;
  let { state } = parsed.data;
  // Older snapshots could keep a party line even for a server-only
  // combat action. Use the stored event sequence, never a text match.
  const unseenActions = new Set(
    events
      .filter(
        ({ event, audience }) =>
          event.type === 'CombatActionTaken' &&
          (audience.kind === 'server' || event.payload.unseen),
      )
      .map(({ event }) => event.seq),
  );
  if (unseenActions.size)
    state = {
      ...state,
      transcript: state.transcript.filter(
        ({ item, seq }) => item.kind !== 'combat-action' || !unseenActions.has(seq),
      ),
    };
  if (!content.adventures.has(state.adventureId)) {
    return {
      ok: false,
      problems: [`Save uses adventure "${state.adventureId}", which is not installed`],
    };
  }
  const world = createWorld(content, state.adventureId);
  // Saves from before objectives were recorded one by one (ADR 0024) have no list of them.
  const rawState = (migrated as { state?: Record<string, unknown> }).state;
  const recorded = Array.isArray(rawState?.['objectivesCompleted']);
  state = restoreIntroductions(withContentDefaults(world, state, recorded), world);
  const problems: string[] = [];
  if (state.gameMasterId !== null && !content.gameMasters.has(state.gameMasterId)) {
    problems.push(`Save uses GM "${state.gameMasterId}", which is not installed`);
  }
  const last = events.at(-1);
  if ((last?.event.seq ?? 0) !== state.lastSeq) {
    problems.push(
      `The event log ends at ${last?.event.seq ?? 0} but the state is at ${state.lastSeq}`,
    );
  }
  problems.push(...checkInvariants(world, separateMaps(world, state), commandLedger, 'snapshot'));
  if (problems.length > 0) return { ok: false, problems };
  const session = createGameSession(world, state, events, commandLedger);
  for (const entry of journal) {
    try {
      for (const batch of entry.batches) session.replay(batch);
    } catch (error) {
      return {
        ok: false,
        problems: [
          `Journal entry ${entry.journalPos} cannot be replayed: ${error instanceof Error ? error.message : String(error)}`,
        ],
      };
    }
  }
  // A later move can occupy a candidate square or take the figure off it.
  // Pick a replacement only once, from the final occupancy, without altering history.
  const current = session.getState();
  const split = separateMaps(world, current);
  const restored = restoreFloor(world, split);
  const ledger = session.getCommandLedger();
  const finalProblems = checkInvariants(world, restored, ledger);
  if (finalProblems.length) return { ok: false, problems: finalProblems };
  return {
    ok: true,
    ...(split !== current ? { separatedMaps: true as const } : {}),
    session:
      restored === current
        ? session
        : createGameSession(world, restored, session.getEventLog(), ledger),
  };
}

/**
 * Objects and NPC attitudes a save from before they existed does not hold take their content
 * values (with the exception of doors to secrets already found, above).
 */
function withContentDefaults(
  world: SessionWorld,
  state: SessionState,
  recorded: boolean,
): SessionState {
  const objects = { ...state.objects };
  const discovered = new Set(state.knowledge['party']?.discoveredSecrets ?? []);
  for (const object of world.adventure.objects) {
    // A door added to content after the save hid a secret the party may already have found:
    // before doors and discoveries were separate, finding it opened the way, so it stays open and
    // the route the party was using remains passable.
    const state =
      object.place.kind === 'door' &&
      object.concealedBy !== undefined &&
      discovered.has(object.concealedBy)
        ? 'open'
        : object.state;
    objects[object.id] ??= { id: object.id, state, rev: 0, carriedBy: null };
  }
  // Saves from before custody was tracked: keys are where the adventure put them (ADR 0023).
  const keys =
    state.keys ??
    Object.fromEntries(
      world.adventure.objects
        .filter((object) => object.keyHolders.length > 0)
        .map((object) => [object.id, [...object.keyHolders].sort()]),
    );
  const creatures = { ...state.creatures };
  for (const placement of world.adventure.placements) {
    const creature = creatures[placement.entityId];
    if (creature && placement.npc && creature.attitude === undefined) {
      creatures[placement.entityId] = { ...creature, attitude: placement.npc.attitude };
    }
  }
  // Declared state added to the adventure after the save starts at its initial value (ADR 0024).
  const adventureState = { ...state.adventureState };
  for (const variable of world.adventure.state) {
    adventureState[variable.id] ??= { value: variable.initial, rev: 0 };
  }
  const { objectiveComplete, ...rest } = state;
  const restored = { ...rest, objects, creatures, keys, adventureState };
  // Recorded progress is restored as it was: objectives and the ending are recorded by events
  // (ADR 0024), never re-derived on load, so nothing is added, dropped or replayed. Anything that
  // holds but is unrecorded is recorded, with its events, by the next accepted command.
  if (recorded) return restored;
  // Older saves knew one objective, the version 1 shorthand. It counts as complete if they say so
  // or, for saves from before even that flag (ADR 0023), if it holds now, as it did then.
  const shorthand = world.objectives.find((objective) => objective.id === SHORTHAND_OBJECTIVE_ID);
  const complete =
    shorthand !== undefined &&
    (objectiveComplete === true || conditionHolds(world, restored, shorthand.completeWhen));
  return { ...restored, objectivesCompleted: complete ? [SHORTHAND_OBJECTIVE_ID] : [] };
}
