import { z } from 'zod';

/**
 * Languages (SRD 5.2.1, "Character Creation", Step 2, "Choose Languages", p. 20). Every player
 * character knows Common plus two languages from the Standard Languages table; features may give
 * others, including the rare ones. Primordial includes its four dialects.
 */
export const STANDARD_LANGUAGES = [
  'common',
  'common-sign-language',
  'draconic',
  'dwarvish',
  'elvish',
  'giant',
  'gnomish',
  'goblin',
  'halfling',
  'orc',
] as const;

export const RARE_LANGUAGES = [
  'abyssal',
  'celestial',
  'deep-speech',
  'druidic',
  'infernal',
  'primordial',
  'sylvan',
  'thieves-cant',
  'undercommon',
] as const;

export const LanguageSchema = z.enum([...STANDARD_LANGUAGES, ...RARE_LANGUAGES]);
export type Language = z.infer<typeof LanguageSchema>;

/** Every player character knows Common (p. 20). */
export const COMMON_LANGUAGE: Language = 'common';

/** How many standard languages a character chooses besides Common (p. 20). */
export const ORIGIN_LANGUAGE_CHOICES = 2;

export function isStandardLanguage(language: Language): boolean {
  return (STANDARD_LANGUAGES as readonly string[]).includes(language);
}

const LANGUAGE_NAMES: Partial<Record<Language, string>> = {
  'common-sign-language': 'Common Sign Language',
  'deep-speech': 'Deep Speech',
  'thieves-cant': "Thieves' Cant",
};

export function languageName(language: Language): string {
  return LANGUAGE_NAMES[language] ?? language[0]!.toUpperCase() + language.slice(1);
}
