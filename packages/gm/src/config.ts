import { z } from 'zod';

/**
 * Orchestrator configuration (docs/AI_GM_SPEC.md, ADR 0016 section 9). Server or local
 * configuration, never content. Model ids live in provider configuration, not here.
 *
 * Execution paths for a check (stages stay distinct; calls need not be):
 * - `A`: adjudicate, interpret, narrate (three calls).
 * - `B`: the check commits an outcome per result; the engine applies it; narrate (two calls).
 * - `C`: adjudicate, then interpret and narrate in one call (two calls). The narration is held
 *   back until the consequences are committed, and dropped if any of them did not apply.
 * Path D (no roll) and E (declined) are switches below.
 */
export const ExecutionPathSchema = z.enum(['A', 'B', 'C']);
export type ExecutionPath = z.infer<typeof ExecutionPathSchema>;

export const PacingSchema = z.object({
  /** Reading speed used to hold attention after the text is complete. */
  charsPerSecond: z.number().positive().default(45),
  minMs: z.number().int().nonnegative().default(1_500),
  maxMs: z.number().int().nonnegative().default(15_000),
});
export type Pacing = z.infer<typeof PacingSchema>;

export const GmConfigSchema = z.object({
  rollPath: ExecutionPathSchema.default('C'),
  /** Path D: a no-roll answer may carry its own narration, so no narration call is made. */
  combineNoRollNarration: z.boolean().default(true),
  /** Path E: declined, cancelled, stale and timed-out actions are narrated from templates. */
  templateEndings: z.boolean().default(true),
  /** Use the confirmed public line directly for simple NPC answers in interactive play. */
  directDialogue: z.boolean().default(false),
  /** Keep door confirmations and written handouts fast even with voiced NPC replies. */
  skipRoutinePacing: z.boolean().default(false),
  /** How long one provider call may take before the attempt is abandoned. */
  stageTimeoutMs: z.number().int().positive().default(20_000),
  /** Attempts per stage before the orchestrator gives up and lets the action end. */
  maxAttemptsPerStage: z.number().int().min(1).max(4).default(3),
  pacing: PacingSchema.prefault({}),
  /**
   * After a crash, a request that may have been billed but has no recorded response is never
   * resent unless this is true (ADR 0017 section 6).
   */
  resendUnknownOutcomes: z.boolean().default(false),
  /**
   * How much descriptive content goes to the model (ADR 0024 §3, R4b). `lean` drops the primer's
   * tone, room GM notes, NPC goals, limits, voice, stated ignorance and topic texts; everything
   * mechanical is identical in both.
   */
  contextRichness: z.enum(['full', 'lean']).default('full'),
  /**
   * Estimated tokens the per-turn part of a ruling context may take before descriptive fields
   * are trimmed, farthest first (ADR 0024 §3). Mechanical facts are never trimmed.
   */
  contextBudgetTokens: z.number().int().min(500).max(50_000).default(3000),
});
export type GmConfig = z.infer<typeof GmConfigSchema>;
export type GmConfigInput = z.input<typeof GmConfigSchema>;

export const DEFAULT_GM_CONFIG: GmConfig = GmConfigSchema.parse({});
