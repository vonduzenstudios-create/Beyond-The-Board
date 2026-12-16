/**
 * Rough token estimate: about four characters per token. Deterministic, for reports, budgets and
 * the mock; never used to reserve spend (see `maxTokensOf`).
 */
export function estimateTokens(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(text.length / 4);
}
