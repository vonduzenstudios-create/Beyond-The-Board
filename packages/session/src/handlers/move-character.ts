import { footprintCells } from '@btb/rules';
import {
  anchorCellAt,
  cellKey,
  findPath,
  isFloor,
  occupancyFor,
  positionForAnchor,
  type GridCell,
} from '@btb/spatial';
import {
  creatureFootprint,
  newlyRevealedRegionIds,
  partyKnownMap,
  regionIdsOf,
} from '../knowledge';
import { requireTemplate } from '../world';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

/**
 * Moves a character to a destination cell along the shortest valid path on the map the party
 * knows (SRD 5.2.1 grid movement). Outside encounters there is no movement budget; encounters
 * (Phase 7) will pass the creature's remaining speed as the limit.
 */
export const moveCharacter: CommandDefinition<'MoveCharacter'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players move their characters.',
  consequential: { actingCharacter: (command) => command.payload.characterId },
  handle: ({ world, state, issuer }, command) => {
    const { characterId, destination } = command.payload;
    const mover = state.creatures[characterId];
    if (!mover) return reject('unknown-target', `No character "${characterId}".`);
    if (issuer.kind !== 'player' || mover.controlledBy !== issuer.playerId) {
      return reject('not-authorized', 'You can only move characters you control.');
    }

    const template = requireTemplate(world, mover.templateId);
    const size = footprintCells(template.size);
    const known = partyKnownMap(world, state, mover.locationId);
    if (!isFloor(known, destination)) {
      return reject('not-visible', 'That space is not explored floor.');
    }

    const { impassable, noStopping } = occupancyFor(
      mover.entityId,
      mover.faction,
      Object.values(state.creatures)
        .filter((other) => other.locationId === mover.locationId)
        .map((other) => ({
          id: other.entityId,
          faction: other.faction,
          cells: creatureFootprint(world, other),
        })),
    );

    const start = anchorCellAt(mover.position, size);
    const path = findPath(known, start, destination, { footprint: size, impassable, noStopping });
    if (!path) {
      const blockedByCreature = [...impassable, ...noStopping].includes(cellKey(destination));
      return blockedByCreature
        ? reject('occupied', 'Another creature is in that space.')
        : reject('unreachable', 'There is no path to that space.');
    }
    if (path.cells.length === 0) return reject('no-change', 'The character is already there.');

    const to = positionForAnchor(destination, size, mover.position.y);
    const events: PendingEvent[] = [
      {
        type: 'CreatureMoved',
        payload: {
          entityId: mover.entityId,
          locationId: mover.locationId,
          from: mover.position,
          to,
          path: path.cells.map((cell) => ({ col: cell.col, row: cell.row })),
          distanceFeet: path.costFeet,
          fromRegions: regionIdsOf(world, mover),
          toRegions: regionIdsOf(world, { ...mover, position: to }),
        },
        audience: { kind: 'party' },
      },
    ];

    if (mover.faction === 'party') {
      const covered: GridCell[] = [];
      for (const anchor of [start, ...path.cells]) {
        for (let dr = 0; dr < size; dr += 1) {
          for (let dc = 0; dc < size; dc += 1)
            covered.push({ col: anchor.col + dc, row: anchor.row + dr });
        }
      }
      const regionIds = newlyRevealedRegionIds(world, state, mover.locationId, covered);
      if (regionIds.length > 0) {
        events.push({
          type: 'RegionsRevealed',
          payload: { locationId: mover.locationId, regionIds, holder: { kind: 'party' } },
          audience: { kind: 'party' },
        });
      }
    }
    return accept(...events);
  },
};
