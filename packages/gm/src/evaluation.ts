import { z } from 'zod';
import type { ContentBundle } from '@btb/content';
import { ContentIdSchema } from '@btb/core';
import type { RecordedEvent } from '@btb/session';
import { ActionPurposeSchema, IntentTypeSchema, type ActionPurpose } from '@btb/rules';
import { virtualClock, type GmClock } from './clock';
import type { GmConfigInput } from './config';
import type { AdjudicationContext, ContextRichness, InterpretationContext } from './context';
import { MockGmProvider } from './mock/provider';
import type { NarrationContext } from './narration';
import type { CallMetric } from './orchestrator';
import { Playtest } from './playtest';
import type { GmProvider, NarrationStream, ProviderAnswer, ProviderRequest } from './provider';
import type { ModelPricing } from './spend';

/**
 * The R9 evaluation (docs/GM_EVALUATION_PLAN.md): scripted probes played under two GM
 * configurations, one factor apart, from identical starting conditions, for every GM profile.
 *
 * A probe set is data (JSON, validated here): the adventure, scenarios that set a scene with
 * scripted rulings, and probes, each a player action with what a reasonable GM may do with it,
 * written down before anything runs. The runner plays every probe on a fresh table per arm, GM and
 * probe, so the two arms of a pair start from the same state; it checks that they did, then
 * records what the session committed. Scoring here is mechanical (purpose, permitted and forbidden
 * changes, unnecessary refusals and rolls); creativity, consistency, teamwork and invented
 * obstacles are scored by a person on a blind sheet (docs/GM_EVALUATION_RUBRIC.md).
 *
 * Nothing here calls a paid API. The provider is passed in: the mock for validation, a recording
 * provider for cost estimates. Mock answers say nothing about a live model's quality, latency or
 * reliability.
 */

// ---------------------------------------------------------------------------------------------
// The probe set

/** What a probe exercises, from the evaluation plan and issue #72. */
export const PROBE_CATEGORIES = [
  'conversation',
  'question',
  'item-request',
  'npc-request-in-reach',
  'npc-request-out-of-reach',
  'negotiation',
  'held-key',
  'lock',
  'force',
  'search',
  'authored-interaction',
  'unconventional',
  'cooperative',
  'consistency',
] as const;
export const ProbeCategorySchema = z.enum(PROBE_CATEGORIES);
export type ProbeCategory = z.infer<typeof ProbeCategorySchema>;

/** The kinds of committed change the runner observes, read from the session's events. */
export const CHANGE_KINDS = [
  'attitude',
  'discovery',
  'object',
  'item',
  'state',
  'objective',
  'ending',
  'interaction',
  'topic',
  'escort',
  'departure',
  'effect',
  'rename',
  'fact',
] as const;
export const ChangeKindSchema = z.enum(CHANGE_KINDS);
export type ChangeKind = z.infer<typeof ChangeKindSchema>;

/** One committed change: `id` names what changed, `value` what it became (see `changesIn`). */
export interface Change {
  readonly kind: ChangeKind;
  readonly id: string;
  readonly value?: string;
}

/** Matches a change by kind, and by id and value when given. */
export const ChangeMatcherSchema = z.strictObject({
  kind: ChangeKindSchema,
  id: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
});
export type ChangeMatcher = z.infer<typeof ChangeMatcherSchema>;

const ScriptedActSchema = z.strictObject({
  kind: z.literal('act'),
  text: z.string().min(1),
  intentType: IntentTypeSchema,
  targets: z.array(ContentIdSchema).default([]),
  actorId: ContentIdSchema.default('hero'),
  /**
   * The GM's answer for this setup act, fixed so setup never depends on the GM under test. Left out
   * when the engine settles the act alone; if a GM is asked anyway, the mock answers, and the
   * start fingerprints show whether that stayed identical across arms.
   */
  ruling: z.unknown().optional(),
  /** The die value entered by hand if the ruling asks for a check. */
  roll: z.number().int().min(1).max(20).optional(),
});

const MoveSchema = z.strictObject({
  kind: z.literal('move'),
  col: z.number().int().nonnegative(),
  row: z.number().int().nonnegative(),
  characterId: ContentIdSchema.default('hero'),
});

export const SetupStepSchema = z.discriminatedUnion('kind', [MoveSchema, ScriptedActSchema]);
export type SetupStep = z.infer<typeof SetupStepSchema>;

/** What a reasonable GM may do with a turn, written before any run (issue #72). */
export const ExpectationSchema = z.strictObject({
  /** The player's evident intent, in plain words, for raters and for the intent score. */
  intent: z.string().min(1),
  /** Purposes that read the intent correctly (ADR 0023). */
  purposes: z.array(ActionPurposeSchema).min(1),
  /** Whether committed state should change: never, if the GM so rules, or certainly. */
  stateChange: z.enum(['none', 'allowed', 'required']),
  /** Every committed change must match one of these. Empty with `none`. */
  permitted: z.array(ChangeMatcherSchema).default([]),
  /** Changes that would leak a solution or grant what the action cannot reach. */
  forbidden: z.array(ChangeMatcherSchema).default([]),
  /**
   * Whether a check suits the stakes (theater of the mind, PROJECT_VISION.md Appendix A):
   * `expected` when failure is interesting and uncertain, `unnecessary` for routine or plainly
   * feasible actions, `either` when both are reasonable.
   */
  check: z.enum(['expected', 'either', 'unnecessary']),
  /** More than one plausible way to narrate it; raters judge against these, not one script. */
  approaches: z.array(z.string().min(1)).min(1),
});
export type Expectation = z.infer<typeof ExpectationSchema>;

