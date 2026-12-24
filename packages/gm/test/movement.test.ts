import { expect, it } from 'vitest';
import { movementOptions } from '../src/context';

it('distinguishes Speed zero from exhausted movement without generating a GM answer', () => {
  const spent = { speedFeet: 30, movementLeftFeet: 0, actionUsed: false, cunningAction: true };
  expect(movementOptions({ ...spent, speedFeet: 0 })).toMatchObject({
    availableDash: null,
    canMoveNow: false,
  });
  expect(movementOptions(spent)).toMatchObject({ availableDash: 'Dash', canMoveNow: false });
  expect(movementOptions({ ...spent, actionUsed: true }).availableDash).toBe('Bonus Dash');
  expect(movementOptions({ ...spent, actionUsed: true, bonusUsed: true }).availableDash).toBeNull();
  expect(movementOptions({ ...spent, movementLeftFeet: 10 }).canMoveNow).toBe(true);
});
