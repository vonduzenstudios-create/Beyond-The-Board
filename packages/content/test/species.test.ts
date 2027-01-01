import { describe, expect, it } from 'vitest';
import {
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterLoad,
  combatProfile,
  CombatStatBlockSchema,
  creatureStatistics,
  CreatureTemplateSchema,
  FeatDefinitionSchema,
  loadContent,
  SpeciesDefinitionSchema,
  type ContentBundle,
  type SpeciesDefinition,
} from '../src';
import chainMail from '../../../content/items/chain-mail.json';
import { criminalRogueData, originFiles } from './fixtures';

/**
 * Species (C3b, ADR 0031): the nine SRD 5.2.1 species ("Character Origins", pp. 83-86) on a
 * level-5 Criminal Rogue (Standard Array, +1 Dex/Con/Int: Str 12, Con 14). Expected numbers are
 * worked out by hand from the SRD text, not with the code under test.
 */

const CRIMINAL_CHOICES = {
  'background.ability-scores': { dexterity: 1, constitution: 1, intelligence: 1 },
  'origin.languages': ['elvish', 'halfling'],
};

function load(
  creatures: Record<string, unknown>[],
  extraSpecies: Record<string, unknown>[] = [],
  extra: { feats?: Record<string, unknown>[]; backgrounds?: Record<string, unknown>[] } = {},
) {
  const origins = originFiles();
  return loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: creatures.map((data) => ({ path: `creatures/${String(data.id)}.json`, data })),
    backgrounds: [
      ...origins.backgrounds,
      ...(extra.backgrounds ?? []).map((data) => ({
        path: `backgrounds/${String(data.id)}.json`,
        data,
      })),
    ],
    feats: [
      ...origins.feats,
      ...(extra.feats ?? []).map((data) => ({ path: `feats/${String(data.id)}.json`, data })),
    ],
    items: [{ path: 'items/chain-mail.json', data: chainMail }],
    spells: origins.spells,
    species: [
      ...origins.species,
      ...extraSpecies.map((data) => ({ path: `species/${String(data.id)}.json`, data })),
    ],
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

/** A level-`level` Criminal Rogue of `species` with extra species answers. */
function rogue(
  species: string,
  choices: Record<string, unknown> = {},
  template: Record<string, unknown> = {},
  level = 5,
) {
  return criminalRogueData(
    'r',
    {
      species,
      classes: [{ class: 'rogue', level }],
      choices: { ...CRIMINAL_CHOICES, ...choices },
    },
    template,
  );
}

const speciesData = (id: string) =>
  originFiles().species.find((f) => f.path.endsWith(`/${id}.json`))!.data as Record<
    string,
    unknown
  >;
const allSpecies = (): SpeciesDefinition[] =>
  originFiles().species.map((f) => SpeciesDefinitionSchema.parse(f.data));

/** Valid answers to a species' choices, the given option chosen for its option choice. */
function answersFor(species: SpeciesDefinition, option?: string): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  for (const choice of species.choices) {
    const key = `species.${choice.id}`;
    if (choice.kind === 'option') answers[key] = option ?? choice.options[0]!.id;
    if (choice.kind === 'ability') answers[key] = 'intelligence';
    // Criminal already gives Sleight of Hand and Stealth.
    if (choice.kind === 'skill') answers[key] = choice.from === 'any' ? ['arcana'] : ['insight'];
    if (choice.kind === 'feat') {
      answers[key] = 'skilled';
      answers[`${key}.proficiencies`] = ['history', 'medicine', 'lute'];
    }
  }
  return answers;
}

