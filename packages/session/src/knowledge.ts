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

/**
 * The map as it is now: secret doors the party has discovered are open, and doors that are
 * closed or locked block movement and sight. Everything that moves or sees uses this map.
 */
export function currentMap(world: SessionWorld, state: SessionState, locationId: string): GridMap {
  const { map } = requireLocation(world, locationId);
  const discovered = new Set(knowledgeOf(state, 'party').discoveredSecrets);
  const open = world.adventure.secrets
    .filter(
      (secret) => secret.locationId === locationId && secret.between && discovered.has(secret.id),
    )
    .map((secret) => edgeOf(secret.between!));
  const closed = world.adventure.objects
    .filter(
      (object) =>
        object.locationId === locationId &&
        object.place.kind === 'door' &&
        objectBlocksPassage(state.objects[object.id]?.state ?? object.state),
    )
    .map((object) =>
      edgeOf((object.place as Extract<InteractiveObject['place'], { kind: 'door' }>).between),
    );
  return withEdgeChanges(map, open, closed);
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
    .filter((creature) => creature.faction === 'party' && creature.locationId === locationId)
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

/** A door is visible once either side is revealed; a feature once its cell is. */
export function isObjectVisibleToParty(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
): boolean {
  return objectCells(object).some((cell) => cellRevealed(world, state, object.locationId, cell));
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
