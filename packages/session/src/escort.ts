import { footprintCells } from '@btb/rules';
import {
  anchorCellAt,
  findPath,
  occupancyFor,
  positionForAnchor,
  regionIndexAt,
  occupantOf,
  type GridCell,
} from '@btb/spatial';
import { hearingProblem, shareRoom } from './access';
import { conditionHolds } from './adventure-state';
import type { PendingEvent } from './handlers/types';
import { creatureFootprint, partyKnownMap, regionIdsOf } from './knowledge';
import { applyEvent } from './reducers';
import type { CreatureRecord, SessionState } from './state';
import { isConscious } from './vitality';
import { requireTemplate, type SessionWorld } from './world';
import type { GameEvent } from '@btb/protocol';

/**
 * Escort (ADR 0024 §2, R6): a willing NPC goes with a party character, its leader. It is an
 * engine rule, the same under every GM: the NPC walks after its leader whenever the leader changes
 * room, over ways the party knows and can use, into free space, and never otherwise. It never
 * overrides the world: an NPC that is unwilling, restrained or knocked out does not go, and one
 * that cannot find a way stays where it is. Not recruitment (no sheet, loyalty or tactics; phase
 * 8): the record is a leader id on the NPC, and it ends with the adventure. Provenance
 * `implementation`. Pure: reads state and content only.
 */

function settingsOf(world: SessionWorld, npcId: string) {
  return world.adventure.placements.find((placement) => placement.entityId === npcId)?.escort;
}

/**
 * Whether the NPC is willing to go along now: the adventure's `escort.willingWhen` if it gives
 * one, otherwise only while friendly (ADR 0024 §2).
 */
export function escortWilling(world: SessionWorld, state: SessionState, npcId: string): boolean {
  const willingWhen = settingsOf(world, npcId)?.willingWhen;
  if (willingWhen) return conditionHolds(world, state, willingWhen);
  return state.creatures[npcId]?.attitude === 'friendly';
}

/** Whether the adventure's `escort.restrainedWhen` holds: tied up, chained, stuck. */
export function escortRestrained(world: SessionWorld, state: SessionState, npcId: string): boolean {
  const restrainedWhen = settingsOf(world, npcId)?.restrainedWhen;
  return restrainedWhen !== undefined && conditionHolds(world, state, restrainedWhen);
}

export type EscortEndReason = 'unwilling' | 'restrained' | 'unconscious' | 'adventure-ended';

/**
 * Why an escort under way can no longer go on, if it cannot: checked after every accepted command,
 * so whatever changes the world (a ruling, an authored outcome, a move) ends it the same way.
 */
export function escortLapse(
  world: SessionWorld,
  state: SessionState,
  npc: CreatureRecord,
): EscortEndReason | undefined {
  if (state.endingId !== null) return 'adventure-ended';
  // Down at 0 Hit Points counts as knocked out (ADR 0035 vitality policy).
  if (!isConscious(world, npc)) return 'unconscious';
  if (escortRestrained(world, state, npc.entityId)) return 'restrained';
  if (!escortWilling(world, state, npc.entityId)) return 'unwilling';
  return undefined;
}

/** Escorts that have lapsed, ended in id order (provenance `implementation`). */
export function escortLapseEvents(world: SessionWorld, state: SessionState): PendingEvent[] {
  const events: PendingEvent[] = [];
  for (const npc of Object.values(state.creatures).sort((a, b) =>
    a.entityId.localeCompare(b.entityId),
  )) {
    if (npc.escortedBy === undefined) continue;
    const reason = escortLapse(world, state, npc);
    if (reason === undefined) continue;
    events.push({
      type: 'EscortEnded',
      payload: { npcId: npc.entityId, leaderId: npc.escortedBy, reason },
      audience: { kind: 'party' },
    });
  }
  return events;
}

export type FollowRoute =
  | { readonly kind: 'here' }
  | {
      readonly kind: 'walk';
      readonly destination: GridCell;
      readonly path: readonly GridCell[];
      readonly costFeet: number;
    };

/**
 * How the NPC gets to its leader: `here` if it already shares the leader's room; otherwise the
 * walk to the free space in the leader's room nearest the leader, on the map the party knows (a
 * shut or undiscovered way is a wall), past creatures as movement allows. Undefined when there is
 * no such walk: the way is shut, unknown or impassable, or the room is full.
 */
