import { compass, compassIndex, localCell, type LocalPoint } from './compass';
import {
  discussesOffer,
  matchOfferAction,
  offerActionText,
  type OfferView,
  type OfferAction,
} from '@btb/protocol';
import {
  addressedListeners,
  isTacticQuestion,
  actionFollowUp,
  isBargainQuestion,
  spokenIntroduction,
  personalStatement,
  spokenRetraction,
  spokenFarewell,
  witnessRequest,
  isCombatQuestion,
  isExtendedQuestion,
  isLeadQuestion,
  isSheetQuestion,
  isSurroundingsQuestion,
  splitRoomRequest,
  roomRequestDetails,
  TERMS,
  UNITS_PER_CELL as CELL_UNITS,
  FEET_PER_CELL,
} from '@btb/core';
import type { ResourceLimits } from '@btb/content';
import type { Command, PlayerView, ResourceRef, TranscriptItem } from '@btb/protocol';
import {
  ABILITY_NAMES,
  coverLabel,
  HALF_COVER_BONUS,
  THREE_QUARTERS_COVER_BONUS,
  describeDice,
  diceSlots,
  manualDiceProblem,
  skillName,
  toolName,
  type DiceRequest,
  type DieSides,
  type IntentType,
  type RawDie,
  type RollMethod,
} from '@btb/rules';
import { batch, computed, signal, type ReadonlySignal, type Signal } from '@preact/signals-core';
import { ownTemplateId } from './adventure';
import {
  combatLogText,
  combatOrder,
  combatRollLabel,
  type CombatOrder,
  type CunningChoice,
  type CombatItem,
  type TargetChoice,
  type CombatModel,
} from './combat';
import { resourceCorrectionText, resourceTracker, type ResourceTracker } from './resources';
import type { UiState } from './ui-state';

/**
 * The text play loop on the desktop (phase 3): declaring actions in plain words, answering the
 * GM, rolling (virtual or entered by hand, ADR 0019), reading narration, the objective and the
 * journal. DOM-free, so VR panels can present the same model later.
 */

export type CommandInput = Command extends infer C
  ? C extends Command
    ? Omit<C, 'id'>
    : never
  : never;

/** Short, local-only history in tray metres and seconds. Never part of a command. */
export type CupMotion = readonly { readonly x: number; readonly z: number; readonly t: number }[];

export interface PlayDeps {
  readonly ui: UiState;
  readonly combat?: Pick<CombatModel, 'attackId' | 'attack'> &
    Partial<Pick<CombatModel, 'submitAttack' | 'cunning'>>;
  readonly submit: (command: CommandInput) => void;
  /** The optional desktop presentation submits exactly the same virtual command. */
  readonly glass?: {
    readonly onFloor?: () => boolean;
    available(slots: readonly DieSides[]): boolean;
    hint?(slots: readonly DieSides[]): string | undefined;
    readonly submit: (command: CommandInput, motion?: CupMotion) => void;
  };
  /** Where the player's own roll method preference is kept between sessions. */
  readonly preferences?: { get(): RollMethod | undefined; set(method: RollMethod): void };
  /** The host's clock, estimated from the last message (for countdowns). */
  readonly hostNow: () => number;
  /**
   * The derived limits of a party character's tracked resources (C5b), from content; undefined
   * for a template with nothing tracked. Without it, nothing is tracked.
   */
  readonly resourceLimits?: (templateId: string) => ResourceLimits | undefined;
}

export interface LogEntry {
  readonly combat?: { name: string; kind: CombatItem['kind'] };
  readonly key: string;
  /** A record with actual dice attached. Do not interpret prose as a roll. */
  readonly dice?: {
    kind: 'Check' | 'Initiative' | 'Attack' | 'Damage' | 'Healing' | 'Saving throw' | 'Death save';
    method: 'Manual' | 'Virtual' | 'Automatic';
    rawDice: readonly RawDie[];
    kept: readonly number[];
    modifiers: readonly { label: string; value: number }[];
    modifierTotal: number;
    total: number;
    bane: boolean;
    greatWeaponFighting: boolean;
    savageSetSize?: number;
  };
  /** `roll`, `room` and `notice` are written by the engine itself, never by the GM's prose. */
  readonly kind: 'action' | 'roll' | 'room' | 'notice' | 'narration' | 'streaming';
  readonly text: string;
  readonly private?: boolean;
  readonly exchangeId?: number;
  /** For a room description: the room's name. */
  readonly title?: string;
}

function recordedRollKind(item: TranscriptItem): NonNullable<LogEntry['dice']>['kind'] {
  switch (item.kind) {
    case 'initiative':
      return 'Initiative';
    case 'attack':
      return 'Attack';
    case 'damage':
      return 'Damage';
    case 'combat-action':
      if (item.rollKind === 'save') return 'Saving throw';
      if (item.rollKind === 'death-save') return 'Death save';
      if (item.rollKind === 'medicine' || item.rollKind === 'check') return 'Check';
      return 'Healing';
    default:
      return 'Check';
  }
}

/**
 * Where the player's words go. Most go to the GM as an action; a question about the obvious
 * surroundings is answered by the engine (no roll, no one targeted); walking into a room is
 * movement, the same as a click on the board.
 */
export type Route =
  | CombatOrder
  | { readonly kind: 'intent' }
  | { readonly kind: 'look' }
  | { readonly kind: 'move'; readonly regionId?: string };

export interface Target {
  readonly id: string;
  readonly name: string;
  readonly kind: 'creature' | 'object';
}

export interface RollPrompt {
  /** Stable across unrelated view updates. Local to the pending roll form. */
  readonly entryKey: string;
  /** Weapon dice per alternative. Any dice after both sets apply once. */
  readonly savageSetSize?: number;
  readonly greatWeaponFighting?: true;
  readonly bane?: true;
  readonly tacticalMind?: true;
  /** The check's adjudication; for a combat roll (ADR 0035), its roll id. */
  readonly adjudicationId: number;
  /** A combat roll: Initiative, attack or damage, for this character. */
  readonly combat?: { readonly characterId: string; readonly rollId: number };
  readonly label: string;
  readonly dc: number | undefined;
  readonly dice: string;
  readonly slots: readonly DieSides[];
  readonly modifiers: readonly { label: string; value: number }[];
  readonly advantage: 'advantage' | 'disadvantage' | 'none';
  /** Why: every source of Advantage or Disadvantage the session counted, cancelled ones too. */
  readonly edges: readonly { effect: 'advantage' | 'disadvantage'; label: string }[];
  readonly deadlineAt: number | null;
}

interface ManualField {
  readonly label: string;
  readonly caption: string;
  readonly sides: DieSides;
  readonly value: string;
  readonly problem: string | null;
  readonly tactical: boolean;
}

function manualFieldsFor(
  prompt: RollPrompt,
  faces: readonly string[],
  tacticalDie?: string,
): ManualField[] {
  const fields: ManualField[] = [];
  function add(label: string, caption: string, sides: DieSides, value: string, tactical = false) {
    const raw = value.trim();
    const valid = tactical
      ? /^(?:[1-9]|10)$/.test(raw)
      : /^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= sides;
    fields.push({
      label,
      caption,
      sides,
      value,
      tactical,
      problem: raw && !valid ? label + ' · Enter a whole number from 1 to ' + sides + '.' : null,
    });
  }
  const n = prompt.savageSetSize;
  prompt.slots.forEach((sides, index) => {
    const group =
      prompt.bane && index === prompt.slots.length - 1
        ? 'Bane'
        : !n
          ? ''
          : index < n
            ? 'Set A'
            : index < 2 * n
              ? 'Set B'
              : 'Extra';
    const number = n && index < 2 * n ? (index % n) + 1 : index + 1 - 2 * (n ?? 0);
    const label = (group ? group + ', die' : 'Die') + ' ' + number + ', a d' + sides;
    add(label, (group ? group + ' · ' : '') + 'd' + sides, sides, faces[index] ?? '');
  });
  if (tacticalDie !== undefined)
    add('Tactical Mind d10', 'Tactical Mind d10', 10, tacticalDie, true);
  return fields;
}

export const INTENT_LABELS: Readonly<Record<IntentType, string>> = {
  talk: 'Talk',
  persuade: 'Persuade',
  deceive: 'Deceive',
  intimidate: 'Intimidate',
  insight: 'Read someone',
  search: 'Search',
  interact: 'Use or open',
  improvise: 'Try something',
};

/**
 * Verbs that name what the player's character does. They count only where the character is
 * the one doing it (the start of a sentence, or after "I", "we", "let me", "then"...), so
 * "my sister disappeared while searching" is not a search.
 */
const INTENT_VERBS: readonly [IntentType, readonly string[]][] = [
  ['intimidate', ['threaten', 'intimidate', 'scare', 'menace', 'frighten', 'demand']],
  ['deceive', ['lie', 'trick', 'deceive', 'pretend', 'bluff', 'fool', 'feign']],
  ['persuade', ['persuade', 'convince', 'plead', 'beg', 'bribe', 'bargain', 'haggle', 'urge']],
  ['insight', ['read', 'study his', 'study her', 'study their', 'watch his', 'watch her']],
  [
    'search',
    [
      'search',
      'look for',
      'look around',
      'examine',
      'inspect',
      'investigate',
      'feel along',
      'poke around',
      'pokes around',
    ],
  ],
  [
    'interact',
    [
      'open',
      'unlock',
      'pick',
      'force',
      'break',
      'close',
      'push',
      'pull',
      'take',
      'use',
      'lift',
      'press',
      'touch',
      'tap',
      'kick',
      'knock',
    ],
  ],
  [
    'talk',
    [
      'ask',
      'tell',
      'say',
      'talk',
      'speak',
      'greet',
      'thank',
      'reply',
      'answer',
      'explain',
      'introduce',
      'apolog',
      'call out',
      'shout',
      'whisper',
    ],
  ],
];

/** Where a verb is the character's own: the start of a sentence or after a subject. */
const SUBJECT = String.raw`(?:^|[.!?;:]\s*|\b(?:i|we|i'll|we'll|i'd|let me|let's|then|and|to|try to|tries to)\s+(?:\w+ly\s+)?)`;

/** Words that show the player is speaking to someone, not acting on the world. */
const ADDRESS =
  /(^|\s)["“]|\?|^(where|what|who|why|how|when|which|is|are|can|could|do|does|did|will|would|have|has)\b|\b(you|your|sir|madam|ma'am|friend|hello|hi|greetings|good (morning|evening|day)|thank|please|him|her|them)\b/;

const SOCIAL_SKILLS = new Set<IntentType>(['persuade', 'deceive', 'intimidate', 'insight']);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((word) => word.length >= 4);
}

