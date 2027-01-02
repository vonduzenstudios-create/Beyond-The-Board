import { hitDieHealing, type DiceRequest } from '@btb/rules';
import { diceOf, virtualDice } from '../combat-tools';
import { requireTemplate } from '../world';
import { expendedOf, withExpended } from '../resources';
import type { CreatureRecord } from '../state';
import { campFor, shortRecovery } from './rest';
import { accept, reject, type PendingEvent, type CommandDefinition } from './types';

/** Rest and initiative derive the offers from current state. Never accept
 * an amount from the client. One event transfers both balances without
 * spending an action or altering the casting allowance (SRD pp. 32, 66). */
export function exchangeSlot(
  actor: CreatureRecord,
  offers: {
    fontSlots?: readonly number[] | undefined;
    magicSlots?: readonly { level: number; gain: number }[] | undefined;
  },
  action: 'font-of-inspiration' | 'font-of-magic',
  level: number | undefined,
) {
  if (!level) return reject('not-now', 'Choose an available spell slot.');
  const magic = action === 'font-of-magic';
  const gain = magic
    ? offers.magicSlots?.find((s) => s.level === level)?.gain
    : offers.fontSlots?.includes(level)
      ? 1
      : 0;
  if (!gain)
    return reject(
      'not-now',
      magic
        ? 'Font of Magic needs an available slot and missing Sorcery Points.'
        : 'Font of Inspiration needs an available slot and a spent use.',
    );
  const slot = { kind: 'spell-slot', level } as const;
  const use = {
    kind: 'uses',
    resourceId: magic ? 'sorcery-points' : 'bardic-inspiration',
  } as const;
  const spent = withExpended(actor.expended, slot, expendedOf(actor.expended, slot) + 1);
  return accept({
    type: 'RecoveryChanged',
    audience: { kind: 'party' },
    payload: {
      characterId: actor.entityId,
      action,
      label: magic
        ? 'uses Font of Magic · spends a level ' +
          level +
          ' slot to regain ' +
          gain +
          (gain === 1 ? ' Sorcery Point' : ' Sorcery Points')
        : 'uses Font of Inspiration · spends a level ' +
          level +
          ' slot to restore one Bardic Inspiration',
      expended: withExpended(spent, use, expendedOf(spent, use) - gain),
    },
  });
}