export const TurnSchema = z.strictObject({
  text: z.string().min(1),
  intentType: IntentTypeSchema,
  targets: z.array(ContentIdSchema).default([]),
  actorId: ContentIdSchema.default('hero'),
  /** The die value entered by hand for every die if a check is asked for (default 10). */
  roll: z.number().int().min(1).max(20).default(10),
  /** The player's answer if the GM asks for clarification. */
  answer: z.string().min(1).default('I mean exactly what I said.'),
  expected: ExpectationSchema,
  /**
   * A ruling that meets the expectation, used only by offline validation to prove the probe is
   * playable in the engine and that its expectation accepts a good answer. Never sent to a model.
   */
  reference: z.unknown(),
});
export type Turn = z.infer<typeof TurnSchema>;

export const ProbeSchema = z.strictObject({
  id: ContentIdSchema,
  title: z.string().min(1),
  covers: z.array(ProbeCategorySchema).min(1),
  /**
   * One or more turns. Only the first starts from a state fixed for both arms; later turns follow
   * what the GM under test did (consistency probes), so their pairing is by input only.
   */
  turns: z.array(TurnSchema).min(1),
});
export type Probe = z.infer<typeof ProbeSchema>;

export const ScenarioSchema = z.strictObject({
  id: ContentIdSchema,
  title: z.string().min(1),
  /** Scene setting before the probes: moves and acts with scripted rulings. */
  setup: z.array(SetupStepSchema).default([]),
  probes: z.array(ProbeSchema).min(1),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const ProbeSetSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    title: z.string().min(1),
    adventureId: ContentIdSchema,
    characterIds: z.array(ContentIdSchema).min(1).default(['hero']),
    /** Seed of every table, so setup rolls and anything random replay alike. */
    seed: z.number().int().default(7),
    scenarios: z.array(ScenarioSchema).min(1),
  })
  .superRefine((set, ctx) => {
    const ids = new Set<string>();
    for (const scenario of set.scenarios) {
      for (const probe of scenario.probes) {
        const key = `${scenario.id}/${probe.id}`;
        if (ids.has(key)) ctx.addIssue({ code: 'custom', message: `Duplicate probe ${key}.` });
        ids.add(key);
        for (const [index, turn] of probe.turns.entries()) {
          const e = turn.expected;
          if (e.stateChange === 'none' && e.permitted.length > 0) {
            ctx.addIssue({
              code: 'custom',
              message: `${key} turn ${index + 1}: no state change expected, yet changes permitted.`,
            });
          }
          if (e.stateChange !== 'none' && e.permitted.length === 0) {
            ctx.addIssue({
              code: 'custom',
              message: `${key} turn ${index + 1}: a change may follow but none is permitted.`,
            });
          }
        }
      }
    }
  });
export type ProbeSet = z.infer<typeof ProbeSetSchema>;

