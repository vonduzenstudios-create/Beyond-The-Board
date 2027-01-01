import { describe, expect, it } from 'vitest';
import { abilityCheckModifiers, totalOf, ROLL_EDGES_MAX } from '@btb/rules';
import {
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  combatProfile,
  characterWeaponAttacks,
  ClassDefinitionSchema,
  creatureStatistics,
  CreatureTemplateSchema,
  loadContent,
  SubclassDefinitionSchema,
  type ContentBundle,
} from '../src';
import chainMail from '../../../content/items/chain-mail.json';
import championData from '../../../content/subclasses/champion.json';
import dagger from '../../../content/items/dagger.json';
import greatsword from '../../../content/items/greatsword.json';
import handaxe from '../../../content/items/handaxe.json';
import longbow from '../../../content/items/longbow.json';
import longsword from '../../../content/items/longsword.json';
import shortbow from '../../../content/items/shortbow.json';
import fighterData from '../../../content/classes/fighter.json';
import clericData from '../../../content/classes/cleric.json';
import wizardData from '../../../content/classes/wizard.json';
import thiefData from '../../../content/subclasses/thief.json';
import shield from '../../../content/items/shield.json';
import leather from '../../../content/items/leather-armor.json';
import {
  barbarianData,
  classFiles,
  creatureData,
  criminalRogueData,
  originFiles,
} from './fixtures';

/**
 * Class features (C3d, ADR 0031 §12): the SRD 5.2.1 Fighter (pp. 47-48) with the Champion (p. 49)
 * and the Rogue (pp. 61-63) with the Thief (p. 64), through level 5, and the General and Fighting
 * Style feats they take (pp. 87-88). Expected numbers are worked out by hand from the SRD text.
 */

const ITEMS = [
  chainMail,
  dagger,
  greatsword,
  handaxe,
  longbow,
  longsword,
  shortbow,
  shield,
  leather,
];

