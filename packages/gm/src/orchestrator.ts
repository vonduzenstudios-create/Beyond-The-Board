import type { Basis, Command, Holder } from '@btb/protocol';
import type { CheckSpec } from '@btb/rules';
import type {
  AdjudicationRecord,
  RecordedEvent,
  SessionState,
  SessionWorld,
  SubmitResult,
} from '@btb/session';
import { sleep, type GmClock } from './clock';
import { GmConfigSchema, type GmConfig, type GmConfigInput } from './config';
import {
  adjudicationContext,
  interpretationContext,
  type AdjudicationContext,
  type InterpretationContext,
} from './context';
import {
  AdjudicationDecisionSchema,
  InterpretAndNarrateDecisionSchema,
  InterpretationDecisionSchema,
} from './decisions';
import {
  deterministicSummary,
  narrationContext,
  outcomeEvents,
  readingTimeMs,
  type NarrationContext,
} from './narration';
import {
  ProviderError,
  type GmProvider,
  type ProviderAnswer,
  type ProviderRequest,
  type ProviderUsage,
} from './provider';
import { memoryResponseStore, type ResponseStore } from './recorded';
import { costUsd, type SpendLedger } from './spend';

/**
 * The GM orchestrator (ADR 0016 section 9, docs/AI_GM_SPEC.md). It watches the session, and when
 * the GM's attention needs an answer it retrieves context, calls the provider for that stage,
 * validates the answer and submits it as a GM command. It never writes state: the session
 * validates every command against the world as it is when the command arrives.
 *
 * It holds no game state of its own. After a restart it reads the session again, submits recorded
 * responses without calling the provider (scenario S21), and never resends a request whose
 * outcome is unknown (S22).
 */

/** How the orchestrator reaches the session: the host on the server, the local host in a browser. */
export interface GmPort {
  readonly world: SessionWorld;
  state(): SessionState;
  eventLog(): readonly RecordedEvent[];
  /** Submits as the GM issuer, at host time. */
  submit(command: Command): SubmitResult;
  streamNarration(adjudicationId: number, holder: Holder, delta: string, done: boolean): void;
}

export type CallStage = 'adjudication' | 'interpretation' | 'interpret-and-narrate' | 'narration';

/** One provider call, for the benchmark and logs. */
export interface CallMetric {
  readonly adjudicationId: number;
  readonly stage: CallStage;
  readonly attempt: number;
  readonly model: string;
  readonly ms: number;
  readonly firstTokenMs?: number;
  readonly usage: ProviderUsage;
  readonly usd: number;
  readonly outcome: 'ok' | 'invalid' | 'rejected' | 'timeout' | 'error' | 'recorded';
}

export interface OrchestratorOptions {
  readonly provider: GmProvider;
  readonly clock: GmClock;
  readonly spend: SpendLedger;
  readonly config?: GmConfigInput;
  readonly responses?: ResponseStore;
  readonly onError?: (error: unknown, where: string) => void;
  readonly onMetric?: (metric: CallMetric) => void;
}

type Answer =
  | { readonly kind: 'answer'; readonly output: unknown }
  | { readonly kind: 'failed' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'refused'; readonly reason: string };

const TIMED_OUT = Symbol('timed-out');

const GIVE_UP_REASON = 'The GM could not find a ruling for that. Try putting it another way.';
const REFUSED_REASON = 'The GM is unavailable right now';

/** Removes everything a narration-safe context must not carry (path C, docs/AI_GM_SPEC.md). */
export function narrationSafe(context: InterpretationContext): InterpretationContext {
  const allowedSecrets = new Set(
    context.check.permitted.flatMap((bound) =>
      bound.category === 'discovery' ? bound.secretIds : [],
    ),
  );
  return {
    ...context,
    adventure: { ...context.adventure, briefing: '' },
    scene: {
      ...context.scene,
      creatures: context.scene.creatures.map(
        ({ gmNotes: _notes, knows: _knows, carriesKeyTo: _keys, ...rest }) => rest,
      ),
      objects: context.scene.objects.map(
        ({ gmNotes: _notes, keyHolders: _holders, ...rest }) => rest,
      ),
      secrets: context.scene.secrets
        .filter((secret) => allowedSecrets.has(secret.id))
        .map(({ gmNotes: _notes, ...secret }) => secret),
    },
  };
}

