import { rngStateFromSeed } from '@btb/core';
import { footprintCells } from '@btb/rules';
import { footprintAt, positionForAnchor } from '@btb/spatial';
import { newlyRevealedRegionIds } from './knowledge';
import {
  DEFAULT_TIMING,
  emptyKnowledge,
  SESSION_STATE_VERSION,
  type AdjudicationTiming,
  type CreatureRecord,
  type ObjectRecord,
  type PlayerRecord,
  type SessionState,
} from './state';
import { requireTemplate, type SessionWorld } from './world';

export interface PlayerSetup {
  readonly playerId: string;
  readonly displayName: string;
  readonly isHost?: boolean;
  /** Party characters (placement entity ids) this player controls. */
  readonly characterIds: readonly string[];
}

export interface SessionSetup {
  readonly sessionId: string;
  readonly players: readonly PlayerSetup[];
  /** Seed for the session RNG. Pass a fixed value in tests; a random one in play. */
  readonly seed: number;
  /** Adjudication deadlines (server configuration); defaults otherwise. */
  readonly timing?: Partial<AdjudicationTiming>;
}

/** Initial state from the adventure's placements. Validates player/character assignments. */
export function createInitialState(world: SessionWorld, setup: SessionSetup): SessionState {
  if (setup.players.length === 0) throw new Error('A session needs at least one player');
  if (setup.players.filter((player) => player.isHost).length !== 1) {
    throw new Error('Exactly one player must be the host');
  }
  const controllerOf = new Map<string, string>();
  const players: Record<string, PlayerRecord> = {};
  for (const player of setup.players) {
    if (players[player.playerId]) throw new Error(`Duplicate player "${player.playerId}"`);
    for (const characterId of player.characterIds) {
      if (controllerOf.has(characterId))
        throw new Error(`Character "${characterId}" has two controllers`);
      controllerOf.set(characterId, player.playerId);
    }
    players[player.playerId] = {
      playerId: player.playerId,
      displayName: player.displayName,
      isHost: player.isHost ?? false,
      characterIds: [...player.characterIds],
    };
  }

  const creatures: Record<string, CreatureRecord> = {};
  for (const placement of world.adventure.placements) {
    const template = requireTemplate(world, placement.templateId);
    const controlledBy = controllerOf.get(placement.entityId) ?? null;
    if (controlledBy && placement.faction !== 'party') {
      throw new Error(
        `Players can only control party characters; "${placement.entityId}" is ${placement.faction}`,
      );
    }
    const [col, row] = placement.cell;
    creatures[placement.entityId] = {
      entityId: placement.entityId,
      templateId: placement.templateId,
      faction: placement.faction,
      locationId: placement.locationId,
      position: positionForAnchor({ col, row }, footprintCells(template.size)),
      controlledBy,
      rev: 0,
      ...(placement.npc ? { attitude: placement.npc.attitude } : {}),
      effects: [],
      memory: [],
    };
  }
  for (const characterId of controllerOf.keys()) {
    if (!creatures[characterId])
      throw new Error(`Player controls unknown character "${characterId}"`);
  }

  const objects: Record<string, ObjectRecord> = {};
  const keys: Record<string, string[]> = {};
  for (const object of world.adventure.objects) {
    objects[object.id] = { id: object.id, state: object.state, rev: 0, carriedBy: null };
    if (object.keyHolders.length > 0) keys[object.id] = [...object.keyHolders].sort();
  }

  const separatedMaps = world.adventure.locations.filter((l) => l.splitFrom).map((l) => l.id);
  let state: SessionState = {
    ...(separatedMaps.length ? { separatedMaps } : {}),
    schemaVersion: SESSION_STATE_VERSION,
    sessionId: setup.sessionId,
    adventureId: world.adventure.id,
    lastSeq: 0,
    gameMasterId: null,
    campaignOverrides: {},
    players,
    creatures,
    objects,
    keys,
    objectivesCompleted: [],
    adventureState: Object.fromEntries(
      world.adventure.state.map((variable) => [variable.id, { value: variable.initial, rev: 0 }]),
    ),
    endingId: null,
    interactionsSucceeded: [],
    knowledge: { party: emptyKnowledge() },
    presence: {},
    attention: null,
    actionQueue: [],
    adjudications: {},
    adjudicationWatermark: 0,
    chronicle: [],
    transcript: [],
    encounter: null,
    encountersEnded: [],
    encountersFled: {},
    timing: { ...DEFAULT_TIMING, ...setup.timing },
    rng: rngStateFromSeed(setup.seed),
  };

  // The party starts knowing what it can see from where it stands.
  const byLocation = new Map<string, ReturnType<typeof footprintAt>>();
  for (const creature of Object.values(creatures)) {
    if (creature.faction !== 'party') continue;
    const size = footprintCells(requireTemplate(world, creature.templateId).size);
    const cells = byLocation.get(creature.locationId) ?? [];
    cells.push(...footprintAt(creature.position, size));
    byLocation.set(creature.locationId, cells);
  }
  const revealedRegions: Record<string, string[]> = {};
  for (const [locationId, cells] of byLocation) {
    revealedRegions[locationId] = newlyRevealedRegionIds(world, state, locationId, cells);
  }
  state = { ...state, knowledge: { party: { ...emptyKnowledge(), revealedRegions } } };
  return state;
}
