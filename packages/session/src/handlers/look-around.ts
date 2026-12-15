import { describeRoom, observerOf, primaryRegionOf, roomDescribedEvent } from '../rooms';
import { accept, reject, type CommandDefinition } from './types';

/**
 * "What do I see in here?" is a question for the GM about the obvious, not an action: the engine
 * describes the room as the party sees it now, from authored text and current state. Free (no
 * attention, no queue, no roll, no model call). Hidden details stay for deliberate investigation.
 */
export const lookAround: CommandDefinition<'LookAround'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players look around.',
  handle: ({ world, state, issuer }, command) => {
    const { characterId } = command.payload;
    const character = state.creatures[characterId];
    if (!character) return reject('unknown-target', `No character "${characterId}".`);
    if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
      return reject('not-authorized', 'You can only look through your own characters’ eyes.');
    }
    const regionId = primaryRegionOf(world, state, characterId);
    if (!regionId) return reject('not-visible', 'There is nothing to see here.');
    const description = describeRoom(
      world,
      state,
      character.locationId,
      regionId,
      'requested',
      undefined,
      observerOf(world, state, characterId),
    );
    if (!description) return reject('not-visible', 'There is nothing to see here.');
    return accept(
      roomDescribedEvent(world, character.locationId, regionId, 'requested', description),
    );
  },
};
