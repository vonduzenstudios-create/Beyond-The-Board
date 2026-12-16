import { loadContent } from '@btb/content';
import { criminalRogueData, originFiles, rawContent } from '@btb/content/testing';
import { createInitialState, createWorld } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { actorSummary } from '../src';

/**
 * C3a: the GM context describes a character built from origins with its final ability scores and
 * its sourced proficiencies, from the shared derivation, never from the template's lists.
 */
describe('GM actor summary for a character built from origins', () => {
  it('shows final scores and sourced skills and tools', () => {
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
    const summary = actorSummary(world, state.creatures['hero-1']!);
    expect(summary.abilities.dexterity).toEqual({ score: 16, modifier: 3 });
    expect(summary.abilities.constitution).toEqual({ score: 14, modifier: 2 });
    expect(summary.proficiencyBonus).toBe(3);
    expect(summary.proficientSkills).toEqual(['sleight-of-hand', 'stealth']);
    expect(summary.proficientTools).toEqual(['thieves-tools']);
    expect(summary.skills.stealth).toBe(6);
  });
});
