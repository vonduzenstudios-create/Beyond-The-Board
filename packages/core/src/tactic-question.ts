/**
 * A single hypothetical about a nonviolent tactic, after removing any
 * addressee. A separate request, offer, or declaration needs adjudication.
 * This classifies the question only. It never decides whether a plan works.
 */
export function isTacticQuestion(text: string): boolean {
  const line = text.toLowerCase().replaceAll('’', "'").trim().replace(/\s+/g, ' ');
  if (
    !/^[^.!?;:]+\?$/.test(line) ||
    /\b(?:you|your|and|then|also|pay|paid|fee|reward|wages?|offer me|terms|deal|price|promise|accept|whisper|privately|tell|show|give me|now)\b/.test(
      line,
    )
  )
    return false;
  if (
    !/\b(?:instead of|rather than|without) (?:hurting|harming|fighting|killing|a fight|bloodshed|violence)\b/.test(
      line,
    )
  )
    return false;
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
