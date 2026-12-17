import { loadContent, type ContentBundle } from '@btb/content';
import { classFiles, creatureData, originFiles, rawContent } from '@btb/content/testing';
import { PlayerViewSchema, type RollInput } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  createGameSession,
  createInitialState,
  createSaveFile,
  dueTimers,
  restoreSession,
} from '../src';
import chainMail from '../../../content/items/chain-mail.json';
import club from '../../../content/items/club.json';
import longsword from '../../../content/items/longsword.json';
import shortbow from '../../../content/items/shortbow.json';
import { departureEvents } from '../src/departure';
import { Table } from './table';

/**
 * Minimal combat (ADR 0035) on a neutral fixture: an open pit with a tunnel to the east, two
 * heroes (one a stat block, one a level 1 Fighter with a longsword) and two pack rats that flee
 * into the tunnel once half of them are down.
 *
 *   0123456789
 * 0 ##########
 * 1 #2..R..TT#   2: hero-2 (Fighter), R: rat-1 (4,1)
 * 2 #1.....TT#   1: hero-1 (stat block)
 * 3 #...R..TT#   R: rat-2 (4,3); T: the tunnel
 * 4 ##########
 */
function arena(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 2,
    id: 'test-dungeon',
    title: 'Arena',
    summary: 'Fixture.',
    provenance: 'homebrew',
    startLocationId: 'pit',
    locations: [
      {
        id: 'pit',
        name: 'Pit',
        map: {
          layout: ['##########', '#AAAAAABB#', '#AAAAAABB#', '#AAAAAABB#', '##########'],
          regions: { A: { id: 'floor', name: 'Floor' }, B: { id: 'tunnel', name: 'Tunnel' } },
          edges: [1, 2, 3].map((row) => ({
            between: [
              [6, row],
              [7, row],
            ],
            kind: 'doorway',
          })),
        },
      },
    ],
    placements: [
      { entityId: 'hero-1', templateId: 'hero', locationId: 'pit', cell: [1, 2], faction: 'party' },
      {
        entityId: 'hero-2',
        templateId: 'fighter',
        locationId: 'pit',
        cell: [1, 1],
        faction: 'party',
      },
      {
        entityId: 'rat-1',
        templateId: 'rat',
        locationId: 'pit',
        cell: [4, 1],
        faction: 'hostile',
        npc: { attitude: 'hostile', description: 'A big rat.', gmNotes: 'Hungry.' },
        departsWhen: { 'state-is': ['pit-rats', 'gone'] },
      },
      {
        entityId: 'rat-2',
        templateId: 'rat',
        locationId: 'pit',
        cell: [4, 3],
        faction: 'hostile',
        npc: { attitude: 'hostile', description: 'A big rat.', gmNotes: 'Hungry.' },
        departsWhen: { 'state-is': ['pit-rats', 'gone'] },
      },
    ],
    encounters: [
      {
        id: 'rats',
        name: 'Rats in the pit',
        locationId: 'pit',
        foes: ['rat-1', 'rat-2'],
        retreat: { whenDownAtLeastPercent: 50, toRegion: 'tunnel' },
        onEnd: [{ when: ['victory', 'foes-fled'], setState: ['pit-rats', 'gone'] }],
        provenance: 'homebrew',
      },
    ],
    state: [
      {
        id: 'pit-rats',
        label: 'Rats in the pit',
        values: ['nesting', 'gone'],
        initial: 'nesting',
        visibility: 'gm',
        setBy: 'gm',
      },
    ],
    ...overrides,
  };
}

const HERO = creatureData('hero', {
  kind: 'character',
  abilities: {
    strength: 14,
    dexterity: 12,
    constitution: 12,
    intelligence: 10,
    wisdom: 10,
    charisma: 10,
  },
  combat: {
    armorClass: 14,
    hitPoints: 12,
    initiative: 5,
    attacks: [
      {
        id: 'club',
        name: 'Club',
        type: 'melee',
        bonus: 4,
        damage: { average: 5, type: 'bludgeoning' },
      },
    ],
  },
});

