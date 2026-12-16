import { CreatureTemplateSchema } from '@btb/content';
import { describe, expect, it } from 'vitest';
import warden from '../../../content/creatures/crypt-warden.json';
import bones from '../../../content/creatures/restless-bones.json';
import adventurer from '../../../content/creatures/test-adventurer.json';
import { characterSheet } from '../src/view-models/character';

/**
 * Regression for C1a (the shared character derivation): the desktop character card. The snapshot
 * was recorded on main before the arithmetic moved to `rules/src/statistics.ts`.
 */
describe('desktop character card (C1a regression, recorded before the refactor)', () => {
  for (const data of [adventurer, warden, bones]) {
    it(`shows the same numbers for ${data.id}`, () => {
      const template = CreatureTemplateSchema.parse(data);
      expect(characterSheet(data.id, template)).toMatchSnapshot();
    });
  }
});
