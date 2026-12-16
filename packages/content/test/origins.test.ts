import {
  passivePerception,
  savingThrowTotals,
  skillTotals,
  toolProficiency,
  totalOf,
} from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  BackgroundDefinitionSchema,
  characterAbilityScores,
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterLoad,
  creatureStatistics,
  CreatureTemplateSchema,
  FeatDefinitionSchema,
  loadContent,
  type ContentBundle,
  type RawContentFile,
} from '../src';
import { creatureData, criminalRogueData, originFiles } from './fixtures';

/**
 * Character origins (C3a, ADR 0031): SRD 5.2.1 backgrounds ("Character Origins", p. 83), Origin
 * feats ("Feats", p. 87), languages (p. 20) and ability increases (p. 21). Expected values are
 * worked out by hand from the SRD tables, not with the code under test.
 */

const file = (data: Record<string, unknown>): RawContentFile => ({
  path: `creatures/${String(data.id)}.json`,
  data,
});

function load(
  creatures: Record<string, unknown>[],
  extra: { backgrounds?: RawContentFile[]; feats?: RawContentFile[] } = {},
) {
  const origins = originFiles();
  return loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: creatures.map(file),
    backgrounds: [...origins.backgrounds, ...(extra.backgrounds ?? [])],
    feats: [...origins.feats, ...(extra.feats ?? [])],
  });
}

function bundle(creatures: Record<string, unknown>[]): ContentBundle {
  const result = load(creatures);
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

function problemsOf(creature: Record<string, unknown>): string[] {
  const result = load([creature]);
  return result.ok ? [] : result.problems.map((p) => p.message);
}

/** A level-1 Fighter with the Soldier background (Fighter Standard Array, p. 21). */
function soldierFighter(choices: Record<string, unknown> = {}, level = 1) {
  return creatureData('soldier-fighter', {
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
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        ...choices,
      },
    },
  });
}

