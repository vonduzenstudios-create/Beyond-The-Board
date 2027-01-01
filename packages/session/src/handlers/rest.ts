import {
  characterBuild,
  creatureStatistics,
  masteryPractice,
  trainedTemplate,
  validPractice,
} from '@btb/content';
import type { Camp } from '@btb/protocol';
import { combatSpellRule, remainingHitDice, abilityModifier } from '@btb/rules';
import { expendedOf, fontSlots, magicSlots, withExpended } from '../resources';
import { gearOf } from '../gear';
import type { CreatureRecord } from '../state';
import { isConscious } from '../vitality';
import { requireTemplate, type SessionWorld } from '../world';
import { accept, reject, type CommandDefinition } from './types';

// SRD 5.2.1 p. 78. The Wizard's resource defines the combined level budget.
// Enumerate nondecreasing choices so identical slots are never counted twice.
function arcaneOptions(world: SessionWorld, actor: CreatureRecord, budget: number) {
  const options: number[][] = [];
  if (expendedOf(actor.expended, { kind: 'uses', resourceId: 'arcane-recovery' }))
    return {
      budget,
      options,
      unavailable: 'Already used. Finish a Long Rest to use Arcane Recovery again.',
    };
  if (!gearOf(world, actor).some((g) => g.item === 'spellbook' && g.quantity > 0))
    return { budget, options, unavailable: 'You need your spellbook to use Arcane Recovery.' };
  const pick = (start: number, remaining: number, slots: number[]) => {
    for (let level = start; level <= Math.min(5, remaining); level++) {
      const spent = expendedOf(actor.expended, { kind: 'spell-slot', level });
      if (spent <= slots.filter((n) => n === level).length) continue;
      const next = [...slots, level];
      options.push(next);
      pick(level, remaining - level, next);
    }
  };
  pick(1, budget, []);
  return {
    budget,
    options,
    ...(!options.length ? { unavailable: 'No eligible spell slots are spent.' } : {}),
  };
}