// SRD 5.2.1 pp. 22, 25, 187. The table confirms the hour. Each die is a
// separate decision, with the server resolving the result before the next.
export const recover: CommandDefinition<'Recover'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the controlling player can rest.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const { characterId, action, die, manual } = p;
    const actor = state.creatures[characterId];
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    const camp = campFor(world, actor);
    const info = camp?.recovery;
    const deny = (reason: string) => reject('not-now', reason);
    if (!info || state.encounter || state.casting || state.attention || p.seq !== state.lastSeq)
      return deny('Check Rest again when conscious and free between fights.');
    const events: PendingEvent[] = [];
    const event: Extract<PendingEvent, { type: 'RecoveryChanged' }> = {
      type: 'RecoveryChanged',
      audience: { kind: 'party' },
      payload: { action, characterId, label: '' },
    };
    const out = event.payload;
    if (p.memorize) {
      const list = camp?.preparation;
      if (
        action !== 'done' ||
        info.short !== 'spending' ||
        !info.memorize ||
        list?.key !== 'wizard.prepared'
      )
        return deny('Study your spellbook when finishing Short Rest recovery.');
      const { from, to } = p.memorize;
      if (
        p.slots ||
        die !== undefined ||
        manual !== undefined ||
        !list.ids.includes(from) ||
        list.ids.includes(to) ||
        !list.choices.some((s) => s.id === to)
      )
        return reject(
          'out-of-bounds',
          'Replace one prepared Wizard spell with another from your spellbook.',
        );
      out.preparation = { key: list.key, ids: list.ids.map((id) => (id === from ? to : id)) };
      out.label = 'finishes Short Rest recovery · changes one prepared Wizard spell';
      return accept(event);
    }
    if (action === 'font-of-inspiration' || action === 'font-of-magic') {
      if (die !== undefined || manual !== undefined || p.slots?.length !== 1)
        return reject('out-of-bounds', 'Choose exactly one slot to exchange.');
      return exchangeSlot(actor, info, action, p.slots[0]);
    }
    if (action === 'arcane') {
      if (info.short !== 'spending' || !info.arcane || info.arcane.unavailable)
        return deny(
          info.arcane?.unavailable ?? 'Use Arcane Recovery when you finish a Short Rest.',
        );
      const slots = p.slots?.slice().sort((a, b) => a - b);
      if (
        die !== undefined ||
        manual !== undefined ||
        !slots?.length ||
        !info.arcane.options.some(
          (option) => option.length === slots.length && option.every((n, i) => n === slots[i]),
        )
      )
        return reject('out-of-bounds', 'Choose a listed combination of spent spell slots.');
      let expended = withExpended(
        actor.expended,
        { kind: 'uses', resourceId: 'arcane-recovery' },
        1,
      );
      for (const level of slots) {
        const key = { kind: 'spell-slot' as const, level };
        expended = withExpended(expended, key, expendedOf(expended, key) - 1);
      }
      out.expended = expended;
      out.label =
        'uses Arcane Recovery · restores ' +
        slots.map((n) => 'level ' + n).join(' + ') +
        (slots.length === 1 ? ' slot' : ' slots');
      return accept(event);
    }
    if (p.slots) return reject('out-of-bounds', 'Choose spell slots only for Arcane Recovery.');
    if (action === 'restore-sorcery') {
      const option = info.sorcery;
      if (info.short !== 'spending' || !option?.count || option.unavailable)
        return deny(
          option?.unavailable ?? 'Choose Sorcerous Restoration when finishing a Short Rest.',
        );
      if (die !== undefined || manual !== undefined)
        return reject('out-of-bounds', 'Sorcerous Restoration does not use Hit Dice.');
      const pool = { kind: 'uses' as const, resourceId: 'sorcery-points' };
      const restored = withExpended(
        actor.expended,
        pool,
        expendedOf(actor.expended, pool) - option.count,
      );
      out.expended = withExpended(
        restored,
        { kind: 'uses', resourceId: 'sorcerous-restoration' },
        1,
      );
      out.label =
        'uses Sorcerous Restoration · restores ' +
        option.count +
        ' Sorcery ' +
        (option.count === 1 ? 'Point' : 'Points');
      return accept(event);
    }
    if (action === 'cunning') {
      const rite = info.cunning;
      if (!rite?.count || rite.unavailable)
        return deny(rite?.unavailable ?? 'Use Magical Cunning between rests.');
      if (die !== undefined || manual !== undefined)
        return reject('out-of-bounds', 'Magical Cunning does not use Hit Dice.');
      const key = { kind: 'spell-slot' as const, level: rite.level };
      const restored = withExpended(
        actor.expended,
        key,
        expendedOf(actor.expended, key) - rite.count,
      );
      out.expended = withExpended(restored, { kind: 'uses', resourceId: 'magical-cunning' }, 1);
      out.label =
        'completes Magical Cunning · 1 minute · restores ' +
        rite.count +
        ' level ' +
        rite.level +
        ' Pact Magic ' +
        (rite.count === 1 ? 'slot' : 'slots');
      return accept(event);
    }
    if (action === 'begin') {
      if (actor.resting || info.short) return deny('Finish or cancel the current rest first.');
      out.label = 'begins a Short Rest · one uninterrupted hour';
    } else if (action === 'cancel' || action === 'finish') {
      if (info.short !== 'resting') return deny('Start a Short Rest first.');
      if (action === 'finish') {
        const r = shortRecovery(world, actor);
        out.expended = r.expended;
        out.label =
          'finishes a Short Rest' +
          (r.recovered.length ? ' · recovers ' + r.recovered.join(', ') : '');
      } else out.label = 'cancels the Short Rest';
    } else {
      if (info.short !== 'spending')
        return deny('Spend Hit Dice immediately after gaining Short Rest benefits.');
      if (action === 'done') out.label = 'finishes spending Hit Dice';
      else {
        if (!die || !info.dice.some((pool) => pool.die === die && pool.left > 0))
          return deny('Choose an unspent Hit Die.');
        if (!info.missing) return deny('Already at full HP.');
        if (manual !== undefined && manual > die)
          return reject('out-of-bounds', 'Enter a value between 1 and ' + die + '.');
        const request: DiceRequest = {
          purpose: 'healing',
          terms: [{ count: 1, sides: die }],
          modifiers: [{ label: 'Constitution', value: info.constitution, provenance: 'srd-5.2.1' }],
        };
        const raw =
          manual === undefined
            ? virtualDice(state, request, events)
            : [{ sides: die, value: manual }];
        const { natural: roll, ...dice } = diceOf(
          request,
          raw,
          manual === undefined ? 'virtual' : 'manual',
          'player',
        );
        out.dice = dice;
        const healed = hitDieHealing(roll, info.constitution, info.missing);
        out.expended = withExpended(actor.expended, { kind: 'hit-points' }, info.missing - healed);
        out.die = die;
        out.roll = roll;
        out.label =
          'spends 1d' +
          die +
          ' · ' +
          roll +
          (manual ? ' (own die)' : '') +
          ' · Constitution ' +
          (info.constitution >= 0 ? '+' : '') +
          info.constitution +
          ' · restores ' +
          healed +
          ' HP';
      }
    }
    return accept(...events, event);
  },
};

// SRD 5.2.1 p. 181. The host records hazards resolved at the table or
// corrects the current level. Level six is death, not just zero HP.
export const setExhaustion: CommandDefinition<'SetExhaustion'> = {
  issuers: { player: 'host' },
  notPermitted: 'Only the host records Exhaustion.',
  handle: ({ world, state }, { payload: p }) => {
    const { characterId, level } = p;
    const actor = state.creatures[characterId];
    if (!actor?.controlledBy || !requireTemplate(world, actor.templateId).character)
      return reject('unknown-target', 'Choose a player character.');
    if (p.seq !== state.lastSeq || state.encounter || state.casting || state.attention)
      return reject('not-now', 'Record Exhaustion between fights when the table is free.');
    if ((actor.exhaustion ?? 0) === level)
      return reject('no-change', 'That level is already recorded.');
    if (level === 6 && !p.confirmDeath)
      return reject('not-now', 'Level 6 causes death. Confirm first.');
    return accept({
      type: 'RecoveryChanged',
      audience: { kind: 'party' },
      payload: {
        characterId,
        action: 'exhaustion',
        level,
        label:
          'Exhaustion ' +
          (actor.exhaustion ?? 0) +
          ' → ' +
          level +
          (level === 6
            ? ' · dead'
            : level
              ? ' · −' + level * 2 + ' on D20 Tests · Speed −' + level * 5 + ' ft'
              : ' · no penalty'),
      },
    });
  },
};
