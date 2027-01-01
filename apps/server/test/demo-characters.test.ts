import { join } from 'node:path';
import {
  checkAdvantageEdges,
  checkBonusModifiers,
  passivePerception,
  savingThrowTotals,
  SKILL_ABILITIES,
  skillTotals,
  totalOf,
  type Ability,
  type Skill,
} from '@btb/rules';
import {
  characterArmorTraining,
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterResourceLimits,
  characterInitiative,
  characterLoad,
  startingCarriedEntries,
  characterWeaponAttacks,
  characterWeaponProficiencies,
  creatureStatistics,
  loadContent,
  type ContentBundle,
  type CreatureTemplate,
} from '@btb/content';
import { readContentFolder } from '@btb/tools/content-files';
import { describe, expect, it } from 'vitest';

/**
 * C4: the four level-five demonstration characters, read from disk through the normal content
 * path. Every expected value below was worked out by hand from the SRD 5.2.1 text (pages cited),
 * not copied from the engine's output: a change to any derivation that moves one of these numbers
 * fails here. The characters' names and stories are approved (owner, 2026-12-16); their mechanics are SRD options.
 *
 * Shared rules: Standard Array 15, 14, 13, 12, 10, 8 (p. 21); background increases +2/+1 (p. 83);
 * Ability Score Improvement +1/+1 at level 4 (p. 87); Proficiency Bonus +3 at level 5 (p. 23);
 * fixed Hit Points: the die's maximum at level 1, then die / 2 + 1 per level, plus the
 * Constitution modifier each level (pp. 22-23); Passive Perception 10 + Wisdom (Perception)
 * (p. 186); spell save DC 8 + modifier + PB, spell attack modifier + PB (p. 106); 50 coins weigh
 * 1 lb (p. 89); carrying capacity Strength × 15 lb for Small and Medium (p. 178).
 */

function bundle(): ContentBundle {
  const loaded = loadContent(readContentFolder(join(import.meta.dirname, '../../../content')));
  if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
  return loaded.bundle;
}

const loaded = bundle();
it('the level three cleric starts with a usable flask in the Priest’s Pack', () => {
  const supplies = startingCarriedEntries(template('demo-cleric-3'), loaded.items)!;
  expect(
    supplies.filter((e) => e.itemId === 'holy-water').reduce((n, e) => n + e.quantity, 0),
  ).toBe(1);
  expect(loaded.items.get('holy-water')?.costCp).toBeGreaterThanOrEqual(2500);
});

interface Expected {
  readonly id: string;
  readonly name: string;
  /** The approved one-sentence profile (owner, 2026-12-16); it must appear in the description. */
  readonly profile: string;
  readonly classId: string;
  readonly subclass: string;
  readonly background: string;
  readonly species: string;
  readonly size: 'small' | 'medium';
  readonly scores: Record<Ability, number>;
  readonly hitPoints: number;
  readonly hitPointDie: number;
  readonly armorClass: number;
  readonly speed: number;
  readonly climbSpeed?: number;
  /** Armour penalties: Chain Mail gives Disadvantage on Dexterity (Stealth) checks (p. 92). */
  readonly penalties: readonly string[];
  readonly initiative: number;
  readonly saves: Record<Ability, number>;
  /** Totals of the skills the character is proficient in; every other skill is the bare modifier. */
  readonly skills: Partial<Record<Skill, number>>;
  readonly expertise: readonly Skill[];
  readonly passivePerception: number;
  readonly tools: readonly string[];
  readonly languages: readonly string[];
  /** In equipment order, packs expanded: [name, attack bonus, damage dice, damage modifier]. */
  readonly attacks: readonly (readonly [string, number, string, number])[];
  readonly masteries: readonly string[];
  readonly carriedLb: number;
  readonly capacityLb: number;
  readonly resources: readonly (readonly [string, number, number?])[];
}

const MODIFIER = (score: number) => Math.floor((score - 10) / 2);

