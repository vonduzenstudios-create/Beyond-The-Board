import type { ContentBundle } from '@btb/content';
import {
  MockGmProvider,
  Playtest,
  type AdjudicationContext,
  type ExecutionPath,
  type GmProvider,
  type InterpretationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
  type ProviderRequest,
} from '@btb/gm';

/**
 * Real requests from the playtest scenario, produced by playing it with the mock GM and keeping
 * every context the orchestrator built. The preflight sends them to the free token-counting
 * endpoint; the cost estimate prices them. No paid call is made here.
 */
export class RecordingProvider implements GmProvider {
  readonly model = 'recording';
  readonly pricing: GmProvider['pricing'];

  constructor(
    readonly requests: ProviderRequest[] = [],
    private readonly mock = new MockGmProvider(),
  ) {
    this.pricing = mock.pricing;
  }

  maxCostUsd(request: ProviderRequest): number {
    return this.mock.maxCostUsd(request);
  }
  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.requests.push({ stage: 'adjudication', context });
    return this.mock.adjudicate(context);
  }
  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    this.requests.push({ stage: 'interpretation', context });
    return this.mock.interpret(context);
  }
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.requests.push({ stage: 'interpret-and-narrate', context });
    return this.mock.interpretAndNarrate(context);
  }
  narrate(context: NarrationContext): NarrationStream {
    this.requests.push({ stage: 'narration', context });
    return this.mock.narrate(context);
  }
}

/** One request per stage from a persuasion with a roll, for a GM, on paths A and C. */
export async function sampleRequests(
  content: ContentBundle,
  gameMasterId = 'magnus',
): Promise<ProviderRequest[]> {
  const requests: ProviderRequest[] = [];
  for (const path of ['A', 'C'] as ExecutionPath[]) {
    const provider = new RecordingProvider();
    const table = new Playtest({ content, gameMasterId, provider, config: { rollPath: path } });
    const id = table.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await table.settle();
    if (table.state.adjudications[String(id)]?.status === 'awaiting-roll') {
      table.rollManual(id, 14);
      await table.settle();
    }
    table.orchestrator.stop();
    requests.push(...provider.requests);
  }
  const byStage = new Map<string, ProviderRequest>();
  for (const request of requests)
    if (!byStage.has(request.stage)) byStage.set(request.stage, request);
  return [...byStage.values()];
}
