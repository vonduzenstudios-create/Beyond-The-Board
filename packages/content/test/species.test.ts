import { describe, expect, it } from 'vitest';
import {
  characterBuild,
  characterHitPoints,
  characterInitiative,
  characterLoad,
  creatureStatistics,
  CreatureTemplateSchema,
  loadContent,
  SpeciesDefinitionSchema,
  type ContentBundle,
  type SpeciesDefinition,
} from '../src';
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

function load(creatures: Record<string, unknown>[], extraSpecies: Record<string, unknown>[] = []) {
  const origins = originFiles();
  return loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: creatures.map((data) => ({ path: `creatures/${String(data.id)}.json`, data })),
    backgrounds: origins.backgrounds,
    feats: origins.feats,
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

  it('labels every trait with how far it is automated', () => {
    const statuses = Object.fromEntries(
      allSpecies().map((s) => [
        s.id,
        s.traits.filter((t) => t.automation.status !== 'unavailable').map((t) => t.name),
      ]),
    );
    expect(statuses).toEqual({
      dragonborn: ['Draconic Ancestry', 'Darkvision'],
      dwarf: ['Darkvision', 'Dwarven Toughness'],
      elf: ['Darkvision', 'Elven Lineage', 'Keen Senses', 'Trance'],
      gnome: ['Darkvision'],
      goliath: ['Powerful Build: Carrying Capacity'],
      halfling: ['Naturally Stealthy'],
      human: ['Skillful', 'Versatile'],
      orc: ['Darkvision'],
      tiefling: ['Darkvision'],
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
    // Magic Initiate stays gated until spells exist (C3g).
    expect(
      problemsOf(
        rogue('human', {
          'species.skillful': ['arcana'],
          'species.versatile': 'magic-initiate',
          'species.versatile.list': 'wizard',
          'species.versatile.spellcasting-ability': 'intelligence',
          'species.versatile.cantrips': ['light', 'mage-hand'],
          'species.versatile.level-1-spell': 'sleep',
        }),
      ),
    ).toContain(
      'species.versatile.cantrips: spell choices need spell definitions, which arrive with spellcasting (C3g)',
    );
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
