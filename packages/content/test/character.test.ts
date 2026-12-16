import {
  abilityCheckModifiers,
  initiativeModifiers,
  passivePerception,
  savingThrowTotals,
  skillTotals,
  toolAndSkillAdvantage,
  totalOf,
} from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  characterHitPoints,
  creatureStatistics,
  CreatureTemplateSchema,
  type CreatureTemplate,
} from '../src';
import { creatureData } from './fixtures';

/**
 * Authored characters (C1b, ADR 0028). The four level-five fixtures are test data only, not the
 * playable characters (C4). Every expected value below was worked out by hand from the SRD 5.2.1
 * tables (Proficiency Bonus p. 8, Level 1 Hit Points by Class p. 22, Fixed Hit Points by Class
 * p. 23, each class's Core Traits), not with the code under test.
 */

function character(
  id: string,
  classId: string,
  level: number,
  abilities: [number, number, number, number, number, number],
  skills: string[],
  extra: Record<string, unknown> = {},
  expertise: string[] = [],
): Record<string, unknown> {
  const [strength, dexterity, constitution, intelligence, wisdom, charisma] = abilities;
  return creatureData(id, {
    abilities: { strength, dexterity, constitution, intelligence, wisdom, charisma },
    skillProficiencies: skills,
    character: { classes: [{ class: classId, level }], expertise },
    ...extra,
  });
}

function parse(data: Record<string, unknown>): CreatureTemplate {
  return CreatureTemplateSchema.parse(data);
}