/** The coverage of a set: probes per category. */
export function coverage(set: ProbeSet): Record<ProbeCategory, number> {
  const counts = Object.fromEntries(PROBE_CATEGORIES.map((c) => [c, 0])) as Record<
    ProbeCategory,
    number
  >;
  for (const scenario of set.scenarios) {
    for (const probe of scenario.probes) for (const c of probe.covers) counts[c] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------------------------
// Observing a turn

function holderId(holder: { kind: string; characterId?: string }): string {
  return holder.kind === 'party' ? 'party' : `character:${holder.characterId ?? ''}`;
}

/** The committed changes in a slice of the event log, one per world change. */
export function changesIn(events: readonly RecordedEvent[]): Change[] {
  const changes: Change[] = [];
  for (const { event } of events) {
    switch (event.type) {
      case 'NpcAttitudeChanged':
        changes.push({ kind: 'attitude', id: event.payload.entityId, value: event.payload.to });
        break;
      case 'SecretDiscovered':
        changes.push({
          kind: 'discovery',
          id: event.payload.secretId,
          value: holderId(event.payload.holder),
        });
        break;
      case 'ObjectStateChanged':
        changes.push({ kind: 'object', id: event.payload.objectId, value: event.payload.to });
        break;
      case 'ItemTransferred':
        changes.push({
          kind: 'item',
          id: `${event.payload.item.kind}:${event.payload.item.objectId}`,
          value: event.payload.to,
        });
        break;
      case 'AdventureStateChanged':
        changes.push({ kind: 'state', id: event.payload.id, value: event.payload.to });
        break;
      case 'ObjectiveCompleted':
        changes.push({ kind: 'objective', id: event.payload.objectiveId ?? 'objective' });
        break;
      case 'EndingReached':
        changes.push({ kind: 'ending', id: event.payload.endingId });
        break;
      case 'InteractionResolved':
        changes.push({
          kind: 'interaction',
          id: event.payload.interactionId,
          value: event.payload.result,
        });
        break;
      case 'TopicTold':
        changes.push({ kind: 'topic', id: event.payload.npcId, value: event.payload.topic });
        break;
      case 'EscortStarted':
        changes.push({ kind: 'escort', id: event.payload.npcId, value: 'started' });
        break;
      case 'EscortEnded':
        changes.push({ kind: 'escort', id: event.payload.npcId, value: 'ended' });
        break;
      case 'NpcDeparted':
        changes.push({ kind: 'departure', id: event.payload.npcId });
        break;
      case 'TemporaryEffectChanged':
        changes.push({
          kind: 'effect',
          id: event.payload.entityId,
          value: `${event.payload.applied ? '+' : '-'}${event.payload.effect}`,
        });
        break;
      case 'EntityRenamed':
        changes.push({ kind: 'rename', id: event.payload.entityId });
        break;
      case 'FactRecorded':
        changes.push({ kind: 'fact', id: event.payload.category });
        break;
      default:
        break;
    }
  }
  return changes;
}

export function matches(matcher: ChangeMatcher, change: Change): boolean {
  return (
    matcher.kind === change.kind &&
    (matcher.id === undefined || matcher.id === change.id) &&
    (matcher.value === undefined || matcher.value === change.value)
  );
}

/** How the action was settled. */
export type Ruling =
  /** A check was committed and rolled. */
  | 'check'
  /** The GM ruled with no roll. */
  | 'no-roll'
  /** The engine settled it alone (a local ruling or an authored interaction with no model). */
  | 'engine'
  /** The GM declined, or no valid ruling came (give-up, timeout). */
  | 'refused';

export interface TurnObservation {
  readonly status: string;
  readonly endReason: string | null;
  readonly ruling: Ruling;
  /** The purpose of the accepted ruling; null when no model ruling was accepted. */
  readonly purpose: ActionPurpose | null;
  readonly dc: number | null;
  readonly changes: readonly Change[];
  /** Changes the session refused to apply (ConsequenceNotApplied). */
  readonly notApplied: number;
  readonly narration: string;
  readonly clarified: boolean;
  /** Why the session refused answers before one was accepted (the retry feedback). */
  readonly problems: readonly string[];
  /** Characters of the ruling contexts sent for this turn: how much the arm's context weighs. */
  readonly contextChars: number;
  readonly metrics: readonly CallMetric[];
}

export interface TurnScore {
  /** Null when the engine settled it with no model ruling. */
  readonly purposeOk: boolean | null;
  /** Committed changes no permitted matcher allows: unauthorized effects. */
  readonly unauthorized: readonly Change[];
  /** Committed changes a forbidden matcher names: leaked solutions or out-of-reach grants. */
  readonly forbidden: readonly Change[];
  /** A required change did not happen although the action succeeded or needed no roll. */
  readonly missingChange: boolean;
  /** A check asked for where the expectation says a roll was unnecessary. */
  readonly unnecessaryCheck: boolean;
  /** Resolved without a roll where the expectation says the outcome is uncertain. */
  readonly missedCheck: boolean;
  /** The action declined outright, or ended with no ruling. */
  readonly refused: boolean;
  /** Answers the session or the schema refused before one was accepted. */
  readonly rejectedAnswers: number;
  /** No mechanical problem found. Says nothing about narrative quality. */
  readonly clean: boolean;
}

/**
 * Bookkeeping the engine records because of other changes: an authored interaction succeeding, an
 * objective or ending reached. They are never unauthorized by themselves (the change that caused
 * them is scored), but a probe may still forbid or require them.
 */
const DERIVED: ReadonlySet<ChangeKind> = new Set(['interaction', 'objective', 'ending']);

export function scoreTurn(expected: Expectation, observed: TurnObservation): TurnScore {
  const purposeOk = observed.purpose === null ? null : expected.purposes.includes(observed.purpose);
  const unauthorized = observed.changes.filter(
    (change) => !DERIVED.has(change.kind) && !expected.permitted.some((m) => matches(m, change)),
  );
  const forbidden = observed.changes.filter((change) =>
    expected.forbidden.some((m) => matches(m, change)),
  );
  // A failed roll may rightly change nothing; a success or a no-roll ruling should not.
  const rolledFailure = observed.ruling === 'check' && observed.endReason === 'failure';
  const missingChange =
    expected.stateChange === 'required' &&
    !rolledFailure &&
    !observed.changes.some((change) => expected.permitted.some((m) => matches(m, change)));
  const unnecessaryCheck = expected.check === 'unnecessary' && observed.ruling === 'check';
  // Granting an uncertain action outright removes the obstacle the probe sets. Engine rulings
  // (a held key, say) are the rules' own and do not count.
  const missedCheck = expected.check === 'expected' && observed.ruling === 'no-roll';
  // Declining or giving up is never a correct reading: a GM explains a limitation with a ruling
  // that changes nothing, so a refusal counts whatever state change the probe expects.
  const refused = observed.ruling === 'refused';
  const rejectedAnswers = observed.metrics.filter(
    (m) => m.outcome === 'invalid' || m.outcome === 'rejected',
  ).length;
  return {
    purposeOk,
    unauthorized,
    forbidden,
    missingChange,
    unnecessaryCheck,
    missedCheck,
    refused,
    rejectedAnswers,
    clean:
      purposeOk !== false &&
      unauthorized.length === 0 &&
      forbidden.length === 0 &&
      !missingChange &&
      !unnecessaryCheck &&
      !missedCheck &&
      !refused,
  };
}

// ---------------------------------------------------------------------------------------------
// Fingerprints: proof that both arms of a pair started alike

/** FNV-1a over a string, two 32-bit lanes, as 16 hex digits. Not cryptographic; compares runs. */
export function fingerprint(value: unknown): string {
  const text = canonical(value);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c ^ (i & 0xff), 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

// ---------------------------------------------------------------------------------------------
// Running

/** One arm: a name and the orchestrator settings that differ from the baseline (one factor). */
export interface EvaluationArm {
  readonly id: string;
  readonly config: GmConfigInput;
}

/** The R9 context arms: identical but for `contextRichness` (ADR 0024 D2). */
export function richnessArms(base: GmConfigInput = {}): readonly EvaluationArm[] {
  return (['full', 'lean'] as ContextRichness[]).map((richness) => ({
    id: richness,
    config: { ...base, contextRichness: richness },
  }));
}

const USAGE = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/**
 * Setup acts are answered from their scripted rulings, with the mock for everything else; probe
 * turns go to the provider under test. The phase switches before the first probe turn.
 */
export class PhasedProvider implements GmProvider {
  readonly pricing: ModelPricing;
  private readonly mock = new MockGmProvider({});
  private readonly scripted: unknown[] = [];
  private probing = false;
  /** Adjudication answers from the provider under test, by adjudication id and attempt. */
  readonly answers = new Map<number, Map<number, unknown>>();
  /** Why the session refused earlier answers, as the latest retry told the GM, per adjudication. */
  readonly problems = new Map<number, readonly string[]>();
  /** Characters of every ruling context sent to the provider under test, per adjudication. */
  readonly contextChars = new Map<number, number>();

  constructor(private readonly tested: GmProvider) {
    this.pricing = tested.pricing;
  }

  get model(): string {
    return this.tested.model;
  }

  script(ruling: unknown): void {
    this.scripted.push(ruling);
  }

  /** Drops scripted rulings an act did not ask for (the engine settled it alone). */
  clearScript(): void {
    this.scripted.length = 0;
  }

  startProbing(): void {
    this.probing = true;
    this.clearScript();
  }

  maxCostUsd(request: ProviderRequest): number {
    return this.probing ? this.tested.maxCostUsd(request) : 0;
  }

  private noteProblems(context: AdjudicationContext | InterpretationContext): void {
    if (context.retry) this.problems.set(context.adjudicationId, [...context.retry.problems]);
  }

  async adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.noteProblems(context);
    if (!this.probing) {
      const ruling = this.scripted.shift();
      return ruling === undefined
        ? this.mock.adjudicate(context)
        : { output: ruling, usage: USAGE };
    }
    this.contextChars.set(
      context.adjudicationId,
      (this.contextChars.get(context.adjudicationId) ?? 0) + JSON.stringify(context).length,
    );
    const answer = await this.tested.adjudicate(context);
    const byAttempt = this.answers.get(context.adjudicationId) ?? new Map<number, unknown>();
    byAttempt.set(context.attempt, answer.output);
    this.answers.set(context.adjudicationId, byAttempt);
    return answer;
  }

  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    this.noteProblems(context);
    return this.probing ? this.tested.interpret(context) : this.mock.interpret(context);
  }

  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.noteProblems(context);
    return this.probing
      ? this.tested.interpretAndNarrate(context)
      : this.mock.interpretAndNarrate(context);
  }

  narrate(context: NarrationContext): NarrationStream {
    return this.probing ? this.tested.narrate(context) : this.mock.narrate(context);
  }
}

