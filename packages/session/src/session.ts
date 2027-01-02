import { isObjectVisibleToParty } from './knowledge';
import type { Command, GameEvent, PlayerView, Rejection } from '@btb/protocol';
import { applyPending } from './adjudication/consequences';
import { progressEvents } from './adventure-state';
import { departureEvents, departuresAuthored } from './departure';
import { escortLapseEvents } from './escort';
import type { RecordedEvent } from './audience';
import { definitionFor, type PendingEvent } from './handlers';
import { authorizeIssuer, playerIssuer, type Issuer } from './issuer';
import { checkInvariants } from './invariants';
import {
  combatActionVisibility,
  encounterOnApproach,
  startEncounterEvents,
  settleCombatEvents,
} from './combat';
import {
  applyLedgerChange,
  commandFingerprint,
  emptyLedger,
  findEntry,
  recordEntry,
  type CommandLedger,
  type LedgerEntry,
  type LedgerOutcome,
} from './ledger';
import { eventsVisibleTo, projectForPlayer } from './projection';
import { applyEvent } from './reducers';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

/** One change to the command ledger, journaled with its batch (ADR 0017). */
export interface LedgerChange {
  readonly issuer: Issuer;
  readonly entry: LedgerEntry;
}

/**
 * One durable change: the events a command committed (possibly none) and the ledger entries it
 * wrote or moved. A submission produces one batch for the command itself and one more for each
 * queued action that runs because attention came free (ADR 0016 section 3). The server journals
 * each batch at its own journal position (ADR 0017).
 */
export interface CommittedBatch {
  readonly issuer: Issuer;
  readonly commandId: string;
  readonly at: number;
  readonly events: readonly RecordedEvent[];
  readonly ledgerChanges: readonly LedgerChange[];
}

export type SubmitResult =
  | {
      readonly outcome: 'accepted';
      readonly events: readonly RecordedEvent[];
      readonly batches: readonly CommittedBatch[];
    }
  /** Waiting for the GM's attention. Its final outcome arrives in a later batch. */
  | {
      readonly outcome: 'queued';
      readonly queueId: number;
      readonly events: readonly RecordedEvent[];
      readonly batches: readonly CommittedBatch[];
    }
  | {
      readonly outcome: 'rejected';
      readonly rejection: Rejection;
      readonly batches: readonly CommittedBatch[];
    }
  /** The issuer already sent this command; `original` is what happened then. Nothing changed. */
  | {
      readonly outcome: 'duplicate';
      readonly original: LedgerOutcome;
      readonly batches: readonly CommittedBatch[];
    };

/**
 * A submission computed against the current state but not yet applied. The server makes the
 * batches durable before calling `commit` (ADR 0017: never acknowledge before the journal flush).
 * Only one may be outstanding: committing after another submission was committed throws.
 */
export interface PreparedSubmission {
  readonly result: SubmitResult;
  commit(): void;
}

export interface GameSessionOptions {
  /** Run `checkInvariants` after every submission and throw on a violation (tests, development). */
  readonly assertInvariants?: boolean;
}

/**
 * The authoritative game session. Synchronous and free of I/O: transports, AI orchestration,
 * timers and persistence live outside and talk to it only through `submit` and the read methods.
 */
export interface GameSession {
  readonly world: SessionWorld;
  /**
   * Validates and, if valid, commits a command issued at host time `at`. Each submission is
   * atomic: state, event log and command ledger change together or not at all. If a handler or
   * reducer throws, nothing is committed and the error propagates to the caller.
   */
  submit(issuer: Issuer, command: Command, at: number): SubmitResult;
  /** As `submit`, but leaves applying the result to the caller (after a durable write). */
  prepare(issuer: Issuer, command: Command, at: number): PreparedSubmission;
  /** Applies a journaled batch during recovery: events through the reducers, then its ledger changes. */
  replay(batch: CommittedBatch): void;
  /** Full authoritative state. Server-side use only: never send it to a client. */
  getState(): SessionState;
  /** Every committed event with its audience, oldest first. */
  getEventLog(): readonly RecordedEvent[];
  /** Handled commands per issuer, for saves. Server-side use only. */
  getCommandLedger(): CommandLedger;
  projectFor(playerId: string): PlayerView;
  /** Events after `afterSeq` that `playerId` may see, projected for them (reconnects). */
  eventsFor(playerId: string, afterSeq: number): GameEvent[];
}

