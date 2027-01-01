import { loadContent, masteryPractice, trainedTemplate } from '@btb/content';
import { bardData, classFiles, originFiles } from '@btb/content/testing';
import { characterSheet, type CharacterSheet } from '@btb/ui';
import { describe, expect, it } from 'vitest';
import { loadBundledContent } from '../src/app/content';

/**
 * C5a: the read-only sheet of the four C4 characters, read from the content bundle the client and
 * the character gallery ship. The numbers are the hand-calculated C4 values (SRD 5.2.1; worked
 * out in apps/server/test/demo-characters.test.ts), so the sheet shows exactly what the rules
 * derive and nothing of its own.
 */
const content = loadBundledContent();

it('labels a neutral Bard’s half bonus without marking a skill proficient (#472)', () => {
  const origins = originFiles(),
    classes = classFiles();
  const loaded = loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: [{ path: 'creatures/hero.json', data: bardData(5) }],
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    classes: classes.classes,
    subclasses: classes.subclasses,
    items: ['chain-mail', 'dagger', 'longsword', 'mace', 'spellbook'].map((id) => ({
      path: 'items/' + id + '.json',
      data: content.items.get(id),
    })),
  });
  if (!loaded.ok) throw Error(loaded.problems.map((p) => p.message).join(', '));
  const hero = loaded.bundle.creatures.get('hero')!;
  const sheet = characterSheet(hero.id, hero, loaded.bundle);
  const check = sheet.details!.skillChecks.find((c) => c.skill === 'medicine')!;
  expect(check).toMatchObject({ total: 1, proficiency: 'none' });
  expect(check.parts.at(-1)).toMatchObject({ label: 'Jack of All Trades', value: 1 });
  expect(sheet.skills.find((s) => s.skill === 'medicine')).toMatchObject({
    total: 1,
    proficient: false,
  });
});

it('applies practiced mastery choices without rewriting the starting sheet (#496)', () => {
  const nora = content.creatures.get('demo-fighter')!;
  const options = masteryPractice(nora, content)!;
  expect(options).toMatchObject({ limit: 1, ids: ['greatsword', 'flail', 'javelin', 'shortbow'] });
  const trained = trainedTemplate(nora, ['greatsword', 'flail', 'shortbow', 'quarterstaff']);
  expect(masteryPractice(trained, content)?.ids).toEqual([
    'greatsword',
    'flail',
    'shortbow',
    'quarterstaff',
  ]);
  const sheet = characterSheet(nora.id, trained, content);
  const attack = (s: CharacterSheet) => s.details!.attacks.find((a) => a.name === 'Javelin')!;
  expect(attack(sheet).mastery).toBeUndefined();
  expect(attack(characterSheet(nora.id, nora, content)).mastery).toBe('Slow');
  expect(trained.character!.equipment).toEqual(nora.character!.equipment);
  const finn = content.creatures.get('demo-rogue')!;
  const practice = masteryPractice(finn, content)!;
  expect(practice.limit).toBe(2);
  expect(practice.choices.map((c) => c.id)).toContain('dagger');
  expect(practice.choices.map((c) => c.id)).not.toContain('greatsword');
});
function sheetOf(id: string): CharacterSheet {
  const template = content.creatures.get(id);
  if (!template) throw new Error(`${id} is not in the bundle`);
  return characterSheet(id, template, content);
}

it('marks two-handed and ammunition weapons, retaining a one-handed sword with a shield (#338)', () => {
  const base = content.creatures.get('demo-fighter')!;
  const sheet = (equipped: boolean) =>
    characterSheet(
      base.id,
      {
        ...base,
        character: {
          ...base.character!,
          equipment: ['shield', 'greatsword', 'hand-crossbow', 'longsword'].map((item) => ({
            item,
            quantity: 1,
            equipped: equipped && item === 'shield',
          })),
        },
      },
      content,
    ).details!.attacks;
  const worn = sheet(true);
  expect(worn.map((a) => a.name)).toEqual(['Greatsword', 'Hand Crossbow', 'Longsword']);
  for (const attack of worn.slice(0, 2))
    expect(attack.edges.join(' ')).toContain('Stow your shield');
  expect(worn[2]?.edges).toEqual([]);
  expect(worn[2]?.versatile).toBeUndefined();
  const stowed = sheet(false);
  expect(stowed.every((a) => !a.edges.join(' ').includes('Stow your shield'))).toBe(true);
  expect(stowed[2]?.versatile).toContain('two-handed');
});

