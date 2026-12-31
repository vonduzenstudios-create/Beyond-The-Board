import {
  canMoveThroughOccupant,
  sizeAllowsPassage,
  nimblePassage,
  type CreatureSize,
  type Disposition,
} from '@btb/rules';
import type { GridMap } from './grid-map';
import { cellKey, type CellKey, type GridCell } from './cells';

export interface Occupant {
  readonly id: string;
  readonly faction: 'party' | 'hostile' | 'neutral';
  /**
   * The party character this creature goes with (an escort, ADR 0024 R6). An escort under way is
   * always willing, unrestrained and conscious: the session ends it the moment it is not.
   */
  readonly escortedBy?: string;
  readonly cells: readonly GridCell[];
  readonly size?: CreatureSize;
  readonly incapacitated?: boolean;
}

export interface MoverOccupancy {
  /** Spaces the mover may not pass through. */
  readonly impassable: Set<CellKey>;
  /** Spaces the mover may pass through but not end in. */
  readonly noStopping: Set<CellKey>;
  /** Additional difficult squares for this mover alone. */
  readonly difficult?: ReadonlySet<CellKey>;
}

/**
 * The side a creature moves with. An NPC that goes with a party character travels with the party:
 * it is the party's ally for moving around creatures (SRD 5.2.1 p. 14), with provenance
 * `implementation` for who counts as an ally (`ESCORT_ALLY_PROVENANCE`). Everyone else keeps its
 * faction, so a neutral NPC nobody leads still blocks the way, as does a restrained one (an escort
 * ends when its NPC is restrained).
 */
function sideOf(occupant: Pick<Occupant, 'faction' | 'escortedBy'>): Occupant['faction'] {
  return occupant.escortedBy !== undefined ? 'party' : occupant.faction;
}

/**
 * A creature as an occupant for movement. Session records and client views both carry these
 * fields (`CreatureView` shows `escortedBy` to everyone, disguised or not), so the session's
 * validation and the client's preview build the same occupants and agree.
 */
export function occupantOf(
  creature: {
    readonly entityId: string;
    readonly faction: Occupant['faction'];
    readonly escortedBy?: string | undefined;
  },
  cells: readonly GridCell[],
  size?: CreatureSize,
  incapacitated = false,
): Occupant {
  return {
    id: creature.entityId,
    ...(incapacitated ? { incapacitated } : {}),
    ...(size ? { size } : {}),
    faction: creature.faction,
    ...(creature.escortedBy !== undefined ? { escortedBy: creature.escortedBy } : {}),
    cells,
  };
}

/**
 * Occupancy as seen by one mover, applying SRD 5.2.1 movement through other creatures. Used by
 * both the session (validation) and the client (preview) so they agree.
 */
export function occupancyFor(
  mover: Pick<Occupant, 'id' | 'faction' | 'escortedBy' | 'size'>,
  occupants: readonly Occupant[],
  nimble = false,
): MoverOccupancy {
  const impassable = new Set<CellKey>();
  const noStopping = new Set<CellKey>();
  const moverSide = sideOf(mover);
  const difficult = new Set<CellKey>();
  for (const other of occupants) {
    if (other.id === mover.id) continue;
    const otherSide = sideOf(other);
    const disposition: Disposition =
      otherSide === moverSide
        ? 'ally'
        : otherSide === 'neutral' || moverSide === 'neutral'
          ? 'neutral'
          : 'hostile';
    const ally = canMoveThroughOccupant(disposition);
    const pass =
      ally ||
      other.incapacitated ||
      (mover.size &&
        other.size &&
        (sizeAllowsPassage(mover.size, other.size) ||
          (nimble && nimblePassage(mover.size, other.size))));
    const target = pass ? noStopping : impassable;
    for (const cell of other.cells) {
      const key = cellKey(cell);
      target.add(key);
      if (pass && !ally && mover.size && other.size && other.size !== 'tiny') difficult.add(key);
    }
  }
  return { impassable, noStopping, ...(difficult.size ? { difficult } : {}) };
}

/** A temporary cost layer for a single path. Preserve the public board
 * and avoid charging twice for a creature on existing difficult terrain. */
export function withOccupiedTerrain(map: GridMap, occupancy: MoverOccupancy): GridMap {
  if (!occupancy.difficult) return map;
  const difficultTerrain = new Set(map.difficultTerrain);
  for (const key of occupancy.difficult) difficultTerrain.add(key);
  return { ...map, difficultTerrain };
}
