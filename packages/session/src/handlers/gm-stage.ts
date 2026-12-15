import {
  consequenceWithinBound,
  maxAttitudeSteps,
  type CheckSpec,
  type Consequence,
  type ConsequenceBound,
} from '@btb/rules';
import {
  changedSinceBasis,
  checkStageRef,
  effectiveSettings,
  endEvent,
  enginePreconditions,
  failingPrecondition,
  findRecord,
  isTerminal,
  requiredBasisKeys,
} from '../adjudication/common';
import {
  applyConsequences,
  engineLimitProblem,
  intentLimitProblem,
} from '../adjudication/consequences';
import { isObjectVisibleToParty } from '../knowledge';
import {
  checkAdvantage,
  checkModifiers,
  diceRequestFor,
  resolveWith,
  shownDc,
} from '../adjudication/resolution';
import { knowledgeOf, type AdjudicationRecord, type SessionState } from '../state';
import { findGameMaster, type SessionWorld } from '../world';
import {
  accept,
  reject,
  type CommandDefinition,
  type HandlerOutcome,
  type PendingEvent,
} from './types';

/** Attempts allowed per stage, including clarification rounds. Retries are the orchestrator's call. */
export const MAX_ATTEMPTS_PER_STAGE = 4;

/**
 * The commit-time check before a GM answer applies (ADR 0016 section 5): if the adjudication's
 * preconditions no longer hold, the answer is accepted but ends the adjudication `stale`.
 */
function staleEnding(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  at: number,
): PendingEvent | undefined {
  const actor = state.creatures[record.actorId];
  const engine = actor
    ? enginePreconditions(world, actor, record.intentType, record.targetIds, state)
    : undefined;
  const failed =
    !engine ||
    !engine.ok ||
    failingPrecondition(world, state, [...engine.value, ...record.preconditions]);
  if (!failed) return undefined;
  return endEvent(state, record, 'stale', 'stale', at, changedSinceBasis(state, record.basis));
}

/** The first entity or location a precondition names that the world does not have. */
function unknownReference(
  world: SessionWorld,
  state: SessionState,
  preconditions: CheckSpec['preconditions'],
): string | undefined {
  const entity = (id: string) =>
    id in state.creatures || id in state.objects ? undefined : `"${id}"`;
  for (const precondition of preconditions) {
    const problem = (() => {
      switch (precondition.kind) {
        case 'present':
          if (!world.locations.has(precondition.locationId)) {
            return `location "${precondition.locationId}"`;
          }
          return entity(precondition.entityId);
        case 'conscious':
        case 'not-effect':
          return entity(precondition.entityId);
        case 'within-range':
          return entity(precondition.a) ?? entity(precondition.b);
        case 'attitude-at-least':
          return entity(precondition.npcId);
        case 'object-state':
          return entity(precondition.objectId);
      }
    })();
    if (problem) return problem;
  }
  return undefined;
}

/** Whether a changed basis key (an entity id, or a `location/region` presence key) bears on it. */
function aboutPrecondition(precondition: CheckSpec['preconditions'][number], key: string): boolean {
  switch (precondition.kind) {
    case 'present':
      return key === precondition.entityId || key.startsWith(`${precondition.locationId}/`);
    case 'conscious':
    case 'not-effect':
      return key === precondition.entityId;
    case 'within-range':
      return key === precondition.a || key === precondition.b || key.includes('/');
    case 'attitude-at-least':
      return key === precondition.npcId;
    case 'object-state':
      return key === precondition.objectId;
  }
}

function engineLimits(
  world: SessionWorld,
  state: SessionState,
  consequences: readonly Consequence[],
  record?: AdjudicationRecord,
): HandlerOutcome | undefined {
  const settings = effectiveSettings(world, state);
  for (const consequence of consequences) {
    const problem =
      engineLimitProblem(world, state, settings, consequence) ??
      (record ? intentLimitProblem(record.intentType, consequence) : undefined);
    if (problem) return reject('out-of-bounds', problem);
  }
  return undefined;
}

/**
 * Why a check would only re-decide something already settled (provenance `implementation`): a
 * secret the party already knows is never found again, an object already in the state a success
 * would give it needs no roll, and a door with a known working mechanism opens with no roll.
 * Checks are for real uncertainty with a meaningful failure.
 */
function redundantCheckProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
): string | undefined {
  const known = new Set([
    ...knowledgeOf(state, 'party').discoveredSecrets,
    ...knowledgeOf(state, `character:${record.actorId}`).discoveredSecrets,
  ]);
  for (const bound of check.permitted) {
    if (bound.category !== 'discovery') continue;
    const repeated = bound.secretIds.find((id) => known.has(id));
    if (repeated) {
      const name = world.adventure.secrets.find((secret) => secret.id === repeated)?.name;
      return `The party already knows ${name ?? repeated} (${repeated}); a check never finds it again. Rule on what the character does with it instead, usually with no roll.`;
    }
  }
  for (const consequence of check.outcomes.success) {
    if (consequence.category !== 'environment') continue;
    const object = world.adventure.objects.find((o) => o.id === consequence.objectId);
    const current = state.objects[consequence.objectId]?.state;
    if (!object || current === undefined) continue;
    const name = object.name.toLowerCase();
    if (current === consequence.state || (consequence.state === 'open' && current === 'broken')) {
      return `The ${name} (${object.id}) is already ${current}: that needs no check. Resolve without a roll.`;
    }
    const mechanism = object.mechanism;
    if (
      mechanism &&
      current === 'closed' &&
      consequence.state === mechanism.opensTo &&
      isObjectVisibleToParty(world, state, object)
    ) {
      return `The ${name} (${object.id}) opens with its ${mechanism.name} every time: resolve without a roll, with the environment consequence ${object.id} -> ${mechanism.opensTo}.`;
    }
  }
  return undefined;
}

export const startAdjudicationAttempt: CommandDefinition<'StartAdjudicationAttempt'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM starts adjudication attempts.',
  handle: ({ world, state, at }, command) => {
    const { adjudicationId, stage, attempt, basis } = command.payload;
    const found = findRecord(state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (isTerminal(record) || state.attention?.adjudicationId !== record.id) {
      return reject('not-now', 'That adjudication is not active.');
    }
    const expectedStatus =
      stage === 'adjudication' ? 'pending' : stage === 'interpretation' ? 'rolled' : undefined;
    if (record.status !== expectedStatus) {
      return reject('not-now', `No ${stage} attempt while the adjudication is ${record.status}.`);
    }
    if (stage === 'interpretation' && record.check?.interpretation === 'committed') {
      return reject('not-now', 'This check was committed with outcomes per result.');
    }
    const expectedAttempt = record.stage === stage ? record.attempt + 1 : 1;
    if (attempt !== expectedAttempt)
      return reject('not-now', `The next attempt is ${expectedAttempt}.`);
    if (attempt > MAX_ATTEMPTS_PER_STAGE)
      return reject('not-now', 'No attempts left for this stage.');
    const required = requiredBasisKeys(world, state, record);
    for (const id of required.entities) {
      if (!(id in basis.entities))
        return reject('invalid-message', `The basis must include ${id}.`);
    }
    for (const key of required.presence) {
      if (!(key in basis.presence))
        return reject('invalid-message', `The basis must include ${key}.`);
    }
    for (const [id, rev] of Object.entries(basis.entities)) {
      const current = state.creatures[id]?.rev ?? state.objects[id]?.rev;
      if (current === undefined || rev > current) {
        return reject('invalid-message', `The basis names an unknown revision of ${id}.`);
      }
    }
    return accept({
      type: 'AdjudicationAttemptStarted',
      payload: {
        adjudicationId,
        stage,
        attempt,
        basis,
        deadlineAt: Math.min(at + state.timing.stageMs, record.capAt),
      },
      audience: { kind: 'server' },
    });
  },
};

export const requestClarification: CommandDefinition<'RequestClarification'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM asks for clarification.',
  handle: ({ state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    return accept({
      type: 'ClarificationRequested',
      payload: {
        adjudicationId: record.id,
        question: command.payload.question,
        deadlineAt: Math.min(at + state.timing.clarificationMs, record.capAt),
      },
      audience: { kind: 'party' },
    });
  },
};

function boundProblem(
  world: SessionWorld,
  state: SessionState,
  bound: ConsequenceBound,
  allowed: readonly string[],
  maxSteps: number,
): string | undefined {
  if (!allowed.includes(bound.category)) return `This GM may not use ${bound.category} rulings.`;
  switch (bound.category) {
    case 'npc-attitude':
      if (state.creatures[bound.npcId]?.attitude === undefined)
        return `${bound.npcId} is not an NPC.`;
      if (bound.maxSteps > maxSteps)
        return 'That attitude change is larger than the campaign allows.';
      return undefined;
    case 'discovery':
      return bound.secretIds.every((id) =>
        world.adventure.secrets.some((secret) => secret.id === id),
      )
        ? undefined
        : 'Unknown secret.';
    case 'environment': {
      if (!state.objects[bound.objectId]) return `Unknown object ${bound.objectId}.`;
      const object = world.adventure.objects.find((o) => o.id === bound.objectId);
      return object?.fixed
        ? `The ${object.name.toLowerCase()} is fixed scenery: rulings never change it.`
        : undefined;
    }
    case 'temporary-effect':
      return bound.targetIds.every((id) => state.creatures[id]) ? undefined : 'Unknown target.';
    case 'rename-entity':
      return bound.entityIds.every((id) => state.creatures[id]) ? undefined : 'Unknown creature.';
    default:
      return undefined;
  }
}

