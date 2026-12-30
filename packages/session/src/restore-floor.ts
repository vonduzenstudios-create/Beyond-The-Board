import {
  anchorCellAt,
  cellKey,
  positionForAnchor,
  type MapDefinition,
  type GridCell,
} from '@btb/spatial';
import { creatureFootprint } from './knowledge';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

export function formerRegion(map: MapDefinition, cell: GridCell) {
  const retired = map.formerFloor;
  return (
    retired &&
    Object.keys(retired).find((key) =>
      retired[key]?.some(([col, row]) => col === cell.col && row === cell.row),
    )
  );
}

/**
 * Old snapshots or journal moves can end on furniture that used to be floor.
 * Only explicitly retired cells qualify. Find the nearest free square in the
 * same authored region. All other invalid positions still fail invariants.
 */
export function restoreFloor(world: SessionWorld, state: SessionState): SessionState {
  const creatures = Object.values(state.creatures);
  let result = state;
  for (const creature of creatures) {
    const location = world.locations.get(creature.locationId);
    if (!location?.definition.map.formerFloor || creature.vanished) continue;
    const start = anchorCellAt(creature.position, 1);
    const key = formerRegion(location.definition.map, start);
    if (
      !key ||
      !world.content.creatures.has(creature.templateId) ||
      creatureFootprint(world, creature).length !== 1
    )
      continue;
    const occupied = new Set(
      Object.values(result.creatures)
        .filter(
          (c) => c.locationId === creature.locationId && world.content.creatures.has(c.templateId),
        )
        .flatMap((c) => creatureFootprint(world, c).map(cellKey)),
    );
    const { map } = location;
    let best = Infinity;
    let position = creature.position;
    location.definition.map.layout.forEach((line, row) => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] !== key) continue;
        const col = i + map.minCol;
        const distance = (col - start.col) ** 2 + (row - start.row) ** 2;
        if (distance >= best || occupied.has(cellKey({ col, row }))) continue;
        best = distance;
        position = positionForAnchor({ col, row }, 1, creature.position.y);
      }
    });
    if (best !== Infinity)
      result = {
        ...result,
        creatures: { ...result.creatures, [creature.entityId]: { ...creature, position } },
      };
  }
  return result;
}
