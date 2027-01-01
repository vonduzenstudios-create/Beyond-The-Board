import {
  AbilitySchema,
  ARTISANS_TOOLS,
  applyAbilityIncreases,
  characterLevel,
  characterProficiencyBonus,
  classWeaponProficiencies,
  COMMON_LANGUAGE,
  hasVariants,
  isStandardLanguage,
  LanguageSchema,
  languageName,
  ORIGIN_LANGUAGE_CHOICES,
  SkillSchema,
  skillName,
  TOOL_VARIANTS,
  ToolProficiencySchema,
  toolName,
  weaponProficient,
  type Ability,
  type AbilityIncrease,
  type AbilityMethod,
  type AbilityScores,
  type ClassLevel,
  type RollModifier,
  type AbilityScoresResult,
  type Contribution,
  type CreatureSize,
  type Language,
  type Provenance,
  type Skill,
  type ToolProficiency,
  type WeaponProficiency,
  abilityModifier,
  checkContributionProblems,
  CLASS_CORE,
  ClassIdSchema,
  spellcastingNumbers,
  type ClassId,
  type SpellcastingNumbers,
} from '@btb/rules';
import type { ItemDefinition } from './item';
import type { SpellDefinition } from './spell';
import {
  backgroundAbilityChoice,
  choiceLevel,
  highestSlotLevel,
  SPELLCASTING_CHOICES,
  type BackgroundDefinition,
  type Benefit,
  type ChoicePoint,
  type ClassDefinition,
  type FeatDefinition,
  type Grant,
  type ResourceDefinition,
  type SpellcastingDefinition,
  valueAtLevel,
  type SpeciesDefinition,
  type SubclassDefinition,
} from './origins';

/**
 * A character built from its origins (C3a, ADR 0031): base scores plus sourced grants, resolved
 * from the definitions the character names and its recorded answers. Nothing here is stored:
 * the build is recomputed whenever statistics are needed, and the validator reports every problem
 * in the authored answers.
 *
 * Answer keys are the place a definition is taken plus the choice id: `background.ability-scores`,
 * `background.tool`, `background.feat.<choice>`, `species.<choice>` (C3b; a feat chosen there takes
 * its own answers under `species.<choice>.<feat choice>`), the character's own
 * `origin.languages`, a class's `<class>.<choice>` (C3d; a feat or subclass chosen there takes
 * its own answers under `<class>.<choice>.<its choice>`), and a class's spells,
 * `<class>.cantrips`, `<class>.prepared` and `<class>.spellbook` (C3g).
 */

/** The definitions a build reads. The content bundle provides them. */
export interface OriginCatalog {
  readonly backgrounds?: ReadonlyMap<string, BackgroundDefinition> | undefined;
  readonly feats?: ReadonlyMap<string, FeatDefinition> | undefined;
  readonly species?: ReadonlyMap<string, SpeciesDefinition> | undefined;
  /** Class and subclass features (C3d); a class without a definition has only core traits. */
  readonly classes?: ReadonlyMap<string, ClassDefinition> | undefined;
  readonly subclasses?: ReadonlyMap<string, SubclassDefinition> | undefined;
  /** Item definitions, which Weapon Mastery choices name (C3d). */
  readonly items?: ReadonlyMap<string, ItemDefinition> | undefined;
  /** Spell definitions, which spell choices and always-prepared spells name (C3g). */
  readonly spells?: ReadonlyMap<string, SpellDefinition> | undefined;
}

/** A spell a character has from one source, and whether it is always prepared (C3g). */
export interface KnownSpell {
  readonly spell: SpellDefinition;
  readonly source: GrantSource;
  readonly alwaysPrepared: boolean;
}

/**
 * The spells a character has from one source, with that source's spellcasting ability and the
 * numbers derived from the final scores (C3g, ADR 0031 §15): a class's Spellcasting feature, or a
 * feat (Magic Initiate) whose spells are its own. Definitions only: nothing is cast, and slots are
 * not spent (C5).
 */
export interface SpellcastingSource {
  /** The answer-key prefix: the class id, or where the feat was taken (`background.feat`). */
  readonly key: string;
  readonly label: string;
  readonly provenance: Provenance;
  /** The spell list the spells come from. */
  readonly list: ClassId;
  readonly numbers: SpellcastingNumbers;
  readonly cantrips: readonly KnownSpell[];
  /** Level 1+ spells prepared: the chosen ones, then those always prepared. */
  readonly prepared: readonly KnownSpell[];
  /** The Wizard's spellbook, with spells added free (Evocation Savant); absent without one. */
  readonly spellbook?: readonly KnownSpell[] | undefined;
  /** Spell slots by spell level (index 0 = level 1) for a class; empty for a feat. */
  readonly slots: readonly number[];
  /** SRD 5.2.1 p. 71. Only the active slot level recovers on a Short Rest. */
  readonly pactMagic?: true;
}

/** Where one proficiency or language comes from. Overlapping fixed grants keep every source. */
export interface GrantSource {
  readonly label: string;
  readonly provenance: Provenance;
  /** The answer key when the player chose it; absent for a fixed grant. */
  readonly choice?: string | undefined;
}

export interface CharacterBuild {
  readonly abilities: AbilityScoresResult;
  readonly skills: ReadonlyMap<Skill, readonly GrantSource[]>;
  readonly tools: ReadonlyMap<ToolProficiency, readonly GrantSource[]>;
  readonly languages: ReadonlyMap<Language, readonly GrantSource[]>;
  /** Skills with Expertise (C3d), each with the feature that gave it. */
  readonly expertise: ReadonlyMap<Skill, GrantSource>;
  readonly jackOfAllTrades: boolean;
  /**
   * Weapon proficiencies and armour training from features (Protector Divine Order, C3e), each with
   * its source; the initial class's core traits are added by `creature.ts`.
   */
  readonly weaponProficiencies: readonly {
    readonly proficiency: WeaponProficiency;
    readonly source: GrantSource;
  }[];
  readonly armorTraining: readonly {
    readonly armor: 'light' | 'medium' | 'heavy' | 'shield';
    readonly source: GrantSource;
  }[];
  readonly combatFeatures: ReadonlySet<Extract<Grant, { kind: 'combat-feature' }>['feature']>;
  readonly spellFeatures: ReadonlySet<Extract<Grant, { kind: 'spell-feature' }>['feature']>;
  /** Weapon definition ids whose mastery properties the character can use (C3d), by answer key. */
  readonly weaponMasteries: ReadonlyMap<string, GrantSource>;
  /**
   * The class features and subclass features that apply at the character's level, in level order,
   * each with its class or subclass (C3d).
   */
  readonly features: readonly {
    readonly feature: Benefit;
    readonly source: string;
    readonly provenance: Provenance;
  }[];
  /**
   * Limited-use resources at the character's class level (C3f): uses, recovery and any amount,
   * from the class definition. Definitions only: no counters are kept yet (C5).
   */
  readonly resources: readonly {
    readonly resource: ResourceDefinition;
    readonly source: string;
    readonly provenance: Provenance;
    readonly uses: number;
    readonly amount?: number | undefined;
  }[];
  /**
   * Where features are not defined yet: a class without a definition, or levels past the ones its
   * definition covers. Not problems: levels 1 to 20 stay valid (owner amendment to C3).
   */
  readonly coverage: readonly string[];
  /** Feats the character has, each with where it came from and the answers that apply to it. */
  readonly feats: readonly {
    readonly feat: FeatDefinition;
    readonly source: string;
    readonly answers: Readonly<Record<string, unknown>>;
  }[];
  /**
   * Contributions to derived statistics: Alert's Initiative bonus, Dwarven Toughness's Hit Point
   * maximum, Powerful Build's carrying size, Defense's Armor Class, Archery's attack bonus, Remarkable
   * Athlete's Advantage, Second-Story Work's Climb Speed.
   */
  readonly contributions: readonly Contribution[];
  /** Farthest granted Darkvision range in feet, with the source that sets it. */
  readonly darkvision?: RollModifier;
  /**
   * The species (C3b) with the traits that apply at the character's level, and the Speed it
   * gives; absent for a character without one.
   */
  readonly species?:
    | {
        readonly definition: SpeciesDefinition;
        readonly traits: readonly Benefit[];
        readonly speedFeet: number;
        /** The Speed with its source: the species, or the trait and option that set it. */
        readonly speed: RollModifier;
        readonly answers: Readonly<Record<string, unknown>>;
      }
    | undefined;
  /** The spells the character has, by source (C3g). */
  readonly spellcasting: readonly SpellcastingSource[];
  /** Everything wrong with the authored answers; empty for valid content. */
  readonly problems: readonly string[];
}

