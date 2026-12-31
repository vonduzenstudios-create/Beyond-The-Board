import { expect, it, vi } from 'vitest';
import { deathSave, damageAtZero, DYING, SurvivalSchema } from '../src';

it('tracks separate successes and failures and rolls recovery only once stable', () => {
  const hours = vi.fn(() => 3);
  expect(deathSave(DYING, 10, 10, hours)).toEqual({ ...DYING, successes: 1 });
  expect(deathSave({ ...DYING, successes: 1 }, 9, 9, hours)).toEqual({
    ...DYING,
    successes: 1,
    failures: 1,
  });
  expect(deathSave({ ...DYING, failures: 2 }, 9, 9, hours)).toEqual({ status: 'dead' });
  expect(deathSave({ ...DYING, failures: 1 }, 1, 12, hours)).toEqual({ status: 'dead' });
  expect(deathSave({ ...DYING, failures: 2 }, 20, 9, hours)).toBe('recover');
  expect(hours).not.toHaveBeenCalled();
  expect(deathSave({ ...DYING, successes: 2, failures: 2 }, 8, 10, hours)).toEqual({
    status: 'stable',
    hours: 3,
  });
  expect(hours).toHaveBeenCalledOnce();
  expect(SurvivalSchema.safeParse({ ...DYING, failures: 3 }).success).toBe(false);
  expect(SurvivalSchema.safeParse({ status: 'stable', hours: 5 }).success).toBe(false);
});

it('handles knockdown, massive damage, critical hits and losing stability', () => {
  const stable = { status: 'stable', hours: 1 } as const;
  expect(damageAtZero(undefined, 5, 10, 5, true)).toEqual(DYING);
  expect(damageAtZero(undefined, 5, 10, 14, false)).toEqual(DYING);
  expect(damageAtZero(undefined, 5, 10, 15, false)).toEqual({ status: 'dead' });
  expect(damageAtZero(stable, 0, 10, 0, true)).toEqual(stable);
  expect(damageAtZero(stable, 0, 10, 1, true)).toEqual({ ...DYING, failures: 2 });
  expect(damageAtZero({ ...DYING, failures: 2 }, 0, 10, 1, false)).toEqual({ status: 'dead' });
  expect(damageAtZero(stable, 0, 10, 10, false)).toEqual({ status: 'dead' });
  expect(damageAtZero(stable, 0, 10, 10, false, 10)).toEqual({ ...DYING, failures: 1 });
  expect(damageAtZero(undefined, 5, 10, 15, false, 2)).toEqual(DYING);
  expect(damageAtZero(undefined, 5, 10, 7, false, 3)).toBeUndefined();
});
