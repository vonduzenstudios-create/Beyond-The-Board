import { describe, expect, it } from 'vitest';
import { abilityCheckModifiers, totalOf } from '@btb/rules';
import {
  characterResourceLimits,
  characterArmorTraining,
  characterBuild,
  characterDefenses,
  characterLoad,
  characterWeaponAttacks,
  ClassDefinitionSchema,
  creatureStatistics,
  FeatDefinitionSchema,
  ItemDefinitionSchema,
  loadContent,
  SpellDefinitionSchema,
  type KnownSpell,
  type ContentBundle,
} from '../src';
import chainMail from '../../../content/items/chain-mail.json';
import dagger from '../../../content/items/dagger.json';
import longsword from '../../../content/items/longsword.json';
import mace from '../../../content/items/mace.json';
import spellbook from '../../../content/items/spellbook.json';
import clericData from '../../../content/classes/cleric.json';
import magicInitiateFeat from '../../../content/feats/magic-initiate.json';
import blessSpell from '../../../content/spells/bless.json';
import {
  classFiles,
  creatureData,
  criminalRogueData,
  originFiles,
  warlockData,
  sorcererData,
  paladinData,
  bardData,
  rangerData,
} from './fixtures';
import paladinDefinition from './paladin.json';
import bardDefinition from './bard.json';
import rangerDefinition from './ranger.json';

/**
 * Cleric (SRD 5.2.1 pp. 36 to 38) with the Life Domain (p. 40) and Wizard (pp. 77 to 79) with the
 * Evoker (p. 82), features other than spells through level 5 (C3e), and the Wizard's spellbook
 * (p. 78). Expected numbers are worked out by hand from the SRD text.
 */

const ITEMS = [chainMail, dagger, longsword, mace, spellbook];

