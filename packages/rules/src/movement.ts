import type { Provenance } from './provenance';

/**
 * Grid movement (SRD 5.2.1, combat on a grid): entering an adjacent square costs one square of
 * movement (5 feet), diagonals included; difficult terrain doubles it; diagonal movement can't
 * cross the corner of a wall or other space-filling terrain feature.
 *
 * Moving through creatures (SRD 5.2.1): you can move through an ally's space but not end there,
 * and you can't move through a hostile creature's space (size-difference exceptions are not
 * implemented yet).
 */
export const GRID_STEP_COST_FEET = 5;
export const DIFFICULT_TERRAIN_MULTIPLIER = 2;
export const GRID_MOVEMENT_PROVENANCE: Provenance = 'srd-5.2.1';

export type Disposition = 'ally' | 'hostile' | 'neutral';

/** Whether a mover may pass through a space occupied by a creature with this disposition. */
export function canMoveThroughOccupant(disposition: Disposition): boolean {
  return disposition === 'ally';
}
