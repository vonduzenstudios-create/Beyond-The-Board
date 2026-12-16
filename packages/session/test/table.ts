import { loadContent, type ContentBundle } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import type { Basis, Command, CommandInput, RollInput } from '@btb/protocol';
import { CommandSchema } from '@btb/protocol';
import type { CheckSpecInput, ConsequenceInput, IntentType } from '@btb/rules';
import { expect } from 'vitest';
import {
  GM_ISSUER,
  playerIssuer,
  presenceKey,
  regionIdsOf,
  SYSTEM_ISSUER,
  type GameSession,
  type SessionSetup,
  type SubmitResult,
} from '../src';
import { fixtureSession } from './helpers';

/** Fixture content with the gate between the arch and the den in another state. */
export function contentWithGate(state: 'open' | 'closed' | 'locked'): ContentBundle {
  const raw = rawContent();
  const base = adventureData();
  const objects = (base['objects'] as Record<string, unknown>[]).map((object) =>
    object['id'] === 'gate' ? { ...object, state } : object,
  );
  const result = loadContent({
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: adventureData({ objects }) }],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/** A command as a test writes it: the id is optional and filled in by the table. */
export type TableCommand = CommandInput extends infer C
  ? C extends { id: string }
    ? Omit<C, 'id'> & { id?: string }
    : never
  : never;

let ids = 0;
const nextId = (prefix: string): string => `${prefix}-${(ids += 1)}`;

/**
 * A table for scenario tests (ADR 0016): two players, a scripted GM standing in for the
 * orchestrator, and a host clock the test moves by hand. No provider, no network.
 */
export class Table {
  readonly session: GameSession;
  now = 1_000_000;

  constructor(
    options: {
      seed?: number;
      content?: ContentBundle;
      gm?: string;
      players?: SessionSetup['players'];
    } = {},
  ) {
    this.session = fixtureSession(options.seed ?? 1, {
      ...(options.content ? { content: options.content } : {}),
      ...(options.players ? { players: options.players } : {}),
    });
    this.ok(
      this.player('host', {
        type: 'SelectGameMaster',
        payload: { gameMasterId: options.gm ?? 'alpha' },
      }),
    );
  }

  get state() {
    return this.session.getState();
  }

  record(adjudicationId: number) {
    return this.state.adjudications[String(adjudicationId)]!;
  }

  advance(ms: number): void {
    this.now += ms;
  }

  private parse(command: TableCommand): Command {
    return CommandSchema.parse({ ...command, id: command.id ?? nextId(command.type) });
  }

  player(playerId: string, command: TableCommand): SubmitResult {
    return this.session.submit(playerIssuer(playerId), this.parse(command), this.now);
  }

  gm(command: TableCommand): SubmitResult {
    return this.session.submit(GM_ISSUER, this.parse(command), this.now);
  }

  system(command: Command): SubmitResult {
    return this.session.submit(SYSTEM_ISSUER, command, this.now);
  }

  ok(result: SubmitResult): SubmitResult {
    if (result.outcome === 'rejected') throw new Error(`Rejected: ${result.rejection.message}`);
    return result;
  }

  rejected(result: SubmitResult, code: string): void {
    expect(result).toMatchObject({ outcome: 'rejected', rejection: { code } });
  }

  /** Declares an intent and returns its adjudication id (or undefined if it was queued). */
  declare(
    playerId: string,
    actorId: string,
    intentType: IntentType,
    targetIds: string[],
    text = 'I try something clever.',
  ): number | undefined {
    const result = this.ok(
      this.player(playerId, {
        type: 'DeclareIntent',
        payload: { actorId, intentType, targetIds, text },
      }),
    );
    if (result.outcome !== 'accepted') return undefined;
    const declared = result.events.find((recorded) => recorded.event.type === 'IntentDeclared');
    return declared?.event.seq;
  }

  /** The basis an orchestrator would read now for this adjudication. */
  basis(adjudicationId: number): Basis {
    const record = this.record(adjudicationId);
    const entities: Record<string, number> = {};
    for (const id of [
      record.actorId,
      ...record.targetIds,
      ...record.participants.map((p) => p.characterId),
    ]) {
      entities[id] = this.state.creatures[id]?.rev ?? this.state.objects[id]!.rev;
    }
    const actor = this.state.creatures[record.actorId]!;
    const presence: Record<string, number> = {};
    for (const regionId of regionIdsOf(this.session.world, actor)) {
      const key = presenceKey(actor.locationId, regionId);
      presence[key] = this.state.presence[key] ?? 0;
    }
    const declared = this.session.world.adventure.state;
    if (declared.length === 0) return { entities, presence };
    const state = Object.fromEntries(
      declared.map((variable) => [variable.id, this.state.adventureState[variable.id]?.rev ?? 0]),
    );
    return { entities, presence, state };
  }

  /** Starts the next attempt of a stage; returns the stage reference for the answer. */
  start(adjudicationId: number, stage: 'adjudication' | 'interpretation') {
    const record = this.record(adjudicationId);
    const attempt = record.stage === stage ? record.attempt + 1 : 1;
    this.ok(
      this.gm({
        id: `adj:${adjudicationId}:${stage}:${attempt}:start`,
        type: 'StartAdjudicationAttempt',
        payload: { adjudicationId, stage, attempt, basis: this.basis(adjudicationId) },
      }),
    );
    return { adjudicationId, stage, attempt };
  }

  commit(adjudicationId: number, check: Partial<CheckSpecInput> = {}): SubmitResult {
    const ref = this.start(adjudicationId, 'adjudication');
    return this.gm({
      id: `adj:${adjudicationId}:adjudication:${ref.attempt}:commit`,
      type: 'CommitCheck',
      payload: {
        ref,
        check: {
          ability: 'charisma',
          skill: 'persuasion',
          dc: 13,
          successText: 'The guard listens.',
          failureText: 'The guard scoffs.',
          permitted: [{ category: 'npc-attitude', npcId: 'guard', maxSteps: 1 }],
          outcomes: {
            success: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
            failure: [],
          },
          ...check,
        },
      },
    });
  }

  roll(
    playerId: string,
    adjudicationId: number,
    input: RollInput = { method: 'virtual' },
    id?: string,
  ): SubmitResult {
    return this.player(playerId, {
      ...(id ? { id } : {}),
      type: 'RollCheck',
      payload: { adjudicationId, input },
    });
  }

  interpret(adjudicationId: number, consequences: ConsequenceInput[]): SubmitResult {
    const ref = this.start(adjudicationId, 'interpretation');
    return this.gm({
      id: `adj:${adjudicationId}:interpretation:${ref.attempt}:resolve`,
      type: 'ResolveAdjudication',
      payload: { ref, consequences },
    });
  }

  narrateAndComplete(
    adjudicationId: number,
    text = 'The GM describes what happens.',
  ): SubmitResult {
    this.ok(this.gm({ type: 'DeliverNarration', payload: { adjudicationId, text } }));
    return this.ok(this.gm({ type: 'CompletePresentation', payload: { adjudicationId } }));
  }

  eventTypes(result: SubmitResult): string[] {
    return result.batches.flatMap((batch) => batch.events.map((recorded) => recorded.event.type));
  }
}
