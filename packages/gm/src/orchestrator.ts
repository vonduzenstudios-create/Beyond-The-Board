import type { Basis, Command, Holder } from '@btb/protocol';
import type { CheckSpec } from '@btb/rules';
import {
  MAX_ATTEMPTS_PER_STAGE,
  type AdjudicationRecord,
  type RecordedEvent,
  type SessionState,
  type SessionWorld,
  type SubmitResult,
} from '@btb/session';
import { sleep, type GmClock } from './clock';
import { GmConfigSchema, type GmConfig, type GmConfigInput } from './config';
import {
  adjudicationContext,
  adventureNarrationSafe,
  checkNamesDisguisedAttitude,
  checkProseUnmasks,
  checkNamesHiddenState,
  creatureName,
  interpretationContext,
  narrationSafeAdventure,
  type AdjudicationContext,
  type ContextOptions,
  type InterpretationContext,
  reportSummary,
  type ContextReport,
  type ContextSummary,
} from './context';
import {
  AdjudicationDecisionSchema,
  parseDecision,
  type DecisionParse,
  InterpretAndNarrateDecisionSchema,
  InterpretationDecisionSchema,
  type AdjudicationDecision,
} from './decisions';
import { groundingProblem } from './grounding';
import { localRuling } from './local-rulings';
import {
  combatGuidance,
  deterministicSummary,
  narrationContext,
  narrationReport,
  negotiationSubject,
  omitsTerms,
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
  /** Narration: when the first checked sentence reached the table (gating latency). */
  readonly firstShownMs?: number;
  readonly usage: ProviderUsage;
  readonly usd: number;
  /** The context sent: estimated size, budget, richness and what was trimmed (ADR 0024, R4b). */
  readonly context?: ContextSummary;
  readonly outcome:
    'ok' | 'invalid' | 'rejected' | 'repeated' | 'ungrounded' | 'timeout' | 'error' | 'recorded';
}

/**
 * Server-only diagnostics (ADR 0024, R4b): what each model call received, the narration and its
 * authoritative outcomes, and authoring gaps the GM noted. Never sent to players.
 */
export type GmDiagnostic =
  | {
      readonly kind: 'context';
      readonly adjudicationId: number;
      readonly stage: CallStage;
      readonly attempt: number;
      readonly report: ContextReport;
      /** Exactly what the provider was given. */
      readonly context: unknown;
    }
  | {
      readonly kind: 'narration';
      readonly adjudicationId: number;
      /** Where the shown text came from. */
      readonly source: 'model' | 'held' | 'template';
      readonly report: ContextReport;
      /** The narration context: outcomes, scene and knowledge as narration received them. */
      readonly context: NarrationContext;
      readonly text: string;
    }
  | {
      /**
       * A provider answer that was not a valid decision as sent (post-R4b live regression):
       * `normalized` when absent optional fields written as null were read as absent and the
       * answer then validated; `invalid` when it failed validation; `missing` when there was no
       * readable answer at all. Carries the answer as parsed, never request headers or keys.
       */
      readonly kind: 'provider-output';
      readonly adjudicationId: number;
      readonly stage: CallStage;
      readonly attempt: number;
      readonly problem: 'normalized' | 'invalid' | 'missing';
      readonly paths: readonly string[];
      readonly issues: readonly string[];
      readonly output: unknown;
      /** Why the model stopped (`max_tokens` explains a cut-off answer). */
      readonly stopReason?: string;
      /** The model's text when nothing could be read from it. */
      readonly rawText?: string;
    }
  | {
      readonly kind: 'authoring-gap';
      readonly adjudicationId: number;
      readonly stage: CallStage;
      readonly attempt: number;
      readonly note: string;
    };

export interface OrchestratorOptions {
  /** Check before each new stage or retry. In-flight work always settles. Notify on resume. */
  readonly canStartStage?: () => boolean;
  readonly provider: GmProvider;
  readonly clock: GmClock;
  readonly spend: SpendLedger;
  readonly config?: GmConfigInput;
  readonly responses?: ResponseStore;
  readonly onError?: (error: unknown, where: string) => void;
  readonly onMetric?: (metric: CallMetric) => void;
  /** Server-only diagnostics; players never see them. */
  readonly onDiagnostic?: (entry: GmDiagnostic) => void;
}

type Answer =
  | {
      readonly kind: 'answer';
      readonly output: unknown;
      readonly stopReason?: string;
      readonly rawText?: string;
    }
  | { readonly kind: 'failed' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'refused'; readonly reason: string };

const TIMED_OUT = Symbol('timed-out');

/**
 * Why an action ended with no ruling. A technical failure is never blamed on the player's wording:
 * unclear intent is handled by the GM asking a question instead (docs/AI_GM_SPEC.md).
 */
const GIVE_UP_INVALID =
  'The GM could not settle on a valid ruling for that. That is a problem on our side, not your wording: nothing happened, and you can try the same action again.';
