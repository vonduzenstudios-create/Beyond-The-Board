import { TERMS } from '@btb/core';
import { accept, reject, type CommandHandler } from './types';

/** The campaign host chooses the GM. Everyone sees the choice. */
export const selectGameMaster: CommandHandler<'SelectGameMaster'> = (
  { world, state, issuer },
  command,
) => {
  if (!issuer.isHost)
    return reject('not-authorized', `Only the host can choose the ${TERMS.gameMaster}.`);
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
};
