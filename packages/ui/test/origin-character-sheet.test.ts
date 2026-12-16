import { CreatureTemplateSchema, loadContent } from '@btb/content';
import { criminalRogueData, originFiles } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { characterSheet } from '../src/view-models/character';

/** C3a: the desktop card shows a built character's final scores and sourced skills. */
describe('desktop character card for a character built from origins', () => {
  it('shows final scores and background skills', () => {
    const result = loadContent({
      gameMasters: [],
      comparisonScenarios: [],
      adventures: [],
      creatures: [{ path: 'creatures/rogue.json', data: criminalRogueData('rogue') }],
      ...originFiles(),
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const template = result.bundle.creatures.get('rogue')!;
    const sheet = characterSheet('rogue-1', template, result.bundle);
    expect(sheet.abilities.find((a) => a.ability === 'dexterity')).toMatchObject({
      score: 16,
      modifier: 3,
    });
    expect(sheet.skills.filter((s) => s.proficient).map((s) => s.skill)).toEqual([
      'sleight-of-hand',
      'stealth',
    ]);
    expect(() =>
      characterSheet('rogue-1', CreatureTemplateSchema.parse(criminalRogueData())),
    ).toThrow();
  });
});
