/**
 * Whether a player's words plainly take one action, and which (ADR 0024, R3 review): the reading
 * that lets an authored interaction run without a Game Master's judgment. It is deliberately narrow.
 * One clause, no negation, not a question, its main verb first after the speaker ("I", "we",
 * "let me", an adverb, "try to"), and what that verb acts on. Anything else is uncertain and goes
 * to the GM, who reads meaning; a missed shortcut costs a model call, a wrong one costs the
 * player's choice.
 *
 * Plain English grammar only: no adventure vocabulary and no example sentences. Provenance:
 * `implementation`.
 */

const lower = (text: string): string => text.toLowerCase().replace(/[’']/g, "'");

/** Words that turn an action around; such sentences are the GM's to read. */
export const NEGATION =
  /\b(?:[a-z]+n't|do not|never|without|instead of|rather than|not|no longer)\b/;

/**
 * Words after a verb that make it a different verb ("pick up", "look around", "force out"): the
 * meaning moves to the pair, which an authored single verb does not name.
 */
const PARTICLES = new Set([
  'up',
  'down',
  'out',
  'off',
  'around',
  'round',
  'over',
  'away',
  'through',
  'about',
  'back',
  'aside',
]);

/** Prepositions that may stand between a verb and what it acts on ("heave on the winch"). */
const LEADING = new Set(['on', 'at', 'against', 'into', 'to', 'onto', 'upon']);

/**
 * Prepositions that end what the verb acts on and start a relation to something else ("for traces
 * of oil", "beside the strongbox", "with my tools"). `of`, `on` and `in` continue the phrase
 * instead ("the lock on the strongbox").
 */
const RELATIONS = new Set([
  'for',
  'beside',
  'besides',
  'near',
  'next',
  'around',
  'behind',
  'under',
  'underneath',
  'below',
  'beneath',
  'above',
  'over',
  'with',
  'using',
  'from',
  'by',
  'while',
  'to',
  'toward',
  'towards',
  'past',
  'across',
  'along',
  'before',
  'after',
  'until',
  'because',
  'so',
  'if',
  'whether',
  'like',
  'as',
  'than',
  'between',
  'among',
  'into',
  'onto',
  'off',
]);

/**
 * Words that join a second action, or make the action depend on something ("if the guard lets
 * me", "once it is dark", "in case"): those are the GM's to read, condition and all.
 */
const JOINS =
  /\b(?:and|then|but|or|while|before|after|until|unless|once|so that|if|when|whenever|whether|provided|providing|assuming|supposing|in case|as long as|as soon as|only after|depending)\b/;

/** What leads the sentence before the main verb. */
const SPEAKER =
  /^(?:\/me\s+)?(?:(?:i|we|i'll|we'll|i will|we will|i'm going to|we're going to|i am going to|we are going to|let me|let's|let us)\s+)?/;
const ADVERB = /^(?:[a-z]+ly)\s+/;
const ATTEMPT = /^(?:try|tries|trying|attempt|attempts)\s+(?:to\s+)?/;

const PRONOUNS = new Set(['it', 'them', 'him', 'her', 'this', 'that', 'these', 'those', 'one']);

export interface AffirmativeAction {
  /** The main verb as said. */
  readonly verb: string;
  /** What it acts on, as said: '' when nothing is named. */
  readonly object: string;
}

/** The one action the words plainly take, if they take exactly one. */
export function affirmativeAction(raw: string): AffirmativeAction | undefined {
  const text = lower(raw).trim();
  if (text.length === 0 || NEGATION.test(text) || /\?/.test(text)) return undefined;
  const clauses = text
    .split(/[.;:!,()"—–]+|\s-\s/)
    .map((clause) => clause.trim())
    // A lone adverb ("carefully, I heave on the winch") is manner, not a second action.
    .filter((clause) => clause.length > 0 && !/^[a-z]+ly$/.test(clause));
  if (clauses.length !== 1) return undefined;
  let clause = clauses[0]!;
  if (JOINS.test(clause)) return undefined;
  clause = clause.replace(SPEAKER, '');
  for (let step = 0; step < 3; step += 1) {
    const before = clause;
    clause = clause.replace(ADVERB, '').replace(ATTEMPT, '');
    if (clause === before) break;
  }
  const tokens = clause.split(/\s+/).filter((token) => token.length > 0);
  const verb = tokens[0];
  if (!verb || !/^[a-z]+$/.test(verb)) return undefined;
  const rest = tokens.slice(1);
  if (rest[0] !== undefined && PARTICLES.has(rest[0])) return undefined;
  let start = 0;
  while (start < rest.length && LEADING.has(rest[start]!)) start += 1;
  const object: string[] = [];
  for (const token of rest.slice(start)) {
    if (RELATIONS.has(token)) break;
    object.push(token);
  }
  return { verb, object: object.join(' ') };
}

/** Whether a said verb is one of these words, inflected or not ("heaves", "prising", "oiled"). */
export function verbIs(verb: string, words: readonly string[]): boolean {
  return words.some((raw) => {
    const word = lower(raw).trim();
    if (!/^[a-z]+$/.test(word)) return false;
    if (verb === word) return true;
    const stem = word.endsWith('e') ? word.slice(0, -1) : word;
    return [
      `${word}s`,
      `${word}es`,
      `${word}ed`,
      `${word}d`,
      `${word}ing`,
      `${stem}ing`,
      `${stem}ed`,
    ].includes(verb);
  });
}

/** Whether the phrase names one of these things ("the lock on the strongbox", "the winch's"). */
export function phraseNames(phrase: string, names: readonly string[]): boolean {
  return names.some((name) => {
    const escaped = lower(name)
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return escaped.length > 0 && new RegExp(`\\b${escaped}(?:s|es)?\\b`).test(phrase);
  });
}

/** Whether the phrase names nothing in particular: empty, a pronoun, or a few filler words. */
export function phraseIsBare(phrase: string): boolean {
  const words = phrase.split(/\s+/).filter((word) => word.length > 0 && !/^[a-z]+ly$/.test(word));
  return words.length === 0 || (words.length === 1 && PRONOUNS.has(words[0]!));
}

/**
 * Whether the words plainly take this action on this subject: the main verb is one of the action's
 * words, and what it acts on names the subject, or names nothing at all ("it", "them", nothing)
 * while the subject is aimed at on the board. A target on the board gives context; it never
 * overrides words that name something, so "I oil the hinges on the cabinet" with the winch
 * selected is the GM's to read. A room's action needs the phrase bare or naming the room.
 */
export function plainlyTakes(
  action: AffirmativeAction,
  verbs: readonly string[],
  subject: { readonly names: readonly string[]; readonly aimed: boolean } | 'room',
  roomNames: readonly string[] = [],
): boolean {
  if (!verbIs(action.verb, verbs)) return false;
  if (subject === 'room') {
    return phraseIsBare(action.object) || phraseNames(action.object, ['room', ...roomNames]);
  }
  return actsOnSubject(action, subject);
}

/** Whether what the verb acts on names the subject, or is bare while the subject is aimed at. */
export function actsOnSubject(
  action: AffirmativeAction,
  subject: { readonly names: readonly string[]; readonly aimed: boolean },
): boolean {
  return (
    phraseNames(action.object, subject.names) || (subject.aimed && phraseIsBare(action.object))
  );
}