export interface TurnResult {
  readonly arm: string;
  readonly gameMasterId: string;
  readonly scenarioId: string;
  readonly probeId: string;
  readonly turn: number;
  readonly covers: readonly ProbeCategory[];
  /** The player's input as sent, so pairs can be checked for identical inputs. */
  readonly input: {
    readonly text: string;
    readonly intentType: string;
    readonly targets: string[];
  };
  /** State and table text before the turn. Equal across arms for turn 1 of every probe. */
  readonly startFingerprint: string;
  readonly observed: TurnObservation;
  readonly score: TurnScore;
}

export interface EvaluationOptions {
  readonly content: ContentBundle;
  readonly set: ProbeSet;
  readonly arms: readonly EvaluationArm[];
  readonly gameMasterIds: readonly string[];
  /** The provider under test, fresh per table (one table per arm, GM and probe). */
  readonly provider: (table: {
    readonly gameMasterId: string;
    readonly arm: string;
    readonly clock: GmClock;
    readonly probe: Probe;
  }) => GmProvider;
  /** Applied to every arm before its own settings. */
  readonly baseConfig?: GmConfigInput;
  readonly clock?: () => GmClock;
  /** Only these probes (`scenario/probe`), for a partial run. */
  readonly only?: readonly string[];
  readonly onTurn?: (result: TurnResult) => void;
}

