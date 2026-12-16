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

/**
 * Tools with variants (SRD 5.2.1, "Tools", p. 93: "Each requires a separate proficiency"): every
 * kind of Gaming Set (p. 94) and Musical Instrument (p. 94) is its own proficiency. Checks still
 * name the generic tool, which a proficiency in any of its variants satisfies (C3a).
 */
export const TOOL_VARIANTS = {
  'gaming-set': ['dice-set', 'dragonchess-set', 'playing-card-set', 'three-dragon-ante-set'],
  'musical-instrument': [
    'bagpipes',
    'drum',
    'dulcimer',
    'flute',
    'horn',
    'lute',
    'lyre',
    'pan-flute',
    'shawm',
    'viol',
  ],
} as const satisfies Partial<Record<Tool, readonly string[]>>;
export type ToolVariant = (typeof TOOL_VARIANTS)[keyof typeof TOOL_VARIANTS][number];

/** The Artisan's Tools category (p. 93): a background may let a character choose one. */
export const ARTISANS_TOOLS = TOOLS.slice(
  0,
  TOOLS.indexOf('woodcarvers-tools') + 1,
) as readonly Tool[];

/**
 * A tool a creature can be proficient with: a tool, or one variant of a tool with variants. A
 * stat block may still name the generic tool (as before C3a); a character's choice names a variant.
 */
export const ToolProficiencySchema = z.enum([
  ...TOOLS,
  ...TOOL_VARIANTS['gaming-set'],
  ...TOOL_VARIANTS['musical-instrument'],
]);
export type ToolProficiency = z.infer<typeof ToolProficiencySchema>;

/** The generic tool a variant belongs to, or the tool itself. */
export function toolOf(proficiency: ToolProficiency): Tool {
  for (const [tool, variants] of Object.entries(TOOL_VARIANTS) as [Tool, readonly string[]][]) {
    if (variants.includes(proficiency)) return tool;
  }
  return proficiency as Tool;
}

/** Whether a tool has variants, so that a choice must name one of them. */
export function hasVariants(tool: ToolProficiency): boolean {
  return tool in TOOL_VARIANTS;
}

const TOOL_DISPLAY: Partial<Record<ToolProficiency, string>> = {
  'dice-set': 'Dice Set',
  'dragonchess-set': 'Dragonchess Set',
  'playing-card-set': 'Playing Card Set',
  'three-dragon-ante-set': 'Three-Dragon Ante Set',
  'pan-flute': 'Pan Flute',
};

const POSSESSIVE_TOOLS = new Set(['supplies', 'tools', 'utensils']);

/** Display name of a tool: `thieves-tools` reads "Thieves' Tools". */
export function toolName(tool: ToolProficiency): string {
  const display = TOOL_DISPLAY[tool];
  if (display) return display;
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
