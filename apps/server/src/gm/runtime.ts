import {
  GmOrchestrator,
  hostPort,
  INSTANT,
  LIFELIKE,
  MockGmProvider,
  SpendLedger,
  watchIntroductions,
  type CallMetric,
  type GmClock,
  type GmProvider,
  type ResponseStore,
  type SpendStore,
  type GmDiagnostic,
} from '@btb/gm';
import type { ServerInfo } from '@btb/protocol';
import type { SessionHost } from '@btb/session';
import type { GmServerConfig, Profile } from './config';

/**
 * The GM on the game server: one orchestrator for the hosted session, driven by the provider of
 * the selected profile, with one durable spend ledger for the whole process (ADR 0021).
 *
 * The host may switch profiles (mock, Haiku, Sonnet) between actions; the switch applies to the
 * next GM call. Paid profiles are offered only when the server found credentials and valid prices
 * for them at start-up.
 */
export interface ServerGmOptions {
  readonly config: GmServerConfig;
  readonly spend: SpendStore;
  /** Builds the provider for a paid profile; never called for an unavailable one. */
  readonly paidProvider: (
    profileId: string,
    profile: Extract<Profile, { provider: 'anthropic' }>,
  ) => GmProvider;
  /** Why a profile cannot be used (no credentials, failed preflight), by profile id. */
  readonly unavailable: Readonly<Record<string, string>>;
  readonly initialProfile: string;
  readonly clock: GmClock;
  readonly log?: (line: string) => void;
}

export class ServerGm {
  readonly ledger: SpendLedger;
  private readonly options: ServerGmOptions;
  private readonly log: (line: string) => void;
  private profileId: string;
  private provider: GmProvider;
  private orchestrator: GmOrchestrator | undefined;
  private canStartStage: () => boolean = () => true;
  private host: SessionHost | undefined;
  private responses: ResponseStore | undefined;
  private diagnostics: ((entry: GmDiagnostic, profile: string) => void) | undefined;
  private unsubscribe: (() => void) | undefined;
  private readonly infoListeners = new Set<() => void>();

  constructor(options: ServerGmOptions) {
    this.options = options;
    this.log = options.log ?? (() => undefined);
    this.ledger = new SpendLedger(
      options.spend,
      options.config.limits,
      // Set by `attach` for each hosted session.
      '',
      () => options.clock.now(),
    );
    const problem = this.problemWith(options.initialProfile);
    if (problem) throw new Error(`GM profile "${options.initialProfile}": ${problem}`);
    this.profileId = options.initialProfile;
    this.provider = this.build(options.initialProfile);
  }

  /** The current profile id. */
  get profile(): string {
    return this.profileId;
  }

  private problemWith(profileId: string): string | undefined {
    if (!Object.hasOwn(this.options.config.profiles, profileId)) return 'not configured';
    const profile = this.options.config.profiles[profileId]!;
    const round = this.options.config.limits.round;
    // A playtest round names the models it may use; any other paid profile waits (the ledger
    // refuses its requests too).
    if (
      profile.provider === 'anthropic' &&
      round?.models &&
      !round.models.includes(profile.model)
    ) {
      return 'not part of the current playtest round';
    }
    return this.options.unavailable[profileId];
  }

  private build(profileId: string): GmProvider {
    const profile = this.options.config.profiles[profileId]!;
    if (profile.provider === 'mock') {
      const clock = this.options.clock;
      return new MockGmProvider({
        latency: profile.latency === 'instant' ? INSTANT : LIFELIKE,
        delay: (ms) => clock.after(ms).done,
      });
    }
    return this.options.paidProvider(profileId, profile);
  }

  /**
   * Runs the GM for a session host. On a restart (`recover`), reservations left open become
   * unknown outcomes and are never resent (S22); recorded responses are reused (S21).
   */
  attach(
    host: SessionHost,
    responses: ResponseStore,
    sessionId: string,
    recover: boolean,
    diagnostics?: (entry: GmDiagnostic, profile: string) => void,
    canStartStage: () => boolean = () => true,
  ): void {
    this.detach();
    this.canStartStage = canStartStage;
    this.host = host;
    this.responses = responses;
    this.diagnostics = diagnostics;
    this.ledger.startSession(sessionId);
    this.orchestrator = this.createOrchestrator();
    const stopNotify = host.onCommitted(() => this.orchestrator?.notify());
    const stopIntroductions = watchIntroductions(host);
    this.unsubscribe = () => {
      stopNotify();
      stopIntroductions();
    };
    if (recover) {
      const unknown = this.ledger.recover();
      if (unknown.length > 0) {
        this.log(
          `[gm] ${unknown.length} request(s) had no recorded response after the restart; ` +
            'counted at their reserved cost and not resent.',
        );
      }
    }
    this.orchestrator.notify();
  }

  /** A saved pending stage may now proceed. The original orchestrator retains all reservations. */
  playerJoined(): void {
    this.orchestrator?.notify();
  }