const EXPECTED = [
  {
    id: 'demo-fighter',
    classLine: 'Fighter 5 (Champion)',
    species: 'Dwarf',
    background: 'Soldier',
    ac: 17,
    hp: 54,
    dice: '5d10',
    initiative: 1,
    passive: 14,
    speed: 30,
    saves: { strength: 7, constitution: 6 },
    firstAttack: ['Greatsword', 7, '2d6 + 4 Slashing', 'Graze'],
    resources: ['Second Wind 3', 'Action Surge 1'],
    spellcasting: [] as string[],
    penalties: 1,
  },
  {
    id: 'demo-rogue',
    classLine: 'Rogue 5 (Thief)',
    species: 'Halfling',
    background: 'Criminal',
    ac: 15,
    hp: 38,
    dice: '5d8',
    initiative: 7,
    passive: 17,
    speed: 30,
    saves: { dexterity: 7, intelligence: 4 },
    firstAttack: ['Dagger', 7, '1d4 + 4 Piercing', undefined],
    resources: [],
    spellcasting: [],
    penalties: 0,
  },
  {
    id: 'demo-cleric',
    classLine: 'Cleric 5 (Life Domain)',
    species: 'Human',
    background: 'Acolyte',
    ac: 15,
    hp: 38,
    dice: '5d8',
    initiative: 0,
    passive: 17,
    speed: 30,
    saves: { wisdom: 7, charisma: 4 },
    firstAttack: ['Mace', 5, '1d6 + 2 Bludgeoning', undefined],
    resources: ['Channel Divinity 2'],
    spellcasting: ['Magic Initiate (Acolyte background) 15/+7', 'Cleric 15/+7 4/3/2'],
    penalties: 0,
  },
  {
    id: 'demo-wizard',
    classLine: 'Wizard 5 (Evoker)',
    species: 'Elf',
    background: 'Sage',
    ac: 12,
    hp: 32,
    dice: '5d6',
    initiative: 2,
    passive: 14,
    speed: 30,
    saves: { intelligence: 7, wisdom: 4 },
    firstAttack: ['Dagger', 5, '1d4 + 2 Piercing', undefined],
    resources: ['Arcane Recovery 1'],
    spellcasting: ['Magic Initiate (Sage background) 15/+7', 'Wizard 15/+7 4/3/2'],
    penalties: 0,
  },
] as const;

describe.each(EXPECTED)('the sheet of $id', (expected) => {
  const sheet = sheetOf(expected.id);
  const details = sheet.details!;

  it('names the class, subclass, species and background', () => {
    expect(details.classLine).toBe(expected.classLine);
    expect(details.species).toBe(expected.species);
    expect(details.background).toBe(expected.background);
    expect(details.level).toBe(5);
    expect(sheet.proficiencyBonus).toBe(3);
    expect(details.coverage).toEqual([]);
  });

  it('shows the derived totals with their parts', () => {
    expect(details.armorClass.total).toBe(expected.ac);
    expect(details.hitPointMaximum.total).toBe(expected.hp);
    expect(details.hitPointDice).toBe(expected.dice);
    expect(details.initiative.total).toBe(expected.initiative);
    expect(details.passivePerception.total).toBe(expected.passive);
    expect(details.speedFeet).toBe(expected.speed);
    expect(details.penalties).toHaveLength(expected.penalties);
    for (const total of [
      details.armorClass,
      details.hitPointMaximum,
      details.initiative,
      details.passivePerception,
      details.speed,
      ...details.abilityScores.map((a) => a.score),
      ...details.savingThrows,
      ...details.skillChecks,
    ]) {
      expect(total.parts.reduce((sum, part) => sum + part.value, 0)).toBe(total.total);
      for (const part of total.parts) expect(part.label.length).toBeGreaterThan(0);
    }
    for (const [ability, total] of Object.entries(expected.saves)) {
      expect(details.savingThrows.find((s) => s.ability === ability)).toMatchObject({
        total,
        proficient: true,
      });
    }
    expect(details.savingThrows.filter((s) => s.proficient)).toHaveLength(2);
  });

  it('lists attacks, resources and spellcasting as maxima', () => {
    const [name, bonus, damage, mastery] = expected.firstAttack;
    expect(details.attacks[0]).toMatchObject({ name, damage, proficient: true });
    expect(details.attacks[0]!.attackBonus.total).toBe(bonus);
    expect(details.attacks[0]!.mastery).toBe(mastery);
    expect(details.resources.map((r) => `${r.name} ${r.uses}`)).toEqual(expected.resources);
    expect(
      details.spellcasting.map(
        (s) =>
          `${s.label} ${s.saveDc.total}/+${s.attackBonus.total}` +
          (s.slots.length > 0 ? ` ${s.slots.join('/')}` : ''),
      ),
    ).toEqual(expected.spellcasting);
  });

  it('shows every feature with an honest automation status', () => {
    expect(details.features.length).toBeGreaterThan(0);
    for (const feature of details.features) {
      expect(['applied', 'calculated', 'described', 'unavailable']).toContain(
        feature.automation.status,
      );
      // An unavailable feature always says what it waits for; nothing else claims to.
      expect(feature.automation.needs.length > 0).toBe(feature.automation.status === 'unavailable');
      expect(feature.summary.length).toBeGreaterThan(0);
    }
  });
});

