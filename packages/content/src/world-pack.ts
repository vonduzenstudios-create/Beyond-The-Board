import { z } from 'zod';
import { ContentIdSchema } from '@btb/core';

/**
 * A world pack: the 3D presentation of one adventure location, kept with the private content and
 * served by the game host (ADR 0034). It only says how to draw what the session already decides:
 * the hall around the table, the map's scenes, and which meshes stand for which regions and
 * objects. It holds no rules, no state and no story. Without a pack the client draws the
 * procedural tavern and map as before.
 */
const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
const Vec2Schema = z.tuple([z.number(), z.number()]);
const FileSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*\.glb$/);

/** A camera pose in hall meters. */
const PoseSchema = z.object({ eye: Vec3Schema, target: Vec3Schema });

/** Static furniture in scene metres. A rounded box with zero extents is a disc. */
const WalkFixtureSchema = z.object({
  region: ContentIdSchema,
  center: Vec2Schema,
  halfSize: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
  radius: z.number().nonnegative().default(0),
});

export const WorldPackHallSchema = z.object({
  file: FileSchema,
  /** Nodes never drawn (the study's own felt, dice and so on). */
  hiddenNodes: z.array(z.string()).default([]),
  /** Nodes drawn over the portal, like the table's rim. */
  overlayNodes: z.array(z.string()).default([]),
  /** The Game Master's figure in the hall, if the pack has one, and the GMs it stands for. */
  gameMaster: z
    .object({ node: z.string(), stands: z.array(ContentIdSchema), seat: Vec3Schema })
    .optional(),
  /** The octagonal opening in the table that the map is seen through. */
  portal: z.object({
    /** Centre of the glass, hall meters. */
    center: Vec3Schema,
    /** Distance from the centre to the middle of a side, meters. */
    apothem: z.number().positive(),
    /** How far below the glass the map's ground lies, meters. */
    depth: z.number().nonnegative(),
    /** How much of the place the portal shows at first, meters across. */
    span: z.number().positive().default(45),
  }),
  /** Where the player stands on arriving, and where they sit. */
  arrival: PoseSchema,
  seat: PoseSchema,
});

export const WorldPackSceneSchema = z.object({
  id: ContentIdSchema,
  file: FileSchema,
  additionalFiles: z.array(FileSchema).optional(),
  /** Added to the scene's coordinates to reach the location's map frame (meters, x and z). */
  offset: Vec2Schema,
  /** Map regions drawn by this scene: it is shown while your character stands in one. */
  regions: z.array(ContentIdSchema).min(1),
  /** Presentation only. Never adds floor or opens an edge in the player's map. */
  walkFixtures: z.array(WalkFixtureSchema).optional(),
  /** Nodes drawn only once the given region is revealed to the player. */
  revealedWith: z.record(z.string(), ContentIdSchema).default({}),
  /** Nodes hidden at the table (ceilings, upper walls: a cutaway). */
  tableHidden: z.array(z.string()).default([]),
  /** Nodes shown only at the table (the cutaway's wall caps), hidden when walking. */
  walkHidden: z.array(z.string()).default([]),
  /** Nodes hidden while your character is in one of the regions (a roof over the room you are in). */
  hiddenWhileIn: z.record(z.string(), z.array(ContentIdSchema)).default({}),
  /** Smallest area fitted to the portal for this scene (meters); defaults to the portal's span. */
  span: z.number().positive().optional(),
  /** Background colour when walking in this scene (`#rrggbb`); none keeps the hall's. */
  sky: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});

/** How a door, hatch or window mesh moves when the session says it is open. */
export const WorldPackObjectSchema = z.object({
  scene: ContentIdSchema,
  nodes: z.array(z.string()).min(1),
  /** Pivot in scene coordinates (x, y, z) and axis of rotation. */
  pivot: Vec3Schema,
  axis: z.enum(['x', 'y', 'z']),
  /** Rotation when open, radians. */
  openAngle: z.number(),
});

export const WorldPackManifestSchema = z.object({
  version: z.literal(1),
  locationId: ContentIdSchema,
  hall: WorldPackHallSchema,
  scenes: z.array(WorldPackSceneSchema).min(1),
  objects: z.record(ContentIdSchema, WorldPackObjectSchema).default({}),
  /** Eye height on foot, meters. */
  eyeHeight: z.number().positive().default(1.6),
});
export type WorldPackManifest = z.infer<typeof WorldPackManifestSchema>;
export type WorldPackScene = z.infer<typeof WorldPackSceneSchema>;
export type WorldPackObject = z.infer<typeof WorldPackObjectSchema>;
