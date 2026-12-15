import { migrateToVersion, type Migration } from '@btb/core';
import { z } from 'zod';
import { RecordedEventSchema } from './audience';
import { createGameSession, type GameSession } from './session';
import { SessionStateSchema } from './state';
import { createWorld } from './world';
import type { ContentBundle } from '@btb/content';

/**
 * Versioned save format: a state snapshot plus the event log. Loading never replays events to
 * rebuild state; the log is history (UI, debugging, replays in tests). Checkpoints use the same
 * format.
 */
export const SAVE_FORMAT = 'beyond-the-board-save';
export const SAVE_SCHEMA_VERSION = 1;

export const SaveFileSchema = z.object({
  format: z.literal(SAVE_FORMAT),
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  state: SessionStateSchema,
  events: z.array(RecordedEventSchema),
});
export type SaveFile = z.infer<typeof SaveFileSchema>;

/** migrations[n] upgrades a version-n save to n + 1. Empty until the format first changes. */
const SAVE_MIGRATIONS: Readonly<Record<number, Migration>> = {};

export function createSaveFile(session: GameSession): SaveFile {
  return {
    format: SAVE_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    // State and events are plain JSON data by design; a JSON round trip is the deep copy.
    state: JSON.parse(JSON.stringify(session.getState())) as SaveFile['state'],
    events: JSON.parse(JSON.stringify(session.getEventLog())) as SaveFile['events'],
  };
}

export type RestoreResult =
  | { readonly ok: true; readonly session: GameSession }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Validates, migrates and restores a save against the current content. */
export function restoreSession(data: unknown, content: ContentBundle): RestoreResult {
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
  const { state, events } = parsed.data;
  if (!content.adventures.has(state.adventureId)) {
    return {
      ok: false,
      problems: [`Save uses adventure "${state.adventureId}", which is not installed`],
    };
  }
  const world = createWorld(content, state.adventureId);
  const problems: string[] = [];
  for (const creature of Object.values(state.creatures)) {
    if (!world.locations.has(creature.locationId))
      problems.push(`Creature ${creature.entityId} is in unknown location ${creature.locationId}`);
    if (!content.creatures.has(creature.templateId))
      problems.push(`Creature ${creature.entityId} uses unknown template ${creature.templateId}`);
  }
  if (state.gameMasterId !== null && !content.gameMasters.has(state.gameMasterId)) {
    problems.push(`Save uses GM "${state.gameMasterId}", which is not installed`);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, session: createGameSession(world, state, events) };
}
