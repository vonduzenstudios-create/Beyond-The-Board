import { adventureAt } from './world';
import type { InteractiveObject, Secret } from '@btb/content';
import {
  edgeKey,
  inBounds,
  NO_REGION,
  regionIndexAt,
  withEdgeChanges,
  type GridCell,
  type GridMap,
} from '@btb/spatial';
import {
  currentMap,
  creatureFootprint,
  edgeOf,
  hiddenObjectProblem,
  objectCells,
  partyKnowsSecret,
  regionIdsOf,
} from './knowledge';
import { knowledgeOf, type SessionState } from './state';
import { requireLocation, type SessionWorld } from './world';
import { shownNameOf } from './disguise';

/**
 * Access (ADR 0023): whether a creature can physically reach something, or be heard by someone,
 * through the map as it is now. Knowing about a thing is not access to it: sharing a location id
 * proves nothing, and neither does a room boundary disprove it (a door is handled from either
 * side; a call carries up an open stair). Within the room a creature stands in, stepping up to
 * something is part of the action, as at a table ("I go to the wall and press the stone"), so
 * anything in that room is within reach; an action that changes such a thing walks the actor up to
 * it first, on the board (`approach.ts`, task #86). Beyond it, distances are walked through open edges, five
 * feet a step, diagonals allowed where a corner does not block them (SRD 5.2.1 grid). Provenance:
 * `implementation`.
 */

/** Reach for handling an object or handing something over (`implementation`, ADR 0016). */
export const REACH_FEET = 10;
/** How far a voice carries through open ways (`implementation`, ADR 0016). */
export const EARSHOT_FEET = 60;

const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function floor(map: GridMap, cell: GridCell): boolean {
  return inBounds(map, cell) && regionIndexAt(map, cell) !== NO_REGION;
}

function open(map: GridMap, a: GridCell, b: GridCell): boolean {
  return !map.walls.has(edgeKey(a, b));
}

/** Whether one step from `a` by (dc, dr) is possible on the map. */
function canStep(map: GridMap, a: GridCell, dc: number, dr: number): boolean {
  const b = { col: a.col + dc, row: a.row + dr };
  if (!floor(map, b)) return false;
  if (dc === 0 || dr === 0) return open(map, a, b);
  // A diagonal passes if either L-shaped way round the corner is open.
  const viaCol = { col: a.col + dc, row: a.row };
  const viaRow = { col: a.col, row: a.row + dr };
  return (
    (floor(map, viaCol) && open(map, a, viaCol) && open(map, viaCol, b)) ||
    (floor(map, viaRow) && open(map, a, viaRow) && open(map, viaRow, b))
  );
}

/**
 * The shortest walk, in feet, from any of `from` to any of `to` through open edges, if it is at
 * most `maxFeet`; undefined otherwise.
 */
export function pathFeet(
  map: GridMap,
  from: readonly GridCell[],
  to: readonly GridCell[],
  maxFeet: number,
): number | undefined {
  const key = (cell: GridCell) => `${cell.col},${cell.row}`;
  const goal = new Set(to.map(key));
  const seen = new Set<string>();
  let frontier = from.filter((cell) => floor(map, cell) || goal.has(key(cell)));
  for (const cell of frontier) seen.add(key(cell));
  for (let feet = 0; feet <= maxFeet; feet += 5) {
    if (frontier.some((cell) => goal.has(key(cell)))) return feet;
    const next: GridCell[] = [];
    for (const cell of frontier) {
      for (const [dc, dr] of STEPS) {
        const step = { col: cell.col + dc, row: cell.row + dr };
        if (seen.has(key(step)) || !canStep(map, cell, dc, dr)) continue;
        seen.add(key(step));
        next.push(step);
      }
    }
    if (next.length === 0) return undefined;
    frontier = next;
  }
  return undefined;
}

/** Location id of nowhere on any map: where an object carried off by a departed NPC is. */
export const OFF_BOARD = '';

/**
 * Where an object is now: its own cells, or its carrier's footprint while carried (the reach and
 * eligibility of anything done with it follow custody, R8 engine fixes). Carried off the board by a
 * departed NPC, it is nowhere: `OFF_BOARD` with no cells.
 */
