import type Anthropic from '@anthropic-ai/sdk';
import type { ProviderRequest } from '@btb/gm';
import type { AnthropicGmProvider } from './anthropic-provider';

/**
 * A free check before a paid profile is offered (ADR 0021). For one real request per stage it
 * asks the API's token-counting endpoint, which costs nothing, to count the request exactly as it
 * would be sent. That proves the credential works and the request is accepted, and checks that
 * every reservation's input bound really covers the request. Any failure keeps the profile off.
 */
export interface PreflightLine {
  readonly stage: string;
  readonly inputTokens: number;
  readonly reservedInputTokens: number;
  readonly maxCostUsd: number;
}

export type PreflightResult =
  | { readonly ok: true; readonly lines: readonly PreflightLine[] }
  | { readonly ok: false; readonly problem: string; readonly lines: readonly PreflightLine[] };

export async function preflight(
  provider: AnthropicGmProvider,
  client: Anthropic,
  samples: readonly ProviderRequest[],
): Promise<PreflightResult> {
  const lines: PreflightLine[] = [];
  for (const request of samples) {
    const params = provider.params(request);
    let inputTokens: number;
    try {
      const counted = await client.messages.countTokens({
        model: params.model,
        ...(params.system !== undefined ? { system: params.system } : {}),
        messages: params.messages,
        ...(params.thinking ? { thinking: params.thinking } : {}),
        ...(params.output_config ? { output_config: params.output_config } : {}),
      });
      inputTokens = counted.input_tokens;
    } catch (error) {
      return {
        ok: false,
        problem: `the API refused a free token count (${request.stage}): ${
          error instanceof Error ? error.message : String(error)
        }`,
        lines,
      };
    }
    const reservedInputTokens = provider.maxInputTokens(request);
    lines.push({
      stage: request.stage,
      inputTokens,
      reservedInputTokens,
      maxCostUsd: provider.maxCostUsd(request),
    });
    if (inputTokens > reservedInputTokens) {
      return {
        ok: false,
        problem:
          `a ${request.stage} request counts ${inputTokens} input tokens, more than the ` +
          `${reservedInputTokens} its reservation allows; raise requestOverheadTokens`,
        lines,
      };
    }
  }
  return { ok: true, lines };
}
