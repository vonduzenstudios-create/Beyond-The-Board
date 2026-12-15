import { z } from 'zod';

/**
 * Authoring format for a location map. Each layout character is one five-foot cell: '#' is solid
 * rock (or the outside of the map) and any other character is the key of a region (a room or
 * corridor). Walls are placed automatically on every cell edge between rock and floor and between
 * two different regions; `openings` punch doorways (or secret doors) through those walls and
 * `walls` adds interior walls inside a region. Walls live on cell edges, not in cells.
 */
export const ROCK_CHAR = '#';

const CellTupleSchema = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);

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
  layout: z.array(z.string().min(1)).min(1),
  regions: z.record(z.string().length(1), MapRegionDefinitionSchema),
  edges: z.array(MapEdgeDefinitionSchema).default([]),
});

export type MapRegionDefinition = z.infer<typeof MapRegionDefinitionSchema>;
export type MapEdgeDefinition = z.infer<typeof MapEdgeDefinitionSchema>;
export type MapDefinition = z.infer<typeof MapDefinitionSchema>;