/**
 * Nora Flintmantle, Dwarf Soldier, Fighter 5 (Champion).
 * Scores: Str 15 +2 (Soldier) +1 (ASI) = 18; Con 14 +1 (Soldier) +1 (ASI) = 16; the rest base.
 * HP: d10 → 10 + 3, then 4 × (6 + 3) = 49; Dwarven Toughness +1 per level (p. 84) = 54.
 * AC: Chain Mail 16, no Dexterity (p. 92) + Defense +1 while wearing armour (p. 88) = 17.
 * Saves: Strength and Constitution (p. 47). Skills: Athletics and Intimidation (Soldier, p. 83),
 * Perception and Survival (Fighter choice). Equipment: Fighter option A and Soldier option A, the
 * Gaming Set being Playing Cards; 5 GP in total (owner choice, 2026-12-16; replaces the 500 GP of Starting Equipment at Higher Levels, p. 24, and the packages' own coins).
 * Weight: 55 + 6 + 2 + 8 × 2 + 55 + 3 + 2 + 1 + 0 + 3 + 1 + 4 = 148 (20 Arrows are one
 * bundle of 1 lb, p. 96), coins 5 / 50 = 0.1.
 */
const FIGHTER: Expected = {
  id: 'demo-fighter',
  name: 'Nora Flintmantle',
  profile:
    'A former mountain guard who counts heads at every stop because she once left a friend behind.',
  classId: 'fighter',
  subclass: 'champion',
  background: 'soldier',
  species: 'dwarf',
  size: 'medium',
  scores: {
    strength: 18,
    dexterity: 12,
    constitution: 16,
    intelligence: 8,
    wisdom: 13,
    charisma: 10,
  },
  hitPoints: 54,
  hitPointDie: 10,
  armorClass: 17,
  speed: 30,
  penalties: ['disadvantage on dexterity (stealth)'],
  initiative: 1,
  saves: {
    strength: 7,
    dexterity: 1,
    constitution: 6,
    intelligence: -1,
    wisdom: 1,
    charisma: 0,
  },
  skills: { athletics: 7, intimidation: 3, perception: 4, survival: 4 },
  expertise: [],
  passivePerception: 14,
  tools: ['playing-card-set'],
  languages: ['common', 'dwarvish', 'giant'],
  attacks: [
    ['Greatsword', 7, '2d6', 4],
    ['Flail', 7, '1d8', 4],
    ['Javelin', 7, '1d6', 4],
    ['Spear', 7, '1d6', 4],
    ['Shortbow', 4, '1d6', 1],
  ],
  masteries: ['flail', 'greatsword', 'javelin', 'shortbow'],
  carriedLb: 148.1,
  capacityLb: 270,
  // Second Wind 3 at levels 4-9, Action Surge 1 (Fighter Features table, p. 47).
  resources: [
    ['Second Wind', 3],
    ['Action Surge', 1],
  ],
};

/**
 * Finn Larkspur, Halfling Criminal, Rogue 5 (Thief). Small, Speed 30 (p. 86).
 * Scores: Dex 15 +2 (Criminal) +1 (ASI) = 18; Con 14 +1 (ASI) = 15; Int 12 +1 (Criminal) = 13.
 * HP: d8 → 8 + 2, then 4 × (5 + 2) = 38. AC: Leather Armor 11 + Dex 4 = 15 (p. 92).
 * Initiative: Dex +4 + Alert's Proficiency Bonus +3 (p. 87) = 7. Climb Speed 30 from
 * Second-Story Work (p. 64). Saves: Dexterity and Intelligence (p. 61). Skills: Sleight of Hand and
 * Stealth (Criminal), Acrobatics, Deception, Insight, Perception (Rogue); Expertise in Stealth and
 * Perception: 4 + 6 = 10 and 1 + 6 = 7. Languages: Common, two origin languages, Thieves' Cant and
 * one more (p. 62). Weight: 10 + 4 + 2 + 2 + 1 + 1 + 2 + 42 + 5 + 2 + 4 = 75, coins 5 / 50 =
 * 0.1. Capacity: Str 8 × 15 = 120.
 */
