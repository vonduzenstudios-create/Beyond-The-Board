import { expect, it } from 'vitest';
import { priceDirection } from '../../src/gm/payment';

it('keeps a refusal or hypothetical subordinate to the actual payment state', () => {
  const open = { status: 'open', canHaggle: false } as const;
  expect(priceDirection(open, 'Do I owe you 8 SP?')).toContain('nothing is owed');
  expect(priceDirection({ ...open, status: 'firm' }, 'I decline delivery.')).toContain('refusal');
  expect(priceDirection(open, 'If I accept delivery?')).toContain('conditionally');
  expect(priceDirection({ ...open, status: 'accepted' }, 'I decline delivery.')).toContain(
    'still due',
  );
  expect(priceDirection({ ...open, status: 'settled' }, 'Pay me again.')).toContain('closed');
});