/**
 * A model may name a region (`entry-hall`) where a `present` precondition needs the location
 * (`old-crypt`); such a precondition could never hold, and the action would end as stale with
 * nothing changed. A region of the actor's location is read as that location.
 */
export function normalizePreconditions(
  world: SessionWorld,
  actorId: string,
  state: SessionState,
  preconditions: CheckSpec['preconditions'],
): CheckSpec['preconditions'] {
  const actor = state.creatures[actorId];
  if (!actor) return preconditions;
  const regions = new Set(
    Object.values(world.locations.get(actor.locationId)?.definition.map.regions ?? {}).map(
      (region) => region.id,
    ),
  );
  return preconditions.map((precondition) =>
    precondition.kind === 'present' &&
    !world.locations.has(precondition.locationId) &&
    regions.has(precondition.locationId)
      ? { ...precondition, locationId: actor.locationId }
      : precondition,
  );
}

/** Whether an adjudication context holds nothing the players may not know (path D). */
export function isNarrationSafe(context: AdjudicationContext): boolean {
  return (
    context.scene.secrets.length === 0 &&
    context.scene.creatures.every(
      (c) => !c.gmNotes && !c.knows?.length && !c.carriesKeyTo?.length,
    ) &&
    context.scene.objects.every((o) => !o.gmNotes && !o.keyHolders?.length)
  );
}

export class GmOrchestrator {
  readonly config: GmConfig;
  private readonly provider: GmProvider;
  private readonly clock: GmClock;
  private readonly spend: SpendLedger;
  private readonly responses: ResponseStore;
  private readonly onError: (error: unknown, where: string) => void;
  private readonly onMetric: (metric: CallMetric) => void;

  /** Stage tasks running now, by `adjudicationId:stage`. */
  private readonly running = new Map<string, Promise<void>>();
  /** Failed attempts per `adjudicationId:stage`. */
  private readonly failures = new Map<string, number>();
  /** Recorded responses already used in this process. */
  private readonly consumed = new Set<string>();
  /** Narration written with the answer (paths C and D), held until the outcome is committed. */
  private readonly held = new Map<number, { text: string; requireAllApplied: boolean }>();
  private readonly declineReasons = new Map<number, string>();
  private scheduled = false;
  private stopped = false;

  constructor(
    private readonly port: GmPort,
    options: OrchestratorOptions,
  ) {
    this.config = GmConfigSchema.parse(options.config ?? {});
    this.provider = options.provider;
    this.clock = options.clock;
    this.spend = options.spend;
    this.responses = options.responses ?? memoryResponseStore();
    this.onError = options.onError ?? (() => undefined);
    this.onMetric = options.onMetric ?? (() => undefined);
  }

  /**
   * After a restart: open reservations become unknown outcomes (never resent by default), then
   * the session is examined as usual.
   */
  recover(): void {
    this.spend.recover();
    this.notify();
  }

  /** Call after every commit. Work is started on the next microtask, never re-entrantly. */
  notify(): void {
    if (this.scheduled || this.stopped) return;
    this.scheduled = true;
    void Promise.resolve().then(() => {
      this.scheduled = false;
      if (!this.stopped) this.step();
    });
  }

  stop(): void {
    this.stopped = true;
  }

  /** Whether any stage task is running or scheduled. */
  get busy(): boolean {
    return this.scheduled || this.running.size > 0;
  }

  /** Resolves once nothing is running (tests and the benchmark; pair with a virtual clock). */
  async idle(): Promise<void> {
    while (this.busy) {
      await Promise.all([...this.running.values(), Promise.resolve()]);
    }
  }