describe('Ranger and Hunter (#366, SRD 5.2.1 pp. 57–61)', () => {
  it.each([
    [1, [2], 2, 12],
    [2, [2], 2, 12],
    [3, [3], 2, 12],
    [4, [3], 2, 13],
    [5, [4, 2], 3, 14],
  ] as const)(
    'derives Wisdom casting and independent features at level %i',
    (level, slots, uses, dc) => {
      const bundle = bundleOf(rangerData(level));
      const actor = bundle.creatures.get('hero')!;
      const build = characterBuild(actor, bundle)!;
      const limits = characterResourceLimits(actor, bundle)!;
      expect(build.problems).toEqual([]);
      expect(build.coverage).toEqual([]);
      expect(build.expertise.has('survival')).toBe(level >= 2);
      expect(build.languages.has('elvish')).toBe(level >= 2);
      expect(build.languages.has('halfling')).toBe(level >= 2);
      expect(build.feats.some((f) => f.feat.id === 'archery')).toBe(level >= 2);
      expect(build.features.some((f) => f.feature.name === 'Hunter’s Lore')).toBe(level >= 3);
      expect(build.combatFeatures.has('extra-attack')).toBe(level >= 5);
      expect([...build.weaponMasteries.keys()].sort()).toEqual(['dagger', 'longsword']);
      const source = build.spellcasting.find((s) => s.key === 'ranger')!;
      expect(source).toMatchObject({
        slots,
        cantrips: [],
        numbers: { ability: 'wisdom', saveDc: { total: dc }, attackBonus: { total: dc - 8 } },
      });
      expect(source.prepared.filter((s) => s.alwaysPrepared).map((s) => s.spell.id)).toEqual([
        'hunters-mark',
      ]);
      expect(source.prepared.filter((s) => !s.alwaysPrepared)).toHaveLength(level + 1);
      expect(source.prepared.some((s) => s.spell.level === 2)).toBe(level === 5);
      expect(limits.spellSlots).toEqual(slots);
      expect(limits.uses.map((r) => [r.id, r.uses])).toEqual([['favored-enemy', uses]]);
    },
  );
  it('rejects early choices and invalid prepared spells, and does not grant a cantrip', () => {
    for (const picks of [
      { 'ranger.prepared': ['hunters-mark', 'alarm'] },
      { 'ranger.prepared': ['cure-wounds', 'aid'] },
      { 'ranger.prepared': ['cure-wounds', 'magic-missile'] },
      { 'ranger.prepared': ['alarm'] },
      { 'ranger.cantrips': ['druidcraft'] },
      { 'ranger.fighting-style': 'archery' },
    ])
      expect(problemsOf(rangerData(1, picks))).not.toEqual([]);
    expect(problemsOf(rangerData(2, { 'ranger.expertise': ['arcana'] }))).not.toEqual([]);
    expect(problemsOf(rangerData(3, { 'ranger.subclass': 'fiend' }))).not.toEqual([]);
    const zero = [{ level: 1, value: 0 }];
    expect(
      ClassDefinitionSchema.safeParse({
        ...clericData,
        spellcasting: { ...clericData.spellcasting, cantrips: zero },
      }).success,
    ).toBe(false);
    for (const change of [{ slots: [zero] }, { prepared: zero }]) {
      expect(
        ClassDefinitionSchema.safeParse({
          ...rangerDefinition,
          spellcasting: { ...rangerDefinition.spellcasting, ...change },
        }).success,
      ).toBe(false);
    }
  });
});
describe('Bard and College of Lore (#371, SRD 5.2.1 pp. 31–35)', () => {
  it.each([
    [1, [2], 4, 2, 12],
    [2, [3], 5, 2, 12],
    [3, [4, 2], 6, 2, 12],
    [4, [4, 3], 7, 3, 13],
    [5, [4, 3, 2], 9, 3, 14],
  ] as const)(
    'derives the spells, Inspiration and training at level %i',
    (level, slots, prepared, uses, dc) => {
      const bundle = bundleOf(bardData(level));
      const actor = bundle.creatures.get('hero')!;
      const build = characterBuild(actor, bundle)!;
      expect(build.problems).toEqual([]);
      expect(build.coverage).toEqual([]);
      expect([...build.tools.keys()].sort()).toEqual(['dice-set', 'drum', 'flute', 'viol']);
      expect([...build.expertise.keys()].sort()).toEqual(
        level >= 2 ? ['history', 'performance'] : [],
      );
      expect(build.skills.size).toBe(level >= 3 ? 9 : 6);
      expect(build.skills.has('deception')).toBe(level >= 3);
      expect(build.jackOfAllTrades).toBe(level >= 2);
      expect(build.spellFeatures.has('font-of-inspiration')).toBe(level >= 5);
      const stats = creatureStatistics(actor, bundle);
      const bonuses = (skill: 'medicine' | 'performance' | 'deception') =>
        abilityCheckModifiers(stats, { ability: 'wisdom', skill }).filter(
          (m) => m.label === 'Jack of All Trades',
        );
      expect(bonuses('medicine').map((m) => m.value)).toEqual(level >= 2 ? [1] : []);
      expect(bonuses('performance')).toEqual([]);
      expect(bonuses('deception')).toHaveLength(level === 2 ? 1 : 0);
      const caster = build.spellcasting.find((spell) => spell.key === 'bard')!;
      expect(caster.numbers).toMatchObject({
        ability: 'charisma',
        saveDc: { total: dc },
        attackBonus: { total: dc - 8 },
      });
      expect(caster.prepared).toHaveLength(prepared);
      expect(caster.cantrips).toHaveLength(level >= 4 ? 3 : 2);
      expect(characterResourceLimits(actor, bundle)).toMatchObject({
        spellSlots: slots,
        uses: [{ id: 'bardic-inspiration', uses }],
      });
      expect(build.resources[0]).toMatchObject({
        uses,
        amount: level >= 5 ? 8 : 6,
        resource: { recovery: { shortRest: level >= 5 ? 'all' : 'none', longRest: 'all' } },
      });
    },
  );
  it('grants at least one use even with a negative modifier', () => {
    const bundle = bundleOf({
      ...bardData(1),
      abilities: {
        strength: 15,
        dexterity: 14,
        constitution: 13,
        intelligence: 12,
        wisdom: 10,
        charisma: 8,
      },
    });
    expect(characterResourceLimits(bundle.creatures.get('hero')!, bundle)!.uses[0]!.uses).toBe(1);
  });
  it('rejects bad training, wrong spell lists, early Expertise and invalid recovery upgrades', () => {
    for (const instruments of [
      ['flute', 'drum'],
      ['lute', 'lute', 'drum'],
      ['flute', 'drum', 'gaming-set'],
      ['musical-instrument', 'flute', 'horn'],
    ]) {
      expect(problemsOf(bardData(1, { 'bard.instruments': instruments }))).not.toEqual([]);
    }
    expect(problemsOf(bardData(2, { 'bard.expertise': ['history', 'deception'] }))).not.toEqual([]);
    expect(
      problemsOf(bardData(3, { 'bard.subclass.skills': ['insight', 'insight', 'deception'] })),
    ).not.toEqual([]);
    expect(problemsOf(bardData(1, { 'bard.cantrips': ['light', 'fire-bolt'] }))).not.toEqual([]);
    expect(
      problemsOf(
        bardData(1, { 'bard.prepared': ['hold-person', 'bane', 'charm-person', 'cure-wounds'] }),
      ),
    ).not.toEqual([]);
    for (const shortRestAllFrom of [1, 6])
      expect(
        ClassDefinitionSchema.safeParse({
          ...bardDefinition,
          resources: [{ ...bardDefinition.resources[0], shortRestAllFrom }],
        }).success,
      ).toBe(false);
  });
});
describe('Paladin and Oath of Devotion (#374, SRD 5.2.1 pp. 53–56)', () => {
  it.each([
    [1, [2], 12],
    [2, [2], 12],
    [3, [3], 12],
    [4, [3], 13],
    [5, [4, 2], 14],
  ] as const)(
    'tracks benefits, spell sources and independent pools at level %i',
    (level, slots, dc) => {
      const bundle = bundleOf(paladinData(level));
      const actor = bundle.creatures.get('hero')!;
      const limits = characterResourceLimits(actor, bundle)!;
      const build = characterBuild(actor, bundle)!;
      expect(build.problems).toEqual([]);
      expect(build.coverage).toEqual([]);
      expect(build.feats.some((f) => f.feat.id === 'defense')).toBe(level >= 2);
      expect([...build.weaponMasteries.keys()].sort()).toEqual(['dagger', 'longsword']);
      expect(build.combatFeatures.has('extra-attack')).toBe(level === 5);
      expect(build.combatFeatures.has('divine-spark')).toBe(false);
      expect(build.combatFeatures.has('lay-on-hands')).toBe(true);
      const source = build.spellcasting.find((s) => s.key === 'paladin')!;
      expect(source).toMatchObject({
        slots,
        cantrips: [],
        numbers: { ability: 'charisma', saveDc: { total: dc }, attackBonus: { total: dc - 8 } },
      });
      expect(source.prepared.filter((s) => !s.alwaysPrepared)).toHaveLength(level + 1);
      expect(
        source.prepared
          .filter((s) => s.alwaysPrepared)
          .map((s) => s.spell.id)
          .sort(),
      ).toEqual(
        [
          ...(level >= 2 ? ['divine-smite'] : []),
          ...(level >= 3 ? ['protection-from-evil-and-good', 'shield-of-faith'] : []),
          ...(level >= 5 ? ['aid', 'zone-of-truth', 'find-steed'] : []),
        ].sort(),
      );
      expect(limits.spellSlots).toEqual(slots);
      expect(Object.fromEntries(limits.uses.map((u) => [u.id, u.uses]))).toEqual({
        'lay-on-hands': 5 * level,
        ...(level >= 2 ? { 'paladins-smite': 1 } : {}),
        ...(level >= 3 ? { 'paladin-channel-divinity': 2 } : {}),
        ...(level >= 5 ? { 'faithful-steed': 1 } : {}),
      });
    },
  );
  it('keeps granted preparations separate and rejects incorrect choices', () => {
    for (const choice of [
      { 'paladin.skills': ['insight', 'arcana'] },
      { 'paladin.fighting-style': 'defense' },
      { 'paladin.prepared': ['aid', 'bless'] },
      { 'paladin.cantrips': ['light'] },
    ])
      expect(problemsOf(paladinData(1, choice))).not.toEqual([]);
    expect(
      problemsOf(paladinData(2, { 'paladin.prepared': ['divine-smite', 'bless', 'command'] })),
    ).not.toEqual([]);
    expect(
      problemsOf(
        paladinData(3, {
          'paladin.prepared': ['shield-of-faith', 'command', 'bless', 'detect-magic'],
        }),
      ),
    ).not.toEqual([]);
    expect(problemsOf(paladinData(3, { 'paladin.subclass': 'hunter' }))).not.toEqual([]);
    const excessive = [{ level: 1, value: 101 }];
    expect(
      ClassDefinitionSchema.safeParse({
        ...paladinDefinition,
        resources: [{ ...paladinDefinition.resources[0], uses: excessive }],
      }).success,
    ).toBe(false);
    expect(
      ClassDefinitionSchema.safeParse({
        ...paladinDefinition,
        spellcasting: { ...paladinDefinition.spellcasting, prepared: [{ level: 1, value: 25 }] },
      }).success,
    ).toBe(false);
  });
});
describe('Sorcerer and Draconic Sorcery (#376, SRD 5.2.1 pp. 64–70)', () => {
  it.each([
    [1, [2], 2, 12, 8, 13],
    [2, [3], 4, 12, 14, 13],
    [3, [4, 2], 6, 12, 23, 15],
    [4, [4, 3], 7, 13, 30, 16],
    [5, [4, 3, 2], 9, 14, 37, 16],
  ] as const)(
    'derives spells, resilience and resources at level %i',
    (level, slots, count, dc, hp, ac) => {
      const bundle = bundleOf(sorcererData(level));
      const actor = bundle.creatures.get('hero')!;
      const build = characterBuild(actor, bundle)!;
      const limits = characterResourceLimits(actor, bundle)!;
      expect(build.problems).toEqual([]);
      expect(build.coverage).toEqual([]);
      expect(limits.hitPointMaximum).toBe(hp);
      expect(characterDefenses(actor, bundle)!.armorClass.total).toBe(ac);
      expect(limits.spellSlots).toEqual(slots);
      expect(build.spellFeatures.has('font-of-magic')).toBe(level >= 2);
      expect(build.spellFeatures.has('sorcerous-restoration')).toBe(level >= 5);
      const caster = build.spellcasting.find((s) => s.key === 'sorcerer')!;
      expect(caster.numbers).toMatchObject({
        ability: 'charisma',
        saveDc: { total: dc },
        attackBonus: { total: dc - 8 },
      });
      expect(caster.cantrips).toHaveLength(level >= 4 ? 5 : 4);
      expect(caster.prepared.filter((s) => !s.alwaysPrepared)).toHaveLength(count);
      expect(
        caster.prepared
          .filter((s) => s.alwaysPrepared)
          .map((s) => s.spell.id)
          .sort(),
      ).toEqual(
        [
          ...(level >= 3 ? ['alter-self', 'chromatic-orb', 'command', 'dragons-breath'] : []),
          ...(level >= 5 ? ['fear', 'fly'] : []),
        ].sort(),
      );
      expect(Object.fromEntries(limits.uses.map((u) => [u.id, u.uses]))).toEqual({
        'innate-sorcery': 2,
        ...(level >= 2 ? { 'sorcery-points': level } : {}),
        ...(level === 5 ? { 'sorcerous-restoration': 1 } : {}),
      });
      if (level === 5)
        expect(build.resources.find((r) => r.resource.id === 'sorcerous-restoration')?.amount).toBe(
          2,
        );
    },
  );
  it.each([true, false])(
    'checks Draconic Resilience against actual armor, equipped %s',
    (equipped) => {
      const bundle = bundleOf(sorcererData(5, {}, [{ item: 'chain-mail', equipped }]));
      const actor = bundle.creatures.get('hero')!;
      expect(
        characterDefenses(actor, bundle)!.armorClass.eligible.some(
          (c) => c.id === 'draconic-resilience',
        ),
      ).toBe(!equipped);
      expect(characterResourceLimits(actor, bundle)!.hitPointMaximum).toBe(37);
    },
  );
  it('checks distinct Metamagic options, spell eligibility and level gates', () => {
    for (const metamagic of [['twinned'], ['twinned', 'twinned'], ['wrong', 'extended']])
      expect(problemsOf(sorcererData(2, { 'sorcerer.metamagic': metamagic }))).not.toEqual([]);
    expect(
      problemsOf(sorcererData(1, { 'sorcerer.metamagic': ['twinned', 'extended'] })),
    ).not.toEqual([]);
    for (const pick of ['alter-self', 'cure-wounds', 'fireball'])
      expect(
        problemsOf(
          sorcererData(3, {
            'sorcerer.prepared': [
              'shield',
              'web',
              'burning-hands',
              'detect-magic',
              'invisibility',
              pick,
            ],
          }),
        ),
      ).not.toEqual([]);
  });
});
describe('Pact Magic (#341, SRD 5.2.1 pp. 70–76)', () => {
  it.each([
    [1, [1], 2, 2, 0, 12],
    [2, [2], 2, 3, 0, 12],
    [3, [0, 2], 2, 4, 4, 12],
    [4, [0, 2], 3, 5, 4, 13],
    [5, [0, 0, 2], 3, 6, 6, 14],
  ] as const)(
    'only grants active slots at level %i',
    (level, slots, cantrips, count, bonus, dc) => {
      const bundle = bundleOf(warlockData(level));
      const actor = bundle.creatures.get('hero')!;
      const limits = characterResourceLimits(actor, bundle)!;
      const build = characterBuild(actor, bundle)!;
      expect(build.combatFeatures.has('dark-ones-blessing')).toBe(level >= 3);
      const caster = build.spellcasting.find((s) => s.key === 'warlock')!;
      expect(build.problems).toEqual([]);
      expect(caster).toMatchObject({
        pactMagic: true,
        slots,
        numbers: { ability: 'charisma', saveDc: { total: dc }, attackBonus: { total: dc - 8 } },
      });
      expect(caster.cantrips).toHaveLength(cantrips);
      expect(caster.prepared.filter((s) => !s.alwaysPrepared)).toHaveLength(count);
      expect(caster.prepared.filter((s) => s.alwaysPrepared)).toHaveLength(bonus);
      expect(limits.spellSlots).toEqual(slots);
      expect(limits.uses.map((r) => [r.id, r.uses])).toEqual(
        level === 1 ? [] : [['magical-cunning', 1]],
      );
    },
  );
  it('rejects illegal spell levels, counts, off-list spells, and counting patron spells twice', () => {
    for (const prepared of [['fly', 'detect-magic'], ['bane'], ['cure-wounds', 'bane']])
      expect(problemsOf(warlockData(1, { 'warlock.prepared': prepared }))).not.toEqual([]);
    expect(
      problemsOf(
        warlockData(3, {
          'warlock.prepared': ['suggestion', 'charm-person', 'detect-magic', 'bane'],
        }),
      ),
    ).not.toEqual([]);
    expect(
      problemsOf(warlockData(4, { 'warlock.cantrips': ['mage-hand', 'chill-touch'] })),
    ).not.toEqual([]);
    expect(
      ClassDefinitionSchema.safeParse({
        ...clericData,
        spellcasting: { ...clericData.spellcasting, pactMagic: true },
      }).success,
    ).toBe(false);
  });
});

