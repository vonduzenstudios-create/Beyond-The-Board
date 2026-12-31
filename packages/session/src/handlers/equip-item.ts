import { changeCost, gearBusy, gearOf, gearProblems } from '../gear';
import { isConscious } from '../vitality';
import { accept, reject, type CommandDefinition } from './types';

export const equipItem: CommandDefinition<'EquipItem'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only a character’s player can change their equipment.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (
      issuer.kind !== 'player' ||
      actor?.controlledBy !== issuer.playerId ||
      actor.faction !== 'party'
    )
      return reject('not-authorized', 'Choose your own character.');
    if (state.lastSeq !== p.seq || gearBusy(state, actor) || !isConscious(world, actor))
      return reject('not-now', 'Check equipment again when free between fights.');
    const carried = gearOf(world, actor);
    const entry = carried.find((e) => e.instanceId === p.item.instanceId);
    if (!entry) return reject('unknown-target', 'Choose an item you carry.');
    const cost = changeCost(world, entry);
    if (!cost) return reject('not-now', 'Choose one suit of armor or a shield.');
    if (p.equipped === entry.equipped)
      return reject('no-change', 'That equipment is already in place.');
    const gear = carried.map((e) => (e === entry ? { ...entry, equipped: p.equipped } : e));
    const problems = gearProblems(world, { ...actor, gear });
    if (problems.length)
      return reject('not-now', 'Stow the current armor or shield of that type first.');
    const item = world.content.items.get(entry.item)!;
    const endsSpell = !!actor.mageArmor && item.kind === 'armor' && p.equipped;
    return accept({
      type: 'EquipmentChanged',
      audience: { kind: 'party' },
      payload: {
        characterId: actor.entityId,
        gear,
        endsSpell,
        label:
          (p.equipped ? 'Dons ' : 'Stows ') +
          item.name +
          ' · ' +
          cost +
          (endsSpell ? ' · Mage Armor ends' : ''),
      },
    });
  },
};
