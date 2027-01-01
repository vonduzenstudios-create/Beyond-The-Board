import { ContentIdSchema } from '@btb/core';
import { MapDefinitionSchema, type MapDefinition } from '@btb/spatial';
import { z } from 'zod';
import { LocationSchema, type Adventure, type LocationDefinition } from './adventure';
import type { ModuleFile, ModuleProblem } from './module';

const Layer = z.strictObject({
  regions: MapDefinitionSchema.shape.regions,
  edges: MapDefinitionSchema.shape.edges,
  difficultTerrain: MapDefinitionSchema.shape.difficultTerrain,
  halfCover: MapDefinitionSchema.shape.halfCover,
  threeQuartersCover: MapDefinitionSchema.shape.threeQuartersCover,
  stairs: LocationSchema.shape.stairs,
  patches: z.array(
    z.strictObject({
      col: z.number().int(),
      row: z.number().int().nonnegative(),
      rows: z.array(z.string().min(1)).min(1),
    }),
  ),
});
const Plan = z.strictObject({
  source: ContentIdSchema,
  id: ContentIdSchema,
  name: LocationSchema.shape.name,
  surfaceKeys: z.string().min(1),
  surface: Layer,
  lower: Layer,
});

type Cell = readonly [number, number];
function keyAt(map: MapDefinition, [col, row]: Cell) {
  return map.layout[row]?.[col - (map.minCol ?? 0)] ?? '#';
}

/** Reuse the source floor, region names and authored openings. A patch
 * may fill unused space on this board, never replace existing floor. */
