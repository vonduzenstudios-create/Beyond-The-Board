import type { OfferView } from '@btb/protocol';
import { expect, it } from 'vitest';
import { publicPrices } from '../src/narration';
import { quotesMatch, fillPrices } from '../src/orchestrator';

const fee: OfferView = {
  actorId: 'hero',
  npcId: 'warden',
  label: 'Repairs',
  terms: 'Mend a wheel.',
  unit: 'gp',
  kind: 'reward',
  scope: 'party',
  status: 'accepted',
  amountCp: 1000,
  canHaggle: false,
  canSettle: true,
};
const bonus: OfferView = {
  ...fee,
  label: 'Delivery',
  terms: 'Bring it home.',
  unit: 'sp',
  amountCp: 50,
};

it('projects prices and totals from units, with no server keys or actor ids', () => {
  const prices = publicPrices([fee, bonus]);
  expect(prices.amounts[0]).not.toHaveProperty('actorId');
  expect(prices.amounts[0]).not.toHaveProperty('npcId');
  expect(prices.amounts.map((q) => q.price)).toEqual(['10 GP', '5 SP']);
  expect(prices.combined).toBe('105 SP');
  expect(fillPrices(prices, '[PRICE_1] + [PRICE_2] = [TOTAL]')).toBe('10 GP + 5 SP = 105 SP');
  expect(quotesMatch(prices, fillPrices(prices, '[PRICE_1] + [PRICE_3]'))).toBe(false);
  for (const patch of [{ scope: 'character' }, { kind: 'goods' }, { status: 'settled' }] as const)
    expect(publicPrices([fee, { ...bonus, ...patch }]).combined).toBeUndefined();
});

it('checks every amount before releasing a complete quote', () => {
  const prices = publicPrices([fee]);
  expect(quotesMatch(prices, '10 GP')).toBe(true);
  for (const input of [
    '',
    '10 SP',
    '10 GP or 11 GP',
    '110 GP',
    'ten GP',
    '-10 GP',
    '10 GP or ten gold',
    'settled for 10 GP',
  ])
    expect(quotesMatch(prices, input), input).toBe(false);
});
