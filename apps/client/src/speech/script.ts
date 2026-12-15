/**
 * Turns narration text into things to say: who says each part, in complete sentences, as early as
 * the text allows. Pure and incremental: feed it the text so far and it returns only the groups
 * that are finished, so a streamed narration can start speaking before it ends.
 *
 * Speaker identification. The GM's narration is plain prose in which creatures speak as direct
 * speech in quotation marks (docs/AI_GM_SPEC.md). A quoted passage belongs to a creature only
 * when the sentence says so (their name, or the id they are placed with, beside the quote), or
 * when the conversation already says so (the creature who spoke last in this narration, or the
 * creature the player's action was aimed at). Anything else is read by the Game Master, so a
 * line is never given to the wrong character.
 */

export interface Character {
  readonly entityId: string;
  readonly name: string;
}

export interface Cast {
  /** Creatures that may speak: not the player's own characters. */
  readonly speakers: readonly Character[];
  /** The players' characters. Their words in the narration are read by the Game Master. */
  readonly party: readonly Character[];
  /** Creatures the player's action was aimed at, in order. */
  readonly aimedAt: readonly string[];
}

/** `null` is the Game Master, narrating. */
export type Speaker = string | null;

export interface Line {
  readonly speaker: Speaker;
  readonly text: string;
}

interface Piece {
  readonly kind: 'narration' | 'quote';
  readonly text: string;
  readonly closed: boolean;
}

const OPENING = new Set(['"', '“']);
const CLOSING = new Set(['"', '”']);
const TERMINATORS = /[.!?…]/;
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'sr', 'jr', 'vs', 'etc', 'no']);
/** Longest text spoken as one utterance; engines cut off or stall on very long ones. */
const MAX_CHUNK = 220;

/** Splits text into narration and quoted pieces. Apostrophes are never quotes. */
function pieces(text: string): Piece[] {
  const result: Piece[] = [];
  let current = '';
  let inQuote = false;
  const flush = (closed: boolean): void => {
    if (current.trim().length > 0 || closed)
      result.push({ kind: inQuote ? 'quote' : 'narration', text: current, closed });
    current = '';
  };
  for (const char of text) {
    if (!inQuote && OPENING.has(char)) {
      flush(true);
      inQuote = true;
    } else if (inQuote && CLOSING.has(char)) {
      flush(true);
      inQuote = false;
    } else {
      current += char;
    }
  }
  flush(!inQuote);
  return result.filter((piece) => piece.text.trim().length > 0);
}

/** End of the first confirmed sentence in narration, or -1. A full stop at the very end of the
 * text so far is not confirmed: more may follow ("Mr." ...), unless something follows it. */
function sentenceEnd(text: string, followed: boolean): number {
  const pattern = /[.!?…]+/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const end = match.index + match[0].length;
    const after = text[end];
    if (after === undefined ? !followed : !/\s/.test(after)) continue;
    const word = /([A-Za-z]+)$/.exec(text.slice(0, match.index))?.[1]?.toLowerCase();
    if (match[0] === '.' && word && ABBREVIATIONS.has(word)) continue;
    return end;
  }
  return -1;
}

const SPEECH_VERBS = [
  'says|said|asks|asked|replies|replied|answers|answered|growls|growled|whispers|whispered',
  'mutters|muttered|snaps|snapped|shouts|shouted|calls|called|warns|warned|adds|added',
  'continues|continued|declares|declared|demands|demanded|hisses|hissed|murmurs|murmured',
  'sighs|sighed|laughs|laughed|cries|cried|rasps|rasped|barks|barked|orders|ordered|offers',
  'offered|explains|explained|urges|urged|begs|begged|pleads|pleaded|exclaims|exclaimed',
  'states|stated|remarks|remarked|responds|responded|tells|told|grumbles|grumbled|croaks',
  'croaked|whines|whined|spits|spat|breathes|breathed|chuckles|chuckled|scoffs|scoffed',
].join('|');
const TAG = new RegExp(`^\\s*[,;:]?\\s*(?:[\\p{L}'’.,-]+\\s+){0,4}(?:${SPEECH_VERBS})\\b`, 'iu');

/** Narration after a quote that says who spoke: `Tobin growls.`, `he says,`. */
function isTag(text: string): boolean {
  return TAG.test(text);
}

