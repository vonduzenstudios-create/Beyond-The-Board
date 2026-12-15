import { describe, expect, it } from 'vitest';
import { costUsd, memorySpendStore, SpendLedger, SpendLimitsSchema } from '../src';

const usage = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 };
const DAY = 24 * 60 * 60 * 1000;

function refusal(result: { ok: true } | { ok: false; reason: string }): string {
  return result.ok ? 'accepted' : result.reason;
}

function ledger(limits = {}, store = memorySpendStore(), start = Date.UTC(2026, 11, 15)) {
  let now = start;
  const spend = new SpendLedger(store, SpendLimitsSchema.parse(limits), 'session-1', () => now);
  return { spend, store, setNow: (t: number) => (now = t), now: () => now };
}

describe('AI spend ledger (ADR 0017)', () => {
  it('prices usage per million tokens', () => {
    expect(
      costUsd(usage, {
        inputPerMTok: 1,
        outputPerMTok: 5,
        cacheReadPerMTok: 0,
        cacheWritePerMTok: 0,
      }),
    ).toBeCloseTo(0.0035);
  });

  it('counts open reservations and unknown outcomes at their reserved amount', () => {
    const { spend } = ledger();
    const a = spend.reserve('a', 'model', 0.1);
    const b = spend.reserve('b', 'model', 0.2);
    if (!a.ok || !b.ok) throw new Error('refused');
    expect(spend.totals().openUsd).toBeCloseTo(0.3);
    spend.settle(a.id, 0.01, usage);
    spend.markUnknown(b.id);
    expect(spend.totals()).toMatchObject({ openUsd: 0, openRequests: 0 });
    expect(spend.totals().unknownUsd).toBeCloseTo(0.2);
    expect(spend.totals().sessionUsd).toBeCloseTo(0.21);
  });

  it('refuses requests past each limit', () => {
    const { spend } = ledger({ requestUsd: 0.5, sessionUsd: 1, concurrentRequests: 2 });
    expect(spend.reserve('big', 'model', 0.6)).toMatchObject({ ok: false });
    const a = spend.reserve('a', 'model', 0.4);
    const b = spend.reserve('b', 'model', 0.4);
    expect(refusal(spend.reserve('c', 'model', 0.1))).toMatch(/already running/);
    if (!a.ok || !b.ok) throw new Error('refused');
    spend.settle(a.id, 0.4, usage);
    spend.settle(b.id, 0.4, usage);
    expect(refusal(spend.reserve('d', 'model', 0.3))).toMatch(/session/);
  });

  it('limits requests per minute', () => {
    const { spend } = ledger({ requestsPerMinute: 2 });
    for (const key of ['a', 'b']) {
      const r = spend.reserve(key, 'model', 0);
      if (r.ok) spend.settle(r.id, 0, usage);
    }
    expect(spend.reserve('c', 'model', 0)).toMatchObject({ ok: false });
  });

  it('keeps daily and monthly totals apart and warns near a limit', () => {
    const { spend, setNow, now } = ledger({
      dailyUsd: 1,
      monthlyUsd: 10,
      sessionUsd: 100,
      requestUsd: 1,
    });
    const a = spend.reserve('a', 'model', 0.9);
    if (a.ok) spend.settle(a.id, 0.9, usage);
    expect(spend.warnings()).toEqual([expect.stringMatching(/daily/)]);
    setNow(now() + DAY);
    expect(spend.totals()).toMatchObject({ dayUsd: 0 });
    expect(spend.totals().monthUsd).toBeCloseTo(0.9);
  });

  it('after a restart, open reservations become unknown and are reported', () => {
    const { spend, store } = ledger();
    spend.reserve('adj:1:adjudication:1', 'model', 0.05);
    const restarted = new SpendLedger(store, SpendLimitsSchema.parse({}), 'session-1', () =>
      Date.now(),
    );
    expect(restarted.recover()).toEqual(['adj:1:adjudication:1']);
    expect(restarted.statusOf('adj:1:adjudication:1')).toBe('unknown');
    expect(restarted.totals().unknownUsd).toBeCloseTo(0.05);
  });

  it('tracks speech separately from language-model limits', () => {
    const { spend } = ledger({ sessionUsd: 0.1 });
    const tts = spend.reserve('tts', 'voice', 5, 'text-to-speech');
    expect(tts.ok).toBe(true);
    expect(spend.totals()).toMatchObject({ sessionUsd: 0, speechUsd: 5 });
  });
});
