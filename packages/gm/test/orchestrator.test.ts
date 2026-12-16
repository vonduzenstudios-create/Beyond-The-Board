import { createWorld } from '@btb/session';
import { describe, expect, it } from 'vitest';
import {
  MockGmProvider,
  narrationContext,
  narrationSafe,
  interpretationContext,
  outcomeEvents,
  Playtest,
  ProviderError,
  type AdjudicationContext,
  type GmConfigInput,
  type GmProvider,
  type ProviderAnswer,
} from '../src';
import { realContent } from './content';
import { ScriptedProvider } from './scripted';

const content = realContent();

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
const garbage = (): Promise<ProviderAnswer> =>
  Promise.resolve({
    output: { kind: 'request_check', check: { dc: 99 } },
    usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  });

function table(
  provider: GmProvider,
  config?: GmConfigInput,
  extra: Partial<ConstructorParameters<typeof Playtest>[0]> = {},
) {
  return new Playtest({
    content,
    gameMasterId: 'seraphina',
    provider,
    ...(config ? { config } : {}),
    ...extra,
  });
}

const PERSUADE = 'I tell Tobin I honour Saint Varra and need his help.';

describe('execution paths', () => {
  it('path A makes three calls: adjudicate, interpret, narrate', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider, { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a1, 15);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'interpret', 'narrate']);
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
  });

  it('path B commits outcomes per result; the roll resolves it; one narration call', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider, { rollPath: 'B' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.check?.interpretation).toBe('committed');
    t.rollManual(a1, 2);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'narrate']);
    expect(t.state.creatures['warden']?.attitude).toBe('indifferent');
    // The roll is on the table once, as an engine entry; the narration says what it means.
    expect(t.state.transcript.filter((e) => e.item.kind === 'roll')).toEqual([
      expect.objectContaining({
        item: expect.objectContaining({ adjudicationId: a1, success: false }) as unknown,
      }),
    ]);
    expect(t.narrationFor(a1)).not.toMatch(/\d+ against DC|rolls /);
  });

  it('path C writes narration with the interpretation, used only because everything applied', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider, { rollPath: 'C' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a1, 15);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'interpretAndNarrate']);
  });

  it('path C falls back to a narration call when a consequence did not apply', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider, { rollPath: 'C' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    // The answer hands the key over twice; the second finds it already handed over.
    provider.interpretOnce.push(() =>
      Promise.resolve({
        output: {
          consequences: [
            { category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' },
            { category: 'custody', item: { kind: 'key', objectId: 'iron-door' }, to: 'hero' },
            { category: 'custody', item: { kind: 'key', objectId: 'iron-door' }, to: 'hero' },
          ],
          narration: 'Tobin tells you everything, twice.',
        },
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
      }),
    );
    t.rollManual(a1, 15);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'interpretAndNarrate', 'narrate']);
    expect(t.narrationFor(a1)).not.toContain('twice');
  });
});