describe('species definitions (pp. 83-86)', () => {
  it('validates every SRD species with every option and size it allows', () => {
    let built = 0;
    for (const species of allSpecies()) {
      const optionChoice = species.choices.find((c) => c.kind === 'option');
      const options =
        optionChoice?.kind === 'option' ? optionChoice.options.map((o) => o.id) : [undefined];
      for (const option of options) {
        for (const size of species.sizes) {
          const speedFeet = option === 'wood-elf' ? 35 : species.speedFeet;
          const label = `${species.id} ${option ?? ''} ${size}`;
          expect(
            problemsOf(rogue(species.id, answersFor(species, option), { size, speedFeet })),
            label,
          ).toEqual([]);
          built += 1;
        }
      }
    }
    // Dragonborn 10 ancestries, Dwarf, Elf 3 lineages, Gnome 2, Goliath 6, Halfling,
    // Human 2 sizes, Orc, Tiefling 3 legacies x 2 sizes.
    expect(built).toBe(10 + 1 + 3 + 2 + 6 + 1 + 2 + 1 + 6);
  });

  it('selects one Darkvision range for each species, lineage and size (#317)', () => {
    for (const species of allSpecies()) {
      const choice = species.choices.find((c) => c.kind === 'option');
      const options = choice?.kind === 'option' ? choice.options.map((o) => o.id) : [undefined];
      for (const option of options)
        for (const size of species.sizes) {
          const speedFeet = option === 'wood-elf' ? 35 : species.speedFeet;
          const data = rogue(species.id, answersFor(species, option), { size, speedFeet });
          const bundle = bundleOf(data);
          const range = characterBuild(bundle.creatures.get('r')!, bundle)?.darkvision;
          const expected =
            option === 'drow' || ['orc', 'dwarf'].includes(species.id)
              ? 120
              : ['dragonborn', 'elf', 'gnome', 'tiefling'].includes(species.id)
                ? 60
                : undefined;
          expect(range?.value, [species.id, option, size].join(' ')).toBe(expected);
          if (expected)
            expect(range).toMatchObject({
              provenance: 'srd-5.2.1',
              label: option === 'drow' ? 'Elven Lineage (Drow)' : 'Darkvision',
            });
        }
    }
  });

  it.each([0, -5, 11, 1.5, '120'])('rejects a malformed Darkvision range %s', (feet) => {
    const dwarf = speciesData('dwarf');
    const traits = (dwarf.traits as Record<string, unknown>[]).map((t) =>
      t.name === 'Darkvision' ? { ...t, grants: [{ kind: 'darkvision', feet }] } : t,
    );
    expect(SpeciesDefinitionSchema.safeParse({ ...dwarf, traits }).success).toBe(false);
  });

  it('labels every trait with how far it is automated', () => {
    const statuses = Object.fromEntries(
      allSpecies().map((s) => [
        s.id,
        s.traits.filter((t) => t.automation.status !== 'unavailable').map((t) => t.name),
      ]),
    );
    expect(statuses).toEqual({
      dragonborn: ['Draconic Ancestry', 'Damage Resistance', 'Darkvision'],
      dwarf: ['Darkvision', 'Dwarven Resilience', 'Dwarven Toughness'],
      elf: ['Darkvision', 'Elven Lineage', 'Keen Senses', 'Trance'],
      gnome: ['Darkvision', 'Gnomish Cunning'],
      goliath: ['Powerful Build: Carrying Capacity', 'Powerful Build: Grappled'],
      halfling: ['Halfling Nimbleness', 'Naturally Stealthy'],
      human: ['Skillful', 'Versatile'],
      orc: ['Darkvision'],
      tiefling: ['Darkvision', 'Fiendish Legacy'],
    });
  });

  it('rejects a granting option or a skill choice that only a non-automated trait uses', () => {
    const elf = speciesData('elf');
    const traits = (elf.traits as Record<string, unknown>[]).map((t) =>
      t.name === 'Elven Lineage' ? { ...t, automation: { status: 'described' } } : t,
    );
    const result = SpeciesDefinitionSchema.safeParse({ ...elf, traits });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toEqual([
        'the option choice "lineage" is not used by an applied or calculated benefit',
      ]);
    }
    const human = speciesData('human');
    const described = (human.traits as Record<string, unknown>[]).map((t) =>
      t.name === 'Skillful' ? { ...t, automation: { status: 'described' } } : t,
    );
    const humanResult = SpeciesDefinitionSchema.safeParse({ ...human, traits: described });
    expect(humanResult.success).toBe(false);
    if (!humanResult.success) {
      expect(humanResult.error.issues.map((i) => i.message)).toEqual([
        'a described benefit cannot use the skill choice "skillful"',
        'the skill choice "skillful" is not used by an applied or calculated benefit',
      ]);
    }
  });
});

