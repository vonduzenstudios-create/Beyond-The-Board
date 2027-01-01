import {
  abilityModifier,
  ABILITY_NAMES,
  AbilitySchema,
  SKILL_ABILITIES,
  skillName,
  toolName,
  toolOf,
  type Ability,
  type AbilityScores,
  type Skill,
  type Tool,
  type ToolProficiency,
} from './abilities';
import type { Contribution } from './contributions';
import {
  boundedLabel,
  ROLL_EDGE_LABEL_MAX,
  ROLL_EDGES_MAX,
  ROLL_MODIFIER_LABEL_MAX,
  ROLL_MODIFIERS_MAX,
  type RollEdge,
  type RollModifier,
} from './dice';

/**
 * Derived character statistics (C1a, ADR 0028): the one place where ability modifiers, the
 * proficiency bonus, skills, tools, saving throws, Passive Perception and Initiative are computed.
 * Every total comes with its parts, each labelled and carrying its provenance, so a roll breakdown,
 * the GM context and a character sheet all show the same arithmetic. Nothing here is stored:
 * totals are recomputed from authored data whenever they are needed.
 *
 * Section references are to the SRD 5.2.1 PDF ("Playing the Game", "Character Creation", "Rules
 * Glossary"); docs/RULES_COVERAGE.md lists them with page numbers.
 *
 * Later sources (equipment, conditions, class features, the data-driven effects of ADR 0010) will
 * contribute further parts to these same totals; they are not modelled until the first of them
 * exists (C2).
 */

/**
 * The authored statistics a derivation reads. A creature template satisfies it as is; omitted
 * ability scores count as 10 (as they always have), and the lists may be absent.
 */
export interface CreatureStatistics {
  readonly abilities?: Partial<AbilityScores> | undefined;
  readonly proficiencyBonus: number;
  readonly skillProficiencies?: readonly Skill[] | undefined;
  /** SRD 5.2.1 p. 32. This does not grant proficiency. */
  readonly jackOfAllTrades?: boolean;
  /** Skills in which the creature has Expertise; each must also be a skill proficiency. */
  readonly expertise?: readonly Skill[] | undefined;
  /** Tools, or variants of a tool with variants (a Dice Set is a Gaming Set, C3a). */
  readonly toolProficiencies?: readonly ToolProficiency[] | undefined;
  readonly savingThrowProficiencies?: readonly Ability[] | undefined;
}

/**
 * How much of the proficiency bonus applies to a roll. The bonus is added at most once and
 * multiplied at most once ("Playing the Game", "Proficiency": "The Bonus Doesn't Stack"), so a roll
 * takes the single highest level among the proficiencies that apply to it, never a sum.
 */
export const PROFICIENCY_LEVELS = ['none', 'proficient', 'expertise'] as const;
export type ProficiencyLevel = (typeof PROFICIENCY_LEVELS)[number];

const MULTIPLIER: Record<ProficiencyLevel, number> = { none: 0, proficient: 1, expertise: 2 };

/** The proficiency bonus a level adds to a roll: none, once, or doubled by Expertise. */
export function proficiencyContribution(level: ProficiencyLevel, proficiencyBonus: number): number {
  return MULTIPLIER[level] * proficiencyBonus;
}

/** The highest of several proficiency levels: they never add up. */
export function highestProficiency(levels: Iterable<ProficiencyLevel>): ProficiencyLevel {
  let best: ProficiencyLevel = 'none';
  for (const level of levels) if (MULTIPLIER[level] > MULTIPLIER[best]) best = level;
  return best;
}

/**
 * A character's proficiency bonus by level ("Playing the Game", "Proficiency", Proficiency Bonus
 * table): +2 at levels 1 to 4, +3 at 5 to 8, +4 at 9 to 12, +5 at 13 to 16, +6 at 17 to 20.
 * Monsters take theirs from their stat block.
 */
export function proficiencyBonusForLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    throw new RangeError(`A character level from 1 to 20 is needed, not ${level}`);
  }
  return Math.ceil(level / 4) + 1;
}

/** An ability score; omitted scores count as 10. */
export function abilityScore(stats: CreatureStatistics, ability: Ability): number {
  return stats.abilities?.[ability] ?? 10;
}