describe('failures and retries', () => {
  it('S23: an invalid answer is retried as attempt 2', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(garbage);
    const t = table(provider);
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]).toMatchObject({
      status: 'awaiting-roll',
      attempt: 2,
    });
    expect(t.metrics.map((m) => m.outcome)).toEqual(['ok', 'invalid', 'ok']);
  });

  it('gives up after the attempt limit and tells the player', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(garbage, garbage, garbage);
    const t = table(provider, { maxAttemptsPerStage: 3 });
    const a1 = t.declare('I study the walls.', 'improvise');
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'declined' });
    // A technical failure is never blamed on the player's wording.
    expect(t.narrationFor(a1)).toMatch(/could not settle on a valid ruling/);
    expect(t.narrationFor(a1)).not.toMatch(/another way|rephrase/i);
    expect(t.state.attention).toBeNull();
  });

  it('asks once what the player wants from someone instead of giving up, changing nothing', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(garbage, garbage, garbage);
    const t = table(provider, { maxAttemptsPerStage: 3 });
    const before = JSON.stringify({ creatures: t.state.creatures, objects: t.state.objects });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    const record = t.state.adjudications[String(a1)]!;
    expect(record.status).toBe('clarifying');
    expect(record.clarification?.question).toMatch(
      /^The GM did not quite catch that\. What are you hoping .+ will say or do\?$/,
    );
    expect(provider.calls).toEqual(['adjudicate', 'adjudicate', 'adjudicate']);
    expect(JSON.stringify({ creatures: t.state.creatures, objects: t.state.objects })).toBe(before);
    // The answer gets the attempts the session still allows; failing again ends the action.
    provider.adjudicateOnce.push(garbage);
    t.answer(a1, 'To tell me about the crypt.');
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'declined' });
    expect(t.narrationFor(a1)).toMatch(/could not settle on a valid ruling/);
    expect(provider.calls).toHaveLength(4);
  });

  it('after the fallback question, the next attempt still sees what the engine refused', async () => {
    const provider = new ScriptedProvider();
    const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    // A well-formed check the engine refuses: its success lies outside its own bounds.
    const outOfBounds = (): Promise<ProviderAnswer> =>
      Promise.resolve({
        output: {
          kind: 'request_check',
          purpose: 'converse',
          check: {
            ability: 'charisma',
            skill: 'persuasion',
            dc: 13,
            successText: 'He relents.',
            failureText: 'He does not.',
            permitted: [],
            outcomes: {
              success: [{ category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' }],
              failure: [],
            },
          },
        },
        usage,
      });
    provider.adjudicateOnce.push(outOfBounds, outOfBounds, outOfBounds);
    const t = table(provider, { maxAttemptsPerStage: 3 });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.status).toBe('clarifying');
    let seen: readonly string[] = [];
    provider.adjudicateOnce.push((context) => {
      seen = context.retry?.problems ?? [];
      return Promise.resolve({
        output: { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
        usage,
      });
    });
    t.answer(a1, 'Just his help, please.');
    await t.settle();
    // No extra attempts: the session cap still holds (four adjudication calls, then narration).
    expect(provider.calls).toEqual([
      'adjudicate',
      'adjudicate',
      'adjudicate',
      'adjudicate',
      'narrate',
    ]);
    expect(seen.some((problem) => /outside "permitted"/.test(problem))).toBe(true);
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'no-roll' });
  });

  it('after the fallback question, a proposal already refused is still known as refused', async () => {
    const provider = new ScriptedProvider();
    const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const outOfBounds = (): Promise<ProviderAnswer> =>
      Promise.resolve({
        output: {
          kind: 'request_check',
          purpose: 'converse',
          check: {
            ability: 'charisma',
            skill: 'persuasion',
            dc: 13,
            successText: 'He relents.',
            failureText: 'He does not.',
            permitted: [],
            outcomes: {
              success: [{ category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' }],
              failure: [],
            },
          },
        },
        usage,
      });
    provider.adjudicateOnce.push(outOfBounds, outOfBounds, outOfBounds, outOfBounds);
    const t = table(provider, { maxAttemptsPerStage: 3 });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.answer(a1, 'Just his help, please.');
    await t.settle();
    expect(provider.calls).toHaveLength(4);
    expect(t.metrics.map((m) => m.outcome).at(-1)).toBe('repeated');
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'declined' });
  });

  it('a call that times out is abandoned; the late answer is still recorded and paid for', async () => {
    const provider = new ScriptedProvider();
    let lateAnswer: (answer: ProviderAnswer) => void = () => undefined;
    provider.adjudicateOnce.push(
      () =>
        new Promise<ProviderAnswer>((resolve) => {
          lateAnswer = resolve;
        }),
    );
    const t = table(provider, { stageTimeoutMs: 5_000 });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]).toMatchObject({
      status: 'awaiting-roll',
      attempt: 2,
    });
    expect(t.metrics.map((m) => m.outcome)).toEqual(['timeout', 'ok']);
    lateAnswer({
      output: { kind: 'decline', reason: 'Too late.' },
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    });
    await t.settle();
    expect(t.spendStore.entries().filter((e) => e.kind === 'settle')).toHaveLength(2);
    expect(t.state.adjudications[String(a1)]?.status).toBe('awaiting-roll');
  });

  it('S16: a failed narration still ends presentation with the summary; the outcome stands', async () => {
    const provider = new ScriptedProvider();
    provider.narrateOnce.push(() => ({
      deltas: (async function* () {
        yield 'Tobin begins to';
        await Promise.resolve();
        throw new ProviderError('connection lost', 'unknown');
      })(),
      usage: never(),
    }));
    const t = table(provider, { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a1, 15);
    await t.settle();
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
    // The committed summary: what the result means and what changed, built from engine facts.
    expect(t.narrationFor(a1)).toMatch(/^It goes as you hoped.* Old Tobin is now friendly\./);
    expect(t.state.attention).toBeNull();
    expect(t.spendStore.entries().some((e) => e.kind === 'unknown')).toBe(true);
  });

  it('refuses to call when a spending limit would be passed, and says so', async () => {
    const provider = new ScriptedProvider({
      inputPerMTok: 1000,
      outputPerMTok: 1000,
      cacheReadPerMTok: 0,
      cacheWritePerMTok: 0,
    });
    const t = table(provider);
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(provider.calls).toEqual([]);
    expect(t.narrationFor(a1)).toMatch(/per-request limit/);
    expect(t.state.attention).toBeNull();
  });
});

