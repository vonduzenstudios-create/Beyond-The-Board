import { join } from 'node:path';
import {
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterLoad,
  creatureStatistics,
  loadContent,
  type ContentBundle,
  type ItemDefinition,
} from '@btb/content';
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

/**
 * The Weapons table (p. 91) as the SRD prints it, one row per weapon: name, damage, properties,
 * mastery, weight, cost and the table's group. Transcribed from the SRD, not from content files.
 */
const SRD_WEAPONS = `
Club | 1d4 Bludgeoning | Light | Slow | 2 lb. | 1 SP | simple melee
Dagger | 1d4 Piercing | Finesse, Light, Thrown (Range 20/60) | Nick | 1 lb. | 2 GP | simple melee
Greatclub | 1d8 Bludgeoning | Two-Handed | Push | 10 lb. | 2 SP | simple melee
Handaxe | 1d6 Slashing | Light, Thrown (Range 20/60) | Vex | 2 lb. | 5 GP | simple melee
Javelin | 1d6 Piercing | Thrown (Range 30/120) | Slow | 2 lb. | 5 SP | simple melee
Light Hammer | 1d4 Bludgeoning | Light, Thrown (Range 20/60) | Nick | 2 lb. | 2 GP | simple melee
Mace | 1d6 Bludgeoning | — | Sap | 4 lb. | 5 GP | simple melee
Quarterstaff | 1d6 Bludgeoning | Versatile (1d8) | Topple | 4 lb. | 2 SP | simple melee
Sickle | 1d4 Slashing | Light | Nick | 2 lb. | 1 GP | simple melee
Spear | 1d6 Piercing | Thrown (Range 20/60), Versatile (1d8) | Sap | 3 lb. | 1 GP | simple melee
Dart | 1d4 Piercing | Finesse, Thrown (Range 20/60) | Vex | 1/4 lb. | 5 CP | simple ranged
Light Crossbow | 1d8 Piercing | Ammunition (Range 80/320; Bolt), Loading, Two-Handed | Slow | 5 lb. | 25 GP | simple ranged
Shortbow | 1d6 Piercing | Ammunition (Range 80/320; Arrow), Two-Handed | Vex | 2 lb. | 25 GP | simple ranged
Sling | 1d4 Bludgeoning | Ammunition (Range 30/120; Bullet) | Slow | — | 1 SP | simple ranged
Battleaxe | 1d8 Slashing | Versatile (1d10) | Topple | 4 lb. | 10 GP | martial melee
Flail | 1d8 Bludgeoning | — | Sap | 2 lb. | 10 GP | martial melee
Glaive | 1d10 Slashing | Heavy, Reach, Two-Handed | Graze | 6 lb. | 20 GP | martial melee
Greataxe | 1d12 Slashing | Heavy, Two-Handed | Cleave | 7 lb. | 30 GP | martial melee
Greatsword | 2d6 Slashing | Heavy, Two-Handed | Graze | 6 lb. | 50 GP | martial melee
Halberd | 1d10 Slashing | Heavy, Reach, Two-Handed | Cleave | 6 lb. | 20 GP | martial melee
Lance | 1d10 Piercing | Heavy, Reach, Two-Handed (unless mounted) | Topple | 6 lb. | 10 GP | martial melee
Longsword | 1d8 Slashing | Versatile (1d10) | Sap | 3 lb. | 15 GP | martial melee
Maul | 2d6 Bludgeoning | Heavy, Two-Handed | Topple | 10 lb. | 10 GP | martial melee
Morningstar | 1d8 Piercing | — | Sap | 4 lb. | 15 GP | martial melee
Pike | 1d10 Piercing | Heavy, Reach, Two-Handed | Push | 18 lb. | 5 GP | martial melee
Rapier | 1d8 Piercing | Finesse | Vex | 2 lb. | 25 GP | martial melee
Scimitar | 1d6 Slashing | Finesse, Light | Nick | 3 lb. | 25 GP | martial melee
Shortsword | 1d6 Piercing | Finesse, Light | Vex | 2 lb. | 10 GP | martial melee
Trident | 1d8 Piercing | Thrown (Range 20/60), Versatile (1d10) | Topple | 4 lb. | 5 GP | martial melee
Warhammer | 1d8 Bludgeoning | Versatile (1d10) | Push | 5 lb. | 15 GP | martial melee
War Pick | 1d8 Piercing | Versatile (1d10) | Sap | 2 lb. | 5 GP | martial melee
Whip | 1d4 Slashing | Finesse, Reach | Slow | 3 lb. | 2 GP | martial melee
Blowgun | 1 Piercing | Ammunition (Range 25/100; Needle), Loading | Vex | 1 lb. | 10 GP | martial ranged
Hand Crossbow | 1d6 Piercing | Ammunition (Range 30/120; Bolt), Light, Loading | Vex | 3 lb. | 75 GP | martial ranged
Heavy Crossbow | 1d10 Piercing | Ammunition (Range 100/400; Bolt), Heavy, Loading, Two-Handed | Push | 18 lb. | 50 GP | martial ranged
Longbow | 1d8 Piercing | Ammunition (Range 150/600; Arrow), Heavy, Two-Handed | Slow | 2 lb. | 50 GP | martial ranged
Musket | 1d12 Piercing | Ammunition (Range 40/120; Bullet), Loading, Two-Handed | Slow | 10 lb. | 500 GP | martial ranged
Pistol | 1d10 Piercing | Ammunition (Range 30/90; Bullet), Loading | Vex | 3 lb. | 250 GP | martial ranged
`
  .trim()
  .split('\n');