/**
 * What a build reads from a creature template. Structural, so that `creature.ts` (which owns the
 * template schema) depends on this module and not the other way round.
 */
export interface BuildTemplate {
  readonly provenance: Provenance;
  readonly size: CreatureSize;
  readonly speedFeet: number;
  readonly abilities?: AbilityScores | undefined;
  readonly character?:
    | {
        readonly classes: readonly ClassLevel[];
        readonly background?: string | undefined;
        readonly species?: string | undefined;
        readonly abilityMethod?: AbilityMethod | undefined;
        readonly choices: Readonly<Record<string, unknown>>;
      }
    | undefined;
}

/** Whether a template is built from origins, so its proficiencies all come from sources. */
export function hasOrigins(template: BuildTemplate): boolean {
  return template.character?.background !== undefined;
}

const EVERY_CHARACTER: GrantSource = {
  label: 'Every character',
  provenance: 'srd-5.2.1',
};

class Builder {
  readonly problems: string[] = [];
  readonly skills = new Map<Skill, GrantSource[]>();
  readonly tools = new Map<ToolProficiency, GrantSource[]>();
  readonly languages = new Map<Language, GrantSource[]>();
  readonly increases: AbilityIncrease[] = [];
  readonly contributions: Contribution[] = [];
  readonly feats: CharacterBuild['feats'][number][] = [];
  readonly used = new Set<string>();
  /** Every answer read for a choice point, by key, with fixed (preset) answers included. */
  readonly chosen = new Map<string, unknown>();
  readonly expertise = new Map<Skill, GrantSource>();
  jackOfAllTrades = false;
  readonly combatFeatures = new Set<Extract<Grant, { kind: 'combat-feature' }>['feature']>();
  readonly spellFeatures = new Set<Extract<Grant, { kind: 'spell-feature' }>['feature']>();
  readonly weaponMasteries = new Map<string, GrantSource>();
  readonly features: CharacterBuild['features'][number][] = [];
  readonly coverage: string[] = [];
  readonly resources: CharacterBuild['resources'][number][] = [];
  /** Expertise answers, checked once every proficiency is granted. */
  readonly expertisePicks: { key: string; skill: string; level: number }[] = [];
  /**
   * The character level of what is being resolved now: 1 for origins, the feature's level for a
   * class or subclass choice or grant, kept through a feat taken there (C3d review).
   */
  atLevel = 1;
  /** The lowest character level at which each skill proficiency is gained. */
  readonly skillLevels = new Map<Skill, number>();
  /** Option choices whose grants are applied, by answer key: each applies once. */
  readonly optionsApplied = new Set<string>();
  readonly weaponProficiencies: CharacterBuild['weaponProficiencies'][number][] = [];
  readonly armorTraining: CharacterBuild['armorTraining'][number][] = [];
  /** Check bonuses that read a final ability modifier, resolved once the scores are final. */
  readonly checkBonuses: {
    grant: Extract<Grant, { kind: 'check-bonus' }>;
    label: string;
    provenance: Provenance;
  }[] = [];
  /** Whether a class feature gives a Fighting Style feat (the prerequisite of those feats). */
  fightingStyle = false;
  /** The class being taken, whose Spellcasting feature class spell grants add to (C3g). */
  currentClass: ClassDefinition | undefined;
  /** What class and subclass features add to each class's spells, by class id. */
  readonly classSpells = new Map<
    string,
    { alwaysPrepared: KnownSpell[]; extraCantrips: number; spellbook: KnownSpell[] }
  >();
  /** Spellcasting sources in the order they are gained, without final numbers yet. */
  readonly spellSources: (Omit<SpellcastingSource, 'numbers'> & {
    ability: Ability;
    cantrips: KnownSpell[];
    prepared: KnownSpell[];
  })[] = [];

  constructor(
    readonly answers: Readonly<Record<string, unknown>>,
    readonly proficiencyBonus: number,
    readonly level: number,
    readonly catalog: OriginCatalog,
    readonly template: BuildTemplate,
  ) {}

  /** The ability scores so far: base plus the increases granted before now. */
  scoresSoFar(): AbilityScores {
    return applyAbilityIncreases(
      this.template.abilities!,
      [...this.increases],
      this.template.provenance,
    ).scores;
  }

  answer(key: string): unknown {
    this.used.add(key);
    return this.answers[key];
  }

  grant<K>(map: Map<K, GrantSource[]>, key: K, source: GrantSource): void {
    const sources = map.get(key) ?? [];
    sources.push(source);
    map.set(key, sources);
    if ((map as Map<unknown, GrantSource[]>) === this.skills) {
      const skill = key as Skill;
      this.skillLevels.set(
        skill,
        Math.min(this.skillLevels.get(skill) ?? this.atLevel, this.atLevel),
      );
    }
  }