export function objectCellsNow(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): { locationId: string; cells: GridCell[] } {
  const carrier = state.objects[object.id]?.carriedBy ?? null;
  if (carrier !== null) {
    const creature = state.creatures[carrier];
    if (!creature) return { locationId: OFF_BOARD, cells: [] };
    return { locationId: creature.locationId, cells: creatureFootprint(world, creature) };
  }
  return { locationId: object.locationId, cells: objectCells(object) };
}

/** The map voices travel through: doors muffle but do not stop a call; walls do. */
function hearingMap(world: SessionWorld, state: SessionState, locationId: string): GridMap {
  const doors = adventureAt(world, locationId)
    .objects.filter(
      (object) =>
        object.locationId === locationId &&
        object.place.kind === 'door' &&
        (object.concealedBy === undefined || partyKnowsSecret(state, object.concealedBy)),
    )
    .map((object) =>
      edgeOf((object.place as Extract<InteractiveObject['place'], { kind: 'door' }>).between),
    );
  return withEdgeChanges(currentMap(world, state, locationId), doors, []);
}

function regionsAt(world: SessionWorld, locationId: string, cells: readonly GridCell[]) {
  const { map } = requireLocation(world, locationId);
  return new Set(
    cells.map((cell) => regionIndexAt(map, cell)).filter((index) => index !== NO_REGION),
  );
}

/** Whether two sets of cells share a room: stepping between them is part of an action. */
function sameRoom(
  world: SessionWorld,
  locationId: string,
  a: readonly GridCell[],
  b: readonly GridCell[],
): boolean {
  const first = regionsAt(world, locationId, a);
  return [...regionsAt(world, locationId, b)].some((index) => first.has(index));
}

/** The name of the room the cells are in, only if the party knows that room (task #86). */
function regionNameAt(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cells: readonly GridCell[],
) {
  const { map } = requireLocation(world, locationId);
  const known = new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
  for (const cell of cells) {
    const region = map.regions[regionIndexAt(map, cell)];
    if (region && known.has(region.id)) return region.name;
  }
  return undefined;
}

/** Names in reasons the table may read: a disguised creature by its disguise (ADR 0024, R5). */
const nameOf = shownNameOf;

function where(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cells: readonly GridCell[],
): string {
  const name = regionNameAt(world, state, locationId, cells);
  return name ? ` in the ${name}` : '';
}

/**
 * Why `agentId` cannot put a hand on the object (or on its remote control, for a mechanism with
 * `at`), if it cannot. Reach is walked on the map as it is now: a shut door is handled from
 * either side, but nothing is reached through a wall or across a room.
 */
export function objectReachProblem(
  world: SessionWorld,
  state: SessionState,
  agentId: string,
  object: InteractiveObject,
  viaControl = false,
): string | undefined {
  const agent = state.creatures[agentId];
  if (!agent) return `${agentId} is not in play.`;
  object = adventureAt(world, agent.locationId).objects.find((o) => o.id === object.id) ?? object;
  const control = viaControl ? object.mechanism?.at : undefined;
  const target = control
    ? { locationId: object.locationId, cells: [{ col: control[0], row: control[1] }] }
    : objectCellsNow(world, state, object);
  const agentName = nameOf(world, state, agentId);
  const what = control
    ? `the ${object.mechanism!.name} that works the ${object.name.toLowerCase()}`
    : `the ${object.name.toLowerCase()}`;
  // A thing carried by someone else is reached through them (a handover), not taken off them.
  if (target.locationId !== agent.locationId) return `${agentName} is nowhere near ${what}.`;
  const agentCells = creatureFootprint(world, agent);
  if (sameRoom(world, agent.locationId, agentCells, target.cells)) return undefined;
  const map = currentMap(world, state, agent.locationId);
  const feet = pathFeet(map, agentCells, target.cells, REACH_FEET);
  if (feet !== undefined) return undefined;
  return `${agentName}${where(world, state, agent.locationId, agentCells)} cannot reach ${what}${where(world, state, target.locationId, target.cells)}: handling it needs a way within ${REACH_FEET} feet.`;
}

