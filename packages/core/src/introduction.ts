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

/** Recognize one statement of background or intent. This only scopes
 * dialogue. A claim about carrying something never creates inventory. */
export function personalStatement(text: string) {
  const line = text.trim().replaceAll('’', "'").replace(/\s+/g, ' ');
  const match = /^(?:([\p{L}'-]+(?: [\p{L}'-]+)?),\s*)?([^,.?!;:]+)[.!]?$/u.exec(line);
  if (!match) return;
  const body = match[2]!.toLowerCase();
  if (
    /\b(?:and|or|but|then|now|you|please|unless|if|promis\w*|swear|vow|agreed?|will|shall|won't|i'll|we'll|pledge|accept|pay|in exchange|whisper|privately|secretly|instead|actually|before|after|so|must|tell|attack|open|give|take)\b/.test(
      body,
    )
  )
    return;
  const detail = body.replace(
    /^(?:my (?:family|parents|father|mother|sister|brother) (?:runs?|owns?|works? (?:in|at)|thinks? we should|was|were)|i (?:grew up (?:near|in|by|on|at)|was born (?:near|in|by|on|at)|come from|used to (?:live|work) (?:near|in|by|on|at|as)|always carry|don't have|do not have|once (?:rescued|saved|helped)|prefer to avoid|want to leave (?:them|everyone|him|her) a way)|i(?:'m| am) (?:more )?(?:worried|nervous|afraid|concerned) (?:about|of)|i (?:don't|do not) think every) /,
    '',
  );
  if (detail === body || !/^[\p{L}'-]+(?: [\p{L}'-]+){0,8}$/u.test(detail)) return;
  return { address: match[1]?.toLowerCase() };
}

/** Ask for the player's own words, not for a fact about the world. */
export function personalRecallQuestion(text: string) {
  const line = text.trim().toLowerCase();
  return /^(?:where did i tell you i (?:grew up|was born|come from)|what did i tell you about (?:my(?:self| (?:family|parents|brother|sister|childhood|past|father|mother|background|plans?))|where i (?:grew up|come from|was born)))\??$/.test(
    line,
  );
}
