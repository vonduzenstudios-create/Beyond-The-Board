import { describe, expect, it } from 'vitest';
import { Playtest, ProviderError, SentenceGate, type NarrationStream } from '../src';
import { realContent } from './content';
import { ScriptedProvider } from './scripted';

const content = realContent();
const USAGE = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** A narration stream delivered in the given pieces, as a model would send them. */
const pieces =
  (...parts: string[]) =>
  (): NarrationStream => ({
    deltas: (async function* () {
      for (const part of parts) {
        yield part;
        await Promise.resolve();
      }
    })(),
    usage: Promise.resolve(USAGE),
  });

function persuaded(provider: ScriptedProvider) {
  const t = new Playtest({
    content,
    gameMasterId: 'seraphina',
    provider,
    config: { rollPath: 'A' },
  });
  const id = t.declare('I tell Tobin I honour Saint Varra and need his help.', 'persuade', [
    'warden',
  ]);
  return { t, id };
}

async function finish(t: Playtest, id: number): Promise<{ streamed: string; committed: string }> {
  await t.settle();
  t.rollManual(id, 15);
  await t.settle();
  const streamed = t.narration
    .filter((chunk) => chunk.adjudicationId === id)
    .map((chunk) => chunk.delta)
    .join('');
  return { streamed, committed: t.narrationFor(id) ?? '' };
}

describe('sentence-gated narration (chat, replay and speech see the same text)', () => {
  it('a clean stream is shown sentence by sentence and committed unchanged', async () => {
    const provider = new ScriptedProvider();
    provider.narrateOnce.push(
      pieces('The warden lowers his lan', 'tern. "Very well," he ', 'says. "Follow me."'),
    );
    const { t, id } = persuaded(provider);
    const { streamed, committed } = await finish(t, id);
    expect(committed).toBe('The warden lowers his lantern. "Very well," he says. "Follow me."');
    expect(streamed).toBe(committed);
    // No chunk ever carried half a sentence.
    const shown = t.narration.filter((c) => c.adjudicationId === id && c.delta.length > 0);
    expect(shown.map((c) => c.delta)).toEqual([
      'The warden lowers his lantern. ',
      '"Very well," he says. ',
      '"Follow me."',
    ]);
    const metric = t.metrics.find((m) => m.stage === 'narration');
    expect(metric?.firstShownMs).toBeDefined();
    expect(metric!.firstShownMs!).toBeGreaterThanOrEqual(metric!.firstTokenMs ?? 0);
  });

  it('a sentence that fails grounding is never shown; the summary follows what was shown', async () => {
    const provider = new ScriptedProvider();
    provider.narrateOnce.push(
      pieces('The warden nods slowly. ', 'The outcomes list is empty, so ', 'nothing happens.'),
    );
    const { t, id } = persuaded(provider);
    const { streamed, committed } = await finish(t, id);
    expect(streamed).toBe(committed);
    expect(committed.startsWith('The warden nods slowly. \n')).toBe(true);
    expect(committed).not.toMatch(/outcomes list/i);
    expect(committed).toMatch(/is now friendly\./);
    expect(t.metrics.map((m) => `${m.stage}:${m.outcome}`)).toContain('narration:ungrounded');
  });

  it('third-person talk about the GM is cut before it is read aloud', async () => {
    const provider = new ScriptedProvider();
    provider.narrateOnce.push(pieces('The Game Master considers your words. The warden smiles.'));
    const { t, id } = persuaded(provider);
    const { streamed, committed } = await finish(t, id);
    expect(streamed).toBe(committed);
    expect(committed).not.toMatch(/game master|smiles/i);
  });

  it('an interrupted stream shows only complete, checked sentences, then the summary', async () => {
    const provider = new ScriptedProvider();
    provider.narrateOnce.push(() => ({
      deltas: (async function* () {
        yield 'The warden listens. He begins to';
        await Promise.resolve();
        throw new ProviderError('connection lost', 'unknown');
      })(),
      usage: never(),
    }));
    const { t, id } = persuaded(provider);
    const { streamed, committed } = await finish(t, id);
    expect(streamed).toBe(committed);
    expect(committed).not.toMatch(/begins to/);
    expect(committed.startsWith('The warden listens. \n')).toBe(true);
  });
});

describe('SentenceGate', () => {
  it('keeps a handout reply whole when its last sentence fails grounding', () => {
    const check = (text: string) => (text.includes('secret') ? 'hidden' : undefined);
    const cut = new SentenceGate(check, true);
    expect(cut.push('Porter: "I can help. ')).toBe('');
    expect(cut.push('Here is a secret."')).toBe('');
    expect(cut.finish()).toBe('');
    expect(cut.problem).toBe('hidden');
    expect(cut.shown).toBe('');
    const ok = new SentenceGate(check, true);
    expect(ok.push('Porter: "I can help. ')).toBe('');
    expect(ok.push('Read this."')).toBe('');
    expect(ok.finish()).toBe('Porter: "I can help. Read this."');
  });
  it('holds partial sentences and stops after the first failure', () => {
    const gate = new SentenceGate((prose) => (/forbidden/.test(prose) ? 'no' : undefined));
    expect(gate.push('One. Tw')).toBe('One. ');
    expect(gate.push('o! Three')).toBe('Two! ');
    expect(gate.push(' is forbidden. Four. ')).toBe('');
    expect(gate.push('Five. ')).toBe('');
    expect(gate.finish()).toBe('');
    expect(gate.shown).toBe('One. Two! ');
    expect(gate.problem).toBe('no');
  });

  it('releases a final unterminated sentence and closing quotes with their sentence', () => {
    const gate = new SentenceGate(() => undefined);
    expect(gate.push('"Go." He')).toBe('"Go." ');
    expect(gate.push(' waits')).toBe('');
    expect(gate.finish()).toBe('He waits');
  });
});

describe('answers from committed state when nothing changed', () => {
  it('the summary says how things stand instead of a generic ruling notice', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(() =>
      Promise.resolve({
        output: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
        usage: USAGE,
      }),
    );
    provider.narrateOnce.push(() => ({
      deltas: (async function* () {
        yield '';
        await Promise.resolve();
        throw new ProviderError('connection lost', 'no');
      })(),
      usage: never(),
    }));
    const t = new Playtest({ content, gameMasterId: 'seraphina', provider });
    const id = t.declare('Is that iron door still shut?', 'improvise', ['iron-door']);
    await t.settle();
    const committed = t.narrationFor(id) ?? '';
    expect(committed).not.toMatch(/has ruled/i);
    expect(committed).toMatch(/is locked\. Nothing else changes\./);
  });
});
