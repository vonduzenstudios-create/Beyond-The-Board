import { join } from 'node:path';
import { skillTotals, totalOf } from '@btb/rules';
import {
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterResourceLimits,
  creatureStatistics,
  loadContent,
} from '@btb/content';
import { readContentFolder } from '@btb/tools/content-files';
import { describe, expect, it } from 'vitest';

/**
 * Slice S3: level 3 builds of the four demonstration characters, for adventures written for
 * level 3 heroes that let players choose. Same people, same origins and equipment as the level 5
 * builds (demo-characters.test.ts), with the choices a level 3 character has. Every number below
 * was worked out by hand from SRD 5.2.1, not copied from the engine's output.
 *
 * Shared: Proficiency Bonus +2 at levels 1-4 (p. 23); no Ability Score Improvement before level 4
 * (p. 87); fixed Hit Points: the die's maximum at level 1, then die / 2 + 1 per level, plus the
 * Constitution modifier each level (pp. 22-23); spell save DC 8 + modifier + PB, attack modifier
 * + PB (p. 106).
 */
const loaded = (() => {
  const result = loadContent(readContentFolder(join(import.meta.dirname, '../../../content')));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
})();
const template = (id: string) => loaded.creatures.get(id)!;

interface Expected {
  readonly id: string;
  readonly level5: string;
  readonly classId: string;
  readonly subclass: string;
  readonly hitPoints: number;
  readonly hitPointDie: number;
  readonly armorClass: number;
  readonly initiative: number;
  readonly skills: Readonly<Record<string, number>>;
  readonly slots: readonly number[];
  readonly uses: readonly (readonly [string, number])[];
}

const CHARACTERS: readonly Expected[] = [
  {
    // Nora: Str 15 + 2 = 17, Con 14 + 1 = 15. HP d10: 10 + 2, then 2 × (6 + 2) = 28, Dwarven
    // Toughness +1 per level (p. 84) = 31. AC Chain Mail 16 + Defense 1 = 17 (pp. 88, 92).
    // Athletics Str +3 + PB 2 = 5. Second Wind 2 at levels 1-3, Action Surge 1 (p. 47).
    id: 'demo-fighter-3',
    level5: 'demo-fighter',
    classId: 'fighter',
    subclass: 'champion',
    hitPoints: 31,
    hitPointDie: 10,
    armorClass: 17,
    initiative: 1,
    skills: { athletics: 5, perception: 3 },
    slots: [],
    uses: [
      ['second-wind', 2],
      ['action-surge', 1],
    ],
  },
  {
    // Finn: Dex 15 + 2 = 17, Con 14. HP d8: 8 + 2, then 2 × (5 + 2) = 24. AC Leather 11 + Dex 3
    // = 14. Initiative Dex 3 + Alert's PB 2 = 5 (p. 87). Stealth Dex 3 + Expertise 4 = 7.
    id: 'demo-rogue-3',
    level5: 'demo-rogue',
    classId: 'rogue',
    subclass: 'thief',
    hitPoints: 24,
    hitPointDie: 8,
    armorClass: 14,
    initiative: 5,
    skills: { stealth: 7, acrobatics: 5 },
    slots: [],
    uses: [],
  },
  {
    // Ava: Wis 15 + 2 = 17, Con 13. HP d8: 8 + 1, then 2 × (5 + 1) = 21. AC Chain Shirt 13 + Dex 0
    // + Shield 2 = 15. Slots 4/2 at level 3; Channel Divinity 2 at levels 2-5 (p. 36).
    id: 'demo-cleric-3',
    level5: 'demo-cleric',
    classId: 'cleric',
    subclass: 'life-domain',
    hitPoints: 21,
    hitPointDie: 8,
    armorClass: 15,
    initiative: 0,
    skills: { medicine: 5 },
    slots: [4, 2],
    uses: [['channel-divinity', 2]],
  },
  {
    // Eli: Int 15 + 2 = 17, Con 13 + 1 = 14, Dex 14. HP d6: 6 + 2, then 2 × (4 + 2) = 20. AC 10 +
    // Dex 2 = 12. Arcana Int 3 + Expertise 4 from Scholar at level 2 (p. 78) = 7; Investigation
    // 3 + 2 = 5. Slots 4/2 at level 3; Arcane Recovery once (p. 77).
    id: 'demo-wizard-3',
    level5: 'demo-wizard',
    classId: 'wizard',
    subclass: 'evoker',
    hitPoints: 20,
    hitPointDie: 6,
    armorClass: 12,
    initiative: 2,
    skills: { arcana: 7, investigation: 5 },
    slots: [4, 2],
    uses: [['arcane-recovery', 1]],
  },
];