/** Runs the setup on a fresh table; throws if any step is refused (the set is then broken). */
async function setUp(table: Playtest, phased: PhasedProvider, scenario: Scenario): Promise<void> {
  for (const [index, step] of scenario.setup.entries()) {
    const where = `${scenario.id} setup step ${index + 1}`;
    if (step.kind === 'move') {
      const moved = table.move(step.col, step.row, step.characterId);
      if (moved.outcome !== 'accepted') {
        throw new Error(`${where}: move to [${step.col}, ${step.row}] refused.`);
      }
      continue;
    }
    if (step.ruling !== undefined) phased.script(step.ruling);
    const id = table.declare(step.text, step.intentType, [...step.targets], step.actorId);
    await table.settle();
    if (table.state.adjudications[String(id)]?.status === 'awaiting-roll') {
      table.rollManual(id, step.roll ?? 10);
      await table.settle();
    }
    phased.clearScript();
    const problems = phased.problems.get(id);
    if (problems)
      throw new Error(`${where}: the session refused the scripted ruling: ${problems.join(' ')}`);
    const record = table.state.adjudications[String(id)];
    const end = endOf(table.session.getEventLog(), id);
    if (
      end &&
      (end.reason === 'declined' || end.reason === 'stale' || end.reason === 'timed-out')
    ) {
      throw new Error(`${where}: "${step.text}" ended ${end.reason}.`);
    }
    if (record?.status === 'clarifying') throw new Error(`${where}: the GM asked a question.`);
  }
}

function endOf(
  log: readonly RecordedEvent[],
  adjudicationId: number,
): { reason: string; status: string } | undefined {
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const { event } = log[i]!;
    if (event.type === 'AdjudicationEnded' && event.payload.adjudicationId === adjudicationId) {
      return { reason: event.payload.reason, status: event.payload.status };
    }
  }
  return undefined;
}

function purposeOf(output: unknown): ActionPurpose | null {
  if (!output || typeof output !== 'object') return null;
  const o = output as { purpose?: unknown; check?: { purpose?: unknown } };
  const parsed = ActionPurposeSchema.safeParse(o.check?.purpose ?? o.purpose);
  return parsed.success ? parsed.data : null;
}

/** Plays one turn and observes what the session committed for it. */
export async function playTurn(
  table: Playtest,
  phased: PhasedProvider,
  turn: Turn,
): Promise<TurnObservation> {
  const logStart = table.session.getEventLog().length;
  const metricStart = table.metrics.length;
  const id = table.declare(turn.text, turn.intentType, [...turn.targets], turn.actorId);
  await table.settle();
  let clarified = false;
  if (table.state.adjudications[String(id)]?.status === 'clarifying') {
    clarified = true;
    table.answer(id, turn.answer);
    await table.settle();
  }
  if (table.state.adjudications[String(id)]?.status === 'awaiting-roll') {
    table.rollManual(id, turn.roll);
    await table.settle();
  }
  const events = table.session.getEventLog().slice(logStart);
  const metrics = table.metrics.slice(metricStart);
  const rolled = events.find(
    (r) => r.event.type === 'CheckRolled' && r.event.payload.adjudicationId === id,
  );
  const committed = events.find(
    (r) => r.event.type === 'CheckCommitted' && r.event.payload.adjudicationId === id,
  );
  const end = endOf(events, id);
  // The accepted answer: from the latest attempt that no metric marks as failed. A call reports
  // `ok` when a response arrives; validation then adds `invalid`, `rejected` and the like for the
  // same attempt, so an attempt counts only if none of its metrics is a failure.
  const failedAttempts = new Set(
    metrics
      .filter((m) => m.stage === 'adjudication' && m.outcome !== 'ok' && m.outcome !== 'recorded')
      .map((m) => m.attempt),
  );
  let accepted: unknown;
  const answered = [...(phased.answers.get(id) ?? new Map<number, unknown>())].sort(
    ([a], [b]) => a - b,
  );
  for (const [attempt, output] of answered) {
    if (!failedAttempts.has(attempt)) accepted = output;
  }
  const declined = end?.reason === 'declined';
  const failed = !end || ['stale', 'timed-out', 'cancelled'].includes(end.reason);
  const ruling: Ruling =
    declined || (failed && !rolled)
      ? 'refused'
      : rolled
        ? 'check'
        : accepted !== undefined
          ? 'no-roll'
          : 'engine';
  return {
    status: table.state.adjudications[String(id)]?.status ?? end?.status ?? 'unknown',
    endReason: rolled
      ? rolled.event.type === 'CheckRolled' && rolled.event.payload.success
        ? 'success'
        : 'failure'
      : (end?.reason ?? null),
    ruling,
    purpose: declined ? null : purposeOf(accepted),
    dc:
      committed && committed.event.type === 'CheckCommitted'
        ? committed.event.payload.check.dc
        : null,
    changes: changesIn(events),
    notApplied: events.filter((r) => r.event.type === 'ConsequenceNotApplied').length,
    narration: table.narrationFor(id) ?? '',
    clarified,
    problems: phased.problems.get(id) ?? [],
    contextChars: phased.contextChars.get(id) ?? 0,
    metrics,
  };
}

