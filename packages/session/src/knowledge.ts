import { adventureAt } from './world';
import type { InteractiveObject } from '@btb/content';
import { footprintCells, objectBlocksPassage } from '@btb/rules';
import {
  edgeKey,
  footprintAt,
  gridMapFromView,
  projectMap,
  regionIndexAt,
  regionsRevealedFrom,
  withEdgeChanges,
  type EdgeKey,
  type GridCell,
  type GridMap,
  type MapView,
} from '@btb/spatial';
import { knowledgeOf, type CreatureRecord, type SessionState } from './state';
import { requireLocation, requireTemplate, type SessionWorld } from './world';

const cellOf = ([col, row]: readonly [number, number]): GridCell => ({ col, row });

/** The edge a door or secret door sits on. */
export function edgeOf(
  between: readonly [readonly [number, number], readonly [number, number]],
): EdgeKey {
  return edgeKey(cellOf(between[0]), cellOf(between[1]));
}

/** Whether the party has discovered a secret (party knowledge). */
export function partyKnowsSecret(state: SessionState, secretId: string): boolean {
  return knowledgeOf(state, 'party').discoveredSecrets.includes(secretId);
}

/** The door object a secret-door secret conceals, if the adventure authors one. */
export function concealedDoorOf(
  world: SessionWorld,
  secretId: string,
): InteractiveObject | undefined {
  return world.adventure.objects.find((object) => object.concealedBy === secretId);
}

function doorEdge(object: InteractiveObject): EdgeKey | undefined {
  return object.place.kind === 'door' ? edgeOf(object.place.between) : undefined;
}

/**
 * The map as it is now. A discovered secret door with no door object of its own is an opening;
 * a door object (concealed or not) blocks movement and sight while it is closed or locked, and a
 * concealed one stays a wall until the party discovers it. Finding a door is knowledge; opening
 * it is a separate change of state. Secret regions become ordinary regions once the way into them
 * is both known and open, so the party sees into them only then. Everything that moves or sees
 * uses this map.
 */
export function currentMap(world: SessionWorld, state: SessionState, locationId: string): GridMap {
  const { map } = requireLocation(world, locationId);
  const local = adventureAt(world, locationId);
  const objects = local.objects.filter((object) => object.locationId === locationId);
  const stateOf = (object: InteractiveObject) => state.objects[object.id]?.state ?? object.state;
  const open: EdgeKey[] = [];
  const closed: EdgeKey[] = [];
  const accessible = new Set<string>();
  for (const secret of local.secrets) {
    if (secret.locationId !== locationId || !secret.between) continue;
    if (!partyKnowsSecret(state, secret.id)) continue;
    const door = objects.find((object) => object.concealedBy === secret.id);
    if (door && objectBlocksPassage(stateOf(door))) continue;
    open.push(edgeOf(secret.between));
    for (const id of secret.revealsRegions) accessible.add(id);
  }
  for (const object of objects) {
    const edge = doorEdge(object);
    if (!edge) continue;
    const hidden = object.concealedBy !== undefined && !partyKnowsSecret(state, object.concealedBy);
    if (hidden || objectBlocksPassage(stateOf(object))) closed.push(edge);
  }
  const changed = withEdgeChanges(map, open, closed);
  if (!map.regions.some((region) => region.secret && accessible.has(region.id))) return changed;
  return {
    ...changed,
    regions: map.regions.map((region) =>
      region.secret && accessible.has(region.id) ? { ...region, secret: false } : region,
    ),
  };
}

/** Region indices the party has revealed in a location. */
export function revealedRegionIndices(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
): Set<number> {
  const { map } = requireLocation(world, locationId);
  const ids = new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
  const indices = new Set<number>();
  map.regions.forEach((region, index) => {
    if (ids.has(region.id)) indices.add(index);
  });
  return indices;
}

/** The map as the party knows it. Clients receive exactly this. */
export function partyMapView(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
): MapView {
  return projectMap(
    currentMap(world, state, locationId),
    revealedRegionIndices(world, state, locationId),
  );
}

/**
 * The map the party can plan movement on. Built from the same view clients receive, so a client's
 * path preview and the session's validation run on identical data.
 */
export function partyKnownMap(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
): GridMap {
  return gridMapFromView(partyMapView(world, state, locationId));
}

export function creatureFootprint(world: SessionWorld, creature: CreatureRecord): GridCell[] {
  if (creature.vanished) return [];
  const size = footprintCells(requireTemplate(world, creature.templateId).size);
  return footprintAt(creature.position, size);
}

/** Region ids newly revealed by standing on any of `cells`, given what the party already knows. */
export function newlyRevealedRegionIds(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cells: readonly GridCell[],
): string[] {
  const map = currentMap(world, state, locationId);
  const known = new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
  const ids: string[] = [];
  for (const index of regionsRevealedFrom(map, cells)) {
    const id = map.regions[index]?.id;
    if (id !== undefined && !known.has(id)) ids.push(id);
  }
  return ids.sort();
}

/** Regions newly visible from where the party's characters stand in a location. */
export function newlyVisibleFromParty(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
): string[] {
  const cells = Object.values(state.creatures)
    .filter(
      (creature) =>
        creature.faction === 'party' && !creature.familiarOf && creature.locationId === locationId,
    )
    .flatMap((creature) => creatureFootprint(world, creature));
  return newlyRevealedRegionIds(world, state, locationId, cells);
}