describe('size and Speed (p. 84)', () => {
  it('holds a species to its size; Human and Tiefling choose Small or Medium', () => {
    expect(problemsOf(rogue('dwarf', {}, { size: 'small' }))).toEqual([
      'size: the Dwarf species is medium, not small',
    ]);
    expect(problemsOf(rogue('halfling', {}, { size: 'medium' }))).toEqual([
      'size: the Halfling species is small, not medium',
    ]);
    const human = answersFor(allSpecies().find((s) => s.id === 'human')!);
    expect(problemsOf(rogue('human', human, { size: 'small' }))).toEqual([]);
    expect(problemsOf(rogue('human', human, { size: 'large' }))).toEqual([
      'size: the Human species is medium or small, not large',
    ]);
  });

  it('holds the template Speed to the species Speed, with Wood Elf at 35 feet', () => {
    const elf = (lineage: string) => ({
      'species.lineage': lineage,
      'species.spellcasting-ability': 'wisdom',
      'species.keen-senses': ['perception'],
    });
    expect(problemsOf(rogue('goliath', { 'species.giant-ancestry': 'fires-burn' }))).toEqual([
      'speedFeet: the Goliath species has a Speed of 35 feet, not 30',
    ]);
    expect(problemsOf(rogue('elf', elf('wood-elf')))).toEqual([
      'speedFeet: the Elf species has a Speed of 35 feet (Elven Lineage (Wood Elf)), not 30',
    ]);
    expect(problemsOf(rogue('elf', elf('wood-elf'), { speedFeet: 35 }))).toEqual([]);
    expect(problemsOf(rogue('elf', elf('drow'), { speedFeet: 35 }))).toEqual([
      'speedFeet: the Elf species has a Speed of 30 feet, not 35',
    ]);
  });
});