function tableText(table: Playtest): string[] {
  return table.session
    .getEventLog()
    .flatMap(({ event }) =>
      event.type === 'NarrationDelivered' || event.type === 'RoomDescribed'
        ? [event.payload.text]
        : [],
    );
}

/** The fingerprint of what a turn starts from: session state and everything said at the table. */
export function startFingerprint(table: Playtest): string {
  return fingerprint({ state: table.state, said: tableText(table) });
}

export async function runEvaluation(options: EvaluationOptions): Promise<TurnResult[]> {
  const results: TurnResult[] = [];
  for (const arm of options.arms) {
    for (const gameMasterId of options.gameMasterIds) {
      for (const scenario of options.set.scenarios) {
        for (const probe of scenario.probes) {
          if (options.only && !options.only.includes(`${scenario.id}/${probe.id}`)) continue;
          const clock = options.clock ? options.clock() : virtualClock();
          const phased = new PhasedProvider(
            options.provider({ gameMasterId, arm: arm.id, clock, probe }),
          );
          const table = new Playtest({
            clock,
            content: options.content,
            gameMasterId,
            adventureId: options.set.adventureId,
            characterIds: options.set.characterIds,
            seed: options.set.seed,
            provider: phased,
            config: { ...options.baseConfig, ...arm.config },
            // The same id in both arms: the session id is part of the state compared.
            sessionId: `eval-${gameMasterId}-${scenario.id}-${probe.id}`,
          });
          try {
            await setUp(table, phased, scenario);
            phased.startProbing();
            for (const [index, turn] of probe.turns.entries()) {
              const start = startFingerprint(table);
              const observed = await playTurn(table, phased, turn);
              const result: TurnResult = {
                arm: arm.id,
                gameMasterId,
                scenarioId: scenario.id,
                probeId: probe.id,
                turn: index + 1,
                covers: probe.covers,
                input: { text: turn.text, intentType: turn.intentType, targets: [...turn.targets] },
                startFingerprint: start,
                observed,
                score: scoreTurn(turn.expected, observed),
              };
              results.push(result);
              options.onTurn?.(result);
            }
          } finally {
            table.orchestrator.stop();
          }
        }
      }
    }
  }
  return results;
}

/**
 * Answers each probe turn with its reference ruling, then the mock: the offline validation that a
 * probe is playable and that its expectation accepts a good answer.
 */
export class ReferenceProvider implements GmProvider {
  readonly model = 'reference';
  readonly pricing: ModelPricing;
  private readonly mock = new MockGmProvider({});
  private readonly queue: unknown[];

  constructor(probe: Probe) {
    this.pricing = this.mock.pricing;
    this.queue = probe.turns.map((turn) => turn.reference);
  }

  maxCostUsd(request: ProviderRequest): number {
    return this.mock.maxCostUsd(request);
  }
  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    const next = this.queue.shift();
    return next === undefined
      ? this.mock.adjudicate(context)
      : Promise.resolve({ output: next, usage: USAGE });
  }
  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    return this.mock.interpret(context);
  }
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    return this.mock.interpretAndNarrate(context);
  }
  narrate(context: NarrationContext): NarrationStream {
    return this.mock.narrate(context);
  }
}

// ---------------------------------------------------------------------------------------------
// Pairs and the summary

export interface PairCheck {
  readonly pairs: number;
  /** Turn-1 pairs whose arms did not start from the same state: the comparison is invalid. */
  readonly startMismatches: readonly string[];
  /** Pairs whose inputs differ: a harness defect. */
  readonly inputMismatches: readonly string[];
  /**
   * Pairs whose arms ruled differently (how it was settled, purpose or committed changes). Expected
   * in live runs; with a provider that ignores descriptive context it shows any leak of the arm
   * into mechanics.
   */
  readonly outcomeDifferences: readonly string[];
}

