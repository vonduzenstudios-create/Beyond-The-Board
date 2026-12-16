import {
  AbilitySchema,
  ARTISANS_TOOLS,
  applyAbilityIncreases,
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
  type AbilityScoresResult,
  type Contribution,
  type Language,
  type Provenance,
  type Skill,
  type ToolProficiency,
} from '@btb/rules';
import {
  backgroundAbilityChoice,
  type BackgroundDefinition,
  type ChoicePoint,
  type FeatDefinition,
} from './origins';

/**
 * A character built from its origins (C3a, ADR 0031): base scores plus sourced grants, resolved
 * from the definitions the character names and its recorded answers. Nothing here is stored:
 * the build is recomputed whenever statistics are needed, and the validator reports every problem
 * in the authored answers.
 *
 * Answer keys are the place a definition is taken plus the choice id: `background.ability-scores`,
 * `background.tool`, `background.feat.<choice>`, and the character's own `origin.languages`.
 */

/** The definitions a build reads. The content bundle provides them. */
export interface OriginCatalog {
  readonly backgrounds?: ReadonlyMap<string, BackgroundDefinition> | undefined;
  readonly feats?: ReadonlyMap<string, FeatDefinition> | undefined;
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
  /** Contributions to derived statistics (Alert's Initiative bonus). */
  readonly contributions: readonly Contribution[];
  /** Everything wrong with the authored answers; empty for valid content. */
  readonly problems: readonly string[];
}

/**
 * What a build reads from a creature template. Structural, so that `creature.ts` (which owns the
 * template schema) depends on this module and not the other way round.
 */
export interface BuildTemplate {
  readonly provenance: Provenance;
  readonly abilities?: AbilityScores | undefined;
  readonly character?:
    | {
        readonly classes: readonly ClassLevel[];
        readonly background?: string | undefined;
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

  constructor(
    readonly answers: Readonly<Record<string, unknown>>,
    readonly proficiencyBonus: number,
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
      if (preset[choice.id] !== undefined && this.answers[key] !== undefined) {
        this.used.add(key);
        this.problems.push(`${key}: ${source} already fixes this choice`);
      }
      this.choose(key, choice, { label, provenance: feat.provenance }, preset);
      answers[choice.id] = preset[choice.id] ?? this.answers[key];
    }
    for (const benefit of feat.benefits) {
      // The schema already forbids grants on described or unavailable benefits; never apply one.
      const automated =
        benefit.automation.status === 'applied' || benefit.automation.status === 'calculated';
      if (!automated) continue;
      for (const grant of benefit.grants) {
        if (grant.kind === 'initiative-bonus') {
          this.contributions.push({
            target: 'initiative',
            value: this.proficiencyBonus,
            label: `${feat.name} (Proficiency Bonus)`,
            provenance: feat.provenance,
          });
        }
      }
    }
    this.feats.push({ feat, source, answers });
  }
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
  const builder = new Builder(character.choices, characterProficiencyBonus(character.classes));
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
    problems,
  };
}