  /** Reads and checks one answer for a choice point, then grants what it chooses. */
  choose(
    key: string,
    choice: ChoicePoint,
    source: { label: string; provenance: Provenance },
    answers: Readonly<Record<string, unknown>>,
    /** The character level at which the choice is made; a feat's prerequisites are met by then. */
    takenAt = 1,
  ): void {
    const value = answers[choice.id] !== undefined ? answers[choice.id] : this.answer(key);
    if (value === undefined) {
      this.problems.push(`${key}: no answer for ${source.label}`);
      return;
    }
    this.chosen.set(key, value);
    const chosen: GrantSource = { ...source, choice: key };
    switch (choice.kind) {
      case 'ability-increase': {
        const increases = abilityIncreaseAnswer(value);
        if (!increases) {
          this.problems.push(`${key}: give ability increases, such as { "strength": 2 }`);
          return;
        }
        const allowed = choice.from === 'any' ? AbilitySchema.options : choice.from;
        const outside = Object.keys(increases).filter((a) => !allowed.includes(a as Ability));
        if (outside.length > 0) {
          this.problems.push(
            `${key}: ${outside.join(', ')} cannot be increased by ${source.label}`,
          );
          return;
        }
        const amounts = Object.values(increases).sort((a, b) => b - a);
        const fits = choice.patterns.some(
          (pattern) =>
            pattern.length === amounts.length && pattern.every((n, i) => n === amounts[i]),
        );
        if (!fits) {
          this.problems.push(
            `${key}: increases must be ${choice.patterns.map((p) => p.map((n) => `+${n}`).join('/')).join(' or ')} to different abilities`,
          );
          return;
        }
        this.increases.push({
          label: source.label,
          provenance: source.provenance,
          increases,
          maximum: choice.maximum,
        });
        return;
      }
      case 'skill-or-tool': {
        const picks = distinctList(value, choice.count);
        if (!picks) {
          this.problems.push(`${key}: choose ${choice.count} different skills or tools`);
          return;
        }
        for (const pick of picks) {
          const skill = SkillSchema.safeParse(pick);
          const tool = ToolProficiencySchema.safeParse(pick);
          if (skill.success) this.grant(this.skills, skill.data, chosen);
          else if (tool.success && !hasVariants(tool.data))
            this.grant(this.tools, tool.data, chosen);
          else if (tool.success)
            this.problems.push(
              `${key}: choose one kind of ${toolName(tool.data)}, not the category`,
            );
          else this.problems.push(`${key}: "${pick}" is neither a skill nor a tool`);
        }
        return;
      }
      case 'instrument': {
        const picks = distinctList(value, choice.count);
        const variants = TOOL_VARIANTS['musical-instrument'];
        const instruments = picks
          ?.map((pick) => variants.find((option) => option === pick))
          .filter((instrument) => instrument !== undefined);
        if (instruments?.length !== choice.count) {
          this.problems.push(`${key}: choose ${choice.count} different musical instruments`);
          return;
        }
        for (const instrument of instruments) this.grant(this.tools, instrument, chosen);
        return;
      }
      case 'metamagic': {
        const picks = distinctList(value, choice.count);
        if (!picks || !picks.every((id) => choice.from.includes(id)))
          this.problems.push(`${key}: choose ${choice.count} different Metamagic options`);
        return;
      }
      case 'skill': {
        const picks = distinctList(value, choice.count);
        const allowed: readonly string[] =
          choice.from === 'any' ? SkillSchema.options : choice.from;
        if (!picks || !picks.every((pick) => allowed.includes(pick))) {
          this.problems.push(
            `${key}: choose ${choice.count} different ${choice.count === 1 ? 'skill' : 'skills'}${choice.from === 'any' ? '' : ` from ${choice.from.join(', ')}`}`,
          );
          return;
        }
        for (const pick of picks) this.grant(this.skills, pick as Skill, chosen);
        return;
      }
      case 'feat': {
        const feat = typeof value === 'string' ? this.catalog.feats?.get(value) : undefined;
        if (!feat) {
          this.problems.push(
            `${key}: choose a feat by its id; ${JSON.stringify(value)} is unknown`,
          );
          return;
        }
        if (choice.category !== undefined && feat.category !== choice.category) {
          this.problems.push(`${key}: choose a ${choice.category} feat, not "${feat.id}"`);
          return;
        }
        const unmet = this.unmetPrerequisite(feat, takenAt);
        if (unmet) {
          this.problems.push(`${key}: ${feat.name} needs ${unmet}`);
          return;
        }
        this.takeFeat(feat, key, source.label, {});
        return;
      }
      case 'expertise': {
        const picks = distinctList(value, choice.count);
        const allowed: readonly string[] = choice.from ?? SkillSchema.options;
        if (!picks || !picks.every((pick) => allowed.includes(pick))) {
          this.problems.push(
            `${key}: choose ${choice.count} different ${choice.count === 1 ? 'skill' : 'skills'}${choice.from ? ` from ${choice.from.join(', ')}` : ''}`,
          );
          return;
        }
        for (const skill of picks) this.expertisePicks.push({ key, skill, level: this.atLevel });
        for (const skill of picks) this.expertise.set(skill as Skill, chosen);
        return;
      }
      case 'language': {
        const picks = distinctList(value, choice.count);
        const valid = picks?.every((pick) => {
          const language = LanguageSchema.safeParse(pick);
          return language.success && (choice.from === 'any' || isStandardLanguage(language.data));
        });
        if (!picks || !valid) {
          this.problems.push(
            `${key}: choose ${choice.count} different ${choice.from === 'any' ? '' : 'standard '}${choice.count === 1 ? 'language' : 'languages'}`,
          );
          return;
        }
        for (const pick of picks) this.grant(this.languages, pick as Language, chosen);
        return;
      }
      case 'weapon-mastery': {
        const picks = distinctList(value, choice.count);
        if (!picks) {
          this.problems.push(`${key}: choose ${choice.count} different kinds of weapons`);
          return;
        }
        const proficiencies = [
          ...classWeaponProficiencies(this.template.character!.classes),
          ...this.weaponProficiencies.map((p) => p.proficiency),
        ];
        for (const pick of picks) {
          const item = this.catalog.items?.get(pick);
          if (item?.kind !== 'weapon') {
            this.problems.push(`${key}: "${pick}" is not a weapon`);
            continue;
          }
          const ref = {
            id: item.id,
            name: item.name,
            provenance: item.provenance,
            spec: item.weapon,
          };
          if (choice.meleeOnly && item.weapon.type !== 'melee') {
            this.problems.push(`${key}: ${item.name} is not a Melee weapon`);
            continue;
          }
          if (choice.proficientOnly && !weaponProficient(proficiencies, ref)) {
            this.problems.push(
              `${key}: ${item.name} is not a weapon this character is proficient with`,
            );
            continue;
          }
          const earlier = this.weaponMasteries.get(pick);
          if (earlier) {
            this.problems.push(`${key}: ${item.name} is already chosen for ${earlier.label}`);
            continue;
          }
          this.weaponMasteries.set(pick, chosen);
        }
        return;
      }
      case 'subclass': {
        // Taken by `takeClass`, which knows the class.
        return;
      }
      case 'option': {
        if (typeof value !== 'string' || !choice.options.some((o) => o.id === value)) {
          this.problems.push(`${key}: choose one of ${choice.options.map((o) => o.id).join(', ')}`);
        }
        return;
      }
      case 'ability': {
        if (typeof value !== 'string' || !choice.from.includes(value as Ability)) {
          this.problems.push(`${key}: choose one of ${choice.from.join(', ')}`);
        }
        return;
      }
      case 'spell': {
        this.takeSpellChoice(key, choice, chosen, answers, value);
        return;
      }
    }
  }