/**
 * Why `actorId` cannot find the secret by looking (a search, an inspection) now, if it cannot
 * (R8 engine fixes). Lore found on an object goes with the object as it is now: it must have been
 * found and be out of any shut container, and the actor must carry it or reach it, wherever it
 * has been carried; never while someone else carries it (it is handed over first). Anything else
 * is found from its `discoverableFrom` regions. The same answer for the GM's context, local
 * rulings and validation.
 */
export function lookingProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  secret: Secret,
): string | undefined {
  const actor = state.creatures[actorId];
  if (!actor) return `${actorId} is not in play.`;
  const actorName = nameOf(world, state, actorId);
  if (secret.foundOn !== undefined) {
    const object = world.adventure.objects.find((candidate) => candidate.id === secret.foundOn);
    if (!object) return `Unknown object ${secret.foundOn}.`;
    const what = `${secret.name} is found on the ${object.name.toLowerCase()}`;
    const hidden = hiddenObjectProblem(world, state, object);
    if (hidden) return `${what}. ${hidden}`;
    const carrier = state.objects[object.id]?.carriedBy ?? null;
    if (carrier !== null && carrier !== actorId) {
      return `${what}, which ${nameOf(world, state, carrier)} carries: it would be handed over first.`;
    }
    const reach = objectReachProblem(world, state, actorId, object);
    return reach ? `${what}. ${reach}` : undefined;
  }
  secret = adventureAt(world, actor.locationId).secrets.find((s) => s.id === secret.id) ?? secret;
  if (secret.locationId !== actor.locationId) return `${secret.name} is elsewhere.`;
  const regions = new Set(regionIdsOf(world, actor));
  if (secret.discoverableFrom.some((id) => regions.has(id))) return undefined;
  return `${secret.name} cannot be found from where ${actorName} stands.`;
}

/** Why two creatures cannot hand something to each other, if they cannot. */
export function handoverProblem(
  world: SessionWorld,
  state: SessionState,
  fromId: string,
  toId: string,
): string | undefined {
  const from = state.creatures[fromId];
  const to = state.creatures[toId];
  if (!from || !to) return 'Both sides of a handover must be in play.';
  const fromName = nameOf(world, state, fromId);
  const toName = nameOf(world, state, toId);
  const fromCells = creatureFootprint(world, from);
  const toCells = creatureFootprint(world, to);
  if (from.locationId === to.locationId) {
    if (sameRoom(world, from.locationId, fromCells, toCells)) return undefined;
    const map = currentMap(world, state, from.locationId);
    if (pathFeet(map, fromCells, toCells, REACH_FEET) !== undefined) return undefined;
  }
  return `${fromName}${where(world, state, from.locationId, fromCells)} and ${toName}${where(world, state, to.locationId, toCells)} are not within reach of each other: a handover needs them within ${REACH_FEET} feet, and nobody moves on their own here.`;
}

/** Why `listenerId` cannot hear `speakerId`, if they cannot: earshot through open ways. */
export function hearingProblem(
  world: SessionWorld,
  state: SessionState,
  speakerId: string,
  listenerId: string,
): string | undefined {
  const speaker = state.creatures[speakerId];
  const listener = state.creatures[listenerId];
  if (!speaker || !listener) return 'Both must be in play.';
  const listenerCells = creatureFootprint(world, listener);
  const name = nameOf(world, state, listenerId);
  if (speaker.locationId === listener.locationId) {
    const map = hearingMap(world, state, speaker.locationId);
    const feet = pathFeet(map, creatureFootprint(world, speaker), listenerCells, EARSHOT_FEET);
    if (feet !== undefined) return undefined;
  }
  return `${name}${where(world, state, listener.locationId, listenerCells)} is out of earshot of ${nameOf(world, state, speakerId)}.`;
}

/** Whether two creatures share a room (a map region). */
export function shareRoom(world: SessionWorld, state: SessionState, a: string, b: string): boolean {
  const first = state.creatures[a];
  const second = state.creatures[b];
  if (!first || !second || first.locationId !== second.locationId) return false;
  return sameRoom(
    world,
    first.locationId,
    creatureFootprint(world, first),
    creatureFootprint(world, second),
  );
}
