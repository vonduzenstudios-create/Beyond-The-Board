import { z } from 'zod';
import { ROCK_CHAR, CellTupleSchema } from './map-definition';
import { cellKey } from './cells';
import { NO_REGION, type EdgeKey, type GridMap, type RegionInfo } from './grid-map';
import { edgeTouchesRegions } from './visibility';

/**
 * What a client may know about a map: only revealed regions and the walls around them. Unknown
 * cells and rock look identical ('#'), so the shape of an undiscovered room never reaches a
 * client. Secret doors appear as ordinary walls.
 */
export const MapViewSchema = z.object({
  minCol: z.number().int().optional(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rows: z.array(z.string()),
  difficultTerrain: z.array(CellTupleSchema).optional(),
  halfCover: z.array(CellTupleSchema).optional(),
  threeQuartersCover: z.array(CellTupleSchema).optional(),
  regions: z.array(z.object({ key: z.string().length(1), id: z.string(), name: z.string() })),
  walls: z.array(z.string().regex(/^-?\d+,-?\d+:[es]$/)),
});
export type MapView = z.infer<typeof MapViewSchema>;

export function projectMap(map: GridMap, revealedRegions: ReadonlySet<number>): MapView {
  const rows: string[] = [];
  const difficultTerrain: [number, number][] = [];
  const halfCover: [number, number][] = [];
  const threeQuartersCover: [number, number][] = [];
  for (let row = 0; row < map.height; row += 1) {
    let line = '';
    for (let col = 0; col < map.width; col += 1) {
      const region = map.cellRegions[row * map.width + col] ?? NO_REGION;
      const info = revealedRegions.has(region) ? map.regions[region] : undefined;
      line += info ? info.key : ROCK_CHAR;
      // Scan visible floor in row order. Hidden entries cannot affect ordering or presence.
      if (info && map.difficultTerrain?.has(cellKey({ col: col + map.minCol, row })))
        difficultTerrain.push([col + map.minCol, row]);
      if (info && map.threeQuartersCover?.has(cellKey({ col: col + map.minCol, row })))
        threeQuartersCover.push([col + map.minCol, row]);
      if (info && map.halfCover?.has(cellKey({ col: col + map.minCol, row })))
        halfCover.push([col + map.minCol, row]);
    }
    rows.push(line);
  }
  const regions = map.regions
    .filter((_, index) => revealedRegions.has(index))
    .map(({ key, id, name }) => ({ key, id, name }));
  const walls = [...map.walls]
    .filter((key) => edgeTouchesRegions(map, key, revealedRegions))
    .sort();
  return {
    ...(map.minCol ? { minCol: map.minCol } : {}),
    width: map.width,
    height: map.height,
    rows,
    ...(difficultTerrain.length ? { difficultTerrain } : {}),
    ...(halfCover.length ? { halfCover } : {}),
    ...(threeQuartersCover.length ? { threeQuartersCover } : {}),
    regions,
    walls,
  };
}

/** Rebuilds a GridMap from a view so clients can run the same movement code as the session. */
export function gridMapFromView(view: MapView): GridMap {
  const regions: RegionInfo[] = view.regions.map((region) => ({ ...region, secret: false }));
  const indexByKey = new Map(regions.map((region, index) => [region.key, index]));
  const cellRegions: number[] = [];
  for (const row of view.rows) {
    for (const ch of row) cellRegions.push(indexByKey.get(ch) ?? NO_REGION);
  }
  return {
    minCol: view.minCol ?? 0,
    width: view.width,
    height: view.height,
    cellRegions,
    regions,
    walls: new Set(view.walls as EdgeKey[]),
    secretDoors: new Set(),
    ...(view.halfCover?.length
      ? { halfCover: new Set(view.halfCover.map(([col, row]) => cellKey({ col, row }))) }
      : {}),
    ...(view.threeQuartersCover?.length
      ? {
          threeQuartersCover: new Set(
            view.threeQuartersCover.map(([col, row]) => cellKey({ col, row })),
          ),
        }
      : {}),
    ...(view.difficultTerrain?.length
      ? {
          difficultTerrain: new Set(
            view.difficultTerrain.map(([col, row]) => cellKey({ col, row })),
          ),
        }
      : {}),
  };
}
