import { TERMS } from '@btb/core';
import { accept, reject, type CommandDefinition } from './types';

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
    return accept({
      type: 'GameMasterSelected',
      payload: { gameMasterId, previousGameMasterId: state.gameMasterId },
      audience: { kind: 'everyone' },
    });
  },
};