function problems(data: Record<string, unknown>): string[] {
  const result = CreatureTemplateSchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

const FIGHTER = character(
  'fighter-5',
  'fighter',
  5,
  [16, 14, 15, 10, 12, 8],
  ['athletics', 'perception'],
);
const ROGUE = character(
  'rogue-5',
  'rogue',
  5,
  [8, 17, 14, 13, 12, 10],
  ['stealth', 'sleight-of-hand', 'perception', 'investigation'],
  { toolProficiencies: ['thieves-tools'] },
  ['stealth', 'sleight-of-hand'],
);
const CLERIC = character(
  'cleric-5',
  'cleric',
  5,
  [14, 10, 14, 10, 17, 12],
  ['insight', 'religion', 'medicine'],
);
const WIZARD = character(
  'wizard-5',
  'wizard',
  5,
  [8, 14, 12, 17, 12, 10],
  ['arcana', 'history', 'investigation'],
);

describe('four level-five characters (independent expected values)', () => {
  const cases = [
    {
      name: 'Fighter',
      data: FIGHTER,
      // d10: 10 + 2, then 4 × (6 + 2).
      maximumHitPoints: 44,
      hitPointDice: [{ die: 10, count: 5 }],
      saves: {
        strength: 6,
        dexterity: 2,
        constitution: 5,
        intelligence: 0,
        wisdom: 1,
        charisma: -1,
      },
      skills: { athletics: 6, perception: 4, stealth: 2, arcana: 0 },
      passivePerception: 14,
      initiative: 2,
    },
    {
      name: 'Rogue',
      data: ROGUE,
      // d8: 8 + 2, then 4 × (5 + 2).
      maximumHitPoints: 38,
      hitPointDice: [{ die: 8, count: 5 }],
      saves: {
        strength: -1,
        dexterity: 6,
        constitution: 2,
        intelligence: 4,
        wisdom: 1,
        charisma: 0,
      },
      // Expertise: 3 + 6.
      skills: { stealth: 9, 'sleight-of-hand': 9, perception: 4, investigation: 4, athletics: -1 },
      passivePerception: 14,
      initiative: 3,
    },
    {
      name: 'Cleric',
      data: CLERIC,
      // d8: 8 + 2, then 4 × (5 + 2).
      maximumHitPoints: 38,
      hitPointDice: [{ die: 8, count: 5 }],
      saves: {
        strength: 2,
        dexterity: 0,
        constitution: 2,
        intelligence: 0,
        wisdom: 6,
        charisma: 4,
      },
      skills: { insight: 6, religion: 3, medicine: 6, perception: 3 },
      passivePerception: 13,
      initiative: 0,
    },
    {
      name: 'Wizard',
      data: WIZARD,
      // d6: 6 + 1, then 4 × (4 + 1).
      maximumHitPoints: 27,
      hitPointDice: [{ die: 6, count: 5 }],
      saves: {
        strength: -1,
        dexterity: 2,
        constitution: 1,
        intelligence: 6,
        wisdom: 4,
        charisma: 0,
      },
      skills: { arcana: 6, history: 6, investigation: 6, perception: 1 },
      passivePerception: 11,
      initiative: 2,
    },
  ];

  for (const expected of cases) {
    it(`derives the ${expected.name}'s statistics`, () => {
      const template = parse(expected.data);
      const stats = creatureStatistics(template);
      expect(stats.proficiencyBonus).toBe(3);
      expect(savingThrowTotals(stats)).toEqual(expected.saves);
      expect(skillTotals(stats)).toMatchObject(expected.skills);
      expect(passivePerception(stats).total).toBe(expected.passivePerception);
      expect(totalOf(initiativeModifiers(stats))).toBe(expected.initiative);
      const hitPoints = characterHitPoints(template)!;
      expect(hitPoints.maximum.total).toBe(expected.maximumHitPoints);
      expect(hitPoints.hitPointDice).toEqual(expected.hitPointDice);
    });
  }

  it('shows where the Fighter’s Hit Points come from', () => {
    expect(characterHitPoints(parse(FIGHTER))!.maximum.parts).toEqual([
      { value: 10, label: 'Fighter level 1 (d10 maximum)', provenance: 'srd-5.2.1' },
      { value: 24, label: 'Fighter 4 more levels (6 each)', provenance: 'srd-5.2.1' },
      { value: 10, label: 'Constitution (+2 × 5)', provenance: 'srd-5.2.1' },
    ]);
  });

  it('gives the Rogue doubled thieves’ tools checks with Sleight of Hand, and advantage', () => {
    const stats = creatureStatistics(parse(ROGUE));
    const check = {
      ability: 'dexterity',
      skill: 'sleight-of-hand',
      tool: 'thieves-tools',
    } as const;
    expect(totalOf(abilityCheckModifiers(stats, check))).toBe(9);
    expect(toolAndSkillAdvantage(stats, check)).toBe(true);
  });
});

describe('level boundaries', () => {
  const fighterAt = (level: number, constitution = 10) =>
    character(`fighter-${level}`, 'fighter', level, [10, 10, constitution, 10, 10, 10], []);

  it('derives the proficiency bonus from level: +2 at 4, +3 at 5, +6 at 20', () => {
    expect(creatureStatistics(parse(fighterAt(1))).proficiencyBonus).toBe(2);
    expect(creatureStatistics(parse(fighterAt(4))).proficiencyBonus).toBe(2);
    expect(creatureStatistics(parse(fighterAt(5))).proficiencyBonus).toBe(3);
    expect(creatureStatistics(parse(fighterAt(20))).proficiencyBonus).toBe(6);
  });

  it('gives a level 1 character the die maximum, and a level 20 one 19 fixed levels more', () => {
    expect(characterHitPoints(parse(fighterAt(1)))!.maximum.total).toBe(10);
    expect(characterHitPoints(parse(fighterAt(20)))!.maximum.total).toBe(10 + 19 * 6);
    expect(characterHitPoints(parse(fighterAt(20)))!.hitPointDice).toEqual([
      { die: 10, count: 20 },
    ]);
  });

  it('rejects levels outside 1 to 20', () => {
    expect(problems(fighterAt(0)).length).toBeGreaterThan(0);
    expect(problems(fighterAt(21)).length).toBeGreaterThan(0);
    expect(problems(fighterAt(2.5)).length).toBeGreaterThan(0);
  });
});

describe('Constitution and Hit Points', () => {
  it('raises the maximum by one per level for each +1 of Constitution modifier, at every level', () => {
    for (const classId of ['barbarian', 'fighter', 'cleric', 'wizard']) {
      for (let level = 1; level <= 20; level++) {
        const at = (constitution: number) =>
          characterHitPoints(
            parse(character('x', classId, level, [10, 10, constitution, 10, 10, 10], [])),
          )!.maximum.total;
        expect(at(12) - at(10)).toBe(level);
        expect(at(18) - at(10)).toBe(4 * level);
        expect(at(10) - at(8)).toBe(level);
      }
    }
  });

  it('handles negative modifiers: Wizard 5 with Constitution 8 has 17', () => {
    // 6 − 1, then 4 × (4 − 1).
    const wizard = character('w', 'wizard', 5, [8, 14, 8, 17, 12, 10], []);
    expect(characterHitPoints(parse(wizard))!.maximum.total).toBe(17);
  });

  it('gives at least 1 Hit Point for each level after the first', () => {
    // Wizard 5, Constitution 3 (−4): 6 − 4 = 2, then 4 × max(1, 4 − 4) = 4.
    const frail = parse(character('w', 'wizard', 5, [8, 14, 3, 17, 12, 10], []));
    const hitPoints = characterHitPoints(frail)!.maximum;
    expect(hitPoints.total).toBe(6);
    expect(hitPoints.parts.at(-1)).toEqual({
      value: 4,
      label: 'At least 1 per level',
      provenance: 'implementation',
    });
    // Barbarian 3, Constitution 1 (−5): 12 − 5 = 7, then 2 × (7 − 5) = 4: no floor needed.
    const barbarian = parse(character('b', 'barbarian', 3, [16, 10, 1, 8, 10, 8], []));
    expect(characterHitPoints(barbarian)!.maximum.total).toBe(11);
    expect(characterHitPoints(barbarian)!.maximum.parts.map((part) => part.label)).not.toContain(
      'At least 1 per level',
    );
  });
});

describe('invalid character configurations are rejected', () => {
  it('Expertise without the skill proficiency', () => {
    const data = character('r', 'rogue', 1, [8, 17, 14, 13, 12, 10], ['stealth'], {}, ['arcana']);
    expect(problems(data)).toContain('Expertise in arcana needs proficiency in arcana');
  });

  it('Expertise twice in one skill', () => {
    const data = character('r', 'rogue', 1, [8, 17, 14, 13, 12, 10], ['stealth'], {}, [
      'stealth',
      'stealth',
    ]);
    expect(problems(data)).toContain('Expertise in stealth is given twice');
  });

  it('a proficiency bonus written beside a level', () => {
    expect(problems({ ...FIGHTER, proficiencyBonus: 3 })).toContain(
      'a character takes its proficiency bonus from its level: remove proficiencyBonus',
    );
  });

  it('missing ability scores', () => {
    const { abilities: _omitted, ...data } = FIGHTER;
    expect(problems(data)).toContain('a character needs all six ability scores');
  });

  it('a score above 20', () => {
    const data = character('f', 'fighter', 5, [21, 14, 15, 10, 12, 8], []);
    expect(problems(data)).toContain("a character's strength is at most 20");
  });

  it('a character section on an NPC or a monster', () => {
    expect(problems({ ...FIGHTER, kind: 'npc' })).toContain(
      'only a player character can have a character section, not a npc template',
    );
    expect(problems({ ...FIGHTER, kind: 'monster' }).length).toBe(1);
  });

  it('more than one class, an unknown class, or none', () => {
    const two = {
      ...FIGHTER,
      character: {
        classes: [
          { class: 'fighter', level: 3 },
          { class: 'rogue', level: 2 },
        ],
      },
    };
    expect(problems(two)).toContain('multiclassing is not supported yet: give one class');
    expect(problems(character('x', 'artificer', 5, [10, 10, 10, 10, 10, 10], [])).length).toBe(1);
    expect(problems({ ...FIGHTER, character: { classes: [] } }).length).toBe(1);
  });

  it('accepts all four valid fixtures', () => {
    for (const data of [FIGHTER, ROGUE, CLERIC, WIZARD]) expect(problems(data)).toEqual([]);
  });
});

describe('stat blocks are unchanged', () => {
  it('keeps a written proficiency bonus, or 2, and no saving throw proficiencies', () => {
    const npc = parse(creatureData('npc', { kind: 'npc', proficiencyBonus: 4 }));
    expect(creatureStatistics(npc)).toMatchObject({
      proficiencyBonus: 4,
      expertise: [],
      savingThrowProficiencies: [],
    });
    expect(creatureStatistics(parse(creatureData('plain'))).proficiencyBonus).toBe(2);
    expect(characterHitPoints(npc)).toBeUndefined();
  });
});
