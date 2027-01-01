import { characterBuild, characterDefenses } from '@btb/content';
import type { CombatSpell, PendingCombatRoll } from '@btb/protocol';
import {
  characterLevel,
  combatSpellRule,
  type CombatAttack,
  type RollModifier,
  type SpellcastingNumbers,
  type SpellRule,
} from '@btb/rules';
import { expendedOf, fontSlots, magicSlots, resourceLimitsOf } from './resources';
import type { CreatureRecord } from './state';
import { equippedTemplate, gearOf } from './gear';
import type { SessionWorld } from './world';

export interface Prepared {
  option: CombatSpell;
  numbers: SpellcastingNumbers;
  life: boolean;
  potent: boolean;
  characterLevel: number;
}

/** Rest choices replace the original list for the sheet and the casting engine alike. */
export function preparedBuild(world: SessionWorld, actor: CreatureRecord) {
  const template = equippedTemplate(world, actor);
  const prep = actor.preparation;
  return characterBuild(
    prep && template.character
      ? {
          ...template,
          character: {
            ...template.character,
            choices: { ...template.character.choices, [prep.key]: prep.ids },
          },
        }
      : template,
    world.content,
  );
}

/** Never promote an unprepared book entry or accept numbers sent by the client. */
export function combatLoadout(world: SessionWorld, actor: CreatureRecord) {
  const template = equippedTemplate(world, actor);
  const build = preparedBuild(world, actor);
  const spells: Prepared[] = [];
  let bookRitual: CombatSpell | undefined;
  const cleric = build?.combatFeatures.has('divine-spark')
    ? build.spellcasting.find((s) => s.key === 'cleric')
    : undefined;
  const clericLevel = template.character?.classes.find((c) => c.class === 'cleric')?.level ?? 0;
  if (
    build?.spellcasting.length &&
    template.character &&
    !characterDefenses(template, world.content)?.penalties.some((p) => p.target === 'spellcasting')
  ) {
    const total = characterLevel(template.character.classes);
    const slots = (resourceLimitsOf(world, actor)?.spellSlots ?? []).flatMap((max, i) =>
      max > expendedOf(actor.expended, { kind: 'spell-slot', level: i + 1 }) ? [i + 1] : [],
    );
    for (const source of build.spellcasting) {
      for (const { spell } of [...source.cantrips, ...source.prepared]) {
        const { id, name, level } = spell;
        const rule = combatSpellRule(id, level, total);
        if (!rule) continue;
        // The origin feat can cast its prepared first-level spell once without a slot.
        // It still consumes the material component (SRD 5.2.1, pp.87,157).
        const freeInitiate =
          (id === 'protection-from-evil-and-good' || id === 'find-familiar') &&
          source.slots.length === 0 &&
          !actor.spentInitiate?.includes(source.key);
        spells.push({
          numbers: source.numbers,
          life: build.spellFeatures.has('disciple-of-life'),
          potent: !level && build.spellFeatures.has('potent-cantrip'),
          characterLevel: total,
          option: {
            id,
            name,
            level,
            source: source.key,
            slots: freeInitiate
              ? [1, ...slots.filter((n) => n > 1)]
              : level
                ? slots.filter((n) => n >= level)
                : [0],
            ...(freeInitiate ? { freeInitiate: true } : {}),
            rangeFeet: rule.rangeFeet,
            ...(rule.kind ? { kind: rule.kind } : {}),
            ...(rule.limit ? { limit: rule.limit } : {}),
            ...(rule.concentration ? { concentration: true } : {}),
            bonus: !!rule.bonus,
            healing: rule.mode === 'healing',
            summary: rule.summary,
          },
        });
      }
    }
    // SRD 5.2.1 pp. 78, 105. Reading from a spellbook permits only
    // the ritual. Keep the spell out of prepared and combat spell lists.
    if (
      build.spellFeatures.has('ritual-adept') &&
      !spells.some((s) => s.option.id === 'find-familiar') &&
      gearOf(world, actor).some((g) => g.item === 'spellbook' && g.quantity > 0)
    ) {
      const wizard = build.spellcasting.find((s) => s.key === 'wizard');
      const spell = wizard?.spellbook?.find(
        (e) => e.spell.id === 'find-familiar' && e.spell.ritual,
      )?.spell;
      const rule = spell && combatSpellRule(spell.id, spell.level, total);
      if (wizard && spell && rule?.kind === 'lengthy') {
        bookRitual = {
          source: wizard.key,
          id: spell.id,
          name: spell.name,
          level: spell.level,
          kind: rule.kind,
          ritualOnly: true,
          slots: [],
          rangeFeet: rule.rangeFeet,
          bonus: false,
          healing: false,
          summary: 'Ritual Adept · read from your spellbook · 70 min',
        };
      }
    }
  }
  const useCount = (
    resourceId:
      | 'second-wind'
      | 'action-surge'
      | 'channel-divinity'
      | 'lay-on-hands'
      | 'rage'
      | 'innate-sorcery',
  ) => {
    if (!build?.combatFeatures.has(resourceId)) return 0;
    const max = resourceLimitsOf(world, actor)?.uses.find((r) => r.id === resourceId)?.uses ?? 0;
    return Math.max(0, max - expendedOf(actor.expended, { kind: 'uses', resourceId }));
  };
  return {
    rages: build?.combatFeatures.has('rage') ? useCount('rage') : undefined,
    innateSorcery: useCount('innate-sorcery'),
    fontSlots: fontSlots(world, actor, !!build?.spellFeatures.has('font-of-inspiration')),
    magicSlots: magicSlots(world, actor, !!build?.spellFeatures.has('font-of-magic')),
    handsPool: build?.combatFeatures.has('lay-on-hands') ? useCount('lay-on-hands') : undefined,
    preserveLife: build?.combatFeatures.has('preserve-life')
      ? {
          level: clericLevel,
          uses: useCount('channel-divinity'),
        }
      : undefined,
    divineSpark:
      cleric && clericLevel >= 2
        ? {
            uses: useCount('channel-divinity'),
            dc: cleric.numbers.saveDc.total,
            modifier: cleric.numbers.attackBonus.parts[0]!.value,
            count: 1 + [7, 13, 18].filter((n) => clericLevel >= n).length,
          }
        : undefined,
    secondWind: useCount('second-wind'),
    tacticalShift: !!build?.combatFeatures.has('tactical-shift'),
    remarkableAthlete: !!build?.combatFeatures.has('remarkable-athlete'),
    cunningWithdraw: !!build?.combatFeatures.has('cunning-withdraw'),
    actionSurge: useCount('action-surge'),
    spells,
    bookRitual,
    steadyAim: !!build?.combatFeatures.has('steady-aim'),
    cunningAction: !!build?.combatFeatures.has('cunning-action'),
    uncannyDodge: !!build?.combatFeatures.has('uncanny-dodge'),
  };
}

