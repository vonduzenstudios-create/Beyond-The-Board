import type { DieSides } from '@btb/rules';

export const FLOOR_LIMIT = 4;
export const GLASS_LIMIT = 8;

export function physicalDice(slots: readonly DieSides[]): number {
  return slots.reduce((count, sides) => count + (sides === 100 ? 2 : 1), 0);
}

/** Keep a group together. Larger pools still have both normal ways to roll. */
export function fitsGlass(slots: readonly DieSides[]): boolean {
  return slots.length > 0 && physicalDice(slots) <= GLASS_LIMIT;
}

/** Same count for the button, floor preview and fallback. No obstacle details. */
export function throwOffer(
  slots: readonly DieSides[],
  ready: boolean,
  floor: boolean,
  clearCount: number,
): { available: boolean; hint?: string } {
  if (!ready || !slots.length) return { available: false };
  const count = physicalDice(slots);
  if (count > GLASS_LIMIT)
    return {
      available: false,
      hint: `This roll needs ${count} dice. The table fits ${GLASS_LIMIT}. Roll instantly or enter your own dice.`,
    };
  if (!floor) return { available: true };
  if (count > FLOOR_LIMIT)
    return {
      available: false,
      hint: `This roll needs ${count} dice. The floor fits ${FLOOR_LIMIT}. Press F to throw on the table.`,
    };
  if (clearCount !== count)
    return {
      available: false,
      hint: 'Face clear floor to throw here, or press F to return to the table.',
    };
  return { available: true };
}
