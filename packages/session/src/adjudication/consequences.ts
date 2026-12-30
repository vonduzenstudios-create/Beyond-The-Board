import { adventureAt } from '../world';
import {
  npcKnows,
  npcKnowsSecret,
  npcTopic,
  type InteractiveObject,
  type TopicDisclosure,
} from '@btb/content';
import { topicDisclosure } from '../disclosure';
import type { GameEvent, Holder } from '@btb/protocol';
import {
  attitudeRank,
  ENGINE_CATEGORIES,
  maxAttitudeSteps,
  type CampaignSettings,
  type Consequence,
  type ActionPurpose,
  type IntentType,
  type ObjectState,
} from '@btb/rules';
import {
  handoverProblem,
  hearingProblem,
  lookingProblem,
  objectReachProblem,
  shareRoom,
} from '../access';
import { disguiseHolds, proseUnmasks, shownNameOf } from '../disguise';
import type { PendingEvent } from '../handlers/types';
import { concealedDoorOf, hiddenObjectProblem, newlyVisibleFromParty } from '../knowledge';
import { applyEvent } from '../reducers';
import {
  progressEvents,
  stateChangedEvent,
  stateChangeProblem,
  stateRulingProblem,
} from '../adventure-state';
import { approachPlan } from '../approach';
import { departureEvents } from '../departure';
import {
  needsInvitation,
  escortLapseEvents,
  escortRestrained,
  escortWilling,
  followRoute,
} from '../escort';
import { holderKey, knowledgeOf, type HolderKey, type SessionState } from '../state';
import { findGameMaster, type SessionWorld } from '../world';
import { isConscious } from '../vitality';

export interface NotApplied {
  readonly consequence: Consequence;
  readonly reason: string;
  readonly kind: 'no-change' | 'impossible' | 'stale';
}

export interface ConsequenceOutcome {
  readonly events: PendingEvent[];
  readonly notApplied: NotApplied[];
  /** State with the applied events, for anything the same batch does next. */
  readonly state: SessionState;
}

/**
 * Whether the engine allows this consequence at all, before bounds committed with a check: the
 * category must be one the selected GM may use, and attitude changes are limited by rules
 * leniency (provenance `campaign`). A ruling breaking these is rejected whole.
 */
export function engineLimitProblem(
  world: SessionWorld,
  state: SessionState,
  settings: CampaignSettings,
  consequence: Consequence,
): string | undefined {
  const gm = findGameMaster(world, state.gameMasterId);
  if (
    !ENGINE_CATEGORIES.has(consequence.category) &&
    !gm?.allowedRulingCategories.includes(consequence.category as never)
  ) {
    return `This GM may not use ${consequence.category} rulings.`;
  }
  if (consequence.category === 'environment') {
    const object = world.adventure.objects.find((o) => o.id === consequence.objectId);
    if (object?.fixed)
      return `The ${object.name.toLowerCase()} is fixed scenery: rulings never change it.`;
  }
  if (consequence.category === 'set-state') {
    return stateRulingProblem(world, consequence.id, [consequence.value]);
  }
  if (consequence.category === 'npc-attitude') {
    const current = state.creatures[consequence.npcId]?.attitude;
    if (
      current !== undefined &&
      Math.abs(attitudeRank(consequence.attitude) - attitudeRank(current)) >
        maxAttitudeSteps(settings.rulesLeniency)
    ) {
      return 'That attitude change is larger than the campaign allows in one ruling.';
    }
  }
  return undefined;
}

/**
 * Limits that follow from what the player is doing (provenance `implementation`): a search finds
 * things and never changes an object's state, so looking around cannot break scenery.
 */
export function intentLimitProblem(
  intentType: IntentType,
  item: { readonly category: string },
): string | undefined {
  if (intentType === 'search' && (item.category === 'environment' || item.category === 'custody')) {
    return 'A search finds things; it never changes or moves an object. Use a discovery or a fact instead.';
  }
  return undefined;
}

/** How a consequence would come about: a ruling with no roll, or the outcome of a rolled check. */
export type ApplyHow = 'no-roll' | 'roll';

export interface ApplyScope {
  /** Who or what the player aimed the action at. */
  readonly targetIds: readonly string[];
  readonly how: ApplyHow;
  /**
   * The outcome of an authored interaction (ADR 0024, R3): the author decided how the effect comes
   * about (a lever that lifts a distant gate, a check that springs a lock), so an object's change
   * does not need the actor's hand on it or a key; the session already checked the actor can get
   * at the interaction's own target. Nothing broken mends, and a lock still needs a key to close.
   */
  readonly authored?: boolean;
  /**
   * What the actor is doing (ADR 0023), when known. A conversation can reveal a secret only from
   * someone who tells it; finding what is hidden in the room takes looking (R4b review).
   */
  readonly purpose?: ActionPurpose;
  /**
   * Which outcome of a rolled check this is, when known (task #74): a failed check never gets a
   * guarded topic told.
   */
  readonly result?: 'success' | 'failure';
}

/**
 * A reason a consequence does not apply. `no-change` is harmless (it is already so); anything
 * else means the proposal does not follow from the action and the world as it is (ADR 0023).
 */
