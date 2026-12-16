import { describe, expect, it } from 'vitest';
import { abilityCheckModifiers, totalOf } from '@btb/rules';
import {
  characterArmorTraining,
  characterBuild,
  characterDefenses,
  characterLoad,
  characterWeaponAttacks,
  ClassDefinitionSchema,
  creatureStatistics,
  ItemDefinitionSchema,
  loadContent,
  type ContentBundle,
} from '../src';
import chainMail from '../../../content/items/chain-mail.json';
import dagger from '../../../content/items/dagger.json';
import longsword from '../../../content/items/longsword.json';
import mace from '../../../content/items/mace.json';
import spellbook from '../../../content/items/spellbook.json';
import clericData from '../../../content/classes/cleric.json';
import { classFiles, creatureData, criminalRogueData, originFiles } from './fixtures';

/**
 * Cleric (SRD 5.2.1 pp. 36 to 38) with the Life Domain (p. 40) and Wizard (pp. 77 to 79) with the
 * Evoker (p. 82), features other than spells through level 5 (C3e), and the Wizard's spellbook
 * (p. 78). Expected numbers are worked out by hand from the SRD text.
 */

const ITEMS = [chainMail, dagger, longsword, mace, spellbook];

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
function cleric(choices: Record<string, unknown> = {}, level = 5) {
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
    expect(build.coverage).toEqual([]);
    expect(
      build.features.map(
        (f) => `${f.feature.name}@${f.feature.level}:${f.feature.automation.status}`,
      ),
    ).toEqual([
      'Skill Proficiencies@1:applied',
      'Spellcasting@1:unavailable',
      'Divine Order: Protector@1:applied',
      'Channel Divinity@2:unavailable',
      'Cleric Subclass@3:applied',
      'Disciple of Life@3:unavailable',
      'Life Domain Spells@3:unavailable',
      'Preserve Life@3:unavailable',
      'Ability Score Improvement@4:applied',
      'Sear Undead@5:unavailable',
      'Life Domain Spells@5:unavailable',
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
            'Divine Order: Thaumaturge:calculated:Cleric:srd-5.2.1',
            'Divine Order: Thaumaturge cantrip:unavailable:Cleric:srd-5.2.1',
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
    expect(
      build.features.map(
        (f) => `${f.feature.name}@${f.feature.level}:${f.feature.automation.status}`,
      ),
    ).toEqual([
      'Skill Proficiencies@1:applied',
      'Spellcasting@1:unavailable',
      'Ritual Adept@1:unavailable',
      'Arcane Recovery@1:unavailable',
      'Scholar@2:applied',
      'Wizard Subclass@3:applied',
      'Evocation Savant@3:unavailable',
      'Potent Cantrip@3:unavailable',
      'Ability Score Improvement@4:applied',
      'Memorize Spell@5:unavailable',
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
