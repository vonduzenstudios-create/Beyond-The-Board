import type { ContentBundle } from '@btb/content';
import type { Command, RollInput } from '@btb/protocol';
import type { IntentType } from '@btb/rules';
import {
  createGameSession,
  createInitialState,
  createWorld,
  dueTimers,
  playerIssuer,
  SYSTEM_ISSUER,
  type GameSession,
  type SubmitResult,
} from '@btb/session';
import { virtualClock, type GmClock, type VirtualClock } from './clock';
import type { GmConfigInput } from './config';
import { GmOrchestrator, type CallMetric, type GmDiagnostic, type GmPort } from './orchestrator';
import { sessionPort, type NarrationChunk } from './port';
import type { GmProvider } from './provider';
import { memoryResponseStore, type ResponseStore } from './recorded';
import {
  memorySpendStore,
  SpendLedger,
  SpendLimitsSchema,
  type SpendLimits,
  type SpendStore,
} from './spend';

/**
 * A single-player table on a virtual clock: one session, one player, the orchestrator and a
 * provider. Used by tests and the benchmark to play the playtest scenario without a browser.
 */
export const PLAYTEST_PLAYER = 'player';
export const PLAYTEST_ADVENTURE = 'proving-grounds';

export interface PlaytestOptions {
  readonly content: ContentBundle;
  readonly gameMasterId: string;
  readonly provider: GmProvider;
  readonly config?: GmConfigInput;
  readonly seed?: number;
  readonly adventureId?: string;
  readonly characterIds?: readonly string[];
  readonly limits?: Partial<SpendLimits>;
  /**
   * Share a virtual clock with a provider that simulates latency, or pass a real clock for a
   * provider that takes real time (the live benchmark): waits then really wait.
   */
  readonly clock?: VirtualClock | GmClock;
  /** Where spend is recorded; the live benchmark passes the server's durable store. */
  readonly spendStore?: SpendStore;
  /** Session id in spend records; unique per run when the store is shared. */
  readonly sessionId?: string;
}

function isVirtual(clock: GmClock): clock is VirtualClock {
  return 'runAll' in clock;
}

export interface GmRestart {
  readonly provider: GmProvider;
  /** Wraps the port, for example to simulate a crash between recording and submitting. */
  readonly wrapPort?: (port: GmPort) => GmPort;
}

let commandCounter = 0;

export class Playtest {
  readonly clock: GmClock;
  readonly session: GameSession;
  orchestrator: GmOrchestrator;
  spend: SpendLedger;
  /** Durable on a server; shared across simulated restarts here. */
  readonly spendStore: SpendStore;
  readonly responses: ResponseStore = memoryResponseStore();
  private readonly options: PlaytestOptions;
  readonly narration: NarrationChunk[] = [];
  readonly metrics: CallMetric[] = [];
  /** Server-side diagnostics (ADR 0024, R4b): contexts, narration and authoring gaps. */
  readonly diagnostics: GmDiagnostic[] = [];
  readonly errors: unknown[] = [];

  constructor(options: PlaytestOptions) {
    this.clock = options.clock ?? virtualClock();
    this.spendStore = options.spendStore ?? memorySpendStore();
    const world = createWorld(options.content, options.adventureId ?? PLAYTEST_ADVENTURE);
    this.session = createGameSession(
      world,
      createInitialState(world, {
        sessionId: options.sessionId ?? `playtest-${options.gameMasterId}`,
        seed: options.seed ?? 7,
        players: [
          {
            playerId: PLAYTEST_PLAYER,
            displayName: 'Tester',
            isHost: true,
            characterIds: [...(options.characterIds ?? ['hero'])],
          },
        ],
      }),
      [],
      undefined,
      { assertInvariants: true },
    );
    this.options = options;
    this.spend = this.ledger();
    this.orchestrator = this.gm({ provider: options.provider });
    this.player({ type: 'SelectGameMaster', payload: { gameMasterId: options.gameMasterId } });
  }

  private ledger(): SpendLedger {
    return new SpendLedger(
      this.spendStore,
      SpendLimitsSchema.parse(this.options.limits ?? {}),
      this.session.getState().sessionId,
      () => this.clock.now(),
    );
  }