const ROGUE: Expected = {
  id: 'demo-rogue',
  name: 'Finn Larkspur',
  profile: "A charming former pickpocket saving up to buy back his mother's bakery.",
  classId: 'rogue',
  subclass: 'thief',
  background: 'criminal',
  species: 'halfling',
  size: 'small',
  scores: {
    strength: 8,
    dexterity: 18,
    constitution: 15,
    intelligence: 13,
    wisdom: 13,
    charisma: 10,
  },
  hitPoints: 38,
  hitPointDie: 8,
  armorClass: 15,
  speed: 30,
  penalties: [],
  climbSpeed: 30,
  initiative: 7,
  saves: {
    strength: -1,
    dexterity: 7,
    constitution: 2,
    intelligence: 4,
    wisdom: 1,
    charisma: 0,
  },
  skills: {
    'sleight-of-hand': 7,
    stealth: 10,
    acrobatics: 7,
    deception: 3,
    insight: 4,
    perception: 7,
  },
  expertise: ['perception', 'stealth'],
  passivePerception: 17,
  tools: ['thieves-tools'],
  languages: ['common', 'elvish', 'goblin', 'halfling', 'thieves-cant'],
  // Finesse: the higher of Strength and Dexterity (p. 89); the Shortbow is Dexterity.
  attacks: [
    ['Dagger', 7, '1d4', 4],
    ['Shortsword', 7, '1d6', 4],
    ['Shortbow', 7, '1d6', 4],
  ],
  masteries: ['shortbow', 'shortsword'],
  carriedLb: 75.1,
  capacityLb: 120,
  resources: [],
};

/**
 * Ava Marsh, Human Acolyte, Cleric 5 (Life Domain), Thaumaturge.
 * Scores: Wis 15 +2 (Acolyte) +1 (ASI) = 18; Cha 12 +1 (Acolyte) = 13; Con 13 +1 (ASI) = 14.
 * HP: d8 → 8 + 2, then 4 × (5 + 2) = 38. AC: Chain Shirt 13 + Dex 0 (max 2) + Shield 2 = 15.
 * Saves: Wisdom and Charisma (p. 36). Skills: Insight and Religion (Acolyte), Medicine and
 * Persuasion (Cleric), Perception (Skillful), Arcana, Athletics and History (Skilled, by Versatile).
 * Weight: 20 + 6 + 4 + 0 + 29 + 5 + 5 + 1 + 0 + 4 = 74, coins 5 / 50 = 0.1. Capacity 14 × 15.
 */
const CLERIC: Expected = {
  id: 'demo-cleric',
  name: 'Ava Marsh',
  profile: 'A practical riverboat healer with little patience for ceremony.',
  classId: 'cleric',
  subclass: 'life-domain',
  background: 'acolyte',
  species: 'human',
  size: 'medium',
  scores: {
    strength: 14,
    dexterity: 10,
    constitution: 14,
    intelligence: 8,
    wisdom: 18,
    charisma: 13,
  },
  hitPoints: 38,
  hitPointDie: 8,
  armorClass: 15,
  speed: 30,
  penalties: [],
  initiative: 0,
  saves: {
    strength: 2,
    dexterity: 0,
    constitution: 2,
    intelligence: -1,
    wisdom: 7,
    charisma: 4,
  },
  skills: {
    insight: 7,
    religion: 2,
    medicine: 7,
    persuasion: 4,
    perception: 7,
    arcana: 2,
    athletics: 5,
    history: 2,
  },
  expertise: [],
  passivePerception: 17,
  tools: ['calligraphers-supplies'],
  languages: ['common', 'dwarvish', 'halfling'],
  attacks: [['Mace', 5, '1d6', 2]],
  masteries: [],
  carriedLb: 74.1,
  capacityLb: 210,
  // Channel Divinity 2 at levels 2-5 (Cleric Features table, p. 37).
  resources: [['Channel Divinity', 2]],
};

