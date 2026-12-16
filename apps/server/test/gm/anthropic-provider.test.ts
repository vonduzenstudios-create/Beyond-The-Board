import {
  mockAdjudicate,
  Playtest,
  type AdjudicationContext,
  type InterpretationContext,
  type NarrationContext,
  type ProviderRequest,
} from '@btb/gm';
import { beforeAll, describe, expect, it } from 'vitest';
import { AnthropicGmProvider, parseJsonAnswer } from '../../src/gm/anthropic-provider';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, type AnthropicProfile } from '../../src/gm/config';
import { preflight } from '../../src/gm/preflight';
import { rulingPrompt, STAGE_INSTRUCTIONS } from '../../src/gm/prompts';
import { sampleRequests } from '../../src/gm/samples';
import { FakeApi, realContent } from './fake-api';

/** Everything here runs against FakeApi: no network, no credentials, no cost. */
const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
const config = loaded.config;
const haiku = config.profiles.haiku as AnthropicProfile;
const sonnet = config.profiles.sonnet as AnthropicProfile;

let samples: ProviderRequest[];
beforeAll(async () => {
  samples = await sampleRequests(realContent());
});

function sample(stage: ProviderRequest['stage']): ProviderRequest {
  const found = samples.find((r) => r.stage === stage);
  if (!found) throw new Error(`No ${stage} sample`);
  return found;
}
const adjudication = () => sample('adjudication').context as AdjudicationContext;
const interpretation = () => sample('interpretation').context as InterpretationContext;
const narration = () => sample('narration').context as NarrationContext;

function provider(api: FakeApi, profile = haiku): AnthropicGmProvider {
  let t = 0;
  return new AnthropicGmProvider({ profile, client: api.client(), now: () => (t += 10) });
}

