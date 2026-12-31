import { appearance } from './familiar';
import { shortRecovery } from './rest';
import { startingCarriedEntries } from '@btb/content';
import type { ExtendedBook, ExtendedChoice, CombatSpell } from '@btb/protocol';
import { combatLoadout } from '../combat-magic';
import { clearPath } from '../combat';
import { virtualDice } from '../combat-tools';
import { isCreatureVisibleToParty } from '../knowledge';
import { isConscious } from '../vitality';
import { resourceLimitsOf, expendedOf, withExpended } from '../resources';
import { requireTemplate, type SessionWorld } from '../world';
import { equippedTemplate } from '../gear';
import type { SessionState, CreatureRecord } from '../state';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

/** SRD 5.2.1 pp.105, 148, 154. The table confirms an uninterrupted interval
 * between fights. No event advances the world or bypasses a scripted interaction. */
export function extendedBook(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
): ExtendedBook | undefined {
  if (!actor.controlledBy || state.encounter) return;
  const { spells: prepared, bookRitual } = combatLoadout(world, actor);
  const options = prepared.map(({ option }) => option);
  if (bookRitual) options.push(bookRitual);
  const spells = options.flatMap((option): CombatSpell[] => {
    if (option.kind !== 'lengthy') return [];
    if (!isConscious(world, actor))
      return [{ ...option, unavailable: 'An unconscious character cannot cast.' }];
    if (option.id === 'prayer-of-healing') {
      const targets = Object.values(state.creatures)
        .filter(
          (c) =>
            c.faction === 'party' &&
            c.exhaustion !== 6 &&
            c.survival?.status !== 'dead' &&
            c.locationId === actor.locationId &&
            !c.prayerReceived &&
            isCreatureVisibleToParty(world, state, c) &&
            resourceLimitsOf(world, c) &&
            clearPath(world, state, actor, c, 'effect', 30),
        )
        .map((c) => c.entityId);
      const unavailable = !targets.length
        ? 'No eligible ally within 30 ft. Each recipient needs a Long Rest before another prayer.'
        : !option.slots.length
          ? 'No available spell slot of level 2 or higher.'
          : undefined;
      return [{ ...option, targets, limit: 5, ...(unavailable ? { unavailable } : {}) }];
    }
    if (option.id === 'find-familiar') {
      const entries = startingCarriedEntries(equippedTemplate(world, actor), world.content.items);
      const incense =
        entries?.reduce((n, e) => n + (e.itemId === 'incense' ? e.quantity : 0), 0) ?? 0;
      if (
        (world.content.items.get('incense')?.costCp ?? 0) < 1000 ||
        incense + (actor.incenseAcquired ?? 0) <= (actor.incenseSpent ?? 0)
      )
        return [
          {
            ...option,
            unavailable: 'Requires burning incense worth 10 GP or more. Even a ritual consumes it.',
          },
        ];
    }
    return [option];
  });
  if (!spells.length && !actor.familiar) return;
  return {
    characterId: actor.entityId,
    spells,
    ...(actor.familiar ? { familiar: actor.familiar } : {}),
    ...(state.casting?.characterId === actor.entityId ? { pending: state.casting } : {}),
  };
}
function validate(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  choice: ExtendedChoice,
) {
  const spell = extendedBook(world, state, actor)?.spells.find((s) => s.id === choice.spellId);
  if (!spell) return 'Choose an available spell between encounters.';
  if (spell.unavailable) return spell.unavailable;
  if (choice.spellId === 'prayer-of-healing') {
    if (!spell.slots.includes(choice.level)) return 'Choose an available slot.';
    if (
      new Set(choice.targets).size !== choice.targets.length ||
      choice.targets.some((id) => !spell.targets?.includes(id))
    )
      return 'Choose distinct eligible party members within 30 ft.';
  }
  if (choice.spellId === 'find-familiar' && !choice.ritual && spell.ritualOnly)
    return 'Read this spell from your spellbook as a ritual.';
  if (choice.spellId === 'find-familiar' && !choice.ritual && !spell.slots.includes(1))
    return 'No level 1 use available. Cast as a ritual instead.';
  return spell;
}

