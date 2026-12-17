import { z } from 'zod';

/** Token counts a provider reports for one call. */
export interface ProviderUsage {
  /** Input tokens billed at the full input price (not read from or written to the cache). */
  readonly inputTokens: number;
  /** Output tokens, including any thinking the model did. */
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export const NO_USAGE: ProviderUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/**
 * AI spend accounting (ADR 0017 sections 5 and 6). Every billable request writes a reservation
 * of its maximum cost before it is sent; its actual cost is settled when the response arrives.
 * Limits count settled costs, open reservations and unknown outcomes. A reservation with no
 * settlement after a crash is an unknown outcome: counted in full and never resent by default,
 * because application idempotency does not stop a provider from billing twice.
 *
 * The ledger is storage-agnostic: local mode keeps it in memory, the server appends it to durable
 * storage before each request is sent.
 */

export const SpendCategorySchema = z.enum(['language-model', 'text-to-speech', 'speech-to-text']);
export type SpendCategory = z.infer<typeof SpendCategorySchema>;

export const SpendEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('reserve'),
    id: z.string().min(1),
    /** What the request is for, such as `adj:12:interpretation:1`. Recorded responses use it. */
    requestKey: z.string().min(1),
    category: SpendCategorySchema,
    sessionId: z.string().min(1),
    model: z.string().min(1),
    maxUsd: z.number().nonnegative(),
    at: z.number().int().nonnegative(),
    /** The call's stage, for reports. */
    stage: z.string().min(1).optional(),
    /** Which price table the reservation used (configuration, with its date). */
    priceRef: z.string().min(1).optional(),
  }),
  z.object({
    kind: z.literal('settle'),
    id: z.string().min(1),
    usd: z.number().nonnegative(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    cacheReadTokens: z.number().int().nonnegative(),
    cacheWriteTokens: z.number().int().nonnegative(),
    at: z.number().int().nonnegative(),
    /** Milliseconds from sending to the complete response. */
    ms: z.number().nonnegative().optional(),
    /** Milliseconds from sending to the first output token. */
    firstTokenMs: z.number().nonnegative().optional(),
    stopReason: z.string().min(1).optional(),
  }),
  /** The request provably never left: nothing is owed. */
  z.object({ kind: z.literal('release'), id: z.string().min(1), at: z.number().int() }),
  /** Sent, or possibly sent, with no response recorded: counted at the reserved amount. */
  z.object({ kind: z.literal('unknown'), id: z.string().min(1), at: z.number().int() }),
]);
export type SpendEntry = z.infer<typeof SpendEntrySchema>;

/** All limits in USD apply to language-model spend; speech is tracked separately. */
export const SpendLimitsSchema = z.object({
  monthlyUsd: z.number().nonnegative().default(50),
  dailyUsd: z.number().nonnegative().default(5),
  sessionUsd: z.number().nonnegative().default(2),
  requestUsd: z.number().nonnegative().default(0.25),
  requestsPerMinute: z.number().int().positive().default(30),
  concurrentRequests: z.number().int().positive().default(2),
  /** A warning fires when a total passes this share of its limit. */
  warnAt: z.number().min(0).max(1).default(0.8),
  /**
   * A fixed budget for one round of play (a playtest), on top of the limits above: every
   * language-model request reserved at or after `since` counts, whatever its game, session,
   * restart, day or month, and only `models` may be used. Reservations count at their worst case
   * until settled, retries count separately, and an outcome never recorded counts in full. A
   * paid request before `since` (or with the clock set back before it) is refused; a request that
   * cannot cost anything (worst case 0, the free mock) is neither restricted nor counted.
   */
  round: z
    .strictObject({
      usd: z.number().nonnegative(),
      since: z.iso.datetime({ offset: true }),
      models: z.array(z.string().min(1)).min(1).optional(),
      label: z.string().min(1).max(80).optional(),
    })
    .optional(),
});
export type SpendLimits = z.infer<typeof SpendLimitsSchema>;

const RatesSchema = z.object({
  inputPerMTok: z.number().nonnegative(),
  outputPerMTok: z.number().nonnegative(),
  cacheReadPerMTok: z.number().nonnegative(),
  /** The price of the cache writes this provider makes (5-minute or 1-hour, per its settings). */
  cacheWritePerMTok: z.number().nonnegative(),
});
export type Rates = z.infer<typeof RatesSchema>;

/**
 * Prices per million tokens, from provider configuration. Some models charge more for long
 * prompts: `longContext` applies when a request's prompt (all input tokens, cached or not) is
 * larger than `aboveInputTokens`.
 */
export const ModelPricingSchema = RatesSchema.extend({
  longContext: RatesSchema.extend({ aboveInputTokens: z.number().int().positive() }).optional(),
});
export type ModelPricing = z.infer<typeof ModelPricingSchema>;

export const FREE_PRICING: ModelPricing = {
  inputPerMTok: 0,
  outputPerMTok: 0,
  cacheReadPerMTok: 0,
  cacheWritePerMTok: 0,
};

