import { z } from 'zod';

/**
 * Authoring format for a location map. Each layout character is one five-foot cell: '#' is solid
 * rock (or the outside of the map) and any other character is the key of a region (a room or
 * corridor). Walls are placed automatically on every cell edge between rock and floor and between
 * two different regions; `openings` punch doorways (or secret doors) through those walls and
 * `walls` adds interior walls inside a region. Walls live on cell edges, not in cells.
 */
export const ROCK_CHAR = '#';

export const CellTupleSchema = z.tuple([z.number().int(), z.number().int().nonnegative()]);

export const MapRegionDefinitionSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  /** Secret regions are never revealed by walking past them; they need a discovery. */
  secret: z.boolean().default(false),
});

export const MapEdgeDefinitionSchema = z.object({
  between: z.tuple([CellTupleSchema, CellTupleSchema]),
  kind: z.enum(['doorway', 'secret-door', 'wall']),
});

export const MapDefinitionSchema = z.object({
  /** Column of the first character. Grow west without moving saved positions. */
  minCol: z.number().int().nonpositive().optional(),
  /** Floor squares that require extra movement during combat. */
  difficultTerrain: z.array(CellTupleSchema).optional(),
  /** An intervening low obstacle. Neither solid nor difficult unless separately marked. */
  halfCover: z.array(CellTupleSchema).optional(),
  /** Stronger cover uses the same open-cell convention. */
  threeQuartersCover: z.array(CellTupleSchema).optional(),
  /** Retired cells by former region key, solely for restoring old saves. */
  formerFloor: z.record(z.string().length(1), z.array(CellTupleSchema)).optional(),
  layout: z.array(z.string().min(1)).min(1),
  regions: z.record(z.string().length(1), MapRegionDefinitionSchema),
  edges: z.array(MapEdgeDefinitionSchema).default([]),
});

export type MapRegionDefinition = z.infer<typeof MapRegionDefinitionSchema>;
export type MapEdgeDefinition = z.infer<typeof MapEdgeDefinitionSchema>;
export type MapDefinition = z.infer<typeof MapDefinitionSchema>;