describe('SRD backgrounds and Origin feats', () => {
  it('loads the four backgrounds and four Origin feats in content/', () => {
    const result = bundle([]);
    expect([...result.backgrounds.keys()].sort()).toEqual([
      'acolyte',
      'criminal',
      'sage',
      'soldier',
    ]);
    expect([...result.feats.keys()].sort()).toEqual([
      'alert',
      'magic-initiate',
      'savage-attacker',
      'skilled',
    ]);
    for (const feat of result.feats.values()) expect(feat.category).toBe('origin');
  });

  it('matches the SRD entries (p. 83)', () => {
    const { backgrounds } = bundle([]);
    expect(backgrounds.get('criminal')).toMatchObject({
      abilityScores: ['dexterity', 'constitution', 'intelligence'],
      feat: { id: 'alert' },
      skillProficiencies: ['sleight-of-hand', 'stealth'],
      tool: { tool: 'thieves-tools' },
    });
    expect(backgrounds.get('soldier')).toMatchObject({
      abilityScores: ['strength', 'dexterity', 'constitution'],
      feat: { id: 'savage-attacker' },
      skillProficiencies: ['athletics', 'intimidation'],
      tool: { choose: 'gaming-set' },
    });
    expect(backgrounds.get('acolyte')).toMatchObject({
      abilityScores: ['intelligence', 'wisdom', 'charisma'],
      feat: { id: 'magic-initiate', preset: { list: 'cleric' } },
      skillProficiencies: ['insight', 'religion'],
      tool: { tool: 'calligraphers-supplies' },
    });
    expect(backgrounds.get('sage')).toMatchObject({
      abilityScores: ['constitution', 'intelligence', 'wisdom'],
      feat: { id: 'magic-initiate', preset: { list: 'wizard' } },
      skillProficiencies: ['arcana', 'history'],
      tool: { tool: 'calligraphers-supplies' },
    });
  });

  it('rejects malformed definitions', () => {
    const criminal = originFiles().backgrounds.find((f) => f.path.endsWith('criminal.json'))!;
    const data = criminal.data as Record<string, unknown>;
    expect(
      BackgroundDefinitionSchema.safeParse({
        ...data,
        abilityScores: ['dexterity', 'dexterity', 'intelligence'],
      }).success,
    ).toBe(false);
    expect(
      BackgroundDefinitionSchema.safeParse({ ...data, skillProficiencies: ['stealth', 'stealth'] })
        .success,
    ).toBe(false);
    const alert = originFiles().feats.find((f) => f.path.endsWith('alert.json'))!.data as Record<
      string,
      unknown
    >;
    expect(
      FeatDefinitionSchema.safeParse({
        ...alert,
        benefits: [{ name: 'X', summary: 'Y.', automation: { status: 'unavailable' } }],
      }).success,
    ).toBe(false);
    expect(
      FeatDefinitionSchema.safeParse({
        ...alert,
        benefits: [{ name: 'X', summary: 'Y.', automation: { status: 'applied' } }],
      }).success,
    ).toBe(false);
  });

  it('requires a background to give an Origin feat that exists', () => {
    const criminal = originFiles().backgrounds.find((f) => f.path.endsWith('criminal.json'))!;
    const result = load([], {
      backgrounds: [
        {
          path: 'backgrounds/test.json',
          data: { ...(criminal.data as object), id: 'test-bg', feat: { id: 'missing-feat' } },
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.problems.map((p) => p.message)).toContain('unknown feat "missing-feat"');
  });
});

describe('a character built from origins', () => {
  const content = bundle([criminalRogueData(), soldierFighter()]);
  const rogue = content.creatures.get('criminal-rogue')!;
  const fighter = content.creatures.get('soldier-fighter')!;

  it('keeps the authored scores as base scores and derives the final ones', () => {
    // Standard Array for a Rogue (p. 21) plus Criminal +1/+1/+1 (p. 83).
    expect(rogue.abilities).toMatchObject({ dexterity: 15, constitution: 13, intelligence: 14 });
    const stats = creatureStatistics(rogue, content);
    expect(stats.abilities).toEqual({
      strength: 12,
      dexterity: 16,
      constitution: 14,
      intelligence: 15,
      wisdom: 10,
      charisma: 8,
    });
    expect(characterAbilityScores(rogue, content)!.parts.dexterity).toEqual([
      { value: 15, label: 'Base score', provenance: 'homebrew' },
      { value: 1, label: 'Criminal background', provenance: 'srd-5.2.1' },
    ]);
  });

  it('takes its skills and tools from its background', () => {
    const stats = creatureStatistics(rogue, content);
    expect(stats.skillProficiencies).toEqual(['sleight-of-hand', 'stealth']);
    expect(stats.toolProficiencies).toEqual(['thieves-tools']);
    const build = characterBuild(rogue, content)!;
    expect(build.skills.get('stealth')).toEqual([
      { label: 'Criminal background', provenance: 'srd-5.2.1' },
    ]);
    expect([...build.languages.keys()]).toEqual(['common', 'elvish', 'halfling']);
    expect(build.feats.map((entry) => entry.feat.id)).toEqual(['alert']);
    expect(build.problems).toEqual([]);
  });

  it('records a chosen Gaming Set, which counts for Gaming Set checks', () => {
    const stats = creatureStatistics(fighter, content);
    expect(stats.toolProficiencies).toEqual(['dice-set']);
    expect(toolProficiency(stats, 'gaming-set')).toBe('proficient');
    expect(characterBuild(fighter, content)!.tools.get('dice-set')).toEqual([
      { label: 'Soldier background', provenance: 'srd-5.2.1', choice: 'background.tool' },
    ]);
  });

  it('adds Alert to Initiative: Dexterity +3 and the Proficiency Bonus +3', () => {
    expect(characterInitiative(rogue, content)).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Alert (Proficiency Bonus)', provenance: 'srd-5.2.1' },
    ]);
    // The Soldier's Savage Attacker gives no Initiative bonus.
    expect(totalOf(characterInitiative(fighter, content))).toBe(2);
  });

  it('needs the backgrounds and feats to compute its statistics', () => {
    expect(() => creatureStatistics(rogue)).toThrow(/need the backgrounds and feats/);
    expect(() => characterHitPoints(rogue)).toThrow(/need the backgrounds and feats/);
  });
});

describe('ability increases apply exactly once, everywhere', () => {
  // Soldier Fighter: Strength 15 + 2 = 17 (+3), Constitution 13 + 1 = 14 (+2), Dexterity 14 (+2).
  const content = bundle([soldierFighter({}, 5)]);
  const fighter = content.creatures.get('soldier-fighter')!;
  const stats = creatureStatistics(fighter, content);

  it('in the scores and modifiers', () => {
    expect(stats.abilities).toMatchObject({ strength: 17, constitution: 14 });
  });

  it('in Hit Points: d10 + 4 levels at 6, plus Constitution +2 per level (p. 22, p. 23)', () => {
    expect(characterHitPoints(fighter, content)!.maximum.total).toBe(10 + 4 * 6 + 2 * 5);
  });

  it('in carrying capacity: Strength 17 × 15 lb (p. 178)', () => {
    expect(characterLoad(fighter, content)!.capacity.carryLb).toBe(255);
  });

  it('in Armor Class without armour: 10 + Dexterity (p. 7)', () => {
    expect(characterDefenses(fighter, content)!.armorClass.total).toBe(12);
  });

  it('in skills, saving throws and Passive Perception (PB +3 at level 5)', () => {
    expect(skillTotals(stats).athletics).toBe(3 + 3);
    expect(skillTotals(stats).intimidation).toBe(1 + 3);
    // Fighter saves: Strength and Constitution (p. 47).
    expect(savingThrowTotals(stats)).toMatchObject({ strength: 6, constitution: 5, dexterity: 2 });
    expect(passivePerception(stats).total).toBe(10);
  });

  it('only once however often it is derived', () => {
    const again = creatureStatistics(fighter, content);
    expect(again.abilities).toEqual(stats.abilities);
    expect(creatureStatistics(fighter, content).abilities?.strength).toBe(17);
  });
});

describe('validation of origins and answers', () => {
  const answers = (choices: Record<string, unknown>) =>
    criminalRogueData('r', { choices: { 'origin.languages': ['elvish', 'halfling'], ...choices } });
  const increase = (value: unknown) => answers({ 'background.ability-scores': value });

  it('accepts +2/+1 and +1/+1/+1 to the background abilities only (p. 83)', () => {
    expect(problemsOf(increase({ dexterity: 2, intelligence: 1 }))).toEqual([]);
    expect(problemsOf(increase({ dexterity: 2, intelligence: 2 }))).toEqual([
      'background.ability-scores: increases must be +2/+1 or +1/+1/+1 to different abilities',
    ]);
    expect(problemsOf(increase({ dexterity: 2 }))).toEqual([
      'background.ability-scores: increases must be +2/+1 or +1/+1/+1 to different abilities',
    ]);
    expect(problemsOf(increase({ strength: 2, dexterity: 1 }))).toEqual([
      'background.ability-scores: strength cannot be increased by Criminal background',
    ]);
  });

  it('rejects an increase above 20 (p. 83)', () => {
    const high = criminalRogueData(
      'r',
      {
        abilityMethod: 'unspecified',
        choices: {
          'background.ability-scores': { dexterity: 2, intelligence: 1 },
          'origin.languages': ['elvish', 'halfling'],
        },
      },
      {
        abilities: {
          strength: 8,
          dexterity: 19,
          constitution: 13,
          intelligence: 14,
          wisdom: 10,
          charisma: 8,
        },
      },
    );
    expect(problemsOf(high)).toEqual(['Criminal background would raise Dexterity to 21, above 20']);
  });

  it('requires every answer and rejects unknown ones', () => {
    expect(problemsOf(answers({}))).toEqual([
      'background.ability-scores: no answer for Criminal background',
    ]);
    expect(
      problemsOf(
        answers({
          'background.ability-scores': { dexterity: 2, intelligence: 1 },
          'background.tool': 'dice-set',
        }),
      ),
    ).toEqual(['background.tool: no such choice for this character']);
  });

  it('checks the base scores against the method', () => {
    const rogue = criminalRogueData(
      'r',
      {},
      {
        abilities: {
          strength: 15,
          dexterity: 15,
          constitution: 13,
          intelligence: 14,
          wisdom: 10,
          charisma: 8,
        },
      },
    );
    expect(problemsOf(rogue)).toEqual([
      'character.abilityMethod: base scores 15, 15, 13, 14, 10, 8 are not the Standard Array 15, 14, 13, 12, 10, 8',
    ]);
  });

  it('requires two different standard languages besides Common (p. 20)', () => {
    const languages = (picks: unknown) =>
      criminalRogueData('r', {
        choices: {
          'background.ability-scores': { dexterity: 2, intelligence: 1 },
          'origin.languages': picks,
        },
      });
    expect(problemsOf(languages(['elvish']))).toEqual([
      'origin.languages: choose 2 different standard languages',
    ]);
    expect(problemsOf(languages(['elvish', 'elvish']))).toEqual([
      'origin.languages: choose 2 different standard languages',
    ]);
    expect(problemsOf(languages(['common', 'elvish']))).toEqual([
      'origin.languages: "common" is not a standard language other than Common',
    ]);
    expect(problemsOf(languages(['thieves-cant', 'elvish']))).toEqual([
      'origin.languages: "thieves-cant" is not a standard language other than Common',
    ]);
  });

  it('requires a variant for a Gaming Set choice', () => {
    expect(problemsOf(soldierFighter({ 'background.tool': 'gaming-set' }))).toEqual([
      'background.tool: choose one of dice-set, dragonchess-set, playing-card-set, three-dragon-ante-set',
    ]);
  });

  it('rejects a background that does not exist', () => {
    expect(problemsOf(criminalRogueData('r', { background: 'pirate' }))).toEqual([
      'background: unknown background "pirate"',
      'background.ability-scores: no such choice for this character',
    ]);
  });

  it('rejects flat proficiency lists and Expertise beside a background', () => {
    const result = CreatureTemplateSchema.safeParse(
      criminalRogueData(
        'r',
        { expertise: ['stealth'] },
        { skillProficiencies: ['stealth'], toolProficiencies: ['thieves-tools'] },
      ),
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toEqual([
        'a character with a background takes its skills from its options: remove skillProficiencies',
        'a character with a background takes its tools from its options: remove toolProficiencies',
        'a character with a background gains Expertise from class features (C3d): remove expertise and answer the Expertise choice',
      ]);
    }
  });

  it('rejects answers without a background', () => {
    const result = CreatureTemplateSchema.safeParse(
      creatureData('x', {
        abilities: {
          strength: 10,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        },
        character: {
          classes: [{ class: 'fighter', level: 1 }],
          choices: { 'origin.languages': ['elvish', 'orc'] },
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects Acolyte and Sage until spell definitions exist (Magic Initiate, C3g)', () => {
    const acolyte = criminalRogueData('r', {
      background: 'acolyte',
      abilityMethod: 'unspecified',
      choices: {
        'background.ability-scores': { wisdom: 2, charisma: 1 },
        'background.feat.ability': 'wisdom',
        'background.feat.cantrips': ['guidance', 'thaumaturgy'],
        'background.feat.spell': ['bless'],
        'origin.languages': ['elvish', 'halfling'],
      },
    });
    expect(problemsOf(acolyte)).toEqual([
      'background.feat.cantrips: spell choices need spell definitions, which arrive with spellcasting (C3g)',
      'background.feat.spell: spell choices need spell definitions, which arrive with spellcasting (C3g)',
    ]);
    // The background fixes the spell list: answering it too is an error.
    const fixed = criminalRogueData('r', {
      background: 'acolyte',
      abilityMethod: 'unspecified',
      choices: {
        'background.ability-scores': { wisdom: 2, charisma: 1 },
        'background.feat.list': 'wizard',
        'background.feat.ability': 'wisdom',
        'origin.languages': ['elvish', 'halfling'],
      },
    });
    expect(problemsOf(fixed)).toContain(
      'background.feat.list: Acolyte background already fixes this choice',
    );
  });
});

describe('redundant choices (implementation rule: SRD 5.2.1 has no replacement rule)', () => {
  // A homebrew test background giving Skilled, so a chosen skill can overlap a fixed one.
  const criminal = originFiles().backgrounds.find((f) => f.path.endsWith('criminal.json'))!;
  const scholar = {
    path: 'backgrounds/test-scholar.json',
    data: {
      ...(criminal.data as object),
      id: 'test-scholar',
      name: 'Test Scholar',
      provenance: 'homebrew',
      feat: { id: 'skilled' },
    },
  };
  const character = (picks: unknown) =>
    criminalRogueData('r', {
      background: 'test-scholar',
      choices: {
        'background.ability-scores': { dexterity: 2, intelligence: 1 },
        'background.feat.proficiencies': picks,
        'origin.languages': ['elvish', 'halfling'],
      },
    });
  const problems = (picks: unknown) => {
    const result = load([character(picks)], { backgrounds: [scholar] });
    return result.ok ? [] : result.problems.map((p) => p.message);
  };

  it('accepts three new skills or tools', () => {
    expect(problems(['arcana', 'lute', 'history'])).toEqual([]);
    const result = load([character(['arcana', 'lute', 'history'])], { backgrounds: [scholar] });
    if (!result.ok) throw new Error('expected valid content');
    const stats = creatureStatistics(result.bundle.creatures.get('r')!, result.bundle);
    expect(stats.skillProficiencies).toEqual(['sleight-of-hand', 'stealth', 'arcana', 'history']);
    expect(stats.toolProficiencies).toEqual(['thieves-tools', 'lute']);
  });

  it('rejects a choice of something another source already grants', () => {
    expect(problems(['stealth', 'arcana', 'history'])).toEqual([
      'background.feat.proficiencies: Stealth is already granted by Test Scholar background; choose another',
    ]);
    expect(problems(['thieves-tools', 'arcana', 'history'])).toEqual([
      "background.feat.proficiencies: Thieves' Tools is already granted by Test Scholar background; choose another",
    ]);
  });

  it('rejects a repeated pick, a tool category and unknown names', () => {
    expect(problems(['arcana', 'arcana', 'history'])).toEqual([
      'background.feat.proficiencies: choose 3 different skills or tools',
    ]);
    expect(problems(['arcana', 'gaming-set', 'history'])).toEqual([
      'background.feat.proficiencies: choose one kind of Gaming Set, not the category',
    ]);
    expect(problems(['arcana', 'juggling', 'history'])).toEqual([
      'background.feat.proficiencies: "juggling" is neither a skill nor a tool',
    ]);
  });
});

describe('review round 1 (PR 38)', () => {
  const origins = originFiles();
  const raw = (list: RawContentFile[], id: string) =>
    list.find((f) => f.path.endsWith(`/${id}.json`))!.data as Record<string, unknown>;
  const backgroundsOf = (...ids: string[]) =>
    new Map(ids.map((id) => [id, BackgroundDefinitionSchema.parse(raw(origins.backgrounds, id))]));
  const featsOf = (...ids: string[]) =>
    new Map(ids.map((id) => [id, FeatDefinitionSchema.parse(raw(origins.feats, id))]));
  const rogue = CreatureTemplateSchema.parse(criminalRogueData());

  it('rejects a partial build at the statistics boundary instead of dropping its grants', () => {
    // Empty maps: the background is unknown, so Dexterity would fall to 15 and skills vanish.
    expect(() => creatureStatistics(rogue, { backgrounds: new Map(), feats: new Map() })).toThrow(
      /criminal-rogue has an invalid character build: background: unknown background "criminal"/,
    );
    // Criminal without Alert: the Initiative bonus would vanish.
    expect(() =>
      characterInitiative(rogue, { backgrounds: backgroundsOf('criminal'), feats: new Map() }),
    ).toThrow(/criminal-rogue has an invalid character build: .*unknown feat "alert"/);
    expect(() =>
      characterHitPoints(rogue, { backgrounds: backgroundsOf('criminal'), feats: new Map() }),
    ).toThrow(/invalid character build/);
    // Control: the complete catalog derives the final values.
    const catalog = { backgrounds: backgroundsOf('criminal'), feats: featsOf('alert') };
    expect(creatureStatistics(rogue, catalog).abilities?.dexterity).toBe(16);
    expect(totalOf(characterInitiative(rogue, catalog))).toBe(6);
    // The diagnostics stay available without throwing.
    expect(characterBuild(rogue, { backgrounds: new Map(), feats: new Map() })!.problems).toContain(
      'background: unknown background "criminal"',
    );
  });

  it('forbids mechanical grants from described or unavailable benefits', () => {
    const alert = raw(origins.feats, 'alert');
    const benefits = alert.benefits as Record<string, unknown>[];
    const contradictory = {
      ...alert,
      benefits: [
        { ...benefits[0], automation: { status: 'unavailable', needs: ['combat'] } },
        benefits[1],
      ],
    };
    const result = FeatDefinitionSchema.safeParse(contradictory);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toEqual([
        'a unavailable benefit cannot grant a mechanical bonus',
      ]);
    }
    const skilled = raw(origins.feats, 'skilled');
    const described = {
      ...skilled,
      benefits: [
        {
          ...(skilled.benefits as Record<string, unknown>[])[0],
          automation: { status: 'described' },
        },
      ],
    };
    const skilledResult = FeatDefinitionSchema.safeParse(described);
    expect(skilledResult.success).toBe(false);
    if (!skilledResult.success) {
      expect(skilledResult.error.issues.map((i) => i.message)).toEqual([
        'a described benefit cannot use the skill-or-tool choice "proficiencies"',
        'the skill-or-tool choice "proficiencies" is not used by an applied or calculated benefit',
      ]);
    }
    // Controls: the SRD definitions parse, and Magic Initiate's spell choices stay pending.
    expect(FeatDefinitionSchema.safeParse(alert).success).toBe(true);
    expect(FeatDefinitionSchema.safeParse(skilled).success).toBe(true);
    const magic = FeatDefinitionSchema.parse(raw(origins.feats, 'magic-initiate'));
    expect(magic.benefits.map((b) => b.automation.status)).toEqual([
      'unavailable',
      'unavailable',
      'unavailable',
    ]);
  });

  it('rejects a generic tool with variants as a fixed background tool', () => {
    const soldier = raw(origins.backgrounds, 'soldier');
    for (const tool of ['gaming-set', 'musical-instrument']) {
      expect(
        BackgroundDefinitionSchema.safeParse({ ...soldier, tool: { tool } }).success,
        tool,
      ).toBe(false);
    }
    // Controls: a specific variant, the choose form, and a stat block naming the generic tool.
    expect(
      BackgroundDefinitionSchema.safeParse({ ...soldier, tool: { tool: 'dice-set' } }).success,
    ).toBe(true);
    expect(BackgroundDefinitionSchema.safeParse(soldier).success).toBe(true);
    expect(
      CreatureTemplateSchema.safeParse(
        creatureData('gambler', { kind: 'npc', toolProficiencies: ['gaming-set'] }),
      ).success,
    ).toBe(true);
  });

  it('checks a declared ability method without a background', () => {
    const plain = (abilityMethod?: string) =>
      creatureData('plain', {
        abilities: {
          strength: 20,
          dexterity: 15,
          constitution: 13,
          intelligence: 14,
          wisdom: 10,
          charisma: 8,
        },
        skillProficiencies: ['stealth'],
        character: {
          classes: [{ class: 'rogue', level: 5 }],
          ...(abilityMethod ? { abilityMethod } : {}),
        },
      });
    const result = CreatureTemplateSchema.safeParse(plain('standard-array'));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toEqual([
        'base scores 20, 15, 13, 14, 10, 8 are not the Standard Array 15, 14, 13, 12, 10, 8',
      ]);
    }
    // Controls: no method declared, or `unspecified`, stays valid.
    expect(CreatureTemplateSchema.safeParse(plain()).success).toBe(true);
    expect(CreatureTemplateSchema.safeParse(plain('unspecified')).success).toBe(true);
  });
});

describe('review round 2 (PR 38): unreferenced mechanical choices', () => {
  const skilled = originFiles().feats.find((f) => f.path.endsWith('/skilled.json'))!.data as Record<
    string,
    unknown
  >;
  const benefit = (skilled.benefits as Record<string, unknown>[])[0]!;
  const withoutUses = (status: Record<string, unknown>, uses?: string[]) => {
    const { uses: _ignored, ...rest } = benefit;
    return { ...rest, automation: status, ...(uses ? { uses } : {}) };
  };
  const unavailable = { status: 'unavailable', needs: ['combat'] };
  const described = { status: 'described' };
  const issues = (feat: Record<string, unknown>) => {
    const result = FeatDefinitionSchema.safeParse(feat);
    return result.success ? [] : result.error.issues.map((i) => i.message);
  };
  const skillMessage =
    'the skill-or-tool choice "proficiencies" is not used by an applied or calculated benefit';

  it('rejects a skill-or-tool choice no automated benefit uses (omitted or empty uses)', () => {
    for (const [status, uses] of [
      [unavailable, undefined],
      [unavailable, []],
      [described, undefined],
      [described, []],
    ] as const) {
      expect(
        issues({ ...skilled, benefits: [withoutUses(status, uses as string[] | undefined)] }),
      ).toEqual([skillMessage]);
    }
  });

  it('rejects an ability-increase choice no automated benefit uses', () => {
    const feat = {
      ...skilled,
      id: 'test-boost',
      name: 'Test Boost',
      provenance: 'homebrew',
      choices: [
        {
          id: 'boost',
          kind: 'ability-increase',
          from: ['strength', 'dexterity'],
          patterns: [[1]],
          maximum: 20,
        },
      ],
    };
    const message =
      'the ability-increase choice "boost" is not used by an applied or calculated benefit';
    expect(issues({ ...feat, benefits: [withoutUses(unavailable)] })).toEqual([message]);
    expect(issues({ ...feat, benefits: [withoutUses(described, [])] })).toEqual([message]);
    // Control: the same choice used by an applied benefit is valid.
    expect(issues({ ...feat, benefits: [withoutUses({ status: 'applied' }, ['boost'])] })).toEqual(
      [],
    );
  });

  it('keeps the linked Skilled definition, which grants each selection once', () => {
    expect(issues(skilled)).toEqual([]);
    const criminal = originFiles().backgrounds.find((f) => f.path.endsWith('/criminal.json'))!;
    const scholar = {
      path: 'backgrounds/test-scholar.json',
      data: {
        ...(criminal.data as object),
        id: 'test-scholar',
        name: 'Test Scholar',
        provenance: 'homebrew',
        feat: { id: 'skilled' },
      },
    };
    const result = load(
      [
        criminalRogueData('r', {
          background: 'test-scholar',
          choices: {
            'background.ability-scores': { dexterity: 2, intelligence: 1 },
            'background.feat.proficiencies': ['arcana', 'lute', 'history'],
            'origin.languages': ['elvish', 'halfling'],
          },
        }),
      ],
      { backgrounds: [scholar] },
    );
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const stats = creatureStatistics(result.bundle.creatures.get('r')!, result.bundle);
    expect(stats.skillProficiencies).toEqual(['sleight-of-hand', 'stealth', 'arcana', 'history']);
    expect(stats.toolProficiencies).toEqual(['thieves-tools', 'lute']);
    // Magic Initiate's spell, list and ability choices stay on unavailable benefits.
    const magic = originFiles().feats.find((f) => f.path.endsWith('/magic-initiate.json'))!;
    expect(issues(magic.data as Record<string, unknown>)).toEqual([]);
  });
});
