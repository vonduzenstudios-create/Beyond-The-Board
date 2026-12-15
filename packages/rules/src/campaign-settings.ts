import { z } from 'zod';
import type { Provenance } from './provenance';

/**
 * Campaign settings chosen by the host. None of these are defined by the SRD: they are
 * campaign-specific mechanics (provenance "campaign"), and each one's mechanical effect must be
 * documented in docs/RULES_COVERAGE.md before it changes gameplay. A GM profile supplies defaults;
 * the host may override any of them. The engine reads only these effective settings, never GM
 * personality values.
 */
export const RulesLeniencySchema = z.enum(['strict', 'balanced', 'cinematic', 'chaotic']);
export const DifficultySchema = z.enum(['story', 'normal', 'hard', 'brutal']);
export const NarrativeToneSchema = z.enum(['serious', 'balanced', 'humorous', 'dark']);
export const VerbositySchema = z.enum(['concise', 'normal', 'descriptive']);
export const LethalitySchema = z.enum(['forgiving', 'standard', 'hardcore']);
export const RuleTransparencySchema = z.enum(['hidden', 'partial', 'full']);
export const DcVisibilitySchema = z.enum(['always-hidden', 'gm-discretion', 'always-visible']);
export type RulesLeniency = z.infer<typeof RulesLeniencySchema>;

/**
 * Seconds a player has to roll a committed check before the system rolls virtually for them
 * (ADR 0016 section 6). 0 turns the automatic roll off: the adjudication's overall cap still
 * applies. Generous by default, because manual entry of real dice takes longer (ADR 0019).
 */
export const RollTimeoutSecondsSchema = z.number().int().min(0).max(900);
export const DEFAULT_ROLL_TIMEOUT_SECONDS = 120;

const CampaignSettingsShape = z.object({
  rulesLeniency: RulesLeniencySchema,
  difficulty: DifficultySchema,
  narrativeTone: NarrativeToneSchema,
  verbosity: VerbositySchema,
  lethality: LethalitySchema,
  ruleTransparency: RuleTransparencySchema,
  dcVisibility: DcVisibilitySchema,
  rollTimeoutSeconds: RollTimeoutSecondsSchema,
});

/** Settings in full. GM profiles may leave out the roll timeout, which then takes its default. */
export const CampaignSettingsSchema = CampaignSettingsShape.extend({
  rollTimeoutSeconds: RollTimeoutSecondsSchema.default(DEFAULT_ROLL_TIMEOUT_SECONDS),
});
export type CampaignSettings = z.infer<typeof CampaignSettingsSchema>;

export const CampaignSettingOverridesSchema = CampaignSettingsShape.partial();
export type CampaignSettingOverrides = z.infer<typeof CampaignSettingOverridesSchema>;

export const CAMPAIGN_SETTINGS_PROVENANCE: Provenance = 'campaign';

/** Fallback used before a GM is chosen. */
export const DEFAULT_CAMPAIGN_SETTINGS: CampaignSettings = {
  rulesLeniency: 'balanced',
  difficulty: 'normal',
  narrativeTone: 'balanced',
  verbosity: 'normal',
  lethality: 'standard',
  ruleTransparency: 'partial',
  dcVisibility: 'gm-discretion',
  rollTimeoutSeconds: DEFAULT_ROLL_TIMEOUT_SECONDS,
};

export function resolveCampaignSettings(
  defaults: CampaignSettings,
  overrides: CampaignSettingOverrides,
): CampaignSettings {
  const resolved: CampaignSettings = { ...defaults };
  for (const key of Object.keys(overrides) as (keyof CampaignSettings)[]) {
    const value = overrides[key];
    if (value !== undefined) (resolved as Record<string, unknown>)[key] = value;
  }
  return resolved;
}

/**
 * How the campaign `difficulty` shifts a DC (provenance `campaign`, docs/RULES_COVERAGE.md). It is
 * the only adjustment an authored DC takes (ADR 0024, owner decision D6); the GM applies the same
 * shift to the DCs it sets for improvised checks.
 */
export const DIFFICULTY_DC_SHIFT: Readonly<Record<z.infer<typeof DifficultySchema>, number>> = {
  story: -3,
  normal: 0,
  hard: 2,
  brutal: 4,
};

/** A DC after the campaign difficulty, kept within 1 to 30. */
export function difficultyAdjustedDc(
  dc: number,
  difficulty: z.infer<typeof DifficultySchema>,
): number {
  return Math.min(30, Math.max(1, dc + DIFFICULTY_DC_SHIFT[difficulty]));
}
