import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { loadContent, type ContentBundle } from '@btb/content';
import { readContentFolder } from '@btb/tools/content-files';

/**
 * A stand-in for the Claude API: the SDK is given this `fetch`, so no request leaves the process
 * and no credential is used. Each call takes the next scripted reply.
 */
export type FakeReply =
  | {
      readonly kind: 'stream';
      readonly text: string;
      readonly stopReason?: string;
      readonly usage?: Partial<Record<'input' | 'output' | 'cacheRead' | 'cacheWrite', number>>;
      readonly chunks?: number;
    }
  | { readonly kind: 'count'; readonly inputTokens: number }
  | { readonly kind: 'error'; readonly status: number; readonly message: string };

export class FakeApi {
  readonly bodies: Record<string, unknown>[] = [];
  readonly urls: string[] = [];
  private readonly replies: FakeReply[] = [];

  reply(...replies: FakeReply[]): this {
    this.replies.push(...replies);
    return this;
  }

  readonly fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    this.urls.push(url);
    const body = typeof init?.body === 'string' ? init.body : '{}';
    this.bodies.push(JSON.parse(body) as Record<string, unknown>);
    const reply = this.replies.shift();
    if (!reply) return Promise.resolve(errorResponse(500, 'No scripted reply'));
    if (reply.kind === 'error') return Promise.resolve(errorResponse(reply.status, reply.message));
    if (reply.kind === 'count') {
      return Promise.resolve(
        new Response(JSON.stringify({ input_tokens: reply.inputTokens }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    return Promise.resolve(
      new Response(sse(reply), { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );
  };

  client(): Anthropic {
    return new Anthropic({ apiKey: 'test-key-not-real', maxRetries: 0, fetch: this.fetch });
  }
}

function errorResponse(status: number, message: string): Response {
  return new Response(
    JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }),
    { status, headers: { 'content-type': 'application/json' } },
  );
}

function sse(reply: Extract<FakeReply, { kind: 'stream' }>): string {
  const usage = reply.usage ?? {};
  const events: [string, unknown][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'test-model',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: {
            input_tokens: usage.input ?? 100,
            output_tokens: 1,
            cache_read_input_tokens: usage.cacheRead ?? 0,
            cache_creation_input_tokens: usage.cacheWrite ?? 0,
          },
        },
      },
    ],
    [
      'content_block_start',
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ],
  ];
  const chunks = Math.max(1, reply.chunks ?? 1);
  const size = Math.ceil(reply.text.length / chunks);
  for (let at = 0; at < reply.text.length; at += size) {
    events.push([
      'content_block_delta',
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: reply.text.slice(at, at + size) },
      },
    ]);
  }
  events.push(
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    [
      'message_delta',
      {
        type: 'message_delta',
        delta: { stop_reason: reply.stopReason ?? 'end_turn', stop_sequence: null },
        usage: { output_tokens: usage.output ?? 40 },
      },
    ],
    ['message_stop', { type: 'message_stop' }],
  );
  return events
    .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('');
}

let content: ContentBundle | undefined;
/** The real content (the playtest adventure and the five GMs). */
export function realContent(): ContentBundle {
  if (content) return content;
  const loaded = loadContent(readContentFolder(join(import.meta.dirname, '../../../../content')));
  if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
  content = loaded.bundle;
  return content;
}
