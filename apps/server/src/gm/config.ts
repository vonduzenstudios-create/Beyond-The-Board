import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { GmConfigSchema, ModelPricingSchema, SpendLimitsSchema, type ModelPricing } from '@btb/gm';
import { z } from 'zod';

/**
 * Server-side GM configuration (`apps/server/config/gm.json`): which providers and models the
 * server may use, their prices, the spending limits and the orchestrator settings. Model ids and
 * prices live here, never in code (CLAUDE.md, ADR 0017 section 5).
 *
 * Fail closed: a real provider without a complete, positive price table, an unknown key (a typo
 * in a price name) or a missing setting makes the whole file invalid, and the server does not
 * start with it.
 */

const Price = z.number().positive();

const RatesSchema = z
  .object({
    inputPerMTok: Price,
    outputPerMTok: Price,
    cacheReadPerMTok: Price,
    cacheWrite5mPerMTok: Price,
    cacheWrite1hPerMTok: Price,
  })
  .strict();

export const PricingConfigSchema = RatesSchema.extend({
  /** When the prices were copied from the provider's pricing page (YYYY-MM-DD). */
  checkedOn: z.iso.date(),
  source: z.url(),
  /** Dearer rates for prompts above a size, where the model has them. */
  longContext: RatesSchema.extend({ aboveInputTokens: z.number().int().positive() })
    .strict()
    .optional(),
}).strict();
export type PricingConfig = z.infer<typeof PricingConfigSchema>;

const StageTokensSchema = z
  .object({
    adjudication: z.number().int().min(256).max(16_000),
    interpretation: z.number().int().min(256).max(16_000),
    'interpret-and-narrate': z.number().int().min(256).max(16_000),
    narration: z.number().int().min(128).max(16_000),
  })
  .strict();
export type StageTokens = z.infer<typeof StageTokensSchema>;

export const AnthropicProfileSchema = z
  .object({
    provider: z.literal('anthropic'),
    /** Shown to the host when choosing a model. */
    label: z.string().trim().min(1).max(40),
    /** The API model id. */
    model: z.string().trim().min(1),
    pricing: PricingConfigSchema,
    /** `max_tokens` per stage: the output part of every reservation. */
    maxOutputTokens: StageTokensSchema,
    /**
     * Thinking: `disabled` (Haiku 5.5, effort high or below), `between_tools` (how Sonnet 5.5
     * turns thinking off), or `adaptive`. Thinking tokens are output tokens and need room in
     * `maxOutputTokens`.
     */
    thinking: z.enum(['disabled', 'between_tools', 'adaptive']),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
    /** Prompt cache lifetime; writes cost 1.25x input for 5m, 2x for 1h. */
    cacheTtl: z.enum(['5m', '1h']).default('5m'),
    /**
     * `true`: answers are constrained by a JSON schema (structured outputs). `false`: the schema
     * is in the prompt and answers are only validated after they arrive. Per stage as an object:
     * the adjudication schema is too large for the API's grammar compiler (400, 2026-12-15).
     */
    structuredOutput: z
      .union([
        z.boolean(),
        z
          .object({
            adjudication: z.boolean(),
            interpretation: z.boolean(),
            'interpret-and-narrate': z.boolean(),
          })
          .strict(),
      ])
      .default(true),
    /**
     * Tokens the API may add beyond the request body (its own system prompt for structured
     * outputs, message framing). Added to every reservation; the preflight checks it is enough.
     */
    requestOverheadTokens: z.number().int().nonnegative().default(2_000),
  })
  .strict();
export type AnthropicProfile = z.infer<typeof AnthropicProfileSchema>;

export const MockProfileSchema = z
  .object({
    provider: z.literal('mock'),
    label: z.string().trim().min(1).max(40),
    latency: z.enum(['instant', 'lifelike']).default('lifelike'),
  })
  .strict();
export type MockProfile = z.infer<typeof MockProfileSchema>;

export const ProfileSchema = z.discriminatedUnion('provider', [
  MockProfileSchema,
  AnthropicProfileSchema,
]);
export type Profile = z.infer<typeof ProfileSchema>;

const ProfileIdSchema = z.string().regex(/^[a-z0-9-]{1,32}$/);

export const GmServerConfigSchema = z
  .object({
    defaultProfile: ProfileIdSchema,
    profiles: z.record(ProfileIdSchema, ProfileSchema),
    /** Spending limits in USD (ADR 0017 section 5); they apply across every profile. */
    limits: SpendLimitsSchema,
    orchestrator: GmConfigSchema,
  })
  .strict()
  .superRefine((config, ctx) => {
    if (!config.profiles[config.defaultProfile]) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultProfile'],
        message: `No profile "${config.defaultProfile}"`,
      });
    }
    for (const [id, profile] of Object.entries(config.profiles)) {
      if (profile.provider !== 'anthropic') continue;
      const pricing = profile.pricing;
      if (pricing.cacheReadPerMTok > pricing.inputPerMTok) {
        ctx.addIssue({
          code: 'custom',
          path: ['profiles', id, 'pricing'],
          message: 'A cache read cannot cost more than an input token; check the prices.',
        });
      }
    }
  });
export type GmServerConfig = z.infer<typeof GmServerConfigSchema>;

/** The checked-in GM configuration (model ids, prices, limits). */
export const DEFAULT_GM_CONFIG_PATH = fileURLToPath(
  new URL('../../config/gm.json', import.meta.url),
);

export type LoadResult =
  | { readonly ok: true; readonly config: GmServerConfig }
  | { readonly ok: false; readonly problems: readonly string[] };

export function parseGmConfig(raw: unknown): LoadResult {
  const parsed = GmServerConfigSchema.safeParse(raw);
  if (parsed.success) return { ok: true, config: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    ),
  };
}

export function loadGmConfig(path: string): LoadResult {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    return { ok: false, problems: [`Cannot read ${path}: ${(error as Error).message}`] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch (error) {
    return { ok: false, problems: [`${path} is not JSON: ${(error as Error).message}`] };
  }
  return parseGmConfig(raw);
}

/** The prices the ledger uses for this profile: cache writes at the configured lifetime. */
export function modelPricing(profile: AnthropicProfile): ModelPricing {
  const { pricing, cacheTtl } = profile;
  const write = (rates: z.infer<typeof RatesSchema>): number =>
    cacheTtl === '1h' ? rates.cacheWrite1hPerMTok : rates.cacheWrite5mPerMTok;
  return ModelPricingSchema.parse({
    inputPerMTok: pricing.inputPerMTok,
    outputPerMTok: pricing.outputPerMTok,
    cacheReadPerMTok: pricing.cacheReadPerMTok,
    cacheWritePerMTok: write(pricing),
    ...(pricing.longContext
      ? {
          longContext: {
            aboveInputTokens: pricing.longContext.aboveInputTokens,
            inputPerMTok: pricing.longContext.inputPerMTok,
            outputPerMTok: pricing.longContext.outputPerMTok,
            cacheReadPerMTok: pricing.longContext.cacheReadPerMTok,
            cacheWritePerMTok: write(pricing.longContext),
          },
        }
      : {}),
  });
}

/** Names the price table in spend records. */
export function priceRef(profile: AnthropicProfile): string {
  return `${profile.model}@${profile.pricing.checkedOn}`;
}