const UNAUTHORIZED: Record<'unknown-player' | 'no-gm', string> = {
  'unknown-player': 'Unknown player.',
  'no-gm': 'No Game Master is selected.',
};

interface Work {
  state: SessionState;
  ledger: CommandLedger;
  readonly log: RecordedEvent[];
  readonly batches: CommittedBatch[];
}

export function createGameSession(
  world: SessionWorld,
  initialState: SessionState,
  initialLog: readonly RecordedEvent[] = [],
  initialLedger: CommandLedger = emptyLedger(),
  options: GameSessionOptions = {},
): GameSession {
  let state = initialState;
  let ledger = initialLedger;
  const log: RecordedEvent[] = [...initialLog];

  const prepare = (issuer: Issuer, command: Command, at: number): PreparedSubmission => {
    const work: Work = { state, ledger, log: [], batches: [] };
    const result = run(world, work, issuer, command, at);
    if (options.assertInvariants) {
      const problems = checkInvariants(world, work.state, work.ledger);
      if (problems.length > 0) {
        throw new Error(`Invariants broken after ${command.type}:\n${problems.join('\n')}`);
      }
    }
    const base = state;
    let committed = false;
    return {
      result,
      commit() {
        if (committed) return;
        if (state !== base)
          throw new Error('Another submission was committed after this one was prepared');
        committed = true;
        state = work.state;
        ledger = work.ledger;
        log.push(...work.log);
      },
    };
  };

  return {
    world,
    prepare,
    submit(issuer, command, at) {
      const prepared = prepare(issuer, command, at);
      prepared.commit();
      return prepared.result;
    },
    replay(batch) {
      let next = state;
      for (const recorded of batch.events) {
        if (recorded.event.seq !== next.lastSeq + 1) {
          throw new Error(`Replay expected event ${next.lastSeq + 1}, got ${recorded.event.seq}`);
        }
        // Early journals could mark the audience without carrying it
        // into the event read by the reducer. Never infer past sight
        // from the current position.
        const event = recorded.event;
        next = applyEvent(
          next,
          event.type === 'CombatActionTaken' &&
            recorded.audience.kind === 'server' &&
            !event.payload.unseen
            ? { ...event, payload: { ...event.payload, unseen: true } }
            : event,
        );
      }
      let nextLedger = ledger;
      for (const change of batch.ledgerChanges) nextLedger = applyLedgerChange(nextLedger, change);
      state = rememberVisibleContents(world, next);
      ledger = nextLedger;
      log.push(...batch.events);
    },
    getState: () => state,
    getEventLog: () => log,
    getCommandLedger: () => ledger,
    projectFor: (playerId) => projectForPlayer(world, state, playerId),
    eventsFor: (playerId, afterSeq) =>
      eventsVisibleTo(
        world,
        state,
        log.filter((recorded) => recorded.event.seq > afterSeq),
        playerId,
      ),
  };
}