function load(creatures: Record<string, unknown>[]) {
  const origins = originFiles();
  const classes = classFiles();
  return loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: creatures.map((data) => ({ path: `creatures/${String(data.id)}.json`, data })),
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    items: ITEMS.map((data) => ({ path: `items/${data.id}.json`, data })),
    classes: classes.classes,
    subclasses: classes.subclasses,
  });
}

function problemsOf(creature: Record<string, unknown>): string[] {
  const result = load([creature]);
  return result.ok ? [] : result.problems.map((p) => p.message);
}

function bundleOf(creature: Record<string, unknown>): ContentBundle {
  const result = load([creature]);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function answers(base: Record<string, unknown>, changes: Record<string, unknown>) {
  const merged = { ...base, ...changes };
  for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key];
  return merged;
}

/**
 * A level-5 Soldier Dwarf Cleric of the Life Domain: Standard Array (Str 14, Dex 8, Con 13,
 * Int 10, Wis 15, Cha 12), +2 Con and +1 Str from Soldier, +2 Wis from Ability Score Improvement:
 * Wis 17 (+3). Chain Mail worn, a Longsword and a Mace carried.
 */
/**
 * Spell answers that fit a Cleric of `level` (C3g): the Cantrips and Prepared Spells columns
 * (p. 37), level 2 spells from level 3 and level 3 spells from level 5, none of them a Life Domain
 * spell (always prepared from level 3). A Thaumaturge knows one more cantrip.
 */
function clericSpells(level: number, thaumaturge = false): Record<string, unknown> {
  const cantrips = ['guidance', 'sacred-flame', 'thaumaturgy', 'light', 'spare-the-dying'];
  const prepared = [
    'shield-of-faith',
    'guiding-bolt',
    'healing-word',
    'command',
    'sanctuary',
    'spiritual-weapon',
    'hold-person',
    'spirit-guardians',
    'dispel-magic',
  ];
  return {
    'cleric.cantrips': cantrips.slice(0, (level >= 4 ? 4 : 3) + (thaumaturge ? 1 : 0)),
    'cleric.prepared': prepared.slice(0, [4, 5, 6, 7, 9][Math.min(level, 5) - 1]),
  };
}

/**
 * Spell answers that fit an Evoker of `level` (C3g): a spellbook of six level 1 spells and two
 * more each level, of levels with slots (p. 78); Evocation Savant's free spells at 3 and 5
 * (p. 82); prepared spells from the book.
 */
function wizardSpells(level: number): Record<string, unknown> {
  const book = [
    'detect-magic',
    'feather-fall',
    'mage-armor',
    'magic-missile',
    'sleep',
    'thunderwave',
    'shield',
    'burning-hands',
    'misty-step',
    'web',
    'invisibility',
    'mirror-image',
    'counterspell',
    'fly',
  ];
  const prepared = [
    'magic-missile',
    'mage-armor',
    'sleep',
    'thunderwave',
    'detect-magic',
    'misty-step',
    'scorching-ray',
    'fireball',
    'counterspell',
  ];
  return {
    'wizard.cantrips': ['light', 'mage-hand', 'ray-of-frost', 'fire-bolt'].slice(
      0,
      level >= 4 ? 4 : 3,
    ),
    'wizard.spellbook': book.slice(0, 6 + 2 * (Math.min(level, 5) - 1)),
    'wizard.prepared': prepared.slice(0, [4, 5, 6, 7, 9][Math.min(level, 5) - 1]),
    ...(level >= 3 ? { 'wizard.subclass.savant': ['scorching-ray', 'shatter'] } : {}),
    ...(level >= 5 ? { 'wizard.subclass.savant-5': ['fireball'] } : {}),
  };
}

