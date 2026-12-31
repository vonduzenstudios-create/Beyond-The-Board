import type { Provenance } from './provenance';
import { CreatureSizeSchema, type CreatureSize } from './sizes';

/**
 * Grid movement (SRD 5.2.1, combat on a grid): entering an adjacent square costs one square of
 * movement (5 feet), diagonals included; difficult terrain doubles it; diagonal movement can't
 * cross the corner of a wall or other space-filling terrain feature.
 *
 * Moving through creatures (SRD 5.2.1): you can move through an ally's space but not end there,
 * and a non-ally normally blocks movement. Halfling Nimbleness is checked separately
 * for combat routes. General size exceptions are still pending.
 */
export const GRID_STEP_COST_FEET = 5;
export const DIFFICULT_TERRAIN_MULTIPLIER = 2;
export const GRID_MOVEMENT_PROVENANCE: Provenance = 'srd-5.2.1';

/**
 * Who counts as an ally when moving around creatures: the SRD does not say. This project counts an
 * NPC going with a party character (an escort, ADR 0024 R6, always willing, unrestrained and
 * conscious while it lasts) as the party's ally, so either may pass the other (SRD 5.2.1 p. 14).
 */
export const ESCORT_ALLY_PROVENANCE: Provenance = 'implementation';

export type Disposition = 'ally' | 'hostile' | 'neutral';

/** SRD 5.2.1 pp. 14 and 86. Never permits a stop on the occupied square. */
export function nimblePassage(mover: CreatureSize, other: CreatureSize): boolean {
  const sizes = CreatureSizeSchema.options;
  return sizes.indexOf(other) > sizes.indexOf(mover);
}

/** SRD 5.2.1 p. 14. Only for crossing a square during voluntary combat movement.
 * Friendly passage and the ban on stopping are handled by the occupancy grid. */
export function sizeAllowsPassage(mover: CreatureSize, other: CreatureSize): boolean {
  const sizes = CreatureSizeSchema.options;
  return other === 'tiny' || Math.abs(sizes.indexOf(mover) - sizes.indexOf(other)) >= 2;
}

/** Whether a mover may pass through a space occupied by a creature with this disposition. */
export function canMoveThroughOccupant(disposition: Disposition): boolean {
  return disposition === 'ally';
}
