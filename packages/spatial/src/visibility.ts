import type { GridCell } from './cells';
import {
  edgeCells,
  edgeKey,
  NO_REGION,
  regionIndexAt,
  type EdgeKey,
  type GridMap,
} from './grid-map';

/**
 * Region-level visibility, provisional until line of sight lands (Phase 7). A party knows the
 * regions it has stood in plus every region joined to one of those by an open edge (you can see
 * through an open doorway). Secret regions are never revealed this way; they need a discovery.
 * Provenance: implementation.
 */
export function regionsRevealedFrom(map: GridMap, occupied: readonly GridCell[]): Set<number> {
  const standing = new Set<number>();
  for (const cell of occupied) {
    const region = regionIndexAt(map, cell);
    if (region !== NO_REGION) standing.add(region);
  }
  const revealed = new Set(standing);
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      const here: GridCell = { col, row };
      const hereRegion = regionIndexAt(map, here);
      if (!standing.has(hereRegion)) continue;
      // Looking east and south from every cell covers every interior edge once per direction.
      for (const there of [
        { col: col + 1, row },
        { col, row: row + 1 },
        { col: col - 1, row },
        { col, row: row - 1 },
      ]) {
        const thereRegion = regionIndexAt(map, there);
        if (thereRegion === NO_REGION || thereRegion === hereRegion) continue;
        if (map.regions[thereRegion]?.secret) continue;
        if (!map.walls.has(edgeKey(here, there))) revealed.add(thereRegion);
      }
    }
  }
  return revealed;
}

/** Whether either cell beside the edge lies in one of the given regions. */
export function edgeTouchesRegions(
  map: GridMap,
  key: EdgeKey,
  regions: ReadonlySet<number>,
): boolean {
  return edgeCells(key).some((cell) => regions.has(regionIndexAt(map, cell)));
}
