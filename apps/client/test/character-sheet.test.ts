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

function sheetOf(id: string): CharacterSheet {
  const template = content.creatures.get(id);
  if (!template) throw new Error(`${id} is not in the bundle`);
  return characterSheet(id, template, content);
}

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
    expect(details.passivePerception).toBe(expected.passive);
    expect(details.speedFeet).toBe(expected.speed);
    expect(details.penalties).toHaveLength(expected.penalties);
    for (const total of [details.armorClass, details.hitPointMaximum, details.initiative]) {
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
    expect(status('demo-fighter', 'Extra Attack')?.label).toBe('Not yet');
    expect(status('demo-fighter', 'Extra Attack')?.needs).toContain('attacks');
    expect(status('demo-rogue', 'Sneak Attack')?.status).toBe('unavailable');
    expect(status('demo-cleric', 'Divine Order: Thaumaturge')?.label).toBe('In play');
    expect(status('demo-wizard', 'Darkvision')?.label).toBe('GM rules on it');
    expect(status('demo-wizard', 'Scholar')?.label).toBe('In play');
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

describe('characters outside C4', () => {
  it('gives Wren (no character section) the card she always had, with no details', () => {
    const sheet = sheetOf('test-adventurer');
    expect(sheet.details).toBeUndefined();
    expect('details' in sheet).toBe(false);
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