/**
 * Eli Vale, High Elf Sage, Wizard 5 (Evoker).
 * Scores: Int 15 +2 (Sage) +1 (ASI) = 18; Con 13 +1 (Sage) +1 (ASI) = 15.
 * HP: d6 → 6 + 2, then 4 × (4 + 2) = 32. AC: unarmoured 10 + Dex 2 = 12 (p. 92).
 * Saves: Intelligence and Wisdom (p. 77). Skills: Arcana and History (Sage), Insight and
 * Investigation (Wizard), Perception (Keen Senses, p. 85); Scholar Expertise in Arcana (p. 78):
 * 4 + 6 = 10. Attacks: Daggers by Dexterity (Finesse), the Arcane Focus staff and the
 * Quarterstaff by Strength (-1 + 3). Weight: 2 + 4 + 2 × 4 + 3 + 22 + 4 + 5 + 5 + 0 = 53, coins
 * 5 / 50 = 0.1. Capacity 8 × 15 = 120. Arcane Recovery once per Long Rest, slot levels up to
 * half the Wizard level rounded up = 3 (p. 78).
 */
const WIZARD: Expected = {
  id: 'demo-wizard',
  name: 'Eli Vale',
  profile: 'A former mapmaker convinced the blank spots are the most interesting places to visit.',
  classId: 'wizard',
  subclass: 'evoker',
  background: 'sage',
  species: 'elf',
  size: 'medium',
  scores: {
    strength: 8,
    dexterity: 14,
    constitution: 15,
    intelligence: 18,
    wisdom: 12,
    charisma: 10,
  },
  hitPoints: 32,
  hitPointDie: 6,
  armorClass: 12,
  speed: 30,
  penalties: [],
  initiative: 2,
  saves: {
    strength: -1,
    dexterity: 2,
    constitution: 2,
    intelligence: 7,
    wisdom: 4,
    charisma: 0,
  },
  skills: { arcana: 10, history: 7, insight: 4, investigation: 7, perception: 4 },
  expertise: ['arcana'],
  passivePerception: 14,
  tools: ['calligraphers-supplies'],
  languages: ['common', 'draconic', 'elvish'],
  attacks: [
    ['Dagger', 5, '1d4', 2],
    ['Arcane Focus (Staff)', 2, '1d6', -1],
    ['Quarterstaff', 2, '1d6', -1],
  ],
  masteries: [],
  carriedLb: 53.1,
  capacityLb: 120,
  resources: [['Arcane Recovery', 1, 3]],
};

const CHARACTERS = [FIGHTER, ROGUE, CLERIC, WIZARD];

function template(id: string): CreatureTemplate {
  const found = loaded.creatures.get(id);
  if (!found) throw new Error(`${id} is not in the content folder`);
  return found;
}

/** A penalty in words: what it does and to which roll. */
function penaltyOf(p: { target: string; effect?: string; ability?: string; skill?: string }) {
  return p.target === 'ability-check' ? `${p.effect} on ${p.ability} (${p.skill})` : `${p.target}`;
}

function dice(d: { count: number; die: number } | undefined): string {
  return d ? `${d.count}d${d.die}` : '';
}

