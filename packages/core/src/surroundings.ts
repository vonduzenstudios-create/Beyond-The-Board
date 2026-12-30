// The client can send LookAround without the player's words. The local GM can also
// answer a declared intent directly. Both shortcuts need the same complete request.
const ROOM = '(?:this|the) (?:room|place|chamber|area)';

/** Whole, out-of-combat requests to consult the acting player's sheet. */
export function isSheetQuestion(text: string): boolean {
  const request = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^(?:gm|dm|aldric|game master)[,: ]+/, '')
    .replace(/[?.!]+$/, '');
  if (/[;.!?]|\b(?:then|and i|and we|i cast|let's|please cast)\b/.test(request)) return false;
  return /^(?:(?:what|which)(?: of)?(?: my)? (?:prepared )?(?:spells?|abilities|ability|features?|skills?|cantrips?|class features?)(?: (?:or|and) (?:spells?|abilities|skills?|features?))? (?:(?:might|could|can|would) (?:help|work|be useful)|(?:do|can|could|should) i (?:use|try|have|cast))|(?:do i have|are there) any (?:spells?|abilities|features?|skills?)(?: that (?:might|could|can) help)?|what (?:on|from) my (?:character )?sheet (?:could|might|would|can) help)(?: (?:me|us))?(?: (?:here|now|left|available|prepared|right now|(?:with|to|in|for|against) [^,]+))?$/.test(
    request,
  );
}

/** Whole requests for a nudge. Leave named listeners, other follow-ups and actual
 * declarations alone. A hint should never accept an offer or move the party. */
export function isLeadQuestion(text: string): boolean {
  const request = normalize(text)
    .replace(/^(?:aldric|gm|dm|game master)[,:\s]+/, '')
    .replace(/[?.!]+$/, '');
  const stuck = /^(?:i am|i'm|we are|we're) (?:stuck|lost)\b/;
  const result =
    /^(?:did (?:we|i) win|how did the fight end|is the fight over|what happened in the (?:last )?fight)(?=$|[?.!])/;
  const question = request
    .replace(result, '')
    .replace(stuck, '')
    .replace(/^[,?!. ]+/, '');
  if (!question) return stuck.test(request) || result.test(request);
  return /^(?:what next|what now|where (?:should|can) (?:i|we) (?:start|begin|go next)|what should (?:i|we) do next|which lead should (?:i|we) follow(?:,? and why)?|(?:can|could) i (?:get|have) a hint|give (?:me|us) a hint|(?:a )?hint please)$/.test(
    question,
  );
}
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
  const matches = candidates.filter((candidate) => {
    const name = normalize(candidate.name);
    return called === name || name.split(' ').includes(called);
  });
  // A location such as ", from here" is not a listener. Multiple real matches
  // remain ambiguous and the GM must not choose one on the player's behalf.
  return matches.length ? matches : undefined;
}

// "And the floor" continues a list. A new subject or an explicit imperative
// after "and" starts another request, even after a named object.
const NEXT_REQUEST =
  /[.!?;]+\s*(?:(?:and )?then[, ]+)?|(?:^|,\s*|\s+)(?:and )?then[, ]+|(?:^|,\s*|\s+)and (?=(?:i|we|search|ask|open|close|take|use|look|inspect|examine|investigate|speak|talk|tell|go|move|walk|step|try|check|what|where|who|how|can|could)\b)/;

/** A separate request after a complete look. "When I open it" still qualifies the look. */
export function splitRoomRequest(text: string): { look: string; followUp: string } | undefined {
  const said = normalize(text);
  const rest = roomRequestDetails(said);
  if (!rest) return undefined;
  // In "if I turn the winch and open the gate" both verbs are hypothetical.
  // Only a separate sentence can end that condition.
  // Immediately after a complete room request any new clause counts, including
  // freeform actions. Only a detailed observation can continue an object list.
  let match = /^,?\s*and (?:then[, ]+)?/.exec(rest) ?? NEXT_REQUEST.exec(rest);
  if (
    match &&
    /\b(?:if|when|unless|while|whether|assuming|before|after)\b/.test(rest.slice(0, match.index))
  ) {
    match = /[.!?;]+\s*(?:(?:and )?then[, ]+)?/.exec(rest);
  }
  if (!match) return undefined;
  const followUp = rest.slice(match.index + match[0].length).trim();
  if (!followUp) return undefined;
  const end = said.length - rest.length + match.index;
  return { look: said.slice(0, end).trim(), followUp };
}