/** A level 1 Soldier Human Fighter: Str 15 + 2 = 17 (+3), Con 13 + 1 = 14 (+2). HP 10 + 2 = 12. */
const FIGHTER = creatureData('fighter', {
  abilities: {
    strength: 15,
    dexterity: 14,
    constitution: 13,
    intelligence: 8,
    wisdom: 10,
    charisma: 12,
  },
  character: {
    classes: [{ class: 'fighter', level: 1 }],
    background: 'soldier',
    species: 'human',
    abilityMethod: 'standard-array',
    equipment: [
      { item: 'chain-mail', equipped: true },
      { item: 'longsword' },
      { item: 'shortbow' },
    ],
    choices: {
      'background.ability-scores': { strength: 2, constitution: 1 },
      'background.tool': 'dice-set',
      'origin.languages': ['dwarvish', 'giant'],
      'species.skillful': ['perception'],
      'species.versatile': 'alert',
      'fighter.skills': ['acrobatics', 'survival'],
      'fighter.fighting-style': 'defense',
      'fighter.weapon-mastery': ['longsword', 'shortbow', 'club'],
    },
  },
});

const RAT = creatureData('rat', {
  kind: 'monster',
  size: 'small',
  abilities: {
    strength: 7,
    dexterity: 15,
    constitution: 11,
    intelligence: 2,
    wisdom: 10,
    charisma: 4,
  },
  combat: {
    armorClass: 12,
    hitPoints: 7,
    initiative: 2,
    attacks: [
      {
        id: 'bite',
        name: 'Bite',
        type: 'melee',
        bonus: 4,
        damage: { average: 3, type: 'piercing' },
        allyAdjacentAdvantage: true,
      },
    ],
  },
});

function content(
  options: { adventure?: Record<string, unknown>; rat?: Record<string, unknown> } = {},
): ContentBundle {
  const raw = rawContent();
  const origins = originFiles();
  const classes = classFiles();
  const result = loadContent({
    ...raw,
    creatures: [
      ...raw.creatures,
      { path: 'creatures/hero.json', data: HERO },
      { path: 'creatures/fighter.json', data: FIGHTER },
      { path: 'creatures/rat.json', data: options.rat ?? RAT },
    ].filter((file, index, all) => all.findLastIndex((f) => f.path === file.path) === index),
    adventures: [{ path: 'adventures/test/adventure.json', data: options.adventure ?? arena() }],
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    classes: classes.classes,
    subclasses: classes.subclasses,
    items: [chainMail, club, longsword, shortbow].map((data) => ({
      path: `items/${data.id}.json`,
      data,
    })),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const CONTENT = content();
const PLAYER_OF: Record<string, string> = { 'hero-1': 'host', 'hero-2': 'guest' };

function table(seed = 1, bundle = CONTENT): Table {
  return new Table({
    seed,
    content: bundle,
    players: [
      { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
      { playerId: 'guest', displayName: 'Guest', characterIds: ['hero-2'] },
    ],
  });
}

const d20 = (value: number): RollInput => ({ method: 'manual', dice: [{ sides: 20, value }] });

/** Rolls the waiting combat roll for whoever owes it. */
function rollPending(t: Table, input: RollInput = { method: 'virtual' }) {
  const roll = t.state.encounter!.roll!;
  return t.ok(
    t.player(PLAYER_OF[roll.creatureId]!, {
      type: 'RollCombat',
      payload: { characterId: roll.creatureId, input },
    }),
  );
}

/** Starts the fight and rolls every hero's Initiative with the given d20s. */
function startFight(t: Table, initiative: Record<string, number> = { 'hero-1': 20, 'hero-2': 1 }) {
  t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
  while (t.state.encounter?.roll?.kind === 'initiative') {
    rollPending(t, d20(initiative[t.state.encounter.roll.creatureId] ?? 10));
  }
}

describe('combat content', () => {
  it('rejects foes without combat numbers and combat numbers on a built character', () => {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      creatures: [
        ...raw.creatures.filter((f) => f.path !== 'creatures/hero.json'),
        { path: 'creatures/hero.json', data: HERO },
        { path: 'creatures/rat.json', data: { ...RAT, combat: undefined } },
        {
          path: 'creatures/odd.json',
          data: { ...FIGHTER, id: 'odd', combat: (HERO as { combat: unknown }).combat },
        },
      ],
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: arena({
            placements: (arena()['placements'] as Record<string, unknown>[]).filter(
              (p) => p['entityId'] !== 'hero-2',
            ),
            encounters: [
              {
                id: 'rats',
                name: 'Rats',
                locationId: 'pit',
                foes: ['rat-1', 'ghost'],
                retreat: { whenDownAtLeastPercent: 50, toRegion: 'nowhere' },
                onEnd: [{ when: ['victory'], setState: ['pit-rats', 'eaten'] }],
                provenance: 'homebrew',
              },
            ],
          }),
        },
      ],
    });
    expect(result.ok).toBe(false);
    const messages = result.ok ? [] : result.problems.map((p) => p.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('remove combat'),
        expect.stringContaining('foe "ghost" is not placed'),
        expect.stringContaining('has no combat numbers'),
        expect.stringContaining('retreat region "nowhere"'),
        expect.stringContaining('onEnd sets unknown state "pit-rats" = "eaten"'),
      ]),
    );
  });
});