  /**
   * A definition's spell choice (C3g): `count` different spells of the list, level and school it
   * names. They become the source's own spells, with the spellcasting ability chosen for it
   * (Magic Initiate: cantrips known, a level 1 spell always prepared), or go into the class's
   * spellbook (Evocation Savant).
   */
  takeSpellChoice(
    key: string,
    choice: Extract<ChoicePoint, { kind: 'spell' }>,
    source: GrantSource,
    preset: Readonly<Record<string, unknown>>,
    value: unknown,
  ): void {
    const prefix = key.slice(0, key.lastIndexOf('.'));
    const answerOf = (id: string) => preset[id] ?? this.answers[`${prefix}.${id}`];
    let list: ClassId | undefined = choice.list;
    if (choice.listChoice !== undefined) {
      // An invalid list answer is reported by its own choice.
      const parsed = ClassIdSchema.safeParse(answerOf(choice.listChoice));
      if (!parsed.success) return;
      list = parsed.data;
    }
    if (!list) return;
    const spells = this.spellPicks(key, value, choice.count, {
      list,
      level: choice.level,
      minLevel: choice.level === undefined ? 1 : undefined,
      maxLevel: choice.maxLevel,
      school: choice.school,
    });
    if (!spells) return;
    const known = spells.map((spell) => ({ spell, source, alwaysPrepared: spell.level > 0 }));
    if (choice.into === 'spellbook') {
      const owner = this.currentClass;
      if (!owner?.spellcasting?.spellbook) {
        this.problems.push(`${key}: ${owner?.name ?? 'this source'} has no spellbook`);
        return;
      }
      // A free spell already added to the same book by an earlier free choice would be wasted
      // (an implementation rule, as for the book's own spells): the later answer is rejected.
      const book = this.spellsOf(owner.id).spellbook;
      for (const entry of known) {
        const earlier = book.find((added) => added.spell.id === entry.spell.id);
        if (earlier) {
          this.problems.push(
            `${key}: ${entry.spell.name} is already added to the spellbook by ${earlier.source.label} (${earlier.source.choice}); choose another`,
          );
          continue;
        }
        book.push({ ...entry, alwaysPrepared: false });
      }
      return;
    }
    const ability = AbilitySchema.safeParse(answerOf(choice.abilityChoice!));
    if (!ability.success) return;
    let entry = this.spellSources.find((s) => s.key === prefix);
    if (!entry) {
      entry = {
        key: prefix,
        label: source.label,
        provenance: source.provenance,
        list,
        ability: ability.data,
        cantrips: [],
        prepared: [],
        slots: [],
      };
      this.spellSources.push(entry);
    }
    for (const spell of known)
      (spell.spell.level === 0 ? entry.cantrips : entry.prepared).push(spell);
  }

  /** What class and subclass features add to a class's spells. */
  spellsOf(classId: string): {
    alwaysPrepared: KnownSpell[];
    extraCantrips: number;
    spellbook: KnownSpell[];
  } {
    let spells = this.classSpells.get(classId);
    if (!spells) {
      spells = { alwaysPrepared: [], extraCantrips: 0, spellbook: [] };
      this.classSpells.set(classId, spells);
    }
    return spells;
  }

  /**
   * Reads `count` different spells from an answer and checks each against the spell definitions:
   * on the list, of the level (exact, or within `minLevel` to `maxLevel`) and school. Reports
   * every problem; undefined unless all are valid.
   */
  spellPicks(
    key: string,
    value: unknown,
    count: number,
    filter: {
      list: ClassId;
      level?: number | undefined;
      minLevel?: number | undefined;
      maxLevel?: number | undefined;
      school?: string | undefined;
    },
  ): SpellDefinition[] | undefined {
    const picks = distinctList(value, count);
    if (!picks) {
      this.problems.push(
        `${key}: give a list of ${count === 1 ? 'one spell id' : `${count} different spell ids`}`,
      );
      return undefined;
    }
    const listName = CLASS_CORE[filter.list].name;
    const spells: SpellDefinition[] = [];
    let valid = true;
    for (const pick of picks) {
      const spell = this.catalog.spells?.get(pick);
      const fail = (message: string) => {
        this.problems.push(`${key}: ${message}`);
        valid = false;
      };
      if (!spell) {
        fail(`"${pick}" is not a defined spell`);
        continue;
      }
      if (!spell.classes.includes(filter.list)) {
        fail(`${spell.name} is not on the ${listName} spell list`);
      } else if (filter.level !== undefined && spell.level !== filter.level) {
        fail(
          `${spell.name} is ${spellLevelName(spell.level)}; choose ${filter.level === 0 ? 'cantrips' : `level ${filter.level} spells`}`,
        );
      } else if (filter.minLevel !== undefined && spell.level < filter.minLevel) {
        fail(`${spell.name} is ${spellLevelName(spell.level)}; choose level 1+ spells`);
      } else if (filter.maxLevel !== undefined && spell.level > filter.maxLevel) {
        fail(
          `${spell.name} is a level ${spell.level} spell; choose spells of level ${filter.maxLevel} or lower`,
        );
      } else if (filter.school !== undefined && spell.school !== filter.school) {
        fail(`${spell.name} is not of the ${filter.school} school`);
      }
      spells.push(spell);
    }
    return valid ? spells : undefined;
  }

  /**
   * What a feat's prerequisite needs that the character lacks when taking it at `takenAt`
   * ("Parts of a Feat", p. 87): the level, a score among the abilities (with the increases so
   * far), the Fighting Style feature. Undefined when every part is met.
   */
  unmetPrerequisite(feat: FeatDefinition, takenAt: number): string | undefined {
    const prerequisite = feat.prerequisite;
    if (!prerequisite) return undefined;
    if (prerequisite.level !== undefined && takenAt < prerequisite.level) {
      return `level ${prerequisite.level}+, and it is taken at level ${takenAt}`;
    }
    const minimum = prerequisite.abilityAtLeast;
    if (minimum) {
      const scores = this.scoresSoFar();
      if (!minimum.anyOf.some((ability) => scores[ability] >= minimum.score)) {
        return `${minimum.anyOf.join(' or ')} ${minimum.score}+`;
      }
    }
    if (prerequisite.feature === 'fighting-style' && !this.fightingStyle) {
      return 'the Fighting Style feature';
    }
    return undefined;
  }

  /** A feat taken from `source`, with answers under `prefix` (fixed ones in `preset`). */
  takeFeat(
    feat: FeatDefinition,
    prefix: string,
    source: string,
    preset: Readonly<Record<string, unknown>>,
  ): void {
    const label = `${feat.name} (${source})`;
    const answers: Record<string, unknown> = {};
    for (const choice of feat.choices) {
      const key = `${prefix}.${choice.id}`;
      if (!this.choiceActive(key, choice, feat.benefits, label)) continue;
      if (preset[choice.id] !== undefined && this.answers[key] !== undefined) {
        this.used.add(key);
        this.problems.push(`${key}: ${source} already fixes this choice`);
      }
      this.choose(key, choice, { label, provenance: feat.provenance }, preset);
      answers[choice.id] = preset[choice.id] ?? this.answers[key];
    }
    this.applyBenefits(feat.benefits, feat.choices, prefix, feat.provenance, () => feat.name);
    this.feats.push({ feat, source, answers });
  }

  /**
   * Whether a choice is asked at the character's level (C3b): a choice only benefits above the
   * level use is not answered yet, so an answer to it (or to a feat it would give) is premature.
   */
  choiceActive(
    key: string,
    choice: ChoicePoint,
    benefits: readonly Benefit[],
    label: string,
  ): boolean {
    const level = choiceLevel(choice, benefits);
    if (level <= this.level) return true;
    for (const answered of Object.keys(this.answers)) {
      if (answered !== key && !answered.startsWith(`${key}.`)) continue;
      this.used.add(answered);
      this.problems.push(
        `${answered}: ${label} asks for this choice from character level ${level}, not ${this.level}`,
      );
    }
    return false;
  }

