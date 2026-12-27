/**
 * Recognize only a complete self-introduction. A statement of peaceful
 * intent may follow. No extra audience, request or action is inferred.
 * Keep the player's text intact in the conversation record.
 */
export function spokenIntroduction(text: string) {
  const [first, next, ...rest] = text.trim().split(/(?<=[.!?])\s+/);
  if (!first || rest.length || (next && !peacefulPreference(next))) return;
  const match =
    /^(?:((?!actually,)[\p{L}'’-]+(?: [\p{L}'’-]+)?),\s*)?(?:actually,?\s+)?(?:(?:please )?call me|my name(?: is|['’]s)|i go by) ([\p{L}'’-]+(?: [\p{L}'’-]+){0,2}?)(?: instead)?[.!]?$/iu.exec(
      first,
    );
  const name = match?.[2];
  if (!name || /\b(?:not|no|never|neither|nor|and|but|or|then|instead)\b|n['’]t\b/i.test(name))
    return;
  return { address: match?.[1], name };
}

/** An explicit addressee must agree with the listener's visible identity. */
export function introductionFor(text: string, listenerName?: string) {
  const introduction = spokenIntroduction(text);
  if (!introduction?.address) return introduction;
  const listener = listenerName?.toLowerCase().trim();
  const address = introduction.address.toLowerCase();
  if (listener && (address === listener || address === listener.split(/\s+/)[0]))
    return introduction;
  return undefined;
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
  // A standalone account of a past habit is addressed speech. Reject
  // additional clauses so it cannot hide a current action or request.
  const history =
    /^(?:(?:i|we)|my [\p{L}'-]+ and i) used to ([\p{L}'-]+(?: [\p{L}'-]+){1,14})$/u.exec(body)?.[1];
  const refusal =
    /^(?:i|we) (?:will not|won't|refuse to) (?:harm|hurt|poison|kill|fight|attack) (?:the )?[\p{L}'-]+$/u.test(
      body,
    );
  if (
    refusal ||
    (history &&
      !/\b(?:i|we|you|or|and|but|after|now|next|then|so|while|if|please|promise\w*|pledge|agree|swear|will|shall|won't|whisper|privately|secretly|pay|open|attack|cast|take|give|unlock|tell|show|bring|search)\b/.test(
        history,
      ))
  )
    return { address: match[1]?.toLowerCase() };

  if (
    /\b(?:and|or|but|then|now|you|please|unless|if|promis\w*|swear|vow|agreed?|will|shall|won't|i'll|we'll|pledge|accept|pay|in exchange|whisper|privately|secretly|instead|actually|before|after|so|must|tell|attack|open|give|take)\b/.test(
      body,
    )
  )
    return;
  // Only a short noun phrase may follow these openings. An
  // unpunctuated second clause can be a request or a commitment.
  const detail = body.replace(
    /^(?:my (?:family|parents|father|mother|sister|brother) (?:runs?|owns?|works? (?:in|at)|was|were)|i (?:grew up (?:near|in|by|on|at)|was born (?:near|in|by|on|at)|come from|used to (?:live|work) (?:near|in|by|on|at|as)|always carry|don't have|do not have|once (?:rescued|saved|helped)|prefer to avoid)|i(?:'m| am) (?:more )?(?:worried|nervous|afraid|concerned) (?:about|of)) /,
    '',
  );
  if (detail !== body) {
    if (
      /\b(?:i|we|me|us|yours?|them|can|may|should|could|would|lend|help|pass|let|borrow|follow|bring|unlock|show)\b/.test(
        detail,
      )
    )
      return;
    const noun = body.startsWith('i always carry ')
      ? detail.replace(/^(?:a (?:bit|piece|pinch) of )/, '').replace(/ for (?:good )?luck$/, '')
      : detail;
    if (!/^(?:(?:a|an|the|my|our|some|any) )?[\p{L}'-]+(?: [\p{L}'-]+)?$/u.test(noun)) return;
  } else if (
    !/^my (?:family|parents|father|mother|sister|brother) thinks? we should (?:wait|stay|leave|go)$/.test(
      body,
    ) &&
    !/^i want to leave (?:them|everyone|him|her) a way out$/.test(body) &&
    !/^i (?:don't|do not) think every [\p{L}'-]+(?: (?:down |up )?(?:there|here))? is (?:a threat|dangerous|hostile)$/u.test(
      body,
    )
  )
    return;
  return { address: match[1]?.toLowerCase() };
}

/** A personal question selects earlier statements by topic. All patterns
 * are fixed. Callers must retain later corrections even if off topic. */
export function personalRecallQuestion(text: string): RegExp | undefined {
  const line = text.trim().toLowerCase().replace(/\?$/, '');
  if (
    /^(?:(?:do you remember|did i (?:ever )?tell you) where i (?:work|worked|used to work)|where did i (?:tell you i )?(?:work|used to work)|what did i tell you about my (?:work|job))$/.test(
      line,
    )
  )
    return /\b(?:work|worked|working|job|employed)\b/i;
  if (/^what did i tell you about (?:myself|my (?:past|background|plans?))$/.test(line)) return /./;
  if (/^what did i tell you about my (?:family|parents|brother|sister|father|mother)$/.test(line))
    return /\b(?:family|parents?|brother|sister|father|mother|dad|mum|mom)\b/i;
  if (
    /^(?:(?:what did i tell you about where i|where did i tell you i) (?:grew up|was born|come from)|what did i tell you about my childhood)$/.test(
      line,
    )
  )
    return /\b(?:grew up|was born|come from|childhood|raised)\b/i;
  return;
}

/** Prioritize possible amendments as evidence. Only the speaker can
 * interpret what was changed. A new form of address alone changes no gift. */
export function possibleRetraction(line: string): boolean {
  if (spokenIntroduction(line)) return false;
  return /\b(?:take (?:that|it|(?:my|the|that) (?:promise|offer|pledge|deal)) back|withdraw\w*|retract\w*|cancel\w*|revok\w*|rescind\w*|forget|never ?mind|scratch that|no longer|changed? (?:my|our) minds?|actually|correction|instead|i meant|i can['’]t|i cannot|i (?:won['’]t|will not) (?:bring|do|give|pay|keep|help))\b/i.test(
    line,
  );
}

/** Change the suggested audience only. The adjudicator still decides
 * what, if anything, a retraction can change. Never match taking an item. */
export function spokenRetraction(text: string) {
  const match =
    /^(?:([\p{L}'’-]+(?: [\p{L}'’-]+)?),\s*)?(?:i|we) (?:take that back|(?:withdraw|retract) (?:my|our|that) (?:promise|pledge|statement))[.!]?$/iu.exec(
      text.trim(),
    );
  return match ? { address: match[1]?.toLowerCase() } : undefined;
}

/** These refer to the preceding remark, unlike a named promise or gift. */
export function withdrawsPrevious(line: string): boolean {
  return /^(?:[\p{L}'’-]+(?: [\p{L}'’-]+)?,\s*)?(?:(?:i|we) (?:take (?:that|it) back|(?:withdraw|retract) (?:my|our|that) statement)|scratch that|forget (?:that|what i (?:just )?said)|never ?mind)[.!]?$/iu.test(
    line.trim(),
  );
}

/** Complete farewells can name the listener before or after the greeting.
 * A separate action, another addressee or an exit takes the usual route. */
export function spokenFarewell(text: string) {
  const line = text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^that settles it[.!] /, '')
    .replace(/[.!]+$/, '');
  const parts = line.split(/,\s*/);
  if (parts.length > 2) return;
  const goodbye = /^(?:good ?night|good ?bye|farewell|bye|see you later)$/;
  const [first, second] = parts;
  if (!first) return;
  const name = goodbye.test(first) ? second : second && goodbye.test(second) ? first : undefined;
  if (parts.length === 1 && goodbye.test(first)) return { address: undefined };
  return name && /^[\p{L}'’-]+(?: [\p{L}'’-]+)?$/u.test(name) ? { address: name } : undefined;
}
