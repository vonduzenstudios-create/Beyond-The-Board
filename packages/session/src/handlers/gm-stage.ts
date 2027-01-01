import { offerRequest } from '../offers';
import { payTactic } from './tactical-ruling';
import { guidedCheck, effectOn } from '../combat-tools';
import { checkStakes } from '../adjudication/stakes';
import { npcTopic } from '@btb/content';
import {
  consequenceWithinBound,
  ENGINE_CATEGORIES,
  itemKey,
  maxAttitudeSteps,
  purposeProblem,
  type ActionPurpose,
  type CheckSpec,
  type ObjectState,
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
  expiredCombatChoice,
  findRecord,
  isTerminal,
  requiredBasisKeys,
  stateBasisKey,
} from '../adjudication/common';
import {
  applyConsequences,
  dealsWith,
  applicabilityProblem,
  engineLimitProblem,
  intentLimitProblem,
  type ApplyHow,
} from '../adjudication/consequences';
import { objectReachProblem } from '../access';
import { shownName } from '../disguise';
import { stateRev, stateRulingProblem, stateVariable } from '../adventure-state';
import { isObjectVisibleToParty, regionIdsOf } from '../knowledge';
import {
  checkAdvantage,
  checkModifiers,
  diceRequestFor,
  resolveWith,
  shownDc,
} from '../adjudication/resolution';
import {
  authoredCheckSpec,
  authoredDc,
  authoredOutcomes,
  findInteraction,
  interactionUseProblem,
  sameOutcomes,
  shadowedInteraction,
} from '../interactions';
import { knowledgeOf, type AdjudicationRecord, type SessionState } from '../state';
import { isConscious } from '../vitality';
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
        case 'state-is':
          return stateVariable(world, precondition.id) ? undefined : `state "${precondition.id}"`;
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
    case 'state-is':
      return key === stateBasisKey(precondition.id);
  }
}

/**
 * Rejection messages say which kind of problem it is (ADR 0023), so a retry fixes the right thing:
 * a permission the GM does not have, a bound the answer exceeds, an effect that does not follow
 * from what the actor is doing, or a change the world as it is now does not allow.
 */
export const PROBLEM_LABELS = {
  permission: 'Not permitted',
  bound: 'Exceeds a bound',
  purpose: 'Does not follow from the action',
  world: 'Not possible now',
  repeat: 'Repeats a settled check',
} as const;

function labelled(kind: keyof typeof PROBLEM_LABELS, message: string): string {
  return `${PROBLEM_LABELS[kind]}: ${message}`;
}

function engineLimits(
  world: SessionWorld,
  state: SessionState,
  consequences: readonly Consequence[],
  record?: AdjudicationRecord,
  purpose?: ActionPurpose,
): HandlerOutcome | undefined {
  const settings = effectiveSettings(world, state);
  for (const consequence of consequences) {
    const permission = engineLimitProblem(world, state, settings, consequence);
    if (permission) {
      const kind = /larger than/.test(permission) ? 'bound' : 'permission';
      return reject('out-of-bounds', labelled(kind, permission));
    }
    const intent =
      (record ? intentLimitProblem(record.intentType, consequence) : undefined) ??
      (purpose
        ? purposeProblem(purpose, {
            category: consequence.category,
            state: consequence.category === 'environment' ? consequence.state : undefined,
          })
        : undefined);
    if (intent) {
      return reject(
        'out-of-bounds',
        labelled('purpose', `${describeConsequence(consequence)}: ${intent}`),
      );
    }
  }
  return undefined;
}

/**
 * Tries the consequences against the world as it is now, in order, as they would apply (ADR
 * 0023): the first that cannot happen, with why. Consequences that are already so are harmless.
 */
function worldProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  record: AdjudicationRecord,
  consequences: readonly Consequence[],
  how: ApplyHow,
  authored = false,
  purpose?: ActionPurpose,
  result?: 'success' | 'failure',
): string | undefined {
  const outcome = applyConsequences(world, state, actorId, consequences, {
    targetIds: record.targetIds,
    how,
    ...(authored ? { authored: true } : {}),
    ...(purpose ? { purpose } : {}),
    ...(result ? { result } : {}),
  });
  const failed = outcome.notApplied.find((item) => item.kind === 'impossible');
  if (!failed) return undefined;
  return labelled(
    'world',
    `${describeConsequence(failed.consequence)}. ${failed.reason} Nothing was applied: propose only what the action can do, or explain the limitation to the player with no consequence.`,
  );
}

/**
 * Why a check would only re-decide something already settled (provenance `implementation`): a
 * secret the party already knows is never found again, an object already in the state a success
 * would give it needs no roll, and a door with a known working mechanism opens with no roll.
 * Checks are for real uncertainty with a meaningful failure.
 */
/** A creature as the table knows it: a disguised one by its disguise (ADR 0024, R5). */
function nameOfCreature(world: SessionWorld, state: SessionState, id: string): string {
  const creature = state.creatures[id];
  return creature ? shownName(world, state, creature) : id;
}

/**
 * A check that exists only to unlock what the actor's own key already unlocks (R4b playtest
 * finding, provenance `implementation` after SRD 5.2.1: a lock yields to its key). It counts what
 * the check commits to and what interpretation may choose (`permitted`), so a bound cannot carry
 * the unlock either. A check with purpose "force" (the player chose to pick or force the lock),
 * or one that also decides anything else, a genuine further obstacle, stands.
 */
function keyedUnlockProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
): string | undefined {
  if (check.purpose === 'force') return undefined;
  const settledByKey = (objectId: string, to: ObjectState): boolean =>
    state.objects[objectId]?.state === 'locked' &&
    (to === 'closed' || to === 'open') &&
    applicabilityProblem(
      world,
      state,
      record.actorId,
      { category: 'environment', objectId, state: to },
      { targetIds: record.targetIds, how: 'no-roll' },
    ) === undefined;
  const changes = [
    ...check.outcomes.success.map((consequence) =>
      consequence.category === 'environment'
        ? { objectId: consequence.objectId, states: [consequence.state] }
        : undefined,
    ),
    ...check.permitted.map((bound) =>
      bound.category === 'environment'
        ? { objectId: bound.objectId, states: bound.states }
        : undefined,
    ),
  ];
  if (changes.length === 0 || changes.some((change) => change === undefined)) return undefined;
  const unlocks = changes.filter((change) =>
    change!.states.some((to) => settledByKey(change!.objectId, to)),
  );
  // Every change the check could make is to a lock the actor's key settles, or leaves it locked.
  const onlyThose = changes.every(
    (change) =>
      unlocks.some((unlock) => unlock!.objectId === change!.objectId) &&
      change!.states.every((to) => to === 'locked' || settledByKey(change!.objectId, to)),
  );
  const first = unlocks[0];
  if (!first || !onlyThose) return undefined;
  const object = world.adventure.objects.find((o) => o.id === first.objectId);
  const name = object?.name.toLowerCase() ?? first.objectId;
  return `${nameOfCreature(world, state, record.actorId)} holds the key to the ${name} (${first.objectId}) and can reach its lock: unlocking it needs no check. Resolve without a roll with the environment consequence ${first.objectId} -> closed (open only if the player also opens it). Picking or forcing the lock instead is a check only when the player chose to (purpose "force").`;
}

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
  const keyed = keyedUnlockProblem(world, state, record, check);
  if (keyed) return keyed;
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
    for (const [id, rev] of Object.entries(basis.state ?? {})) {
      if (!stateVariable(world, id) || rev > stateRev(state, id)) {
        return reject('invalid-message', `The basis names an unknown revision of state ${id}.`);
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
  if (!ENGINE_CATEGORIES.has(bound.category) && !allowed.includes(bound.category))
    return `This GM may not use ${bound.category} rulings.`;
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
    case 'custody': {
      for (const item of bound.items) {
        const object = world.adventure.objects.find((o) => o.id === item.objectId);
        if (!object) return `Unknown object ${item.objectId}.`;
        if (item.kind === 'object' && !object.portable) {
          return `The ${object.name.toLowerCase()} (${object.id}) cannot be carried: the adventure does not make it portable.`;
        }
      }
      return bound.recipients.every((id) => state.creatures[id]) ? undefined : 'Unknown recipient.';
    }
    case 'temporary-effect':
      return bound.targetIds.every((id) => state.creatures[id]) ? undefined : 'Unknown target.';
    case 'rename-entity':
      return bound.entityIds.every((id) => state.creatures[id]) ? undefined : 'Unknown creature.';
    case 'set-state':
      return stateRulingProblem(world, bound.id, bound.values);
    case 'tell': {
      const placement = world.adventure.placements.find((p) => p.entityId === bound.npcId);
      if (!placement?.npc) return `${bound.npcId} is not an NPC.`;
      const unheld = bound.topics.find((topic) => !npcTopic(placement.npc, topic));
      return unheld === undefined
        ? undefined
        : `${bound.npcId} holds nothing on topic "${unheld}": an NPC tells only their own topics.`;
    }
    case 'escort': {
      const npc = state.creatures[bound.npcId];
      if (!npc || npc.faction === 'party' || npc.attitude === undefined)
        return `${bound.npcId} is not an NPC.`;
      return bound.leaderIds.every((id) => state.creatures[id]?.faction === 'party')
        ? undefined
        : 'An escort leader must be a party character.';
    }
    case 'end-escort': {
      const npc = state.creatures[bound.npcId];
      return npc && npc.faction !== 'party' ? undefined : `${bound.npcId} is not an NPC.`;
    }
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
      return `environment ${consequence.objectId} -> ${consequence.state}${consequence.by ? ` by ${consequence.by}` : ''}`;
    case 'custody':
      return `custody ${itemKey(consequence.item)} to ${consequence.to}${consequence.from ? ` from ${consequence.from}` : ''}`;
    case 'temporary-effect':
      return `temporary-effect ${consequence.effect} on ${consequence.targetId}`;
    case 'rename-entity':
      return `rename-entity ${consequence.entityId}`;
    case 'set-state':
      return `set-state ${consequence.id} -> ${consequence.value}`;
    case 'tell':
      return `tell ${consequence.npcId} "${consequence.topic}"`;
    case 'escort':
      return `escort ${consequence.npcId} with ${consequence.leaderId}`;
    case 'end-escort':
      return `end-escort ${consequence.npcId}`;
    default:
      return `a ${consequence.category} fact`;
  }
}

/**
 * Whether a bound is about something the actor can affect at all (ADR 0023): an object someone
 * involved can reach, a creature the actor is dealing with. Checked before anyone rolls, so an
 * impossible attempt never costs a roll, an attitude, an alert or a remembered fact.
 */
function boundAccessProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  bound: ConsequenceBound,
  helpers: readonly string[],
): string | undefined {
  const deal = (id: string) =>
    dealsWith(world, state, record.actorId, id, record.targetIds)?.reason;
  switch (bound.category) {
    case 'npc-attitude':
    case 'tell':
    case 'escort':
    case 'end-escort':
      return deal(bound.npcId);
    case 'temporary-effect':
    case 'rename-entity': {
      const ids = bound.category === 'temporary-effect' ? bound.targetIds : bound.entityIds;
      for (const id of ids) {
        const problem = id === record.actorId ? undefined : deal(id);
        if (problem) return problem;
      }
      return undefined;
    }
    case 'environment': {
      const object = world.adventure.objects.find((o) => o.id === bound.objectId);
      if (!object) return `Unknown object ${bound.objectId}.`;
      // The actor, or someone the actor is dealing with who could do it for them.
      const others = Object.keys(state.creatures).filter(
        (id) =>
          id !== record.actorId && !dealsWith(world, state, record.actorId, id, record.targetIds),
      );
      const agents = [record.actorId, ...new Set([...helpers, ...others])];
      const problems = agents.map((agent) =>
        objectReachProblem(world, state, agent, object, object.mechanism?.at !== undefined),
      );
      return problems.every((problem) => problem !== undefined) ? problems[0] : undefined;
    }
    case 'custody': {
      for (const id of bound.recipients) {
        const problem = id === record.actorId ? undefined : deal(id);
        if (problem) return problem;
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * A check that repeats one that just failed, with nothing changed (ADR 0023, provenance
 * `implementation`): same actor, same room, same ability and skill, same stakes, same advantage
 * and modifier, and what the check is about still as it was when the failed check was committed.
 * A changed approach, cost or circumstance makes a new check; the same one again is not a fresh
 * chance. The GM shows a changed approach or cost through the check itself (another skill, a
 * situational modifier, advantage, other stakes); a changed circumstance is read from the world:
 * an NPC's attitude, an object's state, who holds or knows what (`checkStakes`). Unrelated
 * changes (someone moved, an item changed hands that the check is not about) do not count.
 */
function repeatedCheckProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
  interactionId: string | null,
): string | undefined {
  const actor = state.creatures[record.actorId];
  if (!actor) return undefined;
  const signature = (spec: CheckSpec) =>
    JSON.stringify([
      spec.ability,
      spec.skill ?? null,
      spec.tool ?? null,
      spec.advantage,
      spec.situational?.value ?? 0,
      spec.permitted
        .map((bound) =>
          bound.category === 'environment'
            ? `env:${bound.objectId}`
            : bound.category === 'discovery'
              ? `disc:${[...bound.secretIds].sort().join(',')}`
              : bound.category === 'npc-attitude'
                ? `att:${bound.npcId}`
                : bound.category === 'custody'
                  ? `cus:${bound.items.map(itemKey).sort().join(',')}`
                  : bound.category === 'set-state'
                    ? `state:${bound.id}`
                    : bound.category === 'tell'
                      ? `tell:${bound.npcId}:${[...bound.topics].sort().join(',')}`
                      : bound.category === 'temporary-effect'
                        ? `eff:${[...bound.targetIds].sort().join(',')}:${[...bound.effects].sort().join(',')}`
                        : bound.category === 'rename-entity'
                          ? `ren:${[...bound.entityIds].sort().join(',')}`
                          : bound.category,
        )
        .sort(),
    ]);
  const previous = Object.values(state.adjudications)
    .filter(
      (other) =>
        other.id !== record.id &&
        other.actorId === record.actorId &&
        other.check !== null &&
        other.roll !== null &&
        other.status === 'resolved',
    )
    .sort((a, b) => b.id - a.id)[0];
  if (!previous?.check || !previous.roll || previous.roll.success) return undefined;
  if ((previous.interactionId ?? null) !== interactionId) return undefined;
  if (previous.locationId !== actor.locationId) return undefined;
  const regionsNow = regionIdsOf(world, actor).join(',');
  const regionsThen = previous.basis?.presence
    ? Object.keys(previous.basis.presence)
        .filter((key) => key.startsWith(`${actor.locationId}/`))
        .map((key) => key.slice(actor.locationId.length + 1))
    : [];
  if (regionsThen.length > 0 && !regionsThen.some((id) => regionsNow.split(',').includes(id)))
    return undefined;
  if (signature(previous.check) !== signature(check)) return undefined;
  // What the proposed check is about, as the world stands now, against what the failed one was
  // about when it was committed: other subjects or a changed state make it a new check. Saves from
  // before stakes were recorded keep the earlier rule: the signature alone.
  if (
    previous.stakes !== null &&
    JSON.stringify(previous.stakes) !== JSON.stringify(checkStakes(world, state, check.permitted))
  ) {
    return undefined;
  }
  return labelled(
    'repeat',
    `${record.actorId} already tried this check (adjudication ${previous.id}) and failed (total ${previous.roll.total}), and nothing about the approach, cost or circumstances has changed. Do not roll it again: resolve without a roll from that result. A failed attempt proves nothing is there only if the earlier check could not have missed it; say what the character notices, not that nothing exists.`,
  );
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
/** What a ruling for someone in a fight may change: what people know, say and feel. */
const FIGHT_RULING_CATEGORIES: ReadonlySet<string> = new Set(['tell', 'discovery', 'npc-attitude']);

/**
 * Speech and tactical rulings cannot run authored interactions in combat.
 * Only a validated Utilize action may change its selected object.
 */
function fightRulingProblem(
  state: SessionState,
  actorIds: readonly string[],
  interactionId: string | undefined,
  items: readonly {
    readonly category: string;
    readonly objectId?: string;
    readonly by?: string | undefined;
  }[],
  ruling?: AdjudicationRecord,
): HandlerOutcome | undefined {
  const encounter = state.encounter;
  const inFight = actorIds.some((id) => state.creatures[id]?.locationId === encounter?.locationId);
  if (!encounter || !inFight) return undefined;
  if (interactionId !== undefined) {
    return reject(
      'out-of-bounds',
      labelled(
        'purpose',
        `This combat action cannot run the authored interaction ${interactionId}. Answer the supported part or decline.`,
      ),
    );
  }
  const other = items.find((item) => {
    if (
      item.category === 'environment' &&
      ruling?.combatChoice === 'utilize' &&
      item.objectId &&
      item.objectId === ruling.targetIds[0] &&
      (!item.by || item.by === ruling.actorId)
    )
      return false;
    return !FIGHT_RULING_CATEGORIES.has(item.category);
  });
  if (other) {
    return reject(
      'out-of-bounds',
      labelled(
        'purpose',
        `This combat action cannot cause a ${other.category} change. Answer the supported part or decline.`,
      ),
    );
  }
  return undefined;
}

export const commitCheck: CommandDefinition<'CommitCheck'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM commits checks.',
  handle: ({ world, state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    if (expiredCombatChoice(state, record))
      return accept(endEvent(state, record, 'stale', 'stale', at));
    const { interactionId } = command.payload;
    const offer = offerRequest(world, state, record);
    if (
      offer &&
      (!offer.interaction ||
        interactionId !== offer.interaction.id ||
        command.payload.check?.revealDc)
    )
      return reject(
        'precondition-failed',
        'Only the declared negotiation may request its authored check.',
      );
    const proposed = command.payload.check;
    const fight = fightRulingProblem(
      state,
      [record.actorId],
      interactionId,
      [
        ...(proposed?.permitted ?? []),
        ...(proposed?.outcomes.success ?? []),
        ...(proposed?.outcomes.failure ?? []),
      ],
      record,
    );
    if (fight) return fight;
    if (interactionId !== undefined) {
      return commitInteraction(world, state, record, interactionId, command.payload.check, at);
    }
    const check = command.payload.check!;
    if (
      record.combatChoice === 'search' &&
      (check.ability !== 'wisdom' ||
        (check.skill && !['insight', 'medicine', 'perception', 'survival'].includes(check.skill)))
    )
      return reject('out-of-bounds', 'Search uses Wisdom. For deduction use Study.');
    if (
      record.combatChoice === 'study' &&
      (check.ability !== 'intelligence' ||
        (check.skill &&
          !['arcana', 'history', 'investigation', 'nature', 'religion'].includes(check.skill)))
    )
      return reject('out-of-bounds', 'Study uses Intelligence.');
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
      const problem =
        intentLimitProblem(record.intentType, bound) ??
        purposeProblem(check.purpose, {
          category: bound.category,
          states: bound.category === 'environment' ? bound.states : undefined,
        });
      if (problem) return reject('out-of-bounds', labelled('purpose', problem));
    }
    for (const result of ['success', 'failure'] as const) {
      const outside = outsideBounds(state, check.outcomes[result], check.permitted);
      if (outside) {
        return reject(
          'out-of-bounds',
          labelled(
            'bound',
            `The ${result} outcome includes ${describeConsequence(outside)}, which is outside "permitted". Add a bound that covers it to "permitted", or remove it from outcomes.${result}.`,
          ),
        );
      }
    }
    // Every possible result must be possible before anyone rolls (ADR 0023).
    const helpers = [...check.outcomes.success, ...check.outcomes.failure].flatMap((item) =>
      item.category === 'environment' && item.by ? [item.by] : [],
    );
    for (const bound of check.permitted) {
      const problem = boundAccessProblem(world, state, record, bound, helpers);
      if (problem) {
        return reject(
          'precondition-failed',
          labelled('world', `${problem} No roll: rule on what the actor can actually reach.`),
        );
      }
    }
    for (const result of ['success', 'failure'] as const) {
      const limited = engineLimits(world, state, check.outcomes[result], record, check.purpose);
      if (limited) return limited;
      const problem = worldProblem(
        world,
        state,
        record.actorId,
        record,
        check.outcomes[result],
        'roll',
        false,
        check.purpose,
        result,
      );
      if (problem) return reject('precondition-failed', `The ${result} outcome: ${problem}`);
    }
    const redundant = redundantCheckProblem(world, state, record, check);
    if (redundant) return reject('out-of-bounds', redundant);
    const repeated = repeatedCheckProblem(world, state, record, check, null);
    if (repeated) return reject('out-of-bounds', repeated);
    // An authored check is fixed (ADR 0024, owner decision D6): the GM commits it by id, never as
    // its own check with another DC or other outcomes.
    const shadowed = shadowedInteraction(world, state, record, check);
    if (shadowed) {
      return reject(
        'out-of-bounds',
        labelled(
          'permission',
          `This is the authored interaction ${shadowed.id} ("${shadowed.label}"), whose check and outcomes are fixed (DC ${authoredDc(world, state, shadowed)}). Request it with interactionId ${shadowed.id}, or rule on a different approach.`,
        ),
      );
    }
    return accept(...commitEvents(world, state, record, check, at, undefined));
  },
};

/** The events that commit a check and ask the actor to roll. */
function commitEvents(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
  at: number,
  interactionId: string | undefined,
): PendingEvent[] {
  const actor = state.creatures[record.actorId]!;
  const { edges, consumed } = checkAdvantage(world, state, record, check);
  const request = guidedCheck(
    state,
    actor.entityId,
    check.skill,
    diceRequestFor(checkModifiers(world, actor, check), edges),
    check.ability,
  );
  const timeout = effectiveSettings(world, state).rollTimeoutSeconds;
  const rollDeadlineAt = timeout > 0 ? Math.min(at + timeout * 1000, record.capAt) : null;
  const dc = shownDc(world, state, check);
  return [
    ...payTactic(state, record),
    {
      type: 'CheckCommitted',
      payload: {
        adjudicationId: record.id,
        check,
        preconditions: check.preconditions,
        request,
        rollDeadlineAt,
        ...(interactionId !== undefined ? { interactionId } : {}),
        stakes: checkStakes(world, state, check.permitted),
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
        ...(check.tool ? { tool: check.tool } : {}),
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
  ];
}

/** A rejection for a misuse of an authored interaction, labelled by its kind (ADR 0023). */
function interactionRejection(
  problem: NonNullable<ReturnType<typeof interactionUseProblem>>,
): HandlerOutcome {
  if (problem.kind === 'unknown') return reject('unknown-target', problem.message);
  const code = problem.kind === 'world' ? 'precondition-failed' : 'out-of-bounds';
  return reject(code, labelled(problem.kind, problem.message));
}

/**
 * Commits an authored interaction's check (ADR 0024, R3): the session substitutes the authored
 * ability, skill or tool, DC (adjusted only by the campaign difficulty) and outcomes, which apply
 * with the roll. A GM check sent with it must match; anything else is rejected, never adjusted.
 */
function commitInteraction(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  interactionId: string,
  proposed: CheckSpec | undefined,
  at: number,
): HandlerOutcome {
  const terms = offerRequest(world, state, record)?.interaction;
  const interaction = terms?.id === interactionId ? terms : findInteraction(world, interactionId);
  const misuse = interactionUseProblem(
    world,
    state,
    record,
    interaction,
    interactionId,
    'check',
    proposed?.purpose,
  );
  if (misuse) return interactionRejection(misuse);
  const check = authoredCheckSpec(
    world,
    state,
    interaction!,
    record.actorId,
    proposed?.revealDc ?? false,
  );
  if (proposed) {
    const differs = (
      [
        ['ability', proposed.ability, check.ability],
        ['skill', proposed.skill, check.skill],
        ['tool', proposed.tool, check.tool],
        ['dc', proposed.dc, check.dc],
        ['advantage', proposed.advantage, 'none'],
        ['situational modifier', proposed.situational?.value, undefined],
      ] as const
    ).find(([, a, b]) => (a ?? null) !== (b ?? null));
    const outcomes =
      sameOutcomes(proposed.outcomes.success, check.outcomes.success) &&
      sameOutcomes(proposed.outcomes.failure, check.outcomes.failure);
    if (differs || !outcomes || proposed.preconditions.length > 0) {
      const what = differs
        ? `its ${differs[0]} (${String(differs[1] ?? 'none')}, authored ${String(differs[2] ?? 'none')})`
        : outcomes
          ? 'its preconditions'
          : 'its outcomes';
      return reject(
        'out-of-bounds',
        labelled(
          'permission',
          `The check proposed for ${interactionId} changes ${what}. An authored check is fixed: ${checkSummary(check)}, with its authored outcomes. Send interactionId alone, or the check exactly as authored.`,
        ),
      );
    }
  }
  const stale = staleEnding(world, state, record, at);
  if (stale) return accept(stale);
  for (const result of ['success', 'failure'] as const) {
    const problem = worldProblem(
      world,
      state,
      record.actorId,
      record,
      check.outcomes[result],
      'roll',
      true,
      check.purpose,
      result,
    );
    if (problem) return reject('precondition-failed', `The ${result} outcome: ${problem}`);
  }
  const repeated = repeatedCheckProblem(world, state, record, check, interactionId);
  if (repeated) return reject('out-of-bounds', repeated);
  return accept(...commitEvents(world, state, record, check, at, interactionId));
}

function checkSummary(check: CheckSpec): string {
  return `${check.ability}${check.skill ? ` (${check.skill})` : ''}${check.tool ? ` with ${check.tool}` : ''} DC ${check.dc}`;
}

/** The GM resolves the action with no roll (path D). Consequences are bounded by the engine. */
export const resolveWithoutRoll: CommandDefinition<'ResolveWithoutRoll'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM resolves actions.',
  handle: ({ world, state, at }, command) => {
    const checked = checkStageRef(state, command.payload.ref, ['pending']);
    if (!checked.ok) return { ok: false, rejection: checked.rejection };
    const record = checked.value;
    if (expiredCombatChoice(state, record))
      return accept(endEvent(state, record, 'stale', 'stale', at));
    const { consequences, purpose, interactionId } = command.payload;
    const offer = offerRequest(world, state, record);
    if (offer && (interactionId !== offer.interaction?.id || consequences.length > 0))
      return reject(
        'precondition-failed',
        'Discussion cannot change an offer. Use only the declared agreement.',
      );
    const fight = fightRulingProblem(state, [record.actorId], interactionId, consequences, record);
    if (fight) return fight;
    if (interactionId !== undefined) {
      return resolveInteraction(world, state, record, interactionId, consequences, purpose, at);
    }
    const limited = engineLimits(world, state, consequences, record, purpose);
    if (limited) return limited;
    // A direct ruling is checked whole against the world now (ADR 0023): nothing partial applies.
    const stale = staleEnding(world, state, record, at);
    if (!stale) {
      const problem = worldProblem(
        world,
        state,
        record.actorId,
        record,
        consequences,
        'no-roll',
        false,
        purpose,
      );
      if (problem) return reject('precondition-failed', problem);
    }
    return accept(
      ...(stale ? [] : payTactic(state, record)),
      ...resolveWith(world, state, record, consequences, 'no-roll', at),
    );
  },
};

/**
 * Applies an authored no-roll interaction (ADR 0024, R3): exactly its authored outcomes, checked
 * whole against the world now. The GM's own consequences must be none or the same.
 */
function resolveInteraction(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  interactionId: string,
  proposed: readonly Consequence[],
  purpose: ActionPurpose,
  at: number,
): HandlerOutcome {
  const terms = offerRequest(world, state, record)?.interaction;
  const interaction = terms?.id === interactionId ? terms : findInteraction(world, interactionId);
  const misuse = interactionUseProblem(
    world,
    state,
    record,
    interaction,
    interactionId,
    'no-roll',
    purpose,
  );
  if (misuse) return interactionRejection(misuse);
  const authored = authoredOutcomes(interaction!, 'success', record.actorId);
  if (!sameOutcomes(proposed, authored)) {
    return reject(
      'out-of-bounds',
      labelled(
        'permission',
        `${interactionId} applies exactly its authored outcomes. For that action return only ${JSON.stringify({ kind: 'resolve_without_roll', purpose: interaction!.purpose, interactionId, consequences: [] })}. The engine supplies all effects.`,
      ),
    );
  }
  const stale = staleEnding(world, state, record, at);
  if (!stale) {
    const problem = worldProblem(world, state, record.actorId, record, authored, 'roll', true);
    if (problem) return reject('precondition-failed', problem);
  }
  return accept(
    ...resolveWith(world, state, record, authored, 'no-roll', at, {
      id: interactionId,
      result: 'success',
    }),
  );
}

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
    const fight = fightRulingProblem(state, [record.actorId], undefined, consequences, record);
    if (fight) return fight;
    const outside = outsideBounds(state, consequences, record.check!.permitted);
    if (outside) {
      return reject(
        'out-of-bounds',
        labelled(
          'bound',
          `${describeConsequence(outside)} is outside the committed bounds ("check.permitted"). Choose only consequences inside them; the committed outcome for this result always fits.`,
        ),
      );
    }
    const limited = engineLimits(world, state, consequences, record, record.check!.purpose);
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
    // Down means down, and talking is not acting in a fight (ADR 0035): for the actor and for the
    // one answering alike.
    const answering = state.creatures[characterId];
    if (!answering || !isConscious(world, answering) || effectOn(state, characterId, 'paralyzed')) {
      return reject('precondition-failed', `${characterId} cannot act.`);
    }
    const fight = fightRulingProblem(state, [record.actorId, characterId], undefined, consequences);
    if (fight) return fight;
    if (record.check) {
      const outside = outsideBounds(state, consequences, record.check.permitted);
      if (outside) {
        return reject(
          'out-of-bounds',
          `A ${outside.category} ruling is outside the committed bounds.`,
        );
      }
    }
    const limited = engineLimits(world, state, consequences, undefined, record.check?.purpose);
    if (limited) return limited;
    const outcome = applyConsequences(world, state, characterId, consequences, {
      targetIds: record.targetIds,
      how: record.roll ? 'roll' : 'no-roll',
      ...(record.roll ? { result: record.roll.success ? 'success' : 'failure' } : {}),
    });
    if (outcome.events.length === 0) return reject('no-change', 'None of that applies now.');
    return accept(...outcome.events, {
      type: 'ParticipationResolved',
      payload: { adjudicationId: record.id, characterId },
      audience: { kind: 'party' },
    });
  },
};