  /**
   * Applies what the applied or calculated benefits that apply at this level grant, directly or
   * through the option chosen for a choice they use. The schema forbids grants on described or
   * unavailable benefits; they are never applied here either.
   */
  applyBenefits(
    benefits: readonly Benefit[],
    choices: readonly ChoicePoint[],
    prefix: string,
    provenance: Provenance,
    labelOf: (benefit: Benefit) => string,
    /** Only the benefits of this level (class milestones, resolved one level at a time). */
    onlyLevel?: number,
  ): void {
    const outer = this.atLevel;
    for (const benefit of benefits) {
      const automated =
        benefit.automation.status === 'applied' || benefit.automation.status === 'calculated';
      if (!automated || (benefit.level ?? 1) > this.level) continue;
      if (onlyLevel !== undefined && (benefit.level ?? 1) !== onlyLevel) continue;
      if (!this.benefitChosen(benefit, prefix)) continue;
      // A benefit without a level (a feat's) is gained when the feat is.
      this.atLevel = benefit.level ?? outer;
      for (const grant of benefit.grants) this.applyGrant(grant, labelOf(benefit), provenance);
      for (const used of benefit.uses) {
        const choice = choices.find((c) => c.id === used);
        const key = `${prefix}.${used}`;
        if (choice?.kind !== 'option' || this.optionsApplied.has(key)) continue;
        this.optionsApplied.add(key);
        const option = choice.options.find((o) => o.id === this.chosen.get(key));
        for (const grant of option?.grants ?? []) {
          this.applyGrant(grant, `${labelOf(benefit)} (${option!.name})`, provenance);
        }
      }
    }
    this.atLevel = outer;
  }

  /** Whether a benefit with `when` has its option chosen (always true without `when`). */
  benefitChosen(benefit: Benefit, prefix: string): boolean {
    return (
      !benefit.when || this.chosen.get(`${prefix}.${benefit.when.choice}`) === benefit.when.option
    );
  }

  applyGrant(grant: Grant, label: string, provenance: Provenance): void {
    switch (grant.kind) {
      case 'spell-feature':
        this.spellFeatures.add(grant.feature);
        return;
      case 'jack-of-all-trades':
        this.jackOfAllTrades = true;
        return;
      case 'combat-feature':
        this.combatFeatures.add(grant.feature);
        return;
      case 'initiative-bonus':
        this.contributions.push({
          target: 'initiative',
          value: this.proficiencyBonus,
          label: `${label} (Proficiency Bonus)`,
          provenance,
        });
        return;
      case 'damage-resistance':
        this.contributions.push({
          target: 'damage-resistance',
          damageType: grant.damageType,
          label,
          provenance,
        });
        return;
      case 'hit-point-maximum':
        this.contributions.push({
          target: 'hit-point-maximum',
          value: this.level,
          label: `${label} (1 per level)`,
          provenance,
        });
        return;
      case 'carrying-size':
        this.contributions.push({ target: 'carrying-size', steps: grant.steps, label, provenance });
        return;
      case 'darkvision':
        if (!this.darkvision || grant.feet > this.darkvision.value)
          this.darkvision = { value: grant.feet, label, provenance };
        return;
      case 'speed':
        this.speed = { feet: grant.feet, label, provenance };
        return;
      case 'language':
        this.grant(this.languages, grant.language, { label, provenance });
        return;
      case 'tool-proficiency':
        this.grant(this.tools, grant.tool, { label, provenance });
        return;
      case 'draconic-resilience':
      case 'barbarian-unarmored-defense':
        this.contributions.push({
          target: 'armor-class-base',
          base: {
            id: grant.kind,
            base: 10,
            abilities: [
              'dexterity',
              grant.kind === 'draconic-resilience' ? 'charisma' : 'constitution',
            ],
            requires: { noArmor: true },
            label,
            provenance,
          },
        });
        return;
      case 'fast-movement':
        this.contributions.push({
          target: 'speed',
          value: grant.feet,
          requires: { noHeavyArmor: true },
          label,
          provenance,
        });
        return;
      case 'armor-class-while-armored':
        this.contributions.push({
          target: 'armor-class',
          value: grant.value,
          label,
          provenance,
          requires: { armor: true },
        });
        return;
      case 'advantage':
        this.contributions.push({
          target: 'advantage',
          on: { roll: 'initiative' },
          label,
          provenance,
        });
        return;
      case 'check-advantage':
        this.contributions.push({
          target: 'advantage',
          on: { roll: 'ability-check', ability: grant.ability, skill: grant.skill },
          label,
          provenance,
        });
        return;
      case 'climb-speed':
        this.contributions.push({ target: 'climb-speed', label, provenance });
        return;
      case 'weapon-proficiency':
        this.weaponProficiencies.push({
          proficiency: { category: grant.category },
          source: { label, provenance },
        });
        return;
      case 'armor-training':
        this.armorTraining.push({ armor: grant.armor, source: { label, provenance } });
        return;
      case 'check-bonus':
        this.checkBonuses.push({ grant, label, provenance });
        return;
      case 'always-prepared':
      case 'extra-cantrips': {
        const owner = this.currentClass;
        if (!owner) {
          this.problems.push(`${label}: only a class or subclass feature can grant ${grant.kind}`);
          return;
        }
        const spells = this.spellsOf(owner.id);
        if (grant.kind === 'extra-cantrips') {
          spells.extraCantrips += grant.count;
          return;
        }
        for (const id of grant.spells) {
          const spell = this.catalog.spells?.get(id);
          if (!spell) {
            this.problems.push(`${label}: "${id}" is not a defined spell`);
            continue;
          }
          spells.alwaysPrepared.push({
            spell,
            source: { label, provenance },
            alwaysPrepared: true,
          });
        }
        return;
      }
      case 'ranged-attack-bonus':
        this.contributions.push({
          target: 'weapon-attack',
          weaponType: 'ranged',
          value: grant.value,
          label,
          provenance,
        });
        return;
    }
  }

  darkvision: RollModifier | undefined;
  speed: { feet: number; label: string; provenance: Provenance } | undefined;
}

function abilityIncreaseAnswer(value: unknown): Partial<Record<Ability, number>> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const result: Partial<Record<Ability, number>> = {};
  for (const [ability, amount] of Object.entries(value)) {
    if (!AbilitySchema.safeParse(ability).success) return undefined;
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1) return undefined;
    result[ability as Ability] = amount;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function distinctList(value: unknown, count: number): string[] | undefined {
  if (!Array.isArray(value) || value.length !== count) return undefined;
  if (!value.every((entry) => typeof entry === 'string')) return undefined;
  return new Set(value).size === value.length ? value : undefined;
}

function spellLevelName(level: number): string {
  return level === 0 ? 'a cantrip' : `a level ${level} spell`;
}

function grantName(kind: 'skill' | 'tool' | 'language', id: string): string {
  if (kind === 'skill') return skillName(id as Skill);
  if (kind === 'tool') return toolName(id as ToolProficiency);
  return languageName(id as Language);
}

/**
 * The character's build from its origins, or undefined for a template without them. Problems are
 * reported, never thrown: the bundle rejects content that has any.
 */