// SRD 5.2.1, Long Rest and Trance. Elapsed fictional time is confirmed at the table.
export function campFor(world: SessionWorld, actor: CreatureRecord): Camp | undefined {
  const template = requireTemplate(world, actor.templateId);
  if (!template.character || !isConscious(world, actor)) return;
  const camp: Camp = {
    characterId: actor.entityId,
    hours: template.character.species === 'elf' ? 4 : 8,
    rested: !!actor.rested,
    recovery: {
      short: actor.shortRest,
      dice: remainingHitDice(template.character.classes, actor.hitDiceUsed),
      constitution: abilityModifier(
        creatureStatistics(template, world.content).abilities?.constitution ?? 10,
      ),
      missing: actor.expended?.hitPointsLost ?? 0,
      exhaustion: actor.exhaustion ?? 0,
    },
    ...(actor.resting ? { pending: actor.resting } : {}),
  };
  if (actor.resting && !actor.resting.interrupted) {
    const practice = masteryPractice(
      trainedTemplate(template, actor.masteryWeapons),
      world.content,
    );
    if (practice) camp.practice = practice;
  }
  const build = characterBuild(template, world.content);
  const font = fontSlots(world, actor, !!build?.spellFeatures.has('font-of-inspiration'));
  if (camp.recovery && font) camp.recovery.fontSlots = font;
  const points = magicSlots(world, actor, !!build?.spellFeatures.has('font-of-magic'));
  if (camp.recovery && points) camp.recovery.magicSlots = points;
  if (
    actor.shortRest === 'spending' &&
    camp.recovery &&
    build?.spellFeatures.has('arcane-recovery')
  ) {
    const budget = build?.resources.find((r) => r.resource.id === 'arcane-recovery')?.amount;
    if (budget && budget > 0 && budget <= 10)
      camp.recovery.arcane = arcaneOptions(world, actor, budget);
  }
  // SRD 5.2.1 p. 66. Only the player finishing recovery can choose this.
  if (
    actor.shortRest === 'spending' &&
    camp.recovery &&
    build?.spellFeatures.has('sorcerous-restoration')
  ) {
    const resource = build.resources.find((r) => r.resource.id === 'sorcerous-restoration');
    const level = template.character.classes.find((c) => c.class === 'sorcerer')?.level ?? 0;
    const budget = Math.min(resource?.amount ?? 0, Math.floor(level / 2));
    if (
      level >= 5 &&
      budget > 0 &&
      build.resources.some((r) => r.resource.id === 'sorcery-points')
    ) {
      const used = expendedOf(actor.expended, {
        kind: 'uses',
        resourceId: 'sorcerous-restoration',
      });
      const spent = expendedOf(actor.expended, { kind: 'uses', resourceId: 'sorcery-points' });
      camp.recovery.sorcery = {
        count: used ? 0 : Math.min(spent, budget),
        ...(used
          ? { unavailable: 'Finish a Long Rest to use Sorcerous Restoration again.' }
          : !spent
            ? { unavailable: 'No Sorcery Points spent.' }
            : {}),
      };
    }
  }
  // SRD 5.2.1 p. 72. Only the active Pact Magic level can benefit.
  if (
    camp.recovery &&
    !actor.resting &&
    !actor.shortRest &&
    build?.spellFeatures.has('magical-cunning') &&
    build.resources.some((r) => r.resource.id === 'magical-cunning')
  ) {
    const slots = build.spellcasting.find((source) => source.pactMagic)?.slots;
    const index = slots?.findIndex((limit) => limit > 0) ?? -1;
    if (slots && index >= 0) {
      const level = index + 1;
      const spent = expendedOf(actor.expended, { kind: 'spell-slot', level });
      const used = expendedOf(actor.expended, { kind: 'uses', resourceId: 'magical-cunning' });
      const count = used ? 0 : Math.min(spent, Math.ceil(slots[index]! / 2));
      camp.recovery.cunning = {
        level,
        count,
        ...(used
          ? { unavailable: 'Finish a Long Rest to use Magical Cunning again.' }
          : !spent
            ? { unavailable: 'All Pact Magic slots are available.' }
            : {}),
      };
    }
  }
  const caster = build?.spellFeatures.has('spellcasting')
    ? build.spellcasting.find(
        (s) => s.slots.length && ['cleric', 'wizard', 'paladin', 'ranger'].includes(s.key),
      )
    : undefined;
  if (caster) {
    // SRD 5.2.1 pp. 54 and 58. One ordinary preparation may be replaced
    // at the end of a Long Rest. The caster's full slot schedule applies.
    const limited = caster.key === 'paladin' || caster.key === 'ranger';
    const fixed = new Set(caster.prepared.filter((s) => s.alwaysPrepared).map((s) => s.spell.id));
    const ids =
      actor.preparation?.ids ??
      caster.prepared.filter((s) => !s.alwaysPrepared).map((s) => s.spell.id);
    const choices = [...world.content.spells.values()]
      .filter(
        (spell) =>
          ids.includes(spell.id) ||
          (spell.level > 0 &&
            caster.slots[spell.level - 1] &&
            !fixed.has(spell.id) &&
            (caster.key === 'wizard'
              ? caster.spellbook?.some((entry) => entry.spell.id === spell.id)
              : spell.classes.includes(caster.list) &&
                (limited || combatSpellRule(spell.id, spell.level, 1)))),
      )
      .map(({ name, id, level }) => ({
        id,
        name,
        ...(!combatSpellRule(id, level, 1) ? { sheetOnly: true as const } : {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // SRD 5.2.1 p. 78. The class feature unlocks at level 5.
    if (
      camp.recovery?.short === 'spending' &&
      caster.key === 'wizard' &&
      build?.spellFeatures.has('memorize-spell') &&
      gearOf(world, actor).some((g) => g.item === 'spellbook' && g.quantity > 0) &&
      choices.some((s) => !ids.includes(s.id))
    )
      camp.recovery.memorize = true;
    camp.preparation = {
      key:
        caster.key === 'ranger'
          ? 'ranger.prepared'
          : caster.key === 'paladin'
            ? 'paladin.prepared'
            : caster.key === 'cleric'
              ? 'cleric.prepared'
              : 'wizard.prepared',
      ...(limited ? { limit: 1 as const } : {}),
      ids,
      choices,
    };
  }
  return camp;
}

export function shortRecovery(
  world: SessionWorld,
  target: CreatureRecord,
  expended = target.expended,
) {
  const recovered: string[] = [];
  const build = characterBuild(requireTemplate(world, target.templateId), world.content);
  for (const source of build?.spellcasting ?? []) {
    if (!source.pactMagic) continue;
    for (const [index, limit] of source.slots.entries()) {
      const key = { kind: 'spell-slot' as const, level: index + 1 };
      if (!limit || !expendedOf(expended, key)) continue;
      expended = withExpended(expended, key, 0);
      recovered.push('Pact Magic slots');
    }
  }
  for (const { resource } of build?.resources ?? []) {
    const key = { kind: 'uses' as const, resourceId: resource.id },
      used = expendedOf(expended, key);
    if (!used || resource.recovery.shortRest === 'none') continue;
    expended = withExpended(expended, key, resource.recovery.shortRest === 'all' ? 0 : used - 1);
    recovered.push(resource.name);
  }
  return { expended, recovered };
}

export const longRest: CommandDefinition<'LongRest'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the controlling player can rest.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    const camp = campFor(world, actor);
    if (!camp || state.casting || state.attention || state.encounter || state.lastSeq !== p.seq)
      return reject(
        'not-now',
        'You need at least 1 HP and a free table between fights. Check Rest again.',
      );
    const { action, characterId, preparation } = p;
    if (actor.shortRest === 'resting')
      return reject('not-now', 'Finish or cancel your Short Rest first.');
    if (
      action === 'begin'
        ? !!actor.resting || !!p.restId
        : !actor.resting || p.restId !== actor.resting.restId
    )
      return reject('not-now', 'Check the current Long Rest first.');
    if (action === 'begin' && actor.rested && !p.elapsed16)
      return reject('not-now', 'Wait at least 16 hours after finishing your previous Long Rest.');
    if (actor.resting?.interrupted && action === 'finish')
      return reject('not-now', 'Resume the interrupted Long Rest before finishing it.');
    const practice = camp.practice;
    if (
      p.masteryWeapons &&
      (action !== 'finish' ||
        !practice ||
        !validPractice(practice, p.masteryWeapons) ||
        p.masteryWeapons.filter((id) => !practice.ids.includes(id)).length > practice.limit)
    )
      return reject('not-now', 'Choose distinct eligible weapons within your Long Rest limit.');
    const options = camp.preparation;
    if (
      preparation &&
      (action !== 'finish' ||
        !options ||
        preparation.key !== options.key ||
        preparation.ids.length !== options.ids.length ||
        new Set(preparation.ids).size !== options.ids.length ||
        preparation.ids.some((id) => !options.choices.some((s) => s.id === id)))
    )
      return reject('not-now', 'Choose distinct eligible spells for this character.');
    if (
      preparation &&
      options?.limit &&
      preparation.ids.filter((id) => !options.ids.includes(id)).length > options.limit
    )
      return reject('not-now', 'Change at most one prepared spell per Long Rest.');
    const hours = (actor.resting?.hours ?? camp.hours) + (action === 'extend' ? 1 : 0);
    const label =
      action === 'begin'
        ? 'begins a Long Rest · ' + hours + ' hours'
        : action === 'extend'
          ? 'resumes after interruption · ' +
            (p.restedHour ? 'Short Rest benefits · ' : '') +
            hours +
            ' hours total'
          : action === 'cancel'
            ? 'abandons the Long Rest'
            : 'finishes a Long Rest · full HP, spell slots and uses restored' +
              ' · all Hit Dice restored' +
              (actor.exhaustion ? ' · Exhaustion reduced to ' + (actor.exhaustion - 1) : '') +
              (hours >= 8 ? ' · eight-hour effects expire' : '') +
              (preparation ? ' · prepared spells updated' : '');
    return accept({
      type: 'RestChanged',
      payload: {
        characterId,
        action,
        hours,
        label,
        ...(action === 'extend' && p.restedHour ? { restedHour: true } : {}),
        ...(action === 'extend'
          ? { expended: p.restedHour ? shortRecovery(world, actor).expended : actor.expended }
          : {}),
        ...(preparation ? { preparation } : {}),
        ...(p.masteryWeapons ? { masteryWeapons: p.masteryWeapons } : {}),
      },
      audience: { kind: 'party' },
    });
  },
};
