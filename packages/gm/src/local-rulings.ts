import type { Interaction, InteractiveObject } from '@btb/content';
import type { ActionPurpose, ConsequenceInput } from '@btb/rules';
import {
  shownName,
  availableInteractions,
  interactionSucceeded,
  keyHoldersOf,
  lookingProblem,
  objectReachProblem,
  creatureFootprint,
  describeRoom,
  observerOf,
  distanceFeet,
  isObjectVisibleToParty,
  objectCells,
  objectRegionIds,
  partyKnowsSecret,
  primaryRegionOf,
  regionIdsOf,
  regionName,
  type AdjudicationRecord,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import {
  actsOnSubject,
  affirmativeAction,
  phraseIsBare,
  phraseNames,
  plainlyTakes,
  verbIs,
} from './affirmative';
import type { AdjudicationDecisionInput } from './decisions';

/**
 * Authored beats played locally (docs/AI_GM_SPEC.md, "Authored beats"): the few rulings the
 * adventure data and the engine already settle, answered with no model call and no roll. Each
 * one reads only what the party can see or already knows, so its text is safe to show. Anything
 * less certain than these goes to the GM, which still has the same facts in its context.
 *
 * - "What do I see in here?": the room as the party sees it now.
 * - Using a known working mechanism ("press the worn square"): the door opens, every time.
 * - An authored interaction plainly taken ("oil the winch"): its authored resolution, by id (ADR
 *   0024, R3). Only one affirmative action whose verb is one of its words: anything less certain,
 *   and phrasing the words miss, goes to the GM, who can cite it too.
 * - Opening, pushing or forcing a door that already stands open: it is open; walk through.
 * - Inspecting an authored telltale where a secret can be found ("the clean strip"): found.
 * - "Enter the vault" said as an action: the way is open; how to walk there.
 *
 * Provenance: `implementation` for the matching, `homebrew` (adventure data) for the texts.
 */

export interface LocalRuling {
  readonly rule:
    | 'look'
    | 'mechanism'
    | 'interaction'
    | 'unlock'
    | 'already-open'
    | 'which-door'
    | 'inspect'
    | 'move';
  readonly decision: AdjudicationDecisionInput;
}

const lower = (text: string): string => text.toLowerCase().replace(/[’']/g, "'");

function hasWord(text: string, words: readonly string[]): boolean {
  return words.some((word) => {
    const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}(?:s|es|ed|ing)?\\b`).test(text);
  });
}

/** A question about the obvious surroundings, for the GM rather than anyone in the room. */
export const SURROUNDINGS_QUESTION =
  /^(?:\/me\s+)?(?:so\s+|ok(?:ay)?[,\s]+|and\s+)?(?:what\s+(?:do|can)\s+(?:i|we)\s+(?:see|notice)|what(?:'s| is)\s+(?:in\s+)?(?:here|around(?:\s+(?:me|us))?|in\s+(?:this|the)\s+(?:room|place|chamber))|what\s+does\s+(?:this|the)\s+(?:room|place|chamber)\s+look\s+like|where\s+am\s+i|where\s+are\s+we|describe\s+(?:the|this)\s+(?:room|place|chamber|area)|(?:i\s+)?look\s+at\s+(?:the|this)\s+room)\b/;

export function isSurroundingsQuestion(text: string): boolean {
  return SURROUNDINGS_QUESTION.test(lower(text).trim());
}

const OPEN_VERBS = ['open', 'push', 'pull', 'force', 'shove', 'kick', 'break', 'pry', 'heave'];
const INSPECT_VERBS = [
  'inspect',
  'examine',
  'study',
  'look at',
  'look closely',
  'check',
  'feel',
  'touch',
  'run my hand',
  'run my hands',
  'search',
  'investigate',
  'tap',
  'brush',
  'wipe',
];
const MOVE_PHRASE =
  /\b(?:enter|go (?:in|into|through|to)|walk (?:in|into|through|to)|step (?:in|into|through)|head (?:in|into|to|through)|move (?:in|into|to)|go inside|walk inside|step inside)\b/;

function doorWords(object: InteractiveObject): string[] {
  return [object.name.toLowerCase(), ...object.aliases];
}

/** Objects in the actor's room (or aimed at), visible to the party. */
function nearbyObjects(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): InteractiveObject[] {
  const actor = state.creatures[record.actorId];
  if (!actor) return [];
  const here = new Set(regionIdsOf(world, actor));
  const cells = creatureFootprint(world, actor);
  return world.adventure.objects.filter(
    (object) =>
      object.locationId === actor.locationId &&
      isObjectVisibleToParty(world, state, object) &&
      (record.targetIds.includes(object.id) ||
        objectRegionIds(world, object).some((id) => here.has(id)) ||
        distanceFeet(cells, objectCells(object)) <= 15),
  );
}

function stateOf(state: SessionState, object: InteractiveObject) {
  return state.objects[object.id]?.state ?? object.state;
}

function noRoll(
  rule: LocalRuling['rule'],
  narration: string,
  purpose: ActionPurpose,
  consequences: ConsequenceInput[] = [],
): LocalRuling {
  return { rule, decision: { kind: 'resolve_without_roll', purpose, consequences, narration } };
}

/**
 * Whether the words ask about an action rather than take it ("can I press the stone?", "is there
 * anywhere to use the key?"). Asking never executes what it asks about (ADR 0023): the GM answers.
 * Plain English grammar, not adventure vocabulary.
 */
export function isQuestion(text: string): boolean {
  const said = lower(text)
    .replace(/^\/me\s+/, '')
    .trim();
  return (
    /\?\s*["”']?\s*$/.test(said) ||
    /^(?:so\s+|and\s+|ok(?:ay)?[,\s]+)?(?:can|could|may|might|should|would|will|do|does|did|is|are|was|were|what|where|how|why|when|which|who|whose|am)\b/.test(
      said,
    )
  );
}

/** What players call the thing an interaction is attached to. */
function subjectWords(
  world: SessionWorld,
  state: SessionState,
  interaction: Interaction,
): string[] {
  const { on } = interaction;
  if ('object' in on) {
    const object = world.adventure.objects.find((candidate) => candidate.id === on.object);
    return object ? doorWords(object) : [];
  }
  if ('npc' in on) {
    const creature = state.creatures[on.npc];
    // Players call a disguised creature what it passes for (ADR 0024, R5).
    return creature ? [shownName(world, state, creature).toLowerCase()] : [];
  }
  return [regionName(world, on.room.locationId, on.room.regionId).toLowerCase()];
}

/**
 * The authored interaction the words plainly take (ADR 0024, R3): one affirmative action whose main
 * verb is one of the interaction's words and which acts on its object or NPC, named or aimed at
 * (a room's interaction acts on the room). Examining, searching, talking about or weighing the
 * thing is another verb and goes to the GM, and so does a negation, a question, a second clause or
 * a phrasal verb ("pick up"). Exactly one interaction may fit; more is the GM's to read. A check
 * already accomplished is left to the GM, which says so.
 */
function interactionRuling(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  text: string,
): LocalRuling | undefined {
  const action = affirmativeAction(text);
  if (!action) return undefined;
  const aimsAtCreature = record.targetIds.some((id) => state.creatures[id] !== undefined);
  const fits = availableInteractions(world, state, record.actorId, record.targetIds).filter(
    (interaction) => {
      if (interaction.words.length === 0) return false;
      const { on } = interaction;
      if ('room' in on) {
        return (
          !aimsAtCreature &&
          plainlyTakes(action, interaction.words, 'room', subjectWords(world, state, interaction))
        );
      }
      const id = 'object' in on ? on.object : on.npc;
      if (aimsAtCreature && !('npc' in on && record.targetIds.includes(on.npc))) return false;
      return plainlyTakes(action, interaction.words, {
        names: subjectWords(world, state, interaction),
        aimed: record.targetIds.includes(id),
      });
    },
  );
  const interaction = fits.length === 1 ? fits[0] : undefined;
  if (!interaction) return undefined;
  if (interaction.resolution !== 'no-roll') {
    if (interactionSucceeded(state, interaction.id)) return undefined;
    return {
      rule: 'interaction',
      decision: { kind: 'request_check', interactionId: interaction.id },
    };
  }
  return {
    rule: 'interaction',
    decision: {
      kind: 'resolve_without_roll',
      purpose: interaction.purpose,
      consequences: [],
      interactionId: interaction.id,
      ...(interaction.text.success ? { narration: interaction.text.success } : {}),
    },
  };
}

/**
 * Unlocking, plainly said, a lock whose key the actor holds and can reach ("I unlock the cellar
 * door", "I try to unlock it" with the door aimed at): the key turns, with no roll (SRD 5.2.1: a
 * lock yields to its key). It unlocks and nothing more; opening is the player's next choice.
 * Picking, forcing or examining the lock is another verb and goes to the GM (R4b playtest finding).
 */
function keyedUnlock(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  nearby: readonly InteractiveObject[],
  text: string,
): LocalRuling | undefined {
  const action = affirmativeAction(text);
  if (!action || !verbIs(action.verb, ['unlock'])) return undefined;
  // A method the player names is their choice ("with my lockpicks", "using a bent nail", "by
  // force"): the GM rules on it. Only a bare unlock, or one with the key itself, is settled here.
  const method = /\b(?:with|using|by|via|through)\b(.*)$/.exec(text);
  if (method && !/\bkeys?\b/.test(method[1] ?? '')) return undefined;
  const fits = nearby.filter(
    (object) =>
      stateOf(state, object) === 'locked' &&
      keyHoldersOf(world, state, object.id).includes(record.actorId) &&
      actsOnSubject(action, {
        names: doorWords(object),
        aimed: record.targetIds.includes(object.id),
      }),
  );
  const object = fits.length === 1 ? fits[0] : undefined;
  if (!object || objectReachProblem(world, state, record.actorId, object)) return undefined;
  return noRoll(
    'unlock',
    `The key turns in the lock of the ${object.name.toLowerCase()}. It is unlocked, still closed.`,
    'operate',
    [{ category: 'environment', objectId: object.id, state: 'closed' }],
  );
}

function alreadyOpen(
  world: SessionWorld,
  actor: NonNullable<SessionState['creatures'][string]>,
  door: InteractiveObject,
  current: 'open' | 'broken',
): string {
  const side = objectRegionIds(world, door)
    .filter((id) => !regionIdsOf(world, actor).includes(id))
    .map((id) => regionName(world, actor.locationId, id))[0];
  return `The ${door.name.toLowerCase()} already stands ${current === 'open' ? 'open' : 'broken open'}; nothing blocks the way${side ? ` into the ${side}` : ''}. Walk through on the board, or say "enter the ${side ?? 'room'}".`;
}

/**
 * The one mechanism this action works, if the ruling can tell (ADR 0024 R3, review of R8): the
 * words take one plain affirmative action (`affirmativeAction`: one clause, no negation, condition
 * or question) whose verb is one of its verbs, and the player aimed at it or the action names it.
 * When the player aimed at objects, only those count, so another object's words in the sentence do
 * not redirect it; otherwise exactly one named mechanism may fit. Anything else (a negated,
 * conditional or compound action, ambiguity, force, or a control out of the actor's reach) leaves
 * the action to the GM.
 */
function usedMechanism(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  nearby: readonly InteractiveObject[],
  text: string,
  aimsAtCreature: boolean,
): InteractiveObject | undefined {
  if (aimsAtCreature) return undefined;
  if (hasWord(text, ['force', 'break', 'smash', 'kick', 'shoulder', 'ram', 'batter'])) {
    return undefined;
  }
  const action = affirmativeAction(text);
  if (!action) return undefined;
  const withMechanism = nearby.filter(
    (object) => object.mechanism !== undefined && verbIs(action.verb, object.mechanism.verbs),
  );
  const aimed = withMechanism.filter((object) => record.targetIds.includes(object.id));
  // Aiming at any object, even one the ruling cannot use from here, settles which one is meant.
  const aimedAtObject = record.targetIds.some((id) =>
    world.adventure.objects.some((object) => object.id === id),
  );
  // What the verb acts on must be a mechanism, or nothing in particular ("I pull it"): pulling
  // one's hand away from it, or anything else the words name, is the GM's to read.
  const controls = (object: InteractiveObject) => [
    ...object.mechanism!.words,
    ...object.aliases,
    object.name,
    object.mechanism!.name,
  ];
  const onAMechanism =
    phraseIsBare(action.object) ||
    withMechanism.some((object) => phraseNames(action.object, controls(object)));
  if (!onAMechanism) return undefined;
  const fits = aimedAtObject
    ? aimed
    : withMechanism.filter((object) =>
        phraseNames(action.object, [...object.mechanism!.words, ...object.aliases]),
      );
  const object = fits.length === 1 ? fits[0] : undefined;
  if (!object) return undefined;
  const control = stateOf(state, object) === 'closed';
  return objectReachProblem(world, state, record.actorId, object, control) ? undefined : object;
}

/** The ruling the adventure and the engine already settle for this action, if any. */
export function localRuling(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): LocalRuling | undefined {
  const actor = state.creatures[record.actorId];
  if (!actor) return undefined;
  const text = lower(`${record.text} ${record.clarification?.answer ?? ''}`);
  const aimsAtCreature = record.targetIds.some((id) => state.creatures[id] !== undefined);

  // 1. A question about the obvious surroundings, asked of the GM.
  if (!aimsAtCreature && isSurroundingsQuestion(record.text)) {
    const regionId = primaryRegionOf(world, state, actor.entityId);
    const room = regionId
      ? describeRoom(
          world,
          state,
          actor.locationId,
          regionId,
          'requested',
          undefined,
          observerOf(world, state, actor.entityId),
        )
      : undefined;
    if (room) return noRoll('look', room.text, 'question');
  }

  // Beyond a look at the room, a question is the GM's to answer: it never works a mechanism,
  // finds a secret or walks anywhere by itself.
  if (isQuestion(record.text)) return undefined;
  const nearby = nearbyObjects(world, state, record);
  const named = (object: InteractiveObject): boolean =>
    record.targetIds.includes(object.id) || hasWord(text, doorWords(object));

  // 2. A known working mechanism, used. The object the player aimed at decides; without one, the
  // words must name exactly one mechanism. Two that both fit, or one out of the actor's reach, go
  // to the GM: this ruling never picks between objects or acts from afar.
  const mechanismObject = usedMechanism(world, state, record, nearby, text, aimsAtCreature);
  if (mechanismObject) {
    const mechanism = mechanismObject.mechanism!;
    const current = stateOf(state, mechanismObject);
    if (current === 'closed') {
      return noRoll(`mechanism`, `${mechanism.text}`, 'operate', [
        { category: 'environment', objectId: mechanismObject.id, state: mechanism.opensTo },
      ]);
    }
    if (mechanismObject.place.kind === 'door' && (current === 'open' || current === 'broken')) {
      return noRoll('already-open', alreadyOpen(world, actor, mechanismObject, current), 'operate');
    }
  }

  // 2b. An authored interaction the words plainly name.
  const authored = interactionRuling(world, state, record, text);
  if (authored) return authored;

  // 2c. Unlocking a lock with the key the actor holds.
  if (!aimsAtCreature) {
    const unlocked = keyedUnlock(world, state, record, nearby, text);
    if (unlocked) return unlocked;
  }

  // 3. A door that already stands open needs no force.
  const doors = nearby.filter((object) => object.place.kind === 'door');
  if (!aimsAtCreature && hasWord(text, OPEN_VERBS)) {
    const specific = doors.filter(named);
    const generic = /\bdoor(?:way)?s?\b/.test(text) ? doors : [];
    const candidates = specific.length > 0 ? specific : generic;
    if (candidates.length > 1 && specific.length === 0) {
      const names = candidates.map((door) => `the ${door.name.toLowerCase()}`);
      return {
        rule: 'which-door',
        decision: {
          kind: 'ask_clarification',
          question: `Which door do you mean: ${names.slice(0, -1).join(', ')} or ${names.at(-1)}?`,
        },
      };
    }
    const door = candidates[0];
    if (candidates.length === 1 && door) {
      const current = stateOf(state, door);
      if (current === 'open' || current === 'broken') {
        return noRoll('already-open', alreadyOpen(world, actor, door, current), 'operate');
      }
    }
  }

  // 4. Inspecting the telltale of a secret that can be found here.
  if (!aimsAtCreature && hasWord(text, INSPECT_VERBS)) {
    for (const secret of world.adventure.secrets) {
      if (partyKnowsSecret(state, secret.id)) continue;
      if (lookingProblem(world, state, actor.entityId, secret) !== undefined) continue;
      if (secret.revealedByInspecting.length === 0) continue;
      if (!secret.revealedByInspecting.some((phrase) => text.includes(phrase.toLowerCase()))) {
        continue;
      }
      return noRoll('inspect', `${secret.clue} What do you do?`, 'search', [
        {
          category: 'discovery',
          secretId: secret.id,
          knownBy: secret.kind === 'lore' ? 'actor' : 'party',
        },
      ]);
    }
  }

  // 5. Walking into a room is movement, not a check.
  if (!aimsAtCreature && MOVE_PHRASE.test(text)) {
    const here = regionIdsOf(world, actor);
    const location = world.locations.get(actor.locationId);
    const named = location?.map.regions.filter(
      (region) =>
        !here.includes(region.id) &&
        !region.secret &&
        hasWord(text, [region.name.toLowerCase(), region.id.replace(/-/g, ' ')]),
    );
    const name = named?.length === 1 ? named[0]!.name : undefined;
    return noRoll(
      'move',
      name
        ? `Nothing stops you going into the ${name}. Walk there on the board, or say "enter the ${name}".`
        : 'Nothing stops you. Walk there on the board, or name the room you want to enter.',
      'other',
    );
  }
  return undefined;
}