describe('automated traits', () => {
  it('derives a poison defense from the species grant and retains its source', () => {
    const args = withBundle(rogue('dwarf'));
    expect(characterBuild(...args)?.contributions).toContainEqual({
      target: 'damage-resistance',
      damageType: 'poison',
      label: 'Dwarven Resilience',
      provenance: 'srd-5.2.1',
    });
    expect(combatProfile(...args)?.damageDefenses).toEqual({ resistances: ['poison'] });
    expect(characterBuild(...args)?.combatFeatures.has('dwarven-resilience')).toBe(true);
    expect(
      characterBuild(...withBundle(rogue('halfling', {}, { size: 'small' })))?.combatFeatures.has(
        'dwarven-resilience',
      ),
    ).toBe(false);
    expect(
      combatProfile(...withBundle(rogue('halfling', {}, { size: 'small' })))?.damageDefenses,
    ).toBeUndefined();
  });
  it('validates damage types separately from conditions', () => {
    const block = {
      armorClass: 10,
      hitPoints: 5,
      attacks: [
        {
          id: 'bite',
          name: 'Bite',
          type: 'melee',
          bonus: 3,
          damage: { average: 2, type: 'piercing' },
        },
      ],
    };
    expect(
      CombatStatBlockSchema.safeParse({ ...block, damageDefenses: { immunities: ['poison'] } })
        .success,
    ).toBe(true);
    expect(
      CombatStatBlockSchema.safeParse({ ...block, damageDefenses: { immunities: ['poisoned'] } })
        .success,
    ).toBe(false);
  });
  it('uses the selected ancestry or legacy for level-one damage resistance', () => {
    const expected = {
      dragonborn: {
        black: 'acid',
        blue: 'lightning',
        brass: 'fire',
        bronze: 'lightning',
        copper: 'acid',
        gold: 'fire',
        green: 'poison',
        red: 'fire',
        silver: 'cold',
        white: 'cold',
      },
      tiefling: { abyssal: 'poison', chthonic: 'necrotic', infernal: 'fire' },
    };
    for (const [id, options] of Object.entries(expected)) {
      const species = allSpecies().find((s) => s.id === id)!;
      for (const [option, damageType] of Object.entries(options)) {
        const build = withBundle(rogue(id, answersFor(species, option), {}, 1));
        expect(combatProfile(...build)?.damageDefenses?.resistances, option).toEqual([damageType]);
      }
    }
  });
  it('adds Dwarven Toughness to the Hit Point maximum once, at 1 per level', () => {
    // Rogue 5, Con 14: 8 + 4 x 5 + 2 x 5 = 38; Dwarven Toughness +5.
    const plain = criminalRogueData('r');
    expect(characterHitPoints(...withBundle(plain))!.maximum.total).toBe(38);
    const dwarf = rogue('dwarf');
    const hp = characterHitPoints(...withBundle(dwarf))!.maximum;
    expect(hp.total).toBe(43);
    expect(hp.parts.filter((p) => p.label.startsWith('Dwarven Toughness'))).toEqual([
      { value: 5, label: 'Dwarven Toughness (1 per level)', provenance: 'srd-5.2.1' },
    ]);
    // Level 1: 8 + 2 + 1.
    expect(characterHitPoints(...withBundle(rogue('dwarf', {}, {}, 1)))!.maximum.total).toBe(11);
  });

  it('counts a Goliath one size larger for carrying capacity (p. 178)', () => {
    // Final Strength 12: Medium 12 x 15 = 180 lb; counted as Large 12 x 30 = 360 lb.
    expect(characterLoad(...withBundle(criminalRogueData('r')))!.capacity.carryLb).toBe(180);
    const goliath = rogue(
      'goliath',
      { 'species.giant-ancestry': 'stones-endurance' },
      {
        speedFeet: 35,
      },
    );
    const capacity = characterLoad(...withBundle(goliath))!.capacity;
    expect(capacity.carryLb).toBe(360);
    expect(capacity.size).toBe('medium');
    expect(capacity.countedAs).toEqual({
      size: 'large',
      reasons: [{ steps: 1, label: 'Powerful Build: Carrying Capacity', provenance: 'srd-5.2.1' }],
    });
  });

  it('grants Skillful and Keen Senses skills with their source', () => {
    const elf = rogue('elf', {
      'species.lineage': 'high-elf',
      'species.spellcasting-ability': 'intelligence',
      'species.keen-senses': ['survival'],
    });
    const [template, bundle] = withBundle(elf);
    expect(creatureStatistics(template, bundle).skillProficiencies).toEqual([
      'sleight-of-hand',
      'stealth',
      'survival',
    ]);
    expect(characterBuild(template, bundle)!.skills.get('survival')).toEqual([
      { label: 'Elf species', provenance: 'srd-5.2.1', choice: 'species.keen-senses' },
    ]);
    expect(
      problemsOf(
        rogue('elf', {
          'species.lineage': 'high-elf',
          'species.spellcasting-ability': 'intelligence',
          'species.keen-senses': ['arcana'],
        }),
      ),
    ).toEqual(['species.keen-senses: choose 1 different skill from insight, perception, survival']);
    const human = answersFor(allSpecies().find((s) => s.id === 'human')!);
    expect(problemsOf(rogue('human', { ...human, 'species.skillful': ['stealth'] }))).toEqual([
      'species.skillful: Stealth is already granted by Criminal background; choose another',
    ]);
  });

  it('takes the Versatile Origin feat with its own answers', () => {
    const human = rogue('human', {
      'species.skillful': ['arcana'],
      'species.versatile': 'skilled',
      'species.versatile.proficiencies': ['history', 'medicine', 'lute'],
    });
    const [template, bundle] = withBundle(human);
    const stats = creatureStatistics(template, bundle);
    expect(stats.skillProficiencies).toEqual([
      'sleight-of-hand',
      'stealth',
      'arcana',
      'history',
      'medicine',
    ]);
    expect(stats.toolProficiencies).toEqual(['thieves-tools', 'lute']);
    expect(characterBuild(template, bundle)!.feats.map((f) => [f.feat.id, f.source])).toEqual([
      ['alert', 'Criminal background'],
      ['skilled', 'Human species'],
    ]);
    // Alert is not repeatable: the background already gives it.
    expect(
      problemsOf(rogue('human', { 'species.skillful': ['arcana'], 'species.versatile': 'alert' })),
    ).toEqual(['Alert can be taken only once']);
    expect(
      problemsOf(
        rogue('human', { 'species.skillful': ['arcana'], 'species.versatile': 'skilled' }),
      ),
    ).toEqual(['species.versatile.proficiencies: no answer for Skilled (Human species)']);
    expect(
      problemsOf(rogue('human', { 'species.skillful': ['arcana'], 'species.versatile': 'lucky' })),
    ).toEqual(['species.versatile: choose a feat by its id; "lucky" is unknown']);
    // Magic Initiate through Versatile takes its spells under its own keys (C3g).
    const initiate = (spell: unknown) =>
      rogue('human', {
        'species.skillful': ['arcana'],
        'species.versatile': 'magic-initiate',
        'species.versatile.list': 'wizard',
        'species.versatile.ability': 'intelligence',
        'species.versatile.cantrips': ['light', 'mage-hand'],
        'species.versatile.spell': spell,
      });
    expect(problemsOf(initiate(['sleep']))).toEqual([]);
    expect(problemsOf(initiate('sleep'))).toEqual([
      'species.versatile.spell: give a list of one spell id',
    ]);
    // Alert from Versatile would add Initiative once; here, from the background only: +3 + 3.
    expect(characterInitiative(template, bundle).map((p) => p.value)).toEqual([3, 3]);
  });

  it('applies level-gated traits only from their level', () => {
    const names = (level: number) => {
      const [template, bundle] = withBundle(
        rogue('dragonborn', { 'species.ancestry': 'gold' }, {}, level),
      );
      return characterBuild(template, bundle)!.species!.traits.map((t) => t.name);
    };
    expect(names(4)).not.toContain('Draconic Flight');
    expect(names(5)).toContain('Draconic Flight');
  });
});

