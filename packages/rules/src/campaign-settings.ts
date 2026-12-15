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

export const CampaignSettingsSchema = z.object({
  rulesLeniency: RulesLeniencySchema,
  difficulty: DifficultySchema,
  narrativeTone: NarrativeToneSchema,
  verbosity: VerbositySchema,
  lethality: LethalitySchema,
  ruleTransparency: RuleTransparencySchema,
  dcVisibility: DcVisibilitySchema,
});
export type CampaignSettings = z.infer<typeof CampaignSettingsSchema>;

export const CampaignSettingOverridesSchema = CampaignSettingsSchema.partial();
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
};

export function resolveCampaignSettings(
  defaults: CampaignSettings,
  overrides: CampaignSettingOverrides,
): CampaignSettings {
  const resolved: CampaignSettings = { ...defaults };
  for (const key of Object.keys(overrides) as (keyof CampaignSettings)[]) {
    const value = overrides[key];
    if (value !== undefined) (resolved as Record<string, string>)[key] = value;
  }
  return resolved;
}
