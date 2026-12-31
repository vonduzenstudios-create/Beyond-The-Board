import { z } from 'zod';

/** SRD 5.2.1 pp. 17–18. A stable character remains at zero HP until healed.
 * The table confirms fictional time, as for rests. The session supplies all dice. */
export const SurvivalSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('dying'),
    successes: z.number().int().min(0).max(2),
    failures: z.number().int().min(0).max(2),
  }),
  z.strictObject({ status: z.literal('stable'), hours: z.number().int().min(1).max(4) }),
  z.strictObject({ status: z.literal('dead') }),
]);
export type Survival = z.infer<typeof SurvivalSchema>;
export const DYING = { status: 'dying', successes: 0, failures: 0 } as const;

export function deathSave(
  current: Extract<Survival, { status: 'dying' }>,
  face: number,
  total: number,
  recoveryHours: () => number,
): Survival | 'recover' {
  if (face === 20) return 'recover';
  if (face === 1) return fail(current, 2);
  if (total < 10) return fail(current, 1);
  return current.successes === 2
    ? { status: 'stable', hours: recoveryHours() }
    : { ...current, successes: current.successes + 1 };
}

function fail(current: Extract<Survival, { status: 'dying' }>, count: number): Survival {
  const failures = current.failures + count;
  return failures >= 3 ? { status: 'dead' } : { ...current, failures };
}

export function damageAtZero(
  current: Survival | undefined,
  hpBefore: number,
  maximum: number,
  amount: number,
  critical: boolean,
  absorbed = 0,
): Survival | undefined {
  // Taking damage while at zero still counts, even if temporary HP absorb it.
  // Only the overflow towards real HP can cause instant death.
  const loss = Math.max(0, amount - absorbed);
  if (amount <= 0 || current?.status === 'dead' || loss < hpBefore) return current;
  if (loss - hpBefore >= maximum) return { status: 'dead' };
  if (hpBefore > 0) return DYING;
  return fail(current?.status === 'dying' ? current : DYING, critical ? 2 : 1);
}
