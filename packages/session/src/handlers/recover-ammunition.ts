import { recoverable } from '../ammunition';
import { gearBusy } from '../gear';
import { isConscious } from '../vitality';
import { accept, reject, type CommandDefinition } from './types';

export const recoverAmmunition: CommandDefinition<'RecoverAmmunition'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the controller can recover ammunition.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (
      issuer.kind !== 'player' ||
      actor?.controlledBy !== issuer.playerId ||
      actor.faction !== 'party'
    )
      return reject('not-authorized', 'Choose your own character.');
    if (
      p.seq !== state.lastSeq ||
      gearBusy(state, actor) ||
      !isConscious(world, actor) ||
      actor.searchLocation !== actor.locationId
    )
      return reject('not-now', 'Search the battlefield when free after combat.');
    const { count, gear } = recoverable(world, actor);
    if (!count) return reject('not-now', 'No ammunition left to recover.');
    return accept({
      type: 'EquipmentChanged',
      audience: { kind: 'party' },
      payload: {
        characterId: actor.entityId,
        gear,
        endsSpell: false,
        searched: true,
        label:
          'Searches for 1 min and recovers ' +
          count +
          (count === 1 ? ' piece of ammunition' : ' pieces of ammunition'),
      },
    });
  },
};
