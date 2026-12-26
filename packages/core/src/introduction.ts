/**
 * Recognize only a complete self-introduction. A statement of peaceful
 * intent may follow. No extra audience, request or action is inferred.
 * Keep the player's text intact in the conversation record.
 */
export function spokenIntroduction(text: string) {
  const [first, next, ...rest] = text.trim().split(/(?<=[.!?])\s+/);
  if (!first || rest.length || (next && !peacefulPreference(next))) return;
  const match =
    /^(?:((?!actually,)[\p{L}'’-]+(?: [\p{L}'’-]+)?),\s*)?(?:actually,?\s+)?(?:call me|my name is|i go by) ([\p{L}'’-]+(?: [\p{L}'’-]+){0,2}?)(?: instead)?[.!]?$/iu.exec(
      first,
    );
  const name = match?.[2];
  if (!name || /\b(?:not|no|never|neither|nor|and|but|or|then|instead)\b|n['’]t\b/i.test(name))
    return;
  return { address: match?.[1], name };
}

function peacefulPreference(text: string) {
  return /^(?:i|we) (?:(?:want|hope) to (?:do|solve|settle|handle) (?:it|this|things) (?:peacefully|without (?:bloodshed|violence|a fight|hurting anyone))|(?:want to avoid|would rather avoid) (?:violence|a fight|bloodshed)|(?:won['’]t|don['’]t want to|do not want to) (?:hurt|harm|kill) anyone)[.!]?$/i.test(
    text,
  );
}