  private step(): void {
    const state = this.port.state();
    const attention = state.attention;
    if (!attention) return;
    const record = state.adjudications[String(attention.adjudicationId)];
    if (!record) return;
    const exhausted = (stage: string): boolean =>
      (this.failures.get(`${record.id}:${stage}`) ?? 0) >= this.config.maxAttemptsPerStage;
    if (attention.phase === 'adjudicating') {
      if (record.status === 'pending' && !record.participation && !exhausted('adjudication')) {
        this.run(record.id, 'adjudication', () => this.adjudicate(record.id));
      } else if (
        record.status === 'rolled' &&
        record.check?.interpretation === 'gm' &&
        !exhausted('interpretation')
      ) {
        this.run(record.id, 'interpretation', () => this.interpret(record.id));
      }
    } else if (!record.narrated && !exhausted('narration')) {
      this.run(record.id, 'narration', () => this.narrate(record.id));
    }
  }

  private run(adjudicationId: number, stage: string, task: () => Promise<void>): void {
    const key = `${adjudicationId}:${stage}`;
    if (this.running.has(key)) return;
    const promise = task()
      .catch((error: unknown) => {
        this.failed(adjudicationId, stage);
        this.onError(error, key);
      })
      .finally(() => {
        this.running.delete(key);
        this.notify();
      });
    this.running.set(key, promise);
  }

  private submit(command: Command): SubmitResult {
    const result = this.port.submit(command);
    this.notify();
    return result;
  }

  private accepted(result: SubmitResult): boolean {
    return (
      result.outcome === 'accepted' ||
      (result.outcome === 'duplicate' && result.original.status === 'accepted')
    );
  }

  private record(adjudicationId: number): AdjudicationRecord | undefined {
    return this.port.state().adjudications[String(adjudicationId)];
  }

  private failed(adjudicationId: number, stage: string): number {
    const key = `${adjudicationId}:${stage}`;
    const count = (this.failures.get(key) ?? 0) + 1;
    this.failures.set(key, count);
    return count;
  }

  /**
   * The attempt to answer: the current one if it already started and its response may exist
   * (after a restart), otherwise a new one, started with its basis.
   */
  private beginAttempt(
    record: AdjudicationRecord,
    stage: 'adjudication' | 'interpretation',
    basis: Basis,
  ): number | undefined {
    if (record.stage === stage && record.attempt > 0) {
      const key = requestKey(record.id, stage, record.attempt);
      // After a restart: a recorded response not yet used, or a request whose outcome is unknown.
      const resumable =
        (this.responses.get(key) && !this.consumed.has(key)) ||
        this.spend.statusOf(key) === 'unknown';
      if (resumable) return record.attempt;
    }
    const attempt = record.stage === stage ? record.attempt + 1 : 1;
    const started = this.submit(this.startCommand(record.id, stage, basis, attempt));
    return this.accepted(started) ? attempt : undefined;
  }

  private startCommand(
    adjudicationId: number,
    stage: 'adjudication' | 'interpretation',
    basis: Basis,
    attempt: number,
  ): Command {
    return {
      id: `${requestKey(adjudicationId, stage, attempt)}:start`,
      type: 'StartAdjudicationAttempt',
      payload: { adjudicationId, stage, attempt, basis },
    };
  }