export function followRoute(
  world: SessionWorld,
  state: SessionState,
  npc: CreatureRecord,
  leader: CreatureRecord,
): FollowRoute | undefined {
  if (npc.locationId !== leader.locationId) return undefined;
  if (shareRoom(world, state, npc.entityId, leader.entityId)) return { kind: 'here' };
  const size = footprintCells(requireTemplate(world, npc.templateId).size);
  const map = partyKnownMap(world, state, leader.locationId);
  const rooms = new Set(
    creatureFootprint(world, leader)
      .map((cell) => regionIndexAt(map, cell))
      .filter((index) => index >= 0),
  );
  const { impassable, noStopping } = occupancyFor(
    occupantOf(npc, []),
    Object.values(state.creatures)
      .filter((other) => other.locationId === npc.locationId)
      .map((other) => occupantOf(other, creatureFootprint(world, other))),
  );
  const near = anchorCellAt(
    leader.position,
    footprintCells(requireTemplate(world, leader.templateId).size),
  );
  const candidates: GridCell[] = [];
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      if (rooms.has(regionIndexAt(map, { col, row }))) candidates.push({ col, row });
    }
  }
  candidates.sort(
    (a, b) =>
      Math.max(Math.abs(a.col - near.col), Math.abs(a.row - near.row)) -
        Math.max(Math.abs(b.col - near.col), Math.abs(b.row - near.row)) ||
      a.row - b.row ||
      a.col - b.col,
  );
  const start = anchorCellAt(npc.position, size);
  for (const cell of candidates) {
    const path = findPath(map, start, cell, { footprint: size, impassable, noStopping });
    if (path && path.cells.length > 0) {
      return { kind: 'walk', destination: cell, path: path.cells, costFeet: path.costFeet };
    }
  }
  return undefined;
}

function applyAll(state: SessionState, events: readonly PendingEvent[]): SessionState {
  let next = state;
  for (const pending of events) {
    next = applyEvent(next, {
      seq: next.lastSeq + 1,
      type: pending.type,
      payload: pending.payload,
    } as GameEvent);
  }
  return next;
}

/**
 * The NPCs going with `leaderId` follow it after a move (`after` is the state with the leader's
 * move applied). Only when the leader changed room, and only an NPC that heard it go (in its room
 * or within earshot before the move) and may go along now; an escort that has lapsed is ended
 * after the command instead. Each walks to free space by the leader in turn, in id order, so no
 * two end in one space. One that finds no way stays, and the table is told; the escort goes on.
 */
export function followEvents(
  world: SessionWorld,
  before: SessionState,
  after: SessionState,
  leaderId: string,
): PendingEvent[] {
  const leaderBefore = before.creatures[leaderId];
  const leaderAfter = after.creatures[leaderId];
  if (!leaderBefore || !leaderAfter) return [];
  const from = new Set(regionIdsOf(world, leaderBefore));
  const to = regionIdsOf(world, leaderAfter);
  if (to.length === from.size && to.every((id) => from.has(id))) return [];
  const followers = Object.values(after.creatures)
    .filter((creature) => creature.escortedBy === leaderId)
    .sort((a, b) => a.entityId.localeCompare(b.entityId));
  const events: PendingEvent[] = [];
  let current = after;
  for (const follower of followers) {
    const npc = current.creatures[follower.entityId]!;
    if (escortLapse(world, current, npc) !== undefined) continue;
    if (npc.locationId !== leaderAfter.locationId) continue;
    // Out of sight and earshot, it does not know where the leader went: it stays, silently, as it
    // was already left behind.
    const heard =
      shareRoom(world, before, npc.entityId, leaderId) ||
      hearingProblem(world, before, leaderId, npc.entityId) === undefined;
    if (!heard) continue;
    const route = followRoute(world, current, npc, current.creatures[leaderId]!);
    if (route?.kind === 'here') continue;
    if (!route) {
      events.push({
        type: 'EscortLeftBehind',
        payload: { npcId: npc.entityId, leaderId },
        audience: { kind: 'party' },
      });
      continue;
    }
    const size = footprintCells(requireTemplate(world, npc.templateId).size);
    const destination = positionForAnchor(route.destination, size, npc.position.y);
    const moved: PendingEvent = {
      type: 'CreatureMoved',
      payload: {
        entityId: npc.entityId,
        locationId: npc.locationId,
        from: npc.position,
        to: destination,
        path: route.path.map((cell) => ({ col: cell.col, row: cell.row })),
        distanceFeet: route.costFeet,
        fromRegions: regionIdsOf(world, npc),
        toRegions: regionIdsOf(world, { ...npc, position: destination }),
      },
      audience: { kind: 'party' },
    };
    events.push(moved);
    current = applyAll(current, [moved]);
  }
  return events;
}
/** A direct request must not skip the NPC's own recruitment check, price or other outcomes.
 * Once earned, a released companion may resume following under the normal willingness rules. */
export function needsInvitation(world: SessionWorld, state: SessionState, npcId: string): boolean {
  const offers = world.adventure.interactions.filter(
    (i) =>
      'npc' in i.on &&
      i.on.npc === npcId &&
      i.success.some((c) => c.category === 'escort' && c.npcId === npcId && c.leaderId === 'actor'),
  );
  return offers.length > 0 && !offers.some((i) => state.interactionsSucceeded.includes(i.id));
}