/**
 * Words that place a thing by another ("the door beside the iron door"): what follows is a
 * landmark, not what the action is aimed at (task #86).
 */
export const RELATIONAL =
  /\b(?:beside|by|near|next to|behind|beyond|under|past|opposite|across from|left of|right of|between|facing|nearest to|closest to)\b/;

/** The words before the first landmark: the things the action itself names. */
function beforeLandmark(lower: string): string {
  const match = RELATIONAL.exec(lower);
  return match ? lower.slice(0, match.index) : lower;
}

/** Nouns too common to name one thing by themselves ("the door" when there are several). */
const GENERIC_NOUNS = new Set(['door', 'doors', 'doorway', 'wall', 'walls', 'room', 'floor']);

/**
 * Whether the words name an object by what the player sees of it (task #86): its kind (the last
 * word of its name, "window", "trapdoor") and, when that kind is as common as "door", another word
 * of its name with it ("the iron door" for an "Iron-bound door"). A word it only shares with
 * something else ("oak" of an oak table, "iron" of iron bars) never selects it, and neither does
 * its id: ids are authoring terms the player never sees.
 */
function namesObject(lower: string, name: string): boolean {
  const said = new Set(lower.split(/[^a-z]+/).map((word) => word.replace(/(?:es|s)$/, '')));
  const own = name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 3)
    .map((word) => word.replace(/(?:es|s)$/, ''));
  const kind = own.at(-1);
  if (kind === undefined || !said.has(kind)) return false;
  if (!GENERIC_NOUNS.has(kind) && !GENERIC_NOUNS.has(`${kind}s`)) return true;
  return own.slice(0, -1).some((word) => said.has(word));
}

/** The visible creatures and objects an action could be aimed at. */
export function targetsIn(view: PlayerView): Target[] {
  const mine = new Set(view.you.characterIds);
  return [
    ...view.creatures
      .filter((creature) => !mine.has(creature.entityId))
      .map((creature) => ({
        id: creature.entityId,
        name: creature.name,
        kind: 'creature' as const,
      })),
    ...view.objects.map((object) => ({
      id: object.id,
      name: object.name,
      kind: 'object' as const,
    })),
  ];
}

/** Words that make what follows a purpose ("I need to search..."), not the action itself. */
const PURPOSE = /\b(?:need|needs|want|wants|have|has|hope|hoped|came|come|wish|meant)\s+to\s+$/;

/**
 * The character's main verb (the action), if any names an intent: the first one that is not only
 * a purpose. "I need to search for clues. I beg you let me in" is a plea, not a search.
 */
function verbOf(lower: string): IntentType | undefined {
  let found: { type: IntentType; at: number; purpose: boolean } | undefined;
  for (const [type, verbs] of INTENT_VERBS) {
    for (const verb of verbs) {
      const pattern = new RegExp(
        `${SUBJECT}(${verb})(?:s|es|d|ed|ing|e|ize|ise|izes|ises)?\\b`,
        'gd',
      );
      for (const match of lower.matchAll(pattern)) {
        const start = match.indices?.[1]?.[0] ?? match.index;
        // “Should we press on?” asks whether to continue. Pressing on a
        // specific thing is still an interaction.
        if (
          verb === 'press' &&
          /^press on(?=\s*(?:[.,?!;]|$)|\s+(?:or|toward|towards|instead|together)\b)/.test(
            lower.slice(start),
          )
        )
          continue;
        const purpose = PURPOSE.test(lower.slice(0, start));
        const better =
          !found || (found.purpose && !purpose) || (found.purpose === purpose && start < found.at);
        if (better) found = { type, at: start, purpose };
      }
    }
  }
  return found?.type;
}

/** Social range, in position units (120 per foot). */
const EARSHOT_UNITS = 60 * 120;

/** Close enough to keep talking to someone in the next room, in position units. */
const NEARBY_UNITS = 30 * 120;

/** The region id at a position, from the map the player can see; undefined if not known. */
function regionAt(view: PlayerView, position: { x: number; z: number }): string | undefined {
  const map = view.location?.map;
  if (!map) return undefined;
  const key =
    map.rows[Math.floor(position.z / CELL_UNITS)]?.[
      Math.floor(position.x / CELL_UNITS) - (map.minCol ?? 0)
    ];
  return map.regions.find((region) => region.key === key)?.id;
}

/**
 * Whether a creature is present for a conversation: in the player's character's room (when the
 * map says), or close by. Someone in another room is not spoken to unless named.
 */
function present(view: PlayerView, creatureId: string): boolean {
  const me = view.creatures.find((creature) => view.you.characterIds[0] === creature.entityId);
  const other = view.creatures.find((creature) => creature.entityId === creatureId);
  if (!me || !other) return false;
  const distance = Math.hypot(other.position.x - me.position.x, other.position.z - me.position.z);
  if (distance > EARSHOT_UNITS) return false;
  const mine = regionAt(view, me.position);
  const theirs = regionAt(view, other.position);
  if (mine === undefined || theirs === undefined) return true;
  return mine === theirs || distance <= NEARBY_UNITS;
}

/** The nearest other creature present for a conversation. */
function nearestCreature(view: PlayerView): Target | undefined {
  const me = view.creatures.find((creature) => view.you.characterIds[0] === creature.entityId);
  if (!me) return undefined;
  let best: { target: Target; distance: number } | undefined;
  for (const creature of view.creatures) {
    if (view.you.characterIds.includes(creature.entityId)) continue;
    if (!present(view, creature.entityId)) continue;
    const distance = Math.hypot(
      creature.position.x - me.position.x,
      creature.position.z - me.position.z,
    );
    if (best && best.distance <= distance) continue;
    best = {
      target: { id: creature.entityId, name: creature.name, kind: 'creature' },
      distance,
    };
  }
  return best?.target;
}

/**
 * "Where Tobin told me", "as Tobin said", "the key I got from Tobin": a creature named as the
 * source of what the player knows or holds, not the one the action is aimed at. "Take the key from
 * it" still aims at it: only a finished acquisition ("got", "was given") makes a source.
 */
function namedAsSource(lower: string, name: string): boolean {
  const word = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (
    new RegExp(`\\b(?:where|what|as|like|that|how)\\s+(?:\\w+\\s+){0,2}${word}\\b`).test(lower) ||
    new RegExp(
      `\\b(?:got|received|took|bought|stole|won|found|was given|were given|had)\\s+(?:\\w+\\s+){0,3}?from\\s+(?:\\w+\\s+){0,2}${word}\\b`,
    ).test(lower) ||
    new RegExp(`\\b${word}\\s+(?:gave|handed|lent|sold)\\b`).test(lower) ||
    new RegExp(
      `\\b${word}\\s+(?:told|said|says|showed|mentioned|described|suggested|pointed|meant)\\b`,
    ).test(lower)
  );
}

/** A question rather than a statement or an action. */
function isQuestion(lower: string): boolean {
  return (
    /\?\s*$/.test(lower) ||
    /^(?:so\s+|and\s+|ok(?:ay)?[,\s]+)?(?:where|what|who|why|how|when|which|is|are|can|could|do|does|did|will|would|should|may|might|have|has)\b/.test(
      lower,
    )
  );
}

function namedSpeaker(person: Target, name: string) {
  const full = person.name.toLowerCase();
  return full === name || full.split(/\s+/).includes(name);
}

function anotherSpeaker(body: string, people: Target[]) {
  return body.split(/[?!.;]+/).some((sentence) => {
    const parts = sentence.split(/[,:]/);
    if (parts.length === 1) return false;
    return parts.some((part) =>
      people.some((p) => namedSpeaker(p, part.trim().replace(/^and /, ''))),
    );
  });
}