function load(
  creatures: Record<string, unknown>[],
  withClasses = true,
  replaceSubclass?: Record<string, unknown>,
) {
  const origins = originFiles();
  const classes = classFiles();
  if (replaceSubclass) {
    classes.subclasses = classes.subclasses.map((file) =>
      (file.data as { id: string }).id === replaceSubclass.id
        ? { path: file.path, data: replaceSubclass }
        : file,
    );
  }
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
    ...(withClasses ? { classes: classes.classes, subclasses: classes.subclasses } : {}),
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

const FIGHTER_CHOICES: Record<string, unknown> = {
  'background.ability-scores': { strength: 2, constitution: 1 },
  'background.tool': 'dice-set',
  'origin.languages': ['dwarvish', 'giant'],
  'species.skillful': ['perception'],
  'species.versatile': 'alert',
  'fighter.skills': ['acrobatics', 'survival'],
  'fighter.fighting-style': 'defense',
  'fighter.weapon-mastery': ['longsword', 'greatsword', 'longbow'],
  'fighter.weapon-mastery-4': ['handaxe'],
  'fighter.subclass': 'champion',
  'fighter.feat-4': 'ability-score-improvement',
  'fighter.feat-4.increase': { strength: 2 },
};

/**
 * A level-5 Soldier Human Champion: Standard Array for a Fighter (p. 21: Str 15, Dex 14, Con 13,
 * Int 8, Wis 10, Cha 12), +2 Str and +1 Con from Soldier, +2 Str from Ability Score Improvement:
 * Str 19, Dex 14, Con 14. Chain Mail worn, a Longbow and a Longsword carried.
 */
function fighter(
  choices: Record<string, unknown> = {},
  level = 5,
  equipment: Record<string, unknown>[] = [
    { item: 'chain-mail', equipped: true },
    { item: 'longbow' },
    { item: 'longsword' },
  ],
) {
  const answers = { ...FIGHTER_CHOICES, ...choices };
  for (const [key, value] of Object.entries(answers)) if (value === undefined) delete answers[key];
  return creatureData('champion', {
    abilities: {
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'fighter', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      equipment,
      choices: answers,
    },
  });
}

const ROGUE_CHOICES: Record<string, unknown> = {
  'rogue.skills': ['acrobatics', 'deception', 'investigation', 'perception'],
  'rogue.expertise': ['stealth', 'sleight-of-hand'],
  'rogue.language': ['dwarvish'],
  'rogue.weapon-mastery': ['dagger', 'shortbow'],
  'rogue.subclass': 'thief',
  'rogue.feat-4': 'ability-score-improvement',
  'rogue.feat-4.increase': { dexterity: 2 },
};

/**
 * A level-5 Criminal Halfling Thief: the fixture's Standard Array (Dex 15), +1 Dex from Criminal
 * and +2 Dex from Ability Score Improvement: Dex 18 (+4).
 */
function rogue(choices: Record<string, unknown> = {}, level = 5) {
  const base = criminalRogueData('thief');
  const character = base.character as Record<string, unknown>;
  const answers = {
    ...(character.choices as Record<string, unknown>),
    ...ROGUE_CHOICES,
    ...choices,
  };
  for (const [key, value] of Object.entries(answers)) if (value === undefined) delete answers[key];
  return criminalRogueData(
    'thief',
    {
      classes: [{ class: 'rogue', level }],
      species: 'halfling',
      equipment: [{ item: 'dagger' }, { item: 'shortbow' }],
      choices: answers,
    },
    { size: 'small' },
  );
}

/**
 * Features come in level order, class and subclass together (C3d review): levels never decrease,
 * at a tie the class's features come first in their declared order, and no subclass feature is
 * below level 3, when the subclass is chosen.
 */
function expectLevelOrder(
  features: readonly { feature: { level?: number | undefined }; source: string }[],
  subclass: string,
  count: number,
) {
  const levels = features.map((f) => f.feature.level ?? 1);
  expect(levels).toEqual([...levels].sort((a, b) => a - b));
  const sub = features.filter((f) => f.source === subclass);
  expect(sub).toHaveLength(count);
  expect(sub.every((f) => (f.feature.level ?? 1) >= 3)).toBe(true);
  const firstSub = features.findIndex((f) => f.source === subclass);
  const classAtThree = features.filter((f) => f.source !== subclass && f.feature.level === 3);
  expect(features.slice(firstSub - classAtThree.length, firstSub)).toEqual(classAtThree);
}

describe('Barbarian and Berserker (SRD 5.2.1 pp. 28–30)', () => {
  it('allows only melee training at both Barbarian mastery choices (#529)', () => {
    expect(
      problemsOf(barbarianData(1, [], { 'barbarian.weapon-mastery': ['longbow', 'handaxe'] })),
    ).toContain('barbarian.weapon-mastery: Longbow is not a Melee weapon');
    expect(
      problemsOf(barbarianData(4, [], { 'barbarian.weapon-mastery-4': ['shortbow'] })),
    ).toContain('barbarian.weapon-mastery-4: Shortbow is not a Melee weapon');
  });
  it.each([
    [1, 2, 2, 14, 30],
    [2, 2, 2, 14, 30],
    [3, 3, 2, 14, 30],
    [4, 3, 3, 15, 30],
    [5, 3, 3, 15, 40],
  ])(
    'derives the choices and passive benefits at level %i',
    (level, charges, masteries, ac, speed) => {
      const bundle = bundleOf(barbarianData(level));
      const actor = bundle.creatures.get('hero')!;
      const build = characterBuild(actor, bundle)!;
      expect(build.coverage).toEqual([]);
      expect(build.resources.map((r) => [r.resource.id, r.uses])).toEqual([['rage', charges]]);
      expect(build.weaponMasteries.size).toBe(masteries);
      expect(build.combatFeatures.has('extra-attack')).toBe(level >= 5);
      expect(build.combatFeatures.has('reckless-attack')).toBe(level >= 2);
      expect(build.combatFeatures.has('tactical-shift')).toBe(false);
      expect(build.skills.has('nature')).toBe(level >= 3);
      expect(
        build.features.some(
          (f) => f.feature.name === 'Frenzy' && f.feature.automation.status === 'unavailable',
        ),
      ).toBe(level >= 3);
      expect(combatProfile(actor, bundle)).toMatchObject({ armorClass: ac, speedFeet: speed });
    },
  );

  it('uses the increased Constitution for HP, carries a martial weapon and allows a shield', () => {
    const bundle = bundleOf(
      barbarianData(5, [{ item: 'shield', equipped: true }, { item: 'longsword' }]),
    );
    const actor = bundle.creatures.get('hero')!;
    const profile = combatProfile(actor, bundle)!;
    // d12 + four fixed gains of seven + five times the new Constitution modifier.
    expect(profile.hitPointMaximum).toBe(55);
    expect(profile.attacks.map((a) => a.id)).toContain('longsword');
    expect(characterDefenses(actor, bundle)!.armorClass).toMatchObject({
      total: 17,
      base: 'barbarian-unarmored-defense',
    });
  });

  it.each([
    ['chain-mail', true, 16, 30],
    ['leather-armor', true, 13, 40],
    ['chain-mail', false, 15, 40],
  ] as const)(
    'checks worn armor for each benefit (%s, equipped %s)',
    (item, equipped, armorClass, speedFeet) => {
      const bundle = bundleOf(barbarianData(5, [{ item, equipped }]));
      const actor = bundle.creatures.get('hero')!;
      expect(combatProfile(actor, bundle)).toMatchObject({ armorClass, speedFeet });
      const defenses = characterDefenses(actor, bundle)!;
      expect(defenses.armorClass.eligible.some((c) => c.id === 'barbarian-unarmored-defense')).toBe(
        !equipped,
      );
      expect(defenses.speed.parts.some((p) => p.label === 'Fast Movement')).toBe(speedFeet === 40);
    },
  );

  it('rejects duplicate skills, unsupported class skills and another class’s path', () => {
    for (const answer of [
      { 'barbarian.primal-knowledge': ['survival'] },
      { 'barbarian.skills': ['arcana', 'nature'] },
      { 'barbarian.subclass': 'champion' },
    ])
      expect(problemsOf(barbarianData(5, [], answer))).not.toEqual([]);
  });
});

describe('Fighter and Champion (C3d)', () => {
  it('builds a level-5 Champion with every feature labelled and its choices applied once', () => {
    const template = fighter();
    expect(problemsOf(template)).toEqual([]);
    const bundle = bundleOf(template);
    const champion = bundle.creatures.get('champion')!;
    const build = characterBuild(champion, bundle)!;
    expect(build.coverage).toEqual([]);
    // Every Fighter feature to level 5 and the Champion's level 3 features, each with a status.
    expect(
      build.features.map(
        (f) => `${f.feature.name}@${f.feature.level}:${f.feature.automation.status}`,
      ),
    ).toEqual([
      'Skill Proficiencies@1:applied',
      'Fighting Style@1:applied',
      'Second Wind@1:applied',
      'Weapon Mastery@1:applied',
      'Action Surge@2:applied',
      'Tactical Mind@2:applied',
      'Fighter Subclass@3:applied',
      'Improved Critical@3:applied',
      'Remarkable Athlete@3:applied',
      'Remarkable Athlete (Initiative)@3:applied',
      'Remarkable Athlete (after a Critical Hit)@3:applied',
      'Ability Score Improvement@4:applied',
      'Weapon Mastery@4:applied',
      'Extra Attack@5:applied',
      'Tactical Shift@5:applied',
    ]);
    expect(build.combatFeatures.has('tactical-mind')).toBe(true);
    expect(build.combatFeatures.has('tactical-shift')).toBe(true);
    expect(build.combatFeatures.has('remarkable-athlete')).toBe(true);
    expectLevelOrder(build.features, 'Champion (Fighter)', 4);
    // Str 15 + 2 (Soldier) + 2 (Ability Score Improvement): each increase once.
    const stats = creatureStatistics(champion, bundle);
    expect(stats.abilities).toMatchObject({ strength: 19, dexterity: 14, constitution: 14 });
    expect(build.abilities.parts.strength.map((p) => p.value)).toEqual([15, 2, 2]);
    expect([...build.skills.keys()].sort()).toEqual([
      'acrobatics',
      'athletics',
      'intimidation',
      'perception',
      'survival',
    ]);
    expect([...build.weaponMasteries.keys()]).toEqual([
      'longsword',
      'greatsword',
      'longbow',
      'handaxe',
    ]);
    expect(build.feats.map((f) => `${f.feat.id} (${f.source})`)).toEqual([
      'savage-attacker (Soldier background)',
      'alert (Human species)',
      'defense (Fighter)',
      'ability-score-improvement (Fighter)',
    ]);
    // Fighter d10: 10 + 2 at level 1, then 6 + 2 for four levels (fixed Hit Points, p. 23).
    expect(characterHitPoints(champion, bundle)!.maximum.total).toBe(44);
    // Strength (Athletics): +4 Strength, +3 Proficiency Bonus.
    expect(totalOf(abilityCheckModifiers(stats, { ability: 'strength', skill: 'athletics' }))).toBe(
      7,
    );
  });

  it('adds Defense to Armor Class only while armour is worn', () => {
    const bundle = bundleOf(fighter());
    const armored = characterDefenses(bundle.creatures.get('champion')!, bundle)!;
    // Chain Mail 16 (no Dexterity), +1 Defense.
    expect(armored.armorClass.total).toBe(17);
    expect(armored.armorClass.parts.map((p) => p.label)).toContain('Defense');

    const unarmored = bundleOf(fighter({}, 5, [{ item: 'longsword' }]));
    const plain = characterDefenses(unarmored.creatures.get('champion')!, unarmored)!;
    // 10 + Dexterity 2; Defense needs armour.
    expect(plain.armorClass.total).toBe(12);
    expect(plain.armorClass.parts.map((p) => p.label)).not.toContain('Defense');
  });

  it('leaves Armor Class and attacks unchanged without the feature', () => {
    const bundle = bundleOf(fighter({ 'fighter.fighting-style': 'great-weapon-fighting' }));
    const champion = bundle.creatures.get('champion')!;
    expect(characterDefenses(champion, bundle)!.armorClass.total).toBe(16);
    const attacks = characterWeaponAttacks(champion, bundle)!;
    // Longbow: Dexterity 2 + Proficiency Bonus 3; Longsword: Strength 4 + 3.
    expect(attacks.map((a) => [a.weapon.name, a.attackBonus.total])).toEqual([
      ['Longbow', 5],
      ['Longsword', 7],
    ]);
  });

  it('adds Archery to Ranged weapon attacks only', () => {
    const bundle = bundleOf(fighter({ 'fighter.fighting-style': 'archery' }));
    const attacks = characterWeaponAttacks(bundle.creatures.get('champion')!, bundle)!;
    expect(attacks.map((a) => [a.weapon.name, a.attackBonus.total])).toEqual([
      ['Longbow', 7],
      ['Longsword', 7],
    ]);
    expect(attacks[0]!.attackBonus.parts.at(-1)).toEqual({
      value: 2,
      label: 'Archery',
      provenance: 'srd-5.2.1',
    });
  });

  it('reserves room on the Initiative request for armor penalties at content validation', () => {
    const feature = championData.features.find(
      (f) => f.name === 'Remarkable Athlete (Initiative)',
    )!;
    const custom = (count: number) =>
      load([fighter()], true, {
        ...championData,
        features: [
          ...championData.features.filter((f) => f !== feature),
          ...Array.from({ length: count }, (_, i) => ({ ...feature, name: 'Initiative ' + i })),
        ],
      });
    expect(custom(ROLL_EDGES_MAX - 1).ok).toBe(true);
    const tooMany = custom(ROLL_EDGES_MAX);
    expect(
      !tooMany.ok &&
        tooMany.problems.some((p) =>
          p.message.includes('Too many sources of Advantage on Initiative'),
        ),
    ).toBe(true);
  });

  it('records Remarkable Athlete as Advantage on Initiative and Strength (Athletics)', () => {
    const bundle = bundleOf(fighter());
    const champion = bundle.creatures.get('champion')!;
    const advantages = characterBuild(champion, bundle)!.contributions.filter(
      (c) => c.target === 'advantage',
    );
    // Only the Initiative contribution belongs to this roll, even in trained heavy armor.
    expect(combatProfile(champion, bundle)?.initiativeEdges).toEqual([
      { effect: 'advantage', label: 'Remarkable Athlete (Initiative)', provenance: 'srd-5.2.1' },
    ]);
    expect(advantages.map((c) => (c.target === 'advantage' ? [c.label, c.on] : undefined))).toEqual(
      [
        ['Remarkable Athlete', { roll: 'ability-check', ability: 'strength', skill: 'athletics' }],
        ['Remarkable Athlete (Initiative)', { roll: 'initiative' }],
      ],
    );
    // Initiative bonus parts are unchanged: Dexterity 2 and Alert's Proficiency Bonus 3.
    expect(totalOf(characterInitiative(champion, bundle))).toBe(5);
  });

  it('asks only for the choices of the levels the character has', () => {
    const level1 = fighter(
      {
        'fighter.weapon-mastery-4': undefined,
        'fighter.subclass': undefined,
        'fighter.feat-4': undefined,
        'fighter.feat-4.increase': undefined,
        'background.ability-scores': { strength: 2, constitution: 1 },
      },
      1,
    );
    expect(problemsOf(level1)).toEqual([]);
    const bundle = bundleOf(level1);
    expect(characterBuild(bundle.creatures.get('champion')!, bundle)!.features).toHaveLength(4);

    const early = problemsOf(fighter({}, 3));
    expect(early).toContain(
      'fighter.feat-4: Fighter asks for this choice from character level 4, not 3',
    );
    expect(early).toContain(
      'fighter.feat-4.increase: Fighter asks for this choice from character level 4, not 3',
    );
    expect(early).toContain(
      'fighter.weapon-mastery-4: Fighter asks for this choice from character level 4, not 3',
    );
    expect(problemsOf(fighter({}, 2))).toContain(
      'fighter.subclass: Fighter asks for this choice from character level 3, not 2',
    );
  });

  it('requires an answer to every choice the level asks for', () => {
    const problems = problemsOf(
      fighter({ 'fighter.subclass': undefined, 'fighter.skills': undefined }),
    );
    expect(problems).toContain('fighter.skills: no answer for Fighter');
    expect(problems.some((p) => p.startsWith('fighter.subclass: choose a Fighter subclass'))).toBe(
      true,
    );
    expect(problemsOf(fighter({ 'fighter.subclass': 'thief' }))).toContain(
      'fighter.subclass: choose a Fighter subclass by its id; "thief" is not one',
    );
  });

  it('flags levels past the defined features without rejecting the character', () => {
    const template = fighter({}, 7);
    expect(problemsOf(template)).toEqual([]);
    const bundle = bundleOf(template);
    const build = characterBuild(bundle.creatures.get('champion')!, bundle)!;
    expect(build.coverage).toEqual([
      'Fighter: features are defined through level 5; levels 6 to 7 are not built yet',
      'Champion: features are defined through level 5; levels 6 to 7 are not built yet',
      'Second Wind: uses are defined through level 5, not 7',
      'Action Surge: uses are defined through level 5, not 7',
    ]);
    expect(Math.max(...build.features.map((f) => f.feature.level ?? 1))).toBe(5);
  });

  it('checks feat categories, prerequisites and repeats', () => {
    expect(problemsOf(fighter({ 'fighter.fighting-style': 'alert' }))).toContain(
      'fighter.fighting-style: choose a fighting-style feat, not "alert"',
    );
    // A Fighter has the Fighting Style feature, so a level 4 feat may be another Fighting Style.
    expect(
      problemsOf(fighter({ 'fighter.feat-4': 'archery', 'fighter.feat-4.increase': undefined })),
    ).toEqual([]);
    // A feat without "Repeatable" is taken once (p. 87).
    expect(
      problemsOf(fighter({ 'fighter.feat-4': 'defense', 'fighter.feat-4.increase': undefined })),
    ).toContain('Defense can be taken only once');
    // The Ability Score Improvement increase obeys its pattern and the maximum of 20.
    expect(problemsOf(fighter({ 'fighter.feat-4.increase': { strength: 1 } }))).toContain(
      'fighter.feat-4.increase: increases must be +2 or +1/+1 to different abilities',
    );
    expect(
      problemsOf(
        fighter(
          {
            'background.ability-scores': { strength: 2, dexterity: 1 },
            'fighter.feat-4.increase': { strength: 2 },
          },
          5,
        ),
      ).length,
    ).toBe(0);
  });

  it('keeps Weapon Mastery kinds different and real weapons', () => {
    expect(problemsOf(fighter({ 'fighter.weapon-mastery-4': ['longsword'] }))).toContain(
      'fighter.weapon-mastery-4: Longsword is already chosen for Fighter',
    );
    expect(problemsOf(fighter({ 'fighter.weapon-mastery-4': ['chain-mail'] }))).toContain(
      'fighter.weapon-mastery-4: "chain-mail" is not a weapon',
    );
  });
});

describe('class resources (C3f)', () => {
  /** The level's Fighter answers: no choice of a later level. */
  function fighterAt(level: number) {
    const later: Record<string, unknown> = {};
    if (level < 3) later['fighter.subclass'] = undefined;
    if (level < 4) {
      later['fighter.weapon-mastery-4'] = undefined;
      later['fighter.feat-4'] = undefined;
      later['fighter.feat-4.increase'] = undefined;
    }
    return fighter(later, level);
  }

  it('gives Second Wind and Action Surge their uses at each level (Fighter Features, p. 47)', () => {
    const expected: Record<number, [string, number][]> = {
      1: [['second-wind', 2]],
      2: [
        ['second-wind', 2],
        ['action-surge', 1],
      ],
      3: [
        ['second-wind', 2],
        ['action-surge', 1],
      ],
      4: [
        ['second-wind', 3],
        ['action-surge', 1],
      ],
      5: [
        ['second-wind', 3],
        ['action-surge', 1],
      ],
    };
    for (const level of [1, 2, 3, 4, 5]) {
      const bundle = bundleOf(fighterAt(level));
      const build = characterBuild(bundle.creatures.get('champion')!, bundle)!;
      expect(build.combatFeatures.has('tactical-mind')).toBe(level >= 2);
      expect(
        build.resources.map((r) => [r.resource.id, r.uses]),
        `level ${level}`,
      ).toEqual(expected[level]);
    }
    const bundle = bundleOf(fighterAt(5));
    const [secondWind, actionSurge] = characterBuild(
      bundle.creatures.get('champion')!,
      bundle,
    )!.resources;
    // Second Wind: one use back on a Short Rest, all on a Long Rest (p. 48).
    expect(secondWind!.resource.recovery).toEqual({ shortRest: 'one', longRest: 'all' });
    // Action Surge: usable again after a Short or Long Rest (p. 48).
    expect(actionSurge!.resource.recovery).toEqual({ shortRest: 'all', longRest: 'all' });
    expect(secondWind!.source).toBe('Fighter');
    expect(secondWind!.provenance).toBe('srd-5.2.1');
    expect(secondWind!.resource.reference).toEqual({ document: 'srd-5.2.1', page: 48 });
    // The combat actions spend the same counters.
    const statuses = characterBuild(bundle.creatures.get('champion')!, bundle)!
      .features.filter((f) => ['Second Wind', 'Action Surge'].includes(f.feature.name))
      .map((f) => f.feature.automation.status);
    expect(statuses).toEqual(['applied', 'applied']);
  });

  it('gives no resource numbers past the defined levels, with a coverage note', () => {
    const bundle = bundleOf(fighter({}, 7));
    const build = characterBuild(bundle.creatures.get('champion')!, bundle)!;
    expect(build.resources).toEqual([]);
    expect(build.coverage).toContain('Second Wind: uses are defined through level 5, not 7');
    expect(build.coverage).toContain('Action Surge: uses are defined through level 5, not 7');
  });

  it('rejects resource breakpoints that do not fit the class', () => {
    const issues = (change: (resources: Record<string, unknown>[]) => void) => {
      const copy = JSON.parse(JSON.stringify(fighterData)) as Record<string, unknown>;
      change(copy.resources as Record<string, unknown>[]);
      const result = ClassDefinitionSchema.safeParse(copy);
      return result.success ? [] : result.error.issues.map((i) => i.message);
    };
    expect(issues(() => undefined)).toEqual([]);
    expect(
      issues((r) => {
        r[0]!.uses = [
          { level: 1, value: 3 },
          { level: 4, value: 2 },
        ];
      }),
    ).toContain('breakpoints go up in level, and their values never go down');
    expect(
      issues((r) => {
        r[1]!.uses = [{ level: 1, value: 1 }];
      }),
    ).toContain("uses start at the feature's level 2, not 1");
    expect(
      issues((r) => {
        r[0]!.uses = [
          { level: 1, value: 2 },
          { level: 10, value: 4 },
        ];
      }),
    ).toContain('a breakpoint is past featuresThroughLevel');
    expect(
      issues((r) => {
        r[0]!.feature = 'Second Breath';
      }),
    ).toContain('no feature named "Second Breath"');
    expect(
      issues((r) => {
        r[1]!.id = 'second-wind';
      }),
    ).toContain('resource "second-wind" is declared twice');
    // Two features named "Weapon Mastery" (levels 1 and 4): ambiguous.
    expect(
      issues((r) => {
        r[0]!.feature = 'Weapon Mastery';
      }),
    ).toContain('2 features are named "Weapon Mastery"; name one');
  });

  it('reports empty breakpoint lists as issues on their paths, without throwing', () => {
    const fighterCopy = JSON.parse(JSON.stringify(fighterData)) as {
      resources: { uses: unknown[] }[];
    };
    fighterCopy.resources[0]!.uses = [];
    const noUses = ClassDefinitionSchema.safeParse(fighterCopy);
    expect(noUses.success).toBe(false);
    expect(noUses.error!.issues.map((i) => i.path.join('.'))).toContain('resources.0.uses');

    const wizardCopy = JSON.parse(JSON.stringify(wizardData)) as {
      resources: { amount: { byLevel: unknown[] } }[];
    };
    wizardCopy.resources[0]!.amount.byLevel = [];
    const noAmount = ClassDefinitionSchema.safeParse(wizardCopy);
    expect(noAmount.success).toBe(false);
    expect(noAmount.error!.issues.map((i) => i.path.join('.'))).toContain(
      'resources.0.amount.byLevel',
    );

    // A non-empty amount still has to start with the uses.
    const lateAmount = JSON.parse(JSON.stringify(wizardData)) as {
      resources: { amount: { byLevel: { level: number; value: number }[] } }[];
    };
    lateAmount.resources[0]!.amount.byLevel = [{ level: 3, value: 2 }];
    expect(
      ClassDefinitionSchema.safeParse(lateAmount).error!.issues.map((i) => i.message),
    ).toContain('the amount starts at the same level as the uses');
  });

  it('rejects a resource of a feature only one Divine Order has', () => {
    const copy = JSON.parse(JSON.stringify(clericData)) as {
      resources: { feature: string; uses: { level: number; value: number }[] }[];
    };
    copy.resources[0]!.feature = 'Divine Order: Protector';
    copy.resources[0]!.uses = [{ level: 1, value: 2 }];
    expect(ClassDefinitionSchema.safeParse(copy).error!.issues.map((i) => i.message)).toContain(
      '"Divine Order: Protector" applies only with one option; this needs a feature every character of the class has',
    );
  });
});

describe('Rogue and Thief (C3d)', () => {
  it('builds a level-5 Thief with Expertise, Thieves’ Cant and a Climb Speed', () => {
    const template = rogue();
    expect(problemsOf(template)).toEqual([]);
    const bundle = bundleOf(template);
    const thief = bundle.creatures.get('thief')!;
    const build = characterBuild(thief, bundle)!;
    expect(build.features.map((f) => `${f.feature.name}:${f.feature.automation.status}`)).toEqual([
      'Skill Proficiencies:applied',
      'Tool Proficiencies:applied',
      'Expertise:applied',
      'Sneak Attack:applied',
      'Thieves’ Cant:applied',
      'Weapon Mastery:applied',
      'Cunning Action:applied',
      'Rogue Subclass:applied',
      'Steady Aim:applied',
      'Fast Hands: Healer’s Kit:applied',
      'Fast Hands: Other uses:unavailable',
      'Second-Story Work: Climber:calculated',
      'Second-Story Work: Jumper:described',
      'Ability Score Improvement:applied',
      'Cunning Strike:applied',
      'Uncanny Dodge:applied',
    ]);
    expectLevelOrder(build.features, 'Thief (Rogue)', 4);
    expect(build.combatFeatures.has('fast-hands-kit')).toBe(true);
    // Thieves' Tools from both Criminal and Rogue: overlapping fixed grants keep each source.
    expect(build.tools.get('thieves-tools')!.map((s) => s.label)).toEqual([
      'Criminal background',
      'Tool Proficiencies',
    ]);
    expect([...build.languages.keys()].sort()).toEqual([
      'common',
      'dwarvish',
      'elvish',
      'halfling',
      'thieves-cant',
    ]);
    const stats = creatureStatistics(thief, bundle);
    // Dex 15 + 1 (Criminal) + 2 (Ability Score Improvement) = 18.
    expect(stats.abilities?.dexterity).toBe(18);
    expect(stats.expertise).toEqual(['stealth', 'sleight-of-hand']);
    // Stealth: +4 Dexterity, twice the Proficiency Bonus of 3. Perception: +0 Wisdom, +3.
    expect(totalOf(abilityCheckModifiers(stats, { ability: 'dexterity', skill: 'stealth' }))).toBe(
      10,
    );
    expect(totalOf(abilityCheckModifiers(stats, { ability: 'wisdom', skill: 'perception' }))).toBe(
      3,
    );
    const defenses = characterDefenses(thief, bundle)!;
    expect(defenses.climbSpeed).toEqual({
      total: 30,
      label: 'Second-Story Work: Climber',
      provenance: 'srd-5.2.1',
    });
    const attacks = characterWeaponAttacks(thief, bundle)!;
    // Dagger (Finesse) and Shortbow: Dexterity 4 + Proficiency Bonus 3.
    expect(attacks.map((a) => [a.weapon.name, a.attackBonus.total])).toEqual([
      ['Dagger', 7],
      ['Shortbow', 7],
    ]);
  });

  it('gives Expertise in proficiencies of its level, with their sources', () => {
    const bundle = bundleOf(rogue({ 'rogue.expertise': ['stealth', 'perception'] }));
    const build = characterBuild(bundle.creatures.get('thief')!, bundle)!;
    expect([...build.expertise.keys()]).toEqual(['stealth', 'perception']);
    expect(build.expertise.get('stealth')).toEqual({
      label: 'Rogue',
      provenance: 'srd-5.2.1',
      choice: 'rogue.expertise',
    });
    // Each proficiency keeps where it came from: Criminal for Stealth, the Rogue's list for Perception.
    expect(build.skills.get('stealth')!.map((s) => s.label)).toEqual(['Criminal background']);
    expect(build.skills.get('perception')!.map((s) => s.choice)).toEqual(['rogue.skills']);
  });

  it('rejects Expertise in a proficiency gained only at a later level', () => {
    // Arcana comes only from Skilled, taken with the level 4 feature: too late for level 1.
    const problems = problemsOf(
      rogue({
        'rogue.expertise': ['stealth', 'arcana'],
        'rogue.feat-4': 'skilled',
        'rogue.feat-4.increase': undefined,
        'rogue.feat-4.proficiencies': ['arcana', 'medicine', 'religion'],
      }),
    );
    expect(problems).toEqual([
      'rogue.expertise: Expertise in Arcana needs proficiency in it by level 1; it is gained at level 4',
    ]);
    // The same feat with Expertise in level 1 proficiencies is valid.
    expect(
      problemsOf(
        rogue({
          'rogue.feat-4': 'skilled',
          'rogue.feat-4.increase': undefined,
          'rogue.feat-4.proficiencies': ['arcana', 'medicine', 'religion'],
        }),
      ),
    ).toEqual([]);
  });

  /** The Thief with an extra skill choice at `level` (test-only definition). */
  function thiefWithTraining(level: number): Record<string, unknown> {
    const thief = JSON.parse(JSON.stringify(thiefData)) as Record<string, unknown>;
    thief.choices = [{ id: 'training', kind: 'skill', count: 1, from: ['arcana', 'history'] }];
    (thief.features as Record<string, unknown>[]).push({
      name: 'Training',
      summary: 'Choose a skill.',
      level,
      automation: { status: 'applied' },
      uses: ['training'],
    });
    return thief;
  }

  it('rejects a subclass feature below the level the subclass is chosen at', () => {
    // A level 1 feature of a level 3 subclass would backdate its skill and qualify level 1
    // Expertise (C3d review): the bundle rejects the definition.
    const result = load(
      [
        rogue({
          'rogue.subclass.training': ['arcana'],
          'rogue.expertise': ['stealth', 'arcana'],
        }),
      ],
      true,
      thiefWithTraining(1),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.map((p) => `${p.path}: ${p.message}`)).toContain(
      'subclasses/thief: Thief\'s feature "Training" is at level 1, below level 3, when the subclass is chosen',
    );
    // A catalog built without the bundle gets the same problem from the build, and no Arcana.
    const valid = load([], true);
    if (!valid.ok) throw new Error('fixtures');
    const backdated = SubclassDefinitionSchema.parse(thiefWithTraining(1));
    const catalog = {
      ...valid.bundle,
      subclasses: new Map([['thief', backdated]]),
    };
    const template = CreatureTemplateSchema.parse(
      rogue({ 'rogue.subclass.training': ['arcana'], 'rogue.expertise': ['stealth', 'arcana'] }),
    );
    const build = characterBuild(template, catalog)!;
    expect(build.problems).toContain(
      'rogue.subclass: Thief\'s feature "Training" is at level 1, below level 3, when the subclass is chosen',
    );
    expect(build.skills.has('arcana')).toBe(false);
  });

  it('gains a level 3 subclass skill at level 3, too late for level 1 Expertise', () => {
    const training = thiefWithTraining(3);
    const control = load(
      [
        rogue({
          'rogue.subclass.training': ['arcana'],
          'rogue.expertise': ['stealth', 'perception'],
        }),
      ],
      true,
      training,
    );
    expect(control.ok).toBe(true);
    if (!control.ok) return;
    const build = characterBuild(control.bundle.creatures.get('thief')!, control.bundle)!;
    expect([...build.expertise.keys()]).toEqual(['stealth', 'perception']);
    expect(build.skills.get('arcana')!.map((s) => s.choice)).toEqual(['rogue.subclass.training']);
    const levels = build.features.map((f) => f.feature.level ?? 1);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));

    const late = load(
      [
        rogue({
          'rogue.subclass.training': ['arcana'],
          'rogue.expertise': ['stealth', 'arcana'],
        }),
      ],
      true,
      training,
    );
    expect(late.ok).toBe(false);
    if (late.ok) return;
    expect(late.problems.map((p) => p.message)).toEqual([
      'rogue.expertise: Expertise in Arcana needs proficiency in it by level 1; it is gained at level 3',
    ]);
  });

  it('gives Expertise only in skills the character is proficient in', () => {
    expect(problemsOf(rogue({ 'rogue.expertise': ['stealth', 'arcana'] }))).toContain(
      'rogue.expertise: Expertise in Arcana needs proficiency in it',
    );
    expect(problemsOf(rogue({ 'rogue.expertise': ['stealth', 'stealth'] }))).toContain(
      'rogue.expertise: choose 2 different skills',
    );
  });

  it('limits Rogue Weapon Mastery to weapons the Rogue is proficient with', () => {
    expect(problemsOf(rogue({ 'rogue.weapon-mastery': ['dagger', 'greatsword'] }))).toContain(
      'rogue.weapon-mastery: Greatsword is not a weapon this character is proficient with',
    );
  });

  it('rejects a language the character already knows', () => {
    expect(problemsOf(rogue({ 'rogue.language': ['thieves-cant'] }))).toContain(
      "rogue.language: Thieves' Cant is already granted by Thieves’ Cant; choose another",
    );
  });

  it('checks feat prerequisites with the scores the character has when taking it', () => {
    // A Rogue has no Fighting Style feature.
    expect(
      problemsOf(rogue({ 'rogue.feat-4': 'archery', 'rogue.feat-4.increase': undefined })),
    ).toContain('rogue.feat-4: Archery needs the Fighting Style feature');
    // Grappler needs Strength or Dexterity 13: Dex 16 qualifies.
    expect(
      problemsOf(rogue({ 'rogue.feat-4': 'grappler', 'rogue.feat-4.increase': 'dexterity' })),
    ).toContain('rogue.feat-4.increase: give ability increases, such as { "strength": 2 }');
    expect(
      problemsOf(rogue({ 'rogue.feat-4': 'grappler', 'rogue.feat-4.increase': { dexterity: 1 } })),
    ).toEqual([]);
    // Str 12, Dex 11 + 1 (Criminal) = 12: below 13.
    const weak = rogue({ 'rogue.feat-4': 'grappler', 'rogue.feat-4.increase': { dexterity: 1 } });
    weak.abilities = {
      strength: 12,
      dexterity: 11,
      constitution: 13,
      intelligence: 14,
      wisdom: 10,
      charisma: 8,
    };
    delete (weak.character as Record<string, unknown>).abilityMethod;
    expect(problemsOf(weak)).toContain('rogue.feat-4: Grappler needs strength or dexterity 13+');
  });
});

