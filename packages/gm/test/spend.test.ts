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

  describe('a playtest round budget (task #71)', () => {
    const SINCE = Date.UTC(2026, 11, 31, 22, 0);
    const ROUND = {
      // Generous ordinary limits, so only the round can refuse.
      monthlyUsd: 50,
      dailyUsd: 50,
      sessionUsd: 50,
      requestUsd: 1,
      round: { usd: 1, since: new Date(SINCE).toISOString(), models: ['haiku'] },
    };

    it('counts everything since the round began, across sessions, restarts, days and months', () => {
      const store = memorySpendStore();
      // Spent before the round, when no round was configured: not part of it.
      const before = ledger({ ...ROUND, round: undefined }, store, SINCE - DAY);
      const old = before.spend.reserve('old', 'haiku', 0.2);
      if (!old.ok) throw new Error('refused');
      before.spend.settle(old.id, 0.2, usage);

      const first = ledger(ROUND, store, SINCE + 1000);
      const a = first.spend.reserve('a', 'haiku', 0.25);
      if (!a.ok) throw new Error('refused');
      first.spend.settle(a.id, 0.25, usage);
      // A new game, then a retry of the same request: each reservation counts.
      first.spend.startSession('session-2');
      const b = first.spend.reserve('b', 'haiku', 0.2);
      const retry = first.spend.reserve('b', 'haiku', 0.2);
      if (!b.ok || !retry.ok) throw new Error('refused');
      first.spend.release(b.id);
      first.spend.settle(retry.id, 0.2, usage);
      // Open when the server stopped: counted in full after the restart.
      const c = first.spend.reserve('c', 'haiku', 0.25);
      expect(c.ok).toBe(true);
      expect(first.spend.totals().roundUsd).toBeCloseTo(0.7);

      // Restarted after midnight on New Year's Eve, in a new month and a new session.
      const later = SINCE + DAY;
      const restarted = new SpendLedger(
        store,
        SpendLimitsSchema.parse(ROUND),
        'session-3',
        () => later,
      );
      restarted.recover();
      const totals = restarted.totals();
      expect(totals.monthUsd).toBe(0);
      expect(totals.dayUsd).toBe(0);
      expect(totals.sessionUsd).toBe(0);
      expect(totals.roundUsd).toBeCloseTo(0.7);
      // The worst case must fit what is left of 1.00: 0.31 does not, 0.30 does, then nothing more.
      expect(refusal(restarted.reserve('d', 'haiku', 0.31))).toBe(
        "The playtest round's AI budget has been reached.",
      );
      const d = restarted.reserve('d', 'haiku', 0.3);
      expect(d.ok).toBe(true);
      expect(refusal(restarted.reserve('e', 'haiku', 0.01))).toBe(
        "The playtest round's AI budget has been reached.",
      );
      expect(restarted.warnings()).toContain('AI spend is at 100% of the playtest round limit.');
    });

    it('refuses paid requests before the round starts, also with the clock set back', () => {
      const small = { ...ROUND, round: { ...ROUND.round, usd: 0.25 } };
      const { spend, setNow } = ledger(small, memorySpendStore(), SINCE - 1000);
      // One second early: two reservations that would both settle outside the round.
      expect(refusal(spend.reserve('a', 'haiku', 0.2))).toBe('The playtest round has not started.');
      expect(refusal(spend.reserve('b', 'haiku', 0.2))).toBe('The playtest round has not started.');
      // At the exact start the first counts, and the second no longer fits.
      setNow(SINCE);
      const a = spend.reserve('a', 'haiku', 0.2);
      if (!a.ok) throw new Error('refused');
      spend.settle(a.id, 0.2, usage);
      expect(spend.totals().roundUsd).toBeCloseTo(0.2);
      expect(refusal(spend.reserve('b', 'haiku', 0.2))).toBe(
        "The playtest round's AI budget has been reached.",
      );
      // The clock set back before the start: refused, not counted outside the round.
      setNow(SINCE - 60_000);
      expect(refusal(spend.reserve('c', 'haiku', 0.01))).toBe(
        'The playtest round has not started.',
      );
      expect(spend.totals().roundUsd).toBeCloseTo(0.2);
    });

    it('fails closed on a start or clock time it cannot read', () => {
      const broken = {
        ...SpendLimitsSchema.parse(ROUND),
        round: { usd: 1, since: 'not a time', models: ['haiku'] },
      };
      const spend = new SpendLedger(memorySpendStore(), broken, 'session-1', () => SINCE);
      expect(refusal(spend.reserve('a', 'haiku', 0.01))).toBe(
        "The playtest round's start time cannot be read.",
      );
      const lost = new SpendLedger(
        memorySpendStore(),
        SpendLimitsSchema.parse(ROUND),
        'session-1',
        () => Number.NaN,
      );
      expect(refusal(lost.reserve('a', 'haiku', 0.01))).toBe(
        "The playtest round's start time cannot be read.",
      );
    });

    it('leaves out spend recorded before the round, with no round configured then', () => {
      const store = memorySpendStore();
      // Earlier play, under the ordinary limits only.
      const earlier = ledger({ monthlyUsd: 50, dailyUsd: 50, sessionUsd: 50 }, store, SINCE - 1000);
      const old = earlier.spend.reserve('old', 'sonnet', 0.2);
      if (!old.ok) throw new Error('refused');
      earlier.spend.settle(old.id, 0.2, usage);
      const round = ledger(ROUND, store, SINCE);
      expect(round.spend.totals().monthUsd).toBeCloseTo(0.2);
      expect(round.spend.totals().roundUsd).toBe(0);
      expect(round.spend.reserve('a', 'haiku', 1).ok).toBe(true);
    });

    it('lets a request that cannot cost anything through, uncounted', () => {
      const { spend } = ledger(ROUND, memorySpendStore(), SINCE - DAY);
      // The free mock: worst case 0, any time, any model name.
      const free = spend.reserve('free', 'mock', 0);
      expect(free.ok).toBe(true);
      expect(spend.totals().roundUsd).toBe(0);
      expect(refusal(spend.reserve('paid', 'sonnet', 0.01))).toBe(
        'The playtest round has not started.',
      );
    });

    it('refuses any model the round does not name', () => {
      const { spend } = ledger(ROUND, memorySpendStore(), SINCE + 1000);
      expect(refusal(spend.reserve('a', 'sonnet', 0.01))).toBe(
        'This model is not part of the current playtest round.',
      );
      expect(spend.reserve('a', 'haiku', 0.01).ok).toBe(true);
    });

    it('rejects a round without a valid start time', () => {
      expect(SpendLimitsSchema.safeParse({ round: { usd: 2, since: 'tomorrow' } }).success).toBe(
        false,
      );
      expect(
        SpendLimitsSchema.safeParse({
          round: { usd: 2, since: new Date(SINCE).toISOString(), extra: 1 },
        }).success,
      ).toBe(false);
    });
  });
});