function cleric(choices: Record<string, unknown> = {}, level = 5) {
  const thaumaturge = choices['cleric.divine-order'] === 'thaumaturge';
  return creatureData('cleric', {
    abilities: {
      strength: 14,
      dexterity: 8,
      constitution: 13,
      intelligence: 10,
      wisdom: 15,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'cleric', level }],
      background: 'soldier',
      species: 'dwarf',
      abilityMethod: 'standard-array',
      equipment: [{ item: 'chain-mail', equipped: true }, { item: 'longsword' }, { item: 'mace' }],
      choices: answers(
        {
          'background.ability-scores': { constitution: 2, strength: 1 },
          'background.tool': 'dice-set',
          'origin.languages': ['dwarvish', 'giant'],
          'cleric.skills': ['insight', 'medicine'],
          'cleric.divine-order': 'protector',
          'cleric.subclass': 'life-domain',
          'cleric.feat-4': 'ability-score-improvement',
          'cleric.feat-4.increase': { wisdom: 2 },
          ...(level <= 5 ? clericSpells(level, thaumaturge) : {}),
        },
        choices,
      ),
    },
  });
}

/**
 * A level-5 Criminal Halfling Wizard (Evoker): Standard Array (Str 8, Dex 14, Con 13, Int 15,
 * Wis 12, Cha 10), +1 Dex, Con and Int from Criminal, +2 Int from Ability Score Improvement:
 * Int 18 (+4). A Spellbook and a Dagger carried.
 */
function wizard(choices: Record<string, unknown> = {}, level = 5) {
  const base = criminalRogueData('wizard');
  const character = base.character as Record<string, unknown>;
  return criminalRogueData(
    'wizard',
    {
      classes: [{ class: 'wizard', level }],
      species: 'halfling',
      equipment: [{ item: 'spellbook' }, { item: 'dagger' }],
      choices: answers(
        {
          ...(character.choices as Record<string, unknown>),
          'wizard.skills': ['arcana', 'history'],
          'wizard.scholar': ['arcana'],
          'wizard.subclass': 'evoker',
          'wizard.feat-4': 'ability-score-improvement',
          'wizard.feat-4.increase': { intelligence: 2 },
          ...(level <= 5 ? wizardSpells(level) : {}),
        },
        choices,
      ),
    },
    {
      size: 'small',
      abilities: {
        strength: 8,
        dexterity: 14,
        constitution: 13,
        intelligence: 15,
        wisdom: 12,
        charisma: 10,
      },
    },
  );
}

describe('Cleric and Life Domain (C3e)', () => {
  it('builds a level-5 Life Domain Cleric with every feature labelled in level order', () => {
    const template = cleric();
    expect(problemsOf(template)).toEqual([]);
    const bundle = bundleOf(template);
    const build = characterBuild(bundle.creatures.get('cleric')!, bundle)!;
    expect([...build.spellFeatures].sort()).toEqual(['disciple-of-life', 'spellcasting']);
    for (const feature of ['channel-divinity', 'divine-spark', 'preserve-life'] as const)
      expect(build.combatFeatures.has(feature)).toBe(true);
    expect(build.coverage).toEqual([]);
    expect(
      build.features.map(
        (f) => `${f.feature.name}@${f.feature.level}:${f.feature.automation.status}`,
      ),
    ).toEqual([
      'Skill Proficiencies@1:applied',
      'Spellcasting@1:applied',
      'Divine Order: Protector@1:applied',
      'Channel Divinity@2:applied',
      'Divine Spark@2:applied',
      'Turn Undead@2:unavailable',
      'Cleric Subclass@3:applied',
      'Disciple of Life@3:applied',
      'Life Domain Spells@3:calculated',
      'Preserve Life@3:applied',
      'Ability Score Improvement@4:applied',
      'Sear Undead@5:unavailable',
      'Life Domain Spells@5:calculated',
    ]);
    expect(build.features.filter((f) => f.source === 'Life Domain (Cleric)')).toHaveLength(4);
    // Wis 15 + 2 (Ability Score Improvement) = 17; Con 13 + 2 (Soldier) = 15.
    const stats = creatureStatistics(bundle.creatures.get('cleric')!, bundle);
    expect(stats.abilities).toMatchObject({ wisdom: 17, constitution: 15, strength: 15 });
  });

  it('gives a Protector Heavy armor training and Martial weapons', () => {
    const bundle = bundleOf(cleric());
    const protector = bundle.creatures.get('cleric')!;
    expect(characterArmorTraining(protector, bundle)).toEqual({
      light: true,
      medium: true,
      heavy: true,
      shield: true,
    });
    const defenses = characterDefenses(protector, bundle)!;
    // Chain Mail 16 with training: only its own Stealth Disadvantage (p. 92), no untrained
    // penalties. Str 15 meets its Strength 13.
    expect(defenses.armorClass.total).toBe(16);
    expect(defenses.penalties.map((p) => p.label)).toEqual(['Chain Mail (Stealth)']);
    const attacks = characterWeaponAttacks(protector, bundle)!;
    // Longsword (Martial) and Mace: Strength 2 + Proficiency Bonus 3.
    expect(attacks.map((a) => [a.weapon.name, a.proficient, a.attackBonus.total])).toEqual([
      ['Longsword', true, 5],
      ['Mace', true, 5],
    ]);
    expect(characterBuild(protector, bundle)!.armorTraining).toEqual([
      { armor: 'heavy', source: { label: 'Divine Order: Protector', provenance: 'srd-5.2.1' } },
    ]);
  });

  it('gives a Thaumaturge a check bonus from the final Wisdom, and no Heavy armor training', () => {
    const bundle = bundleOf(cleric({ 'cleric.divine-order': 'thaumaturge' }));
    const thaumaturge = bundle.creatures.get('cleric')!;
    const build = characterBuild(thaumaturge, bundle)!;
    // Wisdom 17 after the level 4 increase: +3, not the +2 of the base 15.
    expect(build.contributions.filter((c) => c.target === 'check-bonus')).toEqual([
      {
        target: 'check-bonus',
        ability: 'intelligence',
        skill: 'arcana',
        value: 3,
        label: 'Divine Order: Thaumaturge',
        provenance: 'srd-5.2.1',
      },
      {
        target: 'check-bonus',
        ability: 'intelligence',
        skill: 'religion',
        value: 3,
        label: 'Divine Order: Thaumaturge',
        provenance: 'srd-5.2.1',
      },
    ]);
    expect(characterArmorTraining(thaumaturge, bundle).heavy).toBe(false);
    // Untrained Chain Mail: Disadvantage on Strength and Dexterity D20 Tests, no spellcasting.
    expect(characterDefenses(thaumaturge, bundle)!.penalties.map((p) => p.target)).toEqual([
      'd20-tests',
      'spellcasting',
      'ability-check',
    ]);
    const attacks = characterWeaponAttacks(thaumaturge, bundle)!;
    expect(attacks.map((a) => [a.weapon.name, a.proficient, a.attackBonus.total])).toEqual([
      ['Longsword', false, 2],
      ['Mace', true, 5],
    ]);
  });

  it('lists and applies only the chosen Divine Order, at level 1 and at level 5', () => {
    const level1 = {
      'cleric.subclass': undefined,
      'cleric.feat-4': undefined,
      'cleric.feat-4.increase': undefined,
    };
    for (const level of [1, 5]) {
      const extra = level === 1 ? level1 : {};
      for (const order of ['protector', 'thaumaturge'] as const) {
        const bundle = bundleOf(cleric({ ...extra, 'cleric.divine-order': order }, level));
        const template = bundle.creatures.get('cleric')!;
        const build = characterBuild(template, bundle)!;
        const divine = build.features
          .filter((f) => f.feature.name.startsWith('Divine Order'))
          .map(
            (f) => `${f.feature.name}:${f.feature.automation.status}:${f.source}:${f.provenance}`,
          );
        const bonuses = build.contributions.filter((c) => c.target === 'check-bonus');
        if (order === 'protector') {
          expect(divine, `${order} ${level}`).toEqual([
            'Divine Order: Protector:applied:Cleric:srd-5.2.1',
          ]);
          expect(bonuses).toEqual([]);
          expect(build.armorTraining.map((t) => t.armor)).toEqual(['heavy']);
          expect(build.weaponProficiencies.map((p) => p.proficiency)).toEqual([
            { category: 'martial' },
          ]);
        } else {
          expect(divine, `${order} ${level}`).toEqual([
            'Divine Order: Thaumaturge:applied:Cleric:srd-5.2.1',
            'Divine Order: Thaumaturge cantrip:calculated:Cleric:srd-5.2.1',
          ]);
          // Wisdom 15 (+2) at level 1; 17 (+3) after the level 4 increase.
          expect(bonuses.map((c) => (c.target === 'check-bonus' ? c.value : 0))).toEqual(
            level === 1 ? [2, 2] : [3, 3],
          );
          expect(build.armorTraining).toEqual([]);
          expect(build.weaponProficiencies).toEqual([]);
        }
        // Features stay in level order.
        const levels = build.features.map((f) => f.feature.level ?? 1);
        expect(levels).toEqual([...levels].sort((a, b) => a - b));
      }
    }
  });

  it('rejects a "when" that names no option of a choice the benefit uses', () => {
    const broken = JSON.parse(JSON.stringify(clericData)) as {
      features: { name: string; when?: { option: string }; uses?: string[] }[];
    };
    broken.features.find((f) => f.name === 'Divine Order: Protector')!.when!.option = 'priest';
    expect(ClassDefinitionSchema.safeParse(broken).error?.issues.map((i) => i.message)).toContain(
      '"when" names an option of an option choice the benefit uses',
    );
    // A conditional benefit using another choice: that choice would be asked, and grant, for
    // either option, so it is rejected.
    const dependent = JSON.parse(JSON.stringify(clericData)) as typeof broken;
    dependent.features = dependent.features.filter((f) => f.name !== 'Skill Proficiencies');
    dependent.features.find((f) => f.name === 'Divine Order: Protector')!.uses = [
      'divine-order',
      'skills',
    ];
    expect(
      ClassDefinitionSchema.safeParse(dependent).error?.issues.map((i) => i.message),
    ).toContain('a benefit with "when" uses only its option choice "divine-order"');
    const unused = JSON.parse(JSON.stringify(clericData)) as typeof broken;
    unused.features.find((f) => f.name === 'Divine Order: Protector')!.uses = [];
    expect(ClassDefinitionSchema.safeParse(unused).success).toBe(false);
  });

  it('has the minimum of +1 for a low Wisdom', () => {
    const template = cleric({
      'cleric.divine-order': 'thaumaturge',
      'cleric.feat-4.increase': { strength: 2 },
    });
    (template.abilities as Record<string, number>).wisdom = 10;
    (template.abilities as Record<string, number>).intelligence = 15;
    const bundle = bundleOf(template);
    const bonuses = characterBuild(bundle.creatures.get('cleric')!, bundle)!.contributions.filter(
      (c) => c.target === 'check-bonus',
    );
    expect(bonuses.map((c) => (c.target === 'check-bonus' ? c.value : undefined))).toEqual([1, 1]);
  });

  it('asks for a Divine Order from level 1 and the subclass from level 3', () => {
    expect(problemsOf(cleric({ 'cleric.divine-order': 'priest' }))).toContain(
      'cleric.divine-order: choose one of protector, thaumaturge',
    );
    expect(
      problemsOf(cleric({ 'cleric.feat-4': undefined, 'cleric.feat-4.increase': undefined }, 2)),
    ).toContain('cleric.subclass: Cleric asks for this choice from character level 3, not 2');
  });
});