/** Handles one submission on the working copy, then runs queued actions while attention is free. */
function run(
  world: SessionWorld,
  work: Work,
  issuer: Issuer,
  command: Command,
  at: number,
): SubmitResult {
  const definition = definitionFor(command);
  const authorization = authorizeIssuer(definition.issuers, issuer, work.state);
  // An unknown player has no ledger; anything else is checked against the issuer's own ids.
  if (!authorization.ok && authorization.reason === 'unknown-player') {
    return {
      outcome: 'rejected',
      rejection: rejection('not-authorized', UNAUTHORIZED['unknown-player']),
      batches: [],
    };
  }

  const fingerprint = commandFingerprint(command);
  const previous = findEntry(work.ledger, issuer, command.id);
  if (previous) {
    if (previous.fingerprint === fingerprint) {
      return { outcome: 'duplicate', original: previous.outcome, batches: [] };
    }
    return {
      outcome: 'rejected',
      rejection: rejection(
        'command-id-conflict',
        'That command id was already used for a different command.',
      ),
      batches: [],
    };
  }

  const refuse = (refusal: Rejection): SubmitResult => {
    // System commands (timers, disconnects) have deterministic ids and are retried on every tick.
    // Recording a rejection would answer every later tick "duplicate", so a timer refused once
    // (say, the host clock stepped back) would never fire. Handlers ignore records that moved on,
    // so a repeated system id is safe without the ledger.
    if (issuer.kind === 'system') {
      return { outcome: 'rejected', rejection: refusal, batches: work.batches };
    }
    const entry: LedgerEntry = {
      commandId: command.id,
      fingerprint,
      outcome: { status: 'rejected', rejection: refusal },
    };
    work.ledger = recordEntry(work.ledger, issuer, entry);
    work.batches.push({
      issuer,
      commandId: command.id,
      at,
      events: [],
      ledgerChanges: [{ issuer, entry }],
    });
    return { outcome: 'rejected', rejection: refusal, batches: work.batches };
  };

  if (!authorization.ok) {
    return refuse(
      rejection(
        'not-authorized',
        authorization.reason === 'no-gm' ? UNAUTHORIZED['no-gm'] : definition.notPermitted,
      ),
    );
  }

  // Check duplicates and issuer authority first. Never enqueue something
  // attempted during a break or retry it as a new action on resume.
  // A skipped or expired presentation can still be streaming. Its final
  // text belongs to a settled outcome and cannot start gameplay (ADR 0016 §7).
  if (
    work.state.pausedByHost &&
    command.type !== 'SetSessionPaused' &&
    command.type !== 'DeliverNarration'
  )
    return refuse(rejection('not-now', 'The host has paused the game.'));

  // While another adjudication holds the GM's attention, consequential commands wait their turn.
  if (definition.consequential && work.state.attention !== null) {
    const characterId = definition.consequential.actingCharacter(command);
    if (characterId === undefined) {
      return refuse(rejection('not-now', 'Wait until the Game Master is free.'));
    }
    const character = work.state.creatures[characterId];
    if (!character) return refuse(rejection('unknown-target', `No character "${characterId}".`));
    if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
      return refuse(rejection('not-authorized', 'You can only act for characters you control.'));
    }
    const early = definition.consequential.beforeQueue?.(
      { world, state: work.state, issuer, at },
      command,
    );
    if (early && !early.ok) return refuse(early.rejection);
    const replaced = work.state.actionQueue.find((entry) => entry.characterId === characterId);
    const pending: PendingEvent[] = [];
    if (replaced) {
      pending.push({
        type: 'QueuedActionCancelled',
        payload: { queueId: replaced.queueId, characterId, reason: 'replaced' },
        audience: { kind: 'party' },
      });
    }
    const queueId = work.state.lastSeq + pending.length + 1;
    pending.push({
      type: 'ActionQueued',
      payload: { queueId, characterId, playerId: issuer.playerId, enqueuedAt: at, command },
      audience: { kind: 'party' },
    });
    const entry: LedgerEntry = {
      commandId: command.id,
      fingerprint,
      outcome: { status: 'queued', queueId },
    };
    const batch = commitBatch(world, work, issuer, command.id, at, pending, [{ issuer, entry }]);
    return { outcome: 'queued', queueId, events: batch.events, batches: work.batches };
  }

  const outcome = definition.handle({ world, state: work.state, issuer, at }, command);
  if (!outcome.ok) return refuse(outcome.rejection);

  const events = withOutcomes(world, work.state, outcome.events, at);
  const afterSeq = work.state.lastSeq;
  const pendingCount = events.length;
  const entry: LedgerEntry = {
    commandId: command.id,
    fingerprint,
    outcome: { status: 'accepted', afterSeq, lastSeq: afterSeq + pendingCount },
  };
  const batch = commitBatch(world, work, issuer, command.id, at, events, [{ issuer, entry }]);
  advanceQueue(world, work, at);
  return { outcome: 'accepted', events: batch.events, batches: work.batches };
}