/**
 * Proficiency in a skill. Expertise counts only in a skill the creature is proficient in ("Rules
 * Glossary", "Expertise": it is gained in a skill in which you have proficiency).
 */
export function skillProficiency(stats: CreatureStatistics, skill: Skill): ProficiencyLevel {
  if (!stats.skillProficiencies?.includes(skill)) return 'none';
  return stats.expertise?.includes(skill) ? 'expertise' : 'proficient';
}

/**
 * Proficiency with the tool a check names. A proficiency in one variant of a tool with variants
 * (a Dice Set) counts for a check that names the generic tool (Gaming Set): checks do not name
 * variants (an implementation choice, C3a; the SRD makes each variant a separate proficiency,
 * p. 93, so a character's choices always name a variant).
 */
export function toolProficiency(stats: CreatureStatistics, tool: Tool): ProficiencyLevel {
  return stats.toolProficiencies?.some((held) => held === tool || toolOf(held) === tool)
    ? 'proficient'
    : 'none';
}

export function savingThrowProficiency(
  stats: CreatureStatistics,
  ability: Ability,
): ProficiencyLevel {
  return stats.savingThrowProficiencies?.includes(ability) ? 'proficient' : 'none';
}

/** An ability check as the statistics see it: any ability, with any skill or tool. */
export interface CheckStatistics {
  readonly ability: Ability;
  readonly skill?: Skill | undefined;
  readonly tool?: Tool | undefined;
}

function abilityPart(stats: CreatureStatistics, ability: Ability): RollModifier {
  return {
    value: abilityModifier(abilityScore(stats, ability)),
    label: ABILITY_NAMES[ability],
    provenance: 'srd-5.2.1',
  };
}

function proficiencyPart(
  level: ProficiencyLevel,
  proficiencyBonus: number,
  what: string,
): RollModifier[] {
  if (level === 'none') return [];
  return [
    {
      value: proficiencyContribution(level, proficiencyBonus),
      label: `${level === 'expertise' ? 'Expertise' : 'Proficiency'} (${what})`,
      provenance: 'srd-5.2.1',
    },
  ];
}

/**
 * The parts of an ability check: the ability modifier, then the proficiency bonus at most once,
 * for the tool or the skill ("Playing the Game", "Ability Checks", "Proficiency"). The check may
 * pair any ability with any skill; the skill's proficiency applies whatever the ability. When the
 * tool and the skill both apply at the same level the tool names the bonus; Expertise in the skill
 * doubles it.
 */
export function abilityCheckModifiers(
  stats: CreatureStatistics,
  check: CheckStatistics,
): RollModifier[] {
  const tool = check.tool ? toolProficiency(stats, check.tool) : 'none';
  const skill = check.skill ? skillProficiency(stats, check.skill) : 'none';
  const level = highestProficiency([tool, skill]);
  const parts = [abilityPart(stats, check.ability)];
  if (level === 'none' && check.skill && stats.jackOfAllTrades)
    return [
      ...parts,
      {
        label: 'Jack of All Trades',
        value: Math.floor(stats.proficiencyBonus / 2),
        provenance: 'srd-5.2.1',
      },
    ];
  if (level === 'none') return parts;
  const source = tool === level ? toolName(check.tool!) : skillName(check.skill!);
  return [...parts, ...proficiencyPart(level, stats.proficiencyBonus, source)];
}

/**
 * Advantage from proficiency with both the tool and the check's skill ("Playing the Game",
 * "Proficiency", "Tools": you can benefit from both on the same check).
 */
export function toolAndSkillAdvantage(stats: CreatureStatistics, check: CheckStatistics): boolean {
  return (
    check.tool !== undefined &&
    check.skill !== undefined &&
    toolProficiency(stats, check.tool) !== 'none' &&
    skillProficiency(stats, check.skill) !== 'none'
  );
}

/**
 * Whether a contribution about one kind of check applies to this check: the same ability with the
 * same skill. "Intelligence (Arcana)" names both, so an Intelligence check without Arcana, or a
 * Wisdom (Arcana) check, is another kind of check ("Playing the Game", "Skill Proficiencies",
 * pp. 8-9).
 */