describe('feature statuses that matter at the table', () => {
  const status = (id: string, name: string) =>
    sheetOf(id).details!.features.find((f) => f.name === name)?.automation;

  it('marks applied, calculated and unavailable features as the build does', () => {
    expect(status('demo-fighter', 'Remarkable Athlete')?.label).toBe('In play');
    expect(status('demo-fighter', 'Extra Attack')?.label).toBe('In play');
    expect(
      sheetOf('demo-fighter-3').details!.attacks.find((a) => a.name === 'Javelin')?.masteryNote,
    ).toContain('Choose Slow');
    expect(status('demo-fighter', 'Extra Attack')?.needs).toEqual([]);
    expect(status('demo-rogue', 'Sneak Attack')?.status).toBe('applied');
    expect(status('demo-cleric', 'Divine Order: Thaumaturge')?.label).toBe('In play');
    expect(status('demo-wizard', 'Darkvision')?.label).toBe('Calculated');
    for (const suffix of ['', '-3']) {
      expect(sheetOf('demo-fighter' + suffix).details?.darkvision?.total).toBe(120);
      expect(sheetOf('demo-wizard' + suffix).details?.darkvision?.total).toBe(60);
      expect(sheetOf('demo-rogue' + suffix).details?.darkvision).toBeUndefined();
      expect(sheetOf('demo-cleric' + suffix).details?.darkvision).toBeUndefined();
    }
    expect(status('demo-wizard', 'Scholar')?.label).toBe('In play');
    expect(status('demo-wizard', 'Memorize Spell')?.label).toBe('In play');
    expect(status('demo-wizard', 'Arcane Recovery')?.label).toBe('In play');
  });

  it('distinguishes working masteries from trained properties awaiting automation', () => {
    for (const id of ['demo-fighter', 'demo-fighter-3', 'demo-rogue', 'demo-rogue-3']) {
      const choices = sheetOf(id).details!.features.filter((f) => f.name === 'Weapon Mastery');
      expect(choices.length).toBeGreaterThan(0);
      expect(
        choices.every((f) => f.automation.label === 'In play' && !f.automation.needs.length),
      ).toBe(true);
    }
    const attacks = sheetOf('demo-fighter').details!.attacks;
    expect(attacks.find((a) => a.name === 'Flail')?.masteryNote).toContain('Disadvantage');
    expect(attacks.find((a) => a.name === 'Greatsword')?.masteryNote).toContain('Choose Graze');
    expect(
      sheetOf('demo-rogue').details!.attacks.find((a) => a.mastery === 'Vex')?.masteryNote,
    ).toContain('Advantage');
    expect(sheetOf('demo-cleric').details!.attacks.every((a) => !a.masteryNote)).toBe(true);
  });

  it('labels supported casting and recovery features without enabling unrelated options', () => {
    for (const id of ['demo-wizard', 'demo-cleric', 'demo-wizard-3', 'demo-cleric-3'])
      expect(status(id, 'Spellcasting')?.label).toBe('In play');
    expect(status('demo-wizard', 'Potent Cantrip')?.status).toBe('applied');
    expect(status('demo-cleric', 'Disciple of Life')?.status).toBe('applied');
    expect(status('demo-wizard', 'Ritual Adept')?.status).toBe('applied');
    expect(status('demo-cleric', 'Preserve Life')?.status).toBe('applied');
  });

  it('shows the Life Domain spells as always prepared and the Wizard’s spellbook', () => {
    const cleric = sheetOf('demo-cleric').details!.spellcasting.find((s) => s.label === 'Cleric')!;
    expect(
      cleric.prepared
        .filter((s) => s.alwaysPrepared)
        .map((s) => s.id)
        .sort(),
    ).toEqual([
      'aid',
      'bless',
      'cure-wounds',
      'lesser-restoration',
      'mass-healing-word',
      'revivify',
    ]);
    const wizard = sheetOf('demo-wizard').details!.spellcasting.find((s) => s.label === 'Wizard')!;
    expect(wizard.spellbook).toHaveLength(17);
    expect(wizard.cantrips).toHaveLength(4);
  });

  it('lists languages and tools with their sources', () => {
    const rogue = sheetOf('demo-rogue').details!;
    expect(rogue.languages.map((l) => l.name)).toContain("Thieves' Cant");
    expect(rogue.tools.map((t) => t.name)).toEqual(["Thieves' Tools"]);
    expect(rogue.tools[0]!.sources.length).toBeGreaterThan(0);
    expect(rogue.climbSpeedFeet).toBe(30);
    expect([...rogue.expertise].sort()).toEqual(['Perception', 'Stealth']);
  });
});

