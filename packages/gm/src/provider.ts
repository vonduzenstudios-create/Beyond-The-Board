import type { AdjudicationContext, InterpretationContext } from './context';
import type { NarrationContext } from './narration';

/** Token counts a provider reports for one call. */
export interface ProviderUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export const NO_USAGE: ProviderUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/** A structured answer. `output` is untrusted until the orchestrator validates it. */
export interface ProviderAnswer {
  readonly output: unknown;
  readonly usage: ProviderUsage;
}

/** Streamed narration: text deltas, then the usage once the stream ends. */
export interface NarrationStream {
  readonly deltas: AsyncIterable<string>;
  readonly usage: Promise<ProviderUsage>;
}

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
  /** Largest output, in tokens, any one call may produce; used for spend reservations. */
  readonly maxOutputTokens: number;
  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer>;
  interpret(context: InterpretationContext): Promise<ProviderAnswer>;
  /** Path C: consequences and narration in one answer. */
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer>;
  narrate(context: NarrationContext): NarrationStream;
}

/** Rough token estimate for budgeting and the mock: about four characters per token. */
export function estimateTokens(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(text.length / 4);
}