describe.each(CHARACTERS)('$id, level 3', (expected) => {
  const character = template(expected.id);
  const level5 = template(expected.level5);
  const build = characterBuild(character, loaded)!;
  const stats = creatureStatistics(character, loaded);

  it('is the same person as the level 5 build, at level 3, with no build problems', () => {
    expect(character.name).toBe(level5.name);
    expect(character.size).toBe(level5.size);
    expect(character.abilities).toEqual(level5.abilities);
    expect(character.character?.background).toBe(level5.character?.background);
    expect(character.character?.species).toBe(level5.character?.species);
    expect(character.character?.equipment).toEqual(level5.character?.equipment);
    expect(character.character?.classes).toEqual([{ class: expected.classId, level: 3 }]);
    expect(character.character?.choices[`${expected.classId}.subclass`]).toBe(expected.subclass);
    expect(character.description).toContain('a level 3');
    expect(build.problems).toEqual([]);
    expect(build.coverage).toEqual([]);
  });

  it('has the hand-calculated Proficiency Bonus, Hit Points, Armor Class and Initiative', () => {
    expect(stats.proficiencyBonus).toBe(2);
    const hp = characterHitPoints(character, loaded)!;
    expect(hp.maximum.total).toBe(expected.hitPoints);
    expect(hp.hitPointDice).toEqual([{ die: expected.hitPointDie, count: 3 }]);
    expect(characterDefenses(character, loaded)!.armorClass.total).toBe(expected.armorClass);
    expect(totalOf(characterInitiative(character, loaded))).toBe(expected.initiative);
    const totals = skillTotals(stats);
    for (const [skill, total] of Object.entries(expected.skills)) {
      expect(totals[skill as keyof typeof totals], skill).toBe(total);
    }
  });

  it('has the hand-calculated slots and uses at level 3', () => {
    const limits = characterResourceLimits(character, loaded)!;
    expect(limits.hitPointMaximum).toBe(expected.hitPoints);
    expect(limits.spellSlots).toEqual(expected.slots);
    expect(limits.uses.map((u) => [u.id, u.uses])).toEqual(expected.uses);
  });
});

describe('spellcasting at level 3', () => {
  const classSource = (id: string, classId: string) =>
    characterBuild(template(id), loaded)!.spellcasting.find((s) => s.key === classId)!;

  it('Cleric: Wisdom DC 13, +5, 4 cantrips, 6 prepared plus 4 Life Domain spells, nothing above level 2', () => {
    const cleric = classSource('demo-cleric-3', 'cleric');
    // 8 + Wis 3 + PB 2; 3 + 2 (p. 106). Cleric table level 3: 3 cantrips (+1 Thaumaturge), 6
    // prepared (p. 36). Life Domain Spells at level 3 (p. 40).
    expect(cleric.numbers.saveDc.total).toBe(13);
    expect(cleric.numbers.attackBonus.total).toBe(5);
    expect(cleric.cantrips).toHaveLength(4);
    expect(cleric.prepared.filter((s) => !s.alwaysPrepared)).toHaveLength(6);
    expect(
      cleric.prepared
        .filter((s) => s.alwaysPrepared)
        .map((s) => s.spell.id)
        .sort(),
    ).toEqual(['aid', 'bless', 'cure-wounds', 'lesser-restoration']);
    expect(Math.max(...cleric.prepared.map((s) => s.spell.level))).toBe(2);
  });

  it('Wizard: Intelligence DC 13, +5, 3 cantrips, 6 prepared, 12-spell book', () => {
    const wizard = classSource('demo-wizard-3', 'wizard');
    expect(wizard.numbers.saveDc.total).toBe(13);
    expect(wizard.numbers.attackBonus.total).toBe(5);
    expect(wizard.cantrips).toHaveLength(3);
    expect(wizard.prepared).toHaveLength(6);
    // 6 at level 1 and 2 per level after (p. 78) = 10, plus Evocation Savant's 2 at level 3 (p. 82).
    expect(wizard.spellbook).toHaveLength(12);
    expect(Math.max(...wizard.prepared.map((s) => s.spell.level))).toBe(2);
  });
});