export function characterBuild(
  template: BuildTemplate,
  catalog: OriginCatalog,
): CharacterBuild | undefined {
  const character = template.character;
  if (!character || !hasOrigins(template) || !template.abilities) return undefined;
  const builder = new Builder(
    character.choices,
    characterProficiencyBonus(character.classes),
    characterLevel(character.classes),
    catalog,
    template,
  );
  const problems = builder.problems;

  // The declared ability method is checked by the template schema, with or without origins.

  const background = catalog.backgrounds?.get(character.background!);
  if (!background) {
    problems.push(`background: unknown background "${character.background}"`);
  } else {
    const source = { label: `${background.name} background`, provenance: background.provenance };
    builder.choose('background.ability-scores', backgroundAbilityChoice(background), source, {});
    for (const skill of background.skillProficiencies) builder.grant(builder.skills, skill, source);
    if ('tool' in background.tool) {
      builder.grant(builder.tools, background.tool.tool, source);
    } else {
      const value = builder.answer('background.tool');
      const category = background.tool.choose;
      const allowed: readonly string[] =
        category === 'artisans-tools' ? ARTISANS_TOOLS : TOOL_VARIANTS[category];
      if (typeof value !== 'string' || !allowed.includes(value)) {
        problems.push(`background.tool: choose one of ${allowed.join(', ')}`);
      } else {
        builder.grant(builder.tools, value as ToolProficiency, {
          ...source,
          choice: 'background.tool',
        });
      }
    }
    const feat = catalog.feats?.get(background.feat.id);
    if (!feat) {
      problems.push(`background: ${background.name} gives an unknown feat "${background.feat.id}"`);
    } else {
      builder.takeFeat(
        feat,
        'background.feat',
        `${background.name} background`,
        background.feat.preset,
      );
    }
  }

  const species = character.species === undefined ? undefined : takeSpecies(builder, template);

  for (const { class: id, level } of character.classes) takeClass(builder, id, level);

  // Common plus two standard languages (p. 20).
  builder.grant(builder.languages, COMMON_LANGUAGE, EVERY_CHARACTER);
  const languages = distinctList(builder.answer('origin.languages'), ORIGIN_LANGUAGE_CHOICES);
  if (!languages) {
    problems.push(
      `origin.languages: choose ${ORIGIN_LANGUAGE_CHOICES} different standard languages`,
    );
  } else {
    for (const pick of languages) {
      const language = LanguageSchema.safeParse(pick);
      if (!language.success || !isStandardLanguage(language.data) || pick === COMMON_LANGUAGE) {
        problems.push(`origin.languages: "${pick}" is not a standard language other than Common`);
      } else {
        builder.grant(builder.languages, language.data, {
          label: 'Origin',
          provenance: 'srd-5.2.1',
          choice: 'origin.languages',
        });
      }
    }
  }

  for (const key of Object.keys(character.choices)) {
    if (!builder.used.has(key)) problems.push(`${key}: no such choice for this character`);
  }

  // A choice may not pick what another source already gives: the choice would be wasted (an
  // implementation rule; SRD 5.2.1 has none). Overlapping fixed grants are kept, each source shown.
  const redundant = (kind: 'skill' | 'tool' | 'language', map: Map<string, GrantSource[]>) => {
    for (const [id, sources] of map) {
      if (sources.length < 2) continue;
      for (const source of sources) {
        if (source.choice === undefined) continue;
        const others = sources.filter((other) => other !== source).map((other) => other.label);
        problems.push(
          `${source.choice}: ${grantName(kind, id)} is already granted by ${others.join(' and ')}; choose another`,
        );
      }
    }
  };
  redundant('skill', builder.skills);
  redundant('tool', builder.tools);
  redundant('language', builder.languages);

  // Expertise is gained in a skill the character is proficient in ("Rules Glossary", Expertise,
  // p. 182; Rogue, p. 61) when the feature is gained: a proficiency from any source of the same
  // or an earlier level qualifies, whatever order the sources are resolved in; a later one does
  // not (C3d review).
  const expertiseSeen = new Set<string>();
  for (const { key, skill, level } of builder.expertisePicks) {
    const gained = builder.skillLevels.get(skill as Skill);
    if (gained === undefined) {
      problems.push(`${key}: Expertise in ${skillName(skill as Skill)} needs proficiency in it`);
    } else if (gained > level) {
      problems.push(
        `${key}: Expertise in ${skillName(skill as Skill)} needs proficiency in it by level ${level}; it is gained at level ${gained}`,
      );
    }
    if (expertiseSeen.has(skill)) {
      problems.push(`${key}: Expertise in ${skillName(skill as Skill)} is chosen twice`);
    }
    expertiseSeen.add(skill);
  }

  const counts = new Map<string, number>();
  for (const { feat } of builder.feats) counts.set(feat.id, (counts.get(feat.id) ?? 0) + 1);
  for (const [id, count] of counts) {
    if (count < 2) continue;
    const taken = builder.feats.filter((entry) => entry.feat.id === id);
    const feat = taken[0]!.feat;
    if (feat.repeatable === false) {
      problems.push(`${feat.name} can be taken only once`);
    } else if (typeof feat.repeatable === 'object') {
      const option = feat.repeatable.differentOption;
      const picked = taken.map((entry) => entry.answers[option]);
      if (new Set(picked).size !== picked.length) {
        problems.push(`${feat.name} can be taken again only with a different ${option}`);
      }
    }
  }

  const abilities = applyAbilityIncreases(
    template.abilities,
    builder.increases,
    template.provenance,
  );
  problems.push(...abilities.problems);

  // A bonus equal to an ability modifier reads the final score (Thaumaturge, C3e).
  for (const { grant, label, provenance } of builder.checkBonuses) {
    const value = Math.max(grant.minimum, abilityModifier(abilities.scores[grant.modifierOf]));
    for (const skill of grant.skills) {
      builder.contributions.push({
        target: 'check-bonus',
        ability: grant.ability,
        skill,
        value,
        label,
        provenance,
      });
    }
  }

  // Every feature bonus and Advantage source on a kind of check must fit on its roll (C3h).
  problems.push(...checkContributionProblems(builder.contributions));

  // Spellcasting numbers read the final scores, like every derived statistic (C3g).
  const finalStatistics = {
    abilities: abilities.scores,
    proficiencyBonus: characterProficiencyBonus(character.classes),
  };
  const spellcasting: SpellcastingSource[] = builder.spellSources.map(({ ability, ...source }) => ({
    ...source,
    numbers: spellcastingNumbers(finalStatistics, ability),
  }));

  return {
    abilities,
    skills: builder.skills,
    tools: builder.tools,
    languages: builder.languages,
    expertise: builder.expertise,
    jackOfAllTrades: builder.jackOfAllTrades,
    weaponProficiencies: builder.weaponProficiencies,
    armorTraining: builder.armorTraining,
    combatFeatures: builder.combatFeatures,
    spellFeatures: builder.spellFeatures,
    weaponMasteries: builder.weaponMasteries,
    features: builder.features,
    // A level-four feat can change the modifier regardless of which class granted it.
    resources: builder.resources.map((entry) => {
      const ability = entry.resource.usesAbility;
      return ability
        ? { ...entry, uses: Math.max(entry.uses, abilityModifier(abilities.scores[ability])) }
        : entry;
    }),
    coverage: builder.coverage,
    feats: builder.feats,
    contributions: builder.contributions,
    ...(builder.darkvision ? { darkvision: builder.darkvision } : {}),
    species,
    spellcasting,
    problems,
  };
}

/**
 * Takes the character's species (C3b): answers its choices, applies its automated traits at the
 * character's level, and checks that the template's authored size and Speed are the species'
 * (a choice of size, for Human and Tiefling, is the template's `size`).
 */
