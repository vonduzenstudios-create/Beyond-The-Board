import { ContentIdSchema } from '@btb/core';
import { CampaignSettingsSchema, RulingCategorySchema } from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema, TraitScoreSchema } from './common';
import { FigureSchema } from './figure';

/**
 * A Game Master profile (PROJECT_VISION.md §7). Profiles are pure data: adding a GM means adding a
 * file under content/game-masters/, not changing engine code. Traits shape prompts and default
 * settings only; the engine never reads them to decide outcomes.
 */
export const GAME_MASTER_SCHEMA_VERSION = 1;

export const GameMasterProfileSchema = z.object({
  schemaVersion: z.literal(GAME_MASTER_SCHEMA_VERSION),
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  title: NonEmptyTextSchema,
  archetype: NonEmptyTextSchema,
  isDefault: z.boolean().default(false),
  summary: NonEmptyTextSchema,
  personality: NonEmptyTextSchema,
  narrativeStyle: NonEmptyTextSchema,
  recommendedFor: NonEmptyTextSchema,
  temperament: NonEmptyTextSchema,
  attitudeTowardPlayers: NonEmptyTextSchema,
  preferredPacing: NonEmptyTextSchema,
  dialogueMannerisms: z.array(NonEmptyTextSchema).min(1),
  successInterpretation: NonEmptyTextSchema,
  failureInterpretation: NonEmptyTextSchema,
  campaignIntroduction: NonEmptyTextSchema,
  /** Behavioral guidance; the Phase 3 prompt builder assembles profile instructions from it. */
  behavior: z.array(NonEmptyTextSchema).min(1),
  traits: z.object({
    rulesStrictness: TraitScoreSchema,
    ruleOfCool: TraitScoreSchema,
    humor: TraitScoreSchema,
    improvisation: TraitScoreSchema,
    narrativeDetail: TraitScoreSchema,
    dramaticIntensity: TraitScoreSchema,
    playerGuidance: TraitScoreSchema,
  }),
  defaultCampaignSettings: CampaignSettingsSchema,
  allowedRulingCategories: z.array(RulingCategorySchema).min(1),
  voice: z.object({
    /** Provider-neutral reference resolved by the TTS configuration (Phase 9). */
    voiceRef: ContentIdSchema,
    description: NonEmptyTextSchema,
  }),
  presentation: z.object({
    portraitId: ContentIdSchema,
    avatarId: ContentIdSchema,
    figure: FigureSchema,
  }),
  exampleDialogue: z.array(NonEmptyTextSchema).min(2),
  /** Prewritten rulings for shared comparison scenarios, shown on the selection screen. */
  exampleRulings: z
    .array(z.object({ scenarioId: ContentIdSchema, ruling: NonEmptyTextSchema }))
    .min(1),
});

export type GameMasterProfile = z.infer<typeof GameMasterProfileSchema>;

/** A hypothetical situation every GM rules on, so players can compare styles without API calls. */
export const ComparisonScenarioSchema = z.object({
  schemaVersion: z.literal(1),
  id: ContentIdSchema,
  title: NonEmptyTextSchema,
  situation: NonEmptyTextSchema,
});
export type ComparisonScenario = z.infer<typeof ComparisonScenarioSchema>;