  /** One provider call with recorded responses, spend reservation and the stage timeout. */
  private async call(
    key: string,
    meta: { adjudicationId: number; stage: CallStage; attempt: number },
    request: ProviderRequest,
    invoke: () => Promise<ProviderAnswer>,
  ): Promise<Answer> {
    const recorded = this.responses.get(key);
    if (recorded && !this.consumed.has(key)) {
      this.consumed.add(key);
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: 0,
        usage: recorded.usage,
        usd: 0,
        outcome: 'recorded',
      });
      return { kind: 'answer', output: recorded.output };
    }
    const status = this.spend.statusOf(key);
    if (status === 'unknown' && !this.config.resendUnknownOutcomes) {
      return { kind: 'unknown' };
    }
    const reservation = this.reserve(key, request);
    if (!reservation.ok) return { kind: 'refused', reason: reservation.reason };

    const startedAt = this.clock.now();
    let pending: Promise<ProviderAnswer>;
    try {
      pending = invoke();
    } catch (error) {
      pending = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    pending.catch(() => undefined);
    // Whatever happens to the attempt, a response that arrives is recorded and settled (S17).
    const settled = pending.then(
      (answer) => {
        this.responses.put({ requestKey: key, output: answer.output, usage: answer.usage });
        const usd = costUsd(answer.usage, this.provider.pricing);
        this.spend.settle(reservation.id, usd, answer.usage, {
          ms: this.clock.now() - startedAt,
          ...(answer.firstTokenMs !== undefined ? { firstTokenMs: answer.firstTokenMs } : {}),
          ...(answer.stopReason ? { stopReason: answer.stopReason } : {}),
        });
        return { answer, usd };
      },
      (error: unknown) => {
        if (error instanceof ProviderError && error.billed === 'no')
          this.spend.release(reservation.id);
        else this.spend.markUnknown(reservation.id);
        throw error;
      },
    );
    const timer = this.clock.after(this.config.stageTimeoutMs);
    try {
      const result = await Promise.race([
        settled,
        timer.done.then((): typeof TIMED_OUT => TIMED_OUT),
      ]);
      const ms = this.clock.now() - startedAt;
      if (result === TIMED_OUT) {
        settled.catch(() => undefined);
        this.onMetric({
          ...meta,
          model: this.provider.model,
          ms,
          usage: NO_USAGE_METRIC,
          usd: 0,
          outcome: 'timeout',
        });
        return { kind: 'failed' };
      }
      this.consumed.add(key);
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms,
        ...(result.answer.firstTokenMs !== undefined
          ? { firstTokenMs: result.answer.firstTokenMs }
          : {}),
        usage: result.answer.usage,
        usd: result.usd,
        outcome: 'ok',
      });
      return { kind: 'answer', output: result.answer.output };
    } catch (error) {
      this.onError(error, key);
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: this.clock.now() - startedAt,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'error',
      });
      return { kind: 'failed' };
    } finally {
      timer.cancel();
    }
  }

  /** Reserves the most the request can cost, as the provider bounds it (ADR 0017 section 5). */
  private reserve(key: string, request: ProviderRequest) {
    let maxUsd: number;
    try {
      maxUsd = this.provider.maxCostUsd(request);
    } catch (error) {
      // A request whose cost cannot be bounded is never sent.
      this.onError(error, key);
      return { ok: false as const, reason: 'The cost of the request could not be bounded.' };
    }
    return this.spend.reserve(key, this.provider.model, maxUsd, 'language-model', {
      stage: request.stage,
      ...(this.provider.priceRef ? { priceRef: this.provider.priceRef } : {}),
    });
  }

  // --- Adjudication stage -----------------------------------------------------------------------

  private async adjudicate(adjudicationId: number): Promise<void> {
    const state = this.port.state();
    const record = state.adjudications[String(adjudicationId)];
    if (!record || record.status !== 'pending') return;
    const path = this.config.rollPath;
    const { basis } = adjudicationContext(this.port.world, state, record, 1, path);
    const attempt = this.beginAttempt(record, 'adjudication', basis);
    if (attempt === undefined) {
      this.failed(adjudicationId, 'adjudication');
      return;
    }
    const current = this.record(adjudicationId);
    if (!current || current.status !== 'pending') return;
    const { context } = adjudicationContext(
      this.port.world,
      this.port.state(),
      current,
      attempt,
      path,
    );
    const key = requestKey(adjudicationId, 'adjudication', attempt);
    const ref = { adjudicationId, stage: 'adjudication' as const, attempt };
    const meta = { adjudicationId, stage: 'adjudication' as const, attempt };
    const answer = await this.call(key, meta, { stage: 'adjudication', context }, () =>
      this.provider.adjudicate(context),
    );

    if (answer.kind === 'unknown') return this.decline(ref, GIVE_UP_REASON);
    if (answer.kind === 'refused') return this.decline(ref, `${REFUSED_REASON}: ${answer.reason}`);
    if (answer.kind === 'failed') return this.retryOrGiveUp(ref, 'adjudication');

    const parsed = AdjudicationDecisionSchema.safeParse(answer.output);
    if (!parsed.success) {
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: 0,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'invalid',
      });
      return this.retryOrGiveUp(ref, 'adjudication');
    }
    const decision = parsed.data;
    let command: Command;
    switch (decision.kind) {
      case 'request_check': {
        const check: CheckSpec = {
          ...decision.check,
          preconditions: normalizePreconditions(
            this.port.world,
            current.actorId,
            this.port.state(),
            decision.check.preconditions,
          ),
          interpretation: path === 'B' ? 'committed' : 'gm',
        };
        command = { id: `${key}:commit`, type: 'CommitCheck', payload: { ref, check } };
        break;
      }
      case 'resolve_without_roll':
        command = {
          id: `${key}:resolve`,
          type: 'ResolveWithoutRoll',
          payload: { ref, consequences: decision.consequences },
        };
        if (decision.narration && this.config.combineNoRollNarration && isNarrationSafe(context)) {
          this.held.set(adjudicationId, { text: decision.narration, requireAllApplied: true });
        }
        break;
      case 'decline':
        this.declineReasons.set(adjudicationId, decision.reason);
        command = {
          id: `${key}:decline`,
          type: 'DeclineIntent',
          payload: { ref, reason: decision.reason },
        };
        break;
      case 'ask_clarification':
        if (current.clarification) {
          // One question per action: a second one would stall the table.
          return this.retryOrGiveUp(ref, 'adjudication');
        }
        command = {
          id: `${key}:clarify`,
          type: 'RequestClarification',
          payload: { ref, question: decision.question },
        };
        break;
    }
    const result = this.submit(command);
    if (!this.accepted(result)) {
      this.held.delete(adjudicationId);
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: 0,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'rejected',
      });
      await this.retryOrGiveUp(ref, 'adjudication');
    }
  }

  private async retryOrGiveUp(
    ref: { adjudicationId: number; stage: 'adjudication' | 'interpretation'; attempt: number },
    stage: 'adjudication' | 'interpretation',
  ): Promise<void> {
    const failures = this.failed(ref.adjudicationId, stage);
    if (failures < this.config.maxAttemptsPerStage) return; // the next step starts a new attempt
    if (stage === 'adjudication') return this.decline(ref, GIVE_UP_REASON);
    return this.defaultOutcome(ref);
  }

  private async decline(
    ref: { adjudicationId: number; stage: 'adjudication' | 'interpretation'; attempt: number },
    reason: string,
  ): Promise<void> {
    this.declineReasons.set(ref.adjudicationId, reason);
    this.failures.set(`${ref.adjudicationId}:adjudication`, Number.POSITIVE_INFINITY);
    this.submit({
      id: `${requestKey(ref.adjudicationId, ref.stage, ref.attempt)}:give-up`,
      type: 'DeclineIntent',
      payload: { ref, reason },
    });
    await Promise.resolve();
  }

  /** The committed default outcome for the result (scenario S22, ADR 0016 section 6). */
  private async defaultOutcome(ref: {
    adjudicationId: number;
    stage: 'adjudication' | 'interpretation';
    attempt: number;
  }): Promise<void> {
    const record = this.record(ref.adjudicationId);
    if (!record?.check || !record.roll) return;
    this.failures.set(`${ref.adjudicationId}:interpretation`, Number.POSITIVE_INFINITY);
    this.submit({
      id: `${requestKey(ref.adjudicationId, ref.stage, ref.attempt)}:default`,
      type: 'ResolveAdjudication',
      payload: {
        ref: { ...ref, stage: 'interpretation' },
        consequences: record.roll.success
          ? record.check.outcomes.success
          : record.check.outcomes.failure,
      },
    });
    await Promise.resolve();
  }

  // --- Interpretation stage (paths A and C) -----------------------------------------------------

  private async interpret(adjudicationId: number): Promise<void> {
    const state = this.port.state();
    const record = state.adjudications[String(adjudicationId)];
    if (!record || record.status !== 'rolled') return;
    const path = this.config.rollPath;
    const { basis } = interpretationContext(this.port.world, state, record, 1, path);
    const attempt = this.beginAttempt(record, 'interpretation', basis);
    if (attempt === undefined) {
      const failures = this.failed(adjudicationId, 'interpretation');
      if (failures >= this.config.maxAttemptsPerStage && record.stage === 'interpretation') {
        await this.defaultOutcome({
          adjudicationId,
          stage: 'interpretation',
          attempt: record.attempt,
        });
      }
      return;
    }
    const current = this.record(adjudicationId);
    if (!current || current.status !== 'rolled') return;
    const { context } = interpretationContext(
      this.port.world,
      this.port.state(),
      current,
      attempt,
      path,
    );
    const key = requestKey(adjudicationId, 'interpretation', attempt);
    const ref = { adjudicationId, stage: 'interpretation' as const, attempt };
    const combined = path === 'C';
    const meta = {
      adjudicationId,
      stage: combined ? ('interpret-and-narrate' as const) : ('interpretation' as const),
      attempt,
    };
    const safe = combined ? narrationSafe(context) : context;
    const request: ProviderRequest = combined
      ? { stage: 'interpret-and-narrate', context: safe }
      : { stage: 'interpretation', context: safe };
    const answer = await this.call(key, meta, request, () =>
      combined ? this.provider.interpretAndNarrate(safe) : this.provider.interpret(safe),
    );
    if (answer.kind === 'unknown' || answer.kind === 'refused') return this.defaultOutcome(ref);
    if (answer.kind === 'failed') return this.retryOrGiveUp(ref, 'interpretation');

    const parsed = combined
      ? InterpretAndNarrateDecisionSchema.safeParse(answer.output)
      : InterpretationDecisionSchema.safeParse(answer.output);
    if (!parsed.success) {
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: 0,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'invalid',
      });
      return this.retryOrGiveUp(ref, 'interpretation');
    }
    const result = this.submit({
      id: `${key}:resolve`,
      type: 'ResolveAdjudication',
      payload: { ref, consequences: parsed.data.consequences },
    });
    if (!this.accepted(result)) {
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: 0,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'rejected',
      });
      return this.retryOrGiveUp(ref, 'interpretation');
    }
    const narration =
      'narration' in parsed.data ? (parsed.data as { narration: string }).narration : undefined;
    if (narration !== undefined) {
      this.held.set(adjudicationId, { text: narration, requireAllApplied: true });
    }
  }

  // --- Presentation -----------------------------------------------------------------------------

  private async narrate(adjudicationId: number): Promise<void> {
    const state = this.port.state();
    const record = state.adjudications[String(adjudicationId)];
    if (!record || record.narrated) return;
    this.failed(adjudicationId, 'narration');
    const events = outcomeEvents(this.port.eventLog(), adjudicationId);
    const context = narrationContext(
      this.port.world,
      state,
      record,
      events,
      this.declineReasons.get(adjudicationId),
    );
    const holder = context.holder;
    const held = this.held.get(adjudicationId);
    this.held.delete(adjudicationId);
    this.declineReasons.delete(adjudicationId);
    const templated =
      this.config.templateEndings &&
      (context.ending.reason === 'declined' || context.ending.status !== 'resolved');

    const shownAt = this.clock.now();
    let text: string;
    if (held && (!held.requireAllApplied || context.unapplied === 0)) {
      text = held.text;
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else if (templated) {
      text = deterministicSummary(context);
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else {
      text = await this.streamFromProvider(context, holder);
    }
    this.port.streamNarration(adjudicationId, holder, '', true);
    this.submit({
      id: `adj:${adjudicationId}:narration:deliver`,
      type: 'DeliverNarration',
      payload: { adjudicationId, text: text.slice(0, 4000), private: holder.kind === 'character' },
    });
    const elapsed = this.clock.now() - shownAt;
    await sleep(this.clock, Math.max(0, readingTimeMs(text, this.config.pacing) - elapsed));
    this.submit({
      id: `adj:${adjudicationId}:narration:complete`,
      type: 'CompletePresentation',
      payload: { adjudicationId },
    });
  }

  /** Streams narration; on any failure the deterministic summary stands in (scenario S16). */
  private async streamFromProvider(context: NarrationContext, holder: Holder): Promise<string> {
    const adjudicationId = context.adjudicationId;
    const key = `adj:${adjudicationId}:narration:1`;
    const meta = { adjudicationId, stage: 'narration' as const, attempt: 1 };
    const fallback = deterministicSummary(context);
    if (this.spend.statusOf(key) === 'unknown' && !this.config.resendUnknownOutcomes)
      return fallback;
    const reservation = this.reserve(key, { stage: 'narration', context });
    if (!reservation.ok) {
      this.port.streamNarration(adjudicationId, holder, fallback, false);
      return fallback;
    }
    const startedAt = this.clock.now();
    let firstTokenMs: number | undefined;
    let text = '';
    try {
      const stream = this.provider.narrate(context);
      const iterator = stream.deltas[Symbol.asyncIterator]();
      const timer = this.clock.after(this.config.stageTimeoutMs);
      const timeout = timer.done.then((): typeof TIMED_OUT => TIMED_OUT);
      try {
        for (;;) {
          const next = await Promise.race([iterator.next(), timeout]);
          if (next === TIMED_OUT) {
            void iterator.return?.();
            throw new ProviderError('Narration timed out.', 'unknown');
          }
          if (next.done) break;
          firstTokenMs ??= this.clock.now() - startedAt;
          text += next.value;
          this.port.streamNarration(adjudicationId, holder, next.value, false);
        }
      } finally {
        timer.cancel();
      }
      const usage = await stream.usage;
      const stopReason = stream.stopReason ? await stream.stopReason : undefined;
      const usd = costUsd(usage, this.provider.pricing);
      this.spend.settle(reservation.id, usd, usage, {
        ms: this.clock.now() - startedAt,
        ...(firstTokenMs !== undefined ? { firstTokenMs } : {}),
        ...(stopReason ? { stopReason } : {}),
      });
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: this.clock.now() - startedAt,
        ...(firstTokenMs !== undefined ? { firstTokenMs } : {}),
        usage,
        usd,
        outcome: 'ok',
      });
      if (stopReason === 'refusal') throw new ProviderError('The model declined.', 'unknown');
      if (text.trim().length === 0) throw new ProviderError('Empty narration.', 'unknown');
      return text;
    } catch (error) {
      if (error instanceof ProviderError && error.billed === 'no')
        this.spend.release(reservation.id);
      else this.spend.markUnknown(reservation.id);
      this.onError(error, key);
      this.onMetric({
        ...meta,
        model: this.provider.model,
        ms: this.clock.now() - startedAt,
        usage: NO_USAGE_METRIC,
        usd: 0,
        outcome: 'error',
      });
      // Anything already streamed is replaced by the committed summary on every client.
      this.port.streamNarration(adjudicationId, holder, `\n${fallback}`, false);
      return fallback;
    }
  }
}

const NO_USAGE_METRIC: ProviderUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

export function requestKey(
  adjudicationId: number,
  stage: 'adjudication' | 'interpretation',
  attempt: number,
): string {
  return `adj:${adjudicationId}:${stage}:${attempt}`;
}