/**
 * Applies pending events to the working copy as one batch. Queued actions that the batch cancels
 * move to their final ledger outcome in the same batch.
 */
function commitBatch(
  world: SessionWorld,
  work: Work,
  issuer: Issuer,
  commandId: string,
  at: number,
  pending: readonly PendingEvent[],
  ledgerChanges: LedgerChange[],
): CommittedBatch {
  const before = work.state;
  const committed: RecordedEvent[] = [];
  let next = work.state;
  for (const candidate of pending) {
    const event =
      candidate.type === 'CombatActionTaken'
        ? combatActionVisibility(world, next, candidate)
        : candidate;
    const full = {
      seq: next.lastSeq + 1,
      type: event.type,
      payload: event.payload,
      causedBy: commandId,
    } as GameEvent;
    next = applyEvent(next, full);
    committed.push({ event: full, audience: event.audience, issuer });
  }
  const changes = [...ledgerChanges];
  for (const recorded of committed) {
    if (recorded.event.type !== 'QueuedActionCancelled') continue;
    const cancelledId = recorded.event.payload.queueId;
    const entry = before.actionQueue.find((candidate) => candidate.queueId === cancelledId);
    if (!entry) continue;
    changes.push({
      issuer: playerIssuer(entry.playerId),
      entry: {
        commandId: entry.commandId,
        fingerprint: commandFingerprint(entry.command),
        outcome: { status: 'cancelled' },
      },
    });
  }
  let ledger = work.ledger;
  for (const change of changes) ledger = applyLedgerChange(ledger, change);
  work.state = rememberVisibleContents(world, next);
  work.ledger = ledger;
  work.log.push(...committed);
  const batch: CommittedBatch = {
    issuer,
    commandId,
    at,
    events: committed,
    ledgerChanges: changes,
  };
  work.batches.push(batch);
  return batch;
}

/**
 * When attention is free, the head of the queue runs through the normal pipeline under its
 * original issuer and id, against the current state: this is its revalidation. Repeats until a
 * command takes attention or the queue is empty (ADR 0016 section 3).
 */
function advanceQueue(world: SessionWorld, work: Work, at: number): void {
  while (work.state.attention === null && work.state.actionQueue.length > 0) {
    const head = work.state.actionQueue[0]!;
    const issuer = playerIssuer(head.playerId);
    const fingerprint = commandFingerprint(head.command);
    const release = (refusal?: Rejection): PendingEvent => ({
      type: 'QueuedActionReleased',
      payload: {
        queueId: head.queueId,
        characterId: head.characterId,
        ...(refusal ? { rejection: refusal } : {}),
      },
      audience: { kind: 'party' },
    });
    const released = applyEvent(work.state, {
      seq: work.state.lastSeq + 1,
      type: 'QueuedActionReleased',
      payload: { queueId: head.queueId, characterId: head.characterId },
    });
    const definition = definitionFor(head.command);
    const authorization = authorizeIssuer(definition.issuers, issuer, released);
    const outcome = authorization.ok
      ? definition.handle({ world, state: released, issuer, at }, head.command)
      : { ok: false as const, rejection: rejection('not-authorized', definition.notPermitted) };
    if (!outcome.ok) {
      commitBatch(
        world,
        work,
        issuer,
        head.commandId,
        at,
        [release(outcome.rejection)],
        [
          {
            issuer,
            entry: {
              commandId: head.commandId,
              fingerprint,
              outcome: { status: 'rejected', rejection: outcome.rejection },
            },
          },
        ],
      );
      continue;
    }
    const afterSeq = work.state.lastSeq;
    const events = withOutcomes(world, work.state, [release(), ...outcome.events], at);
    commitBatch(world, work, issuer, head.commandId, at, events, [
      {
        issuer,
        entry: {
          commandId: head.commandId,
          fingerprint,
          outcome: { status: 'accepted', afterSeq, lastSeq: afterSeq + events.length },
        },
      },
    ]);
  }
}