function takeSpecies(builder: Builder, template: BuildTemplate): CharacterBuild['species'] {
  const id = template.character!.species!;
  const species = builder.catalog.species?.get(id);
  if (!species) {
    builder.problems.push(`species: unknown species "${id}"`);
    return undefined;
  }
  const source = { label: `${species.name} species`, provenance: species.provenance };
  for (const choice of species.choices) {
    const key = `species.${choice.id}`;
    if (builder.choiceActive(key, choice, species.traits, source.label)) {
      builder.atLevel = choiceLevel(choice, species.traits);
      builder.choose(key, choice, source, {}, builder.atLevel);
      builder.atLevel = 1;
    }
  }
  builder.applyBenefits(
    species.traits,
    species.choices,
    'species',
    species.provenance,
    (trait) => trait.name,
  );
  if (!species.sizes.includes(template.size)) {
    builder.problems.push(
      `size: the ${species.name} species is ${species.sizes.join(' or ')}, not ${template.size}`,
    );
  }
  const speedFeet = builder.speed?.feet ?? species.speedFeet;
  if (template.speedFeet !== speedFeet) {
    const reason = builder.speed ? ` (${builder.speed.label})` : '';
    builder.problems.push(
      `speedFeet: the ${species.name} species has a Speed of ${speedFeet} feet${reason}, not ${template.speedFeet}`,
    );
  }
  const answers: Record<string, unknown> = {};
  for (const choice of species.choices)
    answers[choice.id] = builder.chosen.get(`species.${choice.id}`);
  return {
    definition: species,
    traits: species.traits.filter(
      (trait) => (trait.level ?? 1) <= builder.level && builder.benefitChosen(trait, 'species'),
    ),
    speedFeet,
    speed: builder.speed
      ? {
          value: builder.speed.feet,
          label: builder.speed.label,
          provenance: builder.speed.provenance,
        }
      : {
          value: species.speedFeet,
          label: `${species.name} species`,
          provenance: species.provenance,
        },
    answers,
  };
}

/**
 * Takes a class's features at its level (C3d, ADR 0031 §12), one level at a time: at each level
 * the class's choices and features, then the subclass's of that level (the subclass is chosen at
 * its class level), so a later feat's prerequisites and a later Expertise see exactly what came
 * before. Answers are keyed `<class>.<choice>`; a feat or subclass chosen there takes its own
 * answers under `<class>.<choice>.<its choice>`. A class without a definition, and levels past
 * those its definition covers, add a coverage note, never a problem.
 */
function takeClass(builder: Builder, id: string, level: number): void {
  const definition = builder.catalog.classes?.get(id);
  if (!definition) {
    builder.coverage.push(
      `${id}: class features are not defined yet; only core traits (Hit Point Die, saving throws, training) apply`,
    );
    return;
  }
  if (level > definition.featuresThroughLevel) {
    builder.coverage.push(
      `${definition.name}: features are defined through level ${definition.featuresThroughLevel}; levels ${definition.featuresThroughLevel + 1} to ${level} are not built yet`,
    );
  }
  const classPart: Part = {
    choices: definition.choices,
    features: definition.features,
    prefix: id,
    label: definition.name,
    provenance: definition.provenance,
  };
  // Answers to choices of levels the character does not have yet are premature.
  for (const choice of definition.choices) {
    const key = `${id}.${choice.id}`;
    if (choiceLevel(choice, definition.features) > level) {
      builder.choiceActive(key, choice, definition.features, definition.name);
    }
  }
  let subclass: Part | undefined;
  builder.currentClass = definition;
  for (let at = 1; at <= level; at += 1) {
    takePartLevel(builder, classPart, at);
    for (const choice of definition.choices) {
      if (choice.kind !== 'subclass' || choiceLevel(choice, definition.features) !== at) continue;
      const key = `${id}.${choice.id}`;
      const value = builder.answer(key);
      const chosen = typeof value === 'string' ? builder.catalog.subclasses?.get(value) : undefined;
      if (!chosen || chosen.class !== id) {
        builder.problems.push(
          `${key}: choose a ${definition.name} subclass by its id; ${JSON.stringify(value)} is not one`,
        );
        continue;
      }
      builder.chosen.set(key, value);
      if (level > chosen.featuresThroughLevel) {
        builder.coverage.push(
          `${chosen.name}: features are defined through level ${chosen.featuresThroughLevel}; levels ${chosen.featuresThroughLevel + 1} to ${level} are not built yet`,
        );
      }
      subclass = {
        choices: chosen.choices,
        features: chosen.features,
        prefix: key,
        label: `${chosen.name} (${definition.name})`,
        provenance: chosen.provenance,
      };
      for (const inner of chosen.choices) {
        if (choiceLevel(inner, chosen.features) > level) {
          builder.choiceActive(`${key}.${inner.id}`, inner, chosen.features, subclass.label);
        }
      }
      // A subclass is gained at its class level: a feature below it would be backdated
      // (the bundle rejects such a definition; checked here for catalogs built elsewhere).
      for (const problem of subclassLevelProblems(chosen, at)) {
        builder.problems.push(`${key}: ${problem}`);
      }
    }
    if (subclass) takePartLevel(builder, subclass, at);
  }
  builder.currentClass = undefined;
  takeSpellcasting(builder, definition, level);

  // Resources at the class level, within the levels the definition covers (C3f).
  for (const resource of definition.resources) {
    if (level > definition.featuresThroughLevel) {
      builder.coverage.push(
        `${resource.name}: uses are defined through level ${definition.featuresThroughLevel}, not ${level}`,
      );
      continue;
    }
    const uses = valueAtLevel(resource.uses, level);
    if (uses === undefined) continue;
    const amount = resource.amount ? valueAtLevel(resource.amount.byLevel, level) : undefined;
    const fullRecovery =
      resource.shortRestAllFrom !== undefined && level >= resource.shortRestAllFrom;
    builder.resources.push({
      resource: fullRecovery
        ? { ...resource, recovery: { ...resource.recovery, shortRest: 'all' } }
        : resource,
      source: definition.name,
      provenance: definition.provenance,
      uses,
      ...(amount === undefined ? {} : { amount }),
    });
  }
}

/**
 * A class's spells at its level (C3g, ADR 0031 §15): `<class>.cantrips` (the Cantrips column plus
 * extra cantrips), `<class>.prepared` (the Prepared Spells column, of levels the class has slots
 * for), and for a Wizard `<class>.spellbook` (six level 1 spells and two more each level, of a level
 * with slots then), from which the prepared spells come. Always-prepared spells do not count
 * against the number prepared and may not be chosen again. Above the levels the definition covers,
 * the spells are not checked: a coverage note, and any answer to them is a problem.
 */