  private createOrchestrator(): GmOrchestrator {
    if (!this.host || !this.responses) throw new Error('No session is attached.');
    return new GmOrchestrator(hostPort(this.host), {
      provider: this.provider,
      canStartStage: this.canStartStage,
      clock: this.options.clock,
      spend: this.ledger,
      responses: this.responses,
      // A confirmed topic may answer just one part of a conversation. Let live GMs
      // play the whole reply from the safe, committed facts, even on a single tell.
      config: {
        ...this.options.config.orchestrator,
        directDialogue: this.options.config.profiles[this.profileId]!.provider === 'mock',
        skipRoutinePacing: true,
      },
      onError: (error, where) =>
        this.log(`[gm] ${where}: ${error instanceof Error ? error.message : String(error)}`),
      onMetric: (metric) => {
        this.log(formatMetric(this.profileId, metric));
        this.emitInfo();
      },
      onDiagnostic: (entry) => {
        // Server-only (ADR 0024, R4b): written beside the session, never sent to a client.
        if (entry.kind === 'provider-output') {
          this.log(
            `[gm] answer #${entry.adjudicationId} ${entry.stage} try ${entry.attempt}: ${entry.problem}${entry.paths.length > 0 ? ` (null read as absent: ${entry.paths.join(', ')})` : ''}${entry.issues.length > 0 ? ` (${entry.issues.join('; ')})` : ''}${entry.stopReason ? `, stop ${entry.stopReason}` : ''}`,
          );
        }
        if (entry.kind === 'authoring-gap') {
          this.log(`[gm] authoring gap #${entry.adjudicationId} ${entry.stage}: ${entry.note}`);
        }
        this.diagnostics?.(entry, this.profileId);
      },
    });
  }

  /** Stops the GM (before a new game or shutdown). Calls in flight still settle their cost. */
  detach(): void {
    this.orchestrator?.stop();
    this.orchestrator = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /** Switches the model for the next GM call. Refused while the GM is working on an action. */
  select(profileId: string): { ok: true } | { ok: false; reason: string } {
    const problem = this.problemWith(profileId);
    if (problem) return { ok: false, reason: `That GM model cannot be used: ${problem}.` };
    if (profileId === this.profileId) return { ok: true };
    const busy =
      (this.orchestrator?.busy ?? false) ||
      (this.host?.session.getState().attention ?? null) !== null;
    if (busy) {
      return { ok: false, reason: 'Wait until the GM has finished the current action.' };
    }
    this.profileId = profileId;
    this.provider = this.build(profileId);
    if (this.host) {
      this.orchestrator?.stop();
      this.orchestrator = this.createOrchestrator();
      this.orchestrator.notify();
    }
    this.log(`[gm] now using ${this.describe(profileId)}`);
    this.emitInfo();
    return { ok: true };
  }

  describe(profileId = this.profileId): string {
    const profile = this.options.config.profiles[profileId];
    if (!profile) return profileId;
    return profile.provider === 'mock'
      ? profile.label
      : `${profile.label} (${profile.model}, paid)`;
  }

  /** The GM and spend part of the server info; the server adds its adventures. */
  info(): Omit<ServerInfo, 'adventures'> {
    const profiles = this.options.config.profiles;
    const current = profiles[this.profileId]!;
    const totals = this.ledger.totals();
    const limits = this.ledger.configuredLimits;
    return {
      gm: {
        profile: this.profileId,
        label: current.label,
        model: this.provider.model,
        paid: current.provider !== 'mock',
        choices: Object.entries(profiles).map(([id, profile]) => {
          const problem = this.problemWith(id);
          return {
            profile: id,
            label: profile.label,
            paid: profile.provider !== 'mock',
            ...(problem ? { unavailable: problem } : {}),
          };
        }),
      },
      spend: {
        monthUsd: totals.monthUsd,
        dayUsd: totals.dayUsd,
        sessionUsd: totals.sessionUsd,
        unknownUsd: totals.unknownUsd,
        monthlyLimitUsd: limits.monthlyUsd,
        dailyLimitUsd: limits.dailyUsd,
        sessionLimitUsd: limits.sessionUsd,
        warnings: this.ledger.warnings(),
      },
    };
  }

  onInfoChange(listener: () => void): () => void {
    this.infoListeners.add(listener);
    return () => this.infoListeners.delete(listener);
  }

  private emitInfo(): void {
    for (const listener of this.infoListeners) listener();
  }

  /** Resolves once no GM call is running (tests). */
  async idle(): Promise<void> {
    await this.orchestrator?.idle();
  }
}

/** One console line per provider call: what it cost and how long it took. */
export function formatMetric(profile: string, metric: CallMetric): string {
  const u = metric.usage;
  const parts = [
    `[gm] ${profile} #${metric.adjudicationId} ${metric.stage} try ${metric.attempt}: ${metric.outcome}`,
    `${Math.round(metric.ms)} ms`,
  ];
  if (metric.firstTokenMs !== undefined)
    parts.push(`first token ${Math.round(metric.firstTokenMs)} ms`);
  if (metric.context) {
    const c = metric.context;
    parts.push(
      `context ~${c.estimatedTokens}/${c.budgetTokens} tok ${c.richness}` +
        (c.omitted > 0 ? `, ${c.omitted} trimmed` : '') +
        (c.overBudget ? ', over budget' : ''),
    );
  }
  if (metric.outcome === 'ok' || metric.outcome === 'recorded') {
    parts.push(
      `tokens in ${u.inputTokens} cache-read ${u.cacheReadTokens} cache-write ${u.cacheWriteTokens} out ${u.outputTokens}`,
      `USD ${metric.usd.toFixed(5)}`,
    );
  }
  return parts.join(', ');
}
