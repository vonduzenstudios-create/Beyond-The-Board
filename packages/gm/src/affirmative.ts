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

/**
 * Words that turn an action around, or take its object away ("I pull no lever", "I touch
 * nothing"); such sentences are the GM's to read.
 */
export const NEGATION =
  /\b(?:[a-z]+n't|do not|never|without|instead of|rather than|not|no longer|no|none|nothing|nobody|no one|neither|nor|nowhere)\b/;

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
 * Words that join a second action, make the action depend on something ("if the guard lets me",
 * "once it is dark", "in case"), restrict it ("only"), wait for a cue, whoever gives it ("on your
 * signal", "at my word", "on the guard's signal": up to three words between the preposition and
 * the cue) or put it off ("later"): those are the GM's to read, condition and all.
 */
const JOINS =
  /\b(?:and|then|but|or|while|before|after|until|unless|once|so that|if|when|whenever|whether|provided|providing|assuming|supposing|in case|as long as|as soon as|only|depending|later|afterwards?|eventually|soon|(?:on|at|upon)(?: [a-z']+){0,3} (?:signal|cue|mark|word|command|order|count|nod|call|go|sign)s?)\b/;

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

/**
 * Who does what a dialogue phrase names: the person spoken to ("come with me", "wait here") or the
 * speaker ("let me take you home"). The phrase itself names the leader ("me", "us", "you"), so a
 * phrase said by the wrong person ("Can I come with you?") or naming someone else ("come with the
 * scout") is not one of the phrases and never matches.
 */
export type RequestRole = 'addressee' | 'speaker';

/**
 * Whether the words plainly ask for one thing in dialogue, said as one of the given phrases: the
 * escort requests of ADR 0024 R6, read as conservatively as `affirmativeAction`. `'request'` when
 * the phrase is said as a request by the right person for its `role`. For the person spoken to:
 * an imperative ("Come with me.", "Please follow me, friend."), a polite question ("Could you
 * come with me?", "Come with me, will you?"), a report of asking ("I ask the guard to follow me")
 * or a wish ("I want you to wait here"). For the speaker: an offer ("Let me take you home", "May
 * I escort you?"). `'unclear'` when the phrase is said some other way: negated ("Please do not
 * follow me"), under a condition ("Follow me if the way is clear"), asked about ("What happens if
 * you follow me?"), by the wrong person ("I will wait here"), with a second action or another
 * companion in its clause. `undefined` when no phrase is said. Plain English grammar only, no
 * adventure vocabulary; provenance `implementation`.
 */
export function plainRequest(
  raw: string,
  phrases: readonly string[],
  role: RequestRole = 'addressee',
): 'request' | 'unclear' | undefined {
  const text = lower(raw).trim();
  const said = (sentence: string): RegExpExecArray | null => phraseIn(sentence, phrases);
  if (!said(text)) return undefined;
  // "Won't you come with me?" is a polite question, not a negation.
  const polite = text.replace(/\b(won't|wouldn't) you\b/g, (_, w: string) =>
    w === "won't" ? 'will you' : 'would you',
  );
  if (NEGATION.test(polite) || CONDITION.test(polite)) return 'unclear';
  const forms = role === 'addressee' ? ADDRESSEE : SPEAKER_FORMS;
  const sentences = polite.match(/[^.!?;]+[.!?;]*/g) ?? [];
  let found = false;
  for (const sentence of sentences) {
    // Every sentence that says a phrase must ask it plainly ("Come with me. Follow me closely.").
    if (!said(sentence)) continue;
    found = true;
    const question = sentence.trim().endsWith('?');
    const clauses = sentence
      .split(/[.!?;:,()"—–]+|\s-\s/)
      .map((clause) => clause.trim())
      .filter((clause) => clause.length > 0);
    const asking = clauses.filter((clause) => said(clause));
    if (asking.length !== 1) return 'unclear';
    const clause = asking[0]!;
    const match = said(clause)!;
    const prefix = trimFiller(clause.slice(0, match.index));
    const tail = clause.slice(match.index + match[0].length);
    // A second action, or someone else to go with ("come along with the scout").
    if (/\b(?:and|then|but|or|also)\b/.test(tail)) return 'unclear';
    if (/^\s*(?:with|beside|behind|after)\b(?!\s+(?:me|us)\b)/.test(tail)) return 'unclear';
    const others = clauses.filter((other) => other !== clause);
    if (question) {
      const tagged = role === 'addressee' && others.some((other) => TAG.test(other));
      const plain = forms.question.test(prefix) || (prefix === '' && tagged);
      if (!plain || others.some((other) => !TAG.test(other) && !isVocative(other))) {
        return 'unclear';
      }
    } else if (!forms.statement.test(prefix)) {
      return 'unclear';
    }
  }
  return found ? 'request' : 'unclear';
}

/** Words that make what is asked depend on something not yet settled. */
const CONDITION =
  /\b(?:if|unless|when|whenever|once|whether|provided|providing|assuming|supposing|in case|as long as|as soon as|only after|depending|what if|suppose|would happen|happens)\b/;

/** A question tag that keeps an imperative a request ("Come with me, will you?"). */
const TAG = /^(?:please|will you|would you|can you|could you|okay|ok|yes|right)(?: please)?$/;

/** What may lead a phrase that the person spoken to would do, as a question or a statement. */
const ADDRESSEE = {
  question:
    /^(?:(?:can|could|would|will) you|(?:do|would) you (?:want|like|wish|mind) to|would you be willing to|are you willing to)$/,
  statement: new RegExp(
    '^(?:' +
      [
        '',
        "(?:i|we) (?:want|need|would like|'d like) you to",
        "i'd like you to|we'd like you to",
        'you (?:can|may|should|must)',
        "(?:i|we) (?:[a-z]+ly )?(?:ask|asks|asked|tell|tells|told|beg|begs|urge|urges|invite|invites|bid|bids|beckon|beckons|order|orders|instruct|instructs)(?: [a-z'-]+){1,4} to",
      ].join('|') +
      ')$',
  ),
};

/** What may lead a phrase that the speaker would do: an offer. */
const SPEAKER_FORMS = {
  question: /^(?:(?:can|could|may|shall) (?:i|we))$/,
  statement:
    /^(?:let me|let us|let's|i'll|we'll|i will|we will|i can|we can|i'm going to|we're going to)$/,
};

/** Leading and trailing courtesy and manner words around a phrase ("please", "now", "kindly"). */
function trimFiller(prefix: string): string {
  const words = prefix.split(/\s+/).filter((word) => word.length > 0);
  const filler = (word: string) => /^(?:please|now|just|so|[a-z]+ly)$/.test(word);
  while (words.length > 0 && filler(words[0]!)) words.shift();
  while (words.length > 0 && filler(words.at(-1)!)) words.pop();
  return words.join(' ');
}

/** A short address beside a request ("friend", "good sir"), not a second question. */
function isVocative(clause: string): boolean {
  const words = clause.split(/\s+/);
  return words.length <= 3 && !/\b(?:what|why|how|where|who|which|whose|when)\b/.test(clause);
}

/** The first of the phrases said as whole words. */
function phraseIn(text: string, phrases: readonly string[]): RegExpExecArray | null {
  let first: RegExpExecArray | null = null;
  for (const phrase of phrases) {
    const escaped = lower(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`\\b${escaped}\\b`).exec(text);
    if (match && (!first || match.index < first.index)) first = match;
  }
  return first;
}
