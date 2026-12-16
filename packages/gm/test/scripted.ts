import {
  MockGmProvider,
  type AdjudicationContext,
  type GmProvider,
  type InterpretationContext,
  type ModelPricing,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
  type ProviderRequest,
} from '../src';

type Override<A, R> = ((context: A) => R) | undefined;

/** The mock GM with individual calls replaced, and a count of real calls. */
export class ScriptedProvider implements GmProvider {
  readonly model = 'scripted';
  readonly calls: string[] = [];
  private readonly mock: MockGmProvider;
  readonly pricing: ModelPricing;

  constructor(pricing?: ModelPricing) {
    this.mock = new MockGmProvider(pricing ? { pricing } : {});
    this.pricing = this.mock.pricing;
  }

  maxCostUsd(request: ProviderRequest): number {
    return this.mock.maxCostUsd(request);
  }

  adjudicateOnce: Override<AdjudicationContext, Promise<ProviderAnswer>>[] = [];
  interpretOnce: Override<InterpretationContext, Promise<ProviderAnswer>>[] = [];
  narrateOnce: Override<NarrationContext, NarrationStream>[] = [];

  /** The mock GM's own answer, for a scripted step that inspects the context first. */
  mockAnswer(context: AdjudicationContext): Promise<ProviderAnswer> {
    return this.mock.adjudicate(context);
  }

  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.calls.push('adjudicate');
    return this.adjudicateOnce.shift()?.(context) ?? this.mock.adjudicate(context);
  }
  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    this.calls.push('interpret');
    return this.interpretOnce.shift()?.(context) ?? this.mock.interpret(context);
  }
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.calls.push('interpretAndNarrate');
    return this.interpretOnce.shift()?.(context) ?? this.mock.interpretAndNarrate(context);
  }
  narrate(context: NarrationContext): NarrationStream {
    this.calls.push('narrate');
    return this.narrateOnce.shift()?.(context) ?? this.mock.narrate(context);
  }
}

const USAGE = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** A scripted answer, as a provider would return it. */
export const answer = (output: unknown) => (): Promise<ProviderAnswer> =>
  Promise.resolve({ output, usage: USAGE });

/** A scripted narration stream of one text. */
export const says = (text: string) => (): NarrationStream => ({
  deltas: (async function* () {
    yield text;
    await Promise.resolve();
  })(),
  usage: Promise.resolve(USAGE),
});