/** Tools (pp. 93 to 94): name, ability, weight in pounds ("—" is 0) and cost; variants listed. */
const SRD_TOOLS = `
Alchemist’s Supplies | intelligence | 8 | 50 GP
Brewer’s Supplies | intelligence | 9 | 20 GP
Calligrapher’s Supplies | dexterity | 5 | 10 GP
Carpenter’s Tools | strength | 6 | 8 GP
Cartographer’s Tools | wisdom | 6 | 15 GP
Cobbler’s Tools | dexterity | 5 | 5 GP
Cook’s Utensils | wisdom | 8 | 1 GP
Glassblower’s Tools | intelligence | 5 | 30 GP
Jeweler’s Tools | intelligence | 2 | 25 GP
Leatherworker’s Tools | dexterity | 5 | 5 GP
Mason’s Tools | strength | 8 | 10 GP
Painter’s Supplies | wisdom | 5 | 10 GP
Potter’s Tools | intelligence | 3 | 10 GP
Smith’s Tools | strength | 8 | 20 GP
Tinker’s Tools | dexterity | 10 | 50 GP
Weaver’s Tools | dexterity | 5 | 1 GP
Woodcarver’s Tools | dexterity | 5 | 1 GP
Disguise Kit | charisma | 3 | 25 GP
Forgery Kit | dexterity | 5 | 15 GP
Dice Set | wisdom | 0 | 1 SP
Dragonchess Set | wisdom | 0 | 1 GP
Playing Card Set | wisdom | 0 | 5 SP
Three-Dragon Ante Set | wisdom | 0 | 1 GP
Herbalism Kit | intelligence | 3 | 5 GP
Bagpipes | charisma | 6 | 30 GP
Drum | charisma | 3 | 6 GP
Dulcimer | charisma | 10 | 25 GP
Flute | charisma | 1 | 2 GP
Horn | charisma | 2 | 3 GP
Lute | charisma | 2 | 35 GP
Lyre | charisma | 2 | 30 GP
Pan Flute | charisma | 2 | 12 GP
Shawm | charisma | 1 | 2 GP
Viol | charisma | 1 | 30 GP
Navigator’s Tools | wisdom | 2 | 25 GP
Poisoner’s Kit | intelligence | 2 | 50 GP
Thieves’ Tools | dexterity | 1 | 25 GP
`
  .trim()
  .split('\n');

