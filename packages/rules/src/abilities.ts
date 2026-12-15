import { z } from 'zod';
import type { Provenance } from './provenance';

/**
 * The six abilities, ability modifiers, skills and proficiency (SRD 5.2.1, "Ability Scores and
 * Modifiers", "Skills" and "Proficiency"). Phase 3 needs only what an ability check uses; the full
 * character system arrives in phase 6.
 */
export const AbilitySchema = z.enum([
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
]);
export type Ability = z.infer<typeof AbilitySchema>;

export const AbilityScoresSchema = z.object({
  strength: z.number().int().min(1).max(30),
  dexterity: z.number().int().min(1).max(30),
  constitution: z.number().int().min(1).max(30),
  intelligence: z.number().int().min(1).max(30),
  wisdom: z.number().int().min(1).max(30),
  charisma: z.number().int().min(1).max(30),
});
export type AbilityScores = z.infer<typeof AbilityScoresSchema>;

/** The skills and the ability each one normally uses (SRD 5.2.1). */
export const SKILL_ABILITIES = {
  acrobatics: 'dexterity',
  'animal-handling': 'wisdom',
  arcana: 'intelligence',
  athletics: 'strength',
  deception: 'charisma',
  history: 'intelligence',
  insight: 'wisdom',
  intimidation: 'charisma',
  investigation: 'intelligence',
  medicine: 'wisdom',
  nature: 'intelligence',
  perception: 'wisdom',
  performance: 'charisma',
  persuasion: 'charisma',
  religion: 'intelligence',
  'sleight-of-hand': 'dexterity',
  stealth: 'dexterity',
  survival: 'wisdom',
} as const satisfies Record<string, Ability>;

export const SkillSchema = z.enum(
  Object.keys(SKILL_ABILITIES) as [
    keyof typeof SKILL_ABILITIES,
    ...(keyof typeof SKILL_ABILITIES)[],
  ],
);
export type Skill = z.infer<typeof SkillSchema>;

export const ABILITY_PROVENANCE: Provenance = 'srd-5.2.1';

/** Ability modifier: (score − 10) / 2, rounded down (SRD 5.2.1). */
export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** Display names, for prompts and the roll prompt. */
export const ABILITY_NAMES: Record<Ability, string> = {
  strength: 'Strength',
  dexterity: 'Dexterity',
  constitution: 'Constitution',
  intelligence: 'Intelligence',
  wisdom: 'Wisdom',
  charisma: 'Charisma',
};

export function skillName(skill: Skill): string {
  return skill
    .split('-')
    .map((word) => (word === 'of' ? word : word[0]!.toUpperCase() + word.slice(1)))
    .join(' ');
}

/**
 * Tools (SRD 5.2.1, "Tools"): artisan's tools and other tools, as ids. Proficiency with a tool adds
 * the proficiency bonus to an ability check made with it; proficiency in the check's skill as well
 * gives advantage too. Whether a character has the tool in hand is not tracked until the
 * character system (phase 6): the GM rules on it, and authored checks assume it.
 */
export const TOOLS = [
  'alchemists-supplies',
  'brewers-supplies',
  'calligraphers-supplies',
  'carpenters-tools',
  'cartographers-tools',
  'cobblers-tools',
  'cooks-utensils',
  'glassblowers-tools',
  'jewelers-tools',
  'leatherworkers-tools',
  'masons-tools',
  'painters-supplies',
  'potters-tools',
  'smiths-tools',
  'tinkers-tools',
  'weavers-tools',
  'woodcarvers-tools',
  'disguise-kit',
  'forgery-kit',
  'gaming-set',
  'herbalism-kit',
  'musical-instrument',
  'navigators-tools',
  'poisoners-kit',
  'thieves-tools',
] as const;
export const ToolSchema = z.enum(TOOLS);
export type Tool = z.infer<typeof ToolSchema>;

const POSSESSIVE_TOOLS = new Set(['supplies', 'tools', 'utensils']);

/** Display name of a tool: `thieves-tools` reads "Thieves' Tools". */
export function toolName(tool: Tool): string {
  const words = tool.split('-');
  return words
    .map((word, index) => {
      const capital = word[0]!.toUpperCase() + word.slice(1);
      const next = words[index + 1];
      if (index === 0 && next && POSSESSIVE_TOOLS.has(next) && words.length === 2) {
        return word === 'thieves' ? "Thieves'" : `${capital.replace(/s$/, '')}'s`;
      }
      return capital;
    })
    .join(' ');
}
