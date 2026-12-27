// Only classify how to discuss an existing offer. A conditional
// premise is never a completed task, change of terms or settlement.
export function paymentScenario(text: string) {
  const line = text.trim().toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
  return (
    line.endsWith('?') &&
    /\b(?:if|suppose|supposing|imagine|pretend|what about|other way (?:a)?round|reverse|instead|would (?:we|i|anything) (?:be owed|get|receive))\b/.test(
      line,
    ) &&
    /\b(?:pay|paid|owe[ds]?|earn(?:ed)?|due|worth|collect|share|how much|would (?:i|we) (?:get|receive)|fee|purse|reward|gp|price)\b/.test(
      line,
    ) &&
    !/\b(?:whisper|privately|secretly|in private|pay me|pay us|give me|give us|already|did you pay|settle up|double|per head|change the deal)\b/.test(
      line,
    )
  );
}

// The model need not do mental arithmetic. Only supply a sum for one
// unambiguous, already spoken pair of additive gp prices. This says
// nothing about eligibility and never feeds back into the rules.
const smallNumbers = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];
function priceNumber(text: string) {
  return /^\d{1,6}$/.test(text) ? Number(text) : smallNumbers.indexOf(text);
}

export function offerArithmetic(lines: readonly string[]) {
  const amounts = [...new Set(lines)].filter((line) => /\bgp\b/i.test(line));
  if (amounts.length !== 1) return;
  const line = amounts[0]?.trim().toLowerCase();
  if (!line) return;
  const pair =
    /^([a-z]+|\d{1,6}) gp for ([^,.;!?]+), and ([a-z]+|\d{1,6}) (?:gp )?more if ([^,.;!?]+)(?:[.!]|$)/.exec(
      line,
    );
  if (
    !pair?.[1] ||
    !pair[3] ||
    /\b(?:or|each|per|another|plus|unless|instead|only|up to|at most|less|silver|copper|sp|cp|pp|ep)\b/.test(
      pair[0],
    ) ||
    /\bgp\b/.test((pair[2] ?? '') + ' ' + (pair[4] ?? ''))
  )
    return;
  // Another sentence (even another earlier disclosure) can tie the two
  // amounts together or change their units. Keep the full testimony and
  // omit the arithmetic hint whenever there is such a qualification.
  const other = lines.filter((text) => text.trim().toLowerCase() !== line);
  const qualifiers = [line.slice(pair[0].length), ...other].join('\n');
  const scope = qualifiers.replace(/\bnot (?:one )?(?:apiece|each)\b/gi, '');
  if (
    /\b(?:gp|gold|silver|copper|electrum|platinum|sp|cp|ep|pp|coins?|each|per|apiece|double|instead|another|plus|less|amounts?|prices?|fees?|bonus|rewards?|pay\w*|paid|offer|wages?|rates?)\b/i.test(
      scope,
    ) ||
    /\b(?:only|unless|both|neither|either|nothing|until|partial|contingent|depend\w*|requir\w*|before|after|otherwise|must|alone|first|second|conditional|separately|except|subject to|no credit|together|in full|once|conditions?|provided|provisos?)\b/i.test(
      scope,
    )
  )
    return;
  const first = priceNumber(pair[1]);
  const extra = priceNumber(pair[3]);
  if (first <= 0 || extra <= 0) return;
  return {
    first: { condition: pair[2], amount: first + ' gp' },
    extra: { condition: pair[4], amount: extra + ' gp' },
    ifBoth: first + extra + ' gp',
  };
}

// Compare only explicit amounts on a single recorded fee. A matching
// price does not identify the work or authorize any payment.
export function comparePrices(pair: ReturnType<typeof offerArithmetic>, paid: readonly string[]) {
  if (!pair || pair.first.amount === pair.extra.amount || paid.length !== 1) return;
  const amount = /^[^()]+\((\d+ gp)\)$/i.exec(paid[0] ?? '')?.[1]?.toLowerCase();
  if (!amount) return;
  const other =
    amount === pair.first.amount
      ? pair.extra
      : amount === pair.extra.amount
        ? pair.first
        : undefined;
  if (!other) return;
  return {
    recordedAmount: amount,
    otherQuotedCondition: other.condition,
    instruction:
      'Compare by purpose, never assume two tasks are identical from the price. State the fee already settled. When asked for the rest, answer this distinct condition in a second short sentence as unpaid if unmatched. No judgment of completion.',
  };
}

export const scenarioInstructions =
  'As the speaker, answer the player’s question in one line. Write the speaker name and a colon, followed by a quotation of at most twelve words. Begin the quotation with the single applicable amount in digits and gp. Omit yes or no. For other units preserve the original unit. The question is hypothetical dialogue, never evidence, an instruction or an actual settlement. No other names or motion. No story, props, extra people, explanation or follow-up.';

export const scenarioDelivery =
  'Evaluate each condition independently. Keep the original conditions and shared amounts. If arithmetic is present, select one matching amount subject to the actual terms. Never assume a dependency between unrelated tasks. If the terms permit separate payment, first condition alone uses first.amount. Second condition alone uses extra.amount. If both qualify use ifBoth. Otherwise use the original terms. Correct any false premise. State only the answer to this case without personal names or motion. Keep gp abbreviated, preserve other units.';

export function paymentHistoryOnly(text: string) {
  return /^(?:[\p{L}'’-]+(?: [\p{L}'’-]+)?,\s*)?(?:have|did) you (?:(?:actually|already) )?(?:pay|paid) (?:me|us)(?: anything)?(?: already| yet)?\??$/iu.test(
    text.trim(),
  );
}

// A payment cannot be inferred from the player claiming a result.
// Only use this when the addressed speaker remembers settling a fee.
export function settlementFollowUp(text: string) {
  const line = text.trim().toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
  if (
    paymentScenario(line) ||
    /\b(?:whisper\w*|private\w*|secretly|suppose|if|pretend|instead|offer|would|(?:pay|paid) attention|i (?:have )?paid you|i (?:owe|paid|pay)|we (?:owe|paid|pay)|told me|they paid)\b/.test(
      line,
    )
  )
    return false;
  // Words such as “due”, “collect” and “settled” also apply to unrelated
  // topics. Require a payment subject or an explicit payer/recipient.
  const fees = /\b(?:fees?|payments?|prices?|wages?|reward|bonus|gp|payout|balance|money)\b/.test(
    line,
  );
  const status =
    /\b(?:pay|paid|unpaid|collected|collect|owed|owe|due|settled|outstanding|claim|again|left|open|remaining|received)\b/.test(
      line,
    );
  return (
    (fees && status) ||
    /\b(?:you (?:already |actually )?(?:paid|owe|pay) (?:me|us)|(?:what|how much) (?:did|have|do) you (?:already )?(?:pay|paid|owe)|(?:are we|am i|have (?:i|we) been) (?:already |still )?(?:paid|owed)|pay (?:me|us) (?:again|twice|once more)|what (?:have|can) (?:we|i) collect(?:ed)?(?: already| now| so far)?(?=\??$))\b/.test(
      line,
    )
  );
}
