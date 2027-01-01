import { cellKey, type CellKey, type GridCell } from './cells';
import { ROCK_CHAR, type MapDefinition } from './map-definition';

/** Identifies the edge between two orthogonally adjacent cells: "col,row:e" or "col,row:s". */
export type EdgeKey = `${number},${number}:${'e' | 's'}`;

export const NO_REGION = -1;

export interface RegionInfo {
  readonly key: string;
  readonly id: string;
  readonly name: string;
  readonly secret: boolean;
}

/** Runtime map used for movement, visibility and rendering. Built from a definition or a view. */
export interface GridMap {
  /** First logical column. Array offsets are relative to this, including in the view. */
  readonly minCol: number;
  readonly width: number;
  readonly height: number;
  /** Region index per cell (row-major), or NO_REGION for rock and unknown cells. */
  readonly cellRegions: readonly number[];
  readonly regions: readonly RegionInfo[];
  /** Edges that block movement and sight. */
  readonly walls: ReadonlySet<EdgeKey>;
  /** Edges that are secret doors; they are also in `walls` until discovered. */
  readonly secretDoors: ReadonlySet<EdgeKey>;
  readonly difficultTerrain?: ReadonlySet<CellKey>;
  readonly halfCover?: ReadonlySet<CellKey>;
  readonly threeQuartersCover?: ReadonlySet<CellKey>;
}

export function edgeKey(a: GridCell, b: GridCell): EdgeKey {
  const dc = b.col - a.col;
  const dr = b.row - a.row;
  if (Math.abs(dc) + Math.abs(dr) !== 1) {
    throw new Error(`Cells ${cellKey(a)} and ${cellKey(b)} are not orthogonally adjacent`);
  }
  if (dc === 1) return `${a.col},${a.row}:e`;
  if (dc === -1) return `${b.col},${b.row}:e`;
  if (dr === 1) return `${a.col},${a.row}:s`;
  return `${b.col},${b.row}:s`;
}

/** The two cells on either side of an edge. */
export function edgeCells(key: EdgeKey): [GridCell, GridCell] {
  const [coords, side] = key.split(':') as [string, 'e' | 's'];
  const [col, row] = coords.split(',').map(Number) as [number, number];
  return side === 'e'
    ? [
        { col, row },
        { col: col + 1, row },
      ]
    : [
        { col, row },
        { col, row: row + 1 },
      ];
}

export function inBounds(
  map: Pick<GridMap, 'width' | 'height' | 'minCol'>,
  cell: GridCell,
): boolean {
  return (
    cell.col >= map.minCol &&
    cell.row >= 0 &&
    cell.col < map.minCol + map.width &&
    cell.row < map.height
  );
}

export function regionIndexAt(map: GridMap, cell: GridCell): number {
  if (!inBounds(map, cell)) return NO_REGION;
  return map.cellRegions[cell.row * map.width + cell.col - map.minCol] ?? NO_REGION;
}

export function isFloor(map: GridMap, cell: GridCell): boolean {
  return regionIndexAt(map, cell) !== NO_REGION;
}

export function isEdgeOpen(map: GridMap, a: GridCell, b: GridCell): boolean {
  return !map.walls.has(edgeKey(a, b));
}

/** Problems that make a definition unusable. Empty when the definition is valid. */
export function validateMapDefinition(definition: MapDefinition): string[] {
  const problems: string[] = [];
  const width = definition.layout[0]?.length ?? 0;
  if ((definition.minCol ?? 0) + width <= 0) problems.push('layout must include column zero');
  definition.layout.forEach((row, index) => {
    if (row.length !== width)
      problems.push(`layout row ${index} has ${row.length} cells, expected ${width}`);
    for (const ch of row) {
      if (ch !== ROCK_CHAR && !(ch in definition.regions)) {
        problems.push(`layout row ${index} uses undefined region key "${ch}"`);
      }
    }
  });
  const ids = new Set<string>();
  for (const region of Object.values(definition.regions)) {
    if (ids.has(region.id)) problems.push(`region id "${region.id}" is used twice`);
    ids.add(region.id);
  }
  const charAt = (col: number, row: number): string | undefined =>
    definition.layout[row]?.[col - (definition.minCol ?? 0)];
  for (const [label, cells] of [
    ['difficult terrain', definition.difficultTerrain],
    ['half cover', definition.halfCover],
    ['three-quarters cover', definition.threeQuartersCover],
  ] as const) {
    const terrain = new Set<CellKey>();
    for (const [col, row] of cells ?? []) {
      const id = cellKey({ col, row }),
        key = charAt(col, row);
      if (key === undefined || key === ROCK_CHAR || terrain.has(id))
        problems.push(`invalid or duplicate ${label} at ${id}`);
      terrain.add(id);
    }
  }
  const retired = new Set<string>();
  for (const [key, cells] of Object.entries(definition.formerFloor ?? {})) {
    if (!definition.regions[key]) problems.push(`unknown former region "${key}"`);
    for (const [col, row] of cells) {
      const id = cellKey({ col, row });
      if (charAt(col, row) !== ROCK_CHAR || retired.has(id))
        problems.push(`invalid former floor at ${id}`);
      retired.add(id);
    }
  }
  definition.edges.forEach((edge, index) => {
    const [[c1, r1], [c2, r2]] = edge.between;
    if (Math.abs(c1 - c2) + Math.abs(r1 - r2) !== 1) {
      problems.push(`edge ${index} joins cells that are not orthogonally adjacent`);
      return;
    }
    const a = charAt(c1, r1);
    const b = charAt(c2, r2);
    if (a === undefined || b === undefined) {
      problems.push(`edge ${index} is outside the layout`);
    } else if (a === ROCK_CHAR || b === ROCK_CHAR) {
      problems.push(`edge ${index} touches rock`);
    } else if (edge.kind !== 'wall' && a === b) {
      problems.push(`edge ${index} is a ${edge.kind} inside one region; use it between regions`);
    }
  });
  return problems;
}