/**
 * A handler's events followed by the objectives and ending they make true (ADR 0024), and the
 * escorts they end (R6): checked after every accepted command, so walking into a region or a
 * ruling can complete one alike.
 */
function withOutcomes(
  world: SessionWorld,
  state: SessionState,
  accepted: readonly PendingEvent[],
  at: number,
): readonly PendingEvent[] {
  if (accepted.length === 0) return accepted;
  // A Hit Point correction can leave the creature whose turn or roll it is down: the fight moves
  // on past it (ADR 0035), before anything else is judged.
  const events = state.encounter
    ? [...accepted, ...settleCombatEvents(world, applyPending(state, accepted), at)]
    : accepted;
  const progress =
    world.objectives.length === 0 && world.adventure.endings.length === 0
      ? []
      : progressEvents(world, applyPending(state, events));
  // Escorts the command made impossible end with it (ADR 0024 §2, R6), after any ending it
  // reached, so a walk, a ruling or an authored outcome ends one the same way.
  const escorting =
    events.some((event) => event.type === 'EscortStarted') ||
    Object.values(state.creatures).some((creature) => creature.escortedBy !== undefined);
  const lapsed = escorting
    ? escortLapseEvents(world, applyPending(state, [...events, ...progress]))
    : [];
  // NPCs the command sent away leave the board with it (R8 engine fixes), after all of that.
  const departures = departuresAuthored(world)
    ? departureEvents(world, applyPending(state, [...events, ...progress, ...lapsed]))
    : [];
  const batch = [...events, ...progress, ...lapsed, ...departures];
  if (!state.encounter && !state.attention && world.adventure.encounters.some((e) => e.approach)) {
    for (const move of accepted) {
      if (move.type !== 'CreatureMoved') continue;
      const { entityId, locationId, path } = move.payload;
      if (state.creatures[entityId]?.faction !== 'party') continue;
      const next = applyPending(state, batch);
      const last = path.at(-1);
      const eligible = last && encounterOnApproach(world, next, locationId, last);
      if (!eligible) continue;
      const fight = startEncounterEvents(world, next, eligible, entityId, at);
      if (typeof fight !== 'string') return [...batch, ...fight];
    }
  }
  return batch;
}

function rejection(code: Rejection['code'], message: string): Rejection {
  return { code, message };
}

/** Only a completed batch can expose a container's contents. Never observe
 * intermediate states in a ruling. Replay observes the same boundaries.
 * This memory is server-only and cannot change an item's visibility or custody. */
function rememberVisibleContents(world: SessionWorld, state: SessionState): SessionState {
  let objects = state.objects;
  for (const item of world.adventure.objects) {
    if (!item.inside) continue;
    const container = objects[item.inside];
    if (
      container?.state !== 'open' ||
      container.seenContents?.includes(item.id) ||
      objects[item.id]?.carriedBy !== null ||
      !isObjectVisibleToParty(world, state, item)
    )
      continue;
    if (objects === state.objects) objects = { ...objects };
    objects[item.inside] = {
      ...container,
      seenContents: [...(container.seenContents ?? []), item.id],
    };
  }
  return objects === state.objects ? state : { ...state, objects };
}