/** The sentences of finished text. */
function sentences(text: string): string[] {
  const result: string[] = [];
  let rest = text;
  for (;;) {
    const end = sentenceEnd(rest, true);
    if (end < 0) break;
    result.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  if (rest.trim().length > 0) result.push(rest);
  return result;
}

/**
 * The finished groups so far. A group is a sentence: the narration around any quotes in it, so
 * `"Take it," he says.` stays together and its speaker can be read from its tag.
 */
function groups(all: readonly Piece[], final: boolean): Piece[][] {
  const done: Piece[][] = [];
  let current: Piece[] = [];
  const close = (): void => {
    if (current.length > 0) done.push(current);
    current = [];
  };
  for (let i = 0; i < all.length; i += 1) {
    const piece = all[i]!;
    const next = all[i + 1];
    if (piece.kind === 'quote') {
      current.push(piece);
      if (!piece.closed) continue;
      const endsSentence = TERMINATORS.test(piece.text.trim().slice(-1));
      if (!endsSentence) continue;
      // A quote that ends a sentence ends the group, unless a lower-case tag follows
      // (`"Go!" he says.`). Which one it is is only known once the next word has arrived.
      if (!next) {
        if (final) close();
        continue;
      }
      if (next.kind === 'quote' || !(/^\s*[a-z]/.test(next.text) || isTag(next.text))) close();
      continue;
    }
    let rest = piece.text;
    for (;;) {
      const end = sentenceEnd(rest, next !== undefined);
      if (end < 0) break;
      current.push({ kind: 'narration', text: rest.slice(0, end), closed: true });
      close();
      rest = rest.slice(end);
    }
    if (rest.trim().length > 0) current.push({ kind: 'narration', text: rest, closed: true });
  }
  if (final) close();
  return done;
}

/** Mechanical lines (dice, difficulty) are shown, never spoken. */
const MECHANICAL = [
  /\bDC\s*\d+/,
  /\brolls?\b[^.!?]*:\s*\d+/i,
  /\((?:rolled automatically|entered by hand)\)/i,
];

export function isMechanical(sentence: string): boolean {
  return MECHANICAL.some((pattern) => pattern.test(sentence));
}

function plain(text: string): string {
  return text
    .replace(/[*_`#>~|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Breaks one stretch of speech into chunks an engine can say reliably. */
export function chunksOf(text: string): string[] {
  const clean = plain(text);
  if (!/[\p{L}\p{N}]/u.test(clean)) return [];
  const parts = sentences(clean);
  const chunks: string[] = [];
  let line = '';
  const push = (): void => {
    if (line.trim().length > 0) chunks.push(line.trim());
    line = '';
  };
  for (const sentence of parts) {
    if ((line + sentence).length > MAX_CHUNK) push();
    if (sentence.length <= MAX_CHUNK) {
      line += sentence;
      continue;
    }
    // A very long sentence: at commas and semicolons, then at words.
    for (const part of sentence.match(/[^,;:]+[,;:]?\s*/g) ?? [sentence]) {
      if ((line + part).length > MAX_CHUNK) push();
      if (part.length <= MAX_CHUNK) {
        line += part;
        continue;
      }
      for (const word of part.split(/\s+/)) {
        if ((line + word).length + 1 > MAX_CHUNK) push();
        line += `${word} `;
      }
    }
  }
  push();
  return chunks;
}

/** Whole words only, case-insensitive. */
function mentions(text: string, word: string): boolean {
  return new RegExp(
    `(^|[^\\p{L}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`,
    'iu',
  ).test(text);
}

const TITLE_WORDS = new Set(['old', 'the', 'and', 'sir', 'lady', 'lord', 'young', 'dead']);

/** What a creature may be called in narration: its name and words of it, and its placement id. */
function namesOf(character: Character): string[] {
  const words = (value: string): string[] =>
    value
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((word) => word.length >= 3 && !TITLE_WORDS.has(word));
  return [
    ...new Set([
      character.name.toLowerCase(),
      ...words(character.name),
      ...words(character.entityId),
    ]),
  ];
}

interface Mention {
  readonly id: string;
  /** Acting (starts its sentence or clause) rather than addressed or looked at. */
  readonly acting: boolean;
}

/** Words that may stand before a name that still starts its clause. */
const LEADING = new Set(['old', 'the', 'young', 'sir', 'lady', 'lord', 'dead', 'and', 'then']);

/**
 * The characters a text names, in order, and whether each acts or is acted on. A name that starts
 * its sentence or clause is the one acting (`Tobin squints`, `With a snort, Tobin turns`); a name
 * later in the clause is a listener or an object (`He stares at Wren`, `he says to Wren`).
 */
function roles(text: string, characters: readonly Character[]): Mention[] {
  const found: { id: string; at: number; acting: boolean }[] = [];
  const lower = text.toLowerCase();
  for (const character of characters) {
    for (const name of namesOf(character)) {
      if (!mentions(text, name)) continue;
      const at = new RegExp(
        `(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`,
        'iu',
      ).exec(lower);
      const index = at ? at.index + at[1]!.length : lower.indexOf(name);
      const clause =
        lower
          .slice(0, index)
          .split(/[,;:.!?…—–]/)
          .at(-1) ?? '';
      const lead = clause
        .split(/[^\p{L}]+/u)
        .filter((word) => word.length > 0 && !LEADING.has(word));
      found.push({ id: character.entityId, at: index, acting: lead.length === 0 });
      break;
    }
  }
  return found.sort((a, b) => a.at - b.at).map(({ id, acting }) => ({ id, acting }));
}

/** Splits narration into sentences, last first. */
function sentencesBackwards(text: string): string[] {
  return (text.match(/[^.!?…]+[.!?…]*/g) ?? []).map((part) => part.trim()).reverse();
}

/**
 * Who says a quoted passage, from the narration around it (Log 02, run 2, events 8 to 11):
 *
 * 1. The tag after the quote: a creature acting there speaks (`"Take it," Tobin says.`); a
 *    player's character acting there means the GM is repeating that character's words.
 * 2. The lead-in, nearest sentence first: the first sentence with someone acting decides it the
 *    same way. `He stares at Wren.` names Wren only as the one stared at, so it decides nothing.
 * 3. The conversation: the creature who spoke last in this narration, else the one creature the
 *    player's action was aimed at, unless the text names it only as a listener.
 * 4. Otherwise the Game Master reads it, so a line is never given to the wrong character.
 */
function speakerOf(
  group: readonly Piece[],
  at: number,
  cast: Cast,
  previous: Speaker,
  before: string,
): Speaker {
  const textAt = (index: number): string =>
    index < 0 ? before : group[index]?.kind === 'narration' ? group[index].text : '';
  const everyone = [...cast.speakers, ...cast.party];
  const isParty = (id: string): boolean => cast.party.some((c) => c.entityId === id);
  const listeners = new Set<string>();
  const decide = (text: string): Speaker | undefined => {
    const found = roles(text, everyone);
    for (const mention of found) if (!mention.acting) listeners.add(mention.id);
    const acting = found.filter((mention) => mention.acting);
    if (acting.length === 0) return undefined;
    const creature = acting.find((mention) => !isParty(mention.id));
    return creature ? creature.id : null;
  };
  const tag = sentencesBackwards(textAt(at + 1)).at(-1);
  if (tag !== undefined) {
    const speaker = decide(tag);
    if (speaker !== undefined) return speaker;
  }
  for (const sentence of sentencesBackwards(textAt(at === 0 ? -1 : at - 1))) {
    const speaker = decide(sentence);
    if (speaker !== undefined) return speaker;
  }
  if (previous !== null && !listeners.has(previous)) return previous;
  const aimed = cast.aimedAt.filter(
    (id) => cast.speakers.some((s) => s.entityId === id) && !listeners.has(id),
  );
  return aimed.length === 1 ? aimed[0]! : null;
}

/**
 * The lines to say for the finished groups, skipping the first `skip` groups (already said). The
 * speakers of skipped groups still count, so a conversation continues across calls.
 */
export function plan(
  text: string,
  final: boolean,
  cast: Cast,
  skip = 0,
): { lines: Line[]; groups: number } {
  const finished = groups(pieces(text), final);
  const lines: Line[] = [];
  let previous: Speaker = null;
  // The narration just before a group: who a quote that opens it is introduced by.
  let before = '';
  finished.forEach((group, index) => {
    group.forEach((piece, at) => {
      if (piece.kind === 'narration') {
        if (index < skip) return;
        for (const sentence of sentences(plain(piece.text))) {
          if (isMechanical(sentence)) continue;
          for (const chunk of chunksOf(sentence)) lines.push({ speaker: null, text: chunk });
        }
        return;
      }
      const speaker = speakerOf(group, at, cast, previous, before);
      if (speaker !== null) previous = speaker;
      if (index < skip || isMechanical(piece.text)) return;
      for (const chunk of chunksOf(piece.text)) lines.push({ speaker, text: chunk });
    });
    before = group
      .filter((piece) => piece.kind === 'narration')
      .map((piece) => piece.text)
      .join(' ');
  });
  return { lines, groups: finished.length };
}