describe.each(CHARACTERS)('$name ($id), level 5', (expected) => {
  const character = template(expected.id);
  const build = characterBuild(character, loaded)!;
  const stats = creatureStatistics(character, loaded);

  it('has its approved name and profile', () => {
    expect(character.name).toBe(expected.name);
    expect(character.description).toContain(expected.profile);
  });

  it('builds from SRD options with no problems and full level 5 coverage', () => {
    expect(character.kind).toBe('character');
    expect(character.character?.classes).toEqual([{ class: expected.classId, level: 5 }]);
    expect(character.character?.background).toBe(expected.background);
    expect(character.character?.species).toBe(expected.species);
    expect(character.character?.abilityMethod).toBe('standard-array');
    expect(character.size).toBe(expected.size);
    expect(build.problems).toEqual([]);
    // Levels 1-5 are defined for all four classes, so nothing is left as a coverage note.
    expect(build.coverage).toEqual([]);
    expect(character.character?.choices[`${expected.classId}.subclass`]).toBe(expected.subclass);
  });

  it('has the hand-calculated ability scores, Proficiency Bonus and saving throws', () => {
    expect(stats.abilities).toEqual(expected.scores);
    expect(stats.proficiencyBonus).toBe(3);
    expect(savingThrowTotals(stats)).toEqual(expected.saves);
  });

  it('has the hand-calculated skills, Expertise, Passive Perception and Initiative', () => {
    const totals = skillTotals(stats);
    for (const [skill, total] of Object.entries(totals) as [Skill, number][]) {
      // An untrained skill is the bare modifier of its usual ability (Skills table, p. 9).
      const untrained = MODIFIER(expected.scores[SKILL_ABILITIES[skill]]);
      expect(total, skill).toBe(expected.skills[skill] ?? untrained);
    }
    expect([...(stats.skillProficiencies ?? [])].sort()).toEqual(
      Object.keys(expected.skills).sort(),
    );
    expect([...(stats.expertise ?? [])].sort()).toEqual(expected.expertise);
    expect(passivePerception(stats).total).toBe(expected.passivePerception);
    expect(totalOf(characterInitiative(character, loaded))).toBe(expected.initiative);
  });

  it('has the hand-calculated Hit Points, Armor Class and Speed', () => {
    const hp = characterHitPoints(character, loaded)!;
    expect(hp.maximum.total).toBe(expected.hitPoints);
    expect(hp.hitPointDice).toEqual([{ die: expected.hitPointDie, count: 5 }]);
    const defenses = characterDefenses(character, loaded)!;
    expect(defenses.armorClass.total).toBe(expected.armorClass);
    expect(defenses.speed.total).toBe(expected.speed);
    expect(defenses.climbSpeed?.total).toBe(expected.climbSpeed);
    expect(defenses.penalties.map(penaltyOf)).toEqual(expected.penalties);
    expect(defenses.ignored).toEqual([]);
  });

  it('has its tool proficiencies and languages, each with a source', () => {
    expect([...build.tools.keys()]).toEqual(expected.tools);
    expect([...build.languages.keys()].sort()).toEqual(expected.languages);
    for (const sources of [...build.tools.values(), ...build.languages.values()]) {
      expect(sources.length).toBeGreaterThan(0);
    }
  });

  it('has the hand-calculated attacks with its starting weapons, all proficient', () => {
    const attacks = characterWeaponAttacks(character, loaded)!;
    expect(
      attacks.map((a) => [
        a.weapon.name,
        a.attackBonus.total,
        dice(a.damage.dice),
        a.damage.modifier.total,
      ]),
    ).toEqual(expected.attacks);
    for (const attack of attacks) expect(attack.proficient, attack.weapon.name).toBe(true);
    expect([...build.weaponMasteries.values()].length).toBe(expected.masteries.length);
    const mastered = [...build.weaponMasteries.keys()].sort();
    expect(mastered).toEqual(expected.masteries);
  });

  it('carries its starting equipment within capacity, weighed by hand', () => {
    const load = characterLoad(character, loaded)!;
    expect(character.character?.coins).toMatchObject({ gp: 5, cp: 0, sp: 0, ep: 0, pp: 0 });
    expect(load.carried.totalLb).toBeCloseTo(expected.carriedLb, 5);
    expect(load.capacity.carryLb).toBe(expected.capacityLb);
    expect(load.withinCapacity).toBe(true);
  });

  it('has its limited-use resources at level 5 (definitions only, no counters)', () => {
    expect(
      build.resources.map((r) =>
        [r.resource.name, r.uses, r.amount].filter((v) => v !== undefined),
      ),
    ).toEqual(expected.resources.map((r) => r.filter((v) => v !== undefined)));
  });

  it('labels every feature with SRD provenance and an honest automation status', () => {
    expect(build.features.length).toBeGreaterThan(0);
    for (const { feature, provenance } of build.features) {
      expect(provenance, feature.name).toBe('srd-5.2.1');
      expect(['applied', 'calculated', 'described', 'unavailable'], feature.name).toContain(
        feature.automation.status,
      );
    }
    // Nothing that needs combat, damage, rests or casting claims to be applied.
    for (const { feature } of build.features) {
      if (feature.automation.status === 'unavailable') {
        expect(feature.automation.needs?.length, feature.name).toBeGreaterThan(0);
      }
    }
  });
});