export interface Problem {
  readonly kind: 'no-change' | 'impossible';
  readonly reason: string;
}

const noChange = (reason = 'No change.'): Problem => ({ kind: 'no-change', reason });
const impossible = (reason: string): Problem => ({ kind: 'impossible', reason });

/** Who carries a key to an object now (server-only). */
export function keyHoldersOf(world: SessionWorld, state: SessionState, objectId: string): string[] {
  const holders =
    state.keys?.[objectId] ??
    world.adventure.objects.find((object) => object.id === objectId)?.keyHolders ??
    [];
  // A key that left with a departed NPC (R8 engine fixes) is nobody's to use or hand over here.
  return state.departed ? holders.filter((id) => state.departed?.[id] === undefined) : holders;
}

/** Names in reasons the table may read: a disguised creature by its disguise (ADR 0024, R5). */
const nameOf = shownNameOf;

/** An attitude in reasons the table may read: none for a disguised creature (ADR 0024, R5). */
function shownAttitude(world: SessionWorld, state: SessionState, id: string) {
  return disguiseHolds(world, state, id) ? undefined : state.creatures[id]?.attitude;
}

/**
 * Whether the actor is dealing with this creature: it shares the actor's room, or the player aimed
 * the action at it and it can hear them. Knowing someone exists elsewhere is not enough.
 */
export function dealsWith(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  creatureId: string,
  targetIds: readonly string[],
): Problem | undefined {
  if (creatureId === actorId || shareRoom(world, state, actorId, creatureId)) return undefined;
  const name = nameOf(world, state, creatureId);
  if (!targetIds.includes(creatureId)) {
    const aimed = targetIds.map((id) => nameOf(world, state, id));
    return impossible(
      `${name} is not in the actor's room and the player did not address them (the action is aimed at ${aimed.length > 0 ? aimed.join(', ') : 'no one in particular'}). Rule only on who and what the player is dealing with.`,
    );
  }
  const unheard = hearingProblem(world, state, actorId, creatureId);
  return unheard ? impossible(unheard) : undefined;
}

/** NPC subjects of a fact who could perceive the action: only they remember it. */
function perceivers(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  subjectIds: readonly string[],
): string[] {
  return subjectIds.filter((id) => {
    const creature = state.creatures[id];
    if (!creature || creature.faction === 'party') return false;
    return shareRoom(world, state, actorId, id) || !hearingProblem(world, state, actorId, id);
  });
}

const STATE_WORDS: Record<ObjectState, string> = {
  open: 'open',
  closed: 'shut but unlocked',
  locked: 'locked',
  broken: 'broken',
};

/**
 * Whether an object may go from one state to another this way (ADR 0023, provenance
 * `implementation`, after SRD 5.2.1 on locks): a lock yields to its key, or to a check (picking
 * or forcing it); breaking something locked is never automatic; nothing in play mends what is
 * broken; locking needs the key.
 */
function transitionProblem(
  world: SessionWorld,
  state: SessionState,
  agentId: string,
  object: InteractiveObject,
  from: ObjectState,
  to: ObjectState,
  how: ApplyHow,
): Problem | undefined {
  const name = object.name.toLowerCase();
  const agent = nameOf(world, state, agentId);
  const hasKey = keyHoldersOf(world, state, object.id).includes(agentId);
  if (from === 'broken') {
    return impossible(
      `The ${name} (${object.id}) is broken; nothing in play mends it, so it cannot become ${STATE_WORDS[to]}.`,
    );
  }
  if (to === 'locked' && !hasKey) {
    return impossible(
      `Locking the ${name} (${object.id}) needs its key, and ${agent} does not carry one.`,
    );
  }
  if (from === 'locked' && to === 'broken' && how === 'no-roll') {
    return impossible(
      `The ${name} (${object.id}) is locked: breaking it open is never automatic. It takes a check to force it, and only if the player chooses force.`,
    );
  }
  if (from === 'locked' && (to === 'open' || to === 'closed') && how === 'no-roll' && !hasKey) {
    return impossible(
      `The ${name} (${object.id}) is locked and ${agent} does not carry its key. Proposed: ${from} -> ${to}. It opens with no roll only for someone holding the key; otherwise picking the lock takes a check, if the player tries it. Taking or asking for the thing is not opening it.`,
    );
  }
  return undefined;
}

function custodyProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Extract<Consequence, { category: 'custody' }>,
  scope: ApplyScope,
): Problem | undefined {
  const { item, to } = consequence;
  const object = world.adventure.objects.find((candidate) => candidate.id === item.objectId);
  const record = state.objects[item.objectId];
  if (!object || !record) return impossible(`Unknown object ${item.objectId}.`);
  const recipient = state.creatures[to];
  if (!recipient) return impossible(`Unknown recipient ${to}.`);
  if (recipient.effects.includes('knocked-out')) {
    return impossible(`${nameOf(world, state, to)} is knocked out and cannot take anything.`);
  }
  const name = object.name.toLowerCase();
  let from: string | null;
  if (item.kind === 'object') {
    if (!object.portable) {
      return impossible(
        `The ${name} (${object.id}) cannot be carried: the adventure does not make it portable, so the engine cannot track anyone holding it. It stays where it is; say so plainly, and offer what can be done with it.`,
      );
    }
    from = record.carriedBy;
    if (consequence.from !== undefined && consequence.from !== from) {
      return impossible(
        `${nameOf(world, state, consequence.from)} does not hold the ${name}; ${from ? `${nameOf(world, state, from)} does` : 'it lies where it was'}.`,
      );
    }
    if (from === to) return noChange(`${nameOf(world, state, to)} already holds the ${name}.`);
  } else {
    const holders = keyHoldersOf(world, state, object.id);
    if (holders.includes(to)) {
      return noChange(`${nameOf(world, state, to)} already carries the key to the ${name}.`);
    }
    if (holders.length === 0) return impossible(`No one in play carries a key to the ${name}.`);
    if (consequence.from !== undefined && !holders.includes(consequence.from)) {
      return impossible(
        `${nameOf(world, state, consequence.from)} does not carry a key to the ${name}.`,
      );
    }
    from =
      consequence.from ??
      holders.find((holder) => !handoverProblem(world, state, holder, to)) ??
      holders[0]!;
  }
  if (from === null) {
    // Picked up from where it lies: only once it is found, and out of any shut container.
    const hidden = hiddenObjectProblem(world, state, object);
    if (hidden) return impossible(hidden);
    if (to !== actorId) {
      const dealt = dealsWith(world, state, actorId, to, scope.targetIds);
      if (dealt) return dealt;
    }
    const reach = objectReachProblem(world, state, to, object);
    return reach ? impossible(reach) : undefined;
  }
  const handover = handoverProblem(world, state, from, to);
  if (handover) return impossible(handover);
  for (const party of [from, to]) {
    if (party === actorId) continue;
    const dealt = dealsWith(world, state, actorId, party, scope.targetIds);
    if (dealt) return dealt;
  }
  const giver = state.creatures[from]!;
  const willing =
    from === actorId ||
    giver.faction === 'party' ||
    giver.attitude === 'friendly' ||
    giver.effects.includes('knocked-out');
  if (!willing && scope.how === 'no-roll') {
    return impossible(
      `${nameOf(world, state, from)} is ${shownAttitude(world, state, from) ?? 'unwilling'} and does not hand it over freely: with no roll, only a friendly or helpless holder gives something up. Otherwise it takes a check (persuading them, or taking it by sleight of hand), if the player tries.`,
    );
  }
  return undefined;
}