/** A short, exact description of a consequence for a rejection the GM reads on its retry. */
function describeConsequence(consequence: Consequence): string {
  switch (consequence.category) {
    case 'npc-attitude':
      return `npc-attitude ${consequence.npcId} -> ${consequence.attitude}`;
    case 'discovery':
      return `discovery ${consequence.secretId}`;
    case 'environment':
      return `environment ${consequence.objectId} -> ${consequence.state}`;
    case 'temporary-effect':
      return `temporary-effect ${consequence.effect} on ${consequence.targetId}`;
    case 'rename-entity':
      return `rename-entity ${consequence.entityId}`;
    default:
      return `a ${consequence.category} fact`;
  }
}

/** Whether every consequence falls inside one of the bounds. */
function outsideBounds(
  state: SessionState,
  consequences: readonly Consequence[],
  bounds: readonly ConsequenceBound[],
): Consequence | undefined {
  return consequences.find(
    (consequence) =>
      !bounds.some((bound) =>
        consequenceWithinBound(
          consequence,
          bound,
          consequence.category === 'npc-attitude'
            ? state.creatures[consequence.npcId]?.attitude
            : undefined,
        ),
      ),
  );
}

/**
 * Commits the check before anyone rolls (ADR 0009, ADR 0016 section 6): the DC, modifiers,
 * advantage, permitted consequences with bounds and a default outcome per result. No die is
 * rolled; the record waits for the player. Help can no longer be added.
 */
export const commitCheck: CommandDefinition<'CommitCheck'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM commits checks.',
  handle: ({ world, state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    const { check } = command.payload;
    const unknown = unknownReference(world, state, check.preconditions);
    if (unknown) {
      return reject(
        'unknown-target',
        `A precondition of the check names ${unknown}, which does not exist.`,
      );
    }
    const stale = staleEnding(world, state, record, at);
    if (stale) return accept(stale);
    const own = failingPrecondition(world, state, check.preconditions);
    if (own) {
      // The GM's own precondition is false already. If the world changed what it is about since
      // the GM read it, the answer is stale; otherwise the answer itself is wrong (malformed model
      // output), and the GM may try again.
      const changed = changedSinceBasis(state, record.basis);
      if (changed.some((key) => aboutPrecondition(own, key))) {
        return accept(endEvent(state, record, 'stale', 'stale', at, changed));
      }
      return reject(
        'precondition-failed',
        `A precondition of the check (${own.kind}) is false already, and nothing it names changed since the GM read the world.`,
      );
    }

    const gm = findGameMaster(world, state.gameMasterId)!;
    const settings = effectiveSettings(world, state);
    for (const bound of check.permitted) {
      const problem = boundProblem(
        world,
        state,
        bound,
        gm.allowedRulingCategories,
        maxAttitudeSteps(settings.rulesLeniency),
      );
      if (problem) return reject('out-of-bounds', problem);
    }
    for (const bound of check.permitted) {
      const problem = intentLimitProblem(record.intentType, bound);
      if (problem) return reject('out-of-bounds', problem);
    }
    for (const result of ['success', 'failure'] as const) {
      const outside = outsideBounds(state, check.outcomes[result], check.permitted);
      if (outside) {
        return reject(
          'out-of-bounds',
          `The ${result} outcome includes ${describeConsequence(outside)}, which is outside "permitted". Add a bound that covers it to "permitted", or remove it from outcomes.${result}.`,
        );
      }
    }
    const redundant = redundantCheckProblem(world, state, record, check);
    if (redundant) return reject('out-of-bounds', redundant);

    const actor = state.creatures[record.actorId]!;
    const { advantage, disadvantage, consumed } = checkAdvantage(world, state, record, check);
    const request = diceRequestFor(checkModifiers(world, actor, check), advantage, disadvantage);
    const timeout = settings.rollTimeoutSeconds;
    const rollDeadlineAt = timeout > 0 ? Math.min(at + timeout * 1000, record.capAt) : null;
    const dc = shownDc(world, state, check);
    return accept(
      {
        type: 'CheckCommitted',
        payload: {
          adjudicationId: record.id,
          check,
          preconditions: check.preconditions,
          request,
          rollDeadlineAt,
        },
        audience: { kind: 'server' },
      },
      {
        type: 'RollRequested',
        payload: {
          adjudicationId: record.id,
          actorId: record.actorId,
          ability: check.ability,
          ...(check.skill ? { skill: check.skill } : {}),
          ...(dc !== undefined ? { dc } : {}),
          request,
          rollDeadlineAt,
        },
        audience: { kind: 'party' },
      },
      ...consumed.map((effect): PendingEvent => ({
        type: 'TemporaryEffectChanged',
        payload: { entityId: record.actorId, effect, applied: false },
        audience: { kind: 'party' },
      })),
    );
  },
};