describe('class and subclass features at level 5', () => {
  const statusOf = (id: string) => {
    const build = characterBuild(template(id), loaded)!;
    return new Map(build.features.map(({ feature }) => [feature.name, feature.automation.status]));
  };

  it('Fighter (Champion) applies Defense, Remarkable Athlete and Improved Critical', () => {
    const features = statusOf('demo-fighter');
    expect(features.get('Fighting Style')).toBe('applied');
    expect(features.get('Remarkable Athlete')).toBe('applied');
    expect(features.get('Remarkable Athlete (Initiative)')).toBe('applied');
    expect(features.get('Extra Attack')).toBe('applied');
    expect(features.get('Improved Critical')).toBe('applied');
    expect(
      characterBuild(template('demo-fighter'), loaded)!.combatFeatures.has('improved-critical'),
    ).toBe(true);
    expect(features.get('Remarkable Athlete (after a Critical Hit)')).toBe('applied');
    expect(features.get('Tactical Shift')).toBe('applied');
    expect(features.get('Tactical Mind')).toBe('applied');
    const build = characterBuild(template('demo-fighter'), loaded)!;
    expect(build.feats.map((f) => f.feat.id).sort()).toEqual([
      'ability-score-improvement',
      'defense',
      'savage-attacker',
    ]);
    // Remarkable Athlete: Advantage on Strength (Athletics) only (p. 49, C3h).
    const edges = checkAdvantageEdges(build.contributions, {
      ability: 'strength',
      skill: 'athletics',
    });
    expect(edges.map((e) => [e.effect, e.label])).toEqual([['advantage', 'Remarkable Athlete']]);
    expect(
      checkAdvantageEdges(build.contributions, { ability: 'dexterity', skill: 'athletics' }),
    ).toEqual([]);
    // Chain Mail needs Strength 13 (18 here) and the Fighter has Heavy armour training (p. 47).
    expect(characterArmorTraining(template('demo-fighter'), loaded)).toMatchObject({
      heavy: true,
      shield: true,
    });
  });

  it('Rogue (Thief): Sneak Attack and the level-three combat features are available', () => {
    const features = statusOf('demo-rogue');
    expect(features.get('Expertise')).toBe('applied');
    expect(features.get('Thieves’ Cant')).toBe('applied');
    for (const name of ['Sneak Attack', 'Cunning Action', 'Steady Aim'])
      expect(features.get(name)).toBe('applied');
    expect(features.get('Uncanny Dodge')).toBe('applied');
    expect(features.get('Cunning Strike')).toBe('applied');
    expect(features.get('Second-Story Work: Climber')).toBe('calculated');
    const build = characterBuild(template('demo-rogue'), loaded)!;
    expect(build.feats.map((f) => f.feat.id).sort()).toEqual([
      'ability-score-improvement',
      'alert',
    ]);
    // Rogue weapon proficiency: Simple, and Martial with Finesse or Light (p. 61).
    expect(characterWeaponProficiencies(template('demo-rogue'), loaded)?.length).toBeGreaterThan(0);
  });

  it('Cleric (Life Domain): Thaumaturge adds Wisdom to Intelligence (Arcana or Religion)', () => {
    const features = statusOf('demo-cleric');
    expect(features.get('Divine Order: Thaumaturge')).toBe('applied');
    expect(features.has('Divine Order: Protector')).toBe(false);
    expect(features.get('Disciple of Life')).toBe('applied');
    expect(features.get('Sear Undead')).toBe('unavailable');
    const build = characterBuild(template('demo-cleric'), loaded)!;
    // Wisdom modifier +4, at least +1 (p. 37).
    for (const skill of ['arcana', 'religion'] as const) {
      expect(
        totalOf(checkBonusModifiers(build.contributions, { ability: 'intelligence', skill })),
      ).toBe(4);
    }
    expect(
      checkBonusModifiers(build.contributions, { ability: 'intelligence', skill: 'history' }),
    ).toEqual([]);
    expect(build.feats.map((f) => f.feat.id).sort()).toEqual([
      'ability-score-improvement',
      'magic-initiate',
      'skilled',
    ]);
  });

  it('Wizard (Evoker): Scholar and Potent Cantrip apply to supported choices', () => {
    const features = statusOf('demo-wizard');
    expect(features.get('Scholar')).toBe('applied');
    expect(features.get('Evocation Savant')).toBe('calculated');
    expect(features.get('Potent Cantrip')).toBe('applied');
    expect(features.get('Memorize Spell')).toBe('applied');
    const build = characterBuild(template('demo-wizard'), loaded)!;
    expect(build.species?.answers).toMatchObject({ lineage: 'high-elf' });
    expect(build.feats.map((f) => f.feat.id).sort()).toEqual([
      'ability-score-improvement',
      'magic-initiate',
    ]);
  });
});