describe('starting a fight and Initiative', () => {
  it('asks each player for Initiative in turn, rolls the rats, then sets the order', () => {
    const t = table();
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    expect(t.state.encounter).toMatchObject({ encounterId: 'rats', round: 0, order: [] });
    expect(t.state.encounter!.roll).toMatchObject({ kind: 'initiative', creatureId: 'hero-1' });
    // hero-1's stat block says Initiative +1.
    expect(t.state.encounter!.roll!.request.modifiers).toEqual([
      { value: 5, label: 'Initiative', provenance: 'homebrew' },
    ]);
    // The guest cannot roll for the host's character.
    t.rejected(
      t.player('guest', {
        type: 'RollCombat',
        payload: { characterId: 'hero-1', input: { method: 'virtual' } },
      }),
      'not-authorized',
    );
    rollPending(t, d20(20));
    expect(t.state.encounter!.roll).toMatchObject({ kind: 'initiative', creatureId: 'hero-2' });
    rollPending(t, d20(1));
    const encounter = t.state.encounter!;
    expect(encounter.combatants.every((c) => c.initiative !== null)).toBe(true);
    expect(encounter.order[0]).toBe('hero-1');
    expect(encounter.order.at(-1)).toBe('hero-2');
    expect(encounter.round).toBe(1);
    expect(encounter.turn).toMatchObject({
      creatureId: 'hero-1',
      movementLeftFeet: 30,
      actionUsed: false,
    });
    const view = PlayerViewSchema.parse(t.session.projectFor('host'));
    expect(view.encounter?.turn).toMatchObject({ creatureId: 'hero-1', yours: true });
    expect(view.encounter?.attacks.map((a) => a.attackId)).toEqual(['club']);
    expect(view.transcript.filter((e) => e.item.kind === 'initiative')).toHaveLength(4);
  });

  it('starts when a player attacks a foe outside combat, and never twice', () => {
    const t = table();
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-1', attackId: 'longsword' },
      }),
    );
    expect(t.state.encounter?.encounterId).toBe('rats');
    t.rejected(
      t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }),
      'not-now',
    );
  });

  it('lets the GM call for Initiative and the host stop the fight for good', () => {
    const t = table();
    t.ok(t.gm({ type: 'StartEncounter', payload: { encounterId: 'rats' } }));
    t.rejected(
      t.player('guest', { type: 'EndEncounter', payload: { encounterId: 'rats' } }),
      'not-authorized',
    );
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    expect(t.state.encounter).toBeNull();
    expect(t.state.encountersEnded).toEqual([{ encounterId: 'rats', outcome: 'stopped' }]);
    t.rejected(
      t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }),
      'unknown-target',
    );
  });
});