function takeSpellcasting(builder: Builder, definition: ClassDefinition, level: number): void {
  const spellcasting = definition.spellcasting;
  if (!spellcasting) return;
  const id = definition.id;
  const keys = SPELLCASTING_CHOICES.filter(
    (choice) => choice !== 'spellbook' || spellcasting.spellbook,
  ).map((choice) => `${id}.${choice}`);
  if (level > definition.featuresThroughLevel) {
    builder.coverage.push(
      `${definition.name} spells: cantrips, prepared spells and slots are defined through level ${definition.featuresThroughLevel}; a level ${level} ${definition.name}'s spells are not checked yet`,
    );
    for (const key of keys) {
      if (builder.answers[key] === undefined) continue;
      builder.used.add(key);
      builder.problems.push(
        `${key}: the spells of a level ${level} ${definition.name} are not defined yet (Spellcasting is defined through level ${definition.featuresThroughLevel})`,
      );
    }
    return;
  }
  const cantripCount = valueAtLevel(spellcasting.cantrips, level);
  if (cantripCount === undefined) return;
  const added = builder.spellsOf(id);
  const highest = highestSlotLevel(spellcasting, level);
  const source = { label: definition.name, provenance: definition.provenance };
  const known = (key: string, spells: readonly SpellDefinition[] | undefined): KnownSpell[] =>
    (spells ?? []).map((spell) => ({
      spell,
      source: { ...source, choice: key },
      alwaysPrepared: false,
    }));

  const cantripsKey = `${id}.cantrips`;
  const count = cantripCount + added.extraCantrips;
  // No answer key is consumed when there are no cantrip choices.
  const cantrips =
    count === 0
      ? []
      : known(
          cantripsKey,
          builder.spellPicks(cantripsKey, builder.answer(cantripsKey), count, {
            list: id,
            level: 0,
          }),
        );

  let spellbook: KnownSpell[] | undefined;
  // Prepared spells are checked against a valid book only: an invalid one is reported once.
  let bookValid = false;
  if (spellcasting.spellbook) {
    const key = `${id}.spellbook`;
    const { initial, perLevel } = spellcasting.spellbook;
    const picks = builder.spellPicks(key, builder.answer(key), initial + perLevel * (level - 1), {
      list: id,
      minLevel: 1,
      maxLevel: Math.max(1, highest),
    });
    if (picks) {
      bookValid = true;
      for (const problem of spellbookLevelProblems(picks, spellcasting, level)) {
        builder.problems.push(`${key}: ${problem}`);
      }
      for (const spell of picks) {
        const free = added.spellbook.find((entry) => entry.spell.id === spell.id);
        if (free) {
          builder.problems.push(
            `${key}: ${spell.name} is already added by ${free.source.label}; choose another`,
          );
        }
      }
    }
    spellbook = [...known(key, picks), ...added.spellbook];
  }

  const preparedKey = `${id}.prepared`;
  const preparedCount = valueAtLevel(spellcasting.prepared, level) ?? 0;
  const preparedPicks = builder.spellPicks(
    preparedKey,
    builder.answer(preparedKey),
    preparedCount,
    { list: id, minLevel: 1, maxLevel: Math.max(1, highest) },
  );
  for (const spell of preparedPicks ?? []) {
    if (bookValid && !spellbook!.some((entry) => entry.spell.id === spell.id)) {
      builder.problems.push(`${preparedKey}: ${spell.name} is not in the spellbook`);
    }
    // An implementation rule, like chosen proficiencies: a spell always prepared would be wasted.
    const always = added.alwaysPrepared.find((entry) => entry.spell.id === spell.id);
    if (always) {
      builder.problems.push(
        `${preparedKey}: ${spell.name} is always prepared by ${always.source.label}; choose another`,
      );
    }
  }

  // One class only: the template rejects multiclassing, so the combined slots of p. 25 are not
  // needed yet.
  const slots = spellcasting.slots
    .map((points) => valueAtLevel(points, level))
    .filter((count): count is number => count !== undefined);

  builder.spellSources.push({
    key: id,
    label: definition.name,
    provenance: definition.provenance,
    list: id,
    ability: spellcasting.ability,
    cantrips,
    prepared: [...known(preparedKey, preparedPicks), ...added.alwaysPrepared],
    spellbook,
    ...(spellcasting.pactMagic ? { pactMagic: true as const } : {}),
    // Preserve slot indices across level changes. A fifth-level Warlock
    // has [0,0,2], so no first- or second-level slot may be spent.
    slots: spellcasting.pactMagic ? slots.map((n, i) => (i + 1 === highest ? n : 0)) : slots,
  });
}

/**
 * Whether a spellbook's level 1+ spells could have been added level by level (p. 78): the first
 * `initial` are level 1, and the `perLevel` added at each class level after 1 are of a level the
 * class has slots for at that level. As the slot levels only grow, a book fits exactly when, for
 * each spell level, the spells of that level or higher are no more than the additions made at
 * class levels with such slots.
 */
export function spellbookLevelProblems(
  spells: readonly SpellDefinition[],
  spellcasting: SpellcastingDefinition,
  level: number,
): string[] {
  const book = spellcasting.spellbook;
  if (!book) return [];
  const problems: string[] = [];
  for (let spellLevel = 2; spellLevel <= 9; spellLevel += 1) {
    const chosen = spells.filter((spell) => spell.level >= spellLevel).length;
    if (chosen === 0) continue;
    let additions = 0;
    for (let at = 2; at <= level; at += 1) {
      if (highestSlotLevel(spellcasting, at) >= spellLevel) additions += book.perLevel;
    }
    if (chosen > additions) {
      problems.push(
        `${chosen} spells of level ${spellLevel}+, but only ${additions} could be added at levels with level ${spellLevel} slots (the first ${book.initial} are level 1, then ${book.perLevel} a level)`,
      );
    }
  }
  return problems;
}

/**
 * Problems with a subclass whose features or choices start below `chosenAt`, the level of its
 * class's subclass choice (C3d review): the subclass is gained then, so nothing it grants can be
 * gained earlier (ADR 0031 §12).
 */
export function subclassLevelProblems(subclass: SubclassDefinition, chosenAt: number): string[] {
  const problems: string[] = [];
  for (const feature of subclass.features) {
    if ((feature.level ?? 1) < chosenAt) {
      problems.push(
        `${subclass.name}'s feature "${feature.name}" is at level ${feature.level ?? 1}, below level ${chosenAt}, when the subclass is chosen`,
      );
    }
  }
  return problems;
}

/** A class or subclass, as resolved one level at a time. */
interface Part {
  readonly choices: readonly ChoicePoint[];
  readonly features: readonly Benefit[];
  readonly prefix: string;
  readonly label: string;
  readonly provenance: Provenance;
}

/** The choices, grants and features of one level of a class or subclass. */
function takePartLevel(builder: Builder, part: Part, at: number): void {
  const outer = builder.atLevel;
  builder.atLevel = at;
  // A feature that gives a Fighting Style feat is the Fighting Style feature (p. 87): it counts
  // from its level on, for its own feat too.
  builder.fightingStyle ||= part.features.some(
    (feature) =>
      (feature.level ?? 1) === at &&
      feature.uses.some((used) => {
        const choice = part.choices.find((c) => c.id === used);
        return choice?.kind === 'feat' && choice.category === 'fighting-style';
      }),
  );
  for (const choice of part.choices) {
    if (choice.kind === 'subclass' || choiceLevel(choice, part.features) !== at) continue;
    builder.choose(
      `${part.prefix}.${choice.id}`,
      choice,
      { label: part.label, provenance: part.provenance },
      {},
      at,
    );
  }
  builder.applyBenefits(
    part.features,
    part.choices,
    part.prefix,
    part.provenance,
    (f) => f.name,
    at,
  );
  for (const feature of part.features) {
    if ((feature.level ?? 1) === at && builder.benefitChosen(feature, part.prefix)) {
      builder.features.push({ feature, source: part.label, provenance: part.provenance });
    }
  }
  builder.atLevel = outer;
}
