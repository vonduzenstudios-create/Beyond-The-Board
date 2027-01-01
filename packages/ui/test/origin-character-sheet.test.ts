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

  it('weighs remaining flasks once and preserves the original pack and loose stack', () => {
    const holy = {
      schemaVersion: 1,
      id: 'holy-water',
      name: 'Holy Water',
      kind: 'gear',
      provenance: 'homebrew',
      weightLb: 1,
      costCp: 2500,
    };
    const pack = {
      ...holy,
      id: 'supply-pack',
      name: 'Supply pack',
      kind: 'pack',
      contents: [{ item: 'holy-water', quantity: 1 }],
    };
    const incense = { ...holy, id: 'incense', name: 'Incense', weightLb: 0, costCp: 1000 };
    const data = criminalRogueData('carer', { equipment: [{ item: pack.id }, { item: holy.id }] });
    const result = loadContent({
      gameMasters: [],
      comparisonScenarios: [],
      adventures: [],
      creatures: [{ path: 'creatures/carer.json', data }],
      items: [holy, pack, incense].map((item) => ({
        path: 'items/' + item.id + '.json',
        data: item,
      })),
      ...originFiles(),
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join(' '));
    const actor = result.bundle.creatures.get('carer')!;
    expect(characterSheet('hero', actor, result.bundle).details?.load?.carriedLb).toBe(2);
    const read = (remaining: number) =>
      characterSheet('hero', actor, result.bundle, {
        spentAmmo: [0, 0],
        spellSupplies: [
          { item: 'holy-water', index: 0, remaining: 0 },
          { item: 'holy-water', index: 1, remaining },
          { item: 'incense', remaining: 1 },
        ],
      }).details!;
    expect(read(1).equipment).toMatchObject([
      {
        name: 'Supply pack',
        contents: 'In pack · Holy Water × 0',
        packed: [{ name: 'Holy Water', quantity: 0 }],
      },
      { name: 'Holy Water', remaining: 1 },
      { name: 'Incense', remaining: 1 },
    ]);
    expect(read(1).load?.carriedLb).toBe(1);
    expect(read(0).load?.carriedLb).toBe(0);
    expect(read(0).equipment[1]?.remaining).toBe(0);
    expect(characterSheet('hero', actor, result.bundle).details?.load?.carriedLb).toBe(2);
  });
  it('lists actual contents of stacked packs without adding loose gear or weight (#432)', () => {
    const rope = {
      schemaVersion: 1,
      id: 'rope',
      name: 'Rope',
      kind: 'gear',
      provenance: 'homebrew',
      weightLb: 2,
      costCp: 10,
    };
    const pack = {
      ...rope,
      id: 'rope-pack',
      name: 'Rope pack',
      kind: 'pack',
      weightLb: 6,
      costCp: 30,
      contents: [{ item: 'rope', quantity: 3 }],
    };
    const data = criminalRogueData('carrier', { equipment: [{ item: pack.id, quantity: 2 }] });
    const result = loadContent({
      gameMasters: [],
      comparisonScenarios: [],
      adventures: [],
      creatures: [{ path: 'creatures/carrier.json', data }],
      items: [rope, pack].map((item) => ({ path: 'items/' + item.id + '.json', data: item })),
      ...originFiles(),
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join(' '));
    const details = characterSheet(
      'hero',
      result.bundle.creatures.get('carrier')!,
      result.bundle,
    ).details!;
    expect(details.equipment).toEqual([
      { name: 'Rope pack', quantity: 2, equipped: false, packed: [{ name: 'Rope', quantity: 6 }] },
    ]);
    expect(details.load?.carriedLb).toBe(12);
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