describe('turns, movement and attacks', () => {
  it('moves only on your turn and within your movement', () => {
    const t = table();
    startFight(t);
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 } },
      }),
      'not-your-turn',
    );
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 } },
      }),
    );
    expect(t.state.encounter!.turn!.movementLeftFeet).toBe(20);
    // 25 ft more is beyond the 20 ft left.
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 8, row: 2 } },
      }),
      'out-of-bounds',
    );
    t.ok(t.player('host', { type: 'CombatDash', payload: { characterId: 'hero-1' } }));
    expect(t.state.encounter!.turn).toMatchObject({ movementLeftFeet: 50, actionUsed: true });
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-1', targetId: 'rat-1', attackId: 'club' },
      }),
      'not-your-turn',
    );
  });

  it('rolls the attack and the damage with the player’s own dice; a natural 20 doubles the dice', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    expect(t.state.encounter!.turn!.creatureId).toBe('hero-2');
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 } },
      }),
    );
    // Out of reach first: the rat is not adjacent from (2,1)… it is from (3,1).
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-1', attackId: 'longsword' },
      }),
    );
    const attackRoll = t.state.encounter!.roll!;
    // Strength 17 (+3) and Proficiency Bonus +2.
    expect(attackRoll).toMatchObject({ kind: 'attack', targetId: 'rat-1' });
    expect(attackRoll.request.modifiers.map((m) => m.value)).toEqual([3, 2]);
    t.rejected(
      t.player('guest', {
        type: 'RollCombat',
        payload: {
          characterId: 'hero-2',
          input: { method: 'manual', dice: [{ sides: 6, value: 3 }] },
        },
      }),
      'invalid-dice-entry',
    );
    rollPending(t, d20(20));
    const damageRoll = t.state.encounter!.roll!;
    expect(damageRoll).toMatchObject({ kind: 'damage', critical: true });
    expect(damageRoll.request.terms).toEqual([{ count: 2, sides: 8 }]);
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 8, value: 1 },
        { sides: 8, value: 2 },
      ],
    });
    // 1 + 2 + 3 = 6 of the rat's 7 Hit Points: hurt, not down.
    expect(t.state.creatures['rat-1']!.expended?.hitPointsLost).toBe(6);
    const view = PlayerViewSchema.parse(t.session.projectFor('guest'));
    const rat = view.encounter!.combatants.find((c) => c.creatureId === 'rat-1')!;
    expect(rat).toMatchObject({ health: 'bloodied', status: 'fighting' });
    expect(rat.hitPoints).toBeUndefined();
    const attackLine = view.transcript.find((e) => e.item.kind === 'attack')!.item;
    expect(attackLine).toMatchObject({ hit: true, critical: true });
    expect(attackLine).not.toHaveProperty('armorClass');
    // One action a turn.
    t.rejected(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-1', attackId: 'longsword' },
      }),
      'not-your-turn',
    );
  });

  it('misses on a natural 1 whatever the bonus', () => {
    const t = table();
    startFight(t);
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 } },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-1', targetId: 'rat-1', attackId: 'club' },
      }),
    );
    rollPending(t, d20(1));
    expect(t.state.encounter!.roll).toBeNull();
    expect(t.state.creatures['rat-1']!.expended).toBeUndefined();
  });

  it('refuses a target out of reach and a ranged shot past long range is impossible', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.rejected(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-2', attackId: 'longsword' },
      }),
      'unreachable',
    );
    // A shortbow from 15 ft with no enemy adjacent: no Disadvantage.
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-2', attackId: 'shortbow' },
      }),
    );
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 1, sides: 20 }]);
  });
});

