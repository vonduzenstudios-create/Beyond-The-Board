import { loadContent } from '@btb/content';
import { creatureData, rawContent } from '@btb/content/testing';
import { CheckSpecSchema } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createInitialState, createWorld } from '../src';
import { checkModifiers } from '../src/adjudication/resolution';

/**
 * C1b: a template with a character section reaches check resolution through the shared
 * derivation: the proficiency bonus comes from its level and Expertise doubles it.
 */
describe('authored characters in check resolution', () => {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json'
        ? {
            ...file,
            data: creatureData('hero', {
              abilities: {
                strength: 8,
                dexterity: 17,
                constitution: 14,
                intelligence: 13,
                wisdom: 12,
                charisma: 10,
              },
              skillProficiencies: ['stealth', 'persuasion'],
              character: { classes: [{ class: 'rogue', level: 5 }], expertise: ['stealth'] },
            }),
          }
        : file,
    ),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed: 1,
    players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
  });
  const check = (ability: string, skill: string) =>
    CheckSpecSchema.parse({
      ability,
      skill,
      dc: 12,
      successText: 'Yes.',
      failureText: 'No.',
      permitted: [],
      outcomes: { success: [], failure: [] },
    });

  it('uses the level-5 proficiency bonus, doubled by Expertise', () => {
    const hero = state.creatures['hero-1']!;
    expect(checkModifiers(world, hero, check('dexterity', 'stealth'))).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 6, label: 'Expertise (Stealth)', provenance: 'srd-5.2.1' },
    ]);
    expect(checkModifiers(world, hero, check('charisma', 'persuasion'))).toEqual([
      { value: 0, label: 'Charisma', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Proficiency (Persuasion)', provenance: 'srd-5.2.1' },
    ]);
  });
});
