import { anchorCellAt, cellKey, positionForAnchor } from '@btb/spatial';
import { creatureFootprint } from './knowledge';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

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
    const retired = location?.definition.map.formerFloor;
    if (!retired || !location || creature.vanished) continue;
    const start = anchorCellAt(creature.position, 1);
    const key = Object.keys(retired).find((k) =>
      retired[k]?.some(([col, row]) => col === start.col && row === start.row),
    );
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