/** Why a consequence cannot apply to the world as it is now, if it cannot (ADR 0016, ADR 0023). */
export function applicabilityProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
  scope: ApplyScope = { targetIds: [], how: 'roll' },
): Problem | undefined {
  const actor = state.creatures[actorId];
  if (!actor) return impossible('The actor is gone.');
  const { targetIds } = scope;
  const presented = presentationProblem(world, state, consequence, actorId);
  if (presented) return presented;
  switch (consequence.category) {
    case 'npc-attitude': {
      const npc = state.creatures[consequence.npcId];
      if (!npc || npc.attitude === undefined)
        return impossible(`${consequence.npcId} is not an NPC.`);
      const dealt = dealsWith(world, state, actorId, npc.entityId, targetIds);
      if (dealt) return dealt;
      if (npc.attitude === consequence.attitude) {
        return noChange(
          `${nameOf(world, state, npc.entityId)} is already ${shownAttitude(world, state, npc.entityId) ?? 'so disposed'}.`,
        );
      }
      return undefined;
    }
    case 'discovery': {
      const secret = adventureAt(world, state.creatures[actorId]!.locationId).secrets.find(
        (candidate) => candidate.id === consequence.secretId,
      );
      if (!secret) return impossible('Unknown secret.');
      // Lore found on an object goes where the object goes (R8 engine fixes); anything else
      // belongs to its location.
      if (secret.foundOn === undefined && secret.locationId !== actor.locationId) {
        return impossible('The secret is elsewhere.');
      }
      const holder = discoveryHolder(secret.kind, consequence.knownBy, actorId);
      if (knowledgeOf(state, holderKey(holder)).discoveredSecrets.includes(secret.id)) {
        return noChange('Already known.');
      }
      // Two sources, kept apart (R4b review). The environment: the secret can be found from where
      // the actor stands, by looking, never by talking. An NPC: one the action is aimed at, who
      // knows it, can speak and hears the actor, and is willing. A hostile NPC gives it up only
      // through a check (SRD 5.2.1 Influence), whatever else in the room could reveal it.
      const conversation = scope.purpose === 'converse' || scope.purpose === 'question';
      // Looking needs access as it is now: where the actor stands, or, for lore found on an
      // object, that object found, out of any shut container and carried or within reach.
      const looking = lookingProblem(world, state, actorId, secret);
      const searchable = !conversation && looking === undefined;
      const tellers = world.adventure.placements.filter(
        (placement) =>
          npcKnowsSecret(placement.npc, secret.id) &&
          targetIds.includes(placement.entityId) &&
          state.creatures[placement.entityId] !== undefined &&
          !state.creatures[placement.entityId]!.effects.includes('knocked-out') &&
          !hearingProblem(world, state, actorId, placement.entityId),
      );
      const willing = tellers.filter(
        (placement) =>
          (scope.how !== 'no-roll' ||
            state.creatures[placement.entityId]!.attitude !== 'hostile') &&
          (scope.authored === true ||
            npcKnows(placement.npc).some(
              (entry) =>
                entry.secretId === secret.id &&
                disclosureProblem(world, state, '', entry.topic, entry, scope) === undefined,
            )),
      );
      if (searchable || willing.length > 0) return undefined;
      const unwilling = tellers[0];
      if (unwilling) {
        const name = nameOf(world, state, unwilling.entityId);
        const entry = npcKnows(unwilling.npc).find((known) => known.secretId === secret.id);
        const held = entry && disclosureProblem(world, state, name, entry.topic, entry, scope);
        if (held) return held;
        return impossible(
          `${name} is hostile and would not reveal ${secret.name} for the asking: answer guardedly or not at all, or ask for a check (Influence) whose success permits the discovery.`,
        );
      }
      if (conversation && looking === undefined) {
        return impossible(
          `Talking does not find ${secret.name}: it is found by looking (a search or an inspection), or told by someone who knows it and would say.`,
        );
      }
      if (secret.foundOn !== undefined) {
        return impossible(
          `Nothing here could reveal ${secret.name}: ${looking ?? 'it is not found by talking'} No one the actor is dealing with tells it.`,
        );
      }
      return impossible(
        `Nothing here could reveal ${secret.name}: it cannot be found from where ${nameOf(world, state, actorId)} stands, and no one the actor is dealing with tells it.`,
      );
    }
    case 'environment': {
      const object = world.adventure.objects.find(
        (candidate) => candidate.id === consequence.objectId,
      );
      const record = state.objects[consequence.objectId];
      if (!object || !record) return impossible(`Unknown object ${consequence.objectId}.`);
      const name = object.name.toLowerCase();
      const hidden = hiddenObjectProblem(world, state, object);
      if (hidden) return impossible(hidden);
      if (record.state === consequence.state) {
        return noChange(`The ${name} is already ${STATE_WORDS[record.state]}.`);
      }
      const agentId = consequence.by ?? actorId;
      const agent = state.creatures[agentId];
      if (!agent) return impossible(`Unknown creature ${agentId}.`);
      if (agent.effects.includes('knocked-out')) {
        return impossible(`${nameOf(world, state, agentId)} is knocked out.`);
      }
      if (agentId !== actorId) {
        const dealt = dealsWith(world, state, actorId, agentId, targetIds);
        if (dealt) return dealt;
        if (agent.faction !== 'party' && agent.attitude !== 'friendly' && scope.how === 'no-roll') {
          return impossible(
            `${nameOf(world, state, agentId)} is ${shownAttitude(world, state, agentId) ?? 'unwilling'}: they do not do it for the actor with no roll.`,
          );
        }
      }
      if (scope.authored && consequence.by === undefined) {
        return transitionProblem(
          world,
          state,
          actorId,
          object,
          record.state,
          consequence.state,
          'roll',
        );
      }
      const mechanism = object.mechanism;
      const byControl =
        mechanism !== undefined &&
        record.state === 'closed' &&
        consequence.state === mechanism.opensTo;
      const reach = objectReachProblem(world, state, agentId, object, byControl);
      if (reach) return impossible(reach);
      // The actor walks up to it first, if it can (task #86): blocked, nothing is handled.
      if (agentId === actorId) {
        const approach = approachPlan(world, state, actorId, object, byControl);
        if (!approach.ok) return impossible(approach.problem);
      }
      if (byControl) return undefined;
      return transitionProblem(
        world,
        state,
        agentId,
        object,
        record.state,
        consequence.state,
        scope.how,
      );
    }
    case 'custody':
      return custodyProblem(world, state, actorId, consequence, scope);
    case 'temporary-effect': {
      const target = state.creatures[consequence.targetId];
      if (!target) return impossible(`Unknown creature ${consequence.targetId}.`);
      if (consequence.targetId !== actorId) {
        const dealt = dealsWith(world, state, actorId, consequence.targetId, targetIds);
        if (dealt) return dealt;
      }
      if (target.effects.includes(consequence.effect) === consequence.apply) return noChange();
      return undefined;
    }
    case 'rename-entity': {
      if (!state.creatures[consequence.entityId]) return impossible('Unknown creature.');
      // A disguised creature keeps the name it passes for until the party sees through it; a new
      // name would tell the table what it is (ADR 0024, R5).
      if (disguiseHolds(world, state, consequence.entityId)) {
        return impossible(
          `${nameOf(world, state, consequence.entityId)} is known to the party only as it appears; it cannot be renamed until they discover what it is.`,
        );
      }
      return dealsWith(world, state, actorId, consequence.entityId, targetIds);
    }
    case 'set-state':
      return stateChangeProblem(world, state, consequence.id, consequence.value);
    case 'tell':
      return tellProblem(world, state, actorId, consequence, targetIds, scope);
    case 'escort': {
      const blocked = escortProblem(world, state, actorId, consequence, targetIds);
      if (blocked) return blocked;
      if (!scope.authored && needsInvitation(world, state, consequence.npcId))
        return impossible(
          'Use the available authored invitation with its requirements and outcomes.',
        );
      return;
    }
    case 'end-escort': {
      const npc = state.creatures[consequence.npcId];
      if (!npc || npc.faction === 'party') return impossible(`${consequence.npcId} is not an NPC.`);
      if (npc.escortedBy === undefined) {
        return noChange(`${nameOf(world, state, npc.entityId)} is not going with anyone.`);
      }
      return dealsWith(world, state, actorId, npc.entityId, targetIds);
    }
    default: {
      const unknown = consequence.subjectIds.find(
        (id) => !state.creatures[id] && !state.objects[id],
      );
      if (unknown) return impossible(`Unknown subject ${unknown}.`);
      // A recorded fact is the GM's own words, kept in the journal and narrated. It may not name
      // what a disguised creature really is before those who will read and hear it know (ADR 0024,
      // R5): the table for a fact it hears, or the actor too for a private one.
      const readers: HolderKey[] =
        consequence.knownBy === 'actor' && consequence.private
          ? ['party', `character:${actorId}`]
          : ['party'];
      const unmasked = proseUnmasks(world, state, consequence.text, readers);
      return unmasked
        ? impossible(
            `The fact names what ${nameOf(world, state, unmasked)} really is, which those who would hear it have not discovered. Describe only what they can see.`,
          )
        : undefined;
    }
  }
}

