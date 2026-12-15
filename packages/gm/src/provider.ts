import type { AdjudicationContext, InterpretationContext } from './context';
import type { NarrationContext } from './narration';
import { NO_USAGE, type ModelPricing, type ProviderUsage } from './spend';

export { NO_USAGE, type ProviderUsage };

/** A structured answer. `output` is untrusted until the orchestrator validates it. */
export interface ProviderAnswer {
  readonly output: unknown;
  readonly usage: ProviderUsage;
  /** Milliseconds from sending the request to the first output token, when the provider streams. */
  readonly firstTokenMs?: number;
  /** Why the model stopped (`end_turn`, `max_tokens`, `refusal`, ...), for spend records. */
  readonly stopReason?: string;
}

/** Streamed narration: text deltas, then the usage once the stream ends. */
export interface NarrationStream {
  readonly deltas: AsyncIterable<string>;
  readonly usage: Promise<ProviderUsage>;
  /**
   * Why the model stopped, once the stream has ended. A `refusal` means the text cannot be
   * shown: the orchestrator settles the cost and shows the deterministic summary instead.
   */
  readonly stopReason?: Promise<string | undefined>;
}

/** The stage of a provider call, for prompts, reservations and spend records. */
export type ProviderStage =
  'adjudication' | 'interpretation' | 'interpret-and-narrate' | 'narration';

/** One call as the provider will send it. */
export type ProviderRequest =
  | { readonly stage: 'adjudication'; readonly context: AdjudicationContext }
  | {
      readonly stage: 'interpretation' | 'interpret-and-narrate';
      readonly context: InterpretationContext;
    }
  | { readonly stage: 'narration'; readonly context: NarrationContext };

/**
 * Why a call failed. `billed: 'no'` only when the request provably never reached the provider;
 * anything else is counted at its reserved cost (ADR 0017 section 6).
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly billed: 'no' | 'unknown',
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/**
 * A language model behind the GM. Each method is one call. The orchestrator decides which calls
 * an execution path makes, validates every answer with Zod and turns it into session commands;
 * a provider never touches the session.
 */
export interface GmProvider {
  /** For spend records and benchmark reports. Real model ids come from configuration. */
  readonly model: string;
  /** Prices for this model, from configuration. Settled costs are computed with them. */
  readonly pricing: ModelPricing;
  /** Names the price table in spend records, such as `claude-haiku-5-5@2026-12-15`. */
  readonly priceRef?: string;
  /**
   * The most this call can cost, reserved before it is sent (ADR 0017 section 5). It must cover
   * the complete request as sent: system prompt, output schema, context, anything the provider's
   * API adds, cache writes at their price, and the largest output the call allows.
   */
  maxCostUsd(request: ProviderRequest): number;
  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer>;
  interpret(context: InterpretationContext): Promise<ProviderAnswer>;
  /** Path C: consequences and narration in one answer. */
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer>;
  narrate(context: NarrationContext): NarrationStream;
}

/** Rough token estimate for the mock: about four characters per token. Never used to reserve. */
export function estimateTokens(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(text.length / 4);
}

/**
 * A strict upper bound on the tokens a text can become: no tokenizer that works on UTF-8 bytes
 * makes more tokens than there are bytes. Used for reservations, never for reports.
 */
export function maxTokensOf(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * The conservative cost of a request of at most `inputTokens` input tokens and `outputTokens`
 * output tokens: every input token priced at the dearest input rate (a cache write costs more
 * than a plain input token), at the long-context tier if the request could reach it.
 */
export function worstCaseUsd(
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricing,
): number {
  const tier =
    pricing.longContext && inputTokens > pricing.longContext.aboveInputTokens
      ? pricing.longContext
      : pricing;
  const inputRate = Math.max(tier.inputPerMTok, tier.cacheWritePerMTok, tier.cacheReadPerMTok);
  return (inputTokens * inputRate + outputTokens * tier.outputPerMTok) / 1_000_000;
}
