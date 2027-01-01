import { z } from 'zod';
import type { Provenance } from './provenance';

/** Creature sizes and the space each controls. Source: SRD 5.2.1, creature size table. */
export const CreatureSizeSchema = z.enum([
  'tiny',
  'small',
  'medium',
  'large',
  'huge',
  'gargantuan',
]);
export type CreatureSize = z.infer<typeof CreatureSizeSchema>;

const SPACE_FEET: Readonly<Record<CreatureSize, number>> = {
  tiny: 2.5,
  small: 5,
  medium: 5,
  large: 10,
  huge: 15,
  gargantuan: 20,
};

export const CREATURE_SIZE_PROVENANCE: Provenance = 'srd-5.2.1';

/** The size `steps` larger (never past Gargantuan), as Powerful Build counts for carrying. */
export function largerSize(size: CreatureSize, steps: number): CreatureSize {
  const sizes = CreatureSizeSchema.options;
  return sizes[Math.min(sizes.length - 1, sizes.indexOf(size) + steps)]!;
}

/** SRD 5.2.1 p. 190, Unarmed Strike. Shove (including Trip) and Grapple
 * use creature size, even when the grid footprints match. */
export function canManeuverAgainst(actor: CreatureSize, target: CreatureSize): boolean {
  const sizes = CreatureSizeSchema.options;
  return sizes.indexOf(target) <= sizes.indexOf(actor) + 1;
}

/** SRD 5.2.1 pp. 87 and 182. Compare size categories, not grid
 * footprints. Small and Medium both occupy a single square. */
export function grappleCostsExtra(
  grappler: CreatureSize,
  target: CreatureSize,
  fastWrestler: boolean,
): boolean {
  const sizes = CreatureSizeSchema.options;
  const difference = sizes.indexOf(grappler) - sizes.indexOf(target);
  return target !== 'tiny' && difference < 2 && !(fastWrestler && difference >= 0);
}

/** Width of the square space a creature controls, in feet. */
export function spaceFeet(size: CreatureSize): number {
  return SPACE_FEET[size];
}

/**
 * Side length of the creature's footprint in five-foot grid cells. Tiny creatures are treated as
 * occupying one cell; sharing a cell between several Tiny creatures is not implemented yet
 * (provenance: implementation, see RULES_COVERAGE.md).
 */
export function footprintCells(size: CreatureSize): number {
  return Math.max(1, Math.ceil(SPACE_FEET[size] / 5));
}
