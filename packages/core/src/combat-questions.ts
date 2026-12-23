/** Single vocabulary for the client, referee routing and SRD reference selection. */
export const combatTerms = {
  initiative: /\binitiative\b/i,
  movement: /\b(?:move|movement|dash|feet)\b/i,
  attacks:
    /\b(?:attack rolls?|armor class|armour class|criticals?|crit|damage|natural (?:1|20))\b/i,
  advantage: /\b(?:disadvantage|advantage)\b/i,
  ranged: /\b(?:ranged?|shoot|bow|shortbow|longbow)\b/i,
  bloodied: /\bbloodied\b/i,
  speech: /\b(?:talk(?:ing)?|speak(?:ing)?|shout(?:ing)?|persua(?:de|ding|sion)|influence)\b/i,
  opportunity: /\b(?:opportunity|disengage|provoke)\b/i,
  dodge: /\bdodge\b/i,
  ready: /\bready\b/i,
  help: /\bhelp\b/i,
  bonus: /\b(?:bonus actions?|reactions?)\b/i,
} as const;

const startsQuestion =
  /^(?:can|may|could|would|should|does|do|did|is|are|why|when|which|how|what|whose|have|will|explain|remind me)\b/;
const addressedToGM = /^(?:gm|dm|game master)[,\s:]+/;

function asksAboutCombat(part: string): boolean {
  const question = part.replace(addressedToGM, '');
  if (!startsQuestion.test(question)) return false;
  if (!addressedToGM.test(part) && /\b(?:you|your|yours)\b/.test(question)) return false;
  // A word about speech or help is not itself a combat request to a person.
  if (/\b(?:talk|speak) (?:with|to)\b|\b(?:ask|call) for help\b/.test(question)) return false;
  return (
    /^what (?:can|could|should) (?:i|we) do\b/.test(question) ||
    /^how far can (?:i|we) go\b/.test(question) ||
    /\b(?:attacks?|actions?|turn|round|reach|combat|retreat)\b/.test(question) ||
    Object.values(combatTerms).some((term) => term.test(question))
  );
}

/** Only whole questions are safe for a consequence-free answer. "Can I attack if
 * I move?" stays hypothetical. A fresh declaration must reach the ordinary GM path. */
export function isCombatQuestion(text: string): boolean {
  const request = text.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
  const parts = request
    .split(/[?!;.]+|(?:,|\b(?:and|then))\s+(?=(?:then\s+)?(?:i|we)\b)/)
    .map((part) => part.trim().replace(/^(?:and |then )+/, ''))
    .filter(Boolean);
  return parts.length > 0 && parts.every(asksAboutCombat);
}