describe('class definitions (C3d)', () => {
  it('keeps a class without a definition valid with a coverage note', () => {
    const result = load([criminalRogueData('plain')], false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const build = characterBuild(result.bundle.creatures.get('plain')!, result.bundle)!;
    expect(build.coverage).toEqual([
      'rogue: class features are not defined yet; only core traits (Hit Point Die, saving throws, training) apply',
    ]);
    expect(build.features).toEqual([]);
  });

  it('rejects features without a level or past the covered levels', () => {
    const noLevel = JSON.parse(JSON.stringify(fighterData)) as Record<string, unknown>;
    (noLevel.features as Record<string, unknown>[])[2]!.level = undefined;
    expect(ClassDefinitionSchema.safeParse(noLevel).success).toBe(false);
    const past = JSON.parse(JSON.stringify(fighterData)) as Record<string, unknown>;
    past.featuresThroughLevel = 4;
    const issues = ClassDefinitionSchema.safeParse(past).error!.issues.map((i) => i.message);
    expect(issues).toContain('a feature at level 5 is past featuresThroughLevel');
  });

  it('rejects a subclass of a class without a definition', () => {
    const result = load([], false);
    expect(result.ok).toBe(true);
    const files = classFiles();
    const loaded = loadContent({
      gameMasters: [],
      comparisonScenarios: [],
      adventures: [],
      creatures: [],
      subclasses: files.subclasses,
    });
    expect(loaded.ok).toBe(false);
    if (loaded.ok) return;
    expect(loaded.problems.map((p) => p.message)).toContain('class "fighter" has no definition');
    expect(
      SubclassDefinitionSchema.safeParse({ ...(files.subclasses[0]!.data as object), features: [] })
        .success,
    ).toBe(false);
  });
});