describe('species boundaries', () => {
  it('needs a background, a known species and every answer', () => {
    const noBackground = rogue('dwarf');
    const character = noBackground.character as Record<string, unknown>;
    const result = CreatureTemplateSchema.safeParse({
      ...noBackground,
      skillProficiencies: ['stealth'],
      character: { classes: character.classes, species: 'dwarf' },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toEqual([
        'a species is part of a character built from origins: give a background too',
      ]);
    }
    expect(problemsOf(rogue('kobold'))).toEqual(['species: unknown species "kobold"']);
    expect(problemsOf(rogue('tiefling', { 'species.legacy': 'infernal' }))).toEqual([
      'species.spellcasting-ability: no answer for Tiefling species',
    ]);
    expect(problemsOf(rogue('tiefling', { 'species.legacy': 'celestial' }))).toEqual([
      'species.legacy: choose one of abyssal, chthonic, infernal',
      'species.spellcasting-ability: no answer for Tiefling species',
    ]);
  });

  it('throws at the statistics boundary when the species is missing from the catalog', () => {
    const [template, bundle] = withBundle(rogue('dwarf'));
    expect(() => creatureStatistics(template, { ...bundle, species: new Map() })).toThrow(
      /r has an invalid character build: species: unknown species "dwarf"/,
    );
  });

  it('leaves characters without a species exactly as before', () => {
    const [template, bundle] = withBundle(criminalRogueData('r'));
    expect(characterBuild(template, bundle)!.species).toBeUndefined();
    expect(characterHitPoints(template, bundle)!.maximum.parts.map((p) => p.label)).toEqual([
      'Rogue level 1 (d8 maximum)',
      'Rogue 4 more levels (5 each)',
      'Constitution (+2 × 5)',
    ]);
    expect(characterLoad(template, bundle)!.capacity.countedAs).toBeUndefined();
  });
});

function withBundle(creature: Record<string, unknown>) {
  const bundle = bundleOf(creature);
  return [bundle.creatures.get(String(creature.id))!, bundle] as const;
}

describe('review round 1 (PR 40)', () => {
  const problems = (
    creature: Record<string, unknown>,
    extraSpecies: Record<string, unknown>[] = [],
    extra: Parameters<typeof load>[2] = {},
  ) => {
    const result = load([creature], extraSpecies, extra);
    return result.ok ? [] : result.problems.map((p) => p.message);
  };
  const built = (
    creature: Record<string, unknown>,
    extraSpecies: Record<string, unknown>[] = [],
    extra: Parameters<typeof load>[2] = {},
  ) => {
    const result = load([creature], extraSpecies, extra);
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const template = result.bundle.creatures.get(String(creature.id))!;
    return { template, bundle: result.bundle, build: characterBuild(template, result.bundle)! };
  };

  // A test-only Human whose Skillful and Versatile start at level 5.
  const human = speciesData('human');
  const lateHuman = {
    ...human,
    id: 'test-late-human',
    name: 'Test Late Human',
    provenance: 'homebrew',
    traits: (human.traits as Record<string, unknown>[]).map((t) =>
      t.name === 'Resourceful' ? t : { ...t, level: 5 },
    ),
  };
  const lateAnswers = {
    'species.skillful': ['arcana'],
    'species.versatile': 'skilled',
    'species.versatile.proficiencies': ['history', 'medicine', 'perception'],
  };

  it('asks for a level-gated choice only from its level', () => {
    // Level 4 without answers: valid, nothing granted.
    const four = built(rogue('test-late-human', {}, {}, 4), [lateHuman]);
    expect(four.build.skills.has('arcana')).toBe(false);
    expect(four.build.feats.map((f) => f.feat.id)).toEqual(['alert']);
    // Level 4 with answers: premature, every one rejected.
    expect(problems(rogue('test-late-human', lateAnswers, {}, 4), [lateHuman])).toEqual([
      'species.skillful: Test Late Human species asks for this choice from character level 5, not 4',
      'species.versatile: Test Late Human species asks for this choice from character level 5, not 4',
      'species.versatile.proficiencies: Test Late Human species asks for this choice from character level 5, not 4',
    ]);
    // Level 5: required, then counted once.
    expect(problems(rogue('test-late-human', {}, {}, 5), [lateHuman])).toEqual([
      'species.skillful: no answer for Test Late Human species',
      'species.versatile: no answer for Test Late Human species',
    ]);
    for (const level of [5, 20]) {
      const { template, bundle } = built(rogue('test-late-human', lateAnswers, {}, level), [
        lateHuman,
      ]);
      expect(creatureStatistics(template, bundle).skillProficiencies, `level ${level}`).toEqual([
        'sleight-of-hand',
        'stealth',
        'arcana',
        'history',
        'medicine',
        'perception',
      ]);
    }
  });

  it("gates a feat benefit's choice the same way", () => {
    const skilled = originFiles().feats.find((f) => f.path.endsWith('/skilled.json'))!
      .data as Record<string, unknown>;
    const lateSkilled = {
      ...skilled,
      id: 'test-late-skilled',
      name: 'Test Late Skilled',
      provenance: 'homebrew',
      benefits: (skilled.benefits as Record<string, unknown>[]).map((b) => ({ ...b, level: 5 })),
    };
    const criminal = originFiles().backgrounds.find((f) => f.path.endsWith('/criminal.json'))!
      .data as Record<string, unknown>;
    const scholar = {
      ...criminal,
      id: 'test-late-scholar',
      name: 'Test Late Scholar',
      provenance: 'homebrew',
      feat: { id: 'test-late-skilled' },
    };
    const extra = { feats: [lateSkilled], backgrounds: [scholar] };
    const character = (level: number, picks?: string[]) =>
      criminalRogueData('r', {
        background: 'test-late-scholar',
        classes: [{ class: 'rogue', level }],
        choices: {
          ...CRIMINAL_CHOICES,
          ...(picks ? { 'background.feat.proficiencies': picks } : {}),
        },
      });
    expect(problems(character(4), [], extra)).toEqual([]);
    expect(problems(character(4, ['arcana', 'history', 'lute']), [], extra)).toEqual([
      'background.feat.proficiencies: Test Late Skilled (Test Late Scholar background) asks for this choice from character level 5, not 4',
    ]);
    expect(problems(character(5), [], extra)).toEqual([
      'background.feat.proficiencies: no answer for Test Late Skilled (Test Late Scholar background)',
    ]);
    const { template, bundle } = built(character(5, ['arcana', 'history', 'lute']), [], extra);
    expect(creatureStatistics(template, bundle).toolProficiencies).toEqual([
      'thieves-tools',
      'lute',
    ]);
  });

  it('rejects an option id listed twice, in either order', () => {
    const elf = speciesData('elf');
    const choices = elf.choices as Record<string, unknown>[];
    const lineage = choices[0] as { options: Record<string, unknown>[] };
    const withDuplicate = (first: boolean) => {
      const plain = { id: 'wood-elf', name: 'Wood Elf' };
      const options = first ? [plain, ...lineage.options] : [...lineage.options, plain];
      return { ...elf, choices: [{ ...lineage, options }, ...choices.slice(1)] };
    };
    for (const first of [true, false]) {
      const result = SpeciesDefinitionSchema.safeParse(withDuplicate(first));
      expect(result.success, `first ${first}`).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((i) => i.message)).toEqual([
          'choice "lineage" lists option "wood-elf" twice',
        ]);
      }
    }
    // Feats share the check; the SRD definitions stay valid.
    const magic = originFiles().feats.find((f) => f.path.endsWith('/magic-initiate.json'))!
      .data as Record<string, unknown>;
    const list = (magic.choices as Record<string, unknown>[])[0] as {
      options: Record<string, unknown>[];
    };
    const duplicated = {
      ...magic,
      choices: [
        { ...list, options: [...list.options, list.options[0]] },
        ...(magic.choices as Record<string, unknown>[]).slice(1),
      ],
    };
    expect(FeatDefinitionSchema.safeParse(duplicated).success).toBe(false);
    expect(SpeciesDefinitionSchema.safeParse(elf).success).toBe(true);
    expect(FeatDefinitionSchema.safeParse(magic).success).toBe(true);
  });

  it('keeps the source of Speed through the defenses breakdown', () => {
    const elfAnswers = {
      'species.lineage': 'wood-elf',
      'species.spellcasting-ability': 'wisdom',
      'species.keen-senses': ['perception'],
    };
    // SRD Wood Elf, in Chain Mail (Strength 13; final Strength 12): 35 - 10, the penalty once.
    const armored = rogue('elf', elfAnswers, {}, 5);
    const character = armored.character as Record<string, unknown>;
    const srd = built({
      ...armored,
      speedFeet: 35,
      character: { ...character, equipment: [{ item: 'chain-mail', equipped: true }] },
    });
    const speed = characterDefenses(srd.template, srd.bundle)!.speed;
    expect(speed.total).toBe(25);
    expect(speed.parts.map((p) => [p.value, p.label, p.provenance])).toEqual([
      [35, 'Elven Lineage (Wood Elf)', 'srd-5.2.1'],
      [-10, expect.stringContaining('Chain Mail'), 'srd-5.2.1'],
    ]);
    // A homebrew clone names itself.
    const elf = speciesData('elf');
    const clone = { ...elf, id: 'test-elf', name: 'Test Elf', provenance: 'homebrew' };
    const homebrew = built(rogue('test-elf', elfAnswers, { speedFeet: 35 }), [clone]);
    expect(characterDefenses(homebrew.template, homebrew.bundle)!.speed.parts).toEqual([
      { value: 35, label: 'Elven Lineage (Wood Elf)', provenance: 'homebrew' },
    ]);
    // A species without a Speed trait names the species; no species keeps the authored Speed.
    const dwarf = built(rogue('dwarf'));
    expect(characterDefenses(dwarf.template, dwarf.bundle)!.speed.parts).toEqual([
      { value: 30, label: 'Dwarf species', provenance: 'srd-5.2.1' },
    ]);
    const plain = built(criminalRogueData('r'));
    expect(characterDefenses(plain.template, plain.bundle)!.speed.parts).toEqual([
      { value: 30, label: 'Speed', provenance: 'srd-5.2.1' },
    ]);
  });
});
