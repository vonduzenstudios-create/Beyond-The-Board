import { join } from 'node:path';
import { characterLoad, loadContent, type ContentBundle } from '@btb/content';
import { readContentFolder } from '@btb/tools/content-files';
import { describe, expect, it } from 'vitest';

/**
 * The real content/ folder's equipment catalog (C2b) against SRD 5.2.1. Lives here because only
 * Node tests may read the folder from disk. The table below is the Adventuring Gear table (p. 95)
 * as the SRD prints it, not derived from the content files; rows whose weight or cost "Varies"
 * (Ammunition, foci, Holy Symbol) and the magic items in it (Potion of Healing, Spell Scrolls) are
 * left out of C2b.
 */
const SRD_GEAR_TABLE = `
Acid 1 lb. 25 GP
Alchemist’s Fire 1 lb. 50 GP
Antitoxin— 50 GP
Backpack 5 lb. 2 GP
Ball Bearings 2 lb. 1 GP
Barrel 70 lb. 2 GP
Basket 2 lb. 4 SP
Bedroll 7 lb. 1 GP
Bell— 1 GP
Blanket 3 lb. 5 SP
Block and Tackle 5 lb. 1 GP
Book 5 lb. 25 GP
Bottle, Glass 2 lb. 2 GP
Bucket 2 lb. 5 CP
Burglar’s Pack 42 lb. 16 GP
Caltrops 2 lb. 1 GP
Candle— 1 CP
Case, Crossbow Bolt 1 lb. 1 GP
Case, Map or Scroll 1 lb. 1 GP
Chain 10 lb. 5 GP
Chest 25 lb. 5 GP
Climber’s Kit 12 lb. 25 GP
Clothes, Fine 6 lb. 15 GP
Clothes, Traveler’s 4 lb. 2 GP
Component Pouch 2 lb. 25 GP
Costume 4 lb. 5 GP
Crowbar 5 lb. 2 GP
Diplomat’s Pack 39 lb. 39 GP
Dungeoneer’s Pack 55 lb. 12 GP
Entertainer’s Pack 58½ lb. 40 GP
Explorer’s Pack 55 lb. 10 GP
Flask 1 lb. 2 CP
Grappling Hook 4 lb. 2 GP
Healer’s Kit 3 lb. 5 GP
Holy Water 1 lb. 25 GP
Hunting Trap 25 lb. 5 GP
Ink— 10 GP
Ink Pen— 2 CP
Jug 4 lb. 2 CP
Ladder 25 lb. 1 SP
Lamp 1 lb. 5 SP
Lantern, Bullseye 2 lb. 10 GP
Lantern, Hooded 2 lb. 5 GP
Lock 1 lb. 10 GP
Magnifying Glass— 100 GP
Manacles 6 lb. 2 GP
Map— 1 GP
Mirror 1/2 lb. 5 GP
Net 3 lb. 1 GP
Oil 1 lb. 1 SP
Paper— 2 SP
Parchment— 1 SP
Perfume— 5 GP
Poison, Basic— 100 GP
Pole 7 lb. 5 CP
Pot, Iron 10 lb. 2 GP
Pouch 1 lb. 5 SP
Priest’s Pack 29 lb. 33 GP
Quiver 1 lb. 1 GP
Ram, Portable 35 lb. 4 GP
Rations 2 lb. 5 SP
Robe 4 lb. 1 GP
Rope 5 lb. 1 GP
Sack 1/2 lb. 1 CP
Scholar’s Pack 22 lb. 40 GP
Shovel 5 lb. 2 GP
Signal Whistle— 5 CP
Spikes, Iron 5 lb. 1 GP
Spyglass 1 lb. 1,000 GP
String— 1 SP
Tent 20 lb. 2 GP
Tinderbox 1 lb. 5 SP
Torch 1 lb. 1 CP
Vial— 1 GP
Waterskin 5 lb. (full) 2 SP
`;

const UNIT = { CP: 1, SP: 10, GP: 100 } as const;

function parseRow(row: string): { name: string; weightLb: number; costCp: number } {
  const match = /^(.+?)(?: (\d+|\d+½|1\/2) lb\.(?: \(full\))?|—) ([\d,]+) (CP|SP|GP)$/.exec(row);
  if (!match) throw new Error(`cannot read "${row}"`);
  const [, name, weight, cost, unit] = match;
  const weightLb =
    weight === undefined ? 0 : weight === '1/2' ? 0.5 : parseFloat(weight.replace('½', '.5'));
  return {
    name: name!,
    weightLb,
    costCp: Number(cost!.replace(',', '')) * UNIT[unit as keyof typeof UNIT],
  };
}