function cellRevealed(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cell: GridCell,
): boolean {
  const { map } = requireLocation(world, locationId);
  const index = regionIndexAt(map, cell);
  return index >= 0 && revealedRegionIndices(world, state, locationId).has(index);
}

/** Whether the party can see a creature: party members always; others when in a revealed region. */
export function isCreatureVisibleToParty(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
): boolean {
  if (creature.familiarOf && !state.creatures[creature.familiarOf]?.familiar) return false;
  if (creature.faction === 'party') return true;
  return creatureFootprint(world, creature).some((cell) =>
    cellRevealed(world, state, creature.locationId, cell),
  );
}

/** The cells an object occupies: both sides of a door, or the feature's cell. */
export function objectCells(object: InteractiveObject): GridCell[] {
  return object.place.kind === 'door'
    ? object.place.between.map(cellOf)
    : [cellOf(object.place.cell)];
}

/**
 * The departed NPC an object went with (R8 engine fixes), if it was carried off the board: it is
 * out of sight and reach from then on, wherever it was.
 */
export function departedCarrierOf(
  state: SessionState,
  objectId: string,
): CreatureRecord | undefined {
  const carrier = state.objects[objectId]?.carriedBy ?? null;
  if (carrier === null || state.creatures[carrier]) return undefined;
  return state.departed?.[carrier];
}

/** The container an object still lies in (ADR 0024, R3): until someone takes it out. */
export function containerOf(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): InteractiveObject | undefined {
  if (object.inside === undefined) return undefined;
  if ((state.objects[object.id]?.carriedBy ?? null) !== null) return undefined;
  return world.adventure.objects.find((candidate) => candidate.id === object.inside);
}

/**
 * Whether the party has yet to find the object: a secret it has not discovered conceals it, or the
 * container it lies in. Finding is knowledge only: a found object is as it was.
 */
export function objectConcealed(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): boolean {
  const hidden = (candidate: InteractiveObject) =>
    candidate.concealedBy !== undefined && !partyKnowsSecret(state, candidate.concealedBy);
  if (hidden(object)) return true;
  const container = containerOf(world, state, object);
  return container !== undefined && hidden(container);
}

/** The shut container an object lies in, if it lies in one: it is out of sight and reach. */
export function closedContainerOf(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): InteractiveObject | undefined {
  const container = containerOf(world, state, object);
  if (!container) return undefined;
  return objectBlocksPassage(state.objects[container.id]?.state ?? container.state)
    ? container
    : undefined;
}

/**
 * Why nobody can see or handle the object where it lies, if so: it has not been found, or it is in
 * a shut container. Opening the container is a separate action (ADR 0024, "Discovering is not
 * interacting").
 */
export function hiddenObjectProblem(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): string | undefined {
  const name = object.name.toLowerCase();
  const gone = departedCarrierOf(state, object.id);
  if (gone) return `The ${name} (${object.id}) went with ${gone.entityId}, who has left the scene.`;
  if (objectConcealed(world, state, object))
    return `The ${name} (${object.id}) has not been found.`;
  const container = closedContainerOf(world, state, object);
  if (container) {
    const shut = state.objects[container.id]?.state ?? container.state;
    return `The ${name} (${object.id}) is inside the ${container.name.toLowerCase()} (${container.id}), which is ${shut}: opening it is a separate action the player chooses.`;
  }
  return undefined;
}

/**
 * A door is visible once either side is revealed; a feature once its cell is. A concealed object is
 * invisible until the party discovers the secret hiding it, and an object in a container is seen
 * only while the container is found and open.
 */
export function isObjectVisibleToParty(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): boolean {
  if (hiddenObjectProblem(world, state, object) !== undefined) return false;
  return objectCells(object).some((cell) => cellRevealed(world, state, object.locationId, cell));
}

/** Region ids an object touches: both sides of a door, or the feature's cell. */
export function objectRegionIds(world: SessionWorld, object: InteractiveObject): string[] {
  const { map } = requireLocation(world, object.locationId);
  const ids = new Set<string>();
  for (const cell of objectCells(object)) {
    const id = map.regions[regionIndexAt(map, cell)]?.id;
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

/** Whether a grid cell lies in a revealed region of a location. */
export function isCellVisibleToParty(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cell: GridCell,
): boolean {
  return cellRevealed(world, state, locationId, cell);
}

/** Region ids a creature stands in. */
export function regionIdsOf(world: SessionWorld, creature: CreatureRecord): string[] {
  const { map } = requireLocation(world, creature.locationId);
  const ids = new Set<string>();
  for (const cell of creatureFootprint(world, creature)) {
    const id = map.regions[regionIndexAt(map, cell)]?.id;
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

/**
 * Distance in feet between two sets of cells on the grid: the fewest five-foot steps between their
 * nearest cells, diagonals counting five feet (SRD 5.2.1 grid rule). Walls are ignored: this is
 * reach and earshot, not a path.
 */
export function distanceFeet(a: readonly GridCell[], b: readonly GridCell[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const p of a) {
    for (const q of b) {
      best = Math.min(best, Math.max(Math.abs(p.col - q.col), Math.abs(p.row - q.row)));
    }
  }
  return best * 5;
}