/**
 * Private presentation (ADR 0027) is for knowledge the acting character alone keeps: what the
 * whole party learns is narrated to the whole table. A tell that would reveal a secret checks
 * that discovery too: a door or a hidden object belongs to the shared map, so a private word
 * cannot reveal one the party has not found. Checked before anything applies.
 */
function presentationProblem(
  world: SessionWorld,
  state: SessionState,
  consequence: Consequence,
  actorId: string,
): Problem | undefined {
  if (!('private' in consequence) || !consequence.private) return undefined;
  if (consequence.knownBy !== 'actor') return sharedProblem();
  const discovery =
    consequence.category === 'discovery' ? consequence : toldDiscovery(world, consequence);
  if (discovery?.category !== 'discovery') return undefined;
  const secret = world.adventure.secrets.find((candidate) => candidate.id === discovery.secretId);
  if (!secret) return consequence.category === 'discovery' ? sharedProblem() : undefined;
  const holder = discoveryHolder(secret.kind, discovery.knownBy, actorId);
  if (holder.kind === 'character') return undefined;
  // A tell about something the party already found reveals nothing new on the map.
  const known = knowledgeOf(state, 'party').discoveredSecrets.includes(secret.id);
  return consequence.category === 'tell' && known ? undefined : sharedProblem();
}

function sharedProblem(): Problem {
  return impossible(
    'Only what the acting character alone learns (knownBy "actor") can be narrated privately; what the party learns, or a door or object on the shared map, is narrated to everyone.',
  );
}

/**
 * Why this NPC cannot set out with this leader now (ADR 0024 §2, R6). Escort never overrides the
 * world: the NPC must be one the actor is dealing with, conscious, not restrained, willing (the
 * adventure's `escort.willingWhen`, else friendly), and able to walk to the leader on ways the
 * party knows and can use. A roll does not make anyone willing: a check changes a mind through its
 * attitude outcome, applied first, and the escort then follows from the world as it stands.
 */
function escortProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Extract<Consequence, { category: 'escort' }>,
  targetIds: readonly string[],
): Problem | undefined {
  const npc = state.creatures[consequence.npcId];
  if (!npc || npc.faction === 'party' || npc.attitude === undefined) {
    return impossible(`${consequence.npcId} is not an NPC: only an NPC can be escorted.`);
  }
  const leader = state.creatures[consequence.leaderId];
  if (!leader || leader.faction !== 'party') {
    return impossible(
      `${consequence.leaderId} is not a party character: an escorted NPC goes with a party character.`,
    );
  }
  const name = nameOf(world, state, npc.entityId);
  const leaderName = nameOf(world, state, leader.entityId);
  if (npc.escortedBy === leader.entityId) {
    return noChange(`${name} is already going with ${leaderName}.`);
  }
  if (state.endingId !== null) {
    return impossible('The adventure has reached its ending: no one sets out with the party now.');
  }
  if (!isConscious(world, npc)) {
    return impossible(`${name} is knocked out and cannot go anywhere.`);
  }
  if (!isConscious(world, leader)) {
    return impossible(`${leaderName} is knocked out and cannot lead anyone.`);
  }
  for (const id of [npc.entityId, leader.entityId]) {
    if (id === actorId) continue;
    const dealt = dealsWith(world, state, actorId, id, targetIds);
    if (dealt) return dealt;
  }
  if (escortRestrained(world, state, npc.entityId)) {
    return impossible(
      `${name} cannot go: something still holds them where they are. They would have to be freed first, if the player tries.`,
    );
  }
  if (!escortWilling(world, state, npc.entityId)) {
    const attitude = shownAttitude(world, state, npc.entityId);
    return impossible(
      `${name} is not willing to go with ${leaderName}${attitude ? ` (${attitude})` : ''}. Nothing makes an NPC come along: change their mind first (a check whose success changes their attitude, or a ruling the action earns), or rule with no escort.`,
    );
  }
  if (!followRoute(world, state, npc, leader)) {
    return impossible(
      `${name} has no way to ${leaderName} that the party knows and can use: the way is shut, unknown or impassable, or there is no room. Open the way first.`,
    );
  }
  return undefined;
}

