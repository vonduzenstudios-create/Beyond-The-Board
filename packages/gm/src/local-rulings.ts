import { adventureAt } from '@btb/session';
import { offerRequest } from '@btb/session';
import { lastPublicAction, witnessedConversation } from './recent-result';
import { proposedMethod } from './context';
import type { Interaction, InteractiveObject } from '@btb/content';
import { asksForSheetAdvice } from './character-reference';
import {
  actionFollowUp,
  agreementRecap,
  isCombatQuestion,
  isExtendedQuestion,
  isLeadQuestion,
  isTacticQuestion,
  isBargainQuestion,
  spokenIntroduction,
  personalStatement,
  personalRecallQuestion,
  isSurroundingsQuestion,
  roomRequestDetails,
} from '@btb/core';
import { objectBlocksPassage, type ActionPurpose, type ConsequenceInput } from '@btb/rules';
import {
  shownName,
  approachPlan,
  availableInteractions,
  isCreatureVisibleToParty,
  knowledgeOf,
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
  NEGATION,
  phraseIsBare,
  plainRequest,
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
    | 'combat-question'
    | 'introduction'
    | 'personal-statement'
    | 'recall-question'
    | 'result-question'
    | 'tactic-question'
    | 'bargain-question'
    | 'lead-question'
    | 'sheet-question'
    | 'invitation'
    | 'look'
    | 'mechanism'
    | 'interaction'
    | 'unlock'
    | 'already-open'
    | 'which-door'
    | 'open-door'
    | 'close-door'
    | 'no-door'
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

export { isSurroundingsQuestion, SURROUNDINGS_QUESTION } from '@btb/core';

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
/**
 * Going down or up, and climbing: routine movement only along a way that is there to be used (a
 * door, hatch or ladder in the scene, or a known room the words lead to). See `climbRuling`.
 */
const VERTICAL_PHRASE =
  /\b(?:go (?:down|up)|walk (?:down|up)|step down|head (?:down|up)|(?:climb|clamber|crawl) (?:down|up|in|into|through|out)|descend|ascend)\b/;
const PASSAGE_WORDS = [
  'ladder',
  'stairs',
  'stair',
  'staircase',
  'steps',
  'hatch',
  'trapdoor',
  'ramp',
];
/** Things a character climbs over or up, as opposed to a way through: attempts for the GM. */
const CLIMBED_OBSTACLES = [
  'wall',
  'cliff',
  'tree',
  'rope',
  'window',
  'roof',
  'chimney',
  'fence',
  'rock',
  'boulder',
  'pillar',
  'column',
  'statue',
  'shelf',
  'shelves',
  'rubble',
  'ledge',
  'rafter',
  'beam',
  'table',
];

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
  return adventureAt(world, actor.locationId).objects.filter(
    (object) =>
      object.locationId === actor.locationId &&
      isObjectVisibleToParty(world, state, object) &&
      (record.targetIds.includes(object.id) ||
        record.clarification?.answerTargetIds?.includes(object.id) === true ||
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
  return interaction && authoredRuling(state, interaction);
}

function authoredRuling(state: SessionState, interaction: Interaction): LocalRuling | undefined {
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
  state: SessionState,
  actor: NonNullable<SessionState['creatures'][string]>,
  door: InteractiveObject,
  current: 'open' | 'broken',
): string {
  // Only a room the party already knows is named: never what lies beyond, unseen (task #86).
  const known = knownRegionIds(state, actor.locationId);
  const side = objectRegionIds(world, door)
    .filter((id) => !regionIdsOf(world, actor).includes(id) && known.has(id))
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

/** The regions of a location the party has seen or been told of. */
function knownRegionIds(state: SessionState, locationId: string): Set<string> {
  return new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
}

/** Words that never tell one door from another: articles, door words, states and verbs. */
const PLAIN_WORDS = new Set([
  'the',
  'and',
  'with',
  'from',
  'that',
  'this',
  'one',
  'door',
  'doors',
  'doorway',
  'its',
  'into',
  'open',
  'opened',
  'closed',
  'shut',
  'locked',
  'unlocked',
  'broken',
  'stands',
  'there',
  'which',
  'try',
  'want',
  'just',
  'please',
  'mean',
  'other',
  'him',
  'her',
  'them',
  'you',
  'your',
  'our',
  ...OPEN_VERBS,
]);

function descriptiveWords(door: InteractiveObject): Set<string> {
  return new Set(
    `${door.name} ${door.description} ${door.aliases.join(' ')}`
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((word) => word.length >= 3 && !PLAIN_WORDS.has(word)),
  );
}

/** Whether a phrase begins with one of the names, after an article or a few describing words. */
function phraseStartsWithName(phrase: string, names: readonly string[]): boolean {
  return phraseNames(headOf(phrase), names);
}

const PREPOSITIONS = [
  'beside',
  'by',
  'near',
  'next',
  'of',
  'on',
  'in',
  'under',
  'behind',
  'at',
  'with',
  'from',
  'to',
  'into',
  'toward',
  'towards',
  'for',
];

/** A phrase up to its first preposition: "the oak door" of "the oak door by the stairs". */
function headOf(phrase: string): string {
  const words = phrase.trim().split(/\s+/);
  const cut = words.findIndex((word) => PREPOSITIONS.includes(word));
  return (cut === -1 ? words : words.slice(0, cut)).join(' ');
}

/** Feet from the actor to the door, straight across the grid: for "the nearer one" only. */
function feetTo(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  door: InteractiveObject,
) {
  const actor = state.creatures[actorId]!;
  return distanceFeet(creatureFootprint(world, actor), objectCells(door));
}

/** Words that say nothing about which door: articles, pronouns, places, "one", "door". */
const FILLER = new Set([
  'the',
  'a',
  'an',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'my',
  'our',
  'one',
  'ones',
  'please',
  'just',
  'door',
  'doors',
  'doorway',
  'doorways',
  'i',
  'mean',
  'want',
  'go',
  'with',
  'beside',
  'by',
  'near',
  'next',
  'of',
  'on',
  'in',
  'under',
  'behind',
  'at',
  'from',
  'to',
  'into',
  'there',
  'here',
  'yes',
  'ok',
  'okay',
]);
const STATE_WORDS = new Set(['open', 'opened', 'closed', 'shut', 'locked', 'unlocked']);
const POSITION_WORDS = new Set([
  'nearer',
  'nearest',
  'closer',
  'closest',
  'farther',
  'farthest',
  'further',
  'furthest',
]);
const CUE_STATES: Record<string, readonly string[]> = {
  open: ['open', 'broken'],
  opened: ['open', 'broken'],
  closed: ['closed', 'locked'],
  shut: ['closed', 'locked'],
  locked: ['locked'],
  unlocked: ['closed', 'open'],
};

/** A phrase without the action's own leading verbs: "the open door" of "I force open the open door". */
function withoutVerb(phrase: string): string {
  return phrase.replace(
    /^\s*(?:\/me\s+)?(?:i\s+)?(?:(?:try|want|need)\s+to\s+)?(?:(?:open|push|pull|force|shove|kick|break|pry|heave)\s+)+/,
    '',
  );
}

/**
 * Words that place the door by another thing ("the door beside the iron door", "the one next to
 * the stairs"): a landmark, not the door. Read only by the GM (review of PR 94).
 */
const RELATIONAL =
  /\b(?:beside|by|near|next to|behind|beyond|under|past|opposite|across from|left of|right of|between|facing|nearest to|closest to)\b/;

/** The words that would single a door out: anything not filler, a state or a position. */
function qualifiers(phrase: string): string[] {
  return phrase
    .split(/[^a-z]+/)
    .filter(
      (word) =>
        word.length > 0 &&
        !FILLER.has(word) &&
        !STATE_WORDS.has(word) &&
        !POSITION_WORDS.has(word) &&
        !/^[a-z]+ly$/.test(word),
    );
}

/**
 * Whether a clarification answer only says which door (review of PR 94): no negation, condition
 * or question, and every word either says nothing about which, or is a state, a position, or a
 * word of one of the doors' visible names or descriptions. "Close the iron door" changes the
 * action; "the one to the cellar" names something unseen: both are the GM's to read.
 */
function plainSelection(answer: string, doors: readonly InteractiveObject[]): boolean {
  const said = lower(answer).trim();
  if (NEGATION.test(said) || /\?/.test(said)) return false;
  const known = new Set(doors.flatMap((door) => [...descriptiveWords(door)]));
  const words = qualifiers(said.replace(/^(?:i\s+)?open\b/, ''));
  return words.every((word) => known.has(word));
}

/**
 * The doors the words can mean, or 'unmatched' when a cue they give fits none of them (review of
 * PR 94: an explicit cue that matches nothing never becomes a default). Cues: words of a door's
 * visible name, description or aliases ("the iron one", "the oak door"), every one of which must
 * fit; a state ("the open door", "the shut one"); nearer or farther. Visible facts only: never an
 * id, a room beyond, or anything the party has not seen.
 */
function matchDoors(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  doors: readonly InteractiveObject[],
  phrases: readonly string[],
): InteractiveObject[] | 'unmatched' {
  let left = [...doors];
  for (const word of phrases.flatMap(qualifiers)) {
    left = left.filter((door) => descriptiveWords(door).has(word));
    if (left.length === 0) return 'unmatched';
  }
  // Any state word said of the door is a cue, wherever it stands ("the open iron door", "the
  // open iron one"): only the verb itself ("open the door", "force open") is not.
  for (const phrase of phrases) {
    for (const word of withoutVerb(phrase).split(/[^a-z]+/)) {
      if (!STATE_WORDS.has(word)) continue;
      left = left.filter((door) => CUE_STATES[word]!.includes(stateOf(state, door)));
      if (left.length === 0) return 'unmatched';
    }
  }
  const text = phrases.join(' ');
  const near = /\b(?:nearer|nearest|closer|closest)\b/.test(text);
  const far = /\b(?:farther|farthest|further|furthest)\b/.test(text);
  if (near !== far && left.length > 1) {
    const feet = left.map((door) => feetTo(world, state, actorId, door));
    const best = near ? Math.min(...feet) : Math.max(...feet);
    if (feet.filter((value) => value === best).length === 1) {
      left = left.filter((_, i) => feet[i] === best);
    }
  }
  return left;
}

/** How to tell each door apart in a question: its name, then its state or distance if shared. */
function doorLabels(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  doors: readonly InteractiveObject[],
): string[] {
  const name = (door: InteractiveObject) => door.name.toLowerCase();
  const feet = doors.map((door) => feetTo(world, state, actorId, door));
  return doors.map((door, i) => {
    const twins = doors.filter((other) => name(other) === name(door));
    if (twins.length === 1) return `the ${name(door)}`;
    // Open or shut is plain to see; whether a shut door is locked is not.
    const own = LOOKS[stateOf(state, door)];
    if (twins.filter((other) => LOOKS[stateOf(state, other)] === own).length === 1) {
      return `the ${own} ${name(door)}`;
    }
    const twinFeet = doors.flatMap((other, j) => (name(other) === name(door) ? [feet[j]!] : []));
    if (twins.length === 2 && twinFeet[0] !== twinFeet[1]) {
      return `the ${feet[i] === Math.min(...twinFeet) ? 'nearer' : 'farther'} ${name(door)}`;
    }
    return `the ${name(door)} about ${feet[i]} feet away`;
  });
}

const LOOKS = { open: 'open', closed: 'shut', locked: 'shut', broken: 'broken' } as const;

/** A creature the party can see that would make walking across the room more than routine. */
function threatNearby(world: SessionWorld, state: SessionState, actorId: string): boolean {
  const actor = state.creatures[actorId]!;
  return Object.values(state.creatures).some(
    (creature) =>
      creature.locationId === actor.locationId &&
      (creature.faction === 'hostile' || creature.attitude === 'hostile') &&
      !creature.effects.includes('knocked-out') &&
      isCreatureVisibleToParty(world, state, creature),
  );
}

/**
 * "I open the door" as at a table (task #86). Which door: the one aimed at on the board; else the
 * doors of the actor's room (or within a few steps), narrowed by what the words say of them; else,
 * said plainly, the one shut door among open ones. Several left with nothing to tell them apart:
 * asked, by visible name and then state or distance, before anything moves or changes. None at
 * all: said so, never invented. A door that already stands open needs no force.
 *
 * Opening one shut, unlocked door, plainly said: the actor walks up to it (the session's own
 * movement, `approachPlan`) and opens it, with no roll. A locked door stays the target: the GM
 * tells how it might open, and the session opens it only with its key or a check. Anything less
 * routine goes to the GM: another verb (force, kick), a door worked by a mechanism or with an authored
 * interaction, scenery, a hostile creature in sight while the actor would walk, or a second
 * answer that still does not say which. A walk with no clear way is said so, and nothing changes.
 */
function doorRuling(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  nearby: readonly InteractiveObject[],
  text: string,
): LocalRuling | undefined {
  const actor = state.creatures[record.actorId]!;
  // An answer to "which door?" only picks one: a cancellation, a condition or another question is
  // the GM's to read ("Do not open the iron door", "the iron one, if it isn't trapped").
  const answer = record.clarification?.answer;
  const doors = nearby.filter((object) => object.place.kind === 'door');
  if (answer !== undefined && !plainSelection(answer, doors)) return undefined;
  // A door picked on the board with the answer wins over the one picked with the action; a pick
  // of something else is not "no pick": the GM reads it.
  const answerTargets = record.clarification?.answerTargetIds ?? [];
  const answerPicked = doors.filter((door) => answerTargets.includes(door.id));
  if (answerTargets.length > 0 && answerPicked.length === 0) return undefined;
  // A door placed by a landmark is not settled here, even with a door suggested as the target:
  // asked about when several fit, otherwise the GM's to read (review of PR 94).
  const relational =
    RELATIONAL.test(withoutVerb(lower(record.text))) ||
    (answer !== undefined && RELATIONAL.test(lower(answer)));
  const aimed =
    answerPicked.length > 0
      ? answerPicked
      : relational
        ? []
        : doors.filter((door) => record.targetIds.includes(door.id));
  // Aimed at something else (a chest, the window): not about a door.
  const aimedElsewhere = record.targetIds.some(
    (id) =>
      world.adventure.objects.some((object) => object.id === id) &&
      !aimed.some((door) => door.id === id),
  );
  if (aimedElsewhere && aimed.length === 0) return undefined;
  const saysDoor = /\bdoor(?:way)?s?\b/.test(text);
  if (
    !saysDoor &&
    aimed.length === 0 &&
    !doors.some((door) => phraseNames(text, [door.name, ...door.aliases]))
  ) {
    return undefined;
  }

  if (doors.length === 0) {
    const elsewhere = adventureAt(world, actor.locationId).objects.some(
      (object) =>
        object.place.kind === 'door' &&
        object.locationId === actor.locationId &&
        isObjectVisibleToParty(world, state, object),
    );
    return noRoll(
      'no-door',
      elsewhere
        ? 'There is no door within reach of where you stand. Walk toward the one you mean, or choose it on the board.'
        : 'You see no door here.',
      'other',
    );
  }

  // What the words say of the door: the action's object (or all of it, when it is not one plain
  // action) and the answer to any question. With a pick on the board they must agree with it.
  const action = affirmativeAction(record.text);
  const phrases = [
    action ? action.object : lower(record.text).replace(/^\/me\s+/, ''),
    ...(answer !== undefined ? [lower(answer).replace(/^(?:i\s+)?open\b/, '')] : []),
  ];
  // Which door is said by the head of the phrase ("the door" of "the door at any cost"); opening
  // it on the spot below takes every word to fit.
  const matched = matchDoors(
    world,
    state,
    record.actorId,
    aimed.length > 0 ? aimed : doors,
    phrases.map(headOf),
  );
  if (matched === 'unmatched' || matched.length === 0) return undefined;
  let candidates = matched;
  const openOnes = candidates.filter((door) => ['open', 'broken'].includes(stateOf(state, door)));
  // Opening a door, plainly: the verb is "open" and what it acts on is a door (a door word or a
  // door's name, or "it" with a door aimed at), never something else said beside one ("my
  // backpack beside the door").
  const opening = (() => {
    if (action === undefined || !verbIs(action.verb, ['open'])) return false;
    const names = ['door', 'doorway', ...doors.flatMap((door) => [door.name, ...door.aliases])];
    if (phraseIsBare(action.object)) return aimed.length > 0;
    return phraseStartsWithName(action.object, names);
  })();
  // "Open the door" among open and shut ones: the shut ones. Never the easier of two shut ones.
  if (
    candidates.length > 1 &&
    opening &&
    openOnes.length > 0 &&
    openOnes.length < candidates.length
  ) {
    candidates = candidates.filter((door) => !openOnes.includes(door));
  }
  if (candidates.length > 1) {
    // Asked once already and still not told: the GM reads the answer.
    if (record.clarification?.answer) return undefined;
    const labels = doorLabels(world, state, record.actorId, candidates);
    return {
      rule: 'which-door',
      decision: {
        kind: 'ask_clarification',
        question: `Which door do you mean: ${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}?`,
      },
    };
  }
  if (relational) return undefined;
  const door = candidates[0]!;
  const current = stateOf(state, door);
  if (current === 'open' || current === 'broken') {
    return noRoll('already-open', alreadyOpen(world, state, actor, door, current), 'operate');
  }
  if (!opening || door.fixed || door.mechanism !== undefined) return undefined;
  if (
    world.adventure.interactions.some(
      (interaction) => 'object' in interaction.on && interaction.on.object === door.id,
    )
  ) {
    return undefined;
  }
  // Locked: still the door meant. How it might open (its key, the lock, force) is the GM's to
  // tell from the adventure; the session never opens it without its key or a check.
  if (current === 'locked') return undefined;
  // Every word of the request must fit the door before it is opened here: "the door to the
  // cellar", "the door quietly, then wait" are the GM's to read.
  const strict = matchDoors(
    world,
    state,
    record.actorId,
    [door],
    [lower(record.text).replace(/^\/me\s+/, ''), ...phrases.slice(1)],
  );
  if (strict === 'unmatched' || strict.length !== 1) return undefined;
  const plan = approachPlan(world, state, record.actorId, door);
  const name = door.name.toLowerCase();
  if (!plan.ok) {
    return noRoll(
      'open-door',
      `You have no clear way to the ${name} from here. Nothing changes.`,
      'operate',
    );
  }
  if (plan.move && threatNearby(world, state, record.actorId)) return undefined;
  return noRoll(
    'open-door',
    plan.move ? `You cross to the ${name} and open it.` : `You open the ${name}.`,
    'operate',
    [{ category: 'environment', objectId: door.id, state: 'open' }],
  );
}

function knownRegionsElsewhere(
  world: SessionWorld,
  state: SessionState,
  actor: NonNullable<SessionState['creatures'][string]>,
) {
  const here = regionIdsOf(world, actor);
  const known = knownRegionIds(state, actor.locationId);
  return (world.locations.get(actor.locationId)?.map.regions ?? []).filter(
    (region) => !here.includes(region.id) && !region.secret && known.has(region.id),
  );
}

/** The words say where the way leads: "into the cellar", "down to the cellar". */
function leadsTo(text: string, name: string): boolean {
  const escaped = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(?:into|to|towards?|onto)\\s+(?:the\\s+)?${escaped}[.!]?\\s*$`).test(text);
}

/**
 * Climbing or going down or up. Something to climb (a wall, a tree, a window) is an attempt for
 * the GM. A way the party can see (a door, a hatch, a ladder) that is shut waits for it to be
 * opened; one that is there, or a known room the words lead to, is routine movement with no roll
 * (ADR 0023, vision Appendix A), and the session checks the route when the character goes. A
 * ladder or stairs only named, with nothing there, is for the GM. A way not named but described
 * as leading where the words go ("down the ladder into the cellar", a hatch "with stairs down to
 * the cellar") is that way.
 */
function climbRuling(
  world: SessionWorld,
  state: SessionState,
  actor: NonNullable<SessionState['creatures'][string]>,
  nearby: readonly InteractiveObject[],
  text: string,
): LocalRuling | undefined {
  if (hasWord(text, CLIMBED_OBSTACLES)) return undefined;
  const passages = nearby.filter(
    (object) =>
      object.place.kind === 'door' ||
      doorWords(object).some((word) => hasWord(word, PASSAGE_WORDS)),
  );
  const named = passages.filter((object) => hasWord(text, doorWords(object)));
  // "Down the ladder into the cellar": the one way here described as leading there.
  const destination = /\b(?:into|to|towards?|onto)\s+(?:the\s+)?([a-z][a-z-]*)/.exec(text)?.[1];
  if (
    destination &&
    !leadsTo(text, destination) &&
    !knownRegionsElsewhere(world, state, actor).some(
      (region) => leadsTo(text, region.name) || leadsTo(text, region.id.replace(/-/g, ' ')),
    )
  )
    return undefined;
  const described =
    destination === undefined
      ? []
      : passages.filter((object) => hasWord(object.description.toLowerCase(), [destination]));
  const ways = named.length > 0 ? named : described.length === 1 ? described : [];
  const shut = ways.filter((object) => objectBlocksPassage(stateOf(state, object)));
  if (shut.length === 1) {
    return noRoll(
      'move',
      `The ${shut[0]!.name.toLowerCase()} is shut. Open it first, then go through.`,
      'other',
    );
  }
  if (shut.length > 0) return undefined;
  const leads = knownRegionsElsewhere(world, state, actor).filter(
    (region) => leadsTo(text, region.name) || leadsTo(text, region.id.replace(/-/g, ' ')),
  );
  if (leads.length === 1) {
    const name = leads[0]!.name;
    return noRoll(
      'move',
      `To go into the ${name}, walk there on the board, or say "enter the ${name}".`,
      'other',
    );
  }
  if (ways.length === 1) {
    return noRoll(
      'move',
      `The ${ways[0]!.name.toLowerCase()} is there to use. Walk through on the board, or name the room it leads to.`,
      'other',
    );
  }
  return undefined;
}

/** The ruling the adventure and the engine already settle for this action, if any. */
export function localRuling(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): LocalRuling | undefined {
  if (record.combatChoice) return undefined;
  const offer = offerRequest(world, state, record);
  if (offer?.interaction) return authoredRuling(state, offer.interaction);
  if (offer)
    return {
      rule: 'result-question',
      decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
    };
  const actor = state.creatures[record.actorId];
  if (!actor) return undefined;
  const text = lower(`${record.text} ${record.clarification?.answer ?? ''}`);
  const aimsAtCreature = record.targetIds.some((id) => state.creatures[id] !== undefined);

  // A question for the referee never spends an action or lets a model change the world.
  // The narrator answers from the projected scene after the empty ruling is committed.
  // A simple follow-up about the public result has no new consequences.
  // A new declaration or a mixed question still needs adjudication.
  if (
    !state.encounter &&
    !record.clarification &&
    record.intentType === 'talk' &&
    !record.targetIds.length &&
    actionFollowUp(text)
  ) {
    const result = lastPublicAction(world, state, record);
    if (result && actionFollowUp(text, result))
      return {
        rule: 'result-question',
        decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
      };
  }
  const tactical =
    record.intentType === 'talk' &&
    ((state.encounter?.locationId === actor.locationId && isCombatQuestion(record.text)) ||
      (!state.encounter && isExtendedQuestion(record.text, actor.familiar?.form)));
  const hint = !state.encounter && record.intentType === 'improvise' && isLeadQuestion(record.text);
  if (asksForSheetAdvice(world, state, record)) {
    return {
      rule: 'sheet-question',
      decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
    };
  }
  if (!record.targetIds.length && !record.clarification && (hint || tactical)) {
    return {
      rule: hint ? 'lead-question' : 'combat-question',
      decision: {
        kind: 'resolve_without_roll',
        purpose: 'question',
        consequences: [],
      },
    };
  }

  // A status question never starts an escort. A direct invitation can only cite
  // an available authored invitation, including its check and all side effects.
  const target = record.targetIds.length === 1 ? state.creatures[record.targetIds[0]!] : undefined;
  if (
    !state.encounter &&
    !record.clarification &&
    target?.faction === 'neutral' &&
    isCreatureVisibleToParty(world, state, target) &&
    target.locationId === actor.locationId &&
    regionIdsOf(world, actor).some((id) => regionIdsOf(world, target).includes(id))
  ) {
    const name = shownName(world, state, target);
    const first = lower(name).split(' ')[0]!;
    const request =
      text.startsWith(first + ' ') || text.startsWith(first + ',')
        ? text
            .slice(first.length)
            .replace(/^[, ]+/, '')
            .trim()
        : text.trim();
    // A plain introduction records only the player's words. No new topic
    // is disclosed. The live narrator still supplies the listener's reply.
    const greeting = record.intentType === 'talk' && spokenIntroduction(text);
    if (
      greeting &&
      !target.effects.includes('knocked-out') &&
      (!greeting.address || greeting.address === first || greeting.address === lower(name))
    ) {
      return {
        rule: 'introduction',
        decision: { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
      };
    }
    const background = record.intentType === 'talk' && personalStatement(text);
    if (
      background &&
      !target.effects.includes('knocked-out') &&
      (!background.address || background.address === first || background.address === lower(name))
    ) {
      return {
        rule: 'personal-statement',
        decision: { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
      };
    }
    // No world action is authorized by asking about one's own tactic.
    // Leave the answer itself to the narrator, with no held speech.
    const question = text.trim();
    const full = lower(name) + ',';
    const toListener = question.startsWith(full) ? question.slice(full.length).trim() : request;
    if (record.intentType === 'talk' && !target.effects.includes('knocked-out')) {
      const prior = actionFollowUp(text, undefined, name) && lastPublicAction(world, state, record);
      if (
        (prior && actionFollowUp(text, prior, name)) ||
        (agreementRecap(text, name) && witnessedConversation(world, state, record))
      )
        return {
          rule: 'result-question',
          decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
        };
    }
    if (
      record.intentType === 'talk' &&
      !target.effects.includes('knocked-out') &&
      (isTacticQuestion(toListener) ||
        (toListener.startsWith('i mean ') &&
          proposedMethod(state.chronicle.at(-1), record.actorId, target.entityId, record.text)))
    ) {
      return {
        rule: 'tactic-question',
        decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
      };
    }
    if (
      record.intentType === 'talk' &&
      !target.effects.includes('knocked-out') &&
      isBargainQuestion(toListener)
    ) {
      return {
        rule: 'bargain-question',
        decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
      };
    }
    // A request to repeat the player's words cannot disclose a new topic or
    // commit a deal. Only match complete questions, not an attached action.
    const parts = toListener
      .split(/[?]+|,?\s+and\s+(?=what\b|did i\b|do you\b)/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      record.intentType === 'talk' &&
      parts.length &&
      !target.effects.includes('knocked-out') &&
      parts.every(
        (s) =>
          personalRecallQuestion(s) ||
          /^(?:what name did i give you|what name should you use(?: now)?|what should you call me(?: now)?|what did i (?:ask you to call me|promise(?:(?: to bring)? you)?|tell you my name was)|did i promise you anything|did i (?:ever )?ask you to call me [\p{L}'-]+(?: [\p{L}'-]+)?|do you (?:know|remember) what i promised(?: [\p{L}'-]+)?|did i tell you that|do you remember my name)$/u.test(
            s,
          ),
      )
    ) {
      return {
        rule: 'recall-question',
        decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
      };
    }
    const status =
      /^are you (?:coming with (?:me|us)|joining (?:me|us|my party|our party))[?.!]?$/.test(
        request,
      );
    const invitation =
      plainRequest(request, [
        'join my party',
        'join our party',
        'join me',
        'join us',
        'come with me',
        'come with us',
        'come along',
      ]) === 'request';
    if ((status || invitation) && target.escortedBy === record.actorId)
      return noRoll('invitation', name + ': "I’m right here. Lead on."', 'converse');
    if (invitation && !status && !target.escortedBy) {
      const choices = availableInteractions(world, state, record.actorId, record.targetIds).filter(
        (i) =>
          'npc' in i.on &&
          i.on.npc === target.entityId &&
          i.words.includes('join') &&
          i.success.some(
            (c) => c.category === 'escort' && c.npcId === target.entityId && c.leaderId === 'actor',
          ),
      );
      if (choices.length === 1) return authoredRuling(state, choices[0]!);
    }
  }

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
  if (isQuestion(record.text) || roomRequestDetails(record.text) !== undefined) return undefined;

  if (!record.clarification && !state.encounter && !NEGATION.test(text)) {
    const normalize = (s: string) =>
      lower(s)
        .trim()
        .replace(/[.!]+$/, '')
        .replace(/^okay,? (?:so )?/, '')
        .replace(/^i[’']?ll /, 'i will ')
        .replace(/\s+/g, ' ');
    const phrase = normalize(record.text);
    const match = availableInteractions(world, state, record.actorId, record.targetIds).filter(
      (i) => {
        if (!i.phrases || i.resolution !== 'no-roll') return false;
        let said = phrase;
        if ('npc' in i.on) {
          if (!record.targetIds.includes(i.on.npc)) return false;
          const name = subjectWords(world, state, i)[0]?.split(' ')[0];
          // A leading contraction is still a contraction after the spoken name.
          if (name && said.startsWith(name + ', ')) said = normalize(said.slice(name.length + 2));
        } else if (!('room' in i.on) || record.targetIds.length) return false;
        return i.phrases.some((p) => normalize(p) === said);
      },
    );
    if (match.length === 1) return authoredRuling(state, match[0]!);
  }

  // A second action or condition needs adjudication as part of the same request.
  if (
    VERTICAL_PHRASE.test(text) &&
    /\?|[.!]\s+\S|[,;]|\b(?:and|or|then|also|after|before|later|tomorrow|only|if|unless|provided|but|except|once|until|when|whenever|assuming|as long as|maybe|perhaps|might|not|never)\b|n't\b/.test(
      text,
    )
  )
    return undefined;
  const nearby = nearbyObjects(world, state, record);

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
      return noRoll(
        'already-open',
        alreadyOpen(world, state, actor, mechanismObject, current),
        'operate',
      );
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

  // A deliberate toggle only closes the named ordinary door. Never convert a question,
  // negation, complicated action, or a broken aperture into a state change.
  if (record.intentType === 'interact' && record.targetIds.length === 1 && !record.clarification) {
    const door = nearby.find((o) => o.id === record.targetIds[0] && o.place.kind === 'door');
    if (
      door &&
      !door.fixed &&
      door.use !== 'passage' &&
      !door.mechanism &&
      stateOf(state, door) === 'open' &&
      !world.adventure.interactions.some((i) => 'object' in i.on && i.on.object === door.id) &&
      lower(record.text).trim().replace(/[.!]$/, '') === 'i close the ' + lower(door.name)
    ) {
      const plan = approachPlan(world, state, record.actorId, door);
      if (!plan.ok) return noRoll('close-door', 'You cannot reach it from here.', 'operate');
      if (!plan.move || !threatNearby(world, state, record.actorId))
        return noRoll('close-door', 'You close the ' + lower(door.name) + '.', 'operate', [
          { category: 'environment', objectId: door.id, state: 'closed' },
        ]);
    }
  }

  // 3. The door the player means: walked to and opened, asked about, or already open (task #86).
  if (!aimsAtCreature && hasWord(text, OPEN_VERBS)) {
    const door = doorRuling(world, state, record, nearby, text);
    if (door) return door;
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

  // 5. Going down, up or climbing: only along a way that is there. "I climb up the wall." is an
  // attempt for the GM, and nothing is promised that the current facts do not show (review of
  // PR 101).
  if (!aimsAtCreature && !MOVE_PHRASE.test(text) && VERTICAL_PHRASE.test(text)) {
    return climbRuling(world, state, actor, nearby, text);
  }
  // 6. Walking into a room is movement, not a check. Through a door that is shut, it waits for
  // the door (the slice browser run, issue #95).
  if (!aimsAtCreature && MOVE_PHRASE.test(text)) {
    const shut = nearby.filter(
      (object) =>
        object.place.kind === 'door' &&
        objectBlocksPassage(stateOf(state, object)) &&
        hasWord(text, doorWords(object)),
    );
    if (shut.length === 1) {
      return noRoll(
        'move',
        `The ${shut[0]!.name.toLowerCase()} is shut. Open it first, then go through.`,
        'other',
      );
    }
    const named = knownRegionsElsewhere(world, state, actor).filter((region) =>
      hasWord(text, [region.name.toLowerCase(), region.id.replace(/-/g, ' ')]),
    );
    const name = named.length === 1 ? named[0]!.name : undefined;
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