const GIVE_UP_TECHNICAL =
  'The GM could not answer just now (a technical problem). Nothing happened; try the action again in a moment.';
const REFUSED_REASON = 'The GM is unavailable right now';
/**
 * Asked once when no valid ruling came for words addressed to someone; {name} is who. Plain
 * words, no categories, and nothing that suggests the request was impossible.
 */
const FALLBACK_CLARIFICATION =
  'The GM did not quite catch that. What are you hoping {name} will say or do?';

/** How many rejection reasons a retry carries; the newest are kept. */
const RETRY_NOTES_KEPT = 4;

/** Prose an answer carries that does not change what it proposes. */
const PROSE_KEYS = new Set([
  'authoringGap',
  'narration',
  'reason',
  'question',
  'successText',
  'failureText',
  'label',
  'text',
]);

/**
 * What an answer proposes, without its prose (ADR 0023): the same invalid proposal reworded is
 * still the same proposal, and is never submitted twice.
 */
export function proposalKey(value: unknown): string {
  return answerKey(value, PROSE_KEYS);
}

/** Stable JSON, so the same answer twice is recognised whatever its key order. */
function answerKey(value: unknown, ignore: ReadonlySet<string> = new Set()): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>)
            .filter(([key]) => !ignore.has(key))
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

/** A short account of why an answer failed schema validation, for the next attempt. */
function schemaProblem(error: { issues: readonly { path: PropertyKey[]; message: string }[] }) {
  const issues = error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.map(String).join('.') || 'answer'}: ${issue.message}`);
  return `The answer did not match the schema (${issues.join('; ')}). Answer again with every field valid; an empty list where at least one item is required is never valid.`;
}

/** Removes everything a narration-safe context must not carry (path C, docs/AI_GM_SPEC.md). */
export function narrationSafe(context: InterpretationContext): InterpretationContext {
  const { sheet: _sheet, ...publicContext } = context;
  const allowedSecrets = new Set(
    context.check.permitted.flatMap((bound) =>
      bound.category === 'discovery' ? bound.secretIds : [],
    ),
  );
  return {
    ...publicContext,
    adventure: narrationSafeAdventure(context.adventure, context.scene),
    // A combined call writes narration before anyone knows who will hear it: what the actor alone
    // knows stays out, so the table never hears it from that call (ADR 0027).
    known: context.known.filter((thing) => thing.knownBy === 'party'),
    scene: {
      ...context.scene,
      room: context.scene.room
        ? (({ gmNotes: _notes, searchFinds: _finds, ...room }) => room)(context.scene.room)
        : null,
      creatures: context.scene.creatures.map(
        ({
          gmNotes: _notes,
          knows: _knows,
          mind: _mind,
          carriesKeyTo: _keys,
          wouldGo: _wouldGo,
          disguise,
          attitude,
          ...rest
        }) =>
          // A disguised creature's attitude is part of what it hides (ADR 0024, R5).
          disguise || attitude === undefined ? rest : { ...rest, attitude },
      ),
      objects: context.scene.objects
        .filter((object) => object.unseen !== true)
        .map(({ gmNotes: _notes, keyHolders: _holders, ...rest }) => rest),
      secrets: context.scene.secrets
        .filter((secret) => allowedSecrets.has(secret.id))
        .map(({ gmNotes: _notes, ...secret }) => secret),
      // Authored interactions are the session's to apply; their labels and checks may describe
      // what the party has not done or found (ADR 0024, R3).
      interactions: [],
    },
  };
}

/** Whether retry notes name GM-only declared state (they repeat rejected proposals). */
function hiddenStateInNotes(
  adventure: InterpretationContext['adventure'],
  notes: readonly string[] | undefined,
): boolean {
  if (!notes?.length) return false;
  const hidden = adventure.state.filter((variable) => variable.visibility !== 'party');
  return hidden.some((variable) => notes.some((note) => note.includes(variable.id)));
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
    !context.sheet &&
    // What the actor alone knows may be private to their player (ADR 0027).
    context.known.every((thing) => thing.knownBy === 'party') &&
    context.scene.secrets.length === 0 &&
    context.scene.room?.gmNotes === undefined &&
    context.scene.room?.searchFinds === undefined &&
    context.scene.creatures.every(
      (c) =>
        !c.gmNotes &&
        !c.knows?.length &&
        !c.mind &&
        !c.carriesKeyTo?.length &&
        !c.disguise &&
        // Authored willingness may rest on what the party does not know (R6).
        c.wouldGo === undefined,
    ) &&
    context.scene.objects.every((o) => !o.gmNotes && !o.keyHolders?.length && !o.unseen) &&
    context.scene.interactions.length === 0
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
  private readonly onDiagnostic: (entry: GmDiagnostic) => void;

  /** Stage tasks running now, by `adjudicationId:stage`. */
  private readonly running = new Map<string, Promise<void>>();
  /** Failed attempts per `adjudicationId:stage`. */
  private readonly failures = new Map<string, number>();
  /** Recorded responses already used in this process. */
  private readonly consumed = new Set<string>();
  /** Narration written with the answer (paths C and D), held until the outcome is committed. */
  private readonly held = new Map<
    number,
    { text: string; requireAllApplied: boolean; routine?: boolean }
  >();
  private readonly declineReasons = new Map<number, string>();
  /** Why earlier answers of a stage were rejected, by `adjudicationId:stage`, for the retry. */
  private readonly retryNotes = new Map<string, string[]>();
  /** Answers already rejected, by `adjudicationId:stage`: the same one is never submitted twice. */
  private readonly rejectedAnswers = new Map<string, Set<string>>();
  /** Whether the stage's failures so far were technical (no answer) or invalid answers. */
  private readonly failureKinds = new Map<string, 'technical' | 'invalid'>();
  /** Adjudications whose authored local ruling has been tried. */
  /** Local rulings tried, by adjudication and the player's answer to any question (task #86). */
  private readonly localTried = new Set<string>();
  private readonly canStartStage: () => boolean;
  private scheduled = false;
  private stopped = false;

  constructor(
    private readonly port: GmPort,
    options: OrchestratorOptions,
  ) {
    this.config = GmConfigSchema.parse(options.config ?? {});
    this.canStartStage = options.canStartStage ?? (() => true);
    this.provider = options.provider;
    this.clock = options.clock;
    this.spend = options.spend;
    this.responses = options.responses ?? memoryResponseStore();
    this.onError = options.onError ?? (() => undefined);
    this.onMetric = options.onMetric ?? (() => undefined);
    this.onDiagnostic = options.onDiagnostic ?? (() => undefined);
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
      if (!this.stopped && this.canStartStage()) this.step();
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
      return {
        kind: 'answer',
        output: result.answer.output,
        ...(result.answer.stopReason ? { stopReason: result.answer.stopReason } : {}),
        ...(result.answer.rawText !== undefined ? { rawText: result.answer.rawText } : {}),
      };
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

  /** How ruling contexts are built, from configuration (ADR 0024, R4b). */
  private get contextOptions(): ContextOptions {
    return {
      richness: this.config.contextRichness,
      budgetTokens: this.config.contextBudgetTokens,
    };
  }

  /** Logs a context sent to the model (server-only diagnostics). */
  private logContext(
    meta: { adjudicationId: number; stage: CallStage; attempt: number },
    report: ContextReport,
    context: unknown,
  ): void {
    this.onDiagnostic({ kind: 'context', ...meta, report, context });
  }

  /** An `authoringGap` note goes to the author's diagnostics only, never into the session. */
  private reportOutput(
    meta: { adjudicationId: number; stage: CallStage; attempt: number },
    answer: { readonly output: unknown; readonly stopReason?: string; readonly rawText?: string },
    parsed: DecisionParse<unknown>,
  ): void {
    if (parsed.success && parsed.normalized.length === 0) return;
    const output = answer.output;
    this.onDiagnostic({
      kind: 'provider-output',
      ...meta,
      problem: parsed.success ? 'normalized' : output === undefined ? 'missing' : 'invalid',
      paths: parsed.normalized,
      issues: parsed.success
        ? []
        : parsed.error.issues
            .slice(0, 8)
            .map((issue) => `${issue.path.map(String).join('.') || 'answer'}: ${issue.message}`),
      output: output ?? null,
      ...(answer.stopReason ? { stopReason: answer.stopReason } : {}),
      ...(answer.rawText !== undefined ? { rawText: answer.rawText } : {}),
    });
  }

  private reportGap(
    meta: { adjudicationId: number; stage: CallStage; attempt: number },
    note: string | undefined,
  ): void {
    if (note) this.onDiagnostic({ kind: 'authoring-gap', ...meta, note });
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
    const key = requestKey(adjudicationId, 'adjudication', attempt);
    const ref = { adjudicationId, stage: 'adjudication' as const, attempt };
    let meta: {
      adjudicationId: number;
      stage: 'adjudication';
      attempt: number;
      context?: ContextSummary;
    } = {
      adjudicationId,
      stage: 'adjudication' as const,
      attempt,
    };

    // Authored beats and engine facts first: no model call, no roll.
    const tried = `${adjudicationId}:${current.clarification?.answer ?? ''}`;
    if (!this.localTried.has(tried)) {
      this.localTried.add(tried);
      const local = localRuling(this.port.world, this.port.state(), current);
      const parsed = local ? AdjudicationDecisionSchema.safeParse(local.decision) : undefined;
      if (parsed?.success) {
        const result = this.submit(this.decisionCommand(key, ref, current, parsed.data));
        if (this.accepted(result)) {
          if (parsed.data.kind === 'resolve_without_roll' && parsed.data.narration) {
            this.held.set(adjudicationId, {
              text: parsed.data.narration,
              routine:
                !!local && ['open-door', 'close-door', 'move', 'already-open'].includes(local.rule),
              requireAllApplied: true,
            });
          }
          return;
        }
      }
    }

    const notes = this.retryNotes.get(`${adjudicationId}:adjudication`);
    const { context: retrieved, report } = adjudicationContext(
      this.port.world,
      this.port.state(),
      current,
      attempt,
      path,
      this.contextOptions,
    );
    const context = notes?.length ? { ...retrieved, retry: { problems: [...notes] } } : retrieved;
    meta = { ...meta, context: reportSummary(report) };
    this.logContext(meta, report, context);
    const answer = await this.call(key, meta, { stage: 'adjudication', context }, () =>
      this.provider.adjudicate(context),
    );

    if (answer.kind === 'unknown') return this.decline(ref, GIVE_UP_TECHNICAL);
    if (answer.kind === 'refused') return this.decline(ref, `${REFUSED_REASON}: ${answer.reason}`);
    if (answer.kind === 'failed') return this.retryOrGiveUp(ref, 'adjudication', 'technical');

    const parsed = parseDecision(AdjudicationDecisionSchema, answer.output);
    this.reportOutput(meta, answer, parsed);
    if (!parsed.success) {
      this.metric(meta, 'invalid');
      this.note(adjudicationId, 'adjudication', schemaProblem(parsed.error));
      return this.retryOrGiveUp(ref, 'adjudication', 'invalid');
    }
    const decision = parsed.data;
    this.reportGap(meta, decision.authoringGap);
    if (decision.kind === 'ask_clarification' && current.clarification) {
      // One question per action: a second one would stall the table.
      this.note(
        adjudicationId,
        'adjudication',
        'The player already answered one question about this action; rule on their answer now.',
      );
      return this.retryOrGiveUp(ref, 'adjudication', 'invalid');
    }
    const rejected = this.rejectedAnswers.get(`${adjudicationId}:adjudication`);
    // Decisions that do nothing but talk are told apart by their words; the rest by what they do.
    const proposal =
      decision.kind === 'decline' || decision.kind === 'ask_clarification'
        ? answerKey(decision)
        : proposalKey(decision);
    if (rejected?.has(proposal)) {
      this.metric(meta, 'repeated');
      this.note(
        adjudicationId,
        'adjudication',
        'You sent a proposal that was already rejected (reworded or not, it changes the same things). Fix the problems listed, or choose another kind of ruling.',
      );
      return this.retryOrGiveUp(ref, 'adjudication', 'invalid');
    }
    const command = this.decisionCommand(key, ref, current, decision);
    if (decision.kind === 'resolve_without_roll') {
      if (
        decision.narration &&
        this.config.combineNoRollNarration &&
        isNarrationSafe(context) &&
        adventureNarrationSafe(this.port.world, this.port.state())
      ) {
        this.held.set(adjudicationId, { text: decision.narration, requireAllApplied: true });
      }
    } else if (decision.kind === 'decline') {
      this.declineReasons.set(adjudicationId, decision.reason);
    }
    const result = this.submit(command);
    if (!this.accepted(result)) {
      this.held.delete(adjudicationId);
      this.declineReasons.delete(adjudicationId);
      this.metric(meta, 'rejected');
      this.rejectAnswer(adjudicationId, 'adjudication', proposal, result);
      await this.retryOrGiveUp(ref, 'adjudication', 'invalid');
    }
  }

  /** The session command for an adjudication decision. */
  private decisionCommand(
    key: string,
    ref: { adjudicationId: number; stage: 'adjudication'; attempt: number },
    record: AdjudicationRecord,
    decision: AdjudicationDecision,
  ): Command {
    switch (decision.kind) {
      case 'request_check': {
        if (decision.interactionId !== undefined) {
          // The session substitutes the authored check; a check sent along must match it.
          return {
            id: `${key}:commit`,
            type: 'CommitCheck',
            payload: {
              ref,
              interactionId: decision.interactionId,
              ...(decision.check ? { check: decision.check } : {}),
            },
          };
        }
        const proposed = decision.check!;
        const check: CheckSpec = {
          ...proposed,
          preconditions: normalizePreconditions(
            this.port.world,
            record.actorId,
            this.port.state(),
            proposed.preconditions,
          ),
          interpretation: this.config.rollPath === 'B' ? 'committed' : 'gm',
        };
        return { id: `${key}:commit`, type: 'CommitCheck', payload: { ref, check } };
      }
      case 'resolve_without_roll':
        return {
          id: `${key}:resolve`,
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            consequences: decision.consequences,
            purpose: decision.purpose,
            ...(decision.interactionId !== undefined
              ? { interactionId: decision.interactionId }
              : {}),
          },
        };
      case 'decline':
        return {
          id: `${key}:decline`,
          type: 'DeclineIntent',
          payload: { ref, reason: decision.reason },
        };
      case 'ask_clarification':
        return {
          id: `${key}:clarify`,
          type: 'RequestClarification',
          payload: { ref, question: decision.question },
        };
    }
  }

  private metric(
    meta: { adjudicationId: number; stage: CallStage; attempt: number },
    outcome: CallMetric['outcome'],
  ): void {
    this.onMetric({
      ...meta,
      model: this.provider.model,
      ms: 0,
      usage: NO_USAGE_METRIC,
      usd: 0,
      outcome,
    });
  }

  /** Records why an answer failed, for the next attempt's context. */
  private note(adjudicationId: number, stage: string, problem: string): void {
    const key = `${adjudicationId}:${stage}`;
    const notes = [...(this.retryNotes.get(key) ?? []), problem].slice(-RETRY_NOTES_KEPT);
    this.retryNotes.set(key, notes);
  }

  private rejectAnswer(
    adjudicationId: number,
    stage: string,
    proposal: string,
    result: SubmitResult,
  ): void {
    const key = `${adjudicationId}:${stage}`;
    const rejected = this.rejectedAnswers.get(key) ?? new Set<string>();
    rejected.add(proposal);
    this.rejectedAnswers.set(key, rejected);
    const reason =
      result.outcome === 'rejected'
        ? result.rejection.message
        : result.outcome === 'duplicate' && result.original.status === 'rejected'
          ? (result.original.rejection?.message ?? 'The answer was rejected.')
          : 'The answer was rejected.';
    this.note(adjudicationId, stage, `The engine rejected your answer: ${reason}`);
  }

  private async retryOrGiveUp(
    ref: { adjudicationId: number; stage: 'adjudication' | 'interpretation'; attempt: number },
    stage: 'adjudication' | 'interpretation',
    kind: 'technical' | 'invalid',
  ): Promise<void> {
    const key = `${ref.adjudicationId}:${stage}`;
    // Any invalid answer means the model was reachable: the problem was the ruling.
    if (kind === 'invalid' || !this.failureKinds.has(key)) this.failureKinds.set(key, kind);
    const failures = this.failed(ref.adjudicationId, stage);
    if (failures < this.config.maxAttemptsPerStage) return; // the next step starts a new attempt
    if (stage === 'adjudication') {
      if (this.failureKinds.get(key) === 'invalid' && this.clarifyInstead(ref)) return;
      return this.decline(
        ref,
        this.failureKinds.get(key) === 'technical' ? GIVE_UP_TECHNICAL : GIVE_UP_INVALID,
      );
    }
    return this.defaultOutcome(ref);
  }

  /**
   * When every answer to words addressed to someone was invalid, the safest next step is to ask
   * what the player wants from them, once: it invents no outcome, grants no knowledge and changes
   * no state, and the answer gives the GM a clearer action to rule on (post-R4b live regression).
   * Anything else, or a second time, ends as before. The rejection feedback gathered so far is kept for
   * the attempts that follow the answer.
   */
  private clarifyInstead(ref: {
    adjudicationId: number;
    stage: 'adjudication' | 'interpretation';
    attempt: number;
  }): boolean {
    const record = this.record(ref.adjudicationId);
    if (!record || record.status !== 'pending' || record.clarification) return false;
    // The session caps attempts per stage for good; the answer gets what is left of them.
    const left = MAX_ATTEMPTS_PER_STAGE - record.attempt;
    if (left <= 0) return false;
    const state = this.port.state();
    const addressed = record.targetIds
      .map((id) => state.creatures[id])
      .find((creature) => creature !== undefined && creature.faction !== 'party');
    if (!addressed) return false;
    const name = creatureName(this.port.world, state, addressed);
    const result = this.submit({
      id: `${requestKey(ref.adjudicationId, ref.stage, ref.attempt)}:fallback-clarify`,
      type: 'RequestClarification',
      payload: { ref, question: FALLBACK_CLARIFICATION.replace('{name}', name) },
    });
    if (!this.accepted(result)) return false;
    const key = `${ref.adjudicationId}:adjudication`;
    this.failures.set(key, Math.max(0, this.config.maxAttemptsPerStage - left));
    this.failureKinds.delete(key);
    // The rejection reasons and rejected proposals stay: the answer clarifies what the player
    // wants, not what the engine already refused, so the next attempt must still know both.
    return true;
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
    const { context: retrieved, report } = interpretationContext(
      this.port.world,
      this.port.state(),
      current,
      attempt,
      path,
      this.contextOptions,
    );
    const notes = this.retryNotes.get(`${adjudicationId}:interpretation`);
    const context = notes?.length ? { ...retrieved, retry: { problems: [...notes] } } : retrieved;
    const key = requestKey(adjudicationId, 'interpretation', attempt);
    const ref = { adjudicationId, stage: 'interpretation' as const, attempt };
    // Path C shares one call between interpretation and narration, so the call sees only what
    // narration may (narrationSafe). A check about GM-only declared state needs that state to be
    // interpreted: it is interpreted alone and narrated separately (ADR 0024).
    const combined =
      path === 'C' &&
      !checkNamesHiddenState(context.check, context.adventure) &&
      !checkNamesDisguisedAttitude(context.check, context.scene) &&
      !checkProseUnmasks(this.port.world, this.port.state(), context.check) &&
      !hiddenStateInNotes(context.adventure, notes);
    const safe = combined ? narrationSafe(context) : context;
    const meta = {
      adjudicationId,
      stage: combined ? ('interpret-and-narrate' as const) : ('interpretation' as const),
      attempt,
      context: reportSummary(report),
    };
    this.logContext(meta, report, safe);
    const request: ProviderRequest = combined
      ? { stage: 'interpret-and-narrate', context: safe }
      : { stage: 'interpretation', context: safe };
    const answer = await this.call(key, meta, request, () =>
      combined ? this.provider.interpretAndNarrate(safe) : this.provider.interpret(safe),
    );
    if (answer.kind === 'unknown' || answer.kind === 'refused') return this.defaultOutcome(ref);
    if (answer.kind === 'failed') return this.retryOrGiveUp(ref, 'interpretation', 'technical');

    const parsed = combined
      ? parseDecision(InterpretAndNarrateDecisionSchema, answer.output)
      : parseDecision(InterpretationDecisionSchema, answer.output);
    this.reportOutput(meta, answer, parsed);
    if (!parsed.success) {
      this.metric(meta, 'invalid');
      this.note(adjudicationId, 'interpretation', schemaProblem(parsed.error));
      return this.retryOrGiveUp(ref, 'interpretation', 'invalid');
    }
    this.reportGap(meta, parsed.data.authoringGap);
    const proposal = proposalKey(parsed.data.consequences);
    if (this.rejectedAnswers.get(`${adjudicationId}:interpretation`)?.has(proposal)) {
      this.metric(meta, 'repeated');
      this.note(
        adjudicationId,
        'interpretation',
        'You sent consequences that were already rejected, unchanged. Choose consequences inside "check.permitted"; the committed outcome for this result always fits.',
      );
      return this.retryOrGiveUp(ref, 'interpretation', 'invalid');
    }
    const result = this.submit({
      id: `${key}:resolve`,
      type: 'ResolveAdjudication',
      payload: { ref, consequences: parsed.data.consequences },
    });
    if (!this.accepted(result)) {
      this.metric(meta, 'rejected');
      this.rejectAnswer(adjudicationId, 'interpretation', proposal, result);
      return this.retryOrGiveUp(ref, 'interpretation', 'invalid');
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
      this.config.contextRichness,
    );
    const report = narrationReport(
      context,
      this.config.contextBudgetTokens,
      this.config.contextRichness,
    );
    const holder = context.audience;
    // A bluff can include private intentions. Deliver its authored response
    // without letting a second pass put that information in the NPC's mouth.
    const confirmed =
      context.adventureEnding ||
      (context.interactionText &&
        !context.unapplied &&
        ((context.roll && context.check?.skill === 'deception') ||
          (!context.roll &&
            context.intent.type === 'talk' &&
            context.outcomes.some((o) => o.kind === 'state' || o.kind === 'told'))));
    const held = confirmed ? undefined : this.held.get(adjudicationId);
    this.held.delete(adjudicationId);
    this.declineReasons.delete(adjudicationId);
    const templated =
      this.config.templateEndings &&
      (context.ending.reason === 'declined' || context.ending.status !== 'resolved');

    const shownAt = this.clock.now();
    const offer =
      context.intent.type === 'talk' &&
      !context.roll &&
      !context.interactionText &&
      negotiationSubject(context.intent.text) !== undefined &&
      context.outcomes.some((o) => o.kind === 'told');
    const ungrounded = (prose: string): string | undefined => {
      if (context.pricing && !quotesMatch(context.pricing, prose))
        return 'The quoted price differs from the agreement.';
      if (offer && omitsTerms(context, prose)) return 'It drops or changes the confirmed offer.';
      return groundingProblem(this.port.world, this.port.state(), record, prose, events, holder);
    };
    const heldProblem = held ? ungrounded(held.text) : undefined;
    if (held && heldProblem) {
      // A combined reply that contradicts the engine is not shown (docs/AI_GM_SPEC.md).
      this.onError(new Error(`Held narration not shown: ${heldProblem}`), `adj:${adjudicationId}`);
      this.metric({ adjudicationId, stage: 'narration', attempt: 0 }, 'ungrounded');
    }
    let text: string;
    let source: 'model' | 'held' | 'template';
    // Speak a single confirmed answer verbatim. A second narration pass tends to
    // repeat the NPC's gesture, invent motives and paraphrase the same fact twice.
    const answers = context.outcomes.filter((o) => o.kind === 'told');
    const answer = answers[0];
    // When tabletop rules differ from the board, keep both the rule's qualifications
    // and the implementation limit intact. Tactical advice can still use the live GM.
    const reference = context.scene.combat?.reference?.some((r) => r.implementation)
      ? combatGuidance(context)
      : undefined;
    if (confirmed || reference) {
      text = reference ?? deterministicSummary(context);
      source = 'template';
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else if (
      this.config.directDialogue &&
      holder.kind === 'party' &&
      context.ending.status === 'resolved' &&
      !context.roll &&
      !context.unapplied &&
      !context.interactionText &&
      context.objectivesCompleted.length === 0 &&
      answers.length === 1 &&
      answer &&
      !answer.private &&
      context.outcomes.every(
        (o) => o.kind === 'told' || (o.kind === 'discovery' && !o.private && o.handouts?.length),
      )
    ) {
      text = deterministicSummary({ ...context, outcomes: [answer] });
      source = 'template';
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else if (held && !heldProblem && (!held.requireAllApplied || context.unapplied === 0)) {
      text = held.text;
      source = 'held';
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else if (templated) {
      text = deterministicSummary(context);
      source = 'template';
      this.port.streamNarration(adjudicationId, holder, text, false);
    } else {
      // Streamed prose is checked sentence by sentence before anyone reads or hears it, so what
      // was shown is exactly what is committed (chat, replay and speech agree).
      source = 'model';
      text = await this.streamFromProvider(context, holder, ungrounded, report, offer);
    }
    this.onDiagnostic({ kind: 'narration', adjudicationId, source, report, context, text });
    this.port.streamNarration(adjudicationId, holder, '', true);
    this.submit({
      id: `adj:${adjudicationId}:narration:deliver`,
      type: 'DeliverNarration',
      payload: { adjudicationId, text: text.slice(0, 4000), private: holder.kind === 'character' },
    });
    const elapsed = this.clock.now() - shownAt;
    // Keep the usual pacing for voiced answers. A silent door confirmation or
    // written handout alone does not hold the table for its reading time.
    const writtenOnly =
      context.outcomes.length > 0 &&
      !context.roll &&
      !context.interactionText &&
      context.outcomes.every((o) => o.kind === 'discovery' && o.handouts?.length);
    const silent =
      (this.config.directDialogue || this.config.skipRoutinePacing) &&
      ((source === 'held' && held?.routine) || writtenOnly);
    const delay = silent ? 0 : readingTimeMs(text, this.config.pacing);
    await sleep(this.clock, Math.max(0, delay - elapsed));
    this.submit({
      id: `adj:${adjudicationId}:narration:complete`,
      type: 'CompletePresentation',
      payload: { adjudicationId },
    });
  }

  /**
   * Streams narration one complete sentence at a time, each only once the text so far passes the
   * grounding check. Prose that fails it, and anything after it, is never shown; the
   * deterministic summary follows what was already shown. On any failure the summary stands in
   * (scenario S16). Returns exactly the text that was streamed.
   */
  private async streamFromProvider(
    context: NarrationContext,
    holder: Holder,
    ungrounded: (prose: string) => string | undefined,
    report: ContextReport,
    offer: boolean,
  ): Promise<string> {
    const adjudicationId = context.adjudicationId;
    const key = `adj:${adjudicationId}:narration:1`;
    const meta = {
      adjudicationId,
      stage: 'narration' as const,
      attempt: 1,
      context: reportSummary(report),
    };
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
    let firstShownMs: number | undefined;
    let text = '';
    // A spoken offer and its accompanying handout form one answer. If the last
    // sentence fails grounding, do not leave a half-quote before the authored offer.
    const holdOffer =
      context.outcomes.some((o) => o.kind === 'told') &&
      context.outcomes.some((o) => o.kind === 'discovery' && o.handouts?.length);
    const shortReply =
      context.intent.type === 'talk' &&
      context.intent.targetIds.length === 1 &&
      context.scene.creatures.some(
        (c) => c.id === context.intent.targetIds[0] && c.publicRole && c.inRoom,
      );
    const gate = new SentenceGate(
      ungrounded,
      !!context.pricing || offer || holdOffer || shortReply,
    );
    const show = (piece: string): void => {
      if (piece.length === 0) return;
      firstShownMs ??= this.clock.now() - startedAt;
      this.port.streamNarration(adjudicationId, holder, piece, false);
    };
    const withFallback = (): string => {
      const shown = gate.shown;
      const tail = shown.trim().length > 0 ? `\n${fallback}` : fallback;
      this.port.streamNarration(adjudicationId, holder, tail, false);
      return shown + tail;
    };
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
          if (!context.pricing) show(gate.push(next.value));
        }
      } finally {
        timer.cancel();
      }
      // A price token can straddle deltas. Expand only a whole answer, then validate
      // and publish a single identical line to the transcript, speech and replay.
      if (context.pricing) gate.push(fillPrices(context.pricing, text));
      show(gate.finish());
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
        ...(firstShownMs !== undefined ? { firstShownMs } : {}),
        usage,
        usd,
        outcome: 'ok',
      });
      if (stopReason === 'refusal') throw new ProviderError('The model declined.', 'unknown');
      if (text.trim().length === 0) throw new ProviderError('Empty narration.', 'unknown');
      if (gate.problem !== undefined) {
        // Kept for diagnosis only; the player never sees the reason or the discarded prose.
        this.onError(new Error(`Narration cut: ${gate.problem}`), `adj:${adjudicationId}`);
        this.metric({ adjudicationId, stage: 'narration', attempt: 1 }, 'ungrounded');
        return withFallback();
      }
      return gate.shown;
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
      // Only checked sentences were shown; the summary follows them.
      return withFallback();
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

/**
 * Holds streamed prose until a sentence is complete, then releases it only if everything shown so
 * far passes `check`. After the first failure nothing more is released.
 */
export class SentenceGate {
  private pending = '';
  shown = '';
  problem: string | undefined;

  constructor(
    private readonly check: (prose: string) => string | undefined,
    private readonly holdUntilComplete = false,
  ) {}

  /** Adds streamed text; returns the part that may be shown now. */
  push(delta: string): string {
    if (this.problem !== undefined) return '';
    this.pending += delta;
    if (this.holdUntilComplete) return '';
    const end = lastSentenceEnd(this.pending);
    return end > 0 ? this.release(end) : '';
  }

  /** The stream ended: releases the last, possibly unterminated, sentence if it passes. */
  finish(): string {
    if (this.problem !== undefined || this.pending.length === 0) return '';
    return this.release(this.pending.length);
  }

  private release(end: number): string {
    const piece = this.pending.slice(0, end);
    const problem = this.check(this.shown + piece);
    if (problem !== undefined) {
      this.problem = problem;
      this.pending = '';
      return '';
    }
    this.pending = this.pending.slice(end);
    this.shown += piece;
    return piece;
  }
}

/** The index just past the last complete sentence (terminator, closing quotes, whitespace). */
function lastSentenceEnd(text: string): number {
  let end = 0;
  for (const match of text.matchAll(/[.!?\u2026]+["\u201d\u2019')\]]*\s+|\n+/g)) {
    end = match.index + match[0].length;
  }
  return end;
}
type PublicTerms = NonNullable<NarrationContext['pricing']>;

/** The speaker introduces a list. Only the engine can put amounts beside labels
 * or give a combined total. Keep large inventories in the full player panel. */
function priceList(terms: PublicTerms) {
  const lines = terms.amounts.map((q) => {
    const scope = q.scope === 'party' ? 'party' : 'individual';
    const kind = q.kind === 'reward' ? 'reward' : 'cost';
    const status = q.status === 'open' ? (q.canHaggle ? 'negotiable' : 'fixed') : q.status;
    return q.label + ' · ' + q.price + ' (' + scope + ' ' + kind + ', ' + status + ')';
  });
  if (lines.join('\n').length > 2400)
    lines.splice(0, lines.length, 'See Offers & prices for the full list.');
  if (terms.combined) lines.push('Total · ' + terms.combined);
  return '\n' + lines.join('\n');
}

export function fillPrices(terms: PublicTerms, text: string) {
  if (terms.amounts.length > 1) return text.trimEnd() + priceList(terms);
  return text.replace(terms.amounts[0]!.token, terms.amounts[0]!.price);
}

/** Hold the entire reply until every quoted denomination and amount is verified. */
export function quotesMatch(terms: NonNullable<NarrationContext['pricing']>, prose: string) {
  const list = terms.amounts.length > 1 ? priceList(terms) : undefined;
  if (list) {
    if (!prose.endsWith(list) || prose.length > 4000) return false;
    prose = prose.slice(0, -list.length);
    if (!prose.trim() || prose.length > 160 || /[\r\n\d]/.test(prose)) return false;
  }
  if (prose.includes('[') || prose.includes(']')) return false;
  if (
    terms.amounts.every((row) => row.status !== 'settled') &&
    /\b(?:already paid|you['’]re paid|paid (?:you|in full)|settled|hands? over|slides? (?:a|the|your)|purse|coins? (?:change|in your))\b/i.test(
      prose.replace(/\b(?:whether|when|if) you['’]re paid\b/gi, ''),
    )
  )
    return false;
  if (
    terms.amounts.every((row) => row.status !== 'accepted') &&
    /\b(?:(?:you|we|i) (?:still |already )?owe(?: (?:me|you|us))? (?:\d|the |that |this )|(?:you|we)['’]re in debt|you have to pay|payment is due\b)/i.test(
      prose,
    )
  )
    return false;
  // A zero-debt idiom can accompany a prospective price. It conveys no second quote.
  const sentence = prose.replace(
    /\bnot (?:even )?a (?:single )?(?:copper|silver|gold)(?: piece)?(?=[.!?,;]|$)/gi,
    '',
  );
  const prices =
    sentence.match(
      /(?<![a-z])(?:[-+]?\d[\d,.]*\s*)?(?:[gcsep]p|gold|copper|silver|electrum|platinum)\b/gi,
    ) ?? [];
  return list
    ? prices.length === 0
    : prices.length === 1 && prices[0].toUpperCase() === terms.amounts[0]!.price;
}
