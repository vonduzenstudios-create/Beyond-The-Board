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