describe('Anthropic GM provider', () => {
  it('has no real credential in tests', () => {
    expect(process.env.ANTHROPIC_API_KEY ?? '').toBe('');
  });

  it('records a sample request for every stage', () => {
    expect(samples.map((r) => r.stage).sort()).toEqual(
      ['adjudication', 'interpret-and-narrate', 'interpretation', 'narration'].sort(),
    );
  });

  it('builds cached, streamed, structured requests from configuration', async () => {
    const api = new FakeApi();
    const context = adjudication();
    const decision = mockAdjudicate(context);
    api.reply({ kind: 'stream', text: JSON.stringify({ decision }), chunks: 3 });
    await provider(api, { ...haiku, structuredOutput: true }).adjudicate(context);
    const body = api.bodies[0]!;
    expect(api.urls[0]).toMatch(/\/v1\/messages$/);
    expect(body).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: haiku.maxOutputTokens.adjudication,
      stream: true,
      thinking: { type: 'disabled' },
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    const system = body.system as { text: string; cache_control?: unknown }[];
    expect(system).toHaveLength(2);
    for (const block of system)
      expect(block.cache_control).toEqual({ type: 'ephemeral', ttl: '5m' });
    // The persona block never carries whether the objective is complete, nor any id the turn
    // repeats; the turn is the only part that changes between actions.
    expect(JSON.stringify(body.messages)).toContain('current action');
  });

  it('caches declared objectives with the persona and sends what is true now with the turn', () => {
    const parts = rulingPrompt('adjudication', adjudication());
    const persona = JSON.parse(parts.persona) as { adventure: Record<string, unknown> };
    const turn = JSON.parse(parts.turn) as Record<string, unknown>;
    expect(Object.keys(persona.adventure)).toEqual(
      expect.arrayContaining(['objectives', 'state', 'endings']),
    );
    expect(persona.adventure).not.toHaveProperty('progress');
    expect(turn['progress']).toEqual({ objectivesCompleted: [], state: {}, endingId: null });
  });

  it('uses between_tools for Sonnet 5.5, which refuses disabled thinking', () => {
    const params = provider(new FakeApi(), sonnet).params(sample('narration'));
    expect(params.thinking).toEqual({ type: 'between_tools' });
    expect(params.model).toBe('claude-sonnet-5-5');
  });

  it('reports usage, time to first token and the stop reason', async () => {
    const api = new FakeApi();
    const context = adjudication();
    const decision = mockAdjudicate(context);
    api.reply({
      kind: 'stream',
      text: JSON.stringify({ decision }),
      usage: { input: 300, output: 120, cacheRead: 2000, cacheWrite: 0 },
    });
    const answer = await provider(api).adjudicate(context);
    expect(answer.output).toEqual(JSON.parse(JSON.stringify(decision)));
    expect(answer.usage).toEqual({
      inputTokens: 300,
      outputTokens: 120,
      cacheReadTokens: 2000,
      cacheWriteTokens: 0,
    });
    expect(answer.firstTokenMs).toBeGreaterThan(0);
    expect(answer.stopReason).toBe('end_turn');
  });

  it('streams narration text as it arrives', async () => {
    const api = new FakeApi();
    api.reply({ kind: 'stream', text: 'The warden squints at you, then nods.', chunks: 4 });
    const stream = provider(api).narrate(narration());
    const parts: string[] = [];
    for await (const delta of stream.deltas) parts.push(delta);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('')).toBe('The warden squints at you, then nods.');
    expect((await stream.usage).outputTokens).toBe(40);
    expect(await stream.stopReason).toBe('end_turn');
    expect(api.bodies[0]).not.toHaveProperty('output_config.format');
  });

  it('turns a refusal into an answer the orchestrator rejects', async () => {
    const api = new FakeApi();
    api.reply({ kind: 'stream', text: '', stopReason: 'refusal' });
    const answer = await provider(api).interpret(interpretation());
    expect(answer.output).toEqual({ refused: true });
    expect(answer.stopReason).toBe('refusal');
  });

  it('treats a server error or overload as a possibly billed outcome', async () => {
    for (const status of [500, 529]) {
      const api = new FakeApi();
      api.reply({ kind: 'error', status, message: 'Overloaded' });
      await expect(provider(api).interpret(interpretation())).rejects.toMatchObject({
        billed: 'unknown',
      });
    }
  });

  it('treats a request the API refused before any work as unbilled', async () => {
    for (const status of [400, 401, 403, 404, 413, 422, 429]) {
      const api = new FakeApi();
      api.reply({ kind: 'error', status, message: 'Refused' });
      await expect(provider(api).interpret(interpretation())).rejects.toMatchObject({
        billed: 'no',
      });
    }
  });

  it('ships with adjudication as prompted JSON: its schema is too large for the API grammar', () => {
    for (const profile of [haiku, sonnet]) {
      expect(provider(new FakeApi(), profile).params(sample('adjudication'))).not.toHaveProperty(
        'output_config.format',
      );
    }
  });

  it('turns structured outputs off per stage', () => {
    const profile = {
      ...haiku,
      structuredOutput: {
        adjudication: false,
        interpretation: true,
        'interpret-and-narrate': true,
      },
    };
    const p = provider(new FakeApi(), profile);
    for (const request of samples) {
      if (request.stage === 'narration') continue;
      const params = p.params(request);
      expect(params.output_config?.format !== undefined).toBe(request.stage !== 'adjudication');
    }
  });

  it('falls back to a schema in the prompt when the API refuses the output schema', async () => {
    const api = new FakeApi();
    const p = provider(api);
    const context = interpretation();
    api.reply({ kind: 'error', status: 400, message: 'Schema is too complex' });
    await expect(p.interpret(context)).rejects.toThrow(/Schema is too complex/);
    api.reply({ kind: 'stream', text: '```json\n{"consequences": []}\n```' });
    const answer = await p.interpret(context);
    expect(answer.output).toEqual({ consequences: [] });
    const retried = api.bodies[1]!;
    expect(retried).not.toHaveProperty('output_config.format');
    expect((retried.system as { text: string }[])[0]!.text).toContain('JSON Schema');
  });

  it('reserves more than any request can cost', () => {
    for (const profile of [haiku, sonnet]) {
      const p = provider(new FakeApi(), profile);
      for (const request of samples) {
        const params = p.params(request);
        const bytes = Buffer.byteLength(JSON.stringify(params), 'utf8');
        expect(p.maxInputTokens(request)).toBeGreaterThanOrEqual(
          bytes + profile.requestOverheadTokens,
        );
        // Every input token at the dearest rate, and every allowed output token.
        const pricing = p.pricing;
        const dearest = Math.max(
          pricing.inputPerMTok,
          pricing.cacheWritePerMTok,
          pricing.cacheReadPerMTok,
        );
        const floor = (bytes * dearest + params.max_tokens * pricing.outputPerMTok) / 1e6;
        expect(p.maxCostUsd(request)).toBeGreaterThanOrEqual(floor);
        expect(p.maxCostUsd(request)).toBeLessThanOrEqual(config.limits.requestUsd);
      }
    }
  });

  it('tells every GM that conversation needs no dice and the label is only a hint', () => {
    const p = provider(new FakeApi());
    const adjudicationSystem = JSON.stringify(p.params(sample('adjudication')).system);
    expect(adjudicationSystem).toMatch(/intent\.type\\" is only a label/);
    expect(adjudicationSystem).toMatch(/Most conversation needs no dice/);
    expect(adjudicationSystem).toMatch(/never by themselves make an NPC friendly/);
    const narrationSystem = JSON.stringify(p.params(sample('narration')).system);
    expect(narrationSystem).toMatch(/give its reply as direct speech/);
    // Nothing in the instructions names this adventure's people or places.
    for (const system of [adjudicationSystem, narrationSystem]) {
      const instructions = system.split('"text":')[1] ?? '';
      expect(instructions).not.toMatch(/Tobin|warden|crypt|reliquary/i);
    }
  });

  it('parses JSON answers wrapped in prose or fences', () => {
    expect(parseJsonAnswer('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonAnswer('Here you go:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonAnswer('no json')).toBeUndefined();
  });

  // Post-R4b live regression: answers shaped as a model actually wrote them.
  it('finds the answer object among prose, braces in strings and a second object', () => {
    const decision = { kind: 'decline', reason: 'The lid {sealed} will not move.' };
    expect(parseJsonAnswer(`Thinking it over.\n${JSON.stringify(decision)}\nDone.`)).toEqual(
      decision,
    );
    expect(parseJsonAnswer(`${JSON.stringify({ decision })}\n{"note":"extra"}`)).toEqual({
      decision,
    });
    expect(parseJsonAnswer('{"kind": "decline", "reason": "cut off')).toBeUndefined();
  });

  it('keeps the text of an answer it cannot read, for diagnostics', async () => {
    const api = new FakeApi();
    api.reply({
      kind: 'stream',
      text: 'I would rule that {"kind": "request_check", "check": {',
      stopReason: 'max_tokens',
    });
    const answer = await provider(api).adjudicate(adjudication());
    expect(answer.output).toBeUndefined();
    expect(answer.rawText).toContain('"request_check"');
    expect(answer.stopReason).toBe('max_tokens');
  });

  it('tells the GM that purpose is the aim, not the delivery, and to omit unused fields', () => {
    const p = provider(new FakeApi());
    const system = JSON.stringify(p.params(sample('adjudication')).system);
    expect(system).toMatch(/It is the aim, not the delivery/);
    expect(system).toMatch(/A request to do something is not a request for an item/);
    expect(system).toMatch(/reachableBy/);
    expect(system).toMatch(/NPCs stay where they are/);
    expect(system).toMatch(/never write null for it/);
  });

  // Prompt simplification (owner, 2026-12-16): constrain consequences, encourage improvisation.
  it('gives the GM room to improvise and keeps the engine reminders that save retries', () => {
    const adjudication = STAGE_INSTRUCTIONS.adjudication;
    expect(adjudication).toMatch(
      /the engine constrains consequences; you improvise everything else/,
    );
    for (const freedom of [
      'refuse',
      'bargain',
      'counteroffer',
      'ask questions back',
      'carry on the conversation',
    ]) {
      expect(adjudication).toContain(freedom);
    }
    // Short reminders of what the engine enforces, so rulings are not rejected needlessly.
    expect(adjudication).toMatch(/items change hands only under "acquire", "give" or "force"/);
    expect(adjudication).toMatch(/talk, questions and searches change nothing physical/);
    expect(adjudication).toMatch(/cite it by id/);
    expect(adjudication).toMatch(/Courtesy is expected, not rewarded/);
    expect(STAGE_INSTRUCTIONS.narration).toMatch(/It may agree, refuse, bargain, ask back/);
    // No gift-giving example that invites unrequested handovers.
    expect(adjudication).not.toMatch(/offers one thing per ruling \(a key/);
    // Sizes measured 2026-12-16 before simplification: 20,708 / 12,180 / 13,889 / 5,475 characters.
    expect(adjudication.length).toBeLessThan(16_000);
    expect(STAGE_INSTRUCTIONS.interpretation.length).toBeLessThan(10_000);
    expect(STAGE_INSTRUCTIONS['interpret-and-narrate'].length).toBeLessThan(11_500);
    expect(STAGE_INSTRUCTIONS.narration.length).toBeLessThan(4_800);
  });
});

describe('recovery from a refused request (live Haiku, 2026-12-15)', () => {
  it('a grammar-too-large 400 costs nothing, and the same action is tried again as prompted JSON', async () => {
    const api = new FakeApi();
    const decision = mockAdjudicate(adjudication());
    api.reply(
      {
        kind: 'error',
        status: 400,
        message: 'The compiled grammar is too large, which would cause performance issues.',
      },
      { kind: 'stream', text: JSON.stringify({ decision }) },
    );
    const t = new Playtest({
      content: realContent(),
      gameMasterId: 'magnus',
      provider: provider(api, { ...haiku, structuredOutput: true }),
      config: { rollPath: 'A' },
    });
    const id = t.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    t.orchestrator.stop();
    expect(api.bodies).toHaveLength(2);
    expect(api.bodies[0]).toHaveProperty('output_config.format');
    expect(api.bodies[1]).not.toHaveProperty('output_config.format');
    expect(t.state.adjudications[String(id)]).toMatchObject({
      status: 'awaiting-roll',
      text: 'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
    });
    // The refused request was released, not held as a possibly billed outcome.
    const statuses = t.spendStore.entries().map((entry) => entry.kind);
    expect(statuses).toContain('release');
    expect(statuses).not.toContain('unknown');
    // The refusal is still reported, for the server log.
    expect(t.errors).toEqual([expect.objectContaining({ billed: 'no' })]);
  });
});

describe('free preflight', () => {
  it('passes when the API counts no more tokens than are reserved', async () => {
    const api = new FakeApi();
    for (const _ of samples) api.reply({ kind: 'count', inputTokens: 1000 });
    const result = await preflight(provider(api), api.client(), samples);
    expect(result.ok).toBe(true);
    expect(api.urls.every((url) => url.endsWith('/v1/messages/count_tokens'))).toBe(true);
    expect(api.bodies[0]).toHaveProperty('system');
    expect(api.bodies[0]).not.toHaveProperty('max_tokens');
  });

  it('fails closed when a request counts more tokens than its reservation', async () => {
    const api = new FakeApi();
    for (const _ of samples) api.reply({ kind: 'count', inputTokens: 10_000_000 });
    const result = await preflight(provider(api), api.client(), samples);
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.problem).toMatch(/raise requestOverheadTokens/);
  });

  it('fails closed when the credential is refused', async () => {
    const api = new FakeApi();
    api.reply({ kind: 'error', status: 401, message: 'invalid x-api-key' });
    const result = await preflight(provider(api), api.client(), samples);
    expect(result).toMatchObject({ ok: false });
  });
});
