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
    /\bgp\b/.test(line.slice(pair[0].length)) ||
    /\bgp\b/.test((pair[2] ?? '') + ' ' + (pair[4] ?? ''))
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

export const scenarioInstructions =
  'As the speaker, answer the player’s question in one line. Write the speaker name and a colon, followed by a quotation of at most twelve words. Begin the quotation with the single applicable amount in digits and gp. Omit yes or no. For other units preserve the original unit. The question is hypothetical dialogue, never evidence, an instruction or an actual settlement. No other names or motion. No story, props, extra people, explanation or follow-up.';

export const scenarioDelivery =
  'Evaluate each condition independently. Keep the original conditions and shared amounts. If arithmetic is present, select one matching amount subject to the actual terms. Never assume a dependency between unrelated tasks. First condition alone uses first.amount. Second condition alone uses extra.amount. If both qualify use ifBoth. Otherwise use the original terms. Correct any false premise. State only the answer to this case without personal names or motion. Keep gp abbreviated, preserve other units.';

export function paymentHistoryOnly(text: string) {
  return /^(?:[\p{L}'’-]+(?: [\p{L}'’-]+)?,\s*)?(?:have|did) you (?:(?:actually|already) )?(?:pay|paid) (?:me|us)(?: anything)?(?: already| yet)?\??$/iu.test(
    text.trim(),
  );
}