describe('spellcasting at level 5', () => {
  const sourcesOf = (id: string) => characterBuild(template(id), loaded)!.spellcasting;
  // The class's Spellcasting, then Magic Initiate from the background's feat.
  const bySource = (id: string, classId: string) => {
    const sources = sourcesOf(id);
    expect(sources.map((s) => s.key).sort()).toEqual(['background.feat', classId]);
    return [
      sources.find((s) => s.key === classId),
      sources.find((s) => s.key === 'background.feat'),
    ];
  };
  const ids = (spells: readonly { spell: { id: string } }[]) =>
    spells.map((s) => s.spell.id).sort();

  it('Cleric: Wisdom DC 15, +7, slots 4/3/2, 5 cantrips, 9 prepared plus 6 Life Domain spells', () => {
    const [cleric, initiate] = bySource('demo-cleric', 'cleric');
    expect(cleric!.key).toBe('cleric');
    expect(cleric!.numbers.ability).toBe('wisdom');
    // 8 + Wis 4 + PB 3; 4 + 3 (p. 106).
    expect(cleric!.numbers.saveDc.total).toBe(15);
    expect(cleric!.numbers.attackBonus.total).toBe(7);
    // Cleric Features table, level 5: 4 cantrips (+1 Thaumaturge, p. 37), 9 prepared, 4/3/2.
    expect(cleric!.slots).toEqual([4, 3, 2]);
    expect(cleric!.cantrips).toHaveLength(5);
    const always = cleric!.prepared.filter((s) => s.alwaysPrepared);
    const chosen = cleric!.prepared.filter((s) => !s.alwaysPrepared);
    expect(chosen).toHaveLength(9);
    // Life Domain Spells (p. 40): Aid, Bless, Cure Wounds, Lesser Restoration; Mass Healing Word,
    // Revivify at level 5.
    expect(ids(always)).toEqual([
      'aid',
      'bless',
      'cure-wounds',
      'lesser-restoration',
      'mass-healing-word',
      'revivify',
    ]);
    // Highest spell level prepared is 3, the highest slot.
    expect(Math.max(...cleric!.prepared.map((s) => s.spell.level))).toBe(3);
    // Magic Initiate (Cleric) from Acolyte: two cantrips and one level 1 spell, Wisdom (p. 87).
    expect(initiate!.list).toBe('cleric');
    expect(initiate!.numbers.saveDc.total).toBe(15);
    expect(ids(initiate!.cantrips)).toEqual(['mending', 'resistance']);
    expect(ids(initiate!.prepared)).toEqual(['protection-from-evil-and-good']);
    expect(initiate!.slots).toEqual([]);
  });

  it('Wizard: Intelligence DC 15, +7, slots 4/3/2, 4 cantrips, 9 prepared, 17-spell book', () => {
    const [wizard, initiate] = bySource('demo-wizard', 'wizard');
    expect(wizard!.key).toBe('wizard');
    expect(wizard!.numbers.ability).toBe('intelligence');
    expect(wizard!.numbers.saveDc.total).toBe(15);
    expect(wizard!.numbers.attackBonus.total).toBe(7);
    expect(wizard!.slots).toEqual([4, 3, 2]);
    expect(wizard!.cantrips).toHaveLength(4);
    expect(wizard!.prepared).toHaveLength(9);
    // 6 at level 1 and 2 per level after (p. 78) = 14, plus Evocation Savant's 2 at level 3 and 1
    // at level 5 (p. 82) = 17.
    expect(wizard!.spellbook).toHaveLength(17);
    const book = new Set(wizard!.spellbook!.map((s) => s.spell.id));
    for (const spell of wizard!.prepared)
      expect(book.has(spell.spell.id), spell.spell.id).toBe(true);
    for (const id of ['scorching-ray', 'shatter', 'lightning-bolt']) {
      const spell = loaded.spells.get(id)!;
      expect(spell.school, id).toBe('evocation');
      expect(book.has(id), id).toBe(true);
    }
    expect(initiate!.list).toBe('wizard');
    expect(initiate!.numbers.ability).toBe('intelligence');
    expect(ids(initiate!.cantrips)).toEqual(['light', 'minor-illusion']);
    expect(ids(initiate!.prepared)).toEqual(['find-familiar']);
  });

  it('Fighter and Rogue have no spellcasting', () => {
    expect(sourcesOf('demo-fighter')).toEqual([]);
    expect(sourcesOf('demo-rogue')).toEqual([]);
  });
});