type Tell = Extract<Consequence, { category: 'tell' }>;

function tellHolder(consequence: Tell, actorId: string): Holder {
  return consequence.knownBy === 'actor'
    ? { kind: 'character', characterId: actorId }
    : { kind: 'party' };
}

/** Whether a holder already has what this NPC said on this topic (the party's covers everyone). */
export function toldAlready(
  state: SessionState,
  holder: Holder,
  npcId: string,
  topic: string,
): boolean {
  const keys =
    holder.kind === 'party' ? (['party'] as const) : (['party', holderKey(holder)] as const);
  return keys.some((key) =>
    knowledgeOf(state, key).told.some((entry) => entry.npcId === npcId && entry.topic === topic),
  );
}

/**
 * Why an NPC cannot tell this now (ADR 0024, R4): only what the adventure says this NPC knows or
 * believes, never another NPC's knowledge or the GM's, and only while they can speak to the actor.
 * What the holder already heard is no change: asking again needs no new roll.
 */
function tellProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Tell,
  targetIds: readonly string[],
  scope: ApplyScope,
): Problem | undefined {
  const how = scope.how;
  const npc = state.creatures[consequence.npcId];
  const placement = world.adventure.placements.find((p) => p.entityId === consequence.npcId);
  if (!npc || !placement?.npc) return impossible(`${consequence.npcId} is not an NPC.`);
  const name = nameOf(world, state, npc.entityId);
  if (!npcTopic(placement.npc, consequence.topic)) {
    return impossible(
      `${name} knows nothing about "${consequence.topic}": an NPC tells only a topic the adventure gives them. Have them say they do not know, or tell one of their own topics.`,
    );
  }
  if (npc.effects.includes('knocked-out')) return impossible(`${name} is knocked out.`);
  const dealt = dealsWith(world, state, actorId, npc.entityId, targetIds);
  if (dealt) return dealt;
  if (toldAlready(state, tellHolder(consequence, actorId), npc.entityId, consequence.topic)) {
    return noChange(`${name} already told this; it is known.`);
  }
  // Knowing something is no reason to say it (R4b playtest finding). A hostile NPC does not give
  // up a truth that reveals a secret for the asking: that takes influence, a check whose success
  // permits the tell (SRD 5.2.1 Influence; the mapping is provenance `implementation`).
  const topic = npcTopic(placement.npc, consequence.topic);
  // The author's disclosure conditions (task #74). An authored interaction's outcome is the
  // author's own decision, so it is not held back here.
  if (topic && !scope.authored) {
    const withheld = disclosureProblem(world, state, name, consequence.topic, topic.entry, scope);
    if (withheld) return withheld;
  }
  if (
    how === 'no-roll' &&
    npc.attitude === 'hostile' &&
    topic?.kind === 'knows' &&
    topic.entry.secretId !== undefined
  ) {
    return impossible(
      `${name} is hostile and would not give up "${consequence.topic}" for the asking: answer guardedly or not at all, or ask for a check (Influence) whose success permits the tell.`,
    );
  }
  return undefined;
}

/**
 * Why an NPC will not share a topic now, by its authored `shareWhen` and `guarded` (task #74):
 * a guarded topic outside its condition takes a check whose success permits it; an unguarded one
 * is not told at all until the circumstances change.
 */
function disclosureProblem(
  world: SessionWorld,
  state: SessionState,
  name: string,
  topic: string,
  entry: TopicDisclosure,
  scope: ApplyScope,
): Problem | undefined {
  const now = topicDisclosure(world, state, entry);
  if (now === 'free') return undefined;
  if (now === 'withheld') {
    return impossible(
      `${name} will not share "${topic}" as things stand, and no check changes that: answer guardedly or not at all. The circumstances have to change first.`,
    );
  }
  if (scope.how === 'no-roll') {
    return impossible(
      `${name} would not share "${topic}" for the asking: answer guardedly, or ask for a check (Influence) whose success permits the tell.`,
    );
  }
  if (scope.result === 'failure') {
    return impossible(
      `A failed check does not get "${topic}" out of ${name}: only the success outcome may tell it.`,
    );
  }
  return undefined;
}

function tellEvents(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Tell,
): PendingEvent[] {
  const placement = world.adventure.placements.find((p) => p.entityId === consequence.npcId)!;
  const held = npcTopic(placement.npc, consequence.topic)!;
  const secretId = held.kind === 'knows' ? held.entry.secretId : undefined;
  const secret = world.adventure.secrets.find((candidate) => candidate.id === secretId);
  const text = held.entry.text ?? secret?.clue ?? consequence.topic;
  const holder = tellHolder(consequence, actorId);
  const events: PendingEvent[] = [
    {
      type: 'TopicTold',
      payload: {
        npcId: consequence.npcId,
        topic: consequence.topic,
        text,
        holder,
        private: consequence.private,
      },
      audience: { kind: 'holders', holders: [holder] },
    },
  ];
  if (secret) {
    const secretHolder = discoveryHolder(secret.kind, consequence.knownBy, actorId);
    if (!knowledgeOf(state, holderKey(secretHolder)).discoveredSecrets.includes(secret.id)) {
      events.push({
        type: 'SecretDiscovered',
        payload: {
          secretId: secret.id,
          name: secret.name,
          clue: secret.clue,
          locationId: secret.locationId,
          holder: secretHolder,
          private: consequence.private && secretHolder.kind === 'character',
        },
        audience: { kind: 'holders', holders: [secretHolder] },
      });
    }
  }
  return events;
}