describe('Wizard and Evoker (C3e)', () => {
  it('builds a level-5 Evoker with Scholar Expertise and every feature labelled', () => {
    const template = wizard();
    expect(problemsOf(template)).toEqual([]);
    const bundle = bundleOf(template);
    const evoker = bundle.creatures.get('wizard')!;
    const build = characterBuild(evoker, bundle)!;
    expect(build.spellFeatures.has('spellcasting')).toBe(true);
    expect(build.spellFeatures.has('potent-cantrip')).toBe(true);
    expect(build.spellFeatures.has('ritual-adept')).toBe(true);
    expect(
      build.features.map(
        (f) => `${f.feature.name}@${f.feature.level}:${f.feature.automation.status}`,
      ),
    ).toEqual([
      'Skill Proficiencies@1:applied',
      'Spellcasting@1:applied',
      'Ritual Adept@1:applied',
      'Arcane Recovery@1:applied',
      'Scholar@2:applied',
      'Wizard Subclass@3:applied',
      'Evocation Savant@3:calculated',
      'Potent Cantrip@3:applied',
      'Ability Score Improvement@4:applied',
      'Memorize Spell@5:applied',
      'Evocation Savant@5:calculated',
    ]);
    const stats = creatureStatistics(evoker, bundle);
    expect(stats.abilities?.intelligence).toBe(18);
    // Arcana with Expertise: Intelligence 4 + twice the Proficiency Bonus of 3.
    expect(
      totalOf(abilityCheckModifiers(stats, { ability: 'intelligence', skill: 'arcana' })),
    ).toBe(10);
    expect(
      totalOf(abilityCheckModifiers(stats, { ability: 'intelligence', skill: 'history' })),
    ).toBe(7);
    // The 3 lb spellbook is carried weight.
    const lines = characterLoad(evoker, bundle)!.carried.lines.map((l) => l.label);
    expect(lines).toContain('Spellbook');
  });

  it('limits Scholar to its skills the Wizard is proficient in, from level 2', () => {
    // Stealth is a proficiency (Criminal) but not on Scholar's list.
    expect(problemsOf(wizard({ 'wizard.scholar': ['stealth'] }))).toContain(
      'wizard.scholar: choose 1 different skill from arcana, history, investigation, medicine, nature, religion',
    );
    expect(problemsOf(wizard({ 'wizard.scholar': ['nature'] }))).toContain(
      'wizard.scholar: Expertise in Nature needs proficiency in it',
    );
    expect(
      problemsOf(
        wizard(
          {
            'wizard.subclass': undefined,
            'wizard.feat-4': undefined,
            'wizard.feat-4.increase': undefined,
          },
          1,
        ),
      ),
    ).toEqual(['wizard.scholar: Wizard asks for this choice from character level 2, not 1']);
  });
});

describe('Channel Divinity and Arcane Recovery (C3f)', () => {
  it('gives Channel Divinity 2 uses from level 2 (Cleric Features, p. 36)', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const later: Record<string, unknown> = {};
      if (level < 3) later['cleric.subclass'] = undefined;
      if (level < 4) {
        later['cleric.feat-4'] = undefined;
        later['cleric.feat-4.increase'] = undefined;
      }
      const bundle = bundleOf(cleric(later, level));
      const resources = characterBuild(bundle.creatures.get('cleric')!, bundle)!.resources;
      expect(
        resources.map((r) => [r.resource.id, r.uses]),
        `level ${level}`,
      ).toEqual(level < 2 ? [] : [['channel-divinity', 2]]);
      if (level >= 2) {
        // One use back on a Short Rest, all on a Long Rest (p. 37).
        expect(resources[0]!.resource.recovery).toEqual({ shortRest: 'one', longRest: 'all' });
      }
    }
  });

  it('gives Arcane Recovery one use per Long Rest and half the Wizard level in slot levels', () => {
    // Half the Wizard level, rounded up (p. 78): 1, 1, 2, 2, 3.
    const expected: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3 };
    for (const level of [1, 2, 3, 4, 5]) {
      const later: Record<string, unknown> = {};
      if (level < 2) later['wizard.scholar'] = undefined;
      if (level < 3) later['wizard.subclass'] = undefined;
      if (level < 4) {
        later['wizard.feat-4'] = undefined;
        later['wizard.feat-4.increase'] = undefined;
      }
      const bundle = bundleOf(wizard(later, level));
      const [recovery] = characterBuild(bundle.creatures.get('wizard')!, bundle)!.resources;
      expect(recovery!.resource.id).toBe('arcane-recovery');
      expect([recovery!.uses, recovery!.amount], `level ${level}`).toEqual([1, expected[level]]);
      expect(recovery!.resource.recovery).toEqual({ shortRest: 'none', longRest: 'all' });
    }
  });
});