export function costUsd(usage: ProviderUsage, pricing: ModelPricing): number {
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const rates: Rates =
    pricing.longContext && prompt > pricing.longContext.aboveInputTokens
      ? pricing.longContext
      : pricing;
  return (
    (usage.inputTokens * rates.inputPerMTok +
      usage.outputTokens * rates.outputPerMTok +
      usage.cacheReadTokens * rates.cacheReadPerMTok +
      usage.cacheWriteTokens * rates.cacheWritePerMTok) /
    1_000_000
  );
}

/** Where spend entries live. `append` must be durable before it returns on the server. */
export interface SpendStore {
  entries(): readonly SpendEntry[];
  append(entry: SpendEntry): void;
}

export function memorySpendStore(initial: readonly SpendEntry[] = []): SpendStore {
  const list = [...initial];
  return {
    entries: () => list,
    append: (entry) => {
      list.push(SpendEntrySchema.parse(entry));
    },
  };
}

export type ReservationStatus = 'open' | 'settled' | 'released' | 'unknown';

interface Reservation {
  readonly entry: Extract<SpendEntry, { kind: 'reserve' }>;
  status: ReservationStatus;
  usd: number;
}

export interface SpendTotals {
  readonly monthUsd: number;
  readonly dayUsd: number;
  readonly sessionUsd: number;
  /** Spend since the round began (`limits.round`); 0 without a round. */
  readonly roundUsd: number;
  readonly openUsd: number;
  readonly unknownUsd: number;
  readonly openRequests: number;
  readonly speechUsd: number;
}

export type ReserveResult =
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly reason: string };

const MINUTE_MS = 60_000;

