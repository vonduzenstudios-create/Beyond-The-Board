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