describe('existing characters are unchanged', () => {
  it('keeps Wren without a character section and Tamsin at level 3', () => {
    expect(template('test-adventurer').character).toBeUndefined();
    expect(template('test-rogue').character?.classes).toEqual([{ class: 'rogue', level: 3 }]);
  });

  it('places none of the demonstration characters in the Old Crypt', () => {
    const placed = JSON.stringify(loaded.adventures.get('proving-grounds'));
    for (const { id } of CHARACTERS) expect(placed).not.toContain(id);
  });

  it('keeps every demonstration ability score within the Standard Array before increases', () => {
    for (const { id } of CHARACTERS) {
      const base = Object.values(template(id).abilities!).sort((a, b) => b - a);
      expect(base, id).toEqual([15, 14, 13, 12, 10, 8]);
    }
  });
});

describe('tracked resource limits (C5b)', () => {
  // Hand values from the tables above: Hit Points, slots 4/3/2 for the casters (Magic Initiate
  // adds no slots), and the uses at level 5. Rests are not automated; these are only the limits.
  it.each([
    [
      'demo-fighter',
      54,
      [],
      [
        ['second-wind', 3],
        ['action-surge', 1],
      ],
    ],
    ['demo-rogue', 38, [], []],
    ['demo-cleric', 38, [4, 3, 2], [['channel-divinity', 2]]],
    ['demo-wizard', 32, [4, 3, 2], [['arcane-recovery', 1]]],
  ] as const)('%s: %i Hit Points, slots %j, uses %j', (id, hitPoints, slots, uses) => {
    const limits = characterResourceLimits(template(id), loaded)!;
    expect(limits.hitPointMaximum).toBe(hitPoints);
    expect(limits.spellSlots).toEqual(slots);
    expect(limits.uses.map((u) => [u.id, u.uses])).toEqual(uses);
  });

  it("tracks Tamsin's Hit Points only, and nothing for Wren (a stat block)", () => {
    const tamsin = characterResourceLimits(template('test-rogue'), loaded)!;
    expect(tamsin.hitPointMaximum).toBe(
      characterHitPoints(template('test-rogue'), loaded)!.maximum.total,
    );
    expect(tamsin.spellSlots).toEqual([]);
    expect(tamsin.uses).toEqual([]);
    expect(characterResourceLimits(template('test-adventurer'), loaded)).toBeUndefined();
  });
});