function monthOf(at: number): string {
  return new Date(at).toISOString().slice(0, 7);
}
function dayOf(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

export class SpendLedger {
  private readonly reservations = new Map<string, Reservation>();
  private counter = 0;
  private applied = 0;

  constructor(
    private readonly store: SpendStore,
    private readonly limits: SpendLimits,
    private sessionId: string,
    private readonly now: () => number,
  ) {
    this.sync();
  }

  /** Independent games in one process share a single locked, append-only spend store.
   * Catch up before testing a limit, including reservations still in flight elsewhere. */
  private sync(): void {
    const entries = this.store.entries();
    while (this.applied < entries.length) this.apply(entries[this.applied++]!);
  }

  /**
   * The server keeps one ledger for every session it hosts, so that late settlements of an
   * earlier session still reach it. A new game moves the per-session view to the new session.
   */
  startSession(sessionId: string): void {
    this.sessionId = sessionId;
  }

  get currentSession(): string {
    return this.sessionId;
  }

  get configuredLimits(): SpendLimits {
    return this.limits;
  }

  private apply(entry: SpendEntry): void {
    if (entry.kind === 'reserve') {
      this.reservations.set(entry.id, { entry, status: 'open', usd: entry.maxUsd });
      this.counter += 1;
      return;
    }
    const reservation = this.reservations.get(entry.id);
    if (!reservation) return;
    if (entry.kind === 'settle') {
      reservation.status = 'settled';
      reservation.usd = entry.usd;
    } else if (entry.kind === 'release') {
      reservation.status = 'released';
      reservation.usd = 0;
    } else {
      reservation.status = 'unknown';
      reservation.usd = reservation.entry.maxUsd;
    }
  }

  private write(entry: SpendEntry): void {
    this.store.append(entry);
    this.sync();
  }

  totals(at = this.now()): SpendTotals {
    this.sync();
    let monthUsd = 0;
    let dayUsd = 0;
    let sessionUsd = 0;
    let roundUsd = 0;
    const roundSince = this.limits.round ? Date.parse(this.limits.round.since) : undefined;
    let openUsd = 0;
    let unknownUsd = 0;
    let openRequests = 0;
    let speechUsd = 0;
    for (const { entry, status, usd } of this.reservations.values()) {
      if (entry.category !== 'language-model') {
        speechUsd += usd;
        continue;
      }
      if (monthOf(entry.at) === monthOf(at)) monthUsd += usd;
      if (dayOf(entry.at) === dayOf(at)) dayUsd += usd;
      if (entry.sessionId === this.sessionId) sessionUsd += usd;
      if (roundSince !== undefined && entry.at >= roundSince) roundUsd += usd;
      if (status === 'open') {
        openUsd += usd;
        openRequests += 1;
      }
      if (status === 'unknown') unknownUsd += usd;
    }
    return {
      monthUsd,
      dayUsd,
      sessionUsd,
      roundUsd,
      openUsd,
      unknownUsd,
      openRequests,
      speechUsd,
    };
  }

  /** Limits that have passed their warning threshold. */
  warnings(at = this.now()): string[] {
    const totals = this.totals(at);
    const warn = this.limits.warnAt;
    const checks: [string, number, number][] = [
      ['monthly', totals.monthUsd, this.limits.monthlyUsd],
      ['daily', totals.dayUsd, this.limits.dailyUsd],
      ['session', totals.sessionUsd, this.limits.sessionUsd],
      ...(this.limits.round
        ? [['playtest round', totals.roundUsd, this.limits.round.usd] as [string, number, number]]
        : []),
    ];
    return checks
      .filter(([, used, limit]) => limit > 0 && used >= limit * warn)
      .map(
        ([name, used, limit]) =>
          `AI spend is at ${Math.round((used / limit) * 100)}% of the ${name} limit.`,
      );
  }

  /** Writes a reservation, or refuses if any limit would be passed. */
  reserve(
    requestKey: string,
    model: string,
    maxUsd: number,
    category: SpendCategory = 'language-model',
    details: { readonly stage?: string; readonly priceRef?: string } = {},
  ): ReserveResult {
    if (!Number.isFinite(maxUsd) || maxUsd < 0)
      return { ok: false, reason: 'The cost of the request could not be bounded.' };
    const at = this.now();
    if (category === 'language-model') {
      const totals = this.totals(at);
      if (maxUsd > this.limits.requestUsd)
        return { ok: false, reason: 'The request could cost more than the per-request limit.' };
      if (totals.openRequests >= this.limits.concurrentRequests)
        return { ok: false, reason: 'Too many AI requests are already running.' };
      const recent = [...this.reservations.values()].filter(
        (r) => r.entry.category === 'language-model' && at - r.entry.at < MINUTE_MS,
      ).length;
      if (recent >= this.limits.requestsPerMinute)
        return { ok: false, reason: 'Too many AI requests in the last minute.' };
      if (totals.monthUsd + maxUsd > this.limits.monthlyUsd)
        return { ok: false, reason: 'The monthly AI spending limit has been reached.' };
      if (totals.dayUsd + maxUsd > this.limits.dailyUsd)
        return { ok: false, reason: 'The daily AI spending limit has been reached.' };
      if (totals.sessionUsd + maxUsd > this.limits.sessionUsd)
        return { ok: false, reason: 'This session has reached its AI spending limit.' };
      const round = this.limits.round;
      // A request whose worst case is zero (the free mock GM: paid profiles need positive prices)
      // spends nothing, so the round neither restricts nor counts it.
      if (round && maxUsd > 0) {
        const since = Date.parse(round.since);
        if (!Number.isFinite(since) || !Number.isFinite(at))
          return { ok: false, reason: "The playtest round's start time cannot be read." };
        // Before the round, or with the clock set back before it, nothing would count: refuse.
        if (at < since) return { ok: false, reason: 'The playtest round has not started.' };
        if (round.models && !round.models.includes(model))
          return { ok: false, reason: 'This model is not part of the current playtest round.' };
        if (totals.roundUsd + maxUsd > round.usd)
          return { ok: false, reason: "The playtest round's AI budget has been reached." };
      }
    }
    this.counter += 1;
    const id = `${this.sessionId}:spend:${this.counter}:${at}`;
    this.write({
      kind: 'reserve',
      id,
      requestKey,
      category,
      sessionId: this.sessionId,
      model,
      maxUsd,
      at,
      ...(details.stage ? { stage: details.stage } : {}),
      ...(details.priceRef ? { priceRef: details.priceRef } : {}),
    });
    return { ok: true, id };
  }

  settle(
    id: string,
    usd: number,
    usage: ProviderUsage,
    timing: {
      readonly ms?: number;
      readonly firstTokenMs?: number;
      readonly stopReason?: string;
    } = {},
  ): void {
    if (this.reservations.get(id)?.status !== 'open') return;
    this.write({
      kind: 'settle',
      id,
      usd,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      at: this.now(),
      ...(timing.ms !== undefined ? { ms: Math.max(0, timing.ms) } : {}),
      ...(timing.firstTokenMs !== undefined
        ? { firstTokenMs: Math.max(0, timing.firstTokenMs) }
        : {}),
      ...(timing.stopReason ? { stopReason: timing.stopReason } : {}),
    });
  }

  release(id: string): void {
    if (this.reservations.get(id)?.status !== 'open') return;
    this.write({ kind: 'release', id, at: this.now() });
  }

  markUnknown(id: string): void {
    if (this.reservations.get(id)?.status !== 'open') return;
    this.write({ kind: 'unknown', id, at: this.now() });
  }

  /** After a restart: every reservation still open becomes an unknown outcome. */
  recover(): string[] {
    this.sync();
    const open = [...this.reservations.values()]
      .filter((r) => r.status === 'open')
      .map((r) => r.entry);
    for (const entry of open) this.markUnknown(entry.id);
    return open.map((entry) => entry.requestKey);
  }

  /** The latest reservation's status for a request of the current session, if there is one. */
  statusOf(requestKey: string): ReservationStatus | undefined {
    this.sync();
    let status: ReservationStatus | undefined;
    for (const reservation of this.reservations.values()) {
      if (
        reservation.entry.requestKey === requestKey &&
        reservation.entry.sessionId === this.sessionId
      )
        status = reservation.status;
    }
    return status;
  }
}