function sameKindOfCheck(
  kind: { readonly ability: Ability; readonly skill: Skill },
  check: CheckStatistics,
): boolean {
  return kind.ability === check.ability && kind.skill === check.skill;
}

/** Modifiers a check has besides feature bonuses: its ability, one proficiency, the GM's. */
export const CHECK_OTHER_MODIFIERS_MAX = 3;
/** The most feature bonuses one kind of check may have, so that every request fits its schema. */
export const CHECK_FEATURE_BONUSES_MAX = ROLL_MODIFIERS_MAX - CHECK_OTHER_MODIFIERS_MAX;
/**
 * Advantage and Disadvantage sources a check has besides features: the GM's ruling, inspired,
 * hindered, tool and skill, Help, untrained armour and the Stealth column, one each.
 */
export const CHECK_OTHER_EDGES_MAX = 7;
/** The most features giving Advantage to one kind of check, so that every request fits. */
export const CHECK_FEATURE_ADVANTAGES_MAX = ROLL_EDGES_MAX - CHECK_OTHER_EDGES_MAX;

/**
 * Kinds of check with more feature bonuses or Advantage sources than a roll can list (C3h). Content
 * validation reports them, so that no source is ever dropped in play: each is listed on the roll.
 */
export function checkContributionProblems(contributions: readonly Contribution[]): string[] {
  const bonuses = new Map<string, number>();
  const advantages = new Map<string, number>();
  let initiativeAdvantages = 0;
  const kindOf = (ability: Ability, skill: Skill) =>
    `${ABILITY_NAMES[ability]} (${skillName(skill)})`;
  for (const c of contributions) {
    if (c.target === 'check-bonus') {
      const kind = kindOf(c.ability, c.skill);
      bonuses.set(kind, (bonuses.get(kind) ?? 0) + 1);
    } else if (c.target === 'advantage' && c.on.roll === 'initiative') {
      initiativeAdvantages++;
    } else if (c.target === 'advantage' && c.on.roll === 'ability-check') {
      const kind = kindOf(c.on.ability, c.on.skill);
      advantages.set(kind, (advantages.get(kind) ?? 0) + 1);
    }
  }
  const problems: string[] = [];
  // Reserve one source for the Dexterity penalty from untrained armor.
  if (initiativeAdvantages > ROLL_EDGES_MAX - 1)
    problems.push(`Too many sources of Advantage on Initiative (maximum ${ROLL_EDGES_MAX - 1}).`);
  for (const [kind, count] of bonuses) {
    if (count > CHECK_FEATURE_BONUSES_MAX) {
      problems.push(
        `${count} bonuses to ${kind} checks; a roll lists at most ${CHECK_FEATURE_BONUSES_MAX} feature bonuses to one kind of check`,
      );
    }
  }
  for (const [kind, count] of advantages) {
    if (count > CHECK_FEATURE_ADVANTAGES_MAX) {
      problems.push(
        `${count} sources of Advantage on ${kind} checks; a roll lists at most ${CHECK_FEATURE_ADVANTAGES_MAX} feature sources of Advantage on one kind of check`,
      );
    }
  }
  return problems;
}

/**
 * Bonuses that contributions give this kind of check, each a labelled part with its source, such
 * as the Thaumaturge's Wisdom modifier on Intelligence (Arcana or Religion) checks (Cleric, p. 37;
 * C3h). The value was computed from the final ability scores when the build was made.
 */
export function checkBonusModifiers(
  contributions: readonly Contribution[],
  check: CheckStatistics,
): RollModifier[] {
  return contributions.flatMap((c) =>
    c.target === 'check-bonus' && sameKindOfCheck(c, check)
      ? [
          {
            value: c.value,
            label: boundedLabel(c.label, '', ROLL_MODIFIER_LABEL_MAX),
            provenance: c.provenance,
          },
        ]
      : [],
  );
}

/**
 * Advantage that contributions give this kind of check, each a labelled source, such as
 * Remarkable Athlete's Strength (Athletics) (Champion, p. 49; C3h). Advantage on Initiative is
 * not an ability check source here: Initiative is rolled only when combat exists.
 */
