import { expect, it } from 'vitest';
import { armorChangeCost, ItemRefSchema, itemKey } from '../src';

it('separates equipment stacks from keys and portable adventure objects', () => {
  const id = 'satchel';
  expect(
    new Set([
      itemKey({ kind: 'key', objectId: id }),
      itemKey({ kind: 'object', objectId: id }),
      itemKey(ItemRefSchema.parse({ kind: 'item', instanceId: id })),
    ]).size,
  ).toBe(3);
  expect(ItemRefSchema.safeParse({ kind: 'item', instanceId: '' }).success).toBe(false);
});

it('shows the action or elapsed time for each direction of an equipment change', () => {
  expect(
    (['light', 'medium', 'heavy', 'shield'] as const).map((k) => [
      armorChangeCost(k, true),
      armorChangeCost(k, false),
    ]),
  ).toEqual([
    ['1 min', '1 min'],
    ['5 min', '1 min'],
    ['10 min', '5 min'],
    ['Utilize action', 'Utilize action'],
  ]);
});
