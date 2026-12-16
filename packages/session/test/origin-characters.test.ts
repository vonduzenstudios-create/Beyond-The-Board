import { loadContent } from '@btb/content';
import { criminalRogueData, originFiles, rawContent } from '@btb/content/testing';
import { CheckSpecSchema } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createInitialState, createWorld } from '../src';
import { checkAdvantage, checkModifiers } from '../src/adjudication/resolution';

/**
 * C3a: a character built from origins reaches check resolution with its final ability scores and
 * its sourced proficiencies, through the shared derivation (ADR 0028, ADR 0031).
 */
describe('characters built from origins in check resolution', () => {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    ...originFiles(),
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json' ? { ...file, data: criminalRogueData('hero') } : file,
    ),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed: 1,
    players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
  });
  const check = (ability: string, skill?: string, tool?: string) =>
    CheckSpecSchema.parse({
      ability,
      ...(skill ? { skill } : {}),
      ...(tool ? { tool } : {}),
      dc: 12,
      successText: 'Yes.',
      failureText: 'No.',
      permitted: [],
      outcomes: { success: [], failure: [] },
    });

  it('uses the increased Dexterity and the background skill, once each', () => {
    const hero = state.creatures['hero-1']!;
    // Dexterity 15 + 1 (Criminal) = 16: +3. Stealth from the background: +3 at level 5.
    expect(checkModifiers(world, hero, check('dexterity', 'stealth'))).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Proficiency (Stealth)', provenance: 'srd-5.2.1' },
    ]);
    // Intelligence 14 + 1 = 15: +2; no Investigation proficiency.
    expect(checkModifiers(world, hero, check('intelligence', 'investigation'))).toEqual([
      { value: 2, label: 'Intelligence', provenance: 'srd-5.2.1' },
    ]);
  });

  it('applies tool and skill Advantage from sourced proficiencies', () => {
    const hero = state.creatures['hero-1']!;
    // Only the actor and participants are read.
    const record = { actorId: 'hero-1', participants: [] } as unknown as Parameters<
      typeof checkAdvantage
    >[2];
    const spec = check('dexterity', 'sleight-of-hand', 'thieves-tools');
    expect(checkModifiers(world, hero, spec)).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: "Proficiency (Thieves' Tools)", provenance: 'srd-5.2.1' },
    ]);
    expect(checkAdvantage(world, state, record, spec).edges).toEqual([
      { effect: 'advantage', label: 'Tool and skill proficiency', provenance: 'srd-5.2.1' },
    ]);
  });
});