// A proposal may include several sentences and people. A name inside
// the terms is not an addressee. Leave mixed actions on the usual path.
function bargainSpeech(body: string) {
  // A claim about this listener's promise may name its beneficiary.
  if (
    /^(?:(?:somebody|someone) (?:says|told me) )?you promised [^.!?,;:]+\. (?:is|was) (?:this|that|it) part of (?:the|our|that) (?:deal|bargain|agreement)\?$/.test(
      body,
    ) &&
    !/\b(?:then|and (?:i|we)|but (?:i|we))\b/.test(body)
  )
    return true;
  if (!/\b(?:if|(?:my|our) offer|promise|trade|agree|in return|give you my word)\b/.test(body))
    return false;
  const lines = body
    .split(/[.!?;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return lines.every((line) => {
    if (
      /\b(?:then|and|but|so|also|before|after|while|as)\s+(?:i|we) (?!will\b|promise\b|keep\b|can['’]t guarantee (?:it|that)$)|,\s*(?:i|we) (?!will\b|promise\b)/.test(
        line,
      )
    )
      return false;
    // “I agree and open the gate” omits the subject of the second verb.
    // “Would you agree and open the gate?” still asks the other person.
    if (
      /^(?:i|we|here|that)\b/.test(line) &&
      line
        .split(/\b(?:and|then|but|also|so)\s+|,\s*/)
        .slice(1)
        .some((part) => {
          const verb = verbOf(part);
          return (verb && verb !== 'talk') || MOVEMENT.test(part);
        })
    )
      return false;
    if (
      /^(?:that(?:['’]s| is) (?:my|our) offer|(?:i|we) (?:keep|maintain|ensure|guarantee)\b.*)$/.test(
        line,
      )
    )
      return true;
    if (/^(?:if|what|why|how|will|would|could|can|do|did|have|is|are)\b/.test(line)) return true;
    if (/^(?:i(?:['’]m| am) (?:only|just) asking|this is (?:still )?a question)$/.test(line))
      return true;
    if (
      /^(?:here(?:['’]s| is) (?:my|our) offer|(?:i|we) (?:give you (?:my|our) word|can['’]t agree|promise|agree to those terms))\b/.test(
        line,
      )
    )
      return true;
    return /^(?:in return you|(?:please|you) (?:leave|release|free|call|untie|let)|[\p{L}'’-]+(?: [\p{L}'’-]+)?(?: will|['’]ll))\b/u.test(
      line,
    );
  });
}

// Resolve a single explicitly named listener before looking for verbs, objects and
// descriptive words inside the question. A declaration followed by a
// question must still take the ordinary action path.
function namedQuestion(line: string, view: PlayerView) {
  const match = /^([^,.!?:;]+)[,:]\s*(.+)$/.exec(line);
  if (!match) return;
  const name = match[1]!.trim();
  // Do not discard "and I open it" along with a statement of intent.
  const body = match[2]!;
  const people = targetsIn(view).filter((t) => t.kind === 'creature');
  const listeners = people.filter((p) => namedSpeaker(p, name));
  if (listeners.length !== 1 || !present(view, listeners[0]!.id)) return;
  const listener = listeners[0]!.id;
  if (anotherSpeaker(body, people)) return;
  if (isBargainQuestion(body) || bargainSpeech(body) || witnessRequest(body)) return listener;
  if (
    /\b(?:and|then|so|but|also|before|after|next)\b/.test(body.split(/[.,?!;]/, 1)[0]!) &&
    /^(?:i|we)\b/.test(body)
  )
    return;
  const question = body.replace(
    /^(?:i|we)(?:['’]d rather| would rather| won['’]t| don['’]t want to| do not want to| refuse to) [^.,?!;]+[.,]\s+/,
    '',
  );
  if (
    !question.endsWith('?') ||
    /[.!?;]|\b(?:and then|then i|then we|and i|and we)\b/.test(question.slice(0, -1))
  )
    return;
  if (
    !isQuestion(question.slice(0, -1)) &&
    !/^if (?:i|we)\b/.test(question) &&
    !isTacticQuestion(question)
  )
    return;
  return listener;
}

/** "Can I…?", "Is there anywhere to…?", "Would it work to…?": asking what is possible. */
const ASKS_POSSIBILITY =
  /^(?:so\s+|and\s+|ok(?:ay)?[,\s]+)?(?:can|could|may|might|should|would|is there|are there|is it possible|where can|where could|where should|how (?:can|could|do|would)|what (?:can|could|would|happens))\b/;

/** Words a view knows a creature by: its name and the telling words of its description. */
function creatureWords(view: PlayerView, creatureId: string): string[] {
  const creature = view.creatures.find((c) => c.entityId === creatureId);
  if (!creature) return [];
  return [
    ...words(creature.name),
    ...words(creature.description ?? '').filter((word) => word.length >= 7),
  ];
}

/** Whether the text speaks of the creature in the third person ("a skeleton", "the warden"). */
function referredTo(lower: string, view: PlayerView, creatureId: string): boolean {
  return creatureWords(view, creatureId).some((word) =>
    new RegExp(
      `\\b(?:a|an|the|this|that|these|those|his|her|their|its)\\s+(?:\\w+\\s+){0,2}${word}`,
    ).test(lower),
  );
}

function mentionsCreature(lower: string, view: PlayerView): boolean {
  return view.creatures.some(
    (creature) =>
      !view.you.characterIds.includes(creature.entityId) &&
      referredTo(lower, view, creature.entityId),
  );
}

// Keep "look around for tracks" and other directed searches with the GM.
const PLAIN_LOOK = /^(?:\/me\s+)?(?:(?:i|we)\s+)?look around(?: (?:the|this) room)?[.!?]?$/;

const MOVEMENT =
  /^(?:\/me\s+)?(?:(?:i|we)\s+(?:\w+ly\s+)?)?(?:enter|go\s+(?:in|into|through|inside|to)|walk\s+(?:in|into|through|inside|to)|step\s+(?:in|into|through|inside)|head\s+(?:in|into|to|through)|move\s+(?:in|into|to))\b/;

/**
 * Going down, up or out, and climbing: movement only once the words say which known room the way
 * leads to ("down the ladder into the cellar"). "I climb up the wall." stays an attempt for the GM
 * (issue #95, review of PR 101).
 */
/** Things climbed over or up rather than a way through. */
const CLIMBED =
  /\b(?:walls?|cliffs?|trees?|ropes?|windows?|roofs?|chimneys?|fences?|rocks?|boulders?|pillars?|columns?|statues?|shel(?:f|ves)|rubble|ledges?|rafters?|beams?|tables?)\b/;

/** A condition, a hold-back or a question: the GM reads it, nothing moves on its own. */
const HEDGED =
  /\?|[.!]\s+\S|[,;]|\b(?:and|or|then|also|after|before|later|tomorrow|only|if|unless|provided|but|except|once|until|when|whenever|assuming|as long as|maybe|perhaps|might|not|never)\b|n't\b/;

const VERTICAL_MOVEMENT =
  /^(?:\/me\s+)?(?:(?:i|we)\s+(?:\w+ly\s+)?)?(?:go\s+(?:down|up|out)|walk\s+(?:down|up|out)|step\s+(?:down|out)|head\s+(?:down|up|out)|climb\s+(?:down|up|in|into|through|out)|descend|clamber\s+(?:down|up|in|into|through))\b/;

/** Compare the whole destination first so "cellar" wins over "wine cellar". */
function walkingRoute(destination: string, view: PlayerView, here: string | undefined): Route {
  // EnterRegion without an id can walk through the only available exit. Reserve that
  // shortcut for generic directions. A prop, a plan or an unknown place needs the GM.
  if (!destination || /^(?:next )?(?:room|door|doorway|exit)$/.test(destination)) {
    return { kind: 'move' };
  }
  const regions = view.location?.map.regions ?? [];
  const exact = regions.filter((region) =>
    [region.name, region.id.replace(/-/g, ' ')].some(
      (name) => name.toLowerCase().replace(/^the\s+/, '') === destination,
    ),
  );
  // A short name like "hall" still works if only one known place has that name.
  const matches = exact.length
    ? exact
    : regions.filter((region) => region.name.toLowerCase().endsWith(' ' + destination));
  const [match] = matches;
  return match && matches.length === 1 && match.id !== here
    ? { kind: 'move', regionId: match.id }
    : { kind: 'intent' };
}

/**
 * Whether the words are for the engine rather than an action for the GM: a question about the
 * obvious surroundings (answered with a description, no roll, no one targeted), or walking into
 * a room (normal movement). Anything addressed to someone stays an action.
 */
export function suggestRoute(
  text: string,
  view: PlayerView,
  selectedAttack?: string,
  cunning?: CunningChoice,
): Route {
  const order = combatOrder(text, view, selectedAttack, cunning);
  if (order) return order;
  const lower = text.toLowerCase().replace(/[’']/g, "'").trim();
  const names = view.creatures
    .filter((creature) => !view.you.characterIds.includes(creature.entityId))
    .flatMap((creature) => words(creature.name));
  const addressesSomeone =
    /\b(you|your|sir|madam|ma'am|friend)\b|["“]/.test(lower) ||
    words(lower).some((word) => names.includes(word));
  if (addressesSomeone) return { kind: 'intent' };
  if (PLAIN_LOOK.test(lower) || isSurroundingsQuestion(lower)) return { kind: 'look' };
  const plain = MOVEMENT.exec(lower);
  if (plain || VERTICAL_MOVEMENT.test(lower)) {
    if (HEDGED.test(lower)) return { kind: 'intent' };
    const me = view.creatures.find((creature) => view.you.characterIds[0] === creature.entityId);
    const here = me ? regionAt(view, me.position) : undefined;
    if (plain) {
      const destination = lower
        .slice(plain[0].length)
        .replace(/[.!]$/, '')
        .trim()
        .replace(/^the\s+/, '')
        .replace(/\s+/g, ' ');
      return walkingRoute(destination, view, here);
    }
    const said = new Set(words(lower));
    const named = (view.location?.map.regions ?? []).filter(
      (region) =>
        region.id !== here &&
        words(`${region.name} ${region.id.replace(/-/g, ' ')}`).some(
          (word) => said.has(word) && !['room', 'door'].includes(word),
        ),
    );
    // Climbing or going down or up: only along a way to a known room the words lead to, never
    // over something ("I climb up the wall beside the Gallery."). The session checks the route.
    if (CLIMBED.test(lower)) return { kind: 'intent' };
    const leads = named.filter((region) =>
      [region.name, region.id.replace(/-/g, ' ')].some((name) =>
        new RegExp(
          `\\b(?:into|to|towards?|onto)\\s+(?:the\\s+)?${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[.!]?$`,
        ).test(lower),
      ),
    );
    return leads.length === 1 ? { kind: 'move', regionId: leads[0]!.id } : { kind: 'intent' };
  }
  return { kind: 'intent' };
}

// Previously visited rooms can stay visible. When a single noun names
// objects in several rooms, prefer the only one here. Never reinterpret
// a specific choice, a list, or a reference with incomplete geography.
function preferLocalObject(text: string, targets: Target[], view: PlayerView): Target[] {
  if (targets.length < 2 || targets.some((t) => t.kind !== 'object')) return targets;
  const actor = view.you.characterIds[0];
  const here = currentRegion(view, actor);
  if (!here || !actor || !view.location) return targets;
  const tokens = (line: string) =>
    line
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
  // A purpose or follow-up can still refer to one object.
  const reference = text.replace(/\b(?:and|to) (?:look|peek|peer|see|listen)\b/g, '');
  const mentioned = tokens(reference);
  const names = targets.map((t) => tokens(t.name));
  const noun = names[0]?.at(-1);
  if (
    !noun ||
    names.some((name) => name.at(-1) !== noun) ||
    mentioned.filter((word) => word === noun).length !== 1 ||
    /\b(?:and|or|both|all|each|other|another|either|two|elsewhere|previous|earlier|upstairs|downstairs|back)\b/.test(
      reference,
    )
  )
    return targets;

  // A named room can qualify the target before or after the noun.
  const phrase = ' ' + mentioned.join(' ') + ' ';
  if (
    view.location.map.regions.some(
      (r) => r.id !== here && r.name && phrase.includes(' ' + tokens(r.name).join(' ') + ' '),
    )
  )
    return targets;
  const suffix = mentioned.slice(mentioned.indexOf(noun) + 1);
  if (
    suffix.some((word) =>
      ['in', 'at', 'of', 'from', 'inside', 'outside', 'on', 'to'].includes(word),
    )
  )
    return targets;

  const nearby: Target[] = [];
  for (const target of targets) {
    const object = view.objects.find((o) => o.id === target.id);
    if (!object?.cells.length || object.carriedBy) return targets;
    const rooms = object.cells.map((cell) =>
      regionAt(view, { x: cell.col * CELL_UNITS, z: cell.row * CELL_UNITS }),
    );
    // A door can border an unrevealed room. One visible side locates
    // the door without interpreting anything behind it.
    if (rooms.every((room) => room === undefined)) return targets;
    if (rooms.includes(here)) nearby.push(target);
  }
  const local = nearby[0];
  if (!local || nearby.length !== 1) return targets;
  // A qualifier that only matches another object takes precedence
  // over proximity. Leave the original suggestions in that case.
  const localWords = tokens(local.name);
  const elsewhere = mentioned.some(
    (word) => !localWords.includes(word) && names.some((n) => n.includes(word)),
  );
  return elsewhere ? targets : nearby;
}

/**
 * A first guess at what the player means, from their words and the conversation they are in:
 * the kind of action and who or what it is aimed at. It is only a label: the player can change
 * it before sending, and the GM rules on the words and the recent conversation, not the label.
 *
 * `partner` is the creature this player last spoke to. Words that address someone ("you",
 * "sir", a question, a greeting) with no one named continue that conversation.
 */
export function suggestIntent(
  text: string,
  view: PlayerView,
  partner?: string,
): { intentType: IntentType; targetIds: string[] } {
  const lower = text
    .toLowerCase()
    .replace(/^\/me\s+/, '')
    .trim();
  if (!view.encounter && view.offers?.length) {
    const listeners = new Set(
      view.offers
        .filter((quote) => {
          const npc = view.creatures.find((c) => c.entityId === quote.npcId);
          if (!npc) return false;
          const full = npc.name.toLowerCase();
          const addressed = [full, full.split(' ')[0]!].some(
            (n) => lower.startsWith(n + ',') || lower.startsWith(n + ':'),
          );
          return (
            matchOfferAction(quote, text, npc.name) ||
            (addressed && discussesOffer(quote, text, npc.name))
          );
        })
        .map((quote) => quote.npcId),
    );
    if (listeners.size === 1) return { intentType: 'talk', targetIds: [...listeners] };
    if (listeners.size > 1)
      return { intentType: 'talk', targetIds: partner && listeners.has(partner) ? [partner] : [] };
  }
  const farewell = !view.encounter ? spokenFarewell(lower) : undefined;
  if (farewell) {
    const listeners = targetsIn(view).filter(
      (t) =>
        t.kind === 'creature' &&
        present(view, t.id) &&
        (farewell.address ? namedSpeaker(t, farewell.address) : t.id === partner),
    );
    if (listeners.length === 1) return { intentType: 'talk', targetIds: [listeners[0]!.id] };
  }
  // A direct result question to the referee is not dialogue with the
  // last NPC. Preserve the normal routes for actions and other speakers.
  const referee = /^(?:aldric|gm|game master|dm)[,\s:]+(.+)$/.exec(lower);
  if (!view.encounter && referee && actionFollowUp(referee[1]!))
    return { intentType: 'talk', targetIds: [] };
  const named = !view.encounter && namedQuestion(lower, view);
  if (named) return { intentType: 'talk', targetIds: [named] };
  const details = roomRequestDetails(lower);
  if (
    !view.encounter &&
    view.gameMasterId === 'aldric' &&
    view.camps?.some((c) => c.characterId === view.you.characterIds[0]) &&
    isSheetQuestion(lower)
  )
    return { intentType: 'improvise', targetIds: [] };
  if (!view.encounter && isLeadQuestion(lower)) return { intentType: 'improvise', targetIds: [] };
  const form = view.companions?.find((c) => c.characterId === view.you.characterIds[0])?.familiar
    .form;
  if (view.encounter ? isCombatQuestion(lower) : isExtendedQuestion(lower, form)) {
    if (/^(?:aldric|gm|game master|dm)[,\s:]+/.test(lower))
      return { intentType: 'talk', targetIds: [] };
    const listeners = addressedListeners(
      lower,
      targetsIn(view).filter((t) => t.kind === 'creature'),
    );
    if (!listeners?.length) return { intentType: 'talk', targetIds: [] };
  }
  const followUp = splitRoomRequest(lower)?.followUp;
  const subject = followUp ?? details ?? lower;
  const said = new Set(words(subject));
  const candidates = targetsIn(view).filter(
    (target) =>
      (target.kind === 'object'
        ? namesObject(beforeLandmark(subject), target.name)
        : words(`${target.id.replace(/-/g, ' ')} ${target.name}`).some(
            (word) => said.has(word) && !['door', 'wall', 'room'].includes(word),
          )) &&
      // Someone named only as the source of directions is not who the action is aimed at.
      !(
        target.kind === 'creature' && words(target.name).some((word) => namedAsSource(lower, word))
      ),
  );
  const targets = preferLocalObject(beforeLandmark(subject), candidates, view);
  const describedCreature = view.creatures.find(
    (creature) =>
      creature.description &&
      !targets.some((t) => t.id === creature.entityId) &&
      words(creature.description).some((word) => word.length >= 7 && said.has(word)),
  );
  if (describedCreature) {
    targets.push({
      id: describedCreature.entityId,
      name: describedCreature.name,
      kind: 'creature',
    });
  }
  // A question about someone ("Why is there a skeleton here?") is about them, not to them: they
  // are a reference, and the question goes to whoever the player is talking with, or the GM.
  const action = followUp ?? lower;
  const question = isQuestion(action);
  const secondPerson = /\b(?:you|your|yours|sir|madam|ma'am|friend)\b/.test(action);
  if (question && !secondPerson) {
    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const target = targets[i]!;
      if (target.kind === 'creature' && referredTo(action, view, target.id)) targets.splice(i, 1);
    }
  }
  let verb = verbOf(action);
  // "Ada, I promised Bran a cup" is a statement to Ada. Bran and the cup
  // are the subject, even if both are visible. A narrow introduction can include
  // a peaceful preference. Other actions and groups keep their normal path.
  const background =
    !followUp && !view.encounter && (personalStatement(action) ?? spokenRetraction(action));
  if (!followUp && !view.encounter && (background || !verb || verb === 'talk')) {
    const greeting = spokenIntroduction(action);
    const statement =
      /^(?:([^,.?!;:]+),\s*)?(?:call me|my name is|i go by|(?:i|we) promised) [^,.?!;:]+[.!]?$/.exec(
        action,
      );
    if (greeting || statement || background) {
      const address = background
        ? background.address
        : greeting
          ? greeting.address
          : statement?.[1]?.trim();
      const listeners = targetsIn(view).filter(
        (t) =>
          t.kind === 'creature' &&
          (address
            ? t.name.toLowerCase() === address ||
              t.name.toLowerCase().split(/\s+/).includes(address)
            : t.id === partner && present(view, t.id)),
      );
      if (listeners.length === 1 && (!background || present(view, listeners[0]!.id)))
        return { intentType: 'talk', targetIds: [listeners[0]!.id] };
    }
  }
  // "What do I see when I open it?" is a question for the GM. A nearby listener
  // or a previous conversation shouldn't turn it into speech or operate the door.
  const observation = !followUp || question || roomRequestDetails(action) !== undefined;
  if (details !== undefined && observation && !secondPerson) {
    const listeners = addressedListeners(
      action,
      targetsIn(view).filter((t) => t.kind === 'creature'),
    );
    if (listeners?.length === 1) return { intentType: 'talk', targetIds: [listeners[0]!.id] };
    const objects = targets.filter((target) => target.kind === 'object');
    return { intentType: 'improvise', targetIds: objects.slice(0, 3).map((target) => target.id) };
  }
  // Asking whether something can be done does not do it: the GM answers the question.
  if (question && (verb === 'interact' || verb === 'search') && ASKS_POSSIBILITY.test(action)) {
    verb = undefined;
  }
  const commitment =
    /^(?:okay,? (?:so )?)?(?:[a-z]+,\s*)?(?:i(?:['’]?ll| will)?|we(?:'ll|’ll| will)?) (?:(?:head|go) down (?:to the [a-z]+ )?and look for (?:him|her|them)|(?:decline|refuse) the job|accept(?: the (?:job|quest))?|take (?:it|the job)|bring [a-z]+ home|find [a-z]+)\b/.test(
      action,
    );
  if (commitment && (partner || targets.some((t) => t.kind === 'creature'))) verb = 'talk';
  const addressing = ADDRESS.test(action) || verb === 'talk' || (verb && SOCIAL_SKILLS.has(verb));
  if (!targets.some((target) => target.kind === 'creature') && addressing) {
    // "Him", "sir" or a plain question: the person this player is already talking to, or else
    // the nearest one within earshot.
    // The conversation continues only while the partner is still present. A question that only
    // talks about someone in the third person goes to the GM when no conversation is going on.
    const others = targetsIn(view).filter((target) => target.kind === 'creature');
    const aboutSomeone =
      question &&
      !secondPerson &&
      (mentionsCreature(action, view) || ASKS_POSSIBILITY.test(action));
    const continued =
      others.find((target) => target.id === partner && present(view, target.id)) ??
      (aboutSomeone ? undefined : nearestCreature(view));
    if (continued) targets.unshift(continued);
  }
  const aimsAtCreature = targets.some((target) => target.kind === 'creature');
  let intentType: IntentType = 'improvise';
  if (verb && SOCIAL_SKILLS.has(verb)) intentType = aimsAtCreature ? verb : 'improvise';
  else if (verb === 'talk') intentType = aimsAtCreature ? 'talk' : 'improvise';
  else if (verb) intentType = verb;
  else if (aimsAtCreature && addressing) intentType = 'talk';
  // Talking aims at the people spoken to, not the things mentioned.
  const aimed =
    intentType === 'talk' || SOCIAL_SKILLS.has(intentType)
      ? targets.filter((target) => target.kind === 'creature')
      : targets;
  return { intentType, targetIds: aimed.slice(0, 3).map((target) => target.id) };
}

function rollLabel(roll: NonNullable<NonNullable<PlayerView['adjudication']>['roll']>): string {
  const base = roll.skill
    ? `${ABILITY_NAMES[roll.ability]} (${skillName(roll.skill)})`
    : ABILITY_NAMES[roll.ability];
  return roll.tool ? `${base} with ${toolName(roll.tool)}` : base;
}

function advantageOf(request: DiceRequest): RollPrompt['advantage'] {
  const d20 = request.terms.find((term) => term.sides === 20);
  if (!d20?.keep) return 'none';
  return d20.keep.which === 'highest' ? 'advantage' : 'disadvantage';
}

const SIGNED = (value: number): string => (value < 0 ? `− ${-value}` : `+ ${value}`);

/**
 * One roll as the table reads it, from engine data alone: "Wren Ashford · Persuasion · 12 + 4 =
 * 16 · Success". Raw dice, the kept die with advantage or disadvantage, modifiers, total, the DC
 * only when it was shown, and how the roll was made when it was not the player's own button.
 */
export function rollText(item: Extract<TranscriptItem, { kind: 'roll' }>, actor: string): string {
  const named = item.skill ? skillName(item.skill) : ABILITY_NAMES[item.ability];
  const check = item.tool ? `${named} with ${toolName(item.tool)}` : named;
  const dice =
    item.rawDice.length > 1
      ? `${item.rawDice.map((die) => die.value).join(' and ')}, keeping ${item.kept.join(', ')}`
      : String(item.kept[0] ?? item.rawDice[0]?.value ?? '');
  const sum =
    item.modifierTotal === 0
      ? `${dice} = ${item.total}`
      : `${dice} ${SIGNED(item.modifierTotal)} = ${item.total}`;
  const against = item.dc !== undefined ? ` vs DC ${item.dc}` : '';
  const how =
    item.initiatedBy === 'system'
      ? ' · rolled automatically'
      : item.method === 'manual'
        ? ' · your dice'
        : '';
  // An open-ended look shows its total only: what was found tells the result (owner, log 02).
  const verdict = item.openEnded ? '' : ` · ${item.success ? 'Success' : 'Failure'}`;
  const mind = item.tacticalMindDie
    ? ' · Tactical Mind d10 +' +
      item.tacticalMindDie +
      (item.success ? ' · Second Wind spent' : ' · Second Wind kept')
    : '';
  return `${actor} · ${check} · ${sum}${against}${verdict}${how}${mind}`;
}

/**
 * An escort line as the table reads it, from engine data alone (ADR 0024, R6): who now goes with
 * whom, who stopped and why, or who could not follow.
 */
export function escortText(
  item: Extract<TranscriptItem, { kind: 'escort' }>,
  npc: string,
  leader: string,
): string {
  if (item.change === 'started') return `${npc} goes with ${leader}.`;
  if (item.change === 'left-behind') {
    return `${npc} cannot follow ${leader}: there is no open way.`;
  }
  const why: Record<NonNullable<typeof item.reason>, string> = {
    released: '',
    unwilling: ': no longer willing',
    restrained: ': held fast',
    unconscious: ': knocked out',
    'adventure-ended': '',
    departed: ': they have left',
  };
  return `${npc} no longer goes with ${leader}${why[item.reason ?? 'released']}.`;
}

/** Travel only knows about the current projected floor. Use the region
 * key in each revealed map cell, including maps west of column zero. */
type GroundLayer = 'difficultTerrain' | 'halfCover' | 'threeQuartersCover';
export function groundByRegion(
  map: PlayerView['location']['map'],
  layer: GroundLayer = 'difficultTerrain',
) {
  const counts = new Map<string, number>();
  const known = new Set(map.regions.map((r) => r.key));
  for (const [col, row] of map[layer] ?? []) {
    const key = map.rows[row]?.[col - (map.minCol ?? 0)];
    if (key && known.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Counts are map-wide. Only point to marks in the character's own
 * region, using the same distance and directions as Nearby. */
export function travelGround(view: PlayerView, actor: string | undefined, facing?: string) {
  const map = view.location.map;
  const here = actor && currentRegion(view, actor);
  const hereKey = map.regions.find((r) => r.id === here)?.key;
  const bearing = actor && hereKey ? nearbyBearing(view, actor, facing) : undefined;
  let hasCover = false;
  const rows = new Map<
    string,
    { layer: GroundLayer; label: string; nearest: string | undefined }[]
  >();
  for (const layer of ['difficultTerrain', 'halfCover', 'threeQuartersCover'] as const) {
    const marks = map[layer];
    if (!marks?.length) continue;
    const counts = groundByRegion(map, layer);
    for (const [key, n] of counts) {
      if (layer !== 'difficultTerrain') hasCover = true;
      const bonus = layer === 'halfCover' ? HALF_COVER_BONUS : THREE_QUARTERS_COVER_BONUS;
      const squares = n === 1 ? 'square' : 'squares';
      const label =
        layer === 'difficultTerrain'
          ? n + ' difficult ' + squares + ' · +5 ft each in combat'
          : coverLabel(bonus) +
            ' · ' +
            n +
            ' ' +
            squares +
            ' · +' +
            bonus +
            ' on a line across a mark';
      const nearest =
        key === hereKey && bearing
          ? bearing({ cells: marks.map(([col, row]) => ({ col, row })) })?.label
          : undefined;
      const entries = rows.get(key) ?? [];
      entries.push({ layer, label, nearest });
      rows.set(key, entries);
    }
  }
  return { rows, hasCover };
}

/** The camera and the panels must agree which keys need a free cursor. */
const panelKeys = [
  ['M', 'Travel'],
  ['I', 'Nearby'],
  ['J', 'Journal'],
  ['B', 'Inventory'],
  ['K', 'Equipment'],
  ['L', 'Party'],
  ['O', 'Spellbook'],
] as const;
export function adventureShortcut(key: string, fighting = false) {
  const letter = key.toUpperCase();
  const panel = panelKeys.find(([shortcut]) => shortcut === letter)?.[1];
  return panel === 'Spellbook' && !fighting ? undefined : panel;
}

export function shortcutForPanel(name: string) {
  return panelKeys.find(([, panel]) => name === panel)?.[0];
}

export function currentRegion(view: PlayerView, actor: string | undefined) {
  const me = view.creatures.find((c) => c.entityId === actor);
  return me && regionAt(view, me.position);
}

type VisibleObject = PlayerView['objects'][number];

function relativeHeading(octant: number, facing?: string) {
  const from = compass.findIndex((d) => d === facing);
  return from < 0 ? undefined : relativeHeadings[(octant - from + 8) % 8];
}

/** Use only the current projected choice. A spell can cross visible
 * region boundaries. The compass estimates direction, never range. */
export function spellBearing(
  view: PlayerView,
  actor: string,
  facing: string,
  choice: string | LocalPoint,
) {
  const me = view.creatures.find((c) => c.entityId === actor);
  if (!me) return;
  let octant: number;
  if (typeof choice === 'string') {
    const center = /^at (-?\d+), (-?\d+)$/.exec(choice);
    if (center)
      return spellBearingToCell(localCell(me.position), facing, {
        col: Number(center[1]),
        row: Number(center[2]),
      });
    octant = compass.findIndex((d) => d === choice);
    if (octant < 0) return;
  } else return spellBearingToCell(localCell(me.position), facing, choice);
  const relative = relativeHeading(octant, facing);
  return relative ? { heading: compass[octant]!, relative } : undefined;
}

function spellBearingToCell(origin: LocalPoint, facing: string, point: LocalPoint) {
  if (!Number.isSafeInteger(point.col) || !Number.isSafeInteger(point.row)) return;
  const x = point.col - origin.col,
    y = point.row - origin.row;
  if (!x && !y) return;
  const octant = compassIndex(x, y);
  const relative = relativeHeading(octant, facing);
  return relative ? { heading: compass[octant]!, relative } : undefined;
}

/** A reference to a known square, independent of tactical movement.
 * A wide door may have cells on two sides of an area boundary. */
export function nearbyBearing(view: PlayerView, actor: string, facing?: string) {
  const me = view.creatures.find((c) => c.entityId === actor);
  const here = me && regionAt(view, me.position);
  if (!me || !here) return;
  const origin = localCell(me.position);
  return (other: Pick<VisibleObject, 'cells' | 'carriedBy'> | PlayerView['creatures'][number]) => {
    if ('cells' in other && other.carriedBy) return;
    const points: readonly LocalPoint[] =
      'cells' in other ? other.cells : [localCell(other.position)];
    let best: { distance: number; octant: number } | undefined;
    for (const cell of points) {
      if (regionAt(view, { x: cell.col * CELL_UNITS, z: cell.row * CELL_UNITS }) !== here) continue;
      const x = cell.col - origin.col,
        y = cell.row - origin.row;
      if (x === 0 && y === 0) return { label: 'Here', heading: undefined, relative: undefined };
      const distance = Math.max(Math.abs(x), Math.abs(y)) * FEET_PER_CELL;
      if (best && best.distance <= distance) continue;
      best = { distance, octant: compassIndex(x, y) };
    }
    if (!best) return;
    const heading = compass[best.octant]!;
    const label = best.distance + ' ft ' + heading;
    const relative = relativeHeading(best.octant, facing);
    return { heading, relative, label: relative ? label + ' · ' + relative : label };
  };
}

export function nearbyGuide(view: PlayerView, actor: string, facing?: string) {
  const bearing = nearbyBearing(view, actor, facing);
  if (!bearing) return;
  return (other: VisibleObject | PlayerView['creatures'][number]) => bearing(other)?.label;
}

const relativeHeadings = [
  'Ahead',
  'Ahead to your right',
  'To your right',
  'Behind to your right',
  'Behind you',
  'Behind to your left',
  'To your left',
  'Ahead to your left',
] as const;

export function doorDestination(view: PlayerView, actor: string | undefined, door: VisibleObject) {
  const here = currentRegion(view, actor);
  if (!here || (door.state !== 'open' && door.state !== 'broken')) return;
  const sides = door.cells.map((cell) => ({
    cell,
    id: regionAt(view, { x: cell.col * CELL_UNITS, z: cell.row * CELL_UNITS }),
  }));
  if (!sides.some((side) => side.id === here)) return;
  const other = sides.find((side) => side.id && side.id !== here);
  if (!other) return;
  return {
    cell: other.cell,
    regionId: other.id,
    name: view.location?.map.regions.find((r) => r.id === other.id)?.name,
  };
}

export function objectsHere(view: PlayerView, actor: string | undefined) {
  const here = currentRegion(view, actor);
  return view.objects.filter(
    (o) =>
      !here ||
      o.carriedBy === actor ||
      o.cells.some(
        (cell) => regionAt(view, { x: cell.col * CELL_UNITS, z: cell.row * CELL_UNITS }) === here,
      ),
  );
}

/** ADR 0023. Only show key matches for the focused character.
 * A key may have no matching object in this projection. Never display its id. */
export function heldKeys(view: PlayerView, actor: string | undefined) {
  if (!actor || actor !== view.you.characterIds[0]) return [];
  return (
    view.creatures.find((c) => c.entityId === actor && c.controlledBy === view.you.playerId)
      ?.keys ?? []
  );
}

export function doorAction(view: PlayerView, actor: string | undefined, door: VisibleObject) {
  if (door.state === 'locked' && heldKeys(view, actor).includes(door.id))
    return 'Draft unlock · ' + door.name;
  if (door.state === 'locked') return door.name + ' (locked)';
  if (door.state !== 'open' && door.state !== 'broken') return 'Open ' + door.name;
  if (door.state === 'open') return 'Close ' + door.name;
  const to = doorDestination(view, actor, door)?.name;
  return to ? 'Go to ' + to + ' via ' + door.name : 'Walk through ' + door.name;
}

export interface PlayModel {
  clearFocus(): void;
  readonly travel: (id: string) => void;
  readonly prepareAction: (text: string, target?: string) => boolean;
  /** Return to live suggestions without changing the player's words or conversation. */
  readonly resetChoices: () => void;
  readonly draft: Signal<string>;
  /** Null: follow the suggestion. */
  readonly chosenIntent: Signal<IntentType | null>;
  readonly chosenTargets: Signal<readonly string[] | null>;
  readonly suggestion: ReadonlySignal<{ intentType: IntentType; targetIds: string[] }>;
  /** Null: follow the guess. The player's own choice always wins. */
  readonly chosenRoute: Signal<Exclude<Route['kind'], 'combat'> | null>;
  /** Where the words will go: the GM, a description of the room, or movement. */
  readonly route: ReadonlySignal<Route>;
  readonly intentType: ReadonlySignal<IntentType>;
  readonly targetIds: ReadonlySignal<readonly string[]>;
  readonly targets: ReadonlySignal<readonly Target[]>;
  readonly actorId: ReadonlySignal<string | undefined>;
  /** Why the player cannot declare right now, or null. */
  readonly blocked: ReadonlySignal<string | null>;
  readonly status: ReadonlySignal<string>;
  readonly clarification: ReadonlySignal<{ adjudicationId: number; question: string } | null>;
  readonly rollPrompt: ReadonlySignal<RollPrompt | null>;
  /** Reserve room for the optional Tactical Mind die before throwing.
   * The prompt and manual dice fields still describe the original check. */
  readonly throwSlots: ReadonlySignal<readonly DieSides[] | undefined>;
  /** How this roll will be made; starts at the player's default. */
  readonly rollMethod: Signal<RollMethod>;
  /** The player's own default, kept between sessions. */
  readonly defaultMethod: ReadonlySignal<RollMethod>;
  readonly manualValues: Signal<readonly string[]>;
  readonly useTacticalMind: ReadonlySignal<boolean>;
  readonly setTacticalMind: (active: boolean) => void;
  readonly tacticalDie: Signal<string>;
  readonly manualFields: ReadonlySignal<readonly ManualField[]>;
  readonly manualProblem: ReadonlySignal<string | null>;
  readonly log: ReadonlySignal<readonly LogEntry[]>;
  readonly canSkip: ReadonlySignal<boolean>;
  readonly hostNow: () => number;
  readonly toggleTarget: (id: string) => void;
  readonly useDoor: (id: string, actor?: string, cross?: boolean) => void;
  readonly chooseOffer: (quote: OfferView, action: OfferAction) => void;
  readonly declare: (target?: TargetChoice) => void;
  /** Clicking a foe on the board or in initiative completes a pending attack draft. */
  readonly attackFoe: (targetId: string) => void;
  readonly answer: () => void;
  readonly rollVirtual: () => void;
  readonly rollOnFloor: ReadonlySignal<boolean>;
  readonly throwHint: ReadonlySignal<string | undefined>;
  readonly rollOnGlass: ReadonlySignal<((motion?: CupMotion) => void) | null>;
  readonly submitManual: () => void;
  readonly setDefaultMethod: (method: RollMethod) => void;
  readonly skip: () => void;
  /** Your character's Hit Points, spell slots and uses (C5b); undefined with nothing tracked. */
  readonly tracker: ReadonlySignal<ResourceTracker | undefined>;
  readonly partyHp: ReadonlySignal<ReadonlyMap<string, ResourceTracker['hitPoints']>>;
  /** Records how much of one resource your character has spent (honor system, C5b). */
  readonly correctResource: (resource: ResourceRef, expended: number) => void;
  readonly receiveNarration: (adjudicationId: number, delta: string, done: boolean) => void;
}

export function createPlayModel(deps: PlayDeps): PlayModel {
  const { ui } = deps;
  const draft = signal('');
  const chosenIntent = signal<IntentType | null>(null);
  const chosenTargets = signal<readonly string[] | null>(null);
  const defaultMethod = signal<RollMethod>(deps.preferences?.get() ?? 'virtual');
  const chosenRoute = signal<Exclude<Route['kind'], 'combat'> | null>(null);
  const streaming = signal<{ adjudicationId: number; text: string } | null>(null);
  /** The creature this player last spoke to; a reply with no one named continues with them. */
  const partner = signal<string | undefined>(undefined);

  const view = (): PlayerView | undefined => ui.view.value;
  const actorId = computed(() => view()?.you.characterIds[0]);
  const targets = computed(() => {
    const current = view();
    if (!current) return [];
    const here = objectsHere(current, actorId.value);
    return targetsIn(current).filter((t) =>
      t.kind === 'creature' ? present(current, t.id) : here.some((o) => o.id === t.id),
    );
  });
  const suggestion = computed(() => {
    const current = view();
    return current
      ? suggestIntent(draft.value, current, partner.value)
      : { intentType: 'improvise' as const, targetIds: [] };
  });
  const route = computed<Route>(() => {
    const current = view();
    const guessed: Route = current
      ? suggestRoute(draft.value, current, deps.combat?.attackId.value, deps.combat?.cunning?.value)
      : { kind: 'intent' };
    const chosen = chosenRoute.value ?? (chosenIntent.value !== null ? 'intent' : null);
    if (chosen === null) return guessed;
    if (chosen === 'move') return guessed.kind === 'move' ? guessed : { kind: 'move' };
    return { kind: chosen };
  });
  const intentType = computed(() => chosenIntent.value ?? suggestion.value.intentType);
  const targetIds = computed(() => chosenTargets.value ?? suggestion.value.targetIds);

  const mine = (characterId: string | undefined): boolean =>
    characterId !== undefined && (view()?.you.characterIds.includes(characterId) ?? false);

  const gmName = (): string => TERMS.gameMaster;

  const blocked = computed(() => {
    const current = view();
    if (!current) return 'Connecting…';
    if (!current.gameMasterId) return `Choose a ${TERMS.gameMaster} first.`;
    const attention = current.attention;
    if (attention && route.value.kind === 'move')
      return 'Movement is paused until the Game Master finishes.';
    if (attention && current.encounter && route.value.kind === 'combat')
      return 'Wait for the current ruling before taking a combat action.';
    if (attention && mine(attention.characterId)) {
      return attention.phase === 'presenting'
        ? `The ${gmName()} is telling what happens.`
        : `The ${gmName()} is considering your action.`;
    }
    if (current.queue.some((entry) => mine(entry.characterId)))
      return 'Your action is waiting its turn.';
    return null;
  });

  const status = computed(() => {
    const current = view();
    if (!current?.gameMasterId) return '';
    const attention = current.attention;
    if (!attention) return 'The table is yours. What do you do?';
    const who =
      current.creatures.find((c) => c.entityId === attention.characterId)?.name ?? 'Someone';
    const adjudication = current.adjudication;
    if (attention.phase === 'presenting') return `The ${gmName()} is narrating ${who}’s action…`;
    if (adjudication?.status === 'awaiting-roll') return `Waiting for ${who} to roll.`;
    if (adjudication?.status === 'clarifying') return `The ${gmName()} has a question for ${who}.`;
    return `The ${gmName()} is considering ${who}’s action…`;
  });

  const clarification = computed(() => {
    const adjudication = view()?.adjudication;
    if (!adjudication?.clarification || adjudication.status !== 'clarifying') return null;
    if (!mine(adjudication.actorId)) return null;
    return {
      adjudicationId: adjudication.adjudicationId,
      question: adjudication.clarification.question,
    };
  });

  /** Names seen so far: a creature that fled the board is still named in the record. */
  const names = new Map<string, string>();
  let nameScope: string | undefined;

  const rollPrompt = computed<RollPrompt | null>(() => {
    const current = view();
    if (!current) return null;
    const scope = [current.sessionId, current.adventureId, current.you.playerId];
    // A combat roll waiting for you comes first: the fight waits for it (ADR 0035).
    const combatRoll = current.encounter?.roll;
    if (combatRoll?.yours) {
      return {
        entryKey: JSON.stringify([
          ...scope,
          'combat',
          current.encounter?.encounterId,
          combatRoll.kind,
          combatRoll.creatureId,
          combatRoll.rollId,
          combatRoll.request,
        ]),
        adjudicationId: combatRoll.rollId,
        combat: { characterId: combatRoll.creatureId, rollId: combatRoll.rollId },
        label: combatRollLabel(combatRoll, view()),
        dc: undefined,
        dice: describeDice(combatRoll.request),
        slots: diceSlots(combatRoll.request),
        ...(combatRoll.request.savageAttacker
          ? { savageSetSize: combatRoll.request.terms[0]!.count }
          : {}),
        ...(combatRoll.request.greatWeaponFighting ? { greatWeaponFighting: true as const } : {}),
        ...(combatRoll.request.bane ? { bane: true as const } : {}),
        modifiers: combatRoll.request.modifiers.map((m) => ({ label: m.label, value: m.value })),
        advantage: advantageOf(combatRoll.request),
        edges: (combatRoll.request.edges ?? []).map((e) => ({ effect: e.effect, label: e.label })),
        deadlineAt: combatRoll.deadlineAt,
      };
    }
    const adjudication = current.adjudication;
    const roll = adjudication?.roll;
    if (!adjudication || !roll || adjudication.status !== 'awaiting-roll' || !roll.yours)
      return null;
    return {
      entryKey: JSON.stringify([
        ...scope,
        'check',
        adjudication.actorId,
        adjudication.adjudicationId,
        roll.request,
        !!roll.tacticalMind,
      ]),
      adjudicationId: adjudication.adjudicationId,
      label: rollLabel(roll),
      ...(roll.tacticalMind ? { tacticalMind: true as const } : {}),
      dc: roll.dc,
      dice: describeDice(roll.request),
      slots: diceSlots(roll.request),
      modifiers: roll.request.modifiers.map((m) => ({ label: m.label, value: m.value })),
      advantage: advantageOf(roll.request),
      edges: (roll.request.edges ?? []).map((e) => ({ effect: e.effect, label: e.label })),
      deadlineAt: roll.deadlineAt,
    };
  });

  // A snapshot can replace a roll without a RollRequested event. Derive
  // one set of fields per request, retaining it while just the view changes.
  const entryKey = computed(() => rollPrompt.value?.entryKey);
  const entry = computed(() => ({
    key: entryKey.value,
    // Slots are part of the request key. Reusing this array keeps a held
    // cup attached while another part of the projected view updates.
    slots: rollPrompt.peek()?.slots,
    // A change to the preference must not rebuild the pending form.
    method: signal<RollMethod>(defaultMethod.peek()),
    faces: signal<readonly string[]>([]),
    tacticalDie: signal(''),
    mind: signal(false),
  }));
  const useTacticalMind = computed(
    () => !!rollPrompt.value?.tacticalMind && entry.value.mind.value,
  );
  const throwSlots = computed<readonly DieSides[] | undefined>(() => {
    const slots = entry.value.slots;
    return slots && useTacticalMind.value ? [...slots, 10] : slots;
  });
  const setTacticalMind = (active: boolean) => {
    entry.value.mind.value = active && !!rollPrompt.value?.tacticalMind;
    entry.value.tacticalDie.value = '';
  };

  function virtualRoll(submit: PlayDeps['submit']): void {
    const prompt = rollPrompt.value;
    if (!prompt) return;
    if (prompt.combat) {
      submit({
        type: 'RollCombat',
        payload: { ...prompt.combat, input: { method: 'virtual' } },
      });
    } else {
      submit({
        type: 'RollCheck',
        payload: {
          adjudicationId: prompt.adjudicationId,
          input: { method: 'virtual' },
          ...(useTacticalMind.value ? { tacticalMind: 'virtual' as const } : {}),
        },
      });
    }
  }

  const manualDice = (): RawDie[] | undefined => {
    const prompt = rollPrompt.value;
    if (!prompt) return undefined;
    return prompt.slots.map((sides, index) => ({
      sides,
      value: Number((entry.value.faces.value[index] ?? '').trim() || NaN),
    }));
  };

  const manualFields = computed(() => {
    const prompt = rollPrompt.value;
    return prompt
      ? manualFieldsFor(
          prompt,
          entry.value.faces.value,
          useTacticalMind.value ? entry.value.tacticalDie.value : undefined,
        )
      : [];
  });

  const manualProblem = computed(() => {
    const prompt = rollPrompt.value;
    const request = prompt?.combat
      ? view()?.encounter?.roll?.request
      : view()?.adjudication?.roll?.request;
    const dice = manualDice();
    if (!prompt || !request || !dice) return null;
    const invalid = manualFields.value.find((field) => field.problem);
    if (invalid) return invalid.problem;
    if (
      entry.value.faces.value.length !== prompt.slots.length ||
      entry.value.faces.value.some((v) => v.trim() === '')
    ) {
      return 'Enter every die.';
    }
    if (useTacticalMind.value && !entry.value.tacticalDie.value.trim())
      return 'Enter the Tactical Mind d10 (1–10).';
    return manualDiceProblem(request, dice) ?? null;
  });

  /**
   * The table's record, rebuilt from the view: actions, rolls and room descriptions from the
   * transcript, narration from the chronicle, in event order. Built from state rather than from
   * events as they arrive, so a reconnect shows the same record and nothing twice.
   */
  const log = computed<readonly LogEntry[]>(() => {
    const current = view();
    const scope =
      current && JSON.stringify([current.sessionId, current.adventureId, current.you.playerId]);
    if (scope !== nameScope) {
      names.clear();
      nameScope = scope;
    }
    for (const creature of current?.creatures ?? []) names.set(creature.entityId, creature.name);
    const nameOf = (id: string): string =>
      current?.creatures.find((creature) => creature.entityId === id)?.name ??
      names.get(id) ??
      'Someone';
    const entries: (LogEntry & { order: number })[] = [];
    // The retained window may begin in the middle of a fight. Its first
    // boundary tells us whether the earlier records belonged to that fight.
    // Without a boundary only an ongoing encounter can include these rows.
    // Outside initiative, gear and rest messages also use combat-action.
    const transcript = current?.transcript ?? [];
    const boundary = transcript.find((t) => !t.private && t.item.kind === 'encounter')?.item;
    let fight =
      boundary?.kind === 'encounter'
        ? boundary.change === 'ended'
          ? boundary.name
          : undefined
        : current?.encounter?.name;
    for (const { seq, item, private: isPrivate } of transcript) {
      const dice = item.kind === 'roll' ? item : 'dice' in item ? item.dice : undefined;
      const shared = {
        order: seq,
        ...(isPrivate ? { private: true } : {}),
        ...(dice && !isPrivate
          ? {
              dice: {
                // The existing summary owns difficulty and outcome visibility.
                rawDice: dice.rawDice,
                kept: dice.kept,
                modifiers:
                  item.kind === 'roll'
                    ? (item.modifiers ?? [])
                    : item.kind === 'combat-action' && item.rollKind === 'hit-die'
                      ? [{ label: 'Constitution', value: dice.modifierTotal }]
                      : [],
                modifierTotal: dice.modifierTotal,
                total: dice.total,
                bane: 'bane' in dice && !!dice.bane,
                greatWeaponFighting: 'greatWeaponFighting' in dice && !!dice.greatWeaponFighting,
                ...(item.kind === 'damage' && item.dice?.savageSetSize
                  ? { savageSetSize: item.dice.savageSetSize }
                  : {}),
                kind: recordedRollKind(item),
                method:
                  dice.initiatedBy === 'system'
                    ? 'Automatic'
                    : dice.method === 'manual'
                      ? 'Manual'
                      : 'Virtual',
              } as const,
            }
          : {}),
      };
      switch (item.kind) {
        case 'action':
          entries.push({
            ...shared,
            key: `action-${item.adjudicationId}`,
            exchangeId: item.adjudicationId,
            kind: 'action',
            text: `${nameOf(item.actorId)}: ${item.text}`,
          });
          break;
        case 'roll':
          entries.push({
            ...shared,
            key: `roll-${item.adjudicationId}`,
            kind: 'roll',
            text: rollText(item, nameOf(item.actorId)),
          });
          break;
        case 'room':
          entries.push({
            ...shared,
            key: `room-${seq}`,
            kind: 'room',
            // The room's name as a heading only when the prose does not already open with or
            // name it, so it is not read out twice (task #87).
            ...(namesRoom(item.text, item.regionName) ? {} : { title: item.regionName }),
            text: item.text,
          });
          break;
        case 'escort':
          entries.push({
            ...shared,
            key: `escort-${seq}`,
            kind: 'notice',
            text: escortText(item, nameOf(item.npcId), nameOf(item.leaderId)),
          });
          break;
        case 'resource':
          entries.push({
            ...shared,
            key: `resource-${seq}`,
            kind: 'notice',
            text: resourceCorrectionText(item, nameOf(item.characterId)),
          });
          break;
        case 'encounter':
        case 'initiative':
        case 'attack':
        case 'combat-action':
        case 'damage':
        case 'fled':
          if (!isPrivate && item.kind === 'encounter') fight = item.name;
          entries.push({
            ...shared,
            ...(!isPrivate && fight ? { combat: { name: fight, kind: item.kind } } : {}),
            key: `combat-${seq}`,
            kind: item.kind === 'encounter' || item.kind === 'fled' ? 'notice' : 'roll',
            text: combatLogText(item, nameOf),
          });
          if (!isPrivate && item.kind === 'encounter' && item.change === 'ended') fight = undefined;
          break;
      }
    }
    const narrated = new Set<number>();
    for (const entry of current?.chronicle ?? []) {
      narrated.add(entry.adjudicationId);
      entries.push({
        key: `narration-${entry.adjudicationId}`,
        exchangeId: entry.adjudicationId,
        kind: 'narration',
        text: entry.text,
        private: entry.private,
        // Saves from before narration kept its sequence number order it after its action.
        order: entry.seq ?? entry.adjudicationId + 0.5,
      });
    }
    const live = streaming.value;
    if (live && !narrated.has(live.adjudicationId) && live.text.length > 0) {
      entries.push({
        key: `streaming-${live.adjudicationId}`,
        kind: 'streaming',
        text: live.text,
        order: Number.MAX_SAFE_INTEGER,
      });
    }
    return entries.sort((a, b) => a.order - b.order).map(({ order: _order, ...entry }) => entry);
  });

  // Limits are content, so they are derived once per template; what is spent comes from the view.
  const limitsCache = new Map<string, ResourceLimits | undefined>();
  function tracked(creature: PlayerView['creatures'][number] | undefined) {
    if (!creature?.templateId || !deps.resourceLimits) return undefined;
    const id = creature.templateId;
    if (!limitsCache.has(id)) limitsCache.set(id, deps.resourceLimits(id));
    const limits = limitsCache.get(id);
    if (!limits) return undefined;
    return resourceTracker(
      creature.entityId,
      limits,
      creature.expended,
      creature.temporaryHp,
      creature.hitPointBonus,
    );
  }
  const tracker = computed(() => {
    const current = view(),
      own = ownTemplateId(current);
    return own ? tracked(current?.creatures.find((c) => c.entityId === own.entityId)) : undefined;
  });
  const partyHp = computed(() => {
    const hp = new Map<string, ResourceTracker['hitPoints']>();
    for (const c of view()?.creatures ?? []) {
      if (c.faction !== 'party') continue;
      const points = tracked(c)?.hitPoints;
      if (points) hp.set(c.entityId, points);
    }
    return hp;
  });

  const canSkip = computed(() => {
    const current = view();
    return Boolean(current?.you.isHost && current.attention?.phase === 'presenting');
  });

  function resetChoices() {
    batch(() => {
      chosenIntent.value = null;
      chosenRoute.value = null;
      chosenTargets.value = null;
    });
  }

  const model: PlayModel = {
    draft,
    resetChoices,
    chosenIntent,
    chosenTargets,
    suggestion,
    chosenRoute,
    route,
    intentType,
    targetIds,
    targets,
    actorId,
    blocked,
    status,
    clarification,
    rollPrompt,
    throwSlots,
    get rollMethod() {
      return entry.value.method;
    },
    defaultMethod,
    get manualValues() {
      return entry.value.faces;
    },
    useTacticalMind,
    setTacticalMind,
    get tacticalDie() {
      return entry.value.tacticalDie;
    },
    manualFields,
    manualProblem,
    log,
    canSkip,
    hostNow: deps.hostNow,
    tracker,
    partyHp,
    correctResource(resource, expended) {
      const current = tracker.value;
      if (!current) return;
      deps.submit({
        type: 'CorrectCharacterResource',
        payload: { characterId: current.characterId, resource, expended },
      });
    },
    toggleTarget(id) {
      const current = new Set(targetIds.value);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      chosenTargets.value = [...current].slice(0, 3);
    },
    travel(id) {
      const current = view();
      const actor = actorId.value;
      if (
        !current ||
        !actor ||
        blocked.value ||
        current.encounter ||
        current.attention ||
        (currentRegion(current, actor) === id &&
          !current.location.stairs?.some((s) => s.via === id && s.acrossMaps)) ||
        !current.location.map.regions.some((r) => r.id === id)
      )
        return;
      if (current.location.stairs?.some((s) => s.via === id && s.acrossMaps)) {
        deps.submit({
          type: 'Travel',
          payload: { characterId: actor, locationId: current.location.id, via: id },
        });
        return;
      }
      deps.submit({ type: 'EnterRegion', payload: { characterId: actor, regionId: id } });
    },
    prepareAction(text, target) {
      const current = view();
      if (
        !current ||
        !actorId.value ||
        !text.trim() ||
        draft.value.trim() ||
        blocked.value ||
        clarification.value ||
        rollPrompt.value
      )
        return false;
      if (target && !current.objects.some((o) => o.id === target && o.carriedBy === actorId.value))
        return false;
      draft.value = text;
      chosenRoute.value = 'intent';
      chosenIntent.value = 'interact';
      chosenTargets.value = target ? [target] : null;
      return true;
    },
    useDoor(id, actor = actorId.value, cross = false) {
      const current = view();
      if (!current || !actor || !current.you.characterIds.includes(actor)) return;
      const door = current.objects.find((o) => o.id === id && o.kind === 'door');
      if (!door) return;
      if (blocked.value || current.encounter) {
        ui.notify(blocked.value ?? 'Use your combat actions during a fight.');
        return;
      }
      if (!cross && door.use === 'passage') {
        ui.notify('Walk through the opening or choose a destination.');
        return;
      }
      if (door.state === 'locked') {
        if (!cross && heldKeys(current, actor).includes(door.id)) {
          if (model.prepareAction('I unlock the ' + door.name.toLowerCase() + ' with my key.')) {
            chosenTargets.value = [id];
            ui.notify('Unlock drafted. Review it before sending.');
          } else ui.notify('Finish the current action before drafting an unlock.');
          return;
        }
        ui.notify('Locked. Tell the GM how you want to get through.');
        return;
      }
      if (cross || door.state === 'broken') {
        if (current.attention) {
          ui.notify('Movement is paused until the Game Master finishes.');
          return;
        }
        const destination = doorDestination(current, actor, door);
        if (!destination) {
          ui.notify('Walk closer to the doorway to cross it.');
          return;
        }
        // “Go to” a passage names a region. Its first cell may be passable but
        // occupied after a fight. A specific door still crosses at that door.
        if (door.use === 'passage' && door.state === 'open' && destination.regionId) {
          deps.submit({
            type: 'EnterRegion',
            payload: { characterId: actor, regionId: destination.regionId },
          });
        } else {
          deps.submit({
            type: 'MoveCharacter',
            payload: { characterId: actor, destination: destination.cell },
          });
        }
        return;
      }
      if (door.state === 'open' && door.cells.length !== 2) return;
      deps.submit({
        type: 'DeclareIntent',
        payload: {
          actorId: actor,
          intentType: 'interact',
          targetIds: [id],
          text:
            (door.state === 'open' ? 'I close the ' : 'I open the ') +
            door.name.toLowerCase() +
            '.',
        },
      });
    },
    attackFoe(targetId) {
      const order = route.value;
      if (order.kind === 'combat') {
        if (order.choices) {
          const choice = order.choices.find((t) => t.command.payload.targetId === targetId);
          if (choice) model.declare(choice);
          else ui.notify('Choose a target matching your attack.');
          return;
        }
        if (order.command?.type === 'CombatAttack' || order.command?.type === 'CombatAction') {
          if (order.command.payload.targetId === targetId) model.declare();
          else ui.notify('Choose the target named in your attack.');
          return;
        }
        if (!order.command) {
          ui.notify(order.label);
          return;
        }
      }
      deps.combat?.attack(targetId);
    },
    chooseOffer(quote, action) {
      if (
        blocked.value ||
        actorId.value !== quote.actorId ||
        view()?.encounter ||
        !view()?.offers?.includes(quote)
      )
        return;
      deps.submit({
        type: 'DeclareIntent',
        payload: {
          actorId: quote.actorId,
          intentType: 'talk',
          targetIds: [quote.npcId],
          text: offerActionText(quote, action),
        },
      });
      partner.value = quote.npcId;
    },
    declare(target) {
      const text = draft.value.trim();
      const actor = actorId.value;
      if (!text || !actor || blocked.value) return;
      const where = route.value;
      // Never apply a choice to a revised draft, another turn or a different weapon.
      if (target && (where.kind !== 'combat' || !where.choices?.includes(target))) return;
      if (where.kind !== 'intent') {
        if (where.kind === 'combat') {
          const command = target?.command ?? where.command;
          if (!command || target?.problem) {
            ui.notify(target?.problem ?? where.label);
            return;
          }
          if (command.type === 'CombatAttack' && deps.combat?.submitAttack)
            deps.combat.submitAttack(command);
          else deps.submit(command);
        } else if (where.kind === 'look') {
          deps.submit({ type: 'LookAround', payload: { characterId: actor } });
        } else {
          // On the character's own turn in a fight, the move names that turn (ADR 0035).
          const encounter = ui.view.value?.encounter;
          const turn = encounter?.turn;
          if (
            turn?.creatureId !== actor &&
            encounter?.combatants.some((c) => c.creatureId === actor && c.status !== 'fled')
          ) {
            ui.notify('In a fight you move on your turn.');
            return;
          }
          deps.submit({
            type: 'EnterRegion',
            payload: {
              characterId: actor,
              ...(where.regionId ? { regionId: where.regionId } : {}),
              ...(turn?.creatureId === actor ? { turnId: turn.turnId } : {}),
            },
          });
        }
        draft.value = '';
        resetChoices();
        return;
      }
      deps.submit({
        type: 'DeclareIntent',
        payload: {
          actorId: actor,
          intentType: intentType.value,
          targetIds: [...targetIds.value],
          text,
        },
      });
      const spokenTo = targetIds.value.find((id) =>
        view()?.creatures.some((creature) => creature.entityId === id),
      );
      // Speaking to someone sets the conversation; an action aimed at no one suspends it.
      partner.value = spokenTo;
      draft.value = '';
      resetChoices();
    },
    answer() {
      const question = clarification.value;
      const text = draft.value.trim();
      if (!question || !text) return;
      // A door or anything else picked on the board goes with the answer ("this one", task #86).
      const picked = chosenTargets.value ?? [];
      deps.submit({
        type: 'AnswerClarification',
        payload: {
          adjudicationId: question.adjudicationId,
          text,
          ...(picked.length > 0 ? { targetIds: [...picked] } : {}),
        },
      });
      draft.value = '';
      chosenTargets.value = null;
    },
    rollVirtual: () => virtualRoll(deps.submit),
    rollOnFloor: computed(() => deps.glass?.onFloor?.() ?? false),
    throwHint: computed(() => {
      const slots = throwSlots.value;
      if (!slots || entry.value.method.value !== 'virtual' || model.rollOnGlass.value) return;
      return deps.glass?.hint?.(slots);
    }),
    rollOnGlass: computed(() => {
      const glass = deps.glass;
      const pending = entry.value;
      const slots = throwSlots.value;
      if (
        !glass ||
        !pending.key ||
        pending.method.value !== 'virtual' ||
        !slots ||
        !glass.available(slots)
      )
        return null;
      const floor = glass.onFloor?.() ?? false;
      return function release(motion?: CupMotion) {
        if (
          model.rollOnGlass.peek() !== release ||
          !glass.available(slots) ||
          (glass.onFloor?.() ?? false) !== floor
        )
          return;
        if (motion?.length && !floor) virtualRoll((command) => glass.submit(command, motion));
        else virtualRoll(glass.submit);
      };
    }),
    submitManual() {
      const prompt = rollPrompt.value;
      const fields = entry.value;
      const dice = manualDice();
      if (!prompt || !dice || manualProblem.value) return;
      if (prompt.combat) {
        deps.submit({
          type: 'RollCombat',
          payload: {
            characterId: prompt.combat.characterId,
            rollId: prompt.combat.rollId,
            input: { method: 'manual', dice },
          },
        });
        fields.faces.value = [];
        return;
      }
      deps.submit({
        type: 'RollCheck',
        payload: {
          adjudicationId: prompt.adjudicationId,
          input: { method: 'manual', dice },
          ...(useTacticalMind.value ? { tacticalMind: Number(fields.tacticalDie.value) } : {}),
        },
      });
      fields.faces.value = [];
    },
    setDefaultMethod(method) {
      defaultMethod.value = method;
      deps.preferences?.set(method);
    },
    skip() {
      if (canSkip.value) deps.submit({ type: 'SkipPresentation', payload: {} });
    },
    clearFocus() {
      setTacticalMind(false);
      draft.value = '';
      partner.value = undefined;
      resetChoices();
      entry.value.faces.value = [];
    },
    receiveNarration(adjudicationId, delta, done) {
      const current = streaming.value;
      const text = current?.adjudicationId === adjudicationId ? current.text + delta : delta;
      streaming.value = done && text.length === 0 ? null : { adjudicationId, text };
    },
  };
  return model;
}

/** Seconds left until a host-time deadline, never negative. */
export function secondsLeft(deadlineAt: number | null, hostNow: number): number | null {
  if (deadlineAt === null) return null;
  return Math.max(0, Math.ceil((deadlineAt - hostNow) / 1000));
}

export { describeDice, INTENT_LABELS as intentLabels };
export type { RollMethod };

/** Whether prose names a room: its whole name, as words, in any case ("Hall" is not in "shallow"). */
export function namesRoom(text: string, name: string): boolean {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (escaped.length === 0) return true;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}