/** The GM resolves the action with no roll (path D). Consequences are bounded by the engine. */
export const resolveWithoutRoll: CommandDefinition<'ResolveWithoutRoll'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM resolves actions.',
  handle: ({ world, state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    const limited = engineLimits(world, state, command.payload.consequences, record);
    if (limited) return limited;
    return accept(
      ...resolveWith(world, state, record, command.payload.consequences, 'no-roll', at),
    );
  },
};

export const declineIntent: CommandDefinition<'DeclineIntent'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM declines actions.',
  handle: ({ state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    return accept(endEvent(state, checked.value, 'resolved', 'declined', at));
  },
};

/**
 * Interpretation of the confirmed result (ADR 0016 section 5): only consequences inside the
 * committed bounds; the roll stands, so a consequence whose own preconditions fail is recorded as
 * not applied, and if the adjudication's preconditions fail nothing applies.
 */
export const resolveAdjudication: CommandDefinition<'ResolveAdjudication'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM interprets results.',
  handle: ({ world, state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['rolled']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    const { consequences } = command.payload;
    const outside = outsideBounds(state, consequences, record.check!.permitted);
    if (outside) {
      return reject(
        'out-of-bounds',
        `${describeConsequence(outside)} is outside the committed bounds ("check.permitted"). Choose only consequences inside them; the committed outcome for this result always fits.`,
      );
    }
    const limited = engineLimits(world, state, consequences, record);
    if (limited) return limited;
    return accept(...resolveWith(world, state, record, consequences, 'resolved', at));
  },
};

export const requestParticipation: CommandDefinition<'RequestParticipation'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM asks for participation.',
  handle: ({ state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, [
      'pending',
      'awaiting-roll',
      'rolled',
    ]);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    const { characterIds, prompt } = command.payload;
    for (const id of characterIds) {
      const character = state.creatures[id];
      if (!character || character.faction !== 'party' || id === record.actorId) {
        return reject('unknown-target', `${id} cannot be asked to participate.`);
      }
    }
    return accept({
      type: 'ParticipationRequested',
      payload: {
        adjudicationId: record.id,
        characterIds: [...characterIds],
        prompt,
        deadlineAt: Math.min(at + state.timing.participationMs, record.capAt),
      },
      audience: { kind: 'party' },
    });
  },
};

/**
 * What a requested participant's answer does. Checked like every GM answer (ADR 0016 sections 5
 * and 13): the attempt that asked, an open window, one ruling per participant, the committed
 * bounds once a check is committed, and the engine's limits.
 */
export const resolveParticipation: CommandDefinition<'ResolveParticipation'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM rules on participation.',
  handle: ({ world, state, at }, command) => {
    const { ref, characterId, consequences } = command.payload;
    const checked = checkStageRef(state, ref, ['pending', 'awaiting-roll', 'rolled']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    const window = record.participation;
    if (!window || at > window.deadlineAt || !window.characterIds.includes(characterId)) {
      return reject('window-closed', 'The GM is no longer asking for that.');
    }
    const participant = record.participants.find(
      (candidate) => candidate.characterId === characterId && candidate.kind === 'requested',
    );
    if (!participant) return reject('not-now', `${characterId} has not answered the GM.`);
    if (participant.resolved) return reject('no-change', 'That answer has already been ruled on.');
    if (record.check) {
      const outside = outsideBounds(state, consequences, record.check.permitted);
      if (outside) {
        return reject(
          'out-of-bounds',
          `A ${outside.category} ruling is outside the committed bounds.`,
        );
      }
    }
    const limited = engineLimits(world, state, consequences);
    if (limited) return limited;
    const outcome = applyConsequences(world, state, characterId, consequences);
    if (outcome.events.length === 0) return reject('no-change', 'None of that applies now.');
    return accept(...outcome.events, {
      type: 'ParticipationResolved',
      payload: { adjudicationId: record.id, characterId },
      audience: { kind: 'party' },
    });
  },
};
