// The client can send LookAround without the player's words. The local GM can also
// answer a declared intent directly. Both shortcuts need the same complete request.
const ROOM = '(?:this|the) (?:room|place|chamber|area)';
const HERE = `(?:in here|here|around(?: me| us)?|in ${ROOM})`;
const requests = [
  `what (?:do|can) (?:i|we) (?:see|notice)(?: ${HERE})?`,
  `what(?:'s| is) ${HERE}`,
  `what does ${ROOM} look like`,
  'where am i|where are we',
  `describe ${ROOM}`,
  `(?:i )?look at ${ROOM}`,
];

const start = String.raw`^(?:\/me )?(?:so |ok(?:ay)?[, ]+|and )?(?:please )?(?:${requests.join('|')})\b`;
const opening = new RegExp(start);
export const SURROUNDINGS_QUESTION = new RegExp(
  start + String.raw`(?: (?:right )?now)?(?:,? please)?\s*[.!?]*$`,
);

function normalize(text: string): string {
  return text.toLowerCase().replace(/’/g, "'").trim().replace(/\s+/g, ' ');
}

/** Only the words after "what can we notice" can name a notice on the wall. */
export function roomRequestDetails(text: string): string | undefined {
  const said = normalize(text);
  const match = opening.exec(said);
  return match ? said.slice(match[0].length).trim() : undefined;
}

export function isSurroundingsQuestion(text: string): boolean {
  return SURROUNDINGS_QUESTION.test(normalize(text));
}

/** "Beside Ada" locates the object. A trailing ", Ada?" addresses a listener.
 * Return all matches so an ambiguous short name never chooses one by accident. */
export function addressedListeners<T extends { readonly name: string }>(
  text: string,
  candidates: readonly T[],
): T[] | undefined {
  const subject = roomRequestDetails(text) ?? normalize(text);
  const called = /,\s*([^,?!.]+)[.!?]*$/.exec(subject)?.[1]?.trim();
  if (!called || called === 'please') return undefined;
  return candidates.filter((candidate) => {
    const name = normalize(candidate.name);
    return called === name || name.split(' ').includes(called);
  });
}

/** A separate request after a complete look. "When I open it" still qualifies the look. */
export function splitRoomRequest(text: string): { look: string; followUp: string } | undefined {
  const said = normalize(text);
  const rest = roomRequestDetails(said);
  if (!rest) return undefined;
  // A sentence boundary also works after a specific feature. Only split "and"
  // immediately after a plain look, never between two objects in a question.
  const match = /(?:[.!?;]+\s*|^,?\s*(?:and|then)\s+)(?:then\s+)?([a-z].*)$/.exec(rest);
  if (!match?.[1]) return undefined;
  return { look: said.slice(0, match.index - rest.length).trim(), followUp: match[1] };
}