describe('review round 1: check totals, parts, references and ammunition (PR 53)', () => {
  const check = (id: string, skill: string) =>
    sheetOf(id).details!.skillChecks.find((c) => c.skill === skill)!;
  const labels = (parts: readonly { label: string; value: number }[]) =>
    parts.map((p) => `${p.label} ${p.value}`);

  it('adds the Thaumaturge bonus to Intelligence (Arcana and Religion), as checks do', () => {
    // Int 8 (−1), proficiency +3, Thaumaturge = Wisdom modifier +4 (SRD 5.2.1 p. 37).
    for (const skill of ['arcana', 'religion']) {
      expect(check('demo-cleric', skill).total, skill).toBe(6);
      expect(labels(check('demo-cleric', skill).parts), skill).toContain(
        'Divine Order: Thaumaturge 4',
      );
      expect(sheetOf('demo-cleric').skills.find((s) => s.skill === skill)!.total).toBe(6);
    }
    // History is an Intelligence skill without the bonus.
    expect(check('demo-cleric', 'history').total).toBe(2);
    expect(check('demo-cleric', 'history').parts).toHaveLength(2);
  });

  it('shows Expertise totals: Rogue Stealth +10 and Wizard Arcana +10', () => {
    expect(check('demo-rogue', 'stealth')).toMatchObject({ total: 10, proficiency: 'expertise' });
    expect(check('demo-wizard', 'arcana')).toMatchObject({ total: 10, proficiency: 'expertise' });
    expect(labels(check('demo-wizard', 'arcana').parts)).toEqual([
      'Intelligence 4',
      'Expertise (Arcana) 6',
    ]);
  });

  it('lists the Advantage and Disadvantage that always apply to a skill', () => {
    expect(check('demo-fighter', 'athletics').edges).toEqual(['Advantage (Remarkable Athlete)']);
    expect(check('demo-fighter', 'stealth').edges).toHaveLength(1);
    expect(check('demo-fighter', 'stealth').edges[0]).toMatch(/^Disadvantage/);
    expect(check('demo-rogue', 'stealth').edges).toEqual([]);
  });

  it('keeps the parts of ability scores, saves, Passive Perception and Speed', () => {
    const fighter = sheetOf('demo-fighter').details!;
    const strength = fighter.abilityScores.find((a) => a.ability === 'strength')!.score;
    expect(strength.total).toBe(18);
    expect(strength.parts.map((p) => p.value)).toEqual([15, 2, 1]);
    expect(strength.parts[0]!.label).toBe('Base score');
    const save = fighter.savingThrows.find((s) => s.ability === 'strength')!;
    expect(labels(save.parts)).toEqual(['Strength 4', 'Proficiency (Strength saves) 3']);
    const rogue = sheetOf('demo-rogue').details!;
    expect(rogue.passivePerception.total).toBe(17);
    expect(labels(rogue.passivePerception.parts)).toEqual([
      'Passive base 10',
      'Wisdom 1',
      'Expertise (Perception) 6',
    ]);
    expect(rogue.speed.total).toBe(30);
    expect(rogue.speed.parts.length).toBeGreaterThan(0);
    for (const part of rogue.speed.parts) expect(part.provenance).toBeDefined();
  });

  it('shows feature provenance and definition references, never invented pages', () => {
    const feature = (id: string, name: string) =>
      sheetOf(id).details!.features.find((f) => f.name === name)!;
    // Class features cite their class's page and subclass features their subclass's.
    expect(feature('demo-fighter', 'Second Wind')).toMatchObject({
      provenanceLabel: 'SRD 5.2.1',
      reference: 'SRD 5.2.1 p. 47',
    });
    expect(feature('demo-fighter', 'Remarkable Athlete').reference).toBe('SRD 5.2.1 p. 49');
    expect(feature('demo-wizard', 'Darkvision').reference).toBe('SRD 5.2.1 p. 84');
    const alert = sheetOf('demo-rogue').details!.features.filter((f) =>
      f.source.startsWith('Alert feat'),
    );
    expect(alert.length).toBeGreaterThan(0);
    for (const f of alert) expect(f.reference).toBe('SRD 5.2.1 p. 87');
    for (const id of ['demo-fighter', 'demo-rogue', 'demo-cleric', 'demo-wizard']) {
      for (const f of sheetOf(id).details!.features) {
        expect(f.provenanceLabel, f.name).toBe('SRD 5.2.1');
        expect(f.reference, f.name).toMatch(/^SRD 5\.2\.1 p\. \d+$/);
      }
    }
  });

  it('lists ammunition as bundles from the catalog without changing quantities or load', () => {
    const arrows = (id: string) => sheetOf(id).details!.equipment.find((e) => e.name === 'Arrows')!;
    expect(arrows('demo-fighter')).toMatchObject({ quantity: 1, bundleOf: 20 });
    expect(arrows('test-rogue')).toMatchObject({ quantity: 20, bundleOf: 20 });
    expect(sheetOf('demo-fighter').details!.load?.carriedLb).toBeCloseTo(148.1, 5);
    expect(
      sheetOf('demo-fighter').details!.equipment.filter((e) => e.bundleOf !== undefined),
    ).toHaveLength(1);
  });
});