type WeaponSpec = Extract<ItemDefinition, { kind: 'weapon' }>['weapon'];

/** A weapon's Properties column as the SRD prints it. */
function weaponProperties(spec: WeaponSpec): string {
  const p = spec.properties;
  const range = (r: { normal: number; long: number }) => `Range ${r.normal}/${r.long}`;
  const ammo = {
    arrow: 'Arrow',
    bolt: 'Bolt',
    'firearm-bullet': 'Bullet',
    'sling-bullet': 'Bullet',
    needle: 'Needle',
  };
  const parts = [
    p.ammunition && `Ammunition (${range(p.ammunition.range)}; ${ammo[p.ammunition.type]})`,
    p.finesse && 'Finesse',
    p.heavy && 'Heavy',
    p.light && 'Light',
    p.loading && 'Loading',
    p.reach && 'Reach',
    p.thrown && `Thrown (${range(p.thrown.range)})`,
    p.twoHanded === true && 'Two-Handed',
    p.twoHanded === 'unless-mounted' && 'Two-Handed (unless mounted)',
    p.versatile && `Versatile (${p.versatile.count}d${p.versatile.die})`,
  ].filter((part): part is string => typeof part === 'string');
  return parts.length > 0 ? parts.join(', ') : '—';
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

/**
 * The Cleric (pp. 38-39), Wizard (pp. 79-81) and Druid (p. 44) Spell List tables as the SRD prints
 * them, by spell level, through the levels C3g defines: what the four classes can choose through
 * level 5 and Magic Initiate's lists. Two SRD inconsistencies are kept from the descriptions,
 * which name a spell's lists and school ("Class Spell Lists", p. 105): Phantasmal Force names the
 * Wizard but is missing from its table, and Flaming Sphere is Conjuration in its description but
 * Evocation in the tables.
 */
const SRD_SPELL_LISTS = `
cleric 0: Guidance, Light, Mending, Resistance, Sacred Flame, Spare the Dying, Thaumaturgy
cleric 1: Bane, Bless, Command, Create or Destroy Water, Cure Wounds, Detect Evil and Good, Detect Magic, Detect Poison and Disease, Guiding Bolt, Healing Word, Inflict Wounds, Protection from Evil and Good, Purify Food and Drink, Sanctuary, Shield of Faith
cleric 2: Aid, Augury, Blindness/Deafness, Calm Emotions, Continual Flame, Enhance Ability, Find Traps, Gentle Repose, Hold Person, Lesser Restoration, Locate Object, Prayer of Healing, Protection from Poison, Silence, Spiritual Weapon, Warding Bond, Zone of Truth
cleric 3: Animate Dead, Beacon of Hope, Bestow Curse, Clairvoyance, Create Food and Water, Daylight, Dispel Magic, Glyph of Warding, Magic Circle, Mass Healing Word, Meld into Stone, Protection from Energy, Remove Curse, Revivify, Sending, Speak with Dead, Spirit Guardians, Tongues, Water Walk
wizard 0: Acid Splash, Chill Touch, Dancing Lights, Elementalism, Fire Bolt, Light, Mage Hand, Mending, Message, Minor Illusion, Poison Spray, Prestidigitation, Ray of Frost, Shocking Grasp, True Strike
wizard 1: Alarm, Burning Hands, Charm Person, Chromatic Orb, Color Spray, Comprehend Languages, Detect Magic, Disguise Self, Expeditious Retreat, False Life, Feather Fall, Find Familiar, Floating Disk, Fog Cloud, Grease, Hideous Laughter, Ice Knife, Identify, Illusory Script, Jump, Longstrider, Mage Armor, Magic Missile, Protection from Evil and Good, Ray of Sickness, Shield, Silent Image, Sleep, Thunderwave, Unseen Servant
wizard 2: Acid Arrow, Alter Self, Arcane Lock, Arcanist’s Magic Aura, Augury, Blindness/Deafness, Blur, Continual Flame, Darkness, Darkvision, Detect Thoughts, Dragon’s Breath, Enhance Ability, Enlarge/Reduce, Flaming Sphere, Gentle Repose, Gust of Wind, Hold Person, Invisibility, Knock, Levitate, Locate Object, Magic Mouth, Magic Weapon, Mind Spike, Mirror Image, Misty Step, Ray of Enfeeblement, Rope Trick, Scorching Ray, See Invisibility, Shatter, Spider Climb, Suggestion, Web
wizard 3: Animate Dead, Bestow Curse, Blink, Clairvoyance, Counterspell, Dispel Magic, Fear, Fireball, Fly, Gaseous Form, Glyph of Warding, Haste, Hypnotic Pattern, Lightning Bolt, Magic Circle, Major Image, Nondetection, Phantom Steed, Protection from Energy, Remove Curse, Sending, Sleet Storm, Slow, Speak with Dead, Stinking Cloud, Tiny Hut, Tongues, Vampiric Touch, Water Breathing
druid 0: Druidcraft, Elementalism, Guidance, Mending, Message, Poison Spray, Produce Flame, Resistance, Shillelagh, Spare the Dying, Starry Wisp
druid 1: Animal Friendship, Charm Person, Create or Destroy Water, Cure Wounds, Detect Magic, Detect Poison and Disease, Entangle, Faerie Fire, Fog Cloud, Goodberry, Healing Word, Ice Knife, Jump, Longstrider, Protection from Evil and Good, Purify Food and Drink, Speak with Animals, Thunderwave
`
  .trim()
  .split('\n');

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
      rows.length + 1,
    );
    // Additional spell component (Find Familiar). No listed weight.
    expect(items.get('incense')).toMatchObject({
      kind: 'gear',
      costCp: 1000,
      weightLb: 0,
      provenance: 'srd-5.2.1',
    });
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

  it('loads 12 armours, the Shield, 68 gear plus incense, 7 packs, 38 weapons, 5 ammunition, 37 tools, 12 foci (with the spellbook)', () => {
    const counts: Record<string, number> = {};
    for (const item of items.values()) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    expect(counts).toEqual({
      armor: 12,
      shield: 1,
      gear: 69,
      pack: 7,
      weapon: 38,
      ammunition: 5,
      tool: 37,
      focus: 12,
    });
  });

  it('has every Weapons table row with its columns (C3c, p. 91)', () => {
    const weapons = [...items.values()].filter((i) => i.kind === 'weapon');
    expect(weapons).toHaveLength(SRD_WEAPONS.length);
    for (const row of SRD_WEAPONS) {
      const [name, damage, properties, mastery, weight, cost, group] = row.split(' | ');
      const item = byName.get(name!);
      if (item?.kind !== 'weapon') throw new Error(`${name} is not a weapon`);
      const spec = item.weapon;
      const dice = 'dice' in spec.damage ? `${spec.damage.dice.count}d${spec.damage.dice.die}` : '';
      const flat = 'flat' in spec.damage ? String(spec.damage.flat) : '';
      const type = spec.damage.type[0]!.toUpperCase() + spec.damage.type.slice(1);
      expect(
        [
          `${dice}${flat} ${type}`,
          weaponProperties(spec),
          spec.mastery[0]!.toUpperCase() + spec.mastery.slice(1),
          item.weightLb,
          item.costCp,
          `${spec.category} ${spec.type}`,
          item.provenance,
        ],
        name,
      ).toEqual([
        damage,
        properties,
        mastery,
        weight === '—' ? 0 : weight === '1/4 lb.' ? 0.25 : parseFloat(weight!),
        parseRow(`x 1 lb. ${cost!}`).costCp,
        group,
        'srd-5.2.1',
      ]);
    }
  });

  it('has the Ammunition table rows (p. 96)', () => {
    const rows = [
      ['Arrows', 'arrow', 20, 1, 100],
      ['Bolts', 'bolt', 20, 1.5, 100],
      ['Bullets, Firearm', 'firearm-bullet', 10, 2, 300],
      ['Bullets, Sling', 'sling-bullet', 20, 1.5, 4],
      ['Needles', 'needle', 50, 1, 100],
    ];
    for (const [name, type, count, weight, cost] of rows) {
      const item = byName.get(name as string);
      if (item?.kind !== 'ammunition') throw new Error(`${String(name)} is not ammunition`);
      expect([item.ammunition.type, item.ammunition.count, item.weightLb, item.costCp]).toEqual([
        type,
        count,
        weight,
        cost,
      ]);
    }
  });

  it('has every tool and tool variant with its ability, weight and cost (pp. 93 to 94)', () => {
    const tools = [...items.values()].filter((i) => i.kind === 'tool');
    expect(tools).toHaveLength(SRD_TOOLS.length);
    for (const row of SRD_TOOLS) {
      const [name, ability, weight, cost] = row.split(' | ');
      const item = byName.get(name!);
      if (item?.kind !== 'tool') throw new Error(`${name} is not a tool`);
      expect([item.tool.ability, item.weightLb, item.costCp], name).toEqual([
        ability,
        Number(weight),
        parseRow(`x 1 lb. ${cost!}`).costCp,
      ]);
    }
    const thieves = byName.get('Thieves’ Tools');
    expect(thieves?.kind === 'tool' && thieves.tool.utilize).toEqual([
      { action: 'Pick a lock', dc: 15 },
      { action: 'Disarm a trap', dc: 15 },
    ]);
  });

  it('has the Arcane Focus (p. 96), Druidic Focus and Holy Symbol (p. 97) forms', () => {
    const rows = [
      ['Arcane Focus (Crystal)', 'arcane', 'held', 1, 1000, undefined],
      ['Arcane Focus (Orb)', 'arcane', 'held', 3, 2000, undefined],
      ['Arcane Focus (Rod)', 'arcane', 'held', 2, 1000, undefined],
      ['Arcane Focus (Staff)', 'arcane', 'held', 4, 500, 'quarterstaff'],
      ['Arcane Focus (Wand)', 'arcane', 'held', 1, 1000, undefined],
      ['Druidic Focus (Sprig of Mistletoe)', 'druidic', 'held', 0, 100, undefined],
      ['Druidic Focus (Wooden Staff)', 'druidic', 'held', 4, 500, 'quarterstaff'],
      ['Druidic Focus (Yew Wand)', 'druidic', 'held', 1, 1000, undefined],
      ['Holy Symbol (Amulet)', 'holy-symbol', 'worn-or-held', 1, 500, undefined],
      ['Holy Symbol (Emblem)', 'holy-symbol', 'borne', 0, 500, undefined],
      ['Holy Symbol (Reliquary)', 'holy-symbol', 'held', 2, 500, undefined],
    ];
    for (const [name, type, use, weight, cost, weapon] of rows) {
      const item = byName.get(name as string);
      if (item?.kind !== 'focus') throw new Error(`${String(name)} is not a focus`);
      expect(
        [item.focus.type, item.focus.use, item.weightLb, item.costCp, item.focus.weapon],
        String(name),
      ).toEqual([type, use, weight, cost, weapon]);
    }
  });

  it('leaves the Old Crypt creatures without a starting load', () => {
    const loaded = bundle();
    // Wren and the Old Crypt's creatures stay as they were; only the R8 test character and the
    // four C4 demonstration characters (level 5, and level 3 for slice S3) are built.
    const built = new Set([
      'test-rogue',
      'demo-fighter',
      'demo-rogue',
      'demo-cleric',
      'demo-wizard',
      'demo-fighter-3',
      'demo-rogue-3',
      'demo-cleric-3',
      'demo-wizard-3',
    ]);
    for (const template of loaded.creatures.values()) {
      if (built.has(template.id)) continue;
      expect(template.character, template.id).toBeUndefined();
      expect(characterLoad(template, loaded), template.id).toBeUndefined();
    }
  });

  it('loads the four SRD backgrounds and the SRD feats from disk (C3a, C3d)', () => {
    const loaded = bundle();
    expect([...loaded.backgrounds.keys()].sort()).toEqual([
      'acolyte',
      'criminal',
      'sage',
      'soldier',
    ]);
    expect([...loaded.feats.values()].map((f) => `${f.category}:${f.id}`).sort()).toEqual([
      'fighting-style:archery',
      'fighting-style:defense',
      'fighting-style:great-weapon-fighting',
      'fighting-style:two-weapon-fighting',
      'general:ability-score-improvement',
      'general:grappler',
      'origin:alert',
      'origin:magic-initiate',
      'origin:savage-attacker',
      'origin:skilled',
    ]);
    // Defense and the two Fighting Style feats after it are on p. 88.
    const page88 = new Set(['defense', 'great-weapon-fighting', 'two-weapon-fighting']);
    for (const definition of [...loaded.backgrounds.values(), ...loaded.feats.values()]) {
      expect(definition.provenance, definition.id).toBe('srd-5.2.1');
      expect(definition.reference, definition.id).toEqual({
        document: 'srd-5.2.1',
        page: 'abilityScores' in definition ? 83 : page88.has(definition.id) ? 88 : 87,
      });
    }
  });

  it('loads the SRD spells of the Cleric, Wizard and Druid lists from disk (C3g)', () => {
    const loaded = bundle();
    expect(loaded.spells.size).toBe(155);
    const byName = new Map([...loaded.spells.values()].map((spell) => [spell.name, spell]));
    for (const row of SRD_SPELL_LISTS) {
      const [head, names] = row.split(': ');
      const [list, level] = head!.split(' ');
      const expected = names!.split(', ');
      if (list === 'wizard' && level === '2') expected.push('Phantasmal Force');
      const actual = [...loaded.spells.values()]
        .filter((spell) => spell.level === Number(level) && spell.classes.includes(list as never))
        .map((spell) => spell.name);
      expect(actual.sort(), row).toEqual(expected.sort());
    }
    expect(byName.get('Flaming Sphere')!.school).toBe('conjuration');
    for (const spell of loaded.spells.values()) {
      expect(spell.provenance, spell.id).toBe('srd-5.2.1');
      expect(spell.reference?.page, spell.id).toBeGreaterThanOrEqual(107);
      expect(spell.reference?.page, spell.id).toBeLessThanOrEqual(175);
      expect(spell.summary.length, spell.id).toBeLessThanOrEqual(140);
      // Verbatim descriptions keep the spell's own sections and nothing from another page.
      expect(spell.description, spell.id).not.toContain('System Reference Document');
    }
    expect(byName.get('Fireball')!.description).not.toContain('Otherworldly Steed');
    expect(byName.get('Bless')).toMatchObject({
      level: 1,
      school: 'enchantment',
      classes: ['cleric', 'paladin'],
      castingTime: 'Action',
      ritual: false,
      range: '30 feet',
      components: { verbal: true, somatic: true, material: 'a Holy Symbol worth 5+ GP' },
      duration: 'Concentration, up to 1 minute',
      concentration: true,
      reference: { document: 'srd-5.2.1', page: 113 },
    });
    expect(byName.get('Detect Magic')).toMatchObject({
      ritual: true,
      castingTime: 'Action or Ritual',
    });
  });

  it('loads the SRD Fighter, Rogue, Cleric and Wizard with a subclass each from disk (C3d, C3e)', () => {
    const loaded = bundle();
    expect(
      [...loaded.classes.values()].map((c) => [c.id, c.reference?.page, c.featuresThroughLevel]),
    ).toEqual([
      ['cleric', 36, 5],
      ['fighter', 47, 5],
      ['rogue', 61, 5],
      ['wizard', 77, 5],
    ]);
    expect([...loaded.subclasses.values()].map((s) => [s.id, s.class, s.reference?.page])).toEqual([
      ['champion', 'fighter', 49],
      ['evoker', 'wizard', 82],
      ['life-domain', 'cleric', 40],
      ['thief', 'rogue', 64],
    ]);
    // The spellbook: a Wizard focus of 3 lb with no SRD price (p. 78).
    const book = loaded.items.get('spellbook')!;
    expect(book).toMatchObject({
      kind: 'focus',
      weightLb: 3,
      costCp: null,
      provenance: 'srd-5.2.1',
    });
    // Summaries name every value of a level 1 to 5 breakpoint (Fighter Features table p. 47,
    // Rogue Features table p. 62); the descriptions stay verbatim.
    const summary = (classId: string, name: string) =>
      loaded.classes.get(classId)!.features.find((f) => f.name === name)!.summary;
    const secondWind = summary('fighter', 'Second Wind');
    expect(secondWind).toContain('2 at levels 1–3');
    expect(secondWind).toContain('3 at levels 4–5');
    const sneakAttack = summary('rogue', 'Sneak Attack');
    for (const part of [
      '1d6 at levels 1–2',
      '2d6 at 3–4',
      '3d6 at 5',
      'Advantage',
      'within 5 feet',
      'not Incapacitated',
      'no Disadvantage',
    ]) {
      expect(sneakAttack).toContain(part);
    }
    expect(
      loaded.classes.get('rogue')!.features.find((f) => f.name === 'Sneak Attack')!.automation,
    ).toEqual({ status: 'applied', needs: [] });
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

/**
 * The level 3 test character for authored text modules (owner decision D7, R8): Thieves' Tools and
 * no Darkvision. Built from SRD 5.2.1 options (Criminal, Human, Rogue, Thief), so every number here
 * is derived; Wren stays with the Old Crypt.
 */
describe('the level 3 test character', () => {
  it('is a level 3 Human Thief with Thieves’ Tools and no Darkvision', () => {
    const loaded = bundle();
    const template = loaded.creatures.get('test-rogue')!;
    expect(template.kind).toBe('character');
    expect(template.character?.classes).toEqual([{ class: 'rogue', level: 3 }]);
    expect(template.character?.choices['rogue.subclass']).toBe('thief');

    const build = characterBuild(template, loaded)!;
    expect(build.problems).toEqual([]);
    expect([...build.tools.keys()]).toEqual(['thieves-tools']);
    expect([...build.expertise.keys()].sort()).toEqual(['sleight-of-hand', 'stealth']);

    const species = loaded.species.get(template.character!.species!)!;
    expect(species.traits.map((trait) => trait.name)).not.toContain('Darkvision');

    const stats = creatureStatistics(template, loaded);
    expect(stats.proficiencyBonus).toBe(2);
    expect(stats.abilities?.dexterity).toBe(17);
    expect(stats.toolProficiencies).toEqual(['thieves-tools']);

    // Rogue d8: 8 at level 1, 5 for each of two more levels, Con +1 for each of three levels.
    expect(characterHitPoints(template, loaded)?.maximum.total).toBe(21);
    // Leather Armor 11 + Dex +3.
    expect(characterDefenses(template, loaded)?.armorClass.total).toBe(14);
    const load = characterLoad(template, loaded)!;
    expect(load.carried.totalLb).toBeLessThanOrEqual(load.capacity.carryLb);
  });

  it('is not placed in the Old Crypt, which keeps Wren', () => {
    const crypt = bundle().adventures.get('proving-grounds')!;
    const placed = JSON.stringify(crypt);
    expect(placed).toContain('test-adventurer');
    expect(placed).not.toContain('test-rogue');
  });
});
