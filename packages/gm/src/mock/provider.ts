import type { AdjudicationContext, InterpretationContext } from '../context';
import type { NarrationContext } from '../narration';
import {
  estimateTokens,
  NO_USAGE,
  worstCaseUsd,
  type GmProvider,
  type NarrationStream,
  type ProviderAnswer,
  type ProviderRequest,
  type ProviderUsage,
} from '../provider';
import { FREE_PRICING, type ModelPricing } from '../spend';
import { mockAdjudicate, mockInterpret, type MockNotes } from './brain';
import { mockNarration, predictedNarrationContext } from './narrate';

/** Simulated latency, so pacing, streaming and timeouts behave as they would with a model. */
export interface MockLatency {
  readonly adjudicateMs: number;
  readonly interpretMs: number;
  readonly firstTokenMs: number;
  readonly perChunkMs: number;
}

export const INSTANT: MockLatency = {
  adjudicateMs: 0,
  interpretMs: 0,
  firstTokenMs: 0,
  perChunkMs: 0,
};

/** Roughly what a fast model feels like; used for local play. */
export const LIFELIKE: MockLatency = {
  adjudicateMs: 700,
  interpretMs: 500,
  firstTokenMs: 350,
  perChunkMs: 45,
};

export interface MockProviderOptions {
  readonly latency?: MockLatency;
  /** How to wait; inject a virtual clock in tests and benchmarks. */
  readonly delay?: (ms: number) => Promise<void>;
  /** Pretend prices, to exercise spend limits in tests. The mock itself costs nothing. */
  readonly pricing?: ModelPricing;
}

const noDelay = (): Promise<void> => Promise.resolve();

function usage(input: unknown, output: unknown): ProviderUsage {
  return { ...NO_USAGE, inputTokens: estimateTokens(input), outputTokens: estimateTokens(output) };
}

/** Splits text into word groups, as a model's stream would arrive. */
export function chunk(text: string, wordsPerChunk = 3): string[] {
  const words = text.split(/(\s+)/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerChunk * 2) {
    chunks.push(words.slice(i, i + wordsPerChunk * 2).join(''));
  }
  return chunks.filter((part) => part.length > 0);
}

/**
 * The default provider: no network, no key, no cost. Token counts are estimates (about four
 * characters per token) so the benchmark can compare paths and context sizes.
 */
export class MockGmProvider implements GmProvider {
  readonly model = 'mock';
  readonly maxOutputTokens = 1024;
  readonly pricing: ModelPricing;
  private readonly latency: MockLatency;
  private readonly delay: (ms: number) => Promise<void>;
  /**
   * What each adjudication noted for its own narration, by adjudication id: the topic it matched
   * when it repeated something already heard, or its answer to a question about the surroundings
   * (the adjudicated reading, not a second one).
   */
  private readonly notes = new Map<number, MockNotes>();

  constructor(options: MockProviderOptions = {}) {
    this.latency = options.latency ?? INSTANT;
    this.delay = options.delay ?? noDelay;
    this.pricing = options.pricing ?? FREE_PRICING;
  }

  maxCostUsd(request: ProviderRequest): number {
    return worstCaseUsd(estimateTokens(request.context), this.maxOutputTokens, this.pricing);
  }

  async adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    await this.delay(this.latency.adjudicateMs);
    const notes: MockNotes = {};
    const output = mockAdjudicate(context, notes);
    if (notes.recall || notes.answer) this.notes.set(context.adjudicationId, notes);
    else this.notes.delete(context.adjudicationId);
    return { output, usage: usage(context, output), firstTokenMs: this.latency.adjudicateMs };
  }

  async interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    await this.delay(this.latency.interpretMs);
    const output = { consequences: mockInterpret(context) };
    return { output, usage: usage(context, output), firstTokenMs: this.latency.interpretMs };
  }

  async interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    await this.delay(this.latency.interpretMs);
    const consequences = mockInterpret(context);
    const narration = mockNarration(predictedNarrationContext(context, consequences));
    const output = { consequences, narration };
    return { output, usage: usage(context, output), firstTokenMs: this.latency.interpretMs };
  }

  narrate(context: NarrationContext): NarrationStream {
    const notes = this.notes.get(context.adjudicationId);
    this.notes.delete(context.adjudicationId);
    const text = mockNarration(context, notes);
    const latency = this.latency;
    const delay = this.delay;
    let resolveUsage: (value: ProviderUsage) => void = () => undefined;
    const usagePromise = new Promise<ProviderUsage>((resolve) => {
      resolveUsage = resolve;
    });
    async function* deltas(): AsyncGenerator<string> {
      await delay(latency.firstTokenMs);
      const parts = chunk(text);
      for (let i = 0; i < parts.length; i += 1) {
        if (i > 0) await delay(latency.perChunkMs);
        yield parts[i]!;
      }
      resolveUsage(usage(context, text));
    }
    return { deltas: deltas(), usage: usagePromise };
  }
}
