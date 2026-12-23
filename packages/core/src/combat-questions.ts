/** Plain questions to the referee during a fight. Keep declarations and speech to
 * a named listener on the usual paths. This never selects a target or an action. */
export function isCombatQuestion(text: string): boolean {
  const question = text
    .trim()
    .toLowerCase()
    .replace(/^(?:gm|dm|game master)[,\s:]+/, '');
  if (
    /\b(?:you|your|yours)\b/.test(question) &&
    !/^(?:gm|dm|game master)[,\s:]+/i.test(text.trim())
  )
    return false;
  if (
    !/^(?:can|may|could|would|should|does|do|did|is|are|why|when|which|how|what|whose|have|will|explain|remind me)\b/.test(
      question,
    )
  )
    return false;
  return (
    /^what (?:can|could|should) (?:i|we) do\b/.test(question) ||
    /^how far can (?:i|we) go\b/.test(question) ||
    /\b(?:attacks?|move|movement|dash|actions?|turn|round|initiative|reach|ranged?|shoot|feet|combat|retreat|dodge|disengage|reactions?|critical hits?|ready an?|bloodied|disadvantage|advantage|damage|armou?r class|natural (?:1|20)|provoke)\b/.test(
      question,
    )
  );
}
