import { z } from 'zod';

/**
 * Units and coordinates. See docs/ARCHITECTURE.md "Coordinates and scale".
 *
 * Authoritative positions are fixed-point integers: 120 position units per foot (a tenth of an
 * inch). Integers keep validation exact and replays deterministic; 120 divides evenly by 2, 3, 4,
 * 5, 6, 8, 10 and 12, so common fractions of a foot and inches are exact. Grid cells are derived
 * from positions; nothing in the model is tied to five-foot steps.
 *
 * Axes match the renderer: +Y is up; X and Z are horizontal. Grid columns run along +X and grid
 * rows along +Z.
 */
export const UNITS_PER_FOOT = 120;
export const FEET_PER_CELL = 5;
export const UNITS_PER_CELL = UNITS_PER_FOOT * FEET_PER_CELL;
export const METERS_PER_FOOT = 0.3048;
export const METERS_PER_UNIT = METERS_PER_FOOT / UNITS_PER_FOOT;
/** Full-scale meters in one five-foot cell (1.524 m). */
export const METERS_PER_CELL = METERS_PER_FOOT * FEET_PER_CELL;

export const PositionSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  z: z.number().int(),
  /** Degrees clockwise from map north. Presentation only. */
  heading: z.number().int().min(0).max(359).optional(),
});
/** A point in a location, in position units. y is elevation above the location's floor datum. */
export type Position = z.infer<typeof PositionSchema>;

export function feetToUnits(feet: number): number {
  const units = feet * UNITS_PER_FOOT;
  if (!Number.isInteger(units)) {
    throw new RangeError(`${feet} ft is not representable at ${UNITS_PER_FOOT} units per foot`);
  }
  return units;
}

export function unitsToFeet(units: number): number {
  return units / UNITS_PER_FOOT;
}

/** Converts position units to full-scale meters for presentation. */
export function unitsToMeters(units: number): number {
  return units * METERS_PER_UNIT;
}