function layer(
  base: MapDefinition,
  keep: (k: string) => boolean,
  overlay: z.infer<typeof Layer>,
): MapDefinition {
  const { minCol } = base;
  const regions = Object.fromEntries(Object.entries(base.regions).filter(([k]) => keep(k)));
  for (const [key, region] of Object.entries(overlay.regions)) {
    if (key === '#' || regions[key]) throw Error('A new connector must use an unused region key.');
    regions[key] = region;
  }
  const layout = base.layout.map((line) => [...line].map((k) => (keep(k) ? k : '#')).join(''));
  for (const patch of overlay.patches)
    for (const [dy, strip] of patch.rows.entries()) {
      const row = patch.row + dy,
        start = patch.col - (minCol ?? 0),
        line = layout[row];
      if (
        !line ||
        start < 0 ||
        start + strip.length > line.length ||
        /[^#]/.test(line.slice(start, start + strip.length))
      )
        throw Error('A map patch must fit entirely in unused space.');
      layout[row] = line.slice(0, start) + strip + line.slice(start + strip.length);
    }
  const retired = Object.entries(base.formerFloor ?? {}).filter(([key]) => keep(key));
  const difficultTerrain = [...(overlay.difficultTerrain ?? [])];
  for (const cell of base.difficultTerrain ?? []) {
    const key = keyAt(base, cell);
    if (key === '#') throw Error('Difficult terrain must be on floor.');
    if (keep(key)) difficultTerrain.push(cell);
  }
  const halfCover = [...(overlay.halfCover ?? [])];
  for (const cell of base.halfCover ?? []) {
    const key = keyAt(base, cell);
    if (key === '#') throw Error('Half Cover must be on floor.');
    if (keep(key)) halfCover.push(cell);
  }
  const threeQuartersCover = [...(overlay.threeQuartersCover ?? [])];
  for (const cell of base.threeQuartersCover ?? []) {
    const key = keyAt(base, cell);
    if (key === '#') throw Error('Three-Quarters Cover must be on floor.');
    if (keep(key)) threeQuartersCover.push(cell);
  }
  const map: MapDefinition = {
    minCol,
    layout,
    regions,
    edges: [],
    ...(difficultTerrain.length ? { difficultTerrain } : {}),
    ...(halfCover.length ? { halfCover } : {}),
    ...(threeQuartersCover.length ? { threeQuartersCover } : {}),
    ...(retired.length ? { formerFloor: Object.fromEntries(retired) } : {}),
  };
  map.edges = base.edges.filter(
    (e) =>
      e.between.some((c) => keep(keyAt(base, c))) &&
      e.between.every((c) => keep(keyAt(base, c)) || !!overlay.regions[keyAt(map, c)]),
  );
  map.edges.push(...overlay.edges);
  return map;
}

/** Remap only explicit location/region pairs, including conditions on a room.
 * The assembled adventure is a fresh validated copy. Never edit input files. */
function moveRegionReferences(node: unknown, source: string, lower: string, moved: Set<string>) {
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (
    record.locationId === source &&
    typeof record.regionId === 'string' &&
    moved.has(record.regionId)
  )
    record.locationId = lower;
  for (const child of Object.values(record)) moveRegionReferences(child, source, lower, moved);
}

/** Apply a geometry-only plan before the usual cross-reference and floor checks.
 * Existing placements bind to the original grid, never to newly exposed streets. */
export function separateFloors(adventure: Adventure, file: ModuleFile, problems: ModuleProblem[]) {
  const parsed = Plan.safeParse(file.data);
  if (!parsed.success) {
    for (const issue of parsed.error.issues)
      problems.push({ path: file.path, message: issue.path.join('.') + ' ' + issue.message });
    return;
  }
  const { source, id, name, surfaceKeys, surface, lower } = parsed.data;
  const place = adventure.locations.find((l) => l.id === source);
  if (
    !place ||
    adventure.locations.some((l) => l.id === id) ||
    [...surfaceKeys].some((k) => !place.map.regions[k])
  ) {
    problems.push({
      path: file.path,
      message: 'A floor split needs a source map, its surface keys and an unused destination id.',
    });
    return;
  }
  const original = place.map;
  const above = (key: string) => surfaceKeys.includes(key),
    below = (key: string) => key !== '#' && !above(key);
  const moved = new Set(
    Object.entries(original.regions)
      .filter(([key]) => below(key))
      .map(([, r]) => r.id),
  );
  let next: LocationDefinition;
  try {
    next = {
      id,
      name,
      splitFrom: source,
      worldPackId: place.worldPackId ?? source,
      map: layer(original, below, lower),
      stairs: lower.stairs,
    };
    while (next.map.layout.length > 1 && /^#+$/.test(next.map.layout.at(-1)!))
      next.map.layout.pop();
    place.map = layer(original, above, surface);
  } catch (error) {
    problems.push({ path: file.path, message: String(error) });
    return;
  }
  place.stairs = surface.stairs;
  adventure.locations.push(next);
  for (const p of adventure.placements)
    if (p.locationId === source && below(keyAt(original, p.cell))) p.locationId = id;
  for (const encounter of adventure.encounters)
    if (
      encounter.locationId === source &&
      adventure.placements.some((p) => p.locationId === id && encounter.foes.includes(p.entityId))
    )
      encounter.locationId = id;
  for (const o of adventure.objects) {
    if (o.locationId !== source) continue;
    const localGate = surface.stairs?.some((s) => s.doorId === o.id && !s.gateEdge);
    const farGate = lower.stairs?.some((s) => s.doorId === o.id && !s.gateEdge);
    if (
      farGate ||
      (!localGate &&
        below(keyAt(original, o.place.kind === 'door' ? o.place.between[0] : o.place.cell)))
    )
      o.locationId = id;
  }
  for (const secret of adventure.secrets) {
    if (secret.locationId !== source) continue;
    const owner = adventure.objects.find(
      (o) => o.id === secret.foundOn || o.concealedBy === secret.id,
    );
    if (owner ? owner.locationId === id : secret.discoverableFrom.some((r) => moved.has(r)))
      secret.locationId = id;
    const gate =
      owner &&
      (secret.locationId === id ? lower : surface).stairs?.find(
        (s) => s.doorId === owner.id && !s.gateEdge,
      );
    if (gate) {
      secret.discoverableFrom = [gate.from];
      if (!secret.revealsRegions.includes(gate.via)) secret.revealsRegions.push(gate.via);
    }
  }
  moveRegionReferences(adventure, source, id, moved);
}
