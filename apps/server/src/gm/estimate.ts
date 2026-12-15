import type { ContentBundle } from '@btb/content';
import {
  runBenchmark,
  worstCaseUsd,
  type ExecutionPath,
  type ProviderRequest,
  type ProviderStage,
} from '@btb/gm';
import type { AnthropicGmProvider } from './anthropic-provider';
import type { AnthropicProfile } from './config';
import { RecordingProvider } from './samples';

/**
 * Cost estimates for live runs, made without network or credentials (ADR 0021). The benchmark is
 * played with the mock GM while every request the orchestrator builds is recorded; each request
 * is then built exactly as the Anthropic provider would send it and priced two ways:
 *
 * - worst case: the reservation (every request byte as a token, plus overhead, at the dearest
 *   input rate, plus `max_tokens` of output). Real spend cannot exceed it.
 * - expected: about 3.5 characters a token, the system blocks written to the cache the first time
 *   and read after that, and a typical answer length per stage (ASSUMED_OUTPUT_TOKENS).
 *
 * The mock makes the same calls a real GM would for these scripted actions, except retries after
 * refused answers, which the worst case per request still bounds.
 */

export interface RecordedAction {
  readonly gameMasterId: string;
  readonly path: ExecutionPath;
  readonly scenarioId: string;
  readonly requests: readonly ProviderRequest[];
}

/** Typical answer lengths, from the mock answers' sizes with headroom (an assumption). */
export const ASSUMED_OUTPUT_TOKENS: Record<ProviderStage, number> = {
  adjudication: 350,
  interpretation: 250,
  'interpret-and-narrate': 400,
  narration: 250,
};

const CHARS_PER_TOKEN = 3.5;
/** Minimum cacheable prompt for Haiku 5.5 and Sonnet 5.5. */
const MIN_CACHE_TOKENS = 512;

export async function recordRun(
  content: ContentBundle,
  options: { gameMasterIds: readonly string[]; paths: readonly ExecutionPath[] },
): Promise<RecordedAction[]> {
  const actions: RecordedAction[] = [];
  const requests: ProviderRequest[] = [];
  let mark = 0;
  await runBenchmark({
    content,
    gameMasterIds: options.gameMasterIds,
    paths: options.paths,
    provider: () => new RecordingProvider(requests),
    onAction: (result) => {
      actions.push({
        gameMasterId: result.gameMasterId,
        path: result.path,
        scenarioId: result.scenarioId,
        requests: requests.slice(mark),
      });
      mark = requests.length;
    },
  });
  return actions;
}

export interface RunEstimate {
  readonly profile: string;
  readonly model: string;
  readonly actions: number;
  readonly requests: number;
  readonly worstUsd: number;
  readonly expectedUsd: number;
  readonly expectedUsdPerAction: number;
  readonly worstUsdPerRequest: number;
  readonly byPath: Readonly<Record<string, { actions: number; expectedUsd: number }>>;
}

function tokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimateRun(
  profileId: string,
  provider: AnthropicGmProvider,
  profile: AnthropicProfile,
  actions: readonly RecordedAction[],
): RunEstimate {
  const pricing = provider.pricing;
  const cached = new Set<string>();
  let worstUsd = 0;
  let expectedUsd = 0;
  let requests = 0;
  let worstUsdPerRequest = 0;
  const byPath: Record<string, { actions: number; expectedUsd: number }> = {};
  for (const action of actions) {
    let actionUsd = 0;
    for (const request of action.requests) {
      requests += 1;
      const worst = provider.maxCostUsd(request);
      worstUsd += worst;
      worstUsdPerRequest = Math.max(worstUsdPerRequest, worst);
      const params = provider.params(request);
      const system = Array.isArray(params.system)
        ? params.system.map((block) => block.text).join('')
        : (params.system ?? '');
      const systemTokens = tokens(system);
      // The schema of a structured answer is counted as plain input (not cached): conservative.
      const rest =
        tokens(JSON.stringify(params.messages)) +
        tokens(JSON.stringify(params.output_config ?? {}));
      let usd = (rest * pricing.inputPerMTok) / 1e6;
      if (systemTokens < MIN_CACHE_TOKENS) usd += (systemTokens * pricing.inputPerMTok) / 1e6;
      else if (cached.has(system)) usd += (systemTokens * pricing.cacheReadPerMTok) / 1e6;
      else {
        cached.add(system);
        usd += (systemTokens * pricing.cacheWritePerMTok) / 1e6;
      }
      const output = Math.min(
        ASSUMED_OUTPUT_TOKENS[request.stage],
        profile.maxOutputTokens[request.stage],
      );
      usd += worstCaseUsd(0, output, pricing);
      actionUsd += usd;
    }
    expectedUsd += actionUsd;
    const row = (byPath[action.path] ??= { actions: 0, expectedUsd: 0 });
    row.actions += 1;
    row.expectedUsd += actionUsd;
  }
  return {
    profile: profileId,
    model: profile.model,
    actions: actions.length,
    requests,
    worstUsd,
    expectedUsd,
    expectedUsdPerAction: actions.length === 0 ? 0 : expectedUsd / actions.length,
    worstUsdPerRequest,
    byPath,
  };
}

export function formatEstimate(
  estimates: readonly RunEstimate[],
  run: { gameMasterIds: readonly string[]; paths: readonly ExecutionPath[]; scenarios: number },
): string {
  const lines = [
    `Estimated cost of a benchmark run: ${run.gameMasterIds.length} GMs x paths ${run.paths.join(', ')} x ` +
      `${run.scenarios} scenarios. No request was sent to make this estimate.`,
    '',
    '| Profile | Model | Actions | Requests | Expected USD | Expected per action | Worst case USD | Largest reservation |',
    '| ------- | ----- | ------- | -------- | ------------ | ------------------- | -------------- | ------------------- |',
  ];
  for (const e of estimates) {
    lines.push(
      `| ${e.profile} | ${e.model} | ${e.actions} | ${e.requests} | ${e.expectedUsd.toFixed(3)} | ` +
        `${e.expectedUsdPerAction.toFixed(5)} | ${e.worstUsd.toFixed(3)} | ${e.worstUsdPerRequest.toFixed(4)} |`,
    );
  }
  for (const e of estimates) {
    const paths = Object.entries(e.byPath)
      .map(([path, row]) => `${path} ${(row.expectedUsd / row.actions).toFixed(5)}`)
      .join(', ');
    lines.push(`${e.profile}: expected USD per action by path: ${paths}.`);
  }
  lines.push(
    '',
    'Expected assumes about 3.5 characters a token, cached system prompts after their first use, and ' +
      'typical answer lengths; worst case is the sum of the reservations, which real spend cannot exceed.',
  );
  return lines.join('\n');
}