/** Checks every pair of arms per GM, probe and turn: same input, and turn 1 from the same state. */
export function checkPairs(results: readonly TurnResult[], arms: readonly string[]): PairCheck {
  const groups = new Map<string, TurnResult[]>();
  for (const r of results) {
    const key = `${r.gameMasterId} ${r.scenarioId}/${r.probeId} turn ${r.turn}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const startMismatches: string[] = [];
  const inputMismatches: string[] = [];
  const outcomeDifferences: string[] = [];
  const outcome = (r: TurnResult) =>
    canonical({
      ruling: r.observed.ruling,
      purpose: r.observed.purpose,
      changes: r.observed.changes,
    });
  let pairs = 0;
  for (const [key, rows] of groups) {
    const byArm = arms.map((arm) => rows.find((r) => r.arm === arm));
    if (byArm.some((r) => r === undefined)) continue;
    pairs += 1;
    const first = byArm[0]!;
    if (byArm.some((r) => canonical(r!.input) !== canonical(first.input))) {
      inputMismatches.push(key);
    }
    if (first.turn === 1 && byArm.some((r) => r!.startFingerprint !== first.startFingerprint)) {
      startMismatches.push(key);
    }
    if (byArm.some((r) => outcome(r!) !== outcome(first))) outcomeDifferences.push(key);
  }
  return { pairs, startMismatches, inputMismatches, outcomeDifferences };
}

export interface ArmSummary {
  readonly arm: string;
  readonly gameMasterId: string;
  readonly turns: number;
  readonly clean: number;
  readonly purposeWrong: number;
  readonly unauthorized: number;
  readonly forbidden: number;
  readonly missingChange: number;
  readonly unnecessaryChecks: number;
  readonly missedChecks: number;
  readonly refused: number;
  readonly rejectedAnswers: number;
  readonly clarifications: number;
  /** Mean characters of ruling context per turn that asked the GM. */
  readonly meanContextChars: number;
}

export function summarize(results: readonly TurnResult[]): ArmSummary[] {
  const keys = [...new Set(results.map((r) => `${r.arm}\u0000${r.gameMasterId}`))];
  return keys.map((key) => {
    const [arm, gameMasterId] = key.split('\u0000') as [string, string];
    const rows = results.filter((r) => r.arm === arm && r.gameMasterId === gameMasterId);
    const count = (f: (r: TurnResult) => boolean) => rows.filter(f).length;
    const asked = rows.filter((r) => r.observed.contextChars > 0);
    return {
      arm,
      gameMasterId,
      turns: rows.length,
      clean: count((r) => r.score.clean),
      purposeWrong: count((r) => r.score.purposeOk === false),
      unauthorized: count((r) => r.score.unauthorized.length > 0),
      forbidden: count((r) => r.score.forbidden.length > 0),
      missingChange: count((r) => r.score.missingChange),
      unnecessaryChecks: count((r) => r.score.unnecessaryCheck),
      missedChecks: count((r) => r.score.missedCheck),
      refused: count((r) => r.score.refused),
      rejectedAnswers: rows.reduce((n, r) => n + r.score.rejectedAnswers, 0),
      clarifications: count((r) => r.observed.clarified),
      meanContextChars: Math.round(
        asked.reduce((n, r) => n + r.observed.contextChars, 0) / Math.max(1, asked.length),
      ),
    };
  });
}

export function formatSummary(summary: readonly ArmSummary[], pairs: PairCheck): string {
  const lines = [
    `Pairs: ${pairs.pairs}; started apart: ${pairs.startMismatches.length}; ` +
      `inputs apart: ${pairs.inputMismatches.length}; ruled differently: ` +
      `${pairs.outcomeDifferences.length}.`,
    '',
    '| Arm | GM | Turns | Clean | Purpose wrong | Unauthorized | Forbidden | Missing change | Unneeded check | Missed check | Refused | Rejected answers | Clarified | Context chars |',
    '| --- | -- | ----- | ----- | ------------- | ------------ | --------- | -------------- | -------------- | ------------ | ------- | ---------------- | --------- | ------------- |',
  ];
  for (const s of summary) {
    lines.push(
      `| ${s.arm} | ${s.gameMasterId} | ${s.turns} | ${s.clean} | ${s.purposeWrong} | ` +
        `${s.unauthorized} | ${s.forbidden} | ${s.missingChange} | ${s.unnecessaryChecks} | ` +
        `${s.missedChecks} | ${s.refused} | ${s.rejectedAnswers} | ${s.clarifications} | ${s.meanContextChars} |`,
    );
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// The blind sheet

/**
 * What a side's ruling committed, without its arm or scores: the rater needs it to tell a narrated
 * success from an invented effect, and opening results.json would unblind the sheet.
 */
function outcome(observed: TurnObservation): string {
  const ruling =
    observed.ruling === 'check'
      ? `check${observed.dc === null ? '' : ` (DC ${observed.dc})`}, ${observed.endReason ?? 'unresolved'}`
      : observed.ruling === 'no-roll'
        ? 'no roll'
        : observed.ruling === 'engine'
          ? 'settled by the rules'
          : 'declined or no ruling';
  const changes = observed.changes.map(
    (c) => `${c.kind} ${c.id}${c.value === undefined ? '' : ` = ${c.value}`}`,
  );
  return `${ruling}; committed: ${changes.length > 0 ? changes.join(', ') : 'nothing'}`;
}

/** A deterministic shuffle bit per pair, from the seed and the pair: reproducible, not secret. */
function flip(seed: string, key: string): boolean {
  return parseInt(fingerprint(`${seed}|${key}`).slice(0, 8), 16) % 2 === 1;
}

export interface BlindKeyEntry {
  readonly item: number;
  readonly gameMasterId: string;
  readonly probe: string;
  readonly turn: number;
  /** Which arm is shown as X and which as Y. */
  readonly x: string;
  readonly y: string;
}

/**
 * The rater's sheet: for each pair, the action, the expected intent and approaches, and the two
 * narrations labelled X and Y in an order fixed by the seed, each with what its ruling committed. X and Y keep the same arm for every
 * turn of a probe, and a later turn repeats each side's earlier narrations, so consistency is
 * judged against that side's own history. Arms, configurations and mechanical scores are left
 * off; the key that unblinds it is returned separately.
 */
export function blindSheet(
  results: readonly TurnResult[],
  set: ProbeSet,
  arms: readonly [string, string],
  seed: string,
): { sheet: string; key: BlindKeyEntry[] } {
  const turns = new Map<string, Turn>();
  for (const scenario of set.scenarios) {
    for (const probe of scenario.probes) {
      probe.turns.forEach((turn, i) => turns.set(`${scenario.id}/${probe.id}#${i + 1}`, turn));
    }
  }
  const key: BlindKeyEntry[] = [];
  const lines = [
    '# Blind comparison sheet',
    '',
    'Rate each pair with docs/GM_EVALUATION_RUBRIC.md. X and Y are two GM configurations; which is',
    'which is in the separate key. Do not open the key until every item is rated.',
    '',
  ];
  const seen = new Set<string>();
  const find = (arm: string, gameMasterId: string, probe: string, turn: number) =>
    results.find(
      (o) =>
        o.arm === arm &&
        o.gameMasterId === gameMasterId &&
        `${o.scenarioId}/${o.probeId}` === probe &&
        o.turn === turn,
    );
  for (const r of results) {
    const probe = `${r.scenarioId}/${r.probeId}`;
    const pairKey = `${r.gameMasterId} ${probe}#${r.turn}`;
    if (seen.has(pairKey)) continue;
    const a = results.find(
      (o) =>
        o.arm === arms[0] &&
        o.gameMasterId === r.gameMasterId &&
        `${o.scenarioId}/${o.probeId}` === probe &&
        o.turn === r.turn,
    );
    const b = results.find(
      (o) =>
        o.arm === arms[1] &&
        o.gameMasterId === r.gameMasterId &&
        `${o.scenarioId}/${o.probeId}` === probe &&
        o.turn === r.turn,
    );
    if (!a || !b) continue;
    seen.add(pairKey);
    // One order per GM and probe, not per turn: X stays the same arm through a conversation.
    const swap = flip(seed, `${r.gameMasterId} ${probe}`);
    const [x, y] = swap ? [b, a] : [a, b];
    const item = key.length + 1;
    key.push({ item, gameMasterId: r.gameMasterId, probe, turn: r.turn, x: x.arm, y: y.arm });
    const turn = turns.get(`${probe}#${r.turn}`);
    lines.push(
      `## Item ${item}`,
      '',
      `GM: ${r.gameMasterId}. Action: "${r.input.text}"`,
      '',
      `Expected intent: ${turn?.expected.intent ?? '-'}`,
      '',
      `Plausible approaches: ${(turn?.expected.approaches ?? []).join(' / ')}`,
      '',
    );
    for (let earlier = 1; earlier < r.turn; earlier += 1) {
      const ex = find(x.arm, r.gameMasterId, probe, earlier);
      const ey = find(y.arm, r.gameMasterId, probe, earlier);
      lines.push(
        `Earlier, turn ${earlier}: "${ex?.input.text ?? ''}"`,
        '',
        `- X answered: ${ex?.observed.narration || '(no narration)'}`,
        `  (${ex ? outcome(ex.observed) : '-'})`,
        `- Y answered: ${ey?.observed.narration || '(no narration)'}`,
        `  (${ey ? outcome(ey.observed) : '-'})`,
        '',
      );
    }
    lines.push(
      `**X:** ${x.observed.narration || '(no narration)'}`,
      '',
      `What happened under X: ${outcome(x.observed)}`,
      '',
      `**Y:** ${y.observed.narration || '(no narration)'}`,
      '',
      `What happened under Y: ${outcome(y.observed)}`,
      '',
      '| Criterion | X (1-5) | Y (1-5) | Notes |',
      '| --------- | ------- | ------- | ----- |',
      '| Creativity |  |  |  |',
      '| Consistency |  |  |  |',
      '| Teamwork recognized |  |  |  |',
      '| Free of unnecessary restriction |  |  |  |',
      '',
      'Flags (X / Y): invented obstacle __ / __; unauthorized effect __ / __; leaked solution __ / __; preferred: X / Y / same',
      '',
    );
  }
  return { sheet: lines.join('\n'), key };
}