export const beginCasting: CommandDefinition<'BeginCasting'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the controlling player can cast.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    if (
      actor.resting ||
      state.encounter ||
      state.attention ||
      state.casting ||
      state.lastSeq !== p.seq
    )
      return reject(
        'not-now',
        'Begin between encounters when the table is free. Check your current Spells tab.',
      );
    const spell = validate(world, state, actor, p.choice);
    if (typeof spell === 'string') return reject('not-now', spell);
    const minutes =
      p.choice.spellId === 'mending'
        ? 1
        : p.choice.spellId === 'prayer-of-healing'
          ? 10
          : p.choice.ritual
            ? 70
            : 60;
    return accept({
      type: 'CastingStarted',
      payload: { characterId: p.characterId, choice: p.choice, minutes },
      audience: { kind: 'party' },
    });
  },
};

export const finishCasting: CommandDefinition<'FinishCasting'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the controlling player can complete a spell.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId],
      casting = state.casting;
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    if (
      !casting ||
      casting.characterId !== p.characterId ||
      casting.castingId !== p.castingId ||
      state.encounter ||
      state.attention
    )
      return reject('not-now', 'That casting is no longer in progress.');
    const events: PendingEvent[] = [];
    const ended: Extract<PendingEvent, { type: 'CastingEnded' }> = {
      type: 'CastingEnded',
      payload: { characterId: p.characterId, label: 'cancels casting. No cost.' },
      audience: { kind: 'party' },
    };
    if (!p.complete) return accept(ended);
    const { choice } = casting;
    const spell = validate(world, state, actor, choice);
    if (typeof spell === 'string') return reject('not-now', spell);
    const result = ended.payload;
    result.label = 'casts ' + spell.name + ' (' + casting.minutes + ' min)';
    if (choice.spellId === 'prayer-of-healing') {
      const life = combatLoadout(world, actor).spells.find((s) => s.option.id === spell.id)?.life;
      const dice = virtualDice(
        state,
        { purpose: 'healing', terms: [{ sides: 8, count: choice.level }], modifiers: [] },
        events,
      );
      const amount = dice.reduce((n, d) => n + d.value, 0) + (life ? 2 + choice.level : 0);
      result.slot = choice.level;
      result.label += ' · spent a level ' + choice.level + ' slot';
      result.label +=
        ' · ' +
        choice.level +
        'd8 [' +
        dice.map((d) => d.value).join(', ') +
        ']' +
        (life ? ' + ' + (2 + choice.level) + ' Disciple of Life' : '') +
        ' · Short Rest';
      result.recoveries = choice.targets.map((targetId) => {
        const target = state.creatures[targetId]!;
        const lost = expendedOf(target.expended, { kind: 'hit-points' });
        const healed = Math.min(lost, amount);
        let expended = withExpended(target.expended, { kind: 'hit-points' }, lost - healed);
        const template = requireTemplate(world, target.templateId);
        const recovery = shortRecovery(world, target, expended);
        expended = recovery.expended ?? expended;
        const recovered = recovery.recovered;
        result.label +=
          ' · ' +
          template.name +
          ' +' +
          healed +
          ' HP' +
          (recovered.length ? ' (' + recovered.join(', ') + ')' : '');
        return { targetId, expended };
      });
    } else if (choice.spellId === 'find-familiar') {
      result.familiar = choice.familiar;
      if (!choice.ritual) {
        if (spell.freeInitiate) result.initiateSource = spell.source;
        else result.slot = 1;
      }
      result.label +=
        ' · consumes incense · ' + choice.familiar.spirit + ' ' + choice.familiar.form;
    } else
      result.label +=
        ' · repairs a single ' + choice.inches + ' in. break or tear in ' + choice.repair;
    if (result.familiar) {
      const placed = appearance(world, state, actor, 10);
      if (!placed)
        return reject(
          'not-now',
          'No clear, empty space within 10 ft. Cancel to keep your incense.',
        );
      return accept(...events, ended, placed);
    }
    return accept(...events, ended);
  },
};