/** The packs' contents as their descriptions list them (pp. 96 to 99). */
const SRD_PACKS: Record<string, Record<string, number>> = {
  'Burglar’s Pack': {
    Backpack: 1,
    'Ball Bearings': 1,
    Bell: 1,
    Candle: 10,
    Crowbar: 1,
    'Lantern, Hooded': 1,
    Oil: 7,
    Rations: 5,
    Rope: 1,
    Tinderbox: 1,
    Waterskin: 1,
  },
  'Diplomat’s Pack': {
    Chest: 1,
    'Clothes, Fine': 1,
    Ink: 1,
    'Ink Pen': 5,
    Lamp: 1,
    'Case, Map or Scroll': 2,
    Oil: 4,
    Paper: 5,
    Parchment: 5,
    Perfume: 1,
    Tinderbox: 1,
  },
  'Dungeoneer’s Pack': {
    Backpack: 1,
    Caltrops: 1,
    Crowbar: 1,
    Oil: 2,
    Rations: 10,
    Rope: 1,
    Tinderbox: 1,
    Torch: 10,
    Waterskin: 1,
  },
  'Entertainer’s Pack': {
    Backpack: 1,
    Bedroll: 1,
    Bell: 1,
    'Lantern, Bullseye': 1,
    Costume: 3,
    Mirror: 1,
    Oil: 8,
    Rations: 9,
    Tinderbox: 1,
    Waterskin: 1,
  },
  'Explorer’s Pack': {
    Backpack: 1,
    Bedroll: 1,
    Oil: 2,
    Rations: 10,
    Rope: 1,
    Tinderbox: 1,
    Torch: 10,
    Waterskin: 1,
  },
  'Priest’s Pack': {
    Backpack: 1,
    Blanket: 1,
    'Holy Water': 1,
    Lamp: 1,
    Rations: 7,
    Robe: 1,
    Tinderbox: 1,
  },
  'Scholar’s Pack': {
    Backpack: 1,
    Book: 1,
    Ink: 1,
    'Ink Pen': 1,
    Lamp: 1,
    Oil: 10,
    Parchment: 10,
    Tinderbox: 1,
  },
};

function bundle(): ContentBundle {
  const loaded = loadContent(readContentFolder(join(import.meta.dirname, '../../../content')));
  if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
  return loaded.bundle;
}

describe('the content catalog matches SRD 5.2.1', () => {
  const items = bundle().items;
  const byName = new Map([...items.values()].map((item) => [item.name, item]));
  const rows = SRD_GEAR_TABLE.trim().split('\n').map(parseRow);

  it('has every listed gear and pack row, with its weight and cost', () => {
    for (const row of rows) {
      const item = byName.get(row.name);
      expect(item, row.name).toBeDefined();
      expect([item?.weightLb, item?.costCp, item?.provenance], row.name).toEqual([
        row.weightLb,
        row.costCp,
        'srd-5.2.1',
      ]);
      expect(item?.kind, row.name).toBe(row.name.endsWith('Pack') ? 'pack' : 'gear');
    }
    expect([...items.values()].filter((i) => i.kind === 'gear' || i.kind === 'pack')).toHaveLength(
      rows.length,
    );
  });

  it('gives each pack the contents its description lists', () => {
    for (const [packName, contents] of Object.entries(SRD_PACKS)) {
      const pack = byName.get(packName);
      if (pack?.kind !== 'pack') throw new Error(`${packName} is not a pack`);
      const actual = Object.fromEntries(
        pack.contents.map((c): [string, number] => [items.get(c.item)?.name ?? c.item, c.quantity]),
      );
      expect(actual, packName).toEqual(contents);
    }
  });

  it('loads 12 armours, the Shield, 68 gear and 7 packs', () => {
    const counts: Record<string, number> = {};
    for (const item of items.values()) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    expect(counts).toEqual({ armor: 12, shield: 1, gear: 68, pack: 7 });
  });

  it('leaves existing creatures without a starting load', () => {
    const loaded = bundle();
    for (const template of loaded.creatures.values()) {
      expect(template.character, template.id).toBeUndefined();
      expect(characterLoad(template, loaded), template.id).toBeUndefined();
    }
  });

  it('loads the four SRD backgrounds and four Origin feats from disk (C3a)', () => {
    const loaded = bundle();
    expect([...loaded.backgrounds.keys()].sort()).toEqual([
      'acolyte',
      'criminal',
      'sage',
      'soldier',
    ]);
    expect([...loaded.feats.keys()].sort()).toEqual([
      'alert',
      'magic-initiate',
      'savage-attacker',
      'skilled',
    ]);
    for (const definition of [...loaded.backgrounds.values(), ...loaded.feats.values()]) {
      expect(definition.provenance, definition.id).toBe('srd-5.2.1');
      expect(definition.reference, definition.id).toEqual({
        document: 'srd-5.2.1',
        page: 'abilityScores' in definition ? 83 : 87,
      });
    }
  });

  it('loads the nine SRD species from disk (C3b)', () => {
    const loaded = bundle();
    expect([...loaded.species.keys()].sort()).toEqual([
      'dragonborn',
      'dwarf',
      'elf',
      'gnome',
      'goliath',
      'halfling',
      'human',
      'orc',
      'tiefling',
    ]);
    for (const species of loaded.species.values()) {
      expect(species.provenance, species.id).toBe('srd-5.2.1');
      expect(species.reference?.page, species.id).toBeGreaterThanOrEqual(84);
      expect(species.reference?.page, species.id).toBeLessThanOrEqual(86);
    }
  });
});