/** The secret a told topic reveals, as a discovery, for what finding it reveals on the map. */
function toldDiscovery(world: SessionWorld, consequence: Consequence): Consequence | undefined {
  if (consequence.category !== 'tell') return undefined;
  const placement = world.adventure.placements.find((p) => p.entityId === consequence.npcId);
  const held = npcTopic(placement?.npc, consequence.topic);
  const secretId = held?.kind === 'knows' ? held.entry.secretId : undefined;
  return secretId === undefined
    ? undefined
    : {
        category: 'discovery',
        secretId,
        knownBy: consequence.knownBy,
        private: consequence.private,
      };
}

function discoveryHolder(
  kind: 'secret-door' | 'hidden-object' | 'lore',
  knownBy: 'party' | 'actor',
  actorId: string,
): Holder {
  // A door or a hidden object is a physical fact of the shared map: the whole party learns it.
  return kind !== 'lore' || knownBy === 'party'
    ? { kind: 'party' }
    : { kind: 'character', characterId: actorId };
}

/** The events that apply one consequence to the current state. */
function eventsFor(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
): PendingEvent[] {
  switch (consequence.category) {
    case 'npc-attitude':
      return [
        {
          type: 'NpcAttitudeChanged',
          payload: {
            entityId: consequence.npcId,
            from: state.creatures[consequence.npcId]!.attitude!,
            to: consequence.attitude,
          },
          // A disguised creature's real attitude is part of what it hides (ADR 0024, R5).
          audience: disguiseHolds(world, state, consequence.npcId)
            ? { kind: 'server' }
            : { kind: 'party' },
        },
      ];
    case 'discovery': {
      const secret = adventureAt(world, state.creatures[actorId]!.locationId).secrets.find(
        (candidate) => candidate.id === consequence.secretId,
      )!;
      const holder = discoveryHolder(secret.kind, consequence.knownBy, actorId);
      return [
        {
          type: 'SecretDiscovered',
          payload: {
            secretId: secret.id,
            name: secret.name,
            clue: secret.clue,
            locationId: secret.locationId,
            holder,
            private: consequence.private,
          },
          audience: { kind: 'holders', holders: [holder] },
        },
      ];
    }
    case 'environment': {
      const object = adventureAt(world, state.creatures[actorId]!.locationId).objects.find(
        (candidate) => candidate.id === consequence.objectId,
      )!;
      return [
        {
          type: 'ObjectStateChanged',
          payload: {
            objectId: object.id,
            locationId: object.locationId,
            from: state.objects[object.id]!.state,
            to: consequence.state,
          },
          audience: { kind: 'party' },
        },
      ];
    }
    case 'custody': {
      const { item, to } = consequence;
      const from =
        item.kind === 'object'
          ? state.objects[item.objectId]!.carriedBy
          : (consequence.from ??
            keyHoldersOf(world, state, item.objectId).find(
              (holder) => !handoverProblem(world, state, holder, to),
            ) ??
            keyHoldersOf(world, state, item.objectId)[0]!);
      const seen = [from, to].some((id) => id !== null && state.creatures[id]?.faction === 'party');
      return [
        {
          type: 'ItemTransferred',
          payload: { item: { ...item }, from, to },
          audience: seen ? { kind: 'party' } : { kind: 'server' },
        },
      ];
    }
    case 'temporary-effect':
      return [
        {
          type: 'TemporaryEffectChanged',
          payload: {
            entityId: consequence.targetId,
            effect: consequence.effect,
            applied: consequence.apply,
          },
          audience: { kind: 'party' },
        },
      ];
    case 'rename-entity':
      return [
        {
          type: 'EntityRenamed',
          payload: { entityId: consequence.entityId, name: consequence.name },
          audience: { kind: 'party' },
        },
      ];
    case 'set-state':
      return [stateChangedEvent(world, state, consequence.id, consequence.value)];
    case 'tell':
      return tellEvents(world, state, actorId, consequence);
    case 'escort':
      return [
        {
          type: 'EscortStarted',
          payload: { npcId: consequence.npcId, leaderId: consequence.leaderId },
          audience: { kind: 'party' },
        },
      ];
    case 'end-escort':
      return [
        {
          type: 'EscortEnded',
          payload: {
            npcId: consequence.npcId,
            leaderId: state.creatures[consequence.npcId]!.escortedBy!,
            reason: 'released',
          },
          audience: { kind: 'party' },
        },
      ];
    default: {
      const holder: Holder =
        consequence.knownBy === 'actor'
          ? { kind: 'character', characterId: actorId }
          : { kind: 'party' };
      return [
        {
          type: 'FactRecorded',
          payload: {
            category: consequence.category,
            subjectIds: [...consequence.subjectIds],
            text: consequence.text,
            holder,
            private: consequence.private,
            rememberedBy: perceivers(world, state, actorId, consequence.subjectIds),
          },
          audience: { kind: 'holders', holders: [holder] },
        },
      ];
    }
  }
}

