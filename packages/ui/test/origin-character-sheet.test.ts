import { CreatureTemplateSchema, loadContent } from '@btb/content';
import { criminalRogueData, originFiles } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { characterSheet } from '../src/view-models/character';

/** C3a: the desktop card shows a built character's final scores and sourced skills. */
describe('desktop character card for a character built from origins', () => {
  it('shares live piece counts and weight between Gear and the character sheet', () => {
    const arrows = {
      schemaVersion: 1,
      id: 'arrows',
      name: 'Arrows',
      kind: 'ammunition',
      provenance: 'homebrew',
      weightLb: 1,
      costCp: 100,
      ammunition: { type: 'arrow', count: 20 },
    };
    const data = criminalRogueData('archer', { equipment: [{ item: 'arrows' }], coins: { gp: 5 } });
    const result = loadContent({
      gameMasters: [],
      comparisonScenarios: [],
      adventures: [],
      creatures: [{ path: 'creatures/archer.json', data }],
      items: [{ path: 'items/arrows.json', data: arrows }],
      ...originFiles(),
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join(' '));
    const template = result.bundle.creatures.get('archer')!;
    const card = (spent?: number) =>
      characterSheet(
        'hero',
        template,
        result.bundle,
        spent === undefined ? undefined : { spentAmmo: [spent] },
      ).details!;
    expect(card().load?.carriedLb).toBe(1.1);
    expect(card(2)).toMatchObject({
      equipment: [{ remaining: 18 }],
      load: { carriedLb: 1, capacityLb: 180, withinCapacity: true },
    });
    expect(card(1)).toMatchObject({ equipment: [{ remaining: 19 }], load: { carriedLb: 1.05 } });
    expect(card(20)).toMatchObject({ equipment: [{ remaining: 0 }], load: { carriedLb: 0.1 } });
  });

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
