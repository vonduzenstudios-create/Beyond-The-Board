import Anthropic from '@anthropic-ai/sdk';
import {
  maxTokensOf,
  ProviderError,
  worstCaseUsd,
  type AdjudicationContext,
  type GmProvider,
  type InterpretationContext,
  type ModelPricing,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
  type ProviderRequest,
  type ProviderUsage,
} from '@btb/gm';
import { modelPricing, priceRef, type AnthropicProfile } from './config';
import { OUTPUT_SCHEMAS, unwrap, type StructuredStage } from './output-schema';
import { formatInstructions, narrationPrompt, rulingPrompt, type PromptParts } from './prompts';

/**
 * The Anthropic provider (ADR 0021). Server only: it holds the credential, and the client never
 * imports it (dependency-cruiser). Every call streams, so time to first token is measured for
 * structured answers as well as narration. The SDK's own retries are off: one call is one
 * reservation, and the orchestrator decides whether to try again (ADR 0017 section 6).
 */

type Params = Anthropic.MessageCreateParamsNonStreaming;

export interface AnthropicProviderOptions {
  readonly profile: AnthropicProfile;
  /** Built by the server with `maxRetries: 0`; tests pass one with a fake `fetch`. */
  readonly client: Anthropic;
  /** Monotonic milliseconds, for timings. */
  readonly now?: () => number;
  readonly log?: (message: string) => void;
}

function usageOf(usage: Anthropic.Usage): ProviderUsage {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
  };
}

/** Text of a message's text blocks. */
function textOf(message: Anthropic.Message): string {
  return message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

/**
 * The JSON objects a text holds at its top level, in order: balanced braces, outside strings.
 * Prose, code fences and a second object around the answer do not hide it.
 */
function jsonObjectsIn(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"' && depth > 0) inString = true;
    else if (char === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (char === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) found.push(text.slice(start, i + 1));
    }
  }
  return found;
}

/**
 * Parses a JSON answer; tolerates code fences, stray prose and a second object around the answer
 * (the first object that parses is the answer). `undefined` when there is none: the caller
 * records the raw text as a diagnostic.
 */
export function parseJsonAnswer(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    for (const candidate of jsonObjectsIn(trimmed)) {
      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        // try the next one
      }
    }
    return undefined;
  }
}

/**
 * HTTP statuses where the API refused the request before any model work: invalid request,
 * authentication, permission, not found, too large, rate limited. Nothing is generated, so
 * nothing is billed, and the orchestrator may try again.
 */
const REFUSED_BEFORE_WORK = new Set([400, 401, 403, 404, 413, 422, 429]);

/**
 * Every other failure after the request may have left is possibly billed (ADR 0017 section 6):
 * a server error, an overload, a timeout or a dropped connection mid-stream.
 */
function providerError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const status: unknown = error instanceof Anthropic.APIError ? error.status : undefined;
  if (typeof status === 'number' && REFUSED_BEFORE_WORK.has(status)) {
    return new ProviderError(`Anthropic API ${status}: ${(error as Error).message}`, 'no');
  }
  const message =
    error instanceof Anthropic.APIError
      ? `Anthropic API ${error.status ?? 'error'}: ${error.message}`
      : error instanceof Error
        ? error.message
        : String(error);
  return new ProviderError(message, 'unknown');
}

export class AnthropicGmProvider implements GmProvider {
  readonly model: string;
  readonly pricing: ModelPricing;
  readonly priceRef: string;
  private readonly profile: AnthropicProfile;
  private readonly client: Anthropic;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  /** Per stage: whether answers use structured outputs (turned off if the API refuses them). */
  private readonly structured: Record<StructuredStage, boolean>;

  constructor(options: AnthropicProviderOptions) {
    this.profile = options.profile;
    this.model = options.profile.model;
    this.pricing = modelPricing(options.profile);
    this.priceRef = priceRef(options.profile);
    this.client = options.client;
    this.now = options.now ?? (() => performance.now());
    this.log = options.log ?? (() => undefined);
    const on = options.profile.structuredOutput;
    this.structured =
      typeof on === 'boolean'
        ? { adjudication: on, interpretation: on, 'interpret-and-narrate': on }
        : { ...on };
  }