export function healingModifiers(prepared: Prepared, level: number): RollModifier[] {
  const modifiers = [prepared.numbers.attackBonus.parts[0]!];
  if (prepared.life && level > 0)
    modifiers.push({ value: 2 + level, label: 'Disciple of Life', provenance: 'srd-5.2.1' });
  return modifiers;
}

/** This adapter is reachable only from validated casts and their pending rolls.
 * A weapon command cannot bypass a slot or turn cost by naming a spell. */
export function spellAttack(prepared: Prepared, rule: SpellRule): CombatAttack {
  if (!rule.type) throw new Error('Healing is never an attack');
  const { id, name } = prepared.option;
  return {
    id,
    name,
    type: rule.kind === 'weapon' || id === 'shocking-grasp' ? 'melee' : 'ranged',
    provenance: 'srd-5.2.1',
    edges: [],
    range: { normal: rule.rangeFeet, long: rule.rangeFeet },
    attackBonus: prepared.numbers.attackBonus,
    damage: {
      kind: 'dice',
      type: rule.type,
      dice: rule.dice,
      modifier:
        rule.kind === 'weapon'
          ? [prepared.numbers.attackBonus.parts[0]!]
          : rule.extra
            ? [{ label: 'Magic Missile darts', value: rule.extra, provenance: 'srd-5.2.1' }]
            : [],
    },
  };
}

export function pendingSpellAttack(
  world: SessionWorld,
  actor: CreatureRecord,
  roll: Pick<PendingCombatRoll, 'spell' | 'attackId'>,
) {
  const spell = roll.spell!;
  const prepared = combatLoadout(world, actor).spells.find(
    (s) => s.option.id === roll.attackId && s.option.source === spell.source,
  )!;
  return spellAttack(
    prepared,
    combatSpellRule(prepared.option.id, spell.level, prepared.characterLevel)!,
  );
}
