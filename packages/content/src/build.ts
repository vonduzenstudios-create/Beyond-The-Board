import {
  AbilitySchema,
  ARTISANS_TOOLS,
  applyAbilityIncreases,
  characterLevel,
  characterProficiencyBonus,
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
} from '@btb/rules';
import {
  backgroundAbilityChoice,
  choiceLevel,
  type BackgroundDefinition,
  type Benefit,
  type ChoicePoint,
  type FeatDefinition,
  type Grant,
  type SpeciesDefinition,
} from './origins';

/**
 * A character built from its origins (C3a, ADR 0031): base scores plus sourced grants, resolved
 * from the definitions the character names and its recorded answers. Nothing here is stored:
 * the build is recomputed whenever statistics are needed, and the validator reports every problem
 * in the authored answers.
 *
 * Answer keys are the place a definition is taken plus the choice id: `background.ability-scores`,
 * `background.tool`, `background.feat.<choice>`, `species.<choice>` (C3b; a feat chosen there takes
 * its own answers under `species.<choice>.<feat choice>`), and the character's own
 * `origin.languages`.
 */

/** The definitions a build reads. The content bundle provides them. */
export interface OriginCatalog {
  readonly backgrounds?: ReadonlyMap<string, BackgroundDefinition> | undefined;
  readonly feats?: ReadonlyMap<string, FeatDefinition> | undefined;
  readonly species?: ReadonlyMap<string, SpeciesDefinition> | undefined;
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
  /** Feats the character has, each with where it came from and the answers that apply to it. */
  readonly feats: readonly {
    readonly feat: FeatDefinition;
    readonly source: string;
    readonly answers: Readonly<Record<string, unknown>>;
  }[];
  /**
   * Contributions to derived statistics: Alert's Initiative bonus, Dwarven Toughness's Hit Point
   * maximum, Powerful Build's carrying size.
   */
  readonly contributions: readonly Contribution[];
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

  constructor(
    readonly answers: Readonly<Record<string, unknown>>,
    readonly proficiencyBonus: number,
    readonly level: number,
    readonly catalog: OriginCatalog,
  ) {}

  answer(key: string): unknown {
    this.used.add(key);
    return this.answers[key];
  }

  grant<K>(map: Map<K, GrantSource[]>, key: K, source: GrantSource): void {
    const sources = map.get(key) ?? [];
    sources.push(source);
    map.set(key, sources);
  }

  /** Reads and checks one answer for a choice point, then grants what it chooses. */
  choose(
    key: string,
    choice: ChoicePoint,
    source: { label: string; provenance: Provenance },
    answers: Readonly<Record<string, unknown>>,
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
        if (feat.category !== choice.category) {
          this.problems.push(`${key}: choose a ${choice.category} feat, not "${feat.id}"`);
          return;
        }
        this.takeFeat(feat, key, source.label, {});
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
      case 'spell':
        this.problems.push(
          `${key}: spell choices need spell definitions, which arrive with spellcasting (C3g)`,
        );
        return;
    }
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
  ): void {
    const optionsApplied = new Set<string>();
    for (const benefit of benefits) {
      const automated =
        benefit.automation.status === 'applied' || benefit.automation.status === 'calculated';
      if (!automated || (benefit.level ?? 1) > this.level) continue;
      for (const grant of benefit.grants) this.applyGrant(grant, labelOf(benefit), provenance);
      for (const used of benefit.uses) {
        const choice = choices.find((c) => c.id === used);
        if (choice?.kind !== 'option' || optionsApplied.has(used)) continue;
        optionsApplied.add(used);
        const option = choice.options.find((o) => o.id === this.chosen.get(`${prefix}.${used}`));
        for (const grant of option?.grants ?? []) {
          this.applyGrant(grant, `${labelOf(benefit)} (${option!.name})`, provenance);
        }
      }
    }
  }

  applyGrant(grant: Grant, label: string, provenance: Provenance): void {
    switch (grant.kind) {
      case 'initiative-bonus':
        this.contributions.push({
          target: 'initiative',
          value: this.proficiencyBonus,
          label: `${label} (Proficiency Bonus)`,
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
      case 'speed':
        this.speed = { feet: grant.feet, label, provenance };
        return;
    }
  }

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

  return {
    abilities,
    skills: builder.skills,
    tools: builder.tools,
    languages: builder.languages,
    feats: builder.feats,
    contributions: builder.contributions,
    species,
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
      builder.choose(key, choice, source, {});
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
    traits: species.traits.filter((trait) => (trait.level ?? 1) <= builder.level),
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