  /** The request exactly as it is sent (without the stream flag). */
  params(request: ProviderRequest): Params {
    const stage = request.stage;
    const parts: PromptParts =
      request.stage === 'narration'
        ? narrationPrompt(request.context)
        : rulingPrompt(request.stage, request.context);
    const structured = stage !== 'narration' && this.structured[stage];
    const cache: Anthropic.CacheControlEphemeral = {
      type: 'ephemeral',
      ttl: this.profile.cacheTtl,
    };
    const instructions =
      stage !== 'narration' && !structured
        ? `${parts.instructions}\n\n${formatInstructions(OUTPUT_SCHEMAS[stage])}`
        : parts.instructions;
    return {
      model: this.profile.model,
      max_tokens: this.profile.maxOutputTokens[stage],
      system: [
        { type: 'text', text: instructions, cache_control: cache },
        {
          type: 'text',
          text: `Game Master persona, campaign settings and adventure:\n${parts.persona}`,
          cache_control: cache,
        },
      ],
      messages: [{ role: 'user', content: `The current action, as JSON:\n${parts.turn}` }],
      thinking: { type: this.profile.thinking },
      output_config: {
        effort: this.profile.effort,
        ...(structured
          ? { format: { type: 'json_schema' as const, schema: OUTPUT_SCHEMAS[stage] } }
          : {}),
      },
    };
  }

  /**
   * An upper bound on the request's cost: every byte of the request body as a token (no
   * tokenizer makes more tokens than bytes), plus what the API adds, all priced as cache writes
   * (the dearest input), plus `max_tokens` at the output price. The free preflight checks the
   * bound against the API's own token count.
   */
  maxInputTokens(request: ProviderRequest): number {
    return maxTokensOf(JSON.stringify(this.params(request))) + this.profile.requestOverheadTokens;
  }

  maxCostUsd(request: ProviderRequest): number {
    const params = this.params(request);
    return worstCaseUsd(this.maxInputTokens(request), params.max_tokens, this.pricing);
  }

  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    return this.structuredCall({ stage: 'adjudication', context });
  }

  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    return this.structuredCall({ stage: 'interpretation', context });
  }

  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    return this.structuredCall({ stage: 'interpret-and-narrate', context });
  }

  private async structuredCall(
    request: Extract<ProviderRequest, { stage: StructuredStage }>,
  ): Promise<ProviderAnswer> {
    const stage = request.stage;
    const params = this.params(request);
    const structured = params.output_config?.format !== undefined;
    const started = this.now();
    let firstTokenMs: number | undefined;
    let message: Anthropic.Message;
    try {
      const stream = this.client.messages.stream(params);
      for await (const event of stream) {
        if (firstTokenMs === undefined && event.type === 'content_block_delta') {
          firstTokenMs = this.now() - started;
        }
      }
      message = await stream.finalMessage();
    } catch (error) {
      if (structured && error instanceof Anthropic.BadRequestError) {
        // The API refused the request as built; the likeliest cause is the output schema. Later
        // attempts put the schema in the prompt instead and validate the answer afterwards.
        this.structured[stage] = false;
        this.log(`Structured outputs refused for ${stage}; using prompted JSON: ${error.message}`);
      }
      throw providerError(error);
    }
    const text = textOf(message);
    const output =
      message.stop_reason === 'refusal'
        ? { refused: message.stop_details?.category ?? true }
        : unwrap(stage, parseJsonAnswer(text));
    return {
      output,
      // Kept only when no answer could be read, for the server's diagnostics (never credentials).
      ...(output === undefined ? { rawText: text.slice(0, 8000) } : {}),
      usage: usageOf(message.usage),
      ...(firstTokenMs !== undefined ? { firstTokenMs } : {}),
      ...(message.stop_reason ? { stopReason: message.stop_reason } : {}),
    };
  }

  narrate(context: NarrationContext): NarrationStream {
    const stream = this.client.messages.stream(this.params({ stage: 'narration', context }));
    const final = stream.finalMessage();
    // The orchestrator awaits these only after reading the deltas; never leave them unhandled.
    final.catch(() => undefined);
    const usage = final.then(
      (message) => usageOf(message.usage),
      (error: unknown) => {
        throw providerError(error);
      },
    );
    usage.catch(() => undefined);
    const stopReason = final.then(
      (message) => message.stop_reason ?? undefined,
      () => undefined,
    );
    async function* deltas(): AsyncGenerator<string> {
      let finished = false;
      try {
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            yield event.delta.text;
          }
        }
        finished = true;
      } catch (error) {
        throw providerError(error);
      } finally {
        // Abandoned early (a stage timeout): stop the request; its cost stays reserved.
        if (!finished) stream.abort();
      }
    }
    return { deltas: deltas(), usage, stopReason };
  }
}

/** The SDK client the server uses: no automatic retries, a timeout longer than any stage. */
export function createAnthropicClient(apiKey?: string): Anthropic {
  return new Anthropic({
    maxRetries: 0,
    timeout: 120_000,
    ...(apiKey ? { apiKey } : {}),
  });
}