describe('characters outside C4', () => {
  it('gives Wren (no character section) the card she always had, with no details', () => {
    const sheet = sheetOf('test-adventurer');
    expect(sheet.details).toBeUndefined();
    expect('details' in sheet).toBe(false);
    const template = content.creatures.get('test-adventurer')!;
    // With or without the catalog: the plain card, the same as before C5a.
    expect(sheet).toEqual(characterSheet('test-adventurer', template));
  });

  it('gives Tamsin (level 3) a full sheet', () => {
    const details = sheetOf('test-rogue').details!;
    expect(details.classLine).toBe('Rogue 3 (Thief)');
    expect(details.hitPointMaximum.total).toBe(21);
    expect(details.armorClass.total).toBe(14);
  });

  it('shows a coverage note, not invented numbers, above level 5', () => {
    const fighter = content.creatures.get('demo-fighter')!;
    const high = {
      ...fighter,
      character: { ...fighter.character!, classes: [{ class: 'fighter' as const, level: 12 }] },
    };
    const details = characterSheet('high', high, content).details!;
    expect(details.level).toBe(12);
    expect(details.coverage.length).toBeGreaterThan(0);
    // Features stop at level 5, the last level the Fighter definition covers.
    expect(Math.max(...details.features.map((f) => f.level ?? 1))).toBeLessThanOrEqual(5);
  });
});