/** Applies pending events to a scratch copy of state (sequence numbers are provisional). */
export function applyPending(state: SessionState, events: readonly PendingEvent[]): SessionState {
  let next = state;
  for (const pending of events) {
    next = applyEvent(next, {
      seq: next.lastSeq + 1,
      type: pending.type,
      payload: pending.payload,
    } as GameEvent);
  }
  return next;
}

/** The walk an environment change by the actor needs first, if any (`approachPlan`). */
function approachFor(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
  scope: ApplyScope,
): PendingEvent | undefined {
  if (consequence.category !== 'environment') return undefined;
  if ((consequence.by ?? actorId) !== actorId) return undefined;
  // An authored outcome with no "by" is the interaction's effect, not the actor's hands on the
  // thing (ADR 0024): pulling a lever opens a door across the room without walking to the door.
  if (scope.authored && consequence.by === undefined) return undefined;
  const object = world.adventure.objects.find((candidate) => candidate.id === consequence.objectId);
  const record = state.objects[consequence.objectId];
  if (!object || !record) return undefined;
  const byControl =
    object.mechanism !== undefined &&
    record.state === 'closed' &&
    consequence.state === object.mechanism.opensTo;
  const plan = approachPlan(world, state, actorId, object, byControl);
  return plan.ok ? plan.move : undefined;
}

/**
 * Applies consequences one by one against the world as it is now. A consequence that no longer
 * applies is recorded as not applied with its reason (ADR 0016 section 5); the rest apply. Opening
 * a door or a secret door reveals what the party can now see.
 */
export function applyConsequences(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequences: readonly Consequence[],
  scope: ApplyScope = { targetIds: [], how: 'roll' },
): ConsequenceOutcome {
  let scratch = state;
  const events: PendingEvent[] = [];
  const notApplied: NotApplied[] = [];
  for (const consequence of consequences) {
    const problem = applicabilityProblem(world, scratch, actorId, consequence, scope);
    if (problem) {
      notApplied.push({ consequence, reason: problem.reason, kind: problem.kind });
      continue;
    }
    // Handling something across the room: the actor walks up to it first, then the change is
    // checked again against the world as the walk left it (task #86).
    const walk = approachFor(world, scratch, actorId, consequence, scope);
    if (walk) {
      scratch = applyPending(scratch, [walk]);
      events.push(walk);
      const after = applicabilityProblem(world, scratch, actorId, consequence, scope);
      if (after) {
        notApplied.push({ consequence, reason: after.reason, kind: after.kind });
        continue;
      }
    }
    const produced = eventsFor(world, scratch, actorId, consequence);
    scratch = applyPending(scratch, produced);
    events.push(...produced);
    const reveals = toldDiscovery(world, consequence) ?? consequence;
    if (reveals.category === 'environment' || reveals.category === 'discovery') {
      const revealed = revealedBy(world, scratch, actorId, reveals);
      if (revealed) {
        scratch = applyPending(scratch, [revealed]);
        events.push(revealed);
      }
    }
  }
  const outcomes = progressEvents(world, scratch);
  scratch = applyPending(scratch, outcomes);
  events.push(...outcomes);
  // An escort the batch made impossible (an NPC turned unwilling, knocked out, tied up again, or
  // the ending reached) ends in the same batch, so narration hears of it with the rest.
  const lapsed = escortLapseEvents(world, scratch);
  scratch = applyPending(scratch, lapsed);
  events.push(...lapsed);
  // And an NPC it sent away leaves the board in it (R8 engine fixes).
  const departures = departureEvents(world, scratch);
  scratch = applyPending(scratch, departures);
  events.push(...departures);
  return { events, notApplied, state: scratch };
}

function revealedBy(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
): PendingEvent | undefined {
  const locationId = state.creatures[actorId]!.locationId;
  const ids = new Set(newlyVisibleFromParty(world, state, locationId));
  if (consequence.category === 'discovery') {
    const secret = world.adventure.secrets.find(
      (candidate) => candidate.id === consequence.secretId,
    )!;
    const known = new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
    // A secret door with a door object of its own stays shut when found: what lies behind it is
    // revealed when the door opens and the party can see through it (currentMap).
    if (secret.kind === 'secret-door' && !concealedDoorOf(world, secret.id)) {
      for (const id of secret.revealsRegions) if (!known.has(id)) ids.add(id);
    }
  }
  if (ids.size === 0) return undefined;
  return {
    type: 'RegionsRevealed',
    payload: { locationId, regionIds: [...ids].sort(), holder: { kind: 'party' } },
    audience: { kind: 'party' },
  };
}

/** Server-only records of what did not apply, for the record and the narration context. */
export function notAppliedEvents(
  adjudicationId: number,
  notApplied: readonly Pick<NotApplied, 'consequence' | 'reason'>[],
): PendingEvent[] {
  return notApplied.map(({ consequence, reason }) => ({
    type: 'ConsequenceNotApplied',
    payload: { adjudicationId, consequence, reason },
    audience: { kind: 'server' },
  }));
}