describe('recovery after a restart (ADR 0017)', () => {
  it('S21: a recorded response is submitted without calling the provider again', async () => {
    const first = new ScriptedProvider();
    const t = table(first);
    // Crash after the response is recorded, before the command is submitted.
    t.replaceGm({
      provider: first,
      wrapPort: (port) => ({
        ...port,
        submit: (command) => {
          if (command.type === 'CommitCheck') {
            t.orchestrator.stop();
            throw new Error('crash');
          }
          return port.submit(command);
        },
      }),
    });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.status).toBe('pending');
    const second = new ScriptedProvider();
    t.restartGm({ provider: second });
    await t.settle();
    expect(second.calls).toEqual([]);
    expect(t.state.adjudications[String(a1)]).toMatchObject({
      status: 'awaiting-roll',
      attempt: 1,
    });
  });

  it('S22: a reservation with no response is unknown, never resent; the action is declined', async () => {
    const first = new ScriptedProvider();
    first.adjudicateOnce.push(never);
    const t = table(first);
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.virtual.advance(1);
    expect(t.spend.statusOf(`adj:${a1}:adjudication:1`)).toBe('open');
    const second = new ScriptedProvider();
    t.restartGm({ provider: second });
    await t.settle();
    expect(second.calls).toEqual([]);
    expect(t.spend.statusOf(`adj:${a1}:adjudication:1`)).toBe('unknown');
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'declined' });
    expect(t.state.attention).toBeNull();
  });

  it('S22 after the roll: the committed default outcome applies and the summary is narrated', async () => {
    const first = new ScriptedProvider();
    const t = table(first, { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    first.interpretOnce.push(never);
    t.rollManual(a1, 15);
    await t.virtual.advance(1);
    const second = new ScriptedProvider();
    t.restartGm({ provider: second });
    await t.settle();
    expect(second.calls).toEqual(['narrate']);
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
    expect(t.state.attention).toBeNull();
  });
});

describe('conversation (live playtest, 2026-12-15)', () => {
  it('talking needs no dice, a greeting changes no attitude, and the NPC answers', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider);
    const hello = t.declare('Hello sir, good day to you. Can you help me?', 'talk', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(hello)]?.check ?? null).toBeNull();
    expect(t.state.creatures['warden']?.attitude).toBe('indifferent');
    expect(provider.calls).toEqual(['adjudicate', 'narrate']);
    expect(t.narrationFor(hello)).toMatch(/Old Tobin/);
  });

  it('the GM hears the conversation so far: who spoke, their words, and the answer', async () => {
    const provider = new ScriptedProvider();
    const t = table(provider);
    t.declare('I ask Tobin whether anyone else came looking for the reliquary.', 'talk', [
      'warden',
    ]);
    await t.settle();
    let seen: AdjudicationContext | undefined;
    const mock = new MockGmProvider();
    provider.adjudicateOnce.push((context) => {
      seen = context;
      return mock.adjudicate(context);
    });
    t.declare('My younger sister disappeared while searching for it.', 'search', []);
    await t.settle();
    expect(seen?.recent).toHaveLength(1);
    expect(seen?.recent[0]?.actor).toBe(seen?.actor.name);
    expect(seen?.recent[0]?.said).toBe(
      'I ask Tobin whether anyone else came looking for the reliquary.',
    );
    expect(seen?.recent[0]?.heard).toContain('Old Tobin');
  });
});

describe('model preconditions', () => {
  it('a present precondition naming a region of the scene means the scene, not a stale check', async () => {
    const provider = new ScriptedProvider();
    const mock = new MockGmProvider();
    provider.adjudicateOnce.push(async (context) => {
      const answer = await mock.adjudicate(context);
      const output = answer.output as { check: Record<string, unknown> };
      expect(context.scene.locationId).toBe('old-crypt');
      output.check['preconditions'] = [
        { kind: 'present', entityId: context.actor.id, locationId: 'entry-hall' },
      ];
      return answer;
    });
    const t = table(provider, { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    expect(JSON.stringify(t.state.adjudications[String(a1)]?.preconditions)).not.toContain(
      'entry-hall',
    );
    t.rollManual(a1, 15);
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.status).not.toBe('stale');
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
  });
});

describe('secrets stay out of narration', () => {
  it('the narration context carries no GM notes or undiscovered secrets', async () => {
    const t = table(new MockGmProvider(), { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a1, 1);
    await t.settle();
    const world = createWorld(content, 'proving-grounds');
    const record = t.state.adjudications[String(a1)]!;
    const narration = JSON.stringify(
      narrationContext(world, t.state, record, outcomeEvents(t.session.getEventLog(), a1)),
    );
    expect(narration).not.toMatch(/Marrow|grave robber|clean wall|DC 1[0-9]/);
  });

  it('the path C context keeps only secrets at stake and drops every GM note', async () => {
    const t = table(new MockGmProvider(), { rollPath: 'A' });
    const a1 = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a1, 15);
    const world = createWorld(content, 'proving-grounds');
    const { context } = interpretationContext(
      world,
      t.state,
      t.state.adjudications[String(a1)]!,
      1,
      'C',
    );
    const safe = JSON.stringify(narrationSafe(context));
    expect(safe).not.toMatch(/Marrow|grave robber|gmNotes|keyHolders|carriesKeyTo/);
    expect(JSON.stringify(context)).toMatch(/Marrow/);
  });
});
