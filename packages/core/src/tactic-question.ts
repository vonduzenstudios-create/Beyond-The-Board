// A conditional cost attached to a preference against harm isn't a price request.
export const potentialLoss =
  /\b(?:even )?if it costs (?:me|us) (?:the|my|our) (?:wages?|reward|pay|fee|money|gold|gp|coins?),? (?=(?:i|we)(?:'d| would) (?:still )?rather not (?:hurt|harm|kill|fight|attack|injure)\b)/;

export function isLocalInspectionQuestion(text: string): boolean {
  const request = text.toLowerCase().replaceAll('’', "'").trim().replace(/\s+/g, ' ');
  // Accept just one local question, optionally preceded by a complete
  // statement of peaceful intent. Never strip another clause or addressee.
  const question = (
    request.search(potentialLoss) === 0 ? request.replace(potentialLoss, '') : request
  ).replace(
    /^(?:i|we)(?:(?:'d| would) (?:still )?rather not| won't| will not| don't want to| do not want to) (?:hurt|harm|kill|fight|attack|injure) (?:anyone|them|him|her|it)[.!]\s+/,
    '',
  );
  return /^what (?:can|could|should) (?:i|we) (?:check|inspect|search|try|look at) (?:(?:right )?here|(?:(?:right )?here )?(?:without (?:going (?:upstairs|downstairs|outside)|leaving(?: this room)?)|before (?:i|we) (?:go (?:upstairs|downstairs|outside)|leave(?: this room)?)))\?$/.test(
    question,
  );
}

/**
 * A single hypothetical about a nonviolent tactic, after removing any
 * addressee. A separate request, offer, or declaration needs adjudication.
 * This classifies the question only. It never decides whether a plan works.
 */
export function isTacticQuestion(text: string): boolean {
  const request = text.toLowerCase().replaceAll('’', "'").trim().replace(/\s+/g, ' ');
  if (isLocalInspectionQuestion(request)) return true;
  // Both phrasings describe one method. Leave offers in exchange
  // for something, commitments and compound questions to adjudication.
  const line = request.replace(
    /^((?:could|can|should) (?:we|i)) avoid a fight and (?:just |simply )?offer (?!to )([\p{L} '-]+)\?$/u,
    'without fighting, $1 offer $2?',
  );
  if (
    /\boffer\b/.test(line) &&
    /\b(?:for|or|but|to|gold|silver|money|gp|coins?|payment|share|worth|exchange|in return)\b/.test(
      line,
    )
  )
    return false;
  if (
    !/^[^.!?;:]+\?$/.test(line) ||
    /\b(?:you|your|and|then|also|pay|paid|fee|reward|wages?|offer me|terms|deal|price|promise|accept|whisper|privately|tell|show|give me|now)\b/.test(
      line,
    )
  )
    return false;
  // A single suggested distraction can contrast with a previous plan.
  // Require a target and a method. No trade, imperative or second action.
  if (
    /^(?:can|could|should|what if) (?:we|i) (?:lure|draw|distract|calm|coax|entice|divert) (?:the )?[\p{L}'-]+(?: (?:away|out|aside|back))? with (?:a little |a |an |some |the |my |our )?[\p{L}'-]+(?: instead)?\?$/u.test(
      line,
    )
  )
    return true;
  if (
    !/\b(?:instead of|rather than|without) (?:hurting|harming|fighting|killing|a fight|bloodshed|violence|anyone getting hurt)\b/.test(
      line,
    )
  )
    return false;
  // A distraction can be the subject of the question. Match just one
  // proposed method, leaving actions, trades and second clauses alone.
  if (
    /^(?:could|can|would|might) (?:a|an|the|some|my|our) (?:[\p{L}'-]+ ){1,5}(?:lure|draw|distract|lead|calm|coax|guide|entice|divert|soothe) (?:them|it|him|her)(?: (?:away|out|aside|outside|back|off|instead))? (?:without|instead of|rather than) (?:hurting|harming|fighting|killing|a fight|bloodshed|violence|anyone getting hurt)(?: (?:them|him|her|it|anyone))?\?$/u.test(
      line,
    )
  )
    return true;
  const proposal = line.replace(/^(?:instead of|rather than|without) [^,]+,\s*/, '');
  if (
    !/^(?:could|should|can|what if|if) (?:i|we) (?:use|try|offer|leave|lure|draw|toss|lay|drop|put|distract|scatter|feed|bait|guide|lead|coax|throw)\b/.test(
      proposal,
    )
  )
    return false;
  if (proposal.startsWith('if '))
    return /^if [^,]+, (?:would|could|will|might) (?:that|it|this) work\?$/.test(proposal);
  return !proposal.includes(',');
}

/**
 * A whole hypothetical exchange after a named listener has been resolved.
 * The conditional and response may be separate sentences. A decision,
 * additional action or new request still needs ordinary adjudication.
 */
export function isBargainQuestion(body: string): boolean {
  const line = body
    .toLowerCase()
    .replaceAll('’', "'")
    .trim()
    .replace(/\s+/g, ' ')
    .replace(
      /\?\s*(?:i(?:'m| am) (?:only|just) asking|this is (?:still )?(?:only )?a question)[.!]?$/,
      '?',
    );
  if (
    /\b(?:then|next|also|now|privately|whisper|i agree to|i accept|i give you my word)\b|(?:,\s*|\b(?:and|but|so) )(?:i|we)\s+(?!keep\b)|\b(?:pay|paid|wages?|fee|reward|price|coins?|gp|gold)\b/.test(
      line,
    )
  )
    return false;
  // Asking for information may require a real disclosure or a check.
  if (
    /\b(?:will|can|would|could|do) you (?:please )?(?:tell|show|explain|describe|remember|know|recall|reveal|say|think|point|teach)\b/.test(
      line,
    )
  )
    return false;
  // Require a question about the other side. No unexamined trailing clauses.
  return /^(?:(?:what )?if|suppose|supposing) [^.!?;:]+(?:[,?.] *| )(?:(?:would|will|could|can) (?:you|that|we)|is that|do you)\b[^.!?;:]*\?$/.test(
    line,
  );
}

/** Strip only the actual addressee. A comma can also separate two actions. */
export function followUpBody(text: string, listener?: string) {
  const normalize = (value: string) =>
    value.toLowerCase().replaceAll('’', "'").trim().replace(/\s+/g, ' ');
  const line = normalize(text);
  if (!listener) return line.replace(/^(?:aldric|gm|game master|dm)[,\s:]+/, '');
  const full = normalize(listener);
  for (const name of [full, full.split(' ')[0]!]) {
    if (line.startsWith(name + ',') || line.startsWith(name + ':'))
      return line.slice(name.length + 1).trim();
  }
  return line;
}

/** One request for the status of a previous agreement. */
export function agreementRecap(text: string, listener?: string) {
  const line = followUpBody(text, listener);
  return /^what (?:have you (?:already )?done(?: so far)?|did you do),? and what (?:do (?:i|we) (?:still )?need to do|(?:is|remains) left(?: to do)?)\?$/i.test(
    line,
  );
}

// An explicit request to witness a demonstration is addressed to the
// observer. A named demonstrator or landmark is part of the request.
// Keep separate acts and multiple addressees on the normal route.
export function witnessRequest(text: string, listener?: string) {
  let body = text.trim().toLowerCase();
  if (body.includes('?')) return false;
  const address = /^([^,.!?:;]+)[,:]\s*(.+)$/.exec(body);
  if (address?.[1] && address[2] && listener) {
    const name = listener.toLowerCase();
    if (address[1] !== name && !name.split(/\s+/).includes(address[1])) return false;
    body = address[2];
  }
  const lines = body
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const demonstration = lines.pop();
  if (
    !demonstration ||
    lines.length > 2 ||
    !lines.every((s) =>
      /^(?:(?:i|we) can (?:prove|show) (?:it|that)|(?:please )?(?:watch|come (?:to|over to) (?:the )?[\p{L}'’-]+(?: [\p{L}'’-]+)? and watch))$/u.test(
        s,
      ),
    )
  )
    return false;
  if (
    /\b(?:i|we|as|then|and|but|also|next|while|before|after|attack|kill|cast|open|unlock|close|take|search|give|drop)\b|[,;:]/.test(
      demonstration.replace(/^(?:i|we) /, ''),
    )
  )
    return false;
  return (
    /^(?:(?:i|we) (?:have|ask) [\p{L}'’-]+(?: [\p{L}'’-]+)? (?:to )?(?:demonstrate|show) |(?:please )?watch [\p{L}'’-]+(?: [\p{L}'’-]+)? (?:demonstrate|show) )(?:[\p{L}'’-]+ ){0,4}[\p{L}'’-]+(?: so you can see for yourself)?$/u.test(
      demonstration,
    ) && /\b(?:watch|observe|see for yourself|show you|prove it)\b/.test(body)
  );
}

/** A single question about a completed action. Never consume another
 * declaration, a proposed trade, or a request to do something. */
export function actionFollowUp(text: string, result?: string, listener?: string) {
  const line = followUpBody(text, listener).replace(
    / again before (?:we|i) (?:go through|enter|leave)\?$/,
    ' again?',
  );
  if (
    !/^[^,.!?;:]+\?$/.test(line) ||
    /\b(?:and|also|then|or|if|before|after|when|promise|should i|could you|pay|offer|price|wage|reward|deal|owe)\b/.test(
      line,
    )
  )
    return false;
  const duration = /^how long (?:will|does|can|should|would) (?:we expect )?the ([\p{L}'-]+)/u.exec(
    line,
  )?.[1];
  const subject =
    duration ??
    /^(?:did (?:i|we)|do (?:i|we) need to) [\p{L}'-]+ the ([\p{L}'-]+)/u.exec(line)?.[1];
  if (
    subject &&
    !(duration && ['effect', 'distraction'].includes(duration)) &&
    result &&
    !result
      .toLowerCase()
      .split(/[^\p{L}'-]+/u)
      .includes(subject)
  )
    return false;
  return /^(?:how long (?:will|does|can|should|would) (?:we expect )?(?:it|that|this|the [\p{L}'-]+) (?:to )?(?:last|hold|work)|what(?:'s| has) changed|what (?:changed|just happened)|did that work|did (?:i|we) [\p{L}'-]+ the [\p{L}'-]+|do (?:i|we) need to [\p{L}'-]+ (?:that|it|the [\p{L}'-]+) again)\?$/u.test(
    line,
  );
}