describe('the Wizard spellbook item (C3e)', () => {
  it('is a 3 lb Wizard focus with no SRD price, written as null', () => {
    const parsed = ItemDefinitionSchema.parse(spellbook);
    expect(parsed).toMatchObject({ kind: 'focus', weightLb: 3, costCp: null });
    expect(parsed.kind === 'focus' && parsed.focus.type).toBe('spellbook');
    const { costCp: _cost, ...withoutPrice } = spellbook;
    expect(ItemDefinitionSchema.safeParse(withoutPrice).success).toBe(false);
  });
});

describe('Spellcasting (C3g)', () => {
  const ids = (spells: readonly KnownSpell[]) => spells.map((s) => s.spell.id);
  const castingOf = (template: Record<string, unknown>) => {
    const bundle = bundleOf(template);
    return characterBuild(bundle.creatures.get(String(template.id))!, bundle)!.spellcasting;
  };
  /** A Cleric of `level` without the answers of later levels. */
  const clericAt = (level: number, choices: Record<string, unknown> = {}) =>
    cleric(
      {
        ...(level < 3 ? { 'cleric.subclass': undefined } : {}),
        ...(level < 4 ? { 'cleric.feat-4': undefined, 'cleric.feat-4.increase': undefined } : {}),
        ...choices,
      },
      level,
    );
  const wizardAt = (level: number, choices: Record<string, unknown> = {}) =>
    wizard(
      {
        ...(level < 2 ? { 'wizard.scholar': undefined } : {}),
        ...(level < 3 ? { 'wizard.subclass': undefined } : {}),
        ...(level < 4 ? { 'wizard.feat-4': undefined, 'wizard.feat-4.increase': undefined } : {}),
        ...choices,
      },
      level,
    );
  const PREPARED = ['shield-of-faith', 'guiding-bolt', 'healing-word', 'command', 'sanctuary'];
  const BOOK = [
    'detect-magic',
    'feather-fall',
    'mage-armor',
    'magic-missile',
    'sleep',
    'thunderwave',
  ];

  it("derives a level-5 Life Domain Cleric's spells, slots and numbers from the final Wisdom", () => {
    const [casting, ...others] = castingOf(cleric());
    expect(others).toEqual([]);
    expect(casting).toMatchObject({
      key: 'cleric',
      label: 'Cleric',
      provenance: 'srd-5.2.1',
      list: 'cleric',
      // Cleric Features table, level 5 (p. 36): 4, 3 and 2 slots of levels 1 to 3.
      slots: [4, 3, 2],
    });
    expect(casting!.spellbook).toBeUndefined();
    expect(ids(casting!.cantrips)).toEqual(['guidance', 'sacred-flame', 'thaumaturgy', 'light']);
    expect(casting!.cantrips[0]!.source).toEqual({
      label: 'Cleric',
      provenance: 'srd-5.2.1',
      choice: 'cleric.cantrips',
    });
    // Nine chosen (the Prepared Spells column), then the Life Domain's six (p. 40), which do not
    // count against them (p. 37).
    expect(
      casting!.prepared.map((s) => `${s.spell.id}:${s.alwaysPrepared}:${s.source.label}`),
    ).toEqual([
      'shield-of-faith:false:Cleric',
      'guiding-bolt:false:Cleric',
      'healing-word:false:Cleric',
      'command:false:Cleric',
      'sanctuary:false:Cleric',
      'spiritual-weapon:false:Cleric',
      'hold-person:false:Cleric',
      'spirit-guardians:false:Cleric',
      'dispel-magic:false:Cleric',
      'aid:true:Life Domain Spells',
      'bless:true:Life Domain Spells',
      'cure-wounds:true:Life Domain Spells',
      'lesser-restoration:true:Life Domain Spells',
      'mass-healing-word:true:Life Domain Spells',
      'revivify:true:Life Domain Spells',
    ]);
    expect(casting!.prepared.every((s) => s.spell.provenance === 'srd-5.2.1')).toBe(true);
    // Wisdom 17 after the level 4 increase (+3) and Proficiency Bonus +3 (p. 106).
    expect(casting!.numbers.saveDc).toEqual({
      total: 14,
      parts: [
        { value: 8, label: 'Base spell save DC', provenance: 'srd-5.2.1' },
        { value: 3, label: 'Wisdom modifier (spellcasting ability)', provenance: 'srd-5.2.1' },
        { value: 3, label: 'Proficiency Bonus', provenance: 'srd-5.2.1' },
      ],
    });
    expect(casting!.numbers.attackBonus.total).toBe(6);
  });

  it('follows the Cleric Features table level by level, with numbers from the scores then', () => {
    // [cantrips, prepared chosen, slots, save DC, attack]: Wisdom 15 (+2) until the level 4
    // increase makes it 17 (+3); Proficiency Bonus +2, then +3 at level 5.
    const expected: Record<number, [number, number, number[], number, number]> = {
      1: [3, 4, [2], 12, 4],
      2: [3, 5, [3], 12, 4],
      3: [3, 6, [4, 2], 12, 4],
      4: [4, 7, [4, 3], 13, 5],
      5: [4, 9, [4, 3, 2], 14, 6],
    };
    for (const level of [1, 2, 3, 4, 5]) {
      const [casting] = castingOf(clericAt(level));
      expect(
        [
          casting!.cantrips.length,
          casting!.prepared.filter((s) => !s.alwaysPrepared).length,
          casting!.slots,
          casting!.numbers.saveDc.total,
          casting!.numbers.attackBonus.total,
        ],
        `level ${level}`,
      ).toEqual(expected[level]);
    }
  });

  it('prepares Cleric spells of the list, of levels with slots, in the numbers of the table', () => {
    const prepared = (last: string, count: number) => ({
      'cleric.prepared': [...PREPARED, 'spiritual-weapon', 'hold-person']
        .slice(0, count - 1)
        .concat(last),
    });
    expect(problemsOf(clericAt(1, prepared('hold-person', 4)))).toEqual([
      'cleric.prepared: Hold Person is a level 2 spell; choose spells of level 1 or lower',
    ]);
    expect(problemsOf(clericAt(3, prepared('hold-person', 6)))).toEqual([]);
    expect(problemsOf(clericAt(4, prepared('spirit-guardians', 7)))).toEqual([
      'cleric.prepared: Spirit Guardians is a level 3 spell; choose spells of level 2 or lower',
    ]);
    expect(problemsOf(clericAt(1, prepared('guidance', 4)))).toEqual([
      'cleric.prepared: Guidance is a cantrip; choose level 1+ spells',
    ]);
    expect(problemsOf(clericAt(1, prepared('magic-missile', 4)))).toEqual([
      'cleric.prepared: Magic Missile is not on the Cleric spell list',
    ]);
    expect(problemsOf(clericAt(1, prepared('wish', 4)))).toEqual([
      'cleric.prepared: "wish" is not a defined spell',
    ]);
    expect(problemsOf(clericAt(1, prepared('shield-of-faith', 4)))).toEqual([
      'cleric.prepared: give a list of 4 different spell ids',
    ]);
    expect(problemsOf(clericAt(2, { 'cleric.prepared': PREPARED.slice(0, 4) }))).toEqual([
      'cleric.prepared: give a list of 5 different spell ids',
    ]);
    expect(
      problemsOf(clericAt(1, { 'cleric.cantrips': ['guidance', 'sacred-flame', 'bless'] })),
    ).toEqual(['cleric.cantrips: Bless is a level 1 spell; choose cantrips']);
    expect(
      problemsOf(clericAt(4, { 'cleric.cantrips': ['guidance', 'sacred-flame', 'thaumaturgy'] })),
    ).toEqual(['cleric.cantrips: give a list of 4 different spell ids']);
    expect(problemsOf(clericAt(1, { 'cleric.cantrips': undefined }))).toEqual([
      'cleric.cantrips: give a list of 3 different spell ids',
    ]);
  });

  it('keeps Life Domain spells always prepared from level 3, outside the number prepared', () => {
    const withBless = (count: number) => ({
      'cleric.prepared': ['bless', ...PREPARED, 'spiritual-weapon'].slice(0, count),
    });
    expect(problemsOf(clericAt(2, withBless(5)))).toEqual([]);
    expect(problemsOf(clericAt(3, withBless(6)))).toEqual([
      'cleric.prepared: Bless is always prepared by Life Domain Spells; choose another',
    ]);
    const always = (level: number) =>
      ids(castingOf(clericAt(level))[0]!.prepared.filter((s) => s.alwaysPrepared));
    expect(always(2)).toEqual([]);
    expect(always(3)).toEqual(['aid', 'bless', 'cure-wounds', 'lesser-restoration']);
    expect(always(5)).toHaveLength(6);
  });

  it('gives a Thaumaturge one more Cleric cantrip', () => {
    const thaumaturge = { 'cleric.divine-order': 'thaumaturge' };
    expect(ids(castingOf(clericAt(1, thaumaturge))[0]!.cantrips)).toEqual([
      'guidance',
      'sacred-flame',
      'thaumaturgy',
      'light',
    ]);
    expect(castingOf(clericAt(5, thaumaturge))[0]!.cantrips).toHaveLength(5);
    expect(
      problemsOf(
        clericAt(1, {
          ...thaumaturge,
          'cleric.cantrips': ['guidance', 'sacred-flame', 'thaumaturgy'],
        }),
      ),
    ).toEqual(['cleric.cantrips: give a list of 4 different spell ids']);
    expect(
      problemsOf(
        clericAt(1, { 'cleric.cantrips': ['guidance', 'sacred-flame', 'thaumaturgy', 'light'] }),
      ),
    ).toEqual(['cleric.cantrips: give a list of 3 different spell ids']);
  });

  it('keeps levels 6 to 20 valid with a coverage note, and checks no spells there', () => {
    for (const level of [6, 7, 20]) {
      const template = clericAt(level);
      expect(problemsOf(template), `level ${level}`).toEqual([]);
      const bundle = bundleOf(template);
      const build = characterBuild(bundle.creatures.get('cleric')!, bundle)!;
      expect(build.spellcasting).toEqual([]);
      expect(build.coverage).toContain(
        `Cleric spells: cantrips, prepared spells and slots are defined through level 5; a level ${level} Cleric's spells are not checked yet`,
      );
    }
    expect(problemsOf(clericAt(7, clericSpells(5)))).toEqual([
      'cleric.cantrips: the spells of a level 7 Cleric are not defined yet (Spellcasting is defined through level 5)',
      'cleric.prepared: the spells of a level 7 Cleric are not defined yet (Spellcasting is defined through level 5)',
    ]);
  });

  it("derives a level-5 Evoker's spellbook, prepared spells and numbers from the final Intelligence", () => {
    const [casting] = castingOf(wizard());
    expect(casting).toMatchObject({
      key: 'wizard',
      label: 'Wizard',
      list: 'wizard',
      slots: [4, 3, 2],
    });
    expect(ids(casting!.cantrips)).toEqual(['light', 'mage-hand', 'ray-of-frost', 'fire-bolt']);
    // Six level 1 spells and two at each of levels 2 to 5 (p. 78), then Evocation Savant's free
    // spells (p. 82).
    expect(casting!.spellbook!.map((s) => `${s.spell.id}:${s.source.label}`)).toEqual([
      ...(wizardSpells(5)['wizard.spellbook'] as string[]).map((id) => `${id}:Wizard`),
      'scorching-ray:Evoker (Wizard)',
      'shatter:Evoker (Wizard)',
      'fireball:Evoker (Wizard)',
    ]);
    expect(ids(casting!.prepared)).toEqual(wizardSpells(5)['wizard.prepared']);
    expect(casting!.prepared.some((s) => s.alwaysPrepared)).toBe(false);
    // Intelligence 18 (+4) and Proficiency Bonus +3: DC 15, attack +7.
    expect([casting!.numbers.saveDc.total, casting!.numbers.attackBonus.total]).toEqual([15, 7]);
    expect(casting!.numbers.ability).toBe('intelligence');
  });

  it('adds spellbook spells only of levels the Wizard had slots for when adding them', () => {
    expect(
      problemsOf(wizardAt(2, { 'wizard.spellbook': [...BOOK, 'shield', 'misty-step'] })),
    ).toEqual([
      'wizard.spellbook: Misty Step is a level 2 spell; choose spells of level 1 or lower',
    ]);
    // Only the two spells added at level 3 can be level 2.
    expect(
      problemsOf(
        wizardAt(3, {
          'wizard.spellbook': [...BOOK, 'shield', 'misty-step', 'web', 'invisibility'],
        }),
      ),
    ).toEqual([
      'wizard.spellbook: 3 spells of level 2+, but only 2 could be added at levels with level 2 slots (the first 6 are level 1, then 2 a level)',
    ]);
    // Only the two added at level 5 can be level 3.
    const book = (wizardSpells(5)['wizard.spellbook'] as string[]).map((id) =>
      id === 'web' ? 'lightning-bolt' : id,
    );
    expect(problemsOf(wizardAt(5, { 'wizard.spellbook': book }))).toEqual([
      'wizard.spellbook: 3 spells of level 3+, but only 2 could be added at levels with level 3 slots (the first 6 are level 1, then 2 a level)',
    ]);
    expect(problemsOf(wizardAt(1, { 'wizard.spellbook': BOOK.slice(0, 5) }))).toEqual([
      'wizard.spellbook: give a list of 6 different spell ids',
    ]);
  });

  it('prepares Wizard spells from the spellbook, Evocation Savant spells included', () => {
    expect(
      problemsOf(
        wizardAt(1, { 'wizard.prepared': ['magic-missile', 'mage-armor', 'sleep', 'shield'] }),
      ),
    ).toEqual(['wizard.prepared: Shield is not in the spellbook']);
    const prepared = wizardSpells(3)['wizard.prepared'] as string[];
    expect(
      problemsOf(wizardAt(3, { 'wizard.prepared': [...prepared.slice(0, 5), 'scorching-ray'] })),
    ).toEqual([]);
  });

  it("checks Evocation Savant's free spells: Evocation of level 2 or lower, one of level 3 at 5", () => {
    const savant = (picks: string[]) =>
      problemsOf(wizardAt(3, { 'wizard.subclass.savant': picks }));
    expect(savant(['scorching-ray', 'misty-step'])).toEqual([
      'wizard.subclass.savant: Misty Step is not of the evocation school',
    ]);
    // Conjuration in its description (p. 132), though the Wizard Spell List prints Evocation.
    expect(savant(['scorching-ray', 'flaming-sphere'])).toEqual([
      'wizard.subclass.savant: Flaming Sphere is not of the evocation school',
    ]);
    expect(savant(['scorching-ray', 'fireball'])).toEqual([
      'wizard.subclass.savant: Fireball is a level 3 spell; choose spells of level 2 or lower',
    ]);
    expect(savant(['scorching-ray', 'fire-bolt'])).toEqual([
      'wizard.subclass.savant: Fire Bolt is a cantrip; choose level 1+ spells',
    ]);
    // A free spell is not also one of the spellbook's own.
    expect(savant(['magic-missile', 'shatter'])).toEqual([
      'wizard.spellbook: Magic Missile is already added by Evoker (Wizard); choose another',
    ]);
    // The level 5 free spell may not repeat a level 3 one (review of PR 47).
    const withoutFireball = (wizardSpells(5)['wizard.prepared'] as string[]).map((id) =>
      id === 'fireball' ? 'shield' : id,
    );
    for (const repeat of ['shatter', 'scorching-ray']) {
      const name = repeat === 'shatter' ? 'Shatter' : 'Scorching Ray';
      expect(
        problemsOf(
          wizardAt(5, { 'wizard.prepared': withoutFireball, 'wizard.subclass.savant-5': [repeat] }),
        ),
      ).toEqual([
        `wizard.subclass.savant-5: ${name} is already added to the spellbook by Evoker (Wizard) (wizard.subclass.savant); choose another`,
      ]);
    }
    const distinct = wizardAt(5, {
      'wizard.prepared': withoutFireball,
      'wizard.subclass.savant-5': ['lightning-bolt'],
    });
    expect(problemsOf(distinct)).toEqual([]);
    const book = castingOf(distinct)[0]!.spellbook!;
    expect(book).toHaveLength(17);
    expect(new Set(ids(book)).size).toBe(17);
    expect(book.slice(14).map((s) => [s.spell.id, s.source.choice])).toEqual([
      ['scorching-ray', 'wizard.subclass.savant'],
      ['shatter', 'wizard.subclass.savant'],
      ['lightning-bolt', 'wizard.subclass.savant-5'],
    ]);
    expect(problemsOf(wizardAt(4, { 'wizard.subclass.savant-5': ['fireball'] }))).toEqual([
      'wizard.subclass.savant-5: Evoker (Wizard) asks for this choice from character level 5, not 4',
    ]);
    // Without the level 5 free spell, Fireball is not in the book to be prepared.
    expect(problemsOf(wizardAt(5, { 'wizard.subclass.savant-5': undefined }))).toEqual([
      'wizard.subclass.savant-5: no answer for Evoker (Wizard)',
      'wizard.prepared: Fireball is not in the spellbook',
    ]);
    const prepared = (wizardSpells(5)['wizard.prepared'] as string[]).map((id) =>
      id === 'fireball' ? 'lightning-bolt' : id,
    );
    expect(
      problemsOf(
        wizardAt(5, {
          'wizard.subclass.savant-5': ['lightning-bolt'],
          'wizard.prepared': prepared,
        }),
      ),
    ).toEqual([]);
  });

  it('gives Magic Initiate its own cantrips and always-prepared spell, with its chosen ability', () => {
    const acolyte = (choices: Record<string, unknown> = {}) => {
      const template = clericAt(1, {
        'background.ability-scores': { wisdom: 2, charisma: 1 },
        'background.tool': undefined,
        'background.feat.ability': 'charisma',
        'background.feat.cantrips': ['light', 'spare-the-dying'],
        'background.feat.spell': ['bless'],
        'cleric.skills': ['history', 'medicine'],
        ...choices,
      });
      (template.character as Record<string, unknown>).background = 'acolyte';
      return template;
    };
    expect(problemsOf(acolyte())).toEqual([]);
    const [initiate, clericCasting] = castingOf(acolyte());
    expect(initiate).toMatchObject({
      key: 'background.feat',
      label: 'Magic Initiate (Acolyte background)',
      provenance: 'srd-5.2.1',
      list: 'cleric',
      slots: [],
    });
    expect(ids(initiate!.cantrips)).toEqual(['light', 'spare-the-dying']);
    expect(initiate!.prepared.map((s) => [s.spell.id, s.alwaysPrepared, s.source.choice])).toEqual([
      ['bless', true, 'background.feat.spell'],
    ]);
    // Charisma 12 + 1 = 13 (+1) for the feat's spells; Wisdom 15 + 2 = 17 (+3) for the Cleric's.
    expect([initiate!.numbers.ability, initiate!.numbers.saveDc.total]).toEqual(['charisma', 11]);
    expect(initiate!.numbers.attackBonus.total).toBe(3);
    expect(clericCasting!.numbers.saveDc.total).toBe(13);
    expect(problemsOf(acolyte({ 'background.feat.cantrips': ['light', 'fire-bolt'] }))).toEqual([
      'background.feat.cantrips: Fire Bolt is not on the Cleric spell list',
    ]);
    expect(problemsOf(acolyte({ 'background.feat.spell': ['spiritual-weapon'] }))).toEqual([
      'background.feat.spell: Spiritual Weapon is a level 2 spell; choose level 1 spells',
    ]);
    expect(problemsOf(acolyte({ 'background.feat.spell': ['guidance'] }))).toEqual([
      'background.feat.spell: Guidance is a cantrip; choose level 1 spells',
    ]);
  });

  it('validates spell definitions, Spellcasting data and spell choices', () => {
    const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
      result.success ? [] : result.error!.issues.map((i) => i.message);
    expect(issues(SpellDefinitionSchema.safeParse(blessSpell))).toEqual([]);
    expect(issues(SpellDefinitionSchema.safeParse({ ...blessSpell, ritual: true }))).toEqual([
      'ritual must match the Ritual tag in the Casting Time entry',
    ]);
    expect(
      issues(SpellDefinitionSchema.safeParse({ ...blessSpell, concentration: false })),
    ).toEqual(['concentration must match the Duration entry']);
    expect(
      issues(SpellDefinitionSchema.safeParse({ ...blessSpell, classes: ['cleric', 'cleric'] })),
    ).toEqual(['a class is listed twice']);

    const withSpellcasting = (changes: Record<string, unknown>, choices?: unknown[]) =>
      issues(
        ClassDefinitionSchema.safeParse({
          ...clericData,
          ...(choices ? { choices } : {}),
          spellcasting: { ...clericData.spellcasting, ...changes },
        }),
      );
    expect(withSpellcasting({})).toEqual([]);
    expect(withSpellcasting({ feature: 'Spellcraft' })).toEqual(['no feature named "Spellcraft"']);
    expect(
      withSpellcasting({
        prepared: [...clericData.spellcasting.prepared, { level: 6, value: 10 }],
      }),
    ).toEqual(['a breakpoint is past featuresThroughLevel']);
    expect(withSpellcasting({ slots: [...clericData.spellcasting.slots].reverse() })).toContain(
      'slots of a spell level start no earlier than the level below',
    );
    expect(
      withSpellcasting({}, [
        ...clericData.choices,
        { id: 'cantrips', kind: 'skill', count: 1, from: ['history', 'insight'] },
      ]),
    ).toContain('"cantrips" is the answer key of the class\'s spells');

    const feat = (choices: unknown[], benefits = magicInitiateFeat.benefits) =>
      issues(FeatDefinitionSchema.safeParse({ ...magicInitiateFeat, choices, benefits }));
    const [list, ability, cantrips, spell] = magicInitiateFeat.choices;
    expect(feat([list, ability, cantrips, spell])).toEqual([]);
    const { abilityChoice: _ability, ...noAbility } = cantrips as Record<string, unknown>;
    expect(feat([list, ability, noAbility, spell])).toEqual([
      'a spell choice gives exactly one of abilityChoice and into',
    ]);
    expect(feat([list, ability, { ...cantrips, maxLevel: 2 }, spell])).toEqual([
      'a spell choice gives exactly one of level and maxLevel',
    ]);
    expect(feat([list, ability, { ...cantrips, listChoice: 'ability' }, spell])).toEqual([
      'spell list choice "ability" is not an option choice',
    ]);
    expect(
      feat([list, ability, cantrips, { ...spell, abilityChoice: undefined, into: 'spellbook' }]),
    ).toEqual(['only a subclass can add spells to its class spellbook']);
    expect(
      feat(
        [list, ability, cantrips, spell],
        magicInitiateFeat.benefits.map((b, i) =>
          i === 0 ? { ...b, grants: [{ kind: 'always-prepared', spells: ['bless'] }] } : b,
        ),
      ),
    ).toEqual(['only a class or subclass feature can grant always-prepared']);
  });
});
