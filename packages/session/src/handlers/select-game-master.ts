import { TERMS } from '@btb/core';
import { applyPending } from '../adjudication/consequences';
import { roomEntryEvents } from '../rooms';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

/** The campaign host chooses the GM. Everyone sees the choice. */
export const selectGameMaster: CommandDefinition<'SelectGameMaster'> = {
  issuers: { player: 'host' },
  // No character acts: refused while the GM is busy rather than queued (ADR 0016 section 1).
  consequential: { actingCharacter: () => undefined },
  notPermitted: `Only the host can choose the ${TERMS.gameMaster}.`,
  handle: ({ world, state }, command) => {
    const { gameMasterId } = command.payload;
    if (!world.content.gameMasters.has(gameMasterId)) {
      return reject('unknown-target', `Unknown ${TERMS.gameMaster} "${gameMasterId}".`);
    }
    if (state.gameMasterId === gameMasterId)
      return reject('no-change', 'That GM is already selected.');
    const events: PendingEvent[] = [
      {
        type: 'GameMasterSelected',
        payload: { gameMasterId, previousGameMasterId: state.gameMasterId },
        audience: { kind: 'everyone' },
      },
    ];
    // Play begins: the party hears where it stands, as on entering any significant room.
    if (state.gameMasterId === null) {
      for (const creature of Object.values(state.creatures)) {
        if (creature.faction !== 'party') continue;
        events.push(...roomEntryEvents(world, applyPending(state, events), creature.entityId, []));
      }
    }
    return accept(...events);
  },
};
