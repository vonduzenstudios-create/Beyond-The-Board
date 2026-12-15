import { canMoveThroughOccupant, type Disposition } from '@btb/rules';
import { cellKey, type CellKey, type GridCell } from './cells';

export interface Occupant {
  readonly id: string;
  readonly faction: 'party' | 'hostile' | 'neutral';
  readonly cells: readonly GridCell[];
}

export interface MoverOccupancy {
  /** Spaces the mover may not pass through. */
  readonly impassable: Set<CellKey>;
  /** Spaces the mover may pass through but not end in. */
  readonly noStopping: Set<CellKey>;
}

/**
 * Occupancy as seen by one mover, applying SRD 5.2.1 movement through other creatures. Used by
 * both the session (validation) and the client (preview) so they agree.
 */
export function occupancyFor(
  moverId: string,
  moverFaction: Occupant['faction'],
  occupants: readonly Occupant[],
): MoverOccupancy {
  const impassable = new Set<CellKey>();
  const noStopping = new Set<CellKey>();
  for (const other of occupants) {
    if (other.id === moverId) continue;
    const disposition: Disposition =
      other.faction === moverFaction
        ? 'ally'
        : other.faction === 'neutral' || moverFaction === 'neutral'
          ? 'neutral'
          : 'hostile';
    const target = canMoveThroughOccupant(disposition) ? noStopping : impassable;
    for (const cell of other.cells) target.add(cellKey(cell));
  }
  return { impassable, noStopping };
}