describe('enemy tactics and the end of the fight', () => {
  it('rats close in and bite, with Advantage when another rat is beside the target', () => {
    const t = table(3);
    startFight(t, { 'hero-1': 2, 'hero-2': 2 });
    // The rats (Initiative +2) usually act first; run the heroes' turns until both rats have acted.
    for (let i = 0; i < 6 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId },
        }),
      );
    }
    const bites = t.session.getEventLog().filter((r) => r.event.type === 'AttackRolled');
    expect(bites.length).toBeGreaterThan(0);
    const packed = bites.find(
      (r) => r.event.type === 'AttackRolled' && r.event.payload.edge === 'advantage',
    );
    expect(packed).toBeDefined();
    // Bites on the party show its Armor Class; rats deal their average 3.
    const first = bites[0]!.event;
    if (first.type === 'AttackRolled') expect(first.payload.armorClass).toBeDefined();
    const damage = t.session.getEventLog().find((r) => r.event.type === 'DamageDealt');
    if (damage?.event.type === 'DamageDealt') expect(damage.event.payload.amount).toBe(3);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });

  it('once half the rats are down, the rest flee into the tunnel and leave; the fight ends', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 } },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-1', attackId: 'longsword' },
      }),
    );
    rollPending(t, d20(18));
    rollPending(t, { method: 'manual', dice: [{ sides: 8, value: 8 }] });
    expect(t.state.creatures['rat-1']!.expended?.hitPointsLost).toBe(7);
    expect(
      PlayerViewSchema.parse(t.session.projectFor('host')).creatures.find(
        (c) => c.entityId === 'rat-1',
      )?.down,
    ).toBe(true);
    // End hero-2's turn; hero-1 next, then rat-2 flees on its turn.
    for (let i = 0; i < 4 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId },
        }),
      );
    }
    expect(t.state.encounter).toBeNull();
    expect(t.state.encountersEnded).toEqual([{ encounterId: 'rats', outcome: 'foes-fled' }]);
    expect(t.state.adventureState['pit-rats']?.value).toBe('gone');
    // Both rats leave once the fight is over: the one that fled, and the one that went down.
    expect(t.state.creatures['rat-2']).toBeUndefined();
    expect(t.state.creatures['rat-1']).toBeUndefined();
    expect(t.state.departed?.['rat-1']).toBeDefined();
    expect(t.state.departed?.['rat-2']).toBeDefined();
    const kinds = t.session.projectFor('host').transcript.map((e) => e.item.kind);
    expect(kinds).toContain('fled');
    expect(kinds.at(-1)).toBe('encounter');
  });

  it('holds a combatant’s authored departure until the fight is over', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const gone = {
      ...t.state,
      adventureState: { ...t.state.adventureState, 'pit-rats': { value: 'gone', rev: 1 } },
    };
    expect(departureEvents(t.session.world, gone)).toEqual([]);
    expect(
      departureEvents(t.session.world, { ...gone, encounter: null }).map((e) => e.type),
    ).toEqual(['NpcDeparted', 'NpcDeparted']);
  });

  it('ends in defeat when everyone on the party side is down', () => {
    const bundle = content({
      rat: {
        ...RAT,
        combat: {
          armorClass: 12,
          hitPoints: 7,
          initiative: 10,
          attacks: [
            {
              id: 'bite',
              name: 'Bite',
              type: 'melee',
              bonus: 20,
              damage: { average: 30, type: 'piercing' },
            },
          ],
        },
      },
    });
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, 'hero-2': 1 });
    for (let i = 0; i < 10 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId },
        }),
      );
    }
    expect(t.state.encountersEnded.at(-1)?.outcome).toBe('defeat');
    expect(t.state.adventureState['pit-rats']?.value).toBe('nesting');
  });
});

describe('durability', () => {
  it('rolls a forgotten combat roll when its deadline passes', () => {
    const t = table();
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    const roll = t.state.encounter!.roll!;
    expect(roll.deadlineAt).not.toBeNull();
    expect(dueTimers(t.state, t.now)).toEqual([]);
    t.advance(roll.deadlineAt! - t.now);
    const due = dueTimers(t.state, t.now);
    expect(due).toEqual([
      {
        id: `sys:combat-roll:${roll.rollId}`,
        type: 'AutoRollCombat',
        payload: { rollId: roll.rollId },
      },
    ]);
    t.ok(t.system(due[0]!));
    expect(
      t.state.encounter!.combatants.find((c) => c.creatureId === 'hero-1')!.initiative,
    ).not.toBeNull();
  });

  it('saves and restores mid-fight, and replaying the log reproduces the state', () => {
    const t = table();
    startFight(t);
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 } },
      }),
    );
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.session.getState()).toEqual(t.state);
    const fresh = createGameSession(
      t.session.world,
      createInitialState(t.session.world, {
        sessionId: 'session-1',
        seed: 1,
        players: [
          { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
          { playerId: 'guest', displayName: 'Guest', characterIds: ['hero-2'] },
        ],
      }),
    );
    fresh.replay({
      issuer: { kind: 'system' },
      commandId: 'replay',
      at: 0,
      events: t.session.getEventLog(),
      ledgerChanges: [],
    });
    expect(fresh.getState()).toEqual(t.state);
  });
});