/** Builds the authoritative map. Throws if the definition is invalid (validate content first). */
export function buildGridMap(definition: MapDefinition): GridMap {
  const problems = validateMapDefinition(definition);
  if (problems.length > 0) throw new Error(`Invalid map definition: ${problems.join('; ')}`);

  const minCol = definition.minCol ?? 0;
  const height = definition.layout.length;
  const width = definition.layout[0]?.length ?? 0;
  const keys = Object.keys(definition.regions).sort();
  const regions: RegionInfo[] = keys.map((key) => {
    const region = definition.regions[key];
    if (!region) throw new Error(`Missing region ${key}`);
    return { key, id: region.id, name: region.name, secret: region.secret };
  });
  const indexByKey = new Map(keys.map((key, index) => [key, index]));
  const cellRegions: number[] = [];
  for (const row of definition.layout) {
    for (const ch of row)
      cellRegions.push(ch === ROCK_CHAR ? NO_REGION : (indexByKey.get(ch) ?? NO_REGION));
  }

  const regionAt = (col: number, row: number): number =>
    col < minCol || row < 0 || col >= minCol + width || row >= height
      ? NO_REGION
      : (cellRegions[row * width + col - minCol] ?? NO_REGION);

  const overrides = new Map<EdgeKey, MapDefinition['edges'][number]['kind']>();
  for (const edge of definition.edges) {
    const [[c1, r1], [c2, r2]] = edge.between;
    overrides.set(edgeKey({ col: c1, row: r1 }, { col: c2, row: r2 }), edge.kind);
  }

  const walls = new Set<EdgeKey>();
  const secretDoors = new Set<EdgeKey>();
  // Visit every edge that touches the map, including its outer border.
  for (let row = -1; row < height; row += 1) {
    for (let col = minCol - 1; col < minCol + width; col += 1) {
      for (const [dc, dr, side] of [
        [1, 0, 'e'],
        [0, 1, 's'],
      ] as const) {
        const here = regionAt(col, row);
        const there = regionAt(col + dc, row + dr);
        if (here === NO_REGION && there === NO_REGION) continue;
        const key: EdgeKey = `${col},${row}:${side}`;
        const override = overrides.get(key);
        let blocked: boolean;
        if (here === NO_REGION || there === NO_REGION) blocked = true;
        else if (override === 'doorway') blocked = false;
        else if (override === 'secret-door') {
          blocked = true;
          secretDoors.add(key);
        } else if (override === 'wall') blocked = true;
        else blocked = here !== there;
        if (blocked) walls.add(key);
      }
    }
  }
  const halfCover = new Set(definition.halfCover?.map(([col, row]) => cellKey({ col, row })));
  const threeQuartersCover = new Set(
    definition.threeQuartersCover?.map(([col, row]) => cellKey({ col, row })),
  );
  const difficultTerrain = new Set(
    definition.difficultTerrain?.map(([col, row]) => cellKey({ col, row })),
  );
  return {
    minCol,
    width,
    height,
    cellRegions,
    regions,
    walls,
    secretDoors,
    ...(difficultTerrain.size ? { difficultTerrain } : {}),
    ...(halfCover.size ? { halfCover } : {}),
    ...(threeQuartersCover.size ? { threeQuartersCover } : {}),
  };
}

/**
 * The same map with some edges opened (discovered secret doors) and some closed (shut doors).
 * Returns the map itself when nothing changes, so callers can rebuild freely.
 */
export function withEdgeChanges(
  map: GridMap,
  open: readonly EdgeKey[],
  closed: readonly EdgeKey[],
): GridMap {
  if (open.length === 0 && closed.length === 0) return map;
  const walls = new Set(map.walls);
  for (const key of open) walls.delete(key);
  for (const key of closed) walls.add(key);
  return { ...map, walls };
}