  private gm(restart: GmRestart): GmOrchestrator {
    const port = sessionPort(this.session, this.clock, (chunk) => this.narration.push(chunk));
    return new GmOrchestrator(restart.wrapPort ? restart.wrapPort(port) : port, {
      provider: restart.provider,
      clock: this.clock,
      spend: this.spend,
      responses: this.responses,
      ...(this.options.config ? { config: this.options.config } : {}),
      onError: (error) => this.errors.push(error),
      onMetric: (metric) => this.metrics.push(metric),
      onDiagnostic: (entry) => this.diagnostics.push(entry),
    });
  }

  /** Simulates a crash and restart of the GM side: stores survive, memory does not. */
  restartGm(restart: GmRestart): void {
    this.orchestrator.stop();
    this.spend = this.ledger();
    this.orchestrator = this.gm(restart);
    this.orchestrator.recover();
  }

  /** Starts a GM with a different port or provider without a restart (no recovery). */
  replaceGm(restart: GmRestart): void {
    this.orchestrator.stop();
    this.orchestrator = this.gm(restart);
    this.orchestrator.notify();
  }

  /** The virtual clock, for tests that move time by hand. */
  get virtual(): VirtualClock {
    if (!isVirtual(this.clock)) throw new Error('This table runs on a real clock.');
    return this.clock;
  }

  get state() {
    return this.session.getState();
  }

  /** Submits a player command at the current virtual time and lets the GM react. */
  player(command: Omit<Command, 'id'> & { id?: string }): SubmitResult {
    commandCounter += 1;
    const full = { ...command, id: command.id ?? `cmd-${commandCounter}` } as Command;
    const result = this.session.submit(playerIssuer(PLAYTEST_PLAYER), full, this.clock.now());
    this.orchestrator.notify();
    return result;
  }

  declare(
    text: string,
    intentType: IntentType,
    targetIds: string[] = [],
    actorId = 'hero',
  ): number {
    const result = this.player({
      type: 'DeclareIntent',
      payload: { actorId, intentType, targetIds, text },
    });
    if (result.outcome !== 'accepted') {
      throw new Error(`Intent not accepted: ${JSON.stringify(result)}`);
    }
    const declared = result.events.find((recorded) => recorded.event.type === 'IntentDeclared');
    if (!declared) throw new Error('No intent was declared.');
    return declared.event.seq;
  }

  roll(adjudicationId: number, input: RollInput = { method: 'virtual' }): SubmitResult {
    return this.player({ type: 'RollCheck', payload: { adjudicationId, input } });
  }

  /** Enters real dice by hand: every requested die shows `value` (capped at its sides). */
  rollManual(adjudicationId: number, value: number): SubmitResult {
    const request = this.state.adjudications[String(adjudicationId)]?.request;
    if (!request) throw new Error('No roll is requested.');
    const dice = request.terms.flatMap((term) =>
      Array.from({ length: term.count }, () => ({
        sides: term.sides,
        value: Math.min(value, term.sides),
      })),
    );
    return this.roll(adjudicationId, { method: 'manual', dice });
  }

  answer(adjudicationId: number, text: string, targetIds?: string[]): SubmitResult {
    return this.player({
      type: 'AnswerClarification',
      payload: { adjudicationId, text, ...(targetIds ? { targetIds } : {}) },
    });
  }

  move(col: number, row: number, characterId = 'hero'): SubmitResult {
    return this.player({
      type: 'MoveCharacter',
      payload: { characterId, destination: { col, row } },
    });
  }

  /** Runs the GM and the session's own timers until nothing more happens on its own. */
  async settle(): Promise<void> {
    for (let i = 0; i < 1000; i += 1) {
      if (isVirtual(this.clock)) await this.clock.runAll();
      else await this.orchestrator.idle();
      const due = dueTimers(this.state, this.clock.now());
      for (const command of due) this.session.submit(SYSTEM_ISSUER, command, this.clock.now());
      if (due.length > 0) {
        this.orchestrator.notify();
        continue;
      }
      if (!this.orchestrator.busy) return;
    }
    throw new Error('The playtest did not settle.');
  }

  /** The adjudication's narration as committed. */
  narrationFor(adjudicationId: number): string | undefined {
    for (const recorded of this.session.getEventLog()) {
      const event = recorded.event;
      if (event.type === 'NarrationDelivered' && event.payload.adjudicationId === adjudicationId) {
        return event.payload.text;
      }
    }
    return undefined;
  }
}
