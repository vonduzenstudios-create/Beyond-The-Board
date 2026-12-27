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
  const prices = publicPrices([fee, bonus], undefined, 'What is the total?');
  expect(publicPrices([fee, bonus]).combined).toBeUndefined();
  expect(quotesMatch(prices, '10 GP and 5 SP')).toBe(false);
  expect(quotesMatch(prices, 'Repairs pay 105 SP')).toBe(false);
  expect(quotesMatch(prices, fillPrices(prices, 'Repairs pay [TOTAL]'))).toBe(false);
  expect(prices.amounts[0]).not.toHaveProperty('actorId');
  expect(prices.amounts[0]).not.toHaveProperty('npcId');
  expect(prices.amounts.map((q) => q.price)).toEqual(['10 GP', '5 SP']);
  expect(prices.combined).toBe('105 SP');
  const breakdown = fillPrices(prices, 'Here is the breakdown.');
  expect(breakdown).toContain('Delivery · 5 SP (party reward, accepted)\nTotal · 105 SP');
  expect(quotesMatch(prices, breakdown)).toBe(true);
  expect(quotesMatch(prices, fillPrices(prices, '[PRICE_1] + [PRICE_3]'))).toBe(false);
  for (const patch of [{ scope: 'character' }, { kind: 'goods' }, { status: 'settled' }] as const)
    expect(
      publicPrices([fee, { ...bonus, ...patch }], undefined, 'Total?').combined,
    ).toBeUndefined();
});

it('checks every amount before releasing a complete quote', () => {
  const prices = publicPrices([fee]);
  expect(quotesMatch(prices, '10 GP')).toBe(true);
  expect(quotesMatch(prices, "Whether you're paid today depends on the job. 10 GP.")).toBe(true);
  expect(quotesMatch(prices, "You're paid 10 GP.")).toBe(false);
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
it('distinguishes a price from a current debt', () => {
  const claim = 'You owe me 10 GP';
  for (const status of ['open', 'firm', 'improved', 'settled'] as const) {
    const quote = publicPrices([{ ...fee, status }]);
    expect(quotesMatch(quote, claim)).toBe(false);
    expect(quotesMatch(quote, 'Not a copper. It would cost 10 GP.')).toBe(true);
    expect(quotesMatch(quote, 'You owe nothing. The price would be 10 GP.')).toBe(true);
  }
  expect(quotesMatch(publicPrices([{ ...fee, kind: 'service' }]), claim)).toBe(true);
});
it('cannot transpose labels and amounts between two available rows', () => {
  const rows = publicPrices([fee, { ...bonus, kind: 'goods', label: 'Shield' }]);
  expect(
    quotesMatch(rows, fillPrices(rows, 'Repairs pay [PRICE_2]. Shield costs [PRICE_1].')),
  ).toBe(false);
  expect(quotesMatch(rows, 'Repairs pay 5 SP. Shield costs 10 GP.')).toBe(false);
  const listing = fillPrices(rows, 'Here are my rates.');
  expect(listing).toBe(
    'Here are my rates.\nRepairs · 10 GP (party reward, accepted)\nShield · 5 SP (party cost, accepted)',
  );
  expect(quotesMatch(rows, listing)).toBe(true);
  expect(quotesMatch(rows, fillPrices(rows, 'Long '.repeat(36)))).toBe(false);
  expect(quotesMatch(rows, listing + ' or 2 GP')).toBe(false);
});