export function checkAdvantageEdges(
  contributions: readonly Contribution[],
  check: CheckStatistics,
): RollEdge[] {
  return contributions.flatMap((c): RollEdge[] =>
    c.target === 'advantage' && c.on.roll === 'ability-check' && sameKindOfCheck(c.on, check)
      ? [
          {
            effect: 'advantage',
            label: boundedLabel(c.label, '', ROLL_EDGE_LABEL_MAX),
            provenance: c.provenance,
          },
        ]
      : [],
  );
}

/** The parts of a skill check with the skill's usual ability. */
export function skillModifiers(stats: CreatureStatistics, skill: Skill): RollModifier[] {
  return abilityCheckModifiers(stats, { ability: SKILL_ABILITIES[skill], skill });
}

/**
 * The parts of a saving throw: the ability modifier, plus the proficiency bonus if proficient in
 * that save ("Playing the Game", "Saving Throws" and "Saving Throw Proficiencies").
 */
export function savingThrowModifiers(stats: CreatureStatistics, ability: Ability): RollModifier[] {
  return [
    abilityPart(stats, ability),
    ...proficiencyPart(
      savingThrowProficiency(stats, ability),
      stats.proficiencyBonus,
      `${ABILITY_NAMES[ability]} saves`,
    ),
  ];
}

/**
 * The parts of an Initiative roll, a Dexterity check ("Playing the Game", "Combat", "Initiative";
 * "Character Creation": write your Dexterity modifier for Initiative), plus any `initiative`
 * contributions, such as the Alert feat's Proficiency Bonus (C3a, "Feats", p. 87).
 */
export function initiativeModifiers(
  stats: CreatureStatistics,
  contributions: readonly Contribution[] = [],
): RollModifier[] {
  const parts = abilityCheckModifiers(stats, { ability: 'dexterity' });
  for (const c of contributions) {
    if (c.target === 'initiative')
      parts.push({ value: c.value, label: c.label, provenance: c.provenance });
  }
  return parts;
}

/** The sum of a list of parts. */
export function totalOf(parts: readonly RollModifier[]): number {
  return parts.reduce((sum, part) => sum + part.value, 0);
}

/**
 * Passive Perception: 10 plus the Wisdom (Perception) check bonus, +5 with Advantage on such
 * checks and −5 with Disadvantage; both together cancel ("Rules Glossary", "Passive Perception";
 * "Playing the Game", "Advantage/Disadvantage").
 */
export function passivePerception(
  stats: CreatureStatistics,
  perception: { readonly advantage?: boolean; readonly disadvantage?: boolean } = {},
): { readonly total: number; readonly parts: readonly RollModifier[] } {
  const parts: RollModifier[] = [
    { value: 10, label: 'Passive base', provenance: 'srd-5.2.1' },
    ...skillModifiers(stats, 'perception'),
  ];
  const advantage = perception.advantage === true && perception.disadvantage !== true;
  const disadvantage = perception.disadvantage === true && perception.advantage !== true;
  if (advantage) parts.push({ value: 5, label: 'Advantage', provenance: 'srd-5.2.1' });
  if (disadvantage) parts.push({ value: -5, label: 'Disadvantage', provenance: 'srd-5.2.1' });
  return { total: totalOf(parts), parts };
}

/** Every ability's score and modifier. */
export function abilitySummary(
  stats: CreatureStatistics,
): Record<Ability, { score: number; modifier: number }> {
  return Object.fromEntries(
    AbilitySchema.options.map((ability) => {
      const score = abilityScore(stats, ability);
      return [ability, { score, modifier: abilityModifier(score) }];
    }),
  ) as Record<Ability, { score: number; modifier: number }>;
}

/** Every skill's total with its usual ability, in the SRD's order. */
export function skillTotals(stats: CreatureStatistics): Record<Skill, number> {
  return Object.fromEntries(
    (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => [
      skill,
      totalOf(skillModifiers(stats, skill)),
    ]),
  ) as Record<Skill, number>;
}

/** Every saving throw's total. */
export function savingThrowTotals(stats: CreatureStatistics): Record<Ability, number> {
  return Object.fromEntries(
    AbilitySchema.options.map((ability) => [
      ability,
      totalOf(savingThrowModifiers(stats, ability)),
    ]),
  ) as Record<Ability, number>;
}
