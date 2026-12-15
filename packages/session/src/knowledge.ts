import { footprintCells } from '@btb/rules';
import {
  footprintAt,
  gridMapFromView,
  projectMap,
  regionsRevealedFrom,
  type GridCell,
  type GridMap,
  type MapView,
} from '@btb/spatial';
import type { CreatureRecord, SessionState } from './state';
import { requireLocation, requireTemplate, type SessionWorld } from './world';

/** Region indices the party has revealed in a location. */
export function revealedRegionIndices(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
): Set<number> {
  const { map } = requireLocation(world, locationId);
  const ids = new Set(state.partyKnowledge.revealedRegions[locationId] ?? []);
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
    requireLocation(world, locationId).map,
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

/** Region ids newly revealed by standing on any of `cells`, given what is already known. */
export function newlyRevealedRegionIds(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cells: readonly GridCell[],
): string[] {
  const { map } = requireLocation(world, locationId);
  const known = new Set(state.partyKnowledge.revealedRegions[locationId] ?? []);
  const ids: string[] = [];
  for (const index of regionsRevealedFrom(map, cells)) {
    const id = map.regions[index]?.id;
    if (id !== undefined && !known.has(id)) ids.push(id);
  }
  return ids.sort();
}

/** Whether the party can see a creature: party members always; others when in a revealed region. */
export function isCreatureVisibleToParty(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
): boolean {
  if (creature.faction === 'party') return true;
  const { map } = requireLocation(world, creature.locationId);
  const revealed = revealedRegionIndices(world, state, creature.locationId);
  return creatureFootprint(world, creature).some((cell) => {
    const index = map.cellRegions[cell.row * map.width + cell.col];
    return index !== undefined && revealed.has(index);
  });
}
