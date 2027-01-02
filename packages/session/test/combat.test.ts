import {
  loadContent,
  characterLoad,
  ClassDefinitionSchema,
  type ContentBundle,
} from '@btb/content';
import { positionForAnchor } from '@btb/spatial';
import { resourceLimitsOf } from '../src/resources';
import { equippedTemplate, gearOf } from '../src/gear';
import { ammunitionFor, recoverable } from '../src/ammunition';
import {
  barbarianData,
  warlockData,
  sorcererData,
  paladinData,
  bardData,
  rangerData,
  classFiles,
  creatureData,
  originFiles,
  rawContent,
} from '@btb/content/testing';
import { CommandSchema, GameEventSchema, PlayerViewSchema, type RollInput } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { damageAfterDefenses, edgeOf, initiativeRequest, ROLL_EDGE_LABEL_MAX } from '@btb/rules';
import {
  checkInvariants,
  combatLoadout,
  itemsHeldBy,
  holdersOfItem,
  profileOf,
  createGameSession,
  createInitialState,
  createSaveFile,
  dueTimers,
  projectEventFor,
  restoreSession,
} from '../src';
import type { CommandOf, ExtendedChoice } from '@btb/protocol';
import incense from '../../../content/items/incense.json';
import spellbookItem from '../../../content/items/spellbook.json';
import holyWater from '../../../content/items/holy-water.json';
import healersKit from '../../../content/items/healers-kit.json';
import poisonersKit from '../../../content/items/poisoners-kit.json';
import holySymbol from '../../../content/items/holy-symbol-amulet.json';
import { shortRecovery } from '../src/handlers/rest';
import {
  movementCostFactor,
  combatSkillCheck,
  guidedCheck,
  save,
  savingThrowRequest,
  armorClassOf,
  virtualDice,
} from '../src/combat-tools';
import { waveAreas } from '../src/combat-choices';
import { combatAction } from '../src/handlers/combat';
import { companionFor } from '../src/handlers/familiar';
import { playerIssuer } from '../src';
import {
  attackEdges,
  attackRollRequest,
  opportunityAttacks,
  masteryPushDirection,
  readiedAttacks,
  findAttack,
  continueCombat,
  reachProblem,
  rangedCover,
  weaponDamageModifiers,
  resolveCombatRoll,
} from '../src/combat';
import { activeRage, renewedRage, rageDefenses } from '../src/rage';
import { currentMap } from '../src/knowledge';
import { encounterView } from '../src/projection';
import chainMail from '../../../content/items/chain-mail.json';
import championData from '../../../content/subclasses/champion.json';
import shieldItem from '../../../content/items/shield.json';
import arrows from '../../../content/items/arrows.json';
import staffFocus from '../../../content/items/arcane-focus-staff.json';
import quarterstaff from '../../../content/items/quarterstaff.json';
import warhammer from '../../../content/items/warhammer.json';
import greataxe from '../../../content/items/greataxe.json';
import halberd from '../../../content/items/halberd.json';
import bolts from '../../../content/items/bolts.json';
import lightCrossbow from '../../../content/items/light-crossbow.json';
import club from '../../../content/items/club.json';
import longsword from '../../../content/items/longsword.json';
import greatsword from '../../../content/items/greatsword.json';
import dagger from '../../../content/items/dagger.json';
import shortsword from '../../../content/items/shortsword.json';
import shortbow from '../../../content/items/shortbow.json';
import { SessionStateSchema, effectsAtTurn, type SessionState } from '../src/state';
import { applyEvent } from '../src/reducers';
import { applyPending } from '../src/adjudication/consequences';
import {
  clearPath,
  combatActionVisibility,
  pushAway,
  affordable,
  nextTurnEvents,
  combatSpeed,
  moveEvent,
} from '../src/combat';
import { departureEvents } from '../src/departure';
import { Table } from './table';
import rogue from '../../../content/creatures/demo-rogue-3.json';
import rogueFive from '../../../content/creatures/demo-rogue.json';
import wizard from '../../../content/creatures/demo-wizard-3.json';
import wizardFive from '../../../content/creatures/demo-wizard.json';
import detectPoison from '../../../content/spells/detect-poison-and-disease.json';
import shockingGrasp from '../../../content/spells/shocking-grasp.json';
import protectionEnergy from '../../../content/spells/protection-from-energy.json';
import longstrider from '../../../content/spells/longstrider.json';
import protectionPoison from '../../../content/spells/protection-from-poison.json';
import clericFive from '../../../content/creatures/demo-cleric.json';
import cleric from '../../../content/creatures/demo-cleric-3.json';
import extra0 from '../../../content/spells/minor-illusion.json';
import extra1 from '../../../content/spells/find-familiar.json';
import extra2 from '../../../content/spells/mending.json';
import extra3 from '../../../content/spells/resistance.json';

import extra5 from '../../../content/spells/prayer-of-healing.json';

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
function stridingWizard() {
  const choices = wizardFive.character.choices;
  const replace = (s: string) => (s === 'mage-armor' ? 'longstrider' : s);
  return {
    ...wizardFive,
    character: {
      ...wizardFive.character,
      choices: {
        ...choices,
        'wizard.prepared': choices['wizard.prepared'].map(replace),
        'wizard.spellbook': choices['wizard.spellbook'].map(replace),
      },
    },
  };
}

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
      { item: 'arrows' },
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
  options: {
    adventure?: Record<string, unknown>;
    rat?: Record<string, unknown>;
    initiativeName?: string;
    bowRange?: { normal: number; long: number };
    creatures?: Record<string, unknown>[];
  } = {},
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
      ...(options.creatures ?? []).map((data) => ({
        path: `creatures/${String(data['id'])}.json`,
        data,
      })),
    ].filter((file, index, all) => all.findLastIndex((f) => f.path === file.path) === index),
    adventures: [{ path: 'adventures/test/adventure.json', data: options.adventure ?? arena() }],
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: [
      ...origins.spells,
      { path: 'spells/' + protectionPoison.id + '.json', data: protectionPoison },
      ...[
        extra0,
        extra1,
        extra2,
        extra3,
        extra5,
        shockingGrasp,
        detectPoison,
        protectionEnergy,
        longstrider,
      ].map((data) => ({
        path: 'spells/' + data.id + '.json',
        data,
      })),
    ],
    classes: classes.classes,
    subclasses: options.initiativeName
      ? classes.subclasses.map((file) =>
          (file.data as { id: string }).id === championData.id
            ? {
                ...file,
                data: {
                  ...championData,
                  features: championData.features.map((feature) =>
                    feature.name === 'Remarkable Athlete (Initiative)'
                      ? { ...feature, name: options.initiativeName }
                      : feature,
                  ),
                },
              }
            : file,
        )
      : classes.subclasses,
    items: [
      chainMail,
      shieldItem,
      staffFocus,
      quarterstaff,
      warhammer,
      greataxe,
      halberd,
      arrows,
      bolts,
      lightCrossbow,
      club,
      longsword,
      greatsword,
      options.bowRange
        ? {
            ...shortbow,
            provenance: 'homebrew',
            weapon: {
              ...shortbow.weapon,
              properties: {
                ...shortbow.weapon.properties,
                ammunition: { ...shortbow.weapon.properties.ammunition, range: options.bowRange },
              },
            },
          }
        : shortbow,
      dagger,
      shortsword,
      healersKit,
      poisonersKit,
      {
        ...holyWater,
        id: 'toxin-pack',
        name: 'Tool pack',
        kind: 'pack',
        provenance: 'homebrew',
        weightLb: poisonersKit.weightLb,
        contents: [{ item: 'poisoners-kit', quantity: 1 }],
      },
      holyWater,
      {
        ...holyWater,
        id: 'flask-pack',
        name: 'Flask pack',
        kind: 'pack',
        provenance: 'homebrew',
        contents: [{ item: 'holy-water', quantity: 1 }],
      },
      holySymbol,
      incense,
      spellbookItem,
    ].map((data) => ({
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

describe('one clear path within range (#272)', () => {
  // Caster at (1,2). Only (2,3) of the four large target squares is adjacent.
  // Closing (1,3) blocks that diagonal but leaves a longer line east to (3,3).
  function corner(
    blocked: boolean,
    foe = false,
    bowRange?: { normal: number; long: number },
    allyFirst = false,
  ) {
    const caster = {
      ...wizard,
      id: 'hero',
      character: {
        ...wizard.character,
        equipment: [
          { item: 'club' },
          ...(bowRange ? [{ item: 'shortbow' }, { item: 'arrows' }] : []),
        ],
      },
    };
    const ally = { ...HERO, id: 'fighter', size: foe ? 'medium' : 'large' };
    const places = [
      { entityId: 'hero-1', templateId: 'hero', locationId: 'pit', cell: [1, 2], faction: 'party' },
      {
        entityId: 'hero-2',
        templateId: 'fighter',
        locationId: 'pit',
        cell: foe ? [1, 1] : [2, 3],
        faction: 'party',
      },
      {
        entityId: 'rat-1',
        templateId: 'rat',
        locationId: 'pit',
        cell: foe ? [2, 3] : [5, 1],
        faction: 'hostile',
        npc: { attitude: 'hostile', description: 'A foe.', gmNotes: 'Hungry.' },
      },
      {
        entityId: 'rat-2',
        templateId: 'rat',
        locationId: 'pit',
        cell: [6, 3],
        faction: 'hostile',
        npc: { attitude: 'hostile', description: 'A foe.', gmNotes: 'Hungry.' },
      },
    ];
    const adventure = arena({
      placements: places,
      encounters: [
        {
          id: 'rats',
          name: 'Rats',
          locationId: 'pit',
          foes: ['rat-1', 'rat-2'],
          provenance: 'homebrew',
        },
      ],
      locations: [
        {
          id: 'pit',
          name: 'Pit',
          map: {
            layout: [
              '##########',
              '#AAAAAAAA#',
              '#AAAAAAAA#',
              blocked ? '##AAAAAAA#' : '#AAAAAAAA#',
              '#AAAAAAAA#',
              '##########',
            ],
            regions: { A: { id: 'floor', name: 'Floor' } },
          },
        },
      ],
    });
    const t = table(
      1,
      content({
        adventure,
        creatures: [caster, ally],
        rat: foe ? { ...RAT, size: 'large' } : RAT,
        ...(bowRange ? { bowRange } : {}),
      }),
    );
    startFight(t, allyFirst ? { 'hero-1': 1, 'hero-2': 20 } : undefined);
    return t;
  }
  it('omits multi-square distances for a hidden or departed foe (#592)', () => {
    const t = corner(false, true);
    const state = SessionStateSchema.parse(t.state);
    const fight = state.encounter!;
    fight.effects = [
      ...(fight.effects ?? []),
      { kind: 'hidden', creatureId: 'rat-1', targetId: 'rat-1', round: 1 },
    ];
    const departed = fight.combatants.find((c) => c.creatureId === 'rat-2')!;
    departed.fled = true;
    departed.witnessedFlight = true;
    const game = createGameSession(t.session.world, state);
    const rows = game.projectFor('host').encounter!.combatants;
    expect(rows.find((c) => c.creatureId === 'rat-2')?.status).toBe('fled');
    expect(rows.every((c) => c.footprintDistanceFeet === undefined)).toBe(true);
  });
  it('measures from a large active ally to each known footprint for the controller only (#592)', () => {
    const t = corner(false, false, undefined, true);
    const view = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!;
    expect(view.turn?.creatureId).toBe('hero-2');
    const distance = (id: string) =>
      view.combatants.find((c) => c.creatureId === id)?.footprintDistanceFeet;
    expect(distance('hero-2')).toBeUndefined();
    expect(distance('hero-1')).toBe(5);
    expect(distance('rat-1')).toBe(10);
    expect(distance('rat-2')).toBe(15);
    expect(
      t.session
        .projectFor('host')
        .encounter?.combatants.every((c) => c.footprintDistanceFeet === undefined),
    ).toBe(true);
  });
  it.each([true, false])(
    'projects the shortest open shot, including long range around a corner, wall=%s',
    (blocked) => {
      const t = corner(blocked, true, { normal: 5, long: 10 });
      const view = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      // The nearest square stays five feet away even when its corner is blocked.
      expect(view.combatants.find((c) => c.creatureId === 'rat-1')?.footprintDistanceFeet).toBe(5);
      expect(view.combatants.find((c) => c.creatureId === 'rat-2')?.footprintDistanceFeet).toBe(25);
      expect(
        view.combatants.find((c) => c.creatureId === 'hero-2')?.footprintDistanceFeet,
      ).toBeUndefined();
      const bow = view.attacks.find((a) => a.attackId === 'shortbow')!;
      expect(bow.enemyClose).toBe(blocked ? undefined : true);
      expect(view.attacks.find((a) => a.attackId === 'club')?.enemyClose).toBeUndefined();
      expect(bow.longRangeTargets).toEqual(blocked ? ['rat-1'] : undefined);
      expect(bow.targetIssues).toEqual([{ targetId: 'rat-2', reason: 'distance' }]);
      expect(view.attacks.find((a) => a.attackId === 'club')?.longRangeTargets).toBeUndefined();
      expect(t.session.projectFor('guest').encounter!.attacks).toEqual([]);
      t.ok(
        t.player('host', {
          type: 'CombatAttack',
          payload: {
            characterId: 'hero-1',
            turnId: view.turn!.turnId,
            attackId: 'shortbow',
            targetId: 'rat-1',
          },
        }),
      );
      const edges = t.state.encounter!.roll!.request.edges ?? [];
      expect(
        edges.some((e) => e.label === 'Beyond normal range' && e.effect === 'disadvantage'),
      ).toBe(blocked);
      expect(edges.some((e) => e.label === 'Ranged attack with an enemy within 5 ft')).toBe(
        !blocked,
      );
    },
  );
  it('keeps a blocked shot out of the long-range hints', () => {
    const t = corner(true, true, { normal: 5, long: 5 });
    const bow = t.session
      .projectFor('host')
      .encounter!.attacks.find((a) => a.attackId === 'shortbow')!;
    expect(bow.longRangeTargets).toBeUndefined();
    expect(bow.targetIssues).toContainEqual({ targetId: 'rat-1', reason: 'blocked' });
  });
  it.each([true, false])(
    'checks the same squares in the Touch preview and command, wall=%s',
    (blocked) => {
      const t = corner(blocked);
      const caster = t.state.creatures['hero-1']!,
        ally = t.state.creatures['hero-2']!;
      expect(clearPath(t.session.world, t.state, caster, ally)).toBe(true);
      const view = t.session.projectFor('host').encounter!;
      const spell = view.spells!.find((s) => s.id === 'mage-armor')!;
      expect(spell.targets?.includes('hero-2')).toBe(!blocked);
      const before = JSON.parse(JSON.stringify(t.state)) as SessionState;
      const result = t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: t.state.encounter!.turn!.turnId,
          action: 'cast',
          spellId: spell.id,
          level: 1,
          targetId: 'hero-2',
          source: spell.source,
        },
      });
      if (blocked) {
        t.rejected(result, 'unknown-target');
        expect(t.state).toEqual(before);
      } else {
        t.ok(result);
        expect(t.state.creatures['hero-2']!.mageArmor).toBe(true);
      }
    },
  );
  it.each([true, false])(
    'offers first aid only across an accessible corner, wall=%s',
    (blocked) => {
      const t = corner(blocked);
      t.ok(
        t.player('guest', {
          type: 'CorrectCharacterResource',
          payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
        }),
      );
      const view = t.session.projectFor('host');
      const patient = view.creatures.find((c) => c.entityId === 'hero-2')!;
      expect(patient.survival?.status).toBe('dying');
      expect(patient.rescuers).toEqual(blocked ? undefined : ['hero-1']);
      expect(patient.medicineChecks?.map((m) => m.rescuerId)).toEqual(
        blocked ? undefined : ['hero-1'],
      );
      const before = JSON.parse(JSON.stringify(t.state)) as SessionState;
      const result = t.player('host', {
        type: 'SurvivalAction',
        payload: { action: 'stabilize', seq: view.seq, characterId: 'hero-1', targetId: 'hero-2' },
      });
      if (blocked) {
        t.rejected(result, 'not-now');
        expect(t.state).toEqual(before);
      } else t.ok(result);
    },
  );
  it.each([true, false])(
    'checks close Help from the same side of the corner, wall=%s',
    (blocked) => {
      const t = corner(blocked, true);
      expect(t.session.projectFor('host').encounter!.turn!.blockedAdjacentTargets).toEqual(
        blocked ? ['rat-1'] : undefined,
      );
      expect(t.session.projectFor('guest').encounter!.turn!.blockedAdjacentTargets).toBeUndefined();
      const before = JSON.parse(JSON.stringify(t.state)) as SessionState;
      const result = t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: t.state.encounter!.turn!.turnId,
          action: 'help',
          targetId: 'rat-1',
        },
      });
      if (blocked) {
        t.rejected(result, 'unreachable');
        expect(t.state).toEqual(before);
      } else t.ok(result);
    },
  );
});

describe('equipment between encounters', () => {
  const owner = (t: Table, id = 'hero-2') =>
    t.session.projectFor(PLAYER_OF[id]!).creatures.find((c) => c.entityId === id)!;
  function equip(t: Table, instanceId: string, equipped: boolean, id = 'hero-2') {
    return {
      type: 'EquipItem',
      payload: {
        seq: t.state.lastSeq,
        characterId: id,
        item: { kind: 'item', instanceId },
        equipped,
      },
    } as const;
  }
  const profile = (t: Table, id = 'hero-2') => profileOf(t.session.world, t.state.creatures[id]!)!;
  it('seeds a legacy character once, preserves identity, weight and quantities, and replays armor changes', () => {
    const t = table(),
      world = t.session.world,
      hero = () => t.state.creatures['hero-2']!;
    const before = createSaveFile(t.session);
    expect(hero().gear).toBeUndefined();
    expect(
      t.session.projectFor('host').creatures.find((c) => c.entityId === 'hero-2')?.gear,
    ).toBeUndefined();
    const gear = owner(t).gear!;
    const mail = gear.find((g) => g.item === 'chain-mail')!;
    expect(mail).toMatchObject({ equipped: true, cost: '5 min' });
    const ref = { kind: 'item' as const, instanceId: mail.instanceId };
    expect(itemsHeldBy(world, t.state, 'hero-2')).toContainEqual(ref);
    expect(holdersOfItem(world, t.state, ref)).toEqual(['hero-2']);
    const load = () =>
      characterLoad(equippedTemplate(world, hero()), world.content)?.carried.totalLb;
    const pounds = load();
    expect(pounds).toBeGreaterThan(0);
    const original = profile(t);
    const change = equip(t, mail.instanceId, false);
    t.rejected(t.player('host', change), 'not-authorized');
    t.rejected(t.player('guest', equip(t, 'missing', true)), 'unknown-target');
    t.rejected(
      t.player('guest', equip(t, gear.find((g) => g.item === 'longsword')!.instanceId, true)),
      'not-now',
    );
    const changed = t.ok(t.player('guest', change));
    const record = t.session.getEventLog().findLast((r) => r.event.type === 'EquipmentChanged')!;
    expect(projectEventFor(world, t.state, record, 'host')).toBeUndefined();
    expect(projectEventFor(world, t.state, record, 'guest')?.type).toBe('EquipmentChanged');
    const after = owner(t);
    expect(after.gear?.find((g) => g.item === 'chain-mail')).toMatchObject({
      equipped: false,
      cost: '10 min',
      instanceId: mail.instanceId,
    });
    expect(profile(t).armorClass).toBeLessThan(original.armorClass);
    expect(profile(t).attacks).toEqual(original.attacks);
    expect(load()).toBe(pounds);
    expect(holdersOfItem(world, t.state, ref)).toEqual(['hero-2']);
    t.rejected(t.player('guest', change), 'not-now');
    t.rejected(t.player('guest', equip(t, mail.instanceId, false)), 'no-change');
    const restored = restoreSession(before, CONTENT);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    for (const batch of changed.batches) restored.session.replay(batch);
    expect(restored.session.getState()).toEqual(t.state);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState()).toEqual(t.state);
    t.ok(t.player('guest', equip(t, mail.instanceId, true)));
    expect(profile(t).armorClass).toBe(original.armorClass);
    startFight(t);
    expect(owner(t).canEquip).toBeUndefined();
    t.rejected(t.player('guest', equip(t, mail.instanceId, false)), 'not-now');
  });
  describe('a worn shield (#338)', () => {
    const id = 'hero-2';
    const archer = (sword: boolean) => ({
      ...FIGHTER,
      character: {
        ...(FIGHTER['character'] as Record<string, unknown>),
        equipment: [
          { item: 'shield', equipped: true },
          { item: 'shortbow' },
          { item: 'arrows' },
          ...(sword ? [{ item: 'longsword' }] : []),
        ],
      },
    });
    const start = (t: Table) => startFight(t, { 'hero-1': 1, [id]: 20 });
    const bow = (t: Table) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: id, targetId: 'rat-2', attackId: 'shortbow', ...turnOf(t, id) },
      });
    const options = (t: Table) =>
      t.session.projectFor('guest').encounter!.attacks.map((a) => a.attackId);

    it.each([true, false])(
      'filters new attacks before spending an action or an arrow, sword %s',
      (sword) => {
        const t = table(1, content({ creatures: [archer(sword)] }));
        start(t);
        expect(options(t)).toEqual([sword ? 'longsword' : 'unarmed-strike']);
        const before = t.state;
        t.rejected(bow(t), 'unknown-target');
        t.rejected(
          t.player('guest', {
            type: 'CombatAction',
            payload: {
              characterId: id,
              action: 'ready',
              detail: 'shortbow',
              turnId: t.state.encounter!.turn!.turnId,
            },
          }),
          'not-now',
        );
        expect(t.state).toEqual(before);
        expect(ammunitionFor(t.session.world, t.state.creatures[id]!, 'shortbow')!.left).toBe(20);
      },
    );
    it('restores the bow after stowing, including on replay', () => {
      const bundle = content({ creatures: [archer(false)] });
      const t = table(1, bundle);
      const before = createSaveFile(t.session);
      const change = t.ok(
        t.player(
          'guest',
          equip(t, owner(t).gear!.find((g) => g.item === 'shield')!.instanceId, false),
        ),
      );
      const restored = restoreSession(before, bundle);
      if (!restored.ok) throw Error(restored.problems.join(', '));
      for (const batch of change.batches) restored.session.replay(batch);
      expect(restored.session.getState()).toEqual(t.state);
      start(t);
      expect(options(t)).toEqual(['shortbow']);
      t.ok(bow(t));

      // An older save could commit an attack with a shield equipped.
      const legacy = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
        state: { creatures: Record<string, { gear: { item: string; equipped: boolean }[] }> };
      };
      legacy.state.creatures[id]!.gear.find((g) => g.item === 'shield')!.equipped = true;
      const pending = restoreSession(legacy, bundle);
      if (!pending.ok) throw Error(pending.problems.join(', '));
      const { session } = pending;
      for (const input of [d20(16), { method: 'manual', dice: [{ sides: 6, value: 2 }] }]) {
        const roll = session.getState().encounter!.roll!;
        t.ok(
          session.submit(
            playerIssuer('guest'),
            CommandSchema.parse({
              type: 'RollCombat',
              id: 'resolve-' + session.getState().lastSeq,
              payload: { characterId: id, rollId: roll.rollId, input },
            }),
            t.now,
          ),
        );
      }
      expect(session.getState().creatures['rat-2']!.expended?.hitPointsLost).toBeGreaterThan(0);
      expect(
        ammunitionFor(session.world, session.getState().creatures[id]!, 'shortbow')!.left,
      ).toBe(19);
    });
    it('uses an unarmed strike on an automated turn if the bow is blocked', () => {
      const foe = { ...archer(false), id: 'rat' };
      const t = table(1, content({ rat: foe }));
      startFight(t);
      t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
        }),
      );
      const attack = t.session
        .getEventLog()
        .find(
          ({ event }) =>
            event.type === 'AttackRolled' && event.payload.attackerId.startsWith('rat-'),
        );
      expect(attack?.event.payload).toMatchObject({ attackId: 'unarmed-strike' });
    });
  });
  it('distinguishes two shields and refuses a second worn copy', () => {
    const fighter = {
      ...FIGHTER,
      character: {
        ...(FIGHTER['character'] as Record<string, unknown>),
        equipment: [{ item: 'shield' }, { item: 'shield' }, { item: 'longsword' }],
      },
    };
    const t = table(1, content({ creatures: [fighter] }));
    const [first, second] = owner(t).gear!;
    expect(first!.cost).toBe('Utilize action');
    expect(first!.instanceId).not.toBe(second!.instanceId);
    const ac = profile(t).armorClass;
    t.ok(t.player('guest', equip(t, first!.instanceId, true)));
    expect(profile(t).armorClass).toBe(ac + 2);
    t.rejected(t.player('guest', equip(t, second!.instanceId, true)), 'not-now');
    const current = t.state.creatures['hero-2']!;
    const injected = {
      ...current,
      gear: current.gear!.map((g) => ({ ...g, quantity: g.quantity + 1 })),
    };
    expect(
      checkInvariants(
        t.session.world,
        { ...t.state, creatures: { ...t.state.creatures, 'hero-2': injected } },
        t.session.getCommandLedger(),
      ),
    ).toContain('Equipment differs from the character’s original items.');
    expect(owner(t).gear?.map((g) => g.equipped)).toEqual([true, false, false]);
  });
  it('keeps Mage Armor for a shield but ends it for worn armor, even after stowing and restoring', () => {
    const caster = {
      ...wizard,
      id: 'hero',
      character: {
        ...wizard.character,
        equipment: [{ item: 'shield' }, { item: 'chain-mail' }, { item: 'club' }],
      },
    };
    const bundle = content({ creatures: [caster] });
    const t = table(1, bundle);
    const id = 'hero-1';
    const saved = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: { creatures: Record<string, { mageArmor?: boolean }> };
    };
    saved.state.creatures[id]!.mageArmor = true;
    const loaded = restoreSession(saved, bundle);
    if (!loaded.ok) throw Error(loaded.problems.join(', '));
    const { session } = loaded;
    const change = (item: string, equipped: boolean) => {
      const instanceId = owner(t, id).gear!.find((g) => g.item === item)!.instanceId;
      const command = equip(t, instanceId, equipped, id);
      const seq = session.getState().lastSeq;
      t.ok(
        session.submit(
          playerIssuer('host'),
          CommandSchema.parse({
            ...command,
            id: 'equip-' + seq,
            payload: { ...command.payload, seq },
          }),
          t.now,
        ),
      );
    };
    change('shield', true);
    expect(session.getState().creatures[id]?.mageArmor).toBe(true);
    change('chain-mail', true);
    expect(session.getState().creatures[id]?.mageArmor).toBeFalsy();
    change('chain-mail', false);
    expect(session.getState().creatures[id]?.mageArmor).toBeFalsy();
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(session))), bundle);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    expect(restored.session.getState().creatures[id]!.mageArmor).toBeFalsy();
  });
  it('updates speed and spell access when an untrained caster puts on heavy armor', () => {
    const caster = {
      ...wizard,
      id: 'hero',
      character: { ...wizard.character, equipment: [{ item: 'chain-mail' }, { item: 'club' }] },
    };
    const t = table(1, content({ creatures: [caster] }));
    const id = 'hero-1',
      mail = owner(t, id).gear!.find((g) => g.item === 'chain-mail')!;
    const spells = () => combatLoadout(t.session.world, t.state.creatures[id]!).spells;
    const speed = profile(t, id).speedFeet;
    expect(spells().length).toBeGreaterThan(0);
    t.ok(t.player('host', equip(t, mail.instanceId, true, id)));
    expect(spells()).toHaveLength(0);
    expect(profile(t, id).speedFeet).toBeLessThan(speed);
    t.ok(t.player('host', equip(t, mail.instanceId, false, id)));
    expect(spells().length).toBeGreaterThan(0);
    expect(profile(t, id).speedFeet).toBe(speed);
  });
});

describe('crossing a passage after combat (#115)', () => {
  function passage(hasSpace: boolean) {
    const adventure = arena({
      encounters: [],
      locations: [
        {
          id: 'pit',
          name: 'Pit',
          map: {
            layout: ['#####', hasSpace ? '#ABB#' : '#AB##', '#####'],
            regions: { A: { id: 'floor', name: 'Floor' }, B: { id: 'tunnel', name: 'Tunnel' } },
            edges: [
              {
                between: [
                  [1, 1],
                  [2, 1],
                ],
                kind: 'doorway',
              },
            ],
          },
        },
      ],
      placements: [
        {
          entityId: 'hero-1',
          templateId: 'hero',
          locationId: 'pit',
          cell: [1, 1],
          faction: 'party',
        },
        {
          entityId: 'hero-2',
          templateId: 'fighter',
          locationId: 'pit',
          cell: [2, 1],
          faction: 'party',
        },
      ],
    });
    const t = table(1, content({ adventure }));
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    return t;
  }
  const enter = {
    type: 'EnterRegion',
    payload: { characterId: 'hero-1', regionId: 'tunnel' },
  } as const;
  it('can walk through a downed creature and stop beyond it, but never on it', () => {
    const t = passage(true);
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 1 } },
      }),
      'occupied',
    );
    t.ok(t.player('host', enter));
    const move = t.session.getEventLog().find((r) => r.event.type === 'CreatureMoved');
    expect(move?.event.payload).toMatchObject({
      path: [
        { col: 2, row: 1 },
        { col: 3, row: 1 },
      ],
      toRegions: ['tunnel'],
    });
  });
  it('refuses a passage with nowhere legal to stop', () => {
    const t = passage(false);
    const before = t.state;
    t.rejected(t.player('host', enter), 'unreachable');
    expect(t.state).toBe(before);
  });
});

const d20 = (value: number): RollInput => ({ method: 'manual', dice: [{ sides: 20, value }] });

/** The turn a move names when it is that character's turn in a fight, as the client sends it. */
function turnOf(t: Table, characterId: string): { turnId?: number } {
  const turn = t.state.encounter?.turn;
  return turn?.creatureId === characterId ? { turnId: turn.turnId } : {};
}

/** Rolls the waiting combat roll for whoever owes it. */
function rollPending(t: Table, input: RollInput = { method: 'virtual' }) {
  const roll = t.state.encounter!.roll!;
  return t.ok(
    t.player(PLAYER_OF[roll.creatureId]!, {
      type: 'RollCombat',
      payload: { characterId: roll.creatureId, rollId: roll.rollId, input },
    }),
  );
}

/** Starts the fight and rolls every hero's Initiative with the given d20s. */
function startFight(t: Table, initiative: Record<string, number> = { 'hero-1': 20, 'hero-2': 1 }) {
  t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
  while (t.state.encounter?.roll?.kind === 'initiative') {
    const roll = t.state.encounter.roll;
    const value = initiative[roll.creatureId] ?? 10;
    rollPending(t, {
      method: 'manual',
      dice: Array.from({ length: roll.request.terms[0]!.count }, () => ({
        sides: 20 as const,
        value,
      })),
    });
  }
}

it('refuses a break during initiative and preserves a turn during an idle break (#465)', () => {
  const waiting = table();
  waiting.ok(
    waiting.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }),
  );
  const pause = (t: Table, paused: boolean) =>
    t.player('host', {
      type: 'SetSessionPaused',
      payload: { revision: t.state.pauseRevision ?? 0, paused },
    });
  const pending = waiting.state.encounter!.roll;
  expect(pending).toBeTruthy();
  expect(pause(waiting, true)).toMatchObject({
    outcome: 'rejected',
    rejection: { code: 'not-now' },
  });
  expect(waiting.state.encounter?.roll).toEqual(pending);
  const t = table();
  startFight(t);
  const before = t.state.encounter!;
  const end = () =>
    t.player('host', {
      type: 'EndTurn',
      payload: { characterId: 'hero-1', turnId: before.turn!.turnId },
    });
  t.ok(pause(t, true));
  t.advance(3600000);
  expect(end()).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
  t.ok(pause(t, false));
  expect(t.state.encounter).toEqual(before);
  t.ok(end());
});

it('only offers another player the public virtual roll, with the command id removed (#394)', () => {
  const t = table();
  t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
  const actor = t.state.encounter!.roll!.creatureId;
  const owner = PLAYER_OF[actor]!;
  const other = owner === 'host' ? 'guest' : 'host';
  rollPending(t);
  const record = t.session
    .getEventLog()
    .find((r) => r.event.type === 'InitiativeRolled' && r.event.payload.creatureId === actor)!;
  const read = (player: string, r = record) => projectEventFor(t.session.world, t.state, r, player);
  expect(record.event.watchableRoll).toBeUndefined();
  expect(read(owner)?.causedBy).toBeTruthy();
  expect(read(owner)?.watchableRoll).toBeUndefined();
  const shown = GameEventSchema.parse(read(other));
  expect(shown.causedBy).toBeUndefined();
  expect(shown.watchableRoll).toBe(true);
  expect(shown.payload).toEqual(record.event.payload);
  expect(read(other, { ...record, audience: { kind: 'server' } })).toBeUndefined();
  const privateResult = read(other, {
    ...record,
    audience: { kind: 'players', playerIds: [other] },
  });
  expect(privateResult?.type).toBe('InitiativeRolled');
  expect(privateResult?.watchableRoll).toBeUndefined();
  const manual = table();
  startFight(manual);
  expect(manual.session.eventsFor(other, 0).filter((e) => e.watchableRoll)).toEqual([]);
});
function stairArena() {
  const a = arena();
  const room = (a.locations as Record<string, unknown>[])[0]!;
  room.stairs = [{ from: 'floor', via: 'stairs', label: 'Ascend', landing: [10, 2] }];
  room.map = {
    layout: ['############', '#AAAAAA#BBB#', '#AAAAAACBBB#', '#AAAAAA#BBB#', '############'],
    regions: {
      A: { id: 'floor', name: 'Floor' },
      B: { id: 'tunnel', name: 'Tunnel' },
      C: { id: 'stairs', name: 'Stairs' },
    },
    edges: [6, 7].map((x) => ({
      between: [
        [x, 2],
        [x + 1, 2],
      ],
      kind: 'doorway',
    })),
  };
  return a;
}

describe('approach movement', () => {
  function guardedArena(col: number, required = 'nesting', stairs = false) {
    const a = stairs ? stairArena() : arena();
    const encounter = (a.encounters as Record<string, unknown>[])[0]!;
    encounter.approach = { when: ['pit-rats', required], cells: [[col, 2]] };
    return table(1, content({ adventure: a }));
  }
  function go(t: Table, col: number) {
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col, row: 2 } },
      }),
    );
  }
  it('shows an open stair entrance without seeing through it to another floor', () => {
    const t = guardedArena(3, 'nesting', true);
    const actor = t.state.creatures['hero-1']!;
    const at = (col: number) => ({
      ...actor,
      position: { ...actor.position, x: (col + 0.5) * 600 },
    });
    expect(clearPath(t.session.world, t.state, actor, at(7), 'sight')).toBe(true);
    expect(clearPath(t.session.world, t.state, actor, at(9))).toBe(true);
    expect(clearPath(t.session.world, t.state, actor, at(9), 'sight')).toBe(false);
  });
  it('stops a long path on the triggering step and never restarts an ended encounter', () => {
    const clicked = guardedArena(3);
    const stepped = guardedArena(3);
    go(clicked, 6);
    go(stepped, 2);
    go(stepped, 3);
    expect(clicked.state.creatures['hero-1']?.position).toEqual(
      stepped.state.creatures['hero-1']?.position,
    );
    expect(clicked.state.encounter?.roll?.kind).toBe('initiative');
    clicked.ok(clicked.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    go(clicked, 1);
    go(clicked, 6);
    expect(clicked.state.encounter).toBeNull();
    const quiet = guardedArena(3, 'gone');
    go(quiet, 6);
    expect(quiet.state.creatures['hero-1']?.position.x).toBe(6.5 * 600);
    expect(quiet.state.encounter).toBeNull();
  });
  it('snaps a free step on first contact and refuses further exploration until combat ends', () => {
    const t = guardedArena(3);
    go(t, 2);
    const step = () => {
      const actor = t.state.creatures['hero-1']!;
      return t.player('host', {
        type: 'StepCharacter',
        payload: {
          characterId: 'hero-1',
          locationId: actor.locationId,
          from: actor.position,
          destination: { ...actor.position, x: actor.position.x + 350 },
        },
      });
    };
    t.ok(step());
    expect(t.state.encounter?.roll?.kind).toBe('initiative');
    expect(t.state.creatures['hero-1']?.position.x).toBe(3.5 * 600);
    t.rejected(step(), 'not-now');
  });
  it('also stops on first contact during the second stair leg', () => {
    const t = guardedArena(8, 'nesting', true);
    go(t, 6);
    go(t, 7);
    expect(t.state.creatures['hero-1']?.position.x).toBe(8.5 * 600);
    expect(t.state.encounter?.roll?.kind).toBe('initiative');
  });
});

it('excludes knocked-out heroes and automated foes even at full HP', () => {
  const t = table();
  for (const id of ['hero-2', 'rat-1'])
    t.state.creatures[id] = { ...t.state.creatures[id]!, effects: ['knocked-out'] };
  t.rejected(
    t.player('guest', { type: 'StartEncounter', payload: { characterId: 'hero-2' } }),
    'not-now',
  );
  t.rejected(
    t.player('guest', {
      type: 'MoveCharacter',
      payload: { characterId: 'hero-2', destination: { col: 3, row: 1 } },
    }),
    'not-now',
  );
  startFight(t);
  const ids = t.state.encounter!.combatants.map((c) => c.creatureId);
  expect(ids).not.toContain('hero-2');
  expect(ids).not.toContain('rat-1');
});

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
  it('refuses late campaign edits from Initiative through the last turn, even on retry', () => {
    const t = table();
    const edit = {
      id: 'pending-settings',
      type: 'ChangeCampaignSettings',
      payload: { overrides: { difficulty: 'hard', rollTimeoutSeconds: 30 } },
    } as const;
    const before = t.state.campaignOverrides;
    t.ok(t.player('guest', { type: 'StartEncounter', payload: { characterId: 'hero-2' } }));
    const waiting = t.state.encounter;
    expect(waiting?.roll?.kind).toBe('initiative');
    t.rejected(t.player('host', edit), 'not-now');
    expect(t.state.encounter).toEqual(waiting);
    rollPending(t, d20(20));
    rollPending(t, d20(1));
    expect(t.state.encounter?.turn?.creatureId).toBe('hero-1');
    t.rejected(t.player('host', { ...edit, id: 'turn-settings' }), 'not-now');
    expect(t.state.campaignOverrides).toEqual(before);
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    expect(t.player('host', edit)).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'rejected', rejection: { code: 'not-now' } },
    });
    expect(t.state.campaignOverrides).toEqual(before);
    t.ok(t.player('host', { ...edit, id: 'fresh-settings' }));
    expect(t.state.campaignOverrides).toEqual(edit.payload.overrides);
  });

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
        payload: {
          characterId: 'hero-1',
          rollId: t.state.encounter!.roll!.rollId,
          input: { method: 'virtual' },
        },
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
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter?.turn?.turnId,
        },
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

describe('difficult terrain during a turn', () => {
  function roughArena(rat: Record<string, unknown> = RAT) {
    const data = arena();
    const [location] = data.locations as { map: Record<string, unknown> }[];
    location!.map.difficultTerrain = [
      [2, 1],
      [2, 2],
      [2, 3],
      [3, 1],
      [3, 2],
      [3, 3],
    ];
    return content({ adventure: data, rat });
  }

  // Automated turns and lethal interruptions both pass the turn in the same
  // command. Inspect the exact committed event before the next turn resets Speed.
  function atMove(t: Table, before: SessionState, id: string) {
    let state = before;
    for (const { event } of t.session.getEventLog()) {
      if (event.seq <= before.lastSeq) continue;
      state = applyEvent(state, event);
      if (event.type === 'CreatureMoved' && event.payload.entityId === id) {
        expect(state.encounter?.turn?.creatureId).toBe(id);
        return {
          move: event.payload,
          left: state.encounter?.turn?.movementLeftFeet,
          position: state.creatures[id]!.position,
        };
      }
    }
    throw Error('Expected a committed move for ' + id);
  }

  function narrowPassage(nimble: boolean, size: 'tiny' | 'small' | 'medium', rough: boolean) {
    const adventure = arena();
    const [location] = adventure.locations as { map: Record<string, unknown> }[];
    location!.map.layout = ['##########', '#A#BBBBBB#', '#AABBBBBB#', '#A#BBBBBB#', '##########'];
    location!.map.edges = [
      {
        between: [
          [2, 2],
          [3, 2],
        ],
        kind: 'doorway',
      },
    ];
    if (rough) location!.map.difficultTerrain = [[2, 2]];
    const placements = adventure.placements as { cell: number[] }[];
    placements[2]!.cell = [2, 2];
    const bundle = content({
      adventure,
      rat: { ...RAT, size },
      creatures: nimble
        ? [{ ...rogue, id: 'hero', character: { ...rogue.character, equipment: [] } }]
        : [],
    });
    const t = table(1, bundle);
    startFight(t);
    const turn = t.state.encounter!.turn!;
    const move = (col: number) =>
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', turnId: turn.turnId, destination: { col, row: 2 } },
      });
    return { t, turn, bundle, move };
  }
  it('enters the next region through the same occupied corridor and pays the same cost (#364)', () => {
    const { t, turn } = narrowPassage(true, 'medium', false);
    const before = t.state;
    t.ok(
      t.player('host', {
        type: 'EnterRegion',
        payload: { characterId: 'hero-1', turnId: turn.turnId, regionId: 'tunnel' },
      }),
    );
    const { move, left } = atMove(t, before, 'hero-1');
    expect(move).toMatchObject({
      distanceFeet: 15,
      path: [
        { col: 2, row: 2 },
        { col: 3, row: 2 },
      ],
      toRegions: ['tunnel'],
    });
    expect(left).toBe(turn.movementLeftFeet - 15);
  });
  it.each([false, true])(
    'lets a Halfling pass a larger foe and prices the square once, existing difficult ground %s',
    (rough) => {
      const { t, turn, bundle, move } = narrowPassage(true, 'medium', rough);
      expect(
        PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.turn?.halflingNimbleness,
      ).toBe(true);
      expect(t.session.projectFor('guest').encounter!.turn?.halflingNimbleness).toBeUndefined();
      t.rejected(move(2), 'occupied');
      const before = t.state;
      const result = t.ok(move(3));
      const { move: travel, left } = atMove(t, before, 'hero-1');
      expect(travel).toMatchObject({
        distanceFeet: 15,
        path: [
          { col: 2, row: 2 },
          { col: 3, row: 2 },
        ],
      });
      expect(left).toBe(turn.movementLeftFeet - 15);
      expect(
        result.batches
          .flatMap((b) => b.events)
          .map((r) => r.event)
          .reduce(applyEvent, before),
      ).toEqual(t.state);
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      expect(restored.ok && restored.session.getState()).toEqual(t.state);
    },
  );
  it.each([
    [false, 'medium'],
    [true, 'small'],
  ] as const)('blocks a narrow passage without the size advantage (%s, %s)', (nimble, size) => {
    const { t, move } = narrowPassage(nimble, size, false);
    const before = t.state;
    t.rejected(move(3), 'unreachable');
    expect(t.state).toEqual(before);
  });
  it.each([false, true])(
    'passes a Tiny creature without a terrain penalty of its own, underlying terrain %s (#379)',
    (rough) => {
      const { t, bundle, move, turn } = narrowPassage(false, 'tiny', rough);
      t.rejected(move(2), 'occupied');
      const before = t.state;
      t.ok(move(3));
      const { move: travel, left } = atMove(t, before, 'hero-1');
      expect(travel.distanceFeet).toBe(rough ? 15 : 10);
      expect(left).toBe(turn.movementLeftFeet - (rough ? 15 : 10));
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
    },
  );

  it.each([false, true])(
    'charges an automatic mover once for a down opponent on a narrow path, underlying terrain %s (#379)',
    (rough) => {
      const adventure = arena();
      const [room] = adventure.locations as { map: Record<string, unknown> }[];
      room!.map.layout = ['##########', '#A##AAABB#', '#AAAAAABB#', '#A##AAABB#', '##########'];
      if (rough) room!.map.difficultTerrain = [[3, 2]];
      const placements = adventure.placements as { cell: number[] }[];
      placements[1]!.cell = [3, 2];
      placements[2]!.cell = [4, 2];
      placements[3]!.cell = [6, 3];
      const t = table(1, content({ adventure, rat: { ...RAT, speedFeet: 15 } }));
      t.ok(
        t.player('guest', {
          type: 'CorrectCharacterResource',
          payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
        }),
      );
      startFight(t);
      expect(
        t.session.projectFor('host').encounter?.combatants.find((c) => c.creatureId === 'hero-2')
          ?.incapacitated,
      ).toBe(true);
      const before = t.state;
      t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: before.encounter!.turn!.turnId },
        }),
      );
      const { move, left } = atMove(t, before, 'rat-1');
      expect(move.path).toEqual([
        { col: 3, row: 2 },
        { col: 2, row: 2 },
      ]);
      expect(move.distanceFeet).toBe(15);
      expect(left).toBe(0);
    },
  );
  it('limits a 15 ft automated turn to one 10 ft step before the next patch', () => {
    const t = table(1, roughArena({ ...RAT, speedFeet: 15 }));
    const before = t.state;
    startFight(t);
    const turn = t.state.encounter!.turn!;
    t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: turn.turnId },
      }),
    );
    const { move, left, position } = atMove(t, before, 'rat-1');
    expect(move.path).toEqual([{ col: 3, row: 1 }]);
    expect(position).toMatchObject({ x: 2100, z: 900 });
    expect(move.distanceFeet).toBe(10);
    expect(left).toBe(5);
  });

  it('charges just the difficult steps and ordinary steps crossed before an interrupting attack', () => {
    const t = table(
      1,
      roughArena({
        ...RAT,
        combat: {
          armorClass: 12,
          hitPoints: 7,
          initiative: 2,
          attacks: [
            {
              id: 'bite',
              name: 'Bite',
              type: 'melee',
              bonus: 20,
              damage: { average: 15, type: 'piercing' },
            },
          ],
        },
      }),
    );
    startFight(t);
    const turnId = t.state.encounter!.turn!.turnId;
    t.ok(t.player('host', { type: 'CombatDash', payload: { characterId: 'hero-1', turnId } }));
    const before = t.state;
    expect(before.encounter?.turn?.movementLeftFeet).toBe(60);
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', turnId, destination: { col: 6, row: 2 } },
      }),
    );
    const { move, left, position } = atMove(t, before, 'hero-1');
    expect(
      t.session
        .getEventLog()
        .some(
          ({ event }) =>
            event.type === 'AttackRolled' && event.payload.reaction && event.payload.hit,
        ),
    ).toBe(true);
    expect(move.path).toHaveLength(4);
    expect(move.path.at(-1)).toEqual({ col: 5, row: 2 });
    expect(position).toMatchObject({ x: 3300, z: 1500 });
    expect(move.distanceFeet).toBe(30);
    expect(left).toBe(30);
  });

  it('drops Prone freely, crawls on difficult ground and stands for half Speed with replay (#579)', () => {
    const bundle = roughArena(),
      t = table(1, bundle);
    startFight(t);
    const characterId = 'hero-1',
      turnId = t.state.encounter!.turn!.turnId;
    const posture = (action: 'drop-prone' | 'stand') =>
      t.player('host', { type: 'CombatAction', payload: { characterId, turnId, action } });
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.turn!;
    const replay = restoreSession(createSaveFile(t.session), bundle);
    if (!replay.ok) throw Error(replay.problems.join(', '));
    const drop = t.ok(posture('drop-prone'));
    expect(view()).toMatchObject({
      prone: true,
      actionUsed: false,
      speedFeet: 30,
      movementLeftFeet: 30,
      movementCostFactor: 2,
    });
    expect(view().bonusUsed).toBeFalsy();
    t.rejected(posture('drop-prone'), 'not-now');
    const state = t.state,
      world = t.session.world,
      actor = state.creatures[characterId]!,
      foe = state.creatures['rat-1']!;
    const bite = findAttack(world, foe, 'bite', state)!;
    expect(attackEdges(world, state, foe, actor, bite)).toContainEqual(
      expect.objectContaining({ label: 'Prone target', effect: 'disadvantage' }),
    );
    expect(
      attackEdges(world, state, actor, foe, findAttack(world, actor, 'club', state)!),
    ).toContainEqual(expect.objectContaining({ label: 'Prone attacker', effect: 'disadvantage' }));
    const move = t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId, turnId, destination: { col: 2, row: 2 } },
      }),
    );
    expect(view().movementLeftFeet).toBe(15);
    const stand = t.ok(posture('stand'));
    expect(view()).toMatchObject({ prone: false, actionUsed: false, movementLeftFeet: 0 });
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const again = t.ok(posture('drop-prone'));
    expect(view().prone).toBe(true);
    t.rejected(posture('stand'), 'not-now');
    for (const batch of [...drop.batches, ...move.batches, ...stand.batches, ...again.batches])
      replay.session.replay(batch);
    for (const batch of again.batches) saved.session.replay(batch);
    expect(replay.session.getState()).toEqual(t.state);
    expect(saved.session.getState()).toEqual(t.state);
  });

  it('can drop after spending the action but rejects stale or other turns (#579)', () => {
    const t = table();
    startFight(t);
    const characterId = 'hero-1',
      turnId = t.state.encounter!.turn!.turnId;
    t.ok(t.player('host', { type: 'CombatDash', payload: { characterId, turnId } }));
    const drop = (who: string, id: number) =>
      t.player(who, {
        type: 'CombatAction',
        payload: { characterId, turnId: id, action: 'drop-prone' },
      });
    expect(drop('guest', turnId).outcome).toBe('rejected');
    expect(drop('host', turnId + 1).outcome).toBe('rejected');
    t.ok(drop('host', turnId));
    expect(t.state.encounter!.turn).toMatchObject({ movementLeftFeet: 60, actionUsed: true });
  });

  it('charges the path once, refuses overspending, and preserves the remaining budget in saves and replay', () => {
    const bundle = roughArena();
    const t = table(1, bundle);
    startFight(t);
    const move = (col: number) =>
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col, row: 2 }, ...turnOf(t, 'hero-1') },
      });
    const initial = createSaveFile(t.session);
    const moved = t.ok(move(3));
    expect(
      moved.batches
        .flatMap((batch) => batch.events)
        .find((entry) => entry.event.type === 'CreatureMoved')?.event.payload,
    ).toMatchObject({ distanceFeet: 20 });
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(10);
    const replay = restoreSession(initial, bundle);
    if (!replay.ok) throw Error(replay.problems.join(', '));
    for (const batch of moved.batches) replay.session.replay(batch);
    expect(replay.session.getState()).toEqual(t.state);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState().encounter?.turn?.movementLeftFeet).toBe(10);
    t.rejected(move(1), 'out-of-bounds');
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(10);
    t.ok(move(2));
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(0);
  });

  it('cuts automated routes to the last affordable legal stop and leaves forced movement alone', () => {
    const t = table(1, roughArena());
    const map = t.session.world.locations.get('pit')!.map;
    const cells = [
      { col: 2, row: 2 },
      { col: 3, row: 2 },
      { col: 4, row: 2 },
    ];
    expect(affordable(cells, 15, new Set(), 1, map)).toEqual(cells.slice(0, 1));
    expect(affordable(cells, 20, new Set(['3,2']), 1, map)).toEqual(cells.slice(0, 1));
    const actor = t.state.creatures['hero-1']!;
    expect(moveEvent(t.session.world, t.state, actor, cells, map).payload).toMatchObject({
      distanceFeet: 25,
    });
    expect(moveEvent(t.session.world, t.state, actor, cells).payload).toMatchObject({
      distanceFeet: 15,
    });
  });
});

describe('turns, movement and attacks', () => {
  it('moves only on your turn and within your movement', () => {
    const t = table();
    startFight(t);
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
      'not-your-turn',
    );
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 }, ...turnOf(t, 'hero-1') },
      }),
    );
    expect(t.state.encounter!.turn!.movementLeftFeet).toBe(20);
    // 25 ft more is beyond the 20 ft left.
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 8, row: 2 }, ...turnOf(t, 'hero-1') },
      }),
      'out-of-bounds',
    );
    t.ok(
      t.player('host', {
        type: 'CombatDash',
        payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
      }),
    );
    expect(t.state.encounter!.turn).toMatchObject({ movementLeftFeet: 50, actionUsed: true });
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-1',
          targetId: 'rat-1',
          attackId: 'club',
          turnId: t.state.encounter?.turn?.turnId,
        },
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
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
    );
    // Out of reach first: the rat is not adjacent from (2,1)… it is from (3,1).
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter?.turn?.turnId,
        },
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
          rollId: t.state.encounter!.roll!.rollId,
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
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter?.turn?.turnId,
        },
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
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 }, ...turnOf(t, 'hero-1') },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-1',
          targetId: 'rat-1',
          attackId: 'club',
          turnId: t.state.encounter?.turn?.turnId,
        },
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
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-2',
          attackId: 'longsword',
          turnId: t.state.encounter?.turn?.turnId,
        },
      }),
      'unreachable',
    );
    // A shortbow from 15 ft with no enemy adjacent: no Disadvantage.
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-2',
          attackId: 'shortbow',
          turnId: t.state.encounter?.turn?.turnId,
        },
      }),
    );
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 1, sides: 20 }]);
  });
});

function fiendFight(level: number, own: boolean, near: boolean, prior = 0, knockout = false) {
  const data = warlockData(level);
  const warlock = {
    ...data,
    character: {
      ...(data['character'] as object),
      equipment: [{ item: 'shortbow' }, { item: 'arrows' }, { item: 'arcane-focus-staff' }],
    },
  };
  const adventure = arena();
  const places = adventure['placements'] as { cell: number[] }[];
  places[0]!.cell = [near ? 2 : 1, 2];
  if (knockout) places[1]!.cell = [3, 1];
  // Keep the second foe in the encounter to exercise an incoming bite.
  delete (adventure['encounters'] as { retreat?: unknown }[])[0]!.retreat;
  const rat = {
    ...RAT,
    combat: {
      ...(RAT['combat'] as object),
      attacks: [
        {
          id: 'bite',
          name: 'Bite',
          type: 'melee',
          bonus: 20,
          damage: { average: 3, type: 'piercing' },
        },
      ],
    },
  };
  const bundle = content({ creatures: [warlock], adventure, rat });
  const t = table(3, bundle);
  if (prior)
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: 'hero-1',
          resource: { kind: 'hit-points', temporary: { from: 0, to: prior, priorLoss: 0 } },
          expended: 0,
        },
      }),
    );
  const id = own ? 'hero-1' : 'hero-2',
    player = own ? 'host' : 'guest';
  startFight(t, own ? { 'hero-1': 20, 'hero-2': 1 } : { 'hero-1': 1, 'hero-2': 20 });
  expect(t.state.encounter!.turn!.creatureId).toBe(id);
  return { t, bundle, id, player };
}

describe('Dark One’s Blessing (#474)', () => {
  it.each([
    { level: 2, own: true, near: false, prior: 0, knockout: false, want: 0 },
    { level: 3, own: true, near: false, prior: 0, knockout: false, want: 5 },
    { level: 5, own: true, near: false, prior: 11, knockout: false, want: 11 },
    { level: 5, own: false, near: true, prior: 2, knockout: false, want: 8 },
    { level: 5, own: false, near: false, prior: 0, knockout: false, want: 0 },
    { level: 5, own: false, near: true, prior: 0, knockout: true, want: 0 },
  ])(
    'level $level, personal $own, nearby $near, prior $prior, knockout $knockout',
    ({ level, own, near, prior, knockout, want }) => {
      const { t, bundle, id, player } = fiendFight(level, own, near, prior, knockout);
      const turnId = t.state.encounter!.turn!.turnId;
      t.ok(
        t.player(player, {
          type: 'CombatAttack',
          payload: {
            characterId: id,
            targetId: 'rat-1',
            attackId: knockout ? 'longsword' : 'shortbow',
            turnId,
            nonlethal: knockout,
          },
        }),
      );
      rollPending(t, d20(18));
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = rollPending(t, {
        method: 'manual',
        dice: [{ sides: knockout ? 8 : 6, value: 6 }],
      });
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const events = result.batches.flatMap((b) =>
        b.events.map((e) => GameEventSchema.parse(e.event)),
      );
      expect(events.some((e) => e.type === 'DamageDealt' && e.payload.down)).toBe(true);
      expect(
        events.filter((e) => e.type === 'CombatActionTaken' && e.payload.blessingHp),
      ).toHaveLength(want > prior ? 1 : 0);
      const observer = PlayerViewSchema.parse(t.session.projectFor('guest'));
      expect(observer.creatures.find((c) => c.entityId === 'hero-1')!.temporaryHp ?? 0).toBe(want);
      expect(t.state.creatures['hero-1']!.expended?.hitPointsLost ?? 0).toBe(0);
      if (level === 3) {
        for (const col of [3, 2])
          t.ok(
            t.player('host', {
              type: 'MoveCharacter',
              payload: { characterId: id, turnId, destination: { col, row: 2 } },
            }),
          );
        expect(t.state.creatures['hero-1']!.temporaryHp).toBe(2);
        expect(t.state.creatures['hero-1']!.expended?.hitPointsLost ?? 0).toBe(0);
      }
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      expect(restored.ok && restored.session.getState()).toEqual(t.state);
    },
  );
});

describe('Half Cover from a visible combatant (#302)', () => {
  function shot(
    two = false,
    large = false,
    terrain?: number[][],
    clear = false,
    high?: number[][],
  ) {
    const adventure = arena();
    const placements = adventure['placements'] as { cell: number[] }[];
    placements[0]!.cell = [2, 1];
    if (terrain)
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.halfCover = terrain;
    if (high)
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.threeQuartersCover = high;
    if (clear) placements[0]!.cell = [1, 2];
    if (two) placements[3]!.cell = [3, 1];
    if (large) {
      placements[0]!.cell = [3, 1];
      placements[3]!.cell = [1, 2];
      placements[2]!.cell = [4, 1];
    }
    const t = table(
      1,
      content({
        adventure,
        rat: {
          ...RAT,
          ...(large ? { size: 'large' } : {}),
          combat: { ...(RAT['combat'] as Record<string, unknown>), initiative: -10 },
        },
      }),
    );
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    return t;
  }
  const bow = (t: Table) =>
    PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks.find(
      (a) => a.attackId === 'shortbow',
    )!;
  function fire(t: Table, die: number) {
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          turnId: t.state.encounter!.turn!.turnId,
          attackId: 'shortbow',
          targetId: 'rat-1',
        },
      }),
    );
    rollPending(t, d20(die));
    return t.session
      .eventsFor('guest', 0)
      .find((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'hero-2')!;
  }
  it('uses intervening terrain for the shot, never its endpoints or an extra +2 (#470)', () => {
    const t = shot(false, false, [[2, 1]], true);
    expect(bow(t).halfCoverTargets).toContain('rat-1');
    expect(fire(t, 8).payload).toMatchObject({ hit: false, halfCover: true });
    const endpoints = shot(
      false,
      false,
      [
        [1, 1],
        [4, 1],
      ],
      true,
    );
    expect(bow(endpoints).halfCoverTargets ?? []).not.toContain('rat-1');
    expect(fire(endpoints, 8).payload).toMatchObject({ hit: true });
    expect(
      fire(
        shot(false, false, [
          [2, 1],
          [3, 1],
        ]),
        10,
      ).payload,
    ).toMatchObject({ hit: true, halfCover: true });
    expect(bow(shot(false, true, [[3, 1]])).halfCoverTargets ?? []).not.toContain('rat-1');
  });
  it('uses the strongest intervening bonus once and the clearest alternate line (#479)', () => {
    const behind = () => shot(false, false, [[2, 1]], false, [[3, 1]]);
    const t = behind();
    expect(bow(t).threeQuartersCoverTargets).toContain('rat-1');
    expect(bow(t).halfCoverTargets ?? []).not.toContain('rat-1');
    const attack = fire(t, 12);
    expect(attack.payload).toMatchObject({ hit: false, threeQuartersCover: true });
    expect(attack.payload).not.toHaveProperty('armorClass');
    expect(attack.payload).not.toHaveProperty('halfCover');
    expect(t.session.projectFor('host').transcript.at(-1)?.item).toMatchObject({
      kind: 'attack',
      threeQuartersCover: true,
      hit: false,
    });
    expect(fire(behind(), 13).payload).toMatchObject({ hit: true, threeQuartersCover: true });
    const open = shot(false, true, undefined, false, [[3, 1]]);
    expect(bow(open).threeQuartersCoverTargets ?? []).not.toContain('rat-1');
    const partial = shot(false, true, [[2, 1]], false, [[3, 1]]);
    expect(bow(partial).halfCoverTargets).toContain('rat-1');
    expect(bow(partial).threeQuartersCoverTargets ?? []).not.toContain('rat-1');
    expect(
      fire(
        shot(false, false, undefined, true, [
          [1, 1],
          [4, 1],
        ]),
        8,
      ).payload,
    ).toMatchObject({ hit: true });
  });
  it('allows a covered shot, moves the AC threshold, and never reveals the enemy AC', () => {
    const t = shot();
    expect(bow(t).halfCoverTargets).toContain('rat-1');
    expect(bow(t).targetIssues).toBeUndefined();
    expect(t.session.projectFor('host').encounter!.attacks).toEqual([]);
    const attack = fire(t, 8); // 8 + 4 equals the base AC of 12.
    expect(attack.payload).toMatchObject({ hit: false, halfCover: true });
    expect(attack.payload).not.toHaveProperty('armorClass');
    expect(t.session.projectFor('host').transcript.at(-1)?.item).toMatchObject({
      kind: 'attack',
      halfCover: true,
      hit: false,
    });
    expect(fire(shot(true), 10).payload).toMatchObject({ hit: true, halfCover: true }); // 14. Cover never stacks.
  });
  it('rechecks the shot after a step, and considers another open target square', () => {
    const t = shot();
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: {
          characterId: 'hero-2',
          turnId: t.state.encounter!.turn!.turnId,
          destination: { col: 1, row: 2 },
        },
      }),
    );
    expect(bow(t).halfCoverTargets ?? []).not.toContain('rat-1');
    const attack = fire(t, 8);
    expect(attack.payload).toMatchObject({ hit: true });
    expect(attack.payload).not.toHaveProperty('halfCover');
    expect(bow(shot(false, true)).halfCoverTargets ?? []).not.toContain('rat-1');
  });
  it.each(['hidden', 'prone'] as const)(
    'does not expose a %s intervening combatant as cover',
    (kind) => {
      const t = shot();
      const state = SessionStateSchema.parse(t.state);
      const world = t.session.world;
      const archer = state.creatures['hero-2']!,
        target = state.creatures['rat-1']!;
      state.encounter!.effects = [{ kind, creatureId: 'hero-1', targetId: 'hero-1', round: 1 }];
      expect(
        rangedCover(
          world,
          state,
          archer,
          currentMap(world, state, archer.locationId),
        )(target, findAttack(world, archer, 'shortbow')!),
      ).toBe(0);
    },
  );
});

describe('Initiative contributions (#278)', () => {
  const start = { type: 'StartEncounter', payload: { characterId: 'hero-1' } } as const;
  const pair: RollInput = {
    method: 'manual',
    dice: [
      { sides: 20, value: 4 },
      { sides: 20, value: 18 },
    ],
  };
  function champion(initiativeName?: string) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 3 }],
        choices: { ...base.choices, 'fighter.subclass': 'champion' },
      },
    };
    const bundle = content({ creatures: [fighter], ...(initiativeName ? { initiativeName } : {}) });
    const t = table(1, bundle);
    t.ok(t.player('host', start));
    rollPending(t, d20(20));
    return { t, bundle };
  }
  it('keeps a pending roll with a long custom feature name valid through projection and restore', () => {
    const name = 'Fast reflexes '.repeat(20).trim();
    const { t, bundle } = champion(name);
    const view = PlayerViewSchema.parse(t.session.projectFor('guest'));
    const edge = t.state.encounter!.roll!.request.edges![0]!;
    expect(edge.label).toMatch(/^Fast reflexes .*…$/);
    expect([...edge.label].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
    expect(view.encounter?.roll?.request.edges).toEqual([edge]);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState()).toEqual(t.state);
  });
  function caster() {
    const hero = {
      ...wizard,
      id: 'hero',
      character: { ...wizard.character, equipment: [{ item: 'club' }, { item: 'chain-mail' }] },
    };
    const t = table(1, content({ creatures: [hero] }));
    const mail = t.session
      .projectFor('host')
      .creatures.find((c) => c.entityId === 'hero-1')!
      .gear!.find((g) => g.item === 'chain-mail')!;
    t.ok(
      t.player('host', {
        type: 'EquipItem',
        payload: {
          seq: t.state.lastSeq,
          characterId: 'hero-1',
          item: { kind: 'item', instanceId: mail.instanceId },
          equipped: true,
        },
      }),
    );
    t.ok(t.player('host', start));
    return t;
  }
  it('gives the Champion two dice and keeps the higher die through a saved roll', () => {
    const { t, bundle } = champion();
    const roll = t.state.encounter!.roll!;
    expect(roll.creatureId).toBe('hero-2');
    expect(roll.request.terms).toEqual([
      { count: 2, sides: 20, keep: { which: 'highest', count: 1 } },
    ]);
    expect(roll.request.edges?.map((e) => e.label)).toEqual(['Remarkable Athlete (Initiative)']);
    t.rejected(
      t.player('guest', {
        type: 'RollCombat',
        payload: { characterId: 'hero-2', rollId: roll.rollId, input: d20(18) },
      }),
      'invalid-dice-entry',
    );
    const save = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!save.ok) throw Error(save.problems.join(', '));
    const result = rollPending(t, pair);
    const score = t.state.encounter!.combatants.find((c) => c.creatureId === 'hero-2')!.initiative;
    expect(score).toBe(18 + roll.request.modifiers.reduce((n, m) => n + m.value, 0));
    for (const batch of result.batches) save.session.replay(batch);
    expect(save.session.getState()).toEqual(t.state);
  });
  it('applies the worn armor sources to attacks and immediate checks exactly once (#291)', () => {
    const t = caster();
    const world = t.session.world;
    const actor = t.state.creatures['hero-1']!;
    const trained = t.state.creatures['hero-2']!;
    for (const id of ['club', 'unarmed-strike']) {
      const attack = findAttack(world, actor, id)!;
      expect(attack.edges.map((e) => e.effect)).toEqual(['disadvantage']);
      expect(attack.edges[0]?.label).toContain('without Heavy armor training');
      const removed = {
        ...actor,
        gear: gearOf(world, actor).map((entry) => ({ ...entry, equipped: false })),
      };
      expect(findAttack(world, removed, id)?.edges).toEqual([]);
    }
    for (const id of ['longsword', 'shortbow', 'unarmed-strike'])
      expect(findAttack(world, trained, id)?.edges).toEqual([]);
    const check = (who: typeof actor, skill: 'acrobatics' | 'stealth' | 'medicine') =>
      combatSkillCheck(world, t.state, who, skill);
    expect(check(actor, 'stealth').edges).toHaveLength(2);
    expect(check(actor, 'acrobatics').edges).toHaveLength(1);
    expect(check(actor, 'medicine').edges).toBeUndefined();
    expect(check(trained, 'stealth').edges?.map((e) => e.label)).toEqual(['Chain Mail (Stealth)']);
    expect(check(trained, 'acrobatics').edges).toBeUndefined();
  });

  it('applies Remarkable Athlete on an Athletics escape with Guidance and Poisoned (#291)', () => {
    const { t } = champion();
    const state = SessionStateSchema.parse(t.state);
    const actor = state.creatures['hero-2']!;
    const check = () => combatSkillCheck(t.session.world, state, actor, 'athletics');
    expect(check().terms[0]?.keep?.which).toBe('highest');
    state.encounter!.effects = [
      {
        kind: 'guidance',
        targetId: actor.entityId,
        creatureId: 'hero-1',
        round: 1,
        detail: 'athletics',
      },
      { kind: 'poisoned', targetId: actor.entityId, creatureId: 'rat-1', round: 1 },
    ];
    expect(check().edges?.map((e) => e.effect)).toEqual(['advantage', 'disadvantage']);
    expect(check().terms).toEqual([
      { count: 1, sides: 20 },
      { count: 1, sides: 4 },
    ]);
    expect(check().purpose).toBe('ability-check');
  });

  it('uses the worn untrained armor for Dexterity but never applies its Stealth penalty to Initiative', () => {
    const t = caster();
    const r = t.state.encounter!.roll!.request;
    expect(r.edges?.map((e) => e.effect)).toEqual(['disadvantage']);
    expect(r.terms[0]?.keep?.which).toBe('lowest');
    const positive = champion().t.state.encounter!.roll!.request.edges!;
    const both = initiativeRequest(r.modifiers, [...positive, ...r.edges!]);
    expect(both.edges).toHaveLength(2);
    expect(both.terms).toEqual([{ count: 1, sides: 20 }]);
    rollPending(t, pair);
    expect(t.state.encounter!.combatants.find((c) => c.creatureId === 'hero-1')!.initiative).toBe(
      4 + r.modifiers.reduce((n, m) => n + m.value, 0),
    );
    const ordinary = t.state.encounter!.roll!.request;
    expect(ordinary.edges ?? []).toHaveLength(0);
    expect(ordinary.terms).toEqual([{ count: 1, sides: 20 }]);
  });
});

describe('species benefits in combat (#298)', () => {
  function setup(lineage?: 'rock-gnome' | 'forest-gnome') {
    const character = FIGHTER['character'] as Record<string, unknown>;
    const base = Object.fromEntries(
      Object.entries(character['choices'] as Record<string, unknown>).filter(
        ([name]) => !name.startsWith('species.'),
      ),
    );
    const creature = {
      ...FIGHTER,
      size: lineage ? 'small' : 'medium',
      speedFeet: lineage ? 30 : 35,
      character: {
        ...character,
        species: lineage ? 'gnome' : 'goliath',
        choices: {
          ...base,
          ...(lineage
            ? {
                'species.lineage': lineage,
                'species.spellcasting-ability':
                  lineage === 'rock-gnome' ? 'intelligence' : 'charisma',
              }
            : { 'species.giant-ancestry': 'stones-endurance' }),
        },
      },
    };
    const t = table(1, content({ creatures: [creature] }));
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const state = SessionStateSchema.parse(t.state);
    return { world: t.session.world, state, actor: state.creatures['hero-2']! };
  }
  it.each(['forest-gnome', 'rock-gnome'] as const)(
    'grants %s Advantage on mental saves and keeps Bless separate',
    (lineage) => {
      const { world, state, actor } = setup(lineage);
      state.encounter!.effects = [
        { kind: 'bless', targetId: actor.entityId, creatureId: 'hero-1', round: 1 },
      ];
      for (const ability of ['intelligence', 'wisdom', 'charisma'] as const)
        expect(savingThrowRequest(world, state, actor, ability)).toMatchObject({
          terms: [
            { count: 2, sides: 20, keep: { which: 'highest' } },
            { count: 1, sides: 4 },
          ],
          edges: [{ effect: 'advantage', label: 'Gnomish Cunning', provenance: 'srd-5.2.1' }],
        });
      for (const ability of ['strength', 'dexterity', 'constitution'] as const)
        expect(savingThrowRequest(world, state, actor, ability)).toMatchObject({
          terms: [
            { count: 1, sides: 20 },
            { count: 1, sides: 4 },
          ],
        });
      expect(combatSkillCheck(world, state, actor, 'medicine').edges).toBeUndefined();
    },
  );
  it.each(['athletics', 'acrobatics'] as const)(
    'uses Powerful Build only for a grapple escape with %s',
    (skill) => {
      const { world, state, actor } = setup();
      const escape = () => combatSkillCheck(world, state, actor, skill, 'escape-grapple');
      expect(escape().edges).toBeUndefined();
      state.encounter!.effects = [
        { kind: 'grapple', targetId: actor.entityId, creatureId: 'rat-1', round: 1, dc: 12 },
      ];
      expect(combatSkillCheck(world, state, actor, skill).edges).toBeUndefined();
      expect(savingThrowRequest(world, state, actor, 'strength')).toMatchObject({
        terms: [{ count: 1, sides: 20 }],
      });
      expect(escape()).toMatchObject({
        terms: [{ count: 2, keep: { which: 'highest' } }],
        edges: [{ effect: 'advantage', label: 'Powerful Build', provenance: 'srd-5.2.1' }],
      });
      state.encounter!.effects.push({
        kind: 'poisoned',
        targetId: actor.entityId,
        creatureId: 'rat-1',
        round: 1,
      });
      expect(escape().terms).toEqual([{ count: 1, sides: 20 }]);
    },
  );
});

describe('Barbarian Rage (#531)', () => {
  const id = 'hero-1';
  function prepared(heavy = false, level = 5) {
    const hero = barbarianData(
      level,
      [
        { item: 'longsword' },
        { item: 'shortbow' },
        { item: 'arrows' },
        { item: 'chain-mail', equipped: heavy },
      ],
      {
        'barbarian.weapon-mastery': ['dagger', 'greatsword'],
        ...(level >= 4 ? { 'barbarian.weapon-mastery-4': ['club'] } : {}),
      },
    );
    const bundle = content({
      creatures: [hero],
      rat: { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 60, initiative: -10 } },
    });
    const t = table(1, bundle);
    startFight(t);
    const base = () => ({ characterId: id, turnId: t.state.encounter!.turn!.turnId });
    const rage = (action: 'rage' | 'extend-rage' = 'rage') =>
      t.player('host', { type: 'CombatAction', payload: { ...base(), action } });
    const view = (who = 'host') => PlayerViewSchema.parse(t.session.projectFor(who)).encounter!;
    const approach = () =>
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...base(), destination: { col: 3, row: 2 } },
        }),
      );
    const strike = (attackId: string) =>
      t.ok(
        t.player('host', {
          type: 'CombatAttack',
          payload: { ...base(), targetId: 'rat-1', attackId },
        }),
      );
    return { t, bundle, base, rage, view, approach, strike };
  }
  function next(t: Table, state = t.state) {
    return applyPending(state, nextTurnEvents(t.session.world, state));
  }
  function returnTurn(t: Table) {
    let state = next(t);
    for (
      let i = 0;
      i < t.state.encounter!.order.length && state.encounter!.turn?.creatureId !== id;
      i++
    )
      state = next(t, state);
    expect(state.encounter!.turn?.creatureId).toBe(id);
    return state;
  }
  it.each([2, 3, 5])('gates Primal Knowledge on the current Rage at level %i (#545)', (level) => {
    const { t, base, view, rage } = prepared(false, level);
    const hide = () =>
      t.player('host', {
        type: 'CombatAction',
        payload: { ...base(), action: 'hide', primalKnowledge: true },
      });
    expect(view().turn?.primalKnowledge).toBeUndefined();
    t.rejected(hide(), 'not-now');
    t.ok(rage());
    expect(view().turn?.primalKnowledge).toBe(level >= 3 ? true : undefined);
    expect(view('guest').turn?.primalKnowledge).toBeUndefined();
    t.rejected(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...base(), action: 'dodge', primalKnowledge: true },
      }),
      'not-now',
    );
    t.rejected(hide(), 'not-now'); // Still exposed to the rats.
    expect(t.state.encounter!.turn!.actionUsed).toBe(false);
  });
  it.each(['escape', 'hide'] as const)(
    'preserves skill proficiency, Guidance and edge cancellation when using Strength to %s (#545)',
    (action) => {
      const skill = action === 'hide' ? 'stealth' : 'acrobatics';
      const hero = barbarianData(5, [{ item: 'longsword' }], {
        'species.skillful': [skill],
        'barbarian.weapon-mastery': ['dagger', 'greatsword'],
        'barbarian.weapon-mastery-4': ['club'],
      });
      const t = table(
        1,
        content({
          creatures: [hero],
          rat: { ...RAT, combat: { ...(RAT['combat'] as object), initiative: -10 } },
        }),
      );
      startFight(t);
      const base = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
      t.ok(t.player('host', { type: 'CombatAction', payload: { ...base, action: 'rage' } }));
      const state = SessionStateSchema.parse(t.state),
        actor = state.creatures[id]!,
        world = t.session.world;
      const fight = state.encounter!,
        effects = fight.effects!;
      effects.push({
        kind: 'guidance',
        creatureId: 'hero-2',
        targetId: id,
        round: 1,
        detail: skill,
      });
      const request = (primal: boolean) =>
        combatSkillCheck(
          world,
          state,
          actor,
          skill,
          action === 'escape' ? 'escape-grapple' : undefined,
          primal,
        );
      expect(request(false).modifiers[0]).toMatchObject({ value: 2 });
      expect(request(false).terms[0]?.count).toBe(1);
      expect(request(true)).toMatchObject({
        modifiers: [{ value: 3 }, { value: 3 }],
        terms: [
          { count: 2, sides: 20 },
          { count: 1, sides: 4 },
        ],
        edges: [{ label: 'Rage' }],
      });
      effects.push({ kind: 'poisoned', creatureId: 'rat-1', targetId: id, round: 1 });
      expect(request(true).terms).toEqual([
        { count: 1, sides: 20 },
        { count: 1, sides: 4 },
      ]);
      if (action === 'escape') {
        effects.push({ kind: 'grapple', dc: 1, round: 1, creatureId: 'rat-1', targetId: id });
        fight.turn!.movementLeftFeet = 0;
      } else
        for (const foe of fight.combatants.filter((c) => c.side === 'foes'))
          effects.push({ kind: 'blinded', targetId: foe.creatureId, creatureId: id, round: 1 });
      const game = createGameSession(world, state),
        copy = createGameSession(world, SessionStateSchema.parse(state));
      const previews = () =>
        PlayerViewSchema.parse(game.projectFor('host')).encounter?.turn?.escapeChecks;
      if (action === 'escape') {
        const expected = {
          athletics: combatSkillCheck(world, state, actor, 'athletics', 'escape-grapple'),
          acrobatics: request(false),
          primalAcrobatics: request(true),
        };
        expect(previews()).toEqual(expected);
        expect(game.projectFor('guest').encounter?.turn?.escapeChecks).toBeUndefined();
        expect(previews()).toEqual(expected);
        expect(game.getState()).toEqual(copy.getState());
      } else expect(previews()).toBeUndefined();
      const stealth = () =>
        PlayerViewSchema.parse(game.projectFor('host')).encounter?.turn?.hideChecks;
      if (action === 'hide') {
        expect(stealth()).toEqual({ stealth: request(false), primalStealth: request(true) });
        expect(game.projectFor('guest').encounter?.turn?.hideChecks).toBeUndefined();
        expect(game.getState()).toEqual(copy.getState());
      }
      const issuer = playerIssuer('host');
      const result = game.submit(
        issuer,
        {
          id: 'primal',
          type: 'CombatAction',
          payload: {
            ...base,
            action,
            primalKnowledge: true,
            ...(action === 'escape' ? { detail: skill } : {}),
          },
        },
        t.now,
      );
      expect(result.outcome).toBe('accepted');
      expect(
        game
          .getEventLog()
          .some(
            ({ event: e }) =>
              e.type === 'CombatActionTaken' &&
              e.payload.label.includes(
                'Primal Knowledge · Strength (' +
                  (action === 'escape' ? 'Acrobatics' : 'Stealth') +
                  ')',
              ),
          ),
      ).toBe(true);
      const rolls = game
        .getState()
        .transcript.flatMap(({ item }) =>
          item.kind === 'combat-action' && item.rollKind === 'check' ? [item.dice!] : [],
        );
      expect(rolls).toHaveLength(1);
      const rolled = rolls[0]!;
      expect(rolled.rawDice.map((d) => d.sides)).toEqual([20, 4]);
      expect(rolled.modifierTotal).toBe(6);
      expect(rolled.total).toBe(rolled.kept[0]! + rolled.kept[1]! + 6);
      expect(game.getState().encounter?.turn?.actionUsed).toBe(true);
      expect(game.projectFor('host').encounter?.turn?.primalKnowledge).toBeUndefined();
      expect(previews()).toBeUndefined();
      expect(stealth()).toBeUndefined();
      for (const batch of result.batches) copy.replay(batch);
      expect(copy.getState()).toEqual(game.getState());
    },
  );
  it.each([1, 5])(
    'spends exactly one use and a Bonus Action at level %i, restores and replays the turn',
    (level) => {
      const { t, bundle, rage, view, base } = prepared(false, level);
      const action = view().turn?.rage;
      expect(action).toEqual({ action: 'rage', left: level === 1 ? 2 : 3 });
      expect(view('guest').turn?.rage).toBeUndefined();
      t.rejected(rage('extend-rage'), 'not-now');
      const backup = restoreSession(createSaveFile(t.session), bundle);
      if (!backup.ok) throw Error(backup.problems.join(', '));
      const result = t.ok(rage());
      for (const batch of result.batches) backup.session.replay(batch);
      expect(backup.session.getState()).toEqual(t.state);
      expect(t.state.creatures[id]?.expended?.uses.rage).toBe(1);
      expect(t.state.encounter!.turn).toMatchObject({ actionUsed: false, bonusUsed: true });
      expect(view().turn?.rage).toBeUndefined();
      expect(view().spells).toEqual([]);
      expect(
        view()
          .combatants.find((c) => c.creatureId === id)
          ?.conditions?.join(' '),
      ).toContain('Rage');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
      t.rejected(rage(), 'not-now');
      t.rejected(
        t.player('host', {
          type: 'CombatAction',
          payload: { ...base(), action: 'cast', spellId: 'shield' },
        }),
        'not-now',
      );
      const nextTurn = returnTurn(t);
      const option = encounterView(t.session.world, nextTurn, 'host').turn?.rage;
      expect(option).toEqual({ action: 'extend-rage', left: level === 1 ? 1 : 2 });
      expect(activeRage(next(t, nextTurn), id)).toBeUndefined();
      const extension = combatAction.handle(
        { world: t.session.world, state: nextTurn, issuer: playerIssuer('host'), at: t.now },
        {
          id: 'renew',
          type: 'CombatAction',
          payload: {
            characterId: id,
            turnId: nextTurn.encounter!.turn!.turnId,
            action: 'extend-rage',
          },
        },
      );
      if (!extension.ok) throw Error(extension.rejection.message);
      const renewed = applyPending(nextTurn, extension.events);
      expect(renewed.encounter!.turn!.bonusUsed).toBe(true);
      expect(renewed.creatures[id]?.expended?.uses.rage).toBe(1);
      expect(activeRage(next(t, renewed), id)).toBeDefined();
      expect(renewedRage(renewed.encounter!, id)).toBeUndefined();
    },
  );
  it('does not start in Heavy armor, when depleted or after another Bonus Action', () => {
    const heavy = prepared(true);
    expect(heavy.view().turn?.rage).toBeUndefined();
    heavy.t.rejected(heavy.rage(), 'not-now');
    const { t } = prepared();
    for (const reason of ['charges', 'bonus']) {
      const state = SessionStateSchema.parse(t.state);
      if (reason === 'bonus') state.encounter!.turn!.bonusUsed = true;
      else state.creatures[id]!.expended = { hitPointsLost: 0, spellSlots: {}, uses: { rage: 3 } };
      expect(encounterView(t.session.world, state, 'host').turn?.rage).toBeUndefined();
      const result = combatAction.handle(
        { world: t.session.world, state, issuer: playerIssuer('host'), at: t.now },
        {
          id: 'try',
          type: 'CombatAction',
          payload: { characterId: id, turnId: state.encounter!.turn!.turnId, action: 'rage' },
        },
      );
      expect(result.ok).toBe(false);
    }
  });
  it('drops only the actor’s Concentration on entry and blocks an otherwise available spell', () => {
    const { t } = prepared();
    const state = SessionStateSchema.parse(t.state);
    state.encounter!.effects = ['hero-1', 'hero-2'].map((creatureId) => ({
      kind: 'bless' as const,
      creatureId,
      targetId: 'hero-2',
      round: 1,
      concentration: true,
    }));
    const result = combatAction.handle(
      { state, world: t.session.world, issuer: playerIssuer('host'), at: t.now },
      {
        id: 'begin-rage',
        type: 'CombatAction',
        payload: { characterId: id, turnId: state.encounter!.turn!.turnId, action: 'rage' },
      },
    );
    if (!result.ok) throw Error(result.rejection.message);
    const entered = applyPending(state, result.events);
    expect(
      entered.encounter!.effects?.filter((e) => e.concentration).map((e) => e.creatureId),
    ).toEqual(['hero-2']);
    const wizardTable = table(
      1,
      content({
        creatures: [
          {
            ...wizard,
            id: 'hero',
            character: {
              ...wizard.character,
              equipment: [{ item: 'spellbook' }, { item: 'quarterstaff' }],
            },
          },
        ],
      }),
    );
    startFight(wizardTable);
    const caster = SessionStateSchema.parse(wizardTable.state);
    const world = wizardTable.session.world;
    const spell = encounterView(world, caster, 'host').spells!.find(
      (s) => s.id === 'magic-missile',
    )!;
    expect(spell).toBeDefined();
    caster.encounter!.effects = [activeRage(entered, id)!];
    expect(encounterView(world, caster, 'host').spells).toEqual([]);
    const blocked = combatAction.handle(
      { state: caster, world, issuer: playerIssuer('host'), at: t.now },
      {
        id: 'blocked',
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: caster.encounter!.turn!.turnId,
          action: 'cast',
          targetId: 'rat-1',
          spellId: spell.id,
          source: spell.source,
          level: 1,
        },
      },
    );
    expect(blocked).toMatchObject({
      ok: false,
      rejection: { message: 'You cannot cast a spell during Rage.' },
    });
  });
  it('applies physical Resistance once, combines Strength edges normally, and drops on paralysis', () => {
    const { t, rage } = prepared();
    t.ok(rage());
    const state = SessionStateSchema.parse(t.state),
      actor = state.creatures[id]!,
      world = t.session.world;
    const defenses = rageDefenses(state, id, { resistances: ['piercing'], immunities: ['cold'] });
    for (const kind of ['piercing', 'slashing', 'bludgeoning'] as const)
      expect(damageAfterDefenses(9, kind, defenses)).toBe(4);
    expect(damageAfterDefenses(9, 'fire', defenses)).toBe(9);
    expect(damageAfterDefenses(9, 'cold', defenses)).toBe(0);
    expect(savingThrowRequest(world, state, actor, 'strength')).toMatchObject({
      terms: [{ count: 2, sides: 20 }],
      edges: [{ label: 'Rage' }],
    });
    expect(combatSkillCheck(world, state, actor, 'athletics').terms[0]?.count).toBe(2);
    expect(combatSkillCheck(world, state, actor, 'acrobatics').terms[0]?.count).toBe(1);
    state.encounter!.effects!.push({
      kind: 'poisoned',
      creatureId: 'rat-1',
      targetId: id,
      round: 1,
    });
    expect(combatSkillCheck(world, state, actor, 'athletics').terms[0]?.count).toBe(1);
    t.ok(
      t.player('host', {
        type: 'SetCombatCondition',
        payload: {
          targetId: id,
          turnId: t.state.encounter!.turn!.turnId,
          condition: 'paralyzed',
          active: true,
        },
      }),
    );
    expect(activeRage(t.state, id)).toBeUndefined();
    expect(rageDefenses(t.state, id, undefined)).toBeUndefined();
  });
  it.each([
    ['piercing', 2],
    ['slashing', 2],
    ['bludgeoning', 2],
    ['fire', 5],
  ] as const)('settles a %s opportunity hit through the full damage path', (type, amount) => {
    const hero = barbarianData(5, [{ item: 'longsword' }], {
      'barbarian.weapon-mastery': ['dagger', 'greatsword'],
      'barbarian.weapon-mastery-4': ['club'],
    });
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as object),
        attacks: [
          { id: 'bite', name: 'Bite', type: 'melee', bonus: 20, damage: { average: 5, type } },
        ],
      },
    };
    const bundle = content({ creatures: [hero], rat }),
      t = table(3, bundle);
    startFight(t);
    const base = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    t.ok(t.player('host', { type: 'CombatAction', payload: { ...base, action: 'rage' } }));
    for (const col of [3, 2])
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...base, destination: { col, row: 2 } },
        }),
      );
    const hit = t.session
      .getEventLog()
      .find((r) => r.event.type === 'DamageDealt' && r.event.payload.targetId === id);
    expect(hit?.event.payload).toMatchObject({ damageType: type, amount, hitPointsLost: amount });
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState()).toEqual(t.state);
  });
  it('adds two only to Strength damage, without attack Advantage or critical doubling', () => {
    const { t, view, rage, approach, strike } = prepared();
    const weapon = (attack: string) => view().attacks.find((a) => a.attackId === attack)!;
    const ranged = weapon('shortbow').damage;
    t.ok(rage());
    expect(weapon('shortbow').damage).toBe(ranged);
    expect(weapon('longsword').damage).toContain('+ 5');
    expect(weapon('longsword').twoHandedDamage).toContain('+ 5');
    approach();
    strike('longsword');
    expect(t.state.encounter!.roll?.request.terms[0]?.count).toBe(1);
    rollPending(t, { method: 'manual', dice: [{ sides: 20, value: 20 }] });
    const damage = t.state.encounter!.roll!.request;
    expect(damage.modifiers.filter((m) => m.label === 'Rage')).toEqual([
      { label: 'Rage', value: 2, provenance: 'srd-5.2.1' },
    ]);
    const hit = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 8, value: 1 },
        { sides: 8, value: 1 },
      ],
    });
    expect(
      hit.batches.flatMap((b) => b.events.map((e) => e.event)).find((e) => e.type === 'DamageDealt')
        ?.payload,
    ).toMatchObject({ amount: 7 });
    expect(weapon('unarmed-strike').damage).toBe('6 bludgeoning');
    strike('unarmed-strike');
    const punch = rollPending(t, { method: 'manual', dice: [{ sides: 20, value: 16 }] });
    expect(
      punch.batches
        .flatMap((b) => b.events.map((e) => e.event))
        .find((e) => e.type === 'DamageDealt')?.payload,
    ).toMatchObject({ amount: 6 });
  });
  it.each(['trip', 'miss'])(
    'extends on a forced save or attack roll (%s), once and within the cap',
    (how) => {
      const { t, approach, rage } = prepared();
      approach();
      t.ok(rage());
      const state = returnTurn(t);
      const game = createGameSession(t.session.world, state);
      const issuer = playerIssuer('host'),
        base = { characterId: id, turnId: state.encounter!.turn!.turnId, targetId: 'rat-1' };
      if (how === 'trip')
        expect(
          game.submit(
            issuer,
            { id: 'trip', type: 'CombatAction', payload: { ...base, action: 'trip' } },
            t.now,
          ).outcome,
        ).toBe('accepted');
      else {
        expect(
          game.submit(
            issuer,
            { id: 'attack', type: 'CombatAttack', payload: { ...base, attackId: 'longsword' } },
            t.now,
          ).outcome,
        ).toBe('accepted');
        const pending = game.getState().encounter!.roll!;
        expect(
          game.submit(
            issuer,
            {
              id: 'miss',
              type: 'RollCombat',
              payload: {
                characterId: id,
                rollId: pending.rollId,
                input: { method: 'manual', dice: [{ sides: 20, value: 1 }] },
              },
            },
            t.now,
          ).outcome,
        ).toBe('accepted');
      }
      const renewed = game.getState();
      expect(renewed.encounter!.turn?.bonusUsed).toBeFalsy();
      expect(activeRage(renewed, id)?.value).toBe(2);
      expect(activeRage(next(t, renewed), id)).toBeDefined();
      const last = SessionStateSchema.parse(renewed).encounter!;
      last.round = 100;
      last.effects!.find((e) => e.kind === 'rage')!.value = 99;
      expect(renewedRage(last, id)).toBeUndefined();
      expect(effectsAtTurn(last, id, 101)?.some((e) => e.kind === 'rage')).toBeFalsy();
    },
  );
});

describe('Berserker Frenzy (#534)', () => {
  const id = 'hero-1';
  function setup(level = 5, seed = 1) {
    const hero = barbarianData(
      level,
      [{ item: 'longsword' }, { item: 'shortbow' }, { item: 'arrows' }],
      {
        'barbarian.weapon-mastery': ['dagger', 'greatsword'],
        ...(level >= 4 ? { 'barbarian.weapon-mastery-4': ['club'] } : {}),
      },
    );
    const bundle = content({
      creatures: [hero],
      rat: { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 60, initiative: -10 } },
    });
    const t = table(seed, bundle);
    startFight(t, { 'hero-1': 20, 'hero-2': 19 });
    const base = () => ({ characterId: id, turnId: t.state.encounter!.turn!.turnId });
    const rage = () =>
      t.ok(t.player('host', { type: 'CombatAction', payload: { ...base(), action: 'rage' } }));
    const approach = () =>
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...base(), destination: { col: 3, row: 2 } },
        }),
      );
    const hit = (value: number, reckless: boolean, attackId = 'longsword', savage = false) => {
      t.ok(
        t.player('host', {
          type: 'CombatAttack',
          payload: {
            ...base(),
            targetId: 'rat-1',
            attackId,
            ...(reckless ? { reckless: true as const } : {}),
            ...(savage ? { savageAttacker: true as const } : {}),
          },
        }),
      );
      const count = t.state.encounter!.roll!.request.terms[0]!.count;
      return rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 20 as const, value })),
      });
    };
    const damage = (value = 1) => {
      const request = t.state.encounter!.roll!.request;
      expect(request.purpose).toBe('damage');
      return rollPending(t, {
        method: 'manual',
        dice: request.terms.flatMap((term) =>
          Array.from({ length: term.count }, () => ({ sides: term.sides, value })),
        ),
      });
    };
    return { t, bundle, rage, approach, hit, damage };
  }
  it('refreshes Frenzy on a new turn and requires a fresh Reckless Attack declaration', () => {
    const { t, rage, approach, hit, damage } = setup();
    approach();
    rage();
    hit(16, true);
    damage();
    const first = t.state.encounter!.turn!;
    expect(first.frenzyUsed).toBe(true);
    t.ok(t.player('host', { type: 'EndTurn', payload: { characterId: id, turnId: first.turnId } }));
    untilTurnOf(t, id);
    const second = t.state.encounter!.turn!;
    expect(second.creatureId).toBe(id);
    expect(second.turnId).not.toBe(first.turnId);
    expect(second.frenzyUsed).toBeUndefined();
    expect(activeRage(t.state, id)).toBeDefined();
    expect(
      t.state.encounter!.effects?.some((e) => e.kind === 'reckless' && e.targetId === id),
    ).toBe(false);
    hit(16, true);
    expect(t.state.encounter!.turn!.frenzyUsed).toBe(true);
    expect(t.state.encounter!.roll!.request.terms).toEqual([
      { count: 1, sides: 8 },
      { count: 2, sides: 6 },
    ]);
  });
  it('keeps Rage and Reckless Attack on a successful off-turn Opportunity Attack without Frenzy', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { t, rage, hit } = setup(5, seed);
      rage();
      hit(1, true, 'shortbow');
      const first = t.state.encounter!.turn!;
      t.ok(
        t.player('host', { type: 'EndTurn', payload: { characterId: id, turnId: first.turnId } }),
      );
      // Only automated opponents make Opportunity Attacks. Put this
      // combatant on the opposing side in a copy of the new turn.
      const state = SessionStateSchema.parse(t.state),
        fight = state.encounter!,
        turn = fight.turn!;
      expect(turn.creatureId).toBe('hero-2');
      expect(turn.turnId).not.toBe(first.turnId);
      expect(activeRage(state, id)).toBeDefined();
      expect(fight.effects?.find((e) => e.kind === 'reckless' && e.targetId === id)?.source).toBe(
        'rage',
      );
      fight.combatants.find((c) => c.creatureId === id)!.side = 'foes';
      state.creatures[id]!.controlledBy = null;
      state.creatures[id]!.faction = 'hostile';
      const game = createGameSession(t.session.world, state);
      const result = game.submit(
        playerIssuer('guest'),
        {
          id: 'leave-reach',
          type: 'MoveCharacter',
          payload: {
            characterId: turn.creatureId,
            turnId: turn.turnId,
            destination: { col: 3, row: 1 },
          },
        },
        t.now,
      );
      expect(result.outcome).toBe('accepted');
      const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
      const attack = events.find((e) => e.type === 'AttackRolled' && e.payload.attackerId === id);
      if (attack?.type !== 'AttackRolled') throw Error('Expected an Opportunity Attack');
      expect(attack.payload).toMatchObject({
        reaction: true,
        targetId: 'hero-2',
        attackId: 'longsword',
      });
      if (!attack.payload.hit) continue;
      expect(attack.payload.frenzyDice).toBeUndefined();
      expect(attack.payload.attackName).not.toContain('Frenzy');
      expect(game.getState().encounter?.turn?.frenzyUsed).toBeUndefined();
      return;
    }
    throw Error('Expected a successful Opportunity Attack');
  });
  it('adds one set after both Savage Attacker sets, records use on the hit and restores the pending damage', () => {
    const { t, bundle, rage, approach, hit, damage } = setup();
    approach();
    rage();
    const result = hit(16, true, 'longsword', true);
    expect(
      result.batches
        .flatMap((b) => b.events.map((e) => e.event))
        .find((e) => e.type === 'AttackRolled')?.payload,
    ).toMatchObject({ frenzyDice: 2 });
    expect(t.state.encounter!.turn?.frenzyUsed).toBe(true);
    const pending = t.state.encounter!.roll!;
    expect(pending.attackName).toContain('Frenzy (2d6)');
    expect(pending.request.terms).toEqual([
      { count: 1, sides: 8 },
      { count: 1, sides: 8 },
      { count: 2, sides: 6 },
    ]);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState()).toEqual(t.state);
    const dealt = damage(2);
    expect(
      dealt.batches
        .flatMap((b) => b.events.map((e) => e.event))
        .find((e) => e.type === 'DamageDealt')?.payload,
    ).toMatchObject({ amount: 11, damageType: 'slashing' });
    for (const batch of dealt.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    hit(20, false);
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 2, sides: 8 }]);
    expect(t.state.encounter!.roll!.attackName).not.toContain('Frenzy');
  });
  it.each(['miss', 'archery'])(
    'allows a later Strength hit after %s, and only doubles dice on an unarmed critical',
    (first) => {
      const { t, approach, hit, rage, damage } = setup();
      rage();
      if (first === 'archery') {
        hit(16, true, 'shortbow');
        expect(t.state.encounter!.roll!.attackName).not.toContain('Frenzy');
        damage();
        approach();
      } else {
        approach();
        hit(1, true);
      }
      expect(t.state.encounter!.turn?.frenzyUsed).toBeUndefined();
      hit(20, false, 'unarmed-strike');
      expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 4, sides: 6 }]);
      const blow = damage(3);
      expect(
        blow.batches
          .flatMap((b) => b.events.map((e) => e.event))
          .find((e) => e.type === 'DamageDealt')?.payload,
      ).toMatchObject({ amount: 18, critical: true, damageType: 'bludgeoning' });
    },
  );
  it('grants the extra dice at level three, doubles them on a critical and leaves the Rage bonus flat', () => {
    const { t, approach, hit, rage, damage } = setup(3);
    approach();
    rage();
    hit(20, true);
    expect(t.state.encounter!.roll!.request.terms).toEqual([
      { count: 2, sides: 8 },
      { count: 4, sides: 6 },
    ]);
    const dealt = damage(2);
    expect(
      dealt.batches
        .flatMap((b) => b.events.map((e) => e.event))
        .find((e) => e.type === 'DamageDealt')?.payload,
    ).toMatchObject({ amount: 17, critical: true });
  });
  it.each(['level two', 'no Rage', 'late Rage', 'ordinary attack'])('excludes %s', (reason) => {
    const { t, approach, hit, rage } = setup(reason === 'level two' ? 2 : 5);
    approach();
    if (reason === 'late Rage') hit(1, true);
    if (reason !== 'no Rage') rage();
    hit(16, reason !== 'ordinary attack' && reason !== 'late Rage');
    expect(t.state.encounter!.turn?.frenzyUsed).toBeUndefined();
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 1, sides: 8 }]);
  });
});
describe('Reckless Attack (#344)', () => {
  const id = 'hero-1';
  function ready(level = 5) {
    const fighter = barbarianData(
      level,
      [{ item: 'longsword' }, { item: 'shortbow' }, { item: 'arrows' }],
      {
        'barbarian.weapon-mastery': ['dagger', 'greatsword'],
        ...(level >= 4 ? { 'barbarian.weapon-mastery-4': ['club'] } : {}),
      },
    );
    const bundle = content({ creatures: [fighter] });
    const t = table(1, bundle);
    startFight(t);
    const payload = { characterId: id, ...turnOf(t, id) };
    const strike = (reckless = true, attackId = 'longsword') =>
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          targetId: 'rat-1',
          attackId,
          ...(reckless ? { reckless: true as const } : {}),
        },
      });
    const can = (who = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn?.canReckless;
    const approach = () =>
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...payload, destination: { col: 3, row: 2 } },
        }),
      );
    return { t, bundle, can, strike, approach };
  }
  it('commits the tradeoff on a miss and keeps it through Extra Attack, replay and restore', () => {
    const { t, bundle, can, strike, approach } = ready();
    expect(can()).toBe(true);
    expect(can('guest')).toBeUndefined();
    t.rejected(strike(), 'unreachable');
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'reckless')).toBeFalsy();
    approach();
    const before = t.state;
    t.ok(strike());
    expect(t.state.encounter?.roll?.request.terms[0]?.count).toBe(2);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const miss = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 1 },
        { sides: 20, value: 1 },
      ],
    });
    for (const batch of miss.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(
      t.session
        .getEventLog()
        .filter((r) => r.event.seq > before.lastSeq)
        .map((r) => r.event)
        .reduce(applyEvent, before),
    ).toEqual(t.state);
    expect(can()).toBeUndefined();
    const world = t.session.world,
      actor = t.state.creatures[id]!,
      rat = t.state.creatures['rat-1']!;
    const edges = (who: typeof actor, target: typeof actor, weapon: string) =>
      attackEdges(world, t.state, who, target, findAttack(world, who, weapon)!);
    expect(edges(actor, rat, 'shortbow').some((e) => e.label === 'Reckless Attack')).toBe(false);
    expect(edges(actor, rat, 'unarmed-strike').some((e) => e.label === 'Reckless Attack')).toBe(
      true,
    );
    expect(edges(rat, actor, 'bite').some((e) => e.label === 'Reckless target')).toBe(true);
    const encounter = t.state.encounter!;
    expect(
      effectsAtTurn(encounter, 'rat-1', encounter.round)?.some((e) => e.kind === 'reckless'),
    ).toBe(true);
    expect(
      effectsAtTurn(encounter, id, encounter.round + 1)?.some((e) => e.kind === 'reckless'),
    ).toBe(false);
    t.rejected(strike(), 'not-now');
    t.ok(strike(false));
    expect(t.state.encounter?.roll?.request.terms[0]?.count).toBe(2);
  });
  it('cannot opt in after a first ordinary attack or before level two', () => {
    const low = ready(1);
    low.approach();
    expect(low.can()).toBeUndefined();
    low.t.rejected(low.strike(), 'not-now');
    const { t, approach, strike, can } = ready();
    approach();
    t.ok(strike(false));
    rollPending(t, d20(1));
    expect(can()).toBeUndefined();
    t.rejected(strike(), 'not-now');
  });
  it('cancels Disadvantage without removing the risk', () => {
    const { t, approach, strike } = ready(2);
    approach();
    (t.state.encounter!.effects ??= []).push({
      kind: 'poisoned',
      creatureId: id,
      targetId: id,
      round: 1,
    });
    t.ok(strike());
    expect(t.state.encounter?.roll?.request.terms[0]?.count).toBe(1);
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'reckless')).toBe(true);
  });
});

describe('Physical saving throws (#287)', () => {
  const id = 'hero-1';
  function barbarian(level: number, equipped = false) {
    const hero = barbarianData(level, [{ item: 'chain-mail', equipped }], {
      'barbarian.weapon-mastery': ['dagger', 'club'],
    });
    return table(1, content({ creatures: [hero] }));
  }
  function request(
    t: Table,
    ability: 'dexterity' | 'strength' | 'wisdom' = 'dexterity',
    state = t.state,
    who = id,
  ) {
    const roll = savingThrowRequest(t.session.world, state, state.creatures[who]!, ability);
    if (typeof roll === 'string') throw Error(roll);
    return roll;
  }

  it('applies Danger Sense at level two and only on Dexterity saves', () => {
    expect(request(barbarian(1)).terms[0]?.count).toBe(1);
    const t = barbarian(2);
    expect(request(t)).toMatchObject({
      purpose: 'saving-throw',
      terms: [{ count: 2, keep: { which: 'highest' } }],
      edges: [{ label: 'Danger Sense', provenance: 'srd-5.2.1' }],
    });
    expect(request(t, 'strength').edges).toBeUndefined();
    expect(request(t, 'wisdom').edges).toBeUndefined();
  });

  it('recomputes physical penalties on equipping armor and leaves Stealth out of saves', () => {
    const t = barbarian(2);
    const mail = gearOf(t.session.world, t.state.creatures[id]!)[0]!;
    const wear = (equipped: boolean) =>
      t.ok(
        t.player('host', {
          type: 'EquipItem',
          payload: {
            characterId: id,
            seq: t.state.lastSeq,
            item: { kind: 'item', instanceId: mail.instanceId },
            equipped,
          },
        }),
      );
    wear(true);
    expect(request(t, 'strength').terms[0]).toMatchObject({ count: 2, keep: { which: 'lowest' } });
    const dex = request(t);
    expect(dex.edges?.map((e) => e.effect)).toEqual(['disadvantage', 'advantage']);
    expect(dex.terms).toEqual([{ count: 1, sides: 20 }]);
    expect(request(t, 'wisdom').edges).toBeUndefined();
    expect(request(t, 'dexterity', t.state, 'hero-2').edges).toBeUndefined();
    wear(false);
    expect(request(t).terms[0]?.keep?.which).toBe('highest');
  });

  it('checks Speed rather than movement left for Dodge and keeps Bless separate', () => {
    const t = barbarian(2);
    startFight(t);
    const state = SessionStateSchema.parse(t.state);
    state.encounter!.turn!.movementLeftFeet = 0;
    state.encounter!.effects = (['dodge', 'bless'] as const).map((kind) => ({
      kind,
      creatureId: id,
      targetId: id,
      round: 1,
    }));
    const roll = request(t, 'dexterity', state);
    expect(roll.edges?.map((e) => e.label)).toEqual(['Danger Sense', 'Dodge']);
    expect(roll.terms).toEqual([
      { sides: 20, count: 2, keep: { which: 'highest', count: 1 } },
      { sides: 4, count: 1 },
    ]);
    state.encounter!.effects.push({ kind: 'grapple', creatureId: 'rat-1', targetId: id, round: 1 });
    expect(request(t, 'dexterity', state).edges?.map((e) => e.label)).toEqual(['Danger Sense']);
    state.encounter!.effects.pop();
    state.creatures[id]!.exhaustion = 5;
    state.encounter!.effects.push({
      kind: 'ray-of-frost',
      creatureId: 'rat-1',
      targetId: id,
      round: 1,
    });
    expect(request(t, 'dexterity', state).edges?.map((e) => e.label)).toEqual(['Danger Sense']);
  });

  it('fails unconscious physical saves before rolling, even with Danger Sense', () => {
    const t = barbarian(2);
    const state = SessionStateSchema.parse(t.state);
    const target = state.creatures[id]!;
    target.effects.push('knocked-out');
    for (const ability of ['strength', 'dexterity'] as const) {
      const events: never[] = [];
      expect(save(t.session.world, state, target, ability, -10, events)).toEqual({
        total: 'automatic failure (Unconscious)',
        success: false,
      });
      expect(events).toEqual([]);
    }
    expect(request(t, 'wisdom', state).purpose).toBe('saving-throw');
  });
});

describe('Extra Attack and Tactical Shift (#285, #328)', () => {
  function ready(level = 5, rough = false, hurt = 0) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level }],
        equipment: [
          'shortsword',
          'dagger',
          'shortbow',
          'arrows',
          'light-crossbow',
          'bolts',
          'arcane-focus-staff',
        ].map((item) => ({ item })),
        choices: {
          ...base.choices,
          'fighter.weapon-mastery': ['shortsword', 'dagger', 'shortbow'],
          'fighter.weapon-mastery-4': ['light-crossbow'],
          'fighter.subclass': 'champion',
          'fighter.feat-4': 'ability-score-improvement',
          'fighter.feat-4.increase': { strength: 2 },
        },
      },
    };
    const adventure = arena();
    if (rough) {
      const [location] = adventure.locations as { map: Record<string, unknown> }[];
      location!.map.difficultTerrain = [
        [2, 1],
        [2, 2],
        [2, 3],
        [3, 1],
        [3, 2],
        [3, 3],
      ];
    }
    const bundle = content({ creatures: [fighter], adventure });
    const t = table(1, bundle);
    const id = 'hero-2';
    if (hurt)
      t.ok(
        t.player('guest', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'hit-points' }, expended: hurt },
        }),
      );
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const turn = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    const strike = (attackId: string, targetId = 'rat-1', bonusAttack = false) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: { ...turn, attackId, targetId, bonusAttack },
      });
    const miss = () => {
      const count = t.state.encounter!.roll!.request.terms[0]!.count;
      rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 20 as const, value: 1 })),
      });
    };
    const surge = () =>
      t.player('guest', { type: 'CombatAction', payload: { ...turn, action: 'action-surge' } });
    const move = () =>
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...turn, destination: { col: 3, row: 2 } },
      });
    const view = () => PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!;
    return { t, bundle, turn, strike, miss, surge, move, view };
  }

  function secondWind(
    { t, turn }: ReturnType<typeof ready>,
    col: number,
    row: number,
    who = 'guest',
    turnId = turn.turnId,
  ) {
    return t.player(who, {
      type: 'CombatAction',
      payload: { ...turn, turnId, action: 'second-wind', destination: { col, row } },
    });
  }
  function athlete(
    game: ReturnType<typeof ready>,
    id: number,
    col: number,
    row: number,
    who = 'guest',
  ) {
    return game.t.player(who, {
      type: 'CombatAction',
      payload: {
        ...game.turn,
        action: 'remarkable-athlete',
        criticalMoveId: id,
        destination: { col, row },
      },
    });
  }
  function strikeFace(game: ReturnType<typeof ready>, face: number, attack = 'shortsword') {
    game.t.ok(game.strike(attack));
    const count = game.t.state.encounter!.roll!.request.terms[0]!.count;
    rollPending(game.t, {
      method: 'manual',
      dice: Array.from({ length: count }, () => ({ sides: 20 as const, value: face })),
    });
  }
  function dealMinimum(game: ReturnType<typeof ready>) {
    const roll = game.t.state.encounter!.roll!;
    expect(roll.kind).toBe('damage');
    rollPending(game.t, {
      method: 'manual',
      dice: roll.request.terms.flatMap((term) =>
        Array.from({ length: term.count }, () => ({ sides: term.sides, value: 1 })),
      ),
    });
  }
  it.each([19, 20])('offers a protected move only after critical damage on %i (#462)', (face) => {
    const game = ready(),
      { t, view, move, bundle } = game;
    t.ok(move());
    t.rejected(athlete(game, 1, 1, 1), 'not-now');
    strikeFace(game, face);
    expect(view().turn!.criticalMove).toBeUndefined();
    t.rejected(athlete(game, 1, 1, 1), 'not-now');
    dealMinimum(game);
    const offer = view().turn!.criticalMove!;
    expect(offer).toMatchObject({ feet: 15 });
    expect(t.session.projectFor('host').encounter!.turn!.criticalMove).toBeUndefined();
    const before = t.state;
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.projectFor('guest').encounter!.turn!.criticalMove).toEqual(offer);
    const left = view().turn!;
    t.rejected(athlete(game, offer.id, 1, 1, 'host'), 'not-authorized');
    t.rejected(athlete(game, offer.id + 1, 1, 1), 'not-now');
    t.rejected(athlete(game, offer.id, 1, 2), 'occupied');
    expect(t.state).toEqual(before);
    t.ok(athlete(game, offer.id, 1, 1));
    const events = t.session
      .getEventLog()
      .filter(({ event }) => event.seq > before.lastSeq)
      .map(({ event }) => event);
    expect(events.find((e) => e.type === 'CreatureMoved')?.payload).toMatchObject({
      athleteMove: true,
      distanceFeet: 10,
    });
    expect(events.some((e) => e.type === 'AttackRolled')).toBe(false);
    expect(events.reduce(applyEvent, before)).toEqual(t.state);
    expect(view().turn!.criticalMove).toBeUndefined();
    expect(view().turn).toMatchObject({
      movementLeftFeet: 20,
      extraAttacks: 1,
      secondWind: left.secondWind,
    });
    expect(view().turn!.bonusUsed).toBeFalsy();
    t.rejected(athlete(game, offer.id, 2, 1), 'not-now');
  });
  it('counts difficult terrain without requiring level five, a bonus action or Second Wind', () => {
    const game = ready(4, true);
    strikeFace(game, 20, 'shortbow');
    dealMinimum(game);
    const { t, view } = game;
    const offer = view().turn!.criticalMove!;
    expect(view().turn!.tacticalShiftFeet).toBeUndefined();
    t.rejected(athlete(game, offer.id, 3, 2), 'out-of-bounds');
    t.ok(athlete(game, offer.id, 2, 2));
    expect(view().turn!.movementLeftFeet).toBe(30);
  });
  it('declines a critical move on a standalone Dash after Surge and Extra Attack (#462)', () => {
    const game = ready();
    const { t, view, turn, surge } = game;
    strikeFace(game, 1, 'shortbow');
    t.ok(surge());
    strikeFace(game, 20, 'shortbow');
    dealMinimum(game);
    expect(view().turn!.actionUsed).toBe(false);
    const offer = view().turn!.criticalMove!;
    expect(offer.feet).toBe(15);
    t.ok(t.player('guest', { type: 'CombatDash', payload: turn }));
    expect(view().turn!.movementLeftFeet).toBe(60);
    expect(view().turn!.criticalMove).toBeUndefined();
    t.rejected(athlete(game, offer.id, 2, 1), 'not-now');
  });
  it.each(['miss', 'ordinary', 'move', 'surge', 'new hit'] as const)(
    'cannot bank a critical move across %s',
    (kind) => {
      const game = ready(),
        { t, view } = game;
      strikeFace(game, kind === 'miss' ? 1 : kind === 'ordinary' ? 15 : 20, 'shortbow');
      if (kind !== 'miss') dealMinimum(game);
      if (kind === 'miss' || kind === 'ordinary') {
        expect(view().turn!.criticalMove).toBeUndefined();
        t.rejected(athlete(game, t.state.lastSeq, 2, 2), 'not-now');
        return;
      }
      const first = view().turn!.criticalMove!;
      if (kind === 'move') t.ok(game.move());
      if (kind === 'surge') t.ok(game.surge());
      if (kind === 'new hit') {
        strikeFace(game, 20, 'shortbow');
        expect(view().turn!.criticalMove).toBeUndefined();
        dealMinimum(game);
        expect(view().turn!.criticalMove!.id).not.toBe(first.id);
      } else expect(view().turn!.criticalMove).toBeUndefined();
      t.rejected(athlete(game, first.id, 2, 1), 'not-now');
    },
  );

  it('spends a Bonus Action and one use, shifts past foes and heals without spending movement twice', () => {
    const game = ready(5, false, 6);
    const { t, view, move, bundle, turn } = game;
    t.ok(move());
    const before = t.state;
    expect(view().turn).toMatchObject({ tacticalShiftFeet: 15, movementLeftFeet: 20 });
    expect(
      PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.turn?.tacticalShiftFeet,
    ).toBeUndefined();
    t.ok(secondWind(game, 1, 1));
    const committed = t.session
      .getEventLog()
      .filter(({ event }) => event.seq > before.lastSeq)
      .map(({ event }) => event);
    expect(committed.map((e) => e.type)).not.toContain('AttackRolled');
    expect(committed.find((e) => e.type === 'CreatureMoved')?.payload).toMatchObject({
      entityId: 'hero-2',
      distanceFeet: 10,
      tacticalShift: true,
    });
    expect(view().turn).toMatchObject({ movementLeftFeet: 20, bonusUsed: true, actionUsed: false });
    expect(view().turn?.tacticalShiftFeet).toBeUndefined();
    expect(t.state.encounter?.roll).toMatchObject({ kind: 'healing', creatureId: 'hero-2' });
    expect(committed.reduce(applyEvent, before)).toEqual(t.state);
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    expect(restored.session.getState()).toEqual(t.state);
    rollPending(t, { method: 'manual', dice: [{ sides: 10, value: 1 }] });
    expect(t.state.creatures['hero-2']?.expended).toMatchObject({
      hitPointsLost: 0,
      uses: { 'second-wind': 1 },
    });
    t.rejected(secondWind(game, 2, 1), 'not-now');
    // Leaving the same foes again without Tactical Shift still provokes.
    t.ok(move());
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...turn, destination: { col: 1, row: 1 } },
      }),
    );
    expect(
      t.session
        .getEventLog()
        .some(({ event }) => event.seq > before.lastSeq && event.type === 'AttackRolled'),
    ).toBe(true);
  });

  it('prices terrain before spending, rejects stale or occupied destinations, and can shift at full HP', () => {
    const game = ready(5, true);
    const { t, view, turn } = game;
    const before = t.state;
    t.rejected(secondWind(game, 3, 2), 'out-of-bounds');
    t.rejected(secondWind(game, 1, 2), 'occupied');
    t.rejected(secondWind(game, 2, 2, 'host'), 'not-authorized');
    t.rejected(secondWind(game, 2, 2, 'guest', turn.turnId + 1), 'not-your-turn');
    expect(t.state).toEqual(before);
    t.ok(secondWind(game, 2, 2));
    expect(view().roll).toBeNull();
    expect(view().turn).toMatchObject({ movementLeftFeet: 30, bonusUsed: true, secondWind: 2 });
    expect(t.state.creatures['hero-2']?.expended?.uses['second-wind']).toBe(1);
  });

  it('allows a separate shift after all normal movement, never before Fighter level five', () => {
    const low = ready(4, false, 5);
    expect(low.view().turn?.tacticalShiftFeet).toBeUndefined();
    low.t.rejected(secondWind(low, 2, 1), 'not-now');
    expect(low.view().turn?.bonusUsed).toBeFalsy();
    const game = ready();
    const { t, turn, view } = game;
    for (const col of [2, 1, 2, 1, 2, 1])
      t.ok(
        t.player('guest', {
          type: 'MoveCharacter',
          payload: { ...turn, destination: { col, row: 1 } },
        }),
      );
    expect(view().turn?.movementLeftFeet).toBe(0);
    t.ok(secondWind(game, 3, 2));
    expect(view().turn?.movementLeftFeet).toBe(0);
  });

  it('allows movement and a change of target on a miss, without refreshing Dash or Dodge', () => {
    const { t, bundle, turn, strike, miss, move, view } = ready();
    t.ok(strike('shortbow'));
    miss();
    expect(view().turn).toMatchObject({ actionUsed: true, extraAttacks: 1 });
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState()).toEqual(t.state);
    t.rejected(t.player('guest', { type: 'CombatDash', payload: turn }), 'not-your-turn');
    t.rejected(
      t.player('guest', { type: 'CombatAction', payload: { ...turn, action: 'dodge' } }),
      'not-your-turn',
    );
    t.rejected(strike('shortsword'), 'unreachable');
    t.ok(move());
    expect(view().attacks.find((a) => a.attackId === 'unarmed-strike')?.extraAttack).toBe(true);
    t.ok(strike('unarmed-strike', 'rat-2'));
    miss();
    expect(view().turn?.extraAttacks).toBeUndefined();
    t.rejected(strike('shortsword'), 'not-your-turn');
  });

  it('restores the remaining maneuver after a strike with a focus used as a quarterstaff', () => {
    const { t, bundle, strike, miss, move, view } = ready();
    t.ok(move());
    t.ok(strike('quarterstaff'));
    miss();
    expect(view().turn?.extraAttacks).toBe(1);
    const restored = restoreSession(createSaveFile(t.session), bundle);
    expect(restored.ok && restored.session.getState().encounter?.turn?.extraAttacks).toEqual([
      'quarterstaff',
    ]);
  });

  it.each(['grapple', 'trip', 'shove'] as const)(
    'can use %s first, then change targets for the second strike',
    (action) => {
      const { t, turn, move, strike, miss, view } = ready();
      const contest = () =>
        t.player('guest', {
          type: 'CombatAction',
          payload: { ...turn, action, targetId: 'rat-1' },
        });
      t.rejected(contest(), 'unreachable');
      expect(view().turn?.actionUsed).toBe(false);
      t.ok(move());
      t.ok(contest());
      expect(view().turn).toMatchObject({ actionUsed: true, extraAttacks: 1 });
      t.ok(strike('shortsword', 'rat-2'));
      miss();
      t.rejected(contest(), 'not-now');
    },
  );
  it('can trade a follow-up for an unarmed option but not for Help or Hide', () => {
    const { t, turn, move, strike, miss, view, surge } = ready();
    const act = (action: 'hide' | 'help' | 'grapple', targetId?: string) =>
      t.player('guest', {
        type: 'CombatAction',
        payload: { ...turn, action, targetId },
      });
    t.ok(strike('shortbow'));
    miss();
    t.rejected(act('grapple', 'rat-1'), 'unreachable');
    t.ok(move());
    t.rejected(act('hide'), 'not-now');
    t.rejected(act('help', 'rat-1'), 'not-your-turn');
    expect(view().turn?.extraAttacks).toBe(1);
    t.ok(surge());
    t.ok(act('grapple', 'rat-1'));
    expect(view().turn?.extraAttacks).toBeUndefined();
    expect(view().turn?.actionUsed).toBe(false);
    t.ok(t.player('guest', { type: 'CombatDash', payload: turn }));
    t.rejected(strike('shortsword'), 'not-your-turn');
  });

  it('keeps Action Surge and Nick separate from each full follow-up', () => {
    const { t, strike, miss, move, view, surge } = ready();
    t.ok(move());
    t.ok(strike('shortsword'));
    miss();
    expect(view().attacks.find((a) => a.attackId === 'dagger')).toMatchObject({
      extraAttack: true,
    });
    t.ok(surge());
    t.ok(strike('dagger', 'rat-2', true));
    miss();
    expect(view().turn).toMatchObject({ actionUsed: false, extraAttacks: 1 });
    t.ok(strike('shortsword'));
    miss();
    expect(view().turn?.actionUsed).toBe(false);
    t.ok(strike('shortsword'));
    miss();
    t.ok(strike('shortsword'));
    miss();
    expect(view().turn?.bonusUsed).toBeFalsy();
    t.rejected(strike('shortsword'), 'not-your-turn');
    t.rejected(strike('dagger', 'rat-2', true), 'not-now');
  });

  it('permits one crossbow shot per action and keeps both other attacks through Surge', () => {
    const { t, strike, miss, view, surge } = ready();
    const crossbow = () => view().attacks.find((a) => a.attackId === 'light-crossbow')!;
    t.ok(strike('light-crossbow'));
    miss();
    expect(crossbow().extraAttack).toBeUndefined();
    expect(crossbow().ammunition?.left).toBe(19);
    t.rejected(strike('light-crossbow'), 'not-your-turn');
    t.ok(surge());
    t.ok(strike('light-crossbow'));
    miss();
    expect(view().turn?.extraAttacks).toBe(2);
    expect(crossbow().ammunition?.left).toBe(18);
    t.ok(strike('shortbow'));
    miss();
    t.ok(strike('shortbow', 'rat-2'));
    miss();
    t.rejected(strike('shortbow'), 'not-your-turn');
  });

  it('does not grant an extra attack at level four or for spending an action on Dash', () => {
    const early = ready(4);
    early.t.ok(early.strike('shortbow'));
    early.miss();
    early.t.rejected(early.strike('shortbow'), 'not-your-turn');
    const altered = createSaveFile(early.t.session);
    altered.state.encounter!.turn!.extraAttacks = ['shortbow'];
    expect(restoreSession(altered, early.bundle).ok).toBe(false);
    const { t, turn, strike } = ready();
    t.ok(t.player('guest', { type: 'CombatDash', payload: turn }));
    t.rejected(strike('shortbow'), 'not-your-turn');
  });
});

describe('Great Weapon Fighting (#382)', () => {
  function ready(trained = true) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 5 }],
        equipment: [
          { item: 'greatsword' },
          { item: 'longsword' },
          { item: 'shortbow' },
          { item: 'arrows' },
        ],
        choices: {
          ...base.choices,
          'fighter.fighting-style': trained ? 'great-weapon-fighting' : 'defense',
          'fighter.weapon-mastery-4': ['greatsword'],
          'fighter.subclass': 'champion',
          'fighter.feat-4': 'ability-score-improvement',
          'fighter.feat-4.increase': { strength: 2 },
        },
      },
    };
    const bundle = content({
      creatures: [fighter],
      rat: { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 80 } },
    });
    const t = table(1, bundle),
      id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const strike = (attackId: string, twoHanded = false, savageAttacker = false) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          targetId: 'rat-1',
          attackId,
          greatWeaponFighting: true,
          ...(twoHanded ? { twoHanded: true as const } : {}),
          ...(savageAttacker ? { savageAttacker: true as const } : {}),
        },
      });
    const offered = () =>
      PlayerViewSchema.parse(t.session.projectFor('guest'))
        .encounter!.attacks.filter((a) => a.greatWeaponFighting)
        .map((a) => a.attackId)
        .sort();
    return { t, bundle, strike, offered };
  }
  it('rejects untrained requests and one-handed or ranged damage without spending an attack', () => {
    const untrained = ready(false);
    expect(untrained.offered()).toEqual([]);
    untrained.t.rejected(untrained.strike('greatsword'), 'not-now');
    const { t, strike, offered } = ready();
    expect(offered()).toEqual(['greatsword', 'longsword']);
    t.rejected(strike('longsword'), 'not-now');
    t.rejected(strike('shortbow'), 'not-now');
    t.rejected(strike('unarmed-strike'), 'not-now');
    t.ok(strike('longsword', true));
    rollPending(t, d20(20));
    const request = t.state.encounter!.roll!.request;
    expect(request).toMatchObject({ greatWeaponFighting: true, terms: [{ count: 2, sides: 10 }] });
    const hit = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 10, value: 1 },
        { sides: 10, value: 2 },
      ],
    });
    const event = hit.batches
      .flatMap((b) => b.events)
      .find((r) => r.event.type === 'DamageDealt')?.event;
    expect(event?.payload).toMatchObject({
      amount: 10,
      dice: { kept: [1, 2], greatWeaponFighting: true, total: 10 },
    });
  });
  it.each([false, true])(
    'compares whole weapon sets after adjustment, preserving the faces and replay (virtual %s)',
    (virtual) => {
      const { t, bundle, strike } = ready();
      t.ok(strike('greatsword', false, true));
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const hit = rollPending(t, d20(16));
      const request = t.state.encounter!.roll!.request;
      expect(request).toMatchObject({ savageAttacker: true, greatWeaponFighting: true });
      const result = rollPending(
        t,
        virtual
          ? { method: 'virtual' }
          : { method: 'manual', dice: [6, 1, 4, 4].map((value) => ({ sides: 6 as const, value })) },
      );
      for (const batch of [...hit.batches, ...result.batches]) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const event = result.batches
        .flatMap((b) => b.events.map((r) => r.event))
        .find((e) => e.type === 'DamageDealt');
      const dice = event?.payload.dice;
      if (!dice) throw Error('No damage dice');
      const raw = dice.rawDice.map((d) => d.value);
      const sum = (faces: number[]) => faces.reduce((a, b) => a + Math.max(b, 3), 0);
      const one = raw.slice(0, 2),
        two = raw.slice(2);
      expect(dice.kept).toEqual(sum(one) >= sum(two) ? one : two);
      expect(dice.total).toBe(Math.max(sum(one), sum(two)) + 4);
      if (!virtual) expect(dice.kept).toEqual([6, 1]);
    },
  );
});

describe('Savage Attacker (#359)', () => {
  function ready() {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 5 }],
        equipment: [{ item: 'greatsword' }, { item: 'longsword' }],
        choices: {
          ...base.choices,
          'fighter.weapon-mastery-4': ['greatsword'],
          'fighter.subclass': 'champion',
          'fighter.feat-4': 'ability-score-improvement',
          'fighter.feat-4.increase': { strength: 2 },
        },
      },
    };
    const bundle = content({
      creatures: [fighter],
      rat: { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 80 } },
    });
    const t = table(1, bundle),
      id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const strike = (use = true, attackId = 'greatsword') =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          targetId: 'rat-1',
          attackId,
          ...(use ? { savageAttacker: true as const } : {}),
        },
      });
    const offered = () =>
      PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks.find(
        (a) => a.attackId === 'greatsword',
      )?.savageAttacker;
    return { t, bundle, strike, offered, payload };
  }
  it.each([false, true])(
    'commits both weapon sets, keeps one and charges once on a hit, critical %s',
    (critical) => {
      const { t, bundle, strike, offered, payload } = ready();
      expect(offered()).toBe(true);
      t.rejected(strike(true, 'unarmed-strike'), 'not-now');
      t.ok(strike());
      const waiting = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!waiting.ok) throw Error(waiting.problems.join(', '));
      const hit = rollPending(t, d20(critical ? 20 : 16));
      for (const batch of hit.batches) waiting.session.replay(batch);
      expect(waiting.session.getState()).toEqual(t.state);
      const count = critical ? 4 : 2;
      const request = t.state.encounter!.roll!.request;
      expect(request.savageAttacker).toBe(true);
      expect(request.terms).toEqual([
        { count, sides: 6 },
        { count, sides: 6 },
      ]);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const faces = critical ? [6, 1, 1, 1, 3, 3, 3, 3] : [6, 1, 4, 4];
      const dice = faces.map((value) => ({ sides: 6 as const, value }));
      const result = rollPending(t, { method: 'manual', dice });
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const event = result.batches
        .flatMap((b) => b.events)
        .find((r) => r.event.type === 'DamageDealt')?.event;
      const total = (critical ? 12 : 8) + 4;
      expect(event?.payload).toMatchObject({
        amount: total,
        dice: {
          rawDice: dice,
          savageSetSize: count,
          kept: faces.slice(count),
          modifierTotal: 4,
          total,
        },
      });
      expect(offered()).toBeUndefined();
      t.rejected(strike(), 'not-now');
      t.ok(strike(false));
      rollPending(t, d20(1));
      expect(offered()).toBeUndefined();
      t.ok(
        t.player('guest', {
          type: 'CombatAction',
          payload: { ...payload, action: 'action-surge' },
        }),
      );
      t.rejected(strike(), 'not-now');
      t.ok(strike(false));
      rollPending(t, d20(16));
      expect(t.state.encounter?.roll?.request.terms).toEqual([{ count: 2, sides: 6 }]);
      rollPending(t);
      t.ok(t.player('guest', { type: 'EndTurn', payload }));
      untilTurnOf(t, payload.characterId);
      expect(offered()).toBe(true);
    },
  );
  it('keeps both Versatile weapon sets at the chosen grip, even after a Graze miss', () => {
    const { t, offered, payload } = ready();
    const attack = (choice: { attackId: string; twoHanded?: true; graze?: true }) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: { ...payload, targetId: 'rat-1', savageAttacker: true, ...choice },
      });
    t.ok(attack({ attackId: 'greatsword', graze: true }));
    rollPending(t, d20(1));
    expect(offered()).toBe(true);
    t.ok(attack({ attackId: 'longsword', twoHanded: true }));
    rollPending(t, d20(17));
    expect(t.state.encounter?.roll?.request.terms).toEqual([
      { count: 1, sides: 10 },
      { count: 1, sides: 10 },
    ]);
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 10, value: 5 },
        { sides: 10, value: 7 },
      ],
    });
    expect(t.state.creatures['rat-1']!.expended?.hitPointsLost).toBe(4 + 7 + 4);
  });
  it('preserves the option after a miss and retains raw virtual dice for the next hit', () => {
    const { t, strike, offered } = ready();
    t.ok(strike());
    rollPending(t, d20(1));
    expect(offered()).toBe(true);
    t.ok(strike());
    rollPending(t, d20(14));
    const before = t.state;
    const result = rollPending(t);
    const events = result.batches.flatMap((b) => b.events.map((r) => r.event));
    const damage = events.find((e) => e.type === 'DamageDealt');
    const dice = damage?.payload.dice;
    if (!dice) throw Error('Missing weapon dice');
    expect(dice.rawDice).toHaveLength(4);
    const [a, b, c, d] = dice.rawDice.map((x) => x.value);
    expect(dice.total).toBe(Math.max(a! + b!, c! + d!) + 4);
    expect(events.reduce(applyEvent, before)).toEqual(t.state);
  });
});
describe('Cleave mastery (#561)', () => {
  const id = 'hero-2';
  function ready(weapon = 'greataxe', second = [4, 2], trained = true, immune = false) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 5 }],
        equipment: [{ item: weapon }],
        choices: {
          ...base.choices,
          'fighter.weapon-mastery': [trained ? weapon : 'longsword', 'shortbow', 'club'],
          'fighter.weapon-mastery-4': ['light-crossbow'],
          'fighter.subclass': 'champion',
          'fighter.feat-4': 'ability-score-improvement',
          'fighter.feat-4.increase': { strength: 2 },
        },
      },
    };
    const adventure = arena(),
      cells = adventure.placements as { cell: number[] }[];
    cells[1]!.cell = [3, 2];
    cells[3]!.cell = second;
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as object),
        initiative: -10,
        hitPoints: 50,
        ...(immune ? { damageDefenses: { immunities: ['slashing'] } } : {}),
      },
    };
    const bundle = content({ adventure, creatures: [fighter], rat }),
      t = table(1, bundle);
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const view = () => PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!;
    const choice = () => view().attacks.find((w) => w.attackId === weapon)?.cleaveTargets;
    const strike = (second: string) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...turnOf(t, id),
          characterId: id,
          attackId: weapon,
          targetId: 'rat-1',
          ...(second ? { cleaveTargetId: second } : {}),
        },
      });
    return { t, bundle, view, choice, strike };
  }
  const swing = (t: Table, value: number) =>
    rollPending(t, { method: 'manual', dice: [{ sides: 20, value }] });
  const deal = (t: Table) => rollPending(t, { method: 'manual', dice: [{ sides: 12, value: 1 }] });
  it('validates the second opponent, mastery, adjacency and reach before committing', () => {
    const { t, choice, strike } = ready();
    expect(choice()).toEqual(
      expect.arrayContaining([
        { first: ['rat-1'], second: 'rat-2' },
        { first: ['rat-2'], second: 'rat-1' },
      ]),
    );
    expect(t.session.projectFor('host').encounter!.attacks).toEqual([]);
    const before = t.state;
    for (const second of ['rat-1', 'hero-1', id, 'missing']) t.rejected(strike(second), 'not-now');
    expect(t.state).toEqual(before);
    const bare = ready('greataxe', [4, 2], false);
    expect(bare.choice()).toBeUndefined();
    bare.t.rejected(bare.strike('rat-2'), 'not-now');
    for (const cell of [
      [4, 3],
      [5, 1],
    ]) {
      const blocked = ready('greataxe', cell);
      expect(blocked.choice()).toEqual([]);
      blocked.t.rejected(blocked.strike('rat-2'), 'not-now');
    }
    const reach = ready('halberd', [5, 1]);
    expect(reach.choice()).toHaveLength(2);
    reach.t.ok(reach.strike('rat-2'));
  });
  it('charges only one normal attack, restores from the first damage and preserves the second attack', () => {
    const { t, bundle, view, strike, choice } = ready();
    t.ok(strike('rat-2'));
    swing(t, 16);
    expect(view().roll).toMatchObject({
      kind: 'damage',
      cleaveTargetId: 'rat-2',
      request: { modifiers: [{ value: 4 }] },
    });
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const result = deal(t);
    expect(view().roll).toMatchObject({
      kind: 'attack',
      targetId: 'rat-2',
      cleaveStrike: true,
      attackName: 'Greataxe · Cleave',
    });
    expect(view().turn).toMatchObject({ actionUsed: true, extraAttacks: 1 });
    expect(view().turn?.bonusUsed).toBeFalsy();
    for (const batch of result.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const hit = swing(t, 16);
    expect(view().roll).toMatchObject({
      kind: 'damage',
      targetId: 'rat-2',
      request: { terms: [{ sides: 12, count: 1 }], modifiers: [] },
    });
    const damage = deal(t);
    for (const batch of [...hit.batches, ...damage.batches]) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(view().roll).toBeNull();
    expect(choice()).toBeUndefined();
    expect(view().turn).toMatchObject({ actionUsed: true, extraAttacks: 1 });
    expect(view().turn?.bonusUsed).toBeFalsy();
    t.rejected(strike('rat-2'), 'not-now');
    t.ok(strike(''));
    swing(t, 1);
    expect(view().turn?.extraAttacks).toBeUndefined();
    for (let i = 0; i < 2; i++) {
      const { creatureId: characterId, turnId } = t.state.encounter!.turn!;
      t.ok(
        t.player(PLAYER_OF[characterId]!, { type: 'EndTurn', payload: { characterId, turnId } }),
      );
    }
    expect(view().turn?.creatureId).toBe(id);
    expect(choice()).toHaveLength(2);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });
  it('triggers on a hit even at zero damage and spends the follow-up on a miss', () => {
    const { t, view, strike } = ready('greataxe', [4, 2], true, true);
    t.ok(strike('rat-2'));
    swing(t, 1);
    expect(view().roll).toBeNull();
    t.ok(strike('rat-2'));
    swing(t, 16);
    deal(t);
    expect(view().roll?.cleaveStrike).toBe(true);
    swing(t, 1);
    expect(view().roll).toBeNull();
    expect(t.state.encounter!.turn!.cleaveUsed).toBe(true);
  });
  it('keeps negative modifiers and adds Rage independently, even with Two-Weapon Fighting', () => {
    const { t } = ready(),
      axe = findAttack(t.session.world, t.state.creatures[id]!, 'greataxe', t.state)!;
    if (axe.damage.kind !== 'dice') throw Error('expected damage dice');
    const penalty = { ...axe.damage.modifier[0]!, value: -1 };
    const trained = {
      ...axe,
      twoWeaponFighting: true as const,
      damage: { ...axe.damage, modifier: [penalty] },
    };
    expect(weaponDamageModifiers(axe, false, 2, true).map((m) => m.value)).toEqual([2]);
    expect(weaponDamageModifiers(trained, false, 2, true).map((m) => m.value)).toEqual([-1, 2]);
  });
});

describe('Push mastery (#517)', () => {
  function ready(
    trained = true,
    block?: number,
    immune = false,
    size: 'small' | 'large' | 'huge' = 'small',
  ) {
    const base = (FIGHTER as { character: { choices: object; equipment: { item: string }[] } })
      .character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        equipment: [...base.equipment, { item: 'warhammer' }],
        choices: {
          ...base.choices,
          ...(trained ? { 'fighter.weapon-mastery': ['warhammer', 'shortbow', 'club'] } : {}),
        },
      },
    };
    const adventure = arena();
    const cells = adventure.placements as { cell: number[]; templateId: string }[];
    cells[1]!.cell = [3, size === 'small' ? 1 : 2];
    if (size !== 'small') {
      cells[3]!.cell = [1, 3];
      cells[3]!.templateId = 'spare-rat';
    }
    if (block) cells[3]!.cell = [block, 1];
    const rat = {
      ...RAT,
      size,
      combat: {
        ...(RAT['combat'] as object),
        initiative: -10,
        hitPoints: 50,
        ...(immune ? { damageDefenses: { immunities: ['bludgeoning'] } } : {}),
      },
    };
    const bundle = content({ adventure, creatures: [fighter, { ...RAT, id: 'spare-rat' }], rat }),
      t = table(1, bundle),
      id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const option = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks.find(
      (w) => w.attackId === 'warhammer',
    );
    const attack = (pushFeet?: 5 | 10, slow = false) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...turnOf(t, id),
          characterId: id,
          attackId: 'warhammer',
          targetId: 'rat-1',
          ...(pushFeet ? { pushFeet } : {}),
          ...(slow ? { slow: true as const } : {}),
        },
      });
    return { t, bundle, option, attack };
  }
  it('requires training, alignment and one mastery, with actor-only eligibility and no landing hints', () => {
    const bare = ready(false),
      before = bare.t.state;
    expect(bare.option?.pushTargets).toBeUndefined();
    bare.t.rejected(bare.attack(5), 'not-now');
    expect(bare.t.state).toBe(before);
    const { t, attack, option } = ready();
    expect(option?.pushTargets).toEqual(['rat-1']);
    expect(t.session.projectFor('host').encounter!.attacks).toEqual([]);
    t.rejected(attack(10, true), 'not-now');
    const target = t.state.creatures['rat-1']!;
    const direction = (col: number, row: number) =>
      masteryPushDirection(t.session.world, t.state.creatures['hero-2']!, {
        ...target,
        position: positionForAnchor({ col, row }, 1),
      });
    expect(direction(5, 2)).toBeUndefined();
    expect(direction(5, 3)).toEqual({ dx: 1, dy: 1 });
    expect(direction(1, 1)).toEqual({ dx: -1, dy: 0 });
  });
  it('pushes along the nearest side of a Large foe and refuses a Huge one without cost', () => {
    const large = ready(true, undefined, false, 'large');
    expect(large.option?.pushTargets).toEqual(['rat-1']);
    large.t.ok(large.attack(5));
    rollPending(large.t, d20(18));
    expect(large.t.state.creatures['rat-1']!.position).toEqual(
      positionForAnchor({ col: 5, row: 1 }, 2),
    );
    const huge = ready(true, undefined, false, 'huge'),
      before = huge.t.state;
    expect(huge.option?.pushTargets).toEqual([]);
    huge.t.rejected(huge.attack(5), 'not-now');
    expect(huge.t.state).toBe(before);
  });
  it.each([true, false])(
    'skips Push when the attack misses or the benefit is declined, choose %s',
    (choose) => {
      const { t, attack } = ready();
      t.ok(attack(choose ? 10 : undefined));
      const result = rollPending(t, d20(choose ? 1 : 18));
      expect(t.eventTypes(result)).not.toContain('CreatureMoved');
      expect(t.state.creatures['rat-1']!.position).toEqual(
        positionForAnchor({ col: 4, row: 1 }, 1),
      );
    },
  );
  it.each([
    [5, undefined, 5, false],
    [10, undefined, 6, true],
    [10, 6, 5, false],
    [10, 5, 4, false],
  ] as const)(
    'pushes up to %i feet, blocker %s, final column %i, immune %s',
    (feet, block, col, immune) => {
      const { t, attack, option, bundle } = ready(true, block, immune);
      expect(option?.pushTargets).toEqual(['rat-1']);
      const budget = t.state.encounter!.turn!.movementLeftFeet;
      t.ok(attack(feet));
      expect(t.state.encounter!.roll!.pushFeet).toBe(feet);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const hit = rollPending(t, d20(18));
      const events = hit.batches.flatMap((b) =>
        b.events.map((e) => GameEventSchema.parse(e.event)),
      );
      expect(events.filter((e) => e.type === 'AttackRolled')).toHaveLength(1);
      expect(events.filter((e) => e.type === 'CreatureMoved')).toHaveLength(col === 4 ? 0 : 1);
      expect(events.filter((e) => e.type === 'RngAdvanced')).toHaveLength(0);
      expect(events.some((e) => e.type === 'CreatureMoved' && e.payload.distanceFeet !== 0)).toBe(
        false,
      );
      expect(t.state.creatures['rat-1']!.position).toEqual(positionForAnchor({ col, row: 1 }, 1));
      expect(t.state.encounter!.roll).toMatchObject({ kind: 'damage', targetId: 'rat-1' });
      const damage = rollPending(t, { method: 'manual', dice: [{ sides: 8, value: 4 }] });
      expect(t.state.encounter!.turn).toMatchObject({ movementLeftFeet: budget, actionUsed: true });
      expect(t.state.creatures['rat-1']!.expended?.hitPointsLost ?? 0).toBe(immune ? 0 : 7);
      for (const batch of [...hit.batches, ...damage.batches]) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
    },
  );
});
describe('Topple mastery (#494)', () => {
  function ready(seed = 1, trained = true, immune = false) {
    const base = (FIGHTER as { character: { choices: object; equipment: { item: string }[] } })
      .character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        equipment: [...base.equipment, { item: 'quarterstaff' }],
        choices: {
          ...base.choices,
          ...(trained ? { 'fighter.weapon-mastery': ['quarterstaff', 'shortbow', 'club'] } : {}),
        },
      },
    };
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as object),
        initiative: -10,
        hitPoints: 50,
        ...(immune ? { damageDefenses: { immunities: ['bludgeoning'] } } : {}),
      },
    };
    const bundle = content({ creatures: [fighter], rat }),
      t = table(seed, bundle);
    const id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, ...turnOf(t, id) };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const choices = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks;
    const dc = choices.find((a) => a.attackId === 'quarterstaff')?.toppleDc;
    const attack = (choose = true, alsoSlow = false) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          attackId: 'quarterstaff',
          targetId: 'rat-1',
          ...(choose ? { topple: true as const } : {}),
          ...(alsoSlow ? { slow: true as const } : {}),
        },
      });
    return { t, bundle, dc, attack };
  }
  it('requires the correct training and only the chosen property', () => {
    const bare = ready(1, false);
    expect(bare.dc).toBeUndefined();
    const state = bare.t.state;
    bare.t.rejected(bare.attack(), 'not-now');
    expect(bare.t.state).toBe(state);
    const { t, dc, attack } = ready();
    expect(dc).toBe(13);
    t.rejected(attack(true, true), 'not-now');
  });
  it.each([true, false])(
    'skips the saving throw for a miss or declined benefit, opt in %s',
    (choose) => {
      const { t, attack } = ready();
      t.ok(attack(choose));
      const result = rollPending(t, d20(choose ? 1 : 18));
      expect(t.eventTypes(result)).not.toContain('RngAdvanced');
      expect(t.state.encounter!.effects?.some((e) => e.kind === 'prone') ?? false).toBe(false);
    },
  );
  it.each([false, true])(
    'resolves the save on hit before damage, preserves the choice on restore, immune %s',
    (immune) => {
      const outcomes = new Set<boolean>();
      for (let seed = 1; seed <= 12 && outcomes.size < 2; seed++) {
        const { t, bundle, attack } = ready(seed, true, immune);
        t.ok(attack());
        expect(t.state.encounter!.roll!.toppleDc).toBe(13);
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const hit = rollPending(t, d20(18));
        const events = hit.batches.flatMap((b) =>
          b.events.map((e) => GameEventSchema.parse(e.event)),
        );
        const checks = events.flatMap((e) =>
          e.type === 'CombatActionTaken' &&
          e.payload.label.startsWith('Topple · Constitution save ')
            ? [e.payload]
            : [],
        );
        expect(checks).toHaveLength(1);
        expect(checks[0]!.label).toContain('vs DC 13');
        expect(checks[0]!.roll?.dice.rawDice.map((die) => die.sides)).toEqual([20]);
        expect(events.filter((e) => e.type === 'RngAdvanced')).toHaveLength(1);
        const failed = checks[0]!.label.includes('fails');
        outcomes.add(failed);
        const prone = () =>
          t.state.encounter!.effects?.filter((e) => e.kind === 'prone' && e.targetId === 'rat-1') ??
          [];
        expect(prone()).toHaveLength(failed ? 1 : 0);
        expect(t.state.encounter!.roll!.toppleDc).toBeUndefined();
        const damage = rollPending(t, { method: 'manual', dice: [{ sides: 6, value: 4 }] });
        expect(prone()).toHaveLength(failed ? 1 : 0);
        expect(t.state.encounter!.turn!.actionUsed).toBe(true);
        expect(t.state.creatures['rat-1']!.expended?.hitPointsLost ?? 0).toBe(immune ? 0 : 7);
        for (const batch of [...hit.batches, ...damage.batches]) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
      }
      expect(outcomes.size).toBe(2);
    },
  );
});
describe('Graze mastery (#323)', () => {
  function ready(defense?: string, training = true, weak = false) {
    const base = (FIGHTER as { character: { choices: object; equipment: { item: string }[] } })
      .character;
    const fighter = {
      ...FIGHTER,
      ...(weak
        ? {
            abilities: {
              strength: 8,
              dexterity: 14,
              constitution: 13,
              intelligence: 15,
              wisdom: 10,
              charisma: 12,
            },
          }
        : {}),
      character: {
        ...base,
        equipment: [...base.equipment, { item: 'greatsword' }],
        choices: {
          ...base.choices,
          ...(training ? { 'fighter.weapon-mastery': ['greatsword', 'shortbow', 'club'] } : {}),
        },
      },
    };
    const rat = defense
      ? {
          ...RAT,
          combat: {
            ...(RAT['combat'] as Record<string, unknown>),
            damageDefenses: { [defense]: ['slashing'] },
          },
        }
      : RAT;
    const bundle = content({ creatures: [fighter], rat });
    const t = table(1, bundle);
    const id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, ...turnOf(t, id) };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const choices = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks;
    const graze = choices.find((a) => a.attackId === 'greatsword')?.grazeDamage;
    const swing = (use = true, attackId = 'greatsword') =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          attackId,
          targetId: 'rat-1',
          ...(use ? { graze: true as const } : {}),
        },
      });
    const loss = () => t.state.creatures['rat-1']?.expended?.hitPointsLost ?? 0;
    return { t, bundle, swing, graze, loss };
  }
  it.each([
    { defense: undefined, amount: 3 },
    { defense: 'immunities', amount: 0 },
    { defense: 'resistances', amount: 1 },
    { defense: 'vulnerabilities', amount: 3 },
  ])('resolves just the ability damage on a miss ($defense)', ({ defense, amount }) => {
    const { t, bundle, swing, graze, loss } = ready(defense);
    expect(graze).toBe(3);
    t.rejected(swing(true, 'longsword'), 'not-now');
    t.ok(swing());
    const prior = t.state;
    expect(prior.encounter?.roll?.graze).toBe(true);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState()).toEqual(prior);
    rollPending(t, d20(1));
    expect(t.state.encounter?.roll).toBeFalsy();
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    expect(loss()).toBe(amount);
    const events = t.session
      .getEventLog()
      .filter((r) => r.event.seq > prior.lastSeq)
      .map((r) => r.event);
    expect(events.find((e) => e.type === 'AttackRolled')?.payload).toMatchObject({
      hit: false,
      critical: false,
      attackName: 'Greatsword · Graze',
    });
    const hits = events.filter((e) => e.type === 'DamageDealt');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.payload).toMatchObject({ damageType: 'slashing', amount, critical: false });
    expect(hits[0]?.payload.dice).toBeUndefined();
    expect(events.reduce(applyEvent, prior).creatures).toEqual(t.state.creatures);
  });
  it('leaves a declined miss alone and rolls normal damage after a hit', () => {
    const miss = ready();
    miss.t.ok(miss.swing(false));
    rollPending(miss.t, d20(1));
    expect(miss.loss()).toBe(0);
    const { t, swing, loss } = ready();
    t.ok(swing());
    rollPending(t, d20(17));
    expect(loss()).toBe(0);
    expect(t.state.encounter?.roll?.kind).toBe('damage');
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 6, value: 1 },
        { sides: 6, value: 1 },
      ],
    });
    expect(loss()).toBe(5);
  });
  it('does not offer Graze without training or a positive ability modifier', () => {
    for (const { t, swing, graze } of [ready(undefined, false), ready(undefined, true, true)]) {
      expect(graze).toBeUndefined();
      t.rejected(swing(), 'not-now');
      expect(t.state.encounter?.turn?.actionUsed).toBe(false);
    }
  });
});

describe('Slow mastery (#314)', () => {
  function strike(use = true, roll = 17, immune = false) {
    const base = (FIGHTER as { character: { equipment: { item: string }[] } }).character;
    const fighter = {
      ...FIGHTER,
      character: { ...base, equipment: [...base.equipment, { item: 'club' }] },
    };
    const rat = immune
      ? {
          ...RAT,
          combat: {
            ...(RAT['combat'] as Record<string, unknown>),
            damageDefenses: { immunities: ['bludgeoning'] },
          },
        }
      : RAT;
    const bundle = content({ creatures: [fighter], rat });
    const t = table(1, bundle);
    const id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, ...turnOf(t, id) };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const choices = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks;
    expect(choices.find((x) => x.attackId === 'club')!.slow).toBe(true);
    expect(choices.find((x) => x.attackId === 'longsword')!.slow).toBeUndefined();
    const attack = (attackId: string) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          attackId,
          targetId: 'rat-1',
          ...(use ? { slow: true as const } : {}),
        },
      });
    if (use) t.rejected(attack('longsword'), 'not-now');
    t.ok(attack('club'));
    expect(!!t.state.encounter!.roll!.slow).toBe(use);
    rollPending(t, d20(roll));
    if (roll !== 1) {
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && !!saved.session.getState().encounter!.roll!.slow).toBe(use);
      rollPending(t, { method: 'manual', dice: [{ sides: 4, value: 1 }] });
    }
    return { t, bundle };
  }
  it('charges a single penalty for active Slow sources, respects other effects, then expires each in initiative', () => {
    const { t, bundle } = strike();
    const state = SessionStateSchema.parse(t.state),
      encounter = state.encounter!;
    const target = state.creatures['rat-1']!;
    const speed = () => combatSpeed(t.session.world, state, target);
    expect(speed()).toBe(20);
    expect(
      t.session.projectFor('host').encounter!.combatants.find((c) => c.creatureId === 'rat-1')
        ?.conditions,
    ).toContain('Slow · Speed reduced by 10 ft');
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState()).toEqual(t.state);
    encounter.effects!.push({
      kind: 'slow',
      creatureId: 'hero-1',
      targetId: target.entityId,
      round: 1,
    });
    expect(speed()).toBe(20);
    encounter.effects!.push({
      kind: 'ray-of-frost',
      creatureId: 'hero-1',
      targetId: target.entityId,
      round: 1,
    });
    expect(speed()).toBe(10);
    encounter.order = ['hero-1', 'hero-2', 'rat-1', 'rat-2'];
    const next = nextTurnEvents(t.session.world, state);
    expect(next.find((e) => e.type === 'CombatTurnStarted')?.payload).toMatchObject({
      creatureId: 'rat-1',
      movementFeet: 10,
    });
    const remaining = effectsAtTurn(encounter, 'hero-2', encounter.round + 1);
    expect(remaining?.some((e) => e.kind === 'slow')).toBe(false);
  });
  it.each([
    { use: false, roll: 17, immune: false },
    { use: true, roll: 1, immune: false },
    { use: true, roll: 17, immune: true },
  ])('only applies on selected damaging hits %o', ({ use, roll, immune }) => {
    const { t } = strike(use, roll, immune);
    expect(combatSpeed(t.session.world, t.state, t.state.creatures['rat-1']!)).toBe(30);
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'slow')).toBeFalsy();
  });
});

describe('Sap mastery (#307)', () => {
  function swing(mastered = true, roll = 17) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = mastered
      ? FIGHTER
      : {
          ...FIGHTER,
          character: {
            ...base,
            choices: { ...base.choices, 'fighter.weapon-mastery': ['dagger', 'shortbow', 'club'] },
          },
        };
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as Record<string, unknown>),
        damageDefenses: { immunities: ['slashing'] },
      },
    };
    const bundle = content({ creatures: [fighter], rat });
    const t = table(1, bundle);
    const id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, ...turnOf(t, id) };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const attacks = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks;
    expect(!!attacks.find((x) => x.attackId === 'longsword')!.sap).toBe(mastered);
    expect(attacks.find((x) => x.attackId === 'shortbow')!.sap).toBeUndefined();
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { ...payload, targetId: 'rat-1', attackId: 'longsword' },
      }),
    );
    rollPending(t, d20(roll));
    const row = t.session.getEventLog().find((r) => r.event.type === 'AttackRolled')!.event;
    if (row.type !== 'AttackRolled') throw Error('Missing attack');
    return { t, bundle, row };
  }
  it('applies on a hit before damage, survives immunity and restoration and affects only one attack', () => {
    const { t, bundle, row } = swing();
    expect(row.payload).toMatchObject({ hit: true, sap: true, attackName: 'Longsword · Sap' });
    expect(
      t.session.projectFor('host').encounter!.combatants.find((c) => c.creatureId === 'rat-1')
        ?.conditions,
    ).toContain('Sap · next attack at Disadvantage');
    rollPending(t, { method: 'manual', dice: [{ sides: 8, value: 2 }] });
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost ?? 0).toBe(0);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState()).toEqual(t.state);
    const state = SessionStateSchema.parse(t.state);
    const rat = state.creatures['rat-1']!;
    const target = state.creatures['hero-2']!;
    const weapon = findAttack(t.session.world, rat, 'bite')!;
    const penalties = (s: SessionState) =>
      attackEdges(t.session.world, s, rat, target, weapon).filter((e) => e.label === 'Sap');
    expect(penalties(state)).toEqual([
      { effect: 'disadvantage', label: 'Sap', provenance: 'srd-5.2.1' },
    ]);
    const again = applyPending(state, [
      { type: 'AttackRolled', audience: { kind: 'party' }, payload: row.payload },
    ]);
    expect(again.encounter!.effects!.filter((e) => e.kind === 'sap')).toHaveLength(1);
    const also = applyPending(again, [
      {
        type: 'AttackRolled',
        audience: { kind: 'party' },
        payload: { ...row.payload, attackerId: 'hero-1' },
      },
    ]);
    expect(penalties(also)).toHaveLength(1);
    also.encounter!.effects!.push({
      kind: 'blinded',
      creatureId: 'rat-1',
      targetId: 'hero-2',
      round: 1,
    });
    const edge = (s: SessionState) => edgeOf(attackEdges(t.session.world, s, rat, target, weapon));
    expect(edge(also)).toBe('none');
    const { sap: _sap, ...miss } = row.payload;
    const after = applyPending(also, [
      {
        type: 'AttackRolled',
        audience: { kind: 'party' },
        payload: {
          ...miss,
          attackerId: 'rat-1',
          targetId: 'hero-1',
          attackId: 'bite',
          attackName: 'Bite',
          edge: 'none',
          hit: false,
          reaction: true,
        },
      },
    ]);
    expect(penalties(after)).toEqual([]);
    expect(edge(after)).toBe('advantage');
  });
  it('expires when the source turn arrives including a reaction before its own turn', () => {
    const { t } = swing();
    const encounter = SessionStateSchema.parse(t.state).encounter!;
    encounter.order = ['hero-1', 'hero-2', 'rat-1', 'rat-2'];
    const hasSap = (id: string, round: number) =>
      effectsAtTurn(encounter, id, round)?.some((e) => e.kind === 'sap');
    expect(hasSap('rat-1', encounter.round)).toBe(true);
    expect(hasSap('hero-1', encounter.round + 1)).toBe(true);
    expect(hasSap('hero-2', encounter.round + 1)).toBe(false);
    encounter.turn!.creatureId = 'hero-1';
    expect(hasSap('hero-2', encounter.round)).toBe(false);
  });
  it.each([
    [true, 1],
    [false, 17],
  ] as const)('does not apply without a mastered hit (%s, %i)', (mastered, roll) => {
    const { t, row } = swing(mastered, roll);
    expect(row.payload.sap).toBeUndefined();
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'sap')).toBeFalsy();
  });
});

describe('Improved Critical (#276)', () => {
  function attack(weapon: string, champion: boolean) {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 3 }],
        choices: { ...base.choices, 'fighter.subclass': 'champion' },
      },
    };
    const bundle = champion ? content({ creatures: [fighter] }) : CONTENT;
    const t = table(1, bundle);
    const id = 'hero-2';
    startFight(t, { 'hero-1': 1, [id]: 20 });
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: id, destination: { col: 3, row: 1 }, ...turnOf(t, id) },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: id, attackId: weapon, targetId: 'rat-1', ...turnOf(t, id) },
      }),
    );
    rollPending(t, d20(19));
    const row = t.session.getEventLog().find((r) => r.event.type === 'AttackRolled')!.event;
    if (row.type !== 'AttackRolled') throw Error('Expected attack');
    return { t, bundle, attack: row.payload };
  }
  it('doubles weapon dice on the Champion’s 19, preserves the modifier and restores pending damage', () => {
    const { t, bundle, attack: rolled } = attack('longsword', true);
    expect(rolled).toMatchObject({ critical: true, hit: true });
    expect(rolled.attackName).toContain('Improved Critical');
    const pending = t.state.encounter!.roll!;
    expect(pending.request.terms).toEqual([{ count: 2, sides: 8 }]);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const damage = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 8, value: 1 },
        { sides: 8, value: 2 },
      ],
    });
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(6);
    for (const batch of damage.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
  });
  it('applies to unarmed strikes without doubling flat damage', () => {
    const { t, attack: rolled } = attack('unarmed-strike', true);
    expect(rolled).toMatchObject({ critical: true, hit: true });
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(4);
  });
  it('retains the normal damage roll without the subclass', () => {
    const { t, attack: rolled } = attack('longsword', false);
    expect(rolled).toMatchObject({ critical: false, hit: true });
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 1, sides: 8 }]);
  });
});

describe('hands while grappling (#384)', () => {
  const id = 'hero-2';
  function ready(shield = false, holding = true) {
    const fighter = {
      ...FIGHTER,
      character: {
        ...(FIGHTER['character'] as Record<string, unknown>),
        equipment: [
          { item: 'longsword' },
          { item: 'greatsword' },
          { item: 'shortbow' },
          { item: 'arrows' },
          ...(shield ? [{ item: 'shield', equipped: true }] : []),
        ],
      },
    };
    const bundle = content({ creatures: [fighter] });
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    (t.state.encounter!.effects ??= []).push({
      kind: 'grapple',
      creatureId: holding ? id : 'rat-1',
      targetId: holding ? 'rat-1' : id,
      round: 1,
      dc: 12,
    });
    const choices = () =>
      t.session
        .projectFor('guest')
        .encounter!.attacks.map((a) => a.attackId)
        .sort();
    const strike = (attackId: string) =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: { ...payload, targetId: 'rat-1', attackId },
      });
    return { t, bundle, payload, choices, strike };
  }
  it.each([true, false])(
    'blocks two-handed weapons during the hold and counts a worn shield, shield %s',
    (shield) => {
      const { t, bundle, payload, choices, strike } = ready(shield);
      const usable = shield ? 'unarmed-strike' : 'longsword';
      expect(choices()).toEqual([usable]);
      const before: unknown = JSON.parse(JSON.stringify(createSaveFile(t.session)));
      for (const id of ['greatsword', 'shortbow', ...(shield ? ['longsword'] : [])]) {
        t.rejected(strike(id), 'unknown-target');
        t.rejected(
          t.player('guest', {
            type: 'CombatAction',
            payload: { ...payload, action: 'ready', detail: id },
          }),
          'not-now',
        );
      }
      expect(ammunitionFor(t.session.world, t.state.creatures[id]!, 'shortbow')!.left).toBe(20);
      const saved = restoreSession(before, bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      expect(saved.session.projectFor('guest').encounter!.attacks.map((a) => a.attackId)).toEqual([
        usable,
      ]);
      const hit = t.ok(strike(usable));
      for (const batch of hit.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
    },
  );
  it('restores both hands immediately on release and allows a readied shot', () => {
    const { t, choices, payload } = ready();
    t.ok(t.player('guest', { type: 'CombatAction', payload: { ...payload, action: 'release' } }));
    expect(choices()).toEqual(['greatsword', 'longsword', 'shortbow']);
    t.ok(
      t.player('guest', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready', detail: 'shortbow' },
      }),
    );
  });
  it('does not lock the hands of the creature being held', () => {
    const { t, choices, strike } = ready(false, false);
    expect(choices()).toEqual(['greatsword', 'longsword', 'shortbow']);
    t.ok(strike('greatsword'));
  });
});

describe('Versatile weapons (#343)', () => {
  const id = 'hero-2';
  function ready(shield = false) {
    const base = FIGHTER['character'] as Record<string, unknown>;
    const fighter = {
      ...FIGHTER,
      character: {
        ...base,
        equipment: [
          { item: 'longsword' },
          { item: 'shortbow' },
          { item: 'arrows' },
          ...(shield ? [{ item: 'shield', equipped: true }] : []),
        ],
      },
    };
    const bundle = content({ creatures: [fighter] });
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, [id]: 20 });
    const payload = { characterId: id, ...turnOf(t, id) };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    const attack = (both: boolean, attackId = 'longsword') =>
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          targetId: 'rat-1',
          attackId,
          ...(both ? { twoHanded: true as const } : {}),
        },
      });
    const choice = () =>
      PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks.find(
        (a) => a.attackId === 'longsword',
      );
    return { bundle, t, attack, choice };
  }
  it.each([
    [true, 16, 10, 1],
    [false, 16, 8, 1],
    [true, 20, 10, 2],
  ] as const)(
    'two hands %s, attack roll %i, pending dice and replay',
    (both, roll, sides, count) => {
      const { bundle, t, attack, choice } = ready();
      expect(choice()).toMatchObject({
        damage: '1d8 + 3 slashing',
        twoHandedDamage: '1d10 + 3 slashing',
      });
      t.ok(attack(both));
      expect(t.state.encounter!.roll!.twoHanded).toBe(both ? true : undefined);
      const first = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!first.ok) throw Error(first.problems.join(', '));
      const hit = rollPending(t, d20(roll));
      for (const batch of hit.batches) first.session.replay(batch);
      expect(first.session.getState()).toEqual(t.state);
      expect(t.state.encounter!.roll!.request.terms).toEqual([{ count, sides }]);
      expect(t.state.encounter!.roll!.attackId).toBe('longsword');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides, value: 1 })),
      });
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      expect(t.state.creatures['rat-1']!.expended?.hitPointsLost).toBe(3 + count);
    },
  );
  it.each([true, false])(
    'keeps the ordinary swing with a shield or a grapple, shield %s',
    (shield) => {
      const { t, choice, attack } = ready(shield);
      if (!shield)
        (t.state.encounter!.effects ??= []).push({
          kind: 'grapple',
          creatureId: id,
          targetId: 'rat-1',
          round: 1,
        });
      expect(choice()?.twoHandedDamage).toBeUndefined();
      const before = t.state;
      t.rejected(attack(true), 'not-now');
      t.rejected(attack(true, 'unarmed-strike'), 'not-now');
      expect(t.state).toEqual(before);
      t.ok(attack(false));
    },
  );
});

describe('ammunition', () => {
  const id = 'hero-2';
  function bow(t: Table) {
    return t.player('guest', {
      type: 'CombatAttack',
      payload: { characterId: id, targetId: 'rat-2', attackId: 'shortbow', ...turnOf(t, id) },
    });
  }
  function left(t: Table) {
    return ammunitionFor(t.session.world, t.state.creatures[id]!, 'shortbow')!.left;
  }
  function armed(spent: number) {
    const t = table();
    const hero = t.state.creatures[id]!;
    const gear = gearOf(t.session.world, hero).map((g) =>
      g.item === 'arrows' ? { ...g, spent } : g,
    );
    t.state.creatures[id] = { ...hero, gear };
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    return t;
  }
  it('pools matching shots across bundles and leaves the other pieces spent', () => {
    const t = table();
    const actor = t.state.creatures[id]!;
    const world = t.session.world;
    const first = gearOf(world, actor).find((g) => g.item === 'arrows')!;
    const gear = [
      { ...first, spent: 20, fired: 1 },
      { ...first, instanceId: 'other', spent: 6, fired: 2 },
    ];
    const archer = { ...actor, gear };
    expect(ammunitionFor(world, archer, 'shortbow')).toMatchObject({
      left: 14,
      instanceId: 'other',
    });
    const after = recoverable(world, archer);
    expect(after.count).toBe(1);
    expect(ammunitionFor(world, { ...actor, gear: after.gear }, 'shortbow')?.left).toBe(15);
    expect(recoverable(world, { ...actor, gear: after.gear }).count).toBe(0);
  });
  it('rejects impossible piece counts on restore', () => {
    const t = armed(19);
    const saved = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: { creatures: Record<string, { gear: { item: string; spent: number }[] }> };
    };
    saved.state.creatures[id]!.gear.find((e) => e.item === 'arrows')!.spent = 21;
    const restored = restoreSession(saved, CONTENT);
    expect(restored.ok).toBe(false);
  });
  it('spends the last arrow on the attack roll, then still resolves damage after restore', () => {
    const t = armed(19);
    expect(left(t)).toBe(1);
    t.ok(bow(t));
    expect(left(t)).toBe(1);
    rollPending(t, d20(16));
    expect(left(t)).toBe(0);
    expect(t.state.encounter?.roll?.kind).toBe('damage');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    const damage = rollPending(t, { method: 'manual', dice: [{ sides: 6, value: 2 }] });
    for (const batch of damage.batches) restored.session.replay(batch);
    expect(restored.session.getState()).toEqual(t.state);
    expect(t.state.creatures['rat-2']?.expended?.hitPointsLost).toBeGreaterThan(0);
    expect(left(t)).toBe(0);
    expect(t.session.getEventLog().filter((r) => r.event.type === 'AmmunitionSpent')).toHaveLength(
      1,
    );
  });
  it('refuses both direct and readied attacks with an empty quiver before spending an action', () => {
    const t = armed(20);
    expect(
      t.session.projectFor('guest').encounter!.attacks.find((a) => a.attackId === 'shortbow')
        ?.ammunition,
    ).toEqual({ type: 'arrow', left: 0 });
    const before = t.state;
    t.rejected(bow(t), 'not-now');
    t.rejected(
      t.player('guest', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          action: 'ready',
          detail: 'shortbow',
          turnId: t.state.encounter!.turn!.turnId,
        },
      }),
      'not-now',
    );
    expect(t.state).toEqual(before);
  });
  it('spends on misses and permits one post-fight search for half of this fight’s shots', () => {
    const t = armed(5);
    for (let n = 0; n < 2; n++) {
      if (n) {
        t.ok(
          t.player('guest', {
            type: 'EndTurn',
            payload: { characterId: id, turnId: t.state.encounter!.turn!.turnId },
          }),
        );
        untilTurnOf(t, id);
      }
      t.ok(bow(t));
      const count = t.state.encounter!.roll!.request.terms[0]!.count;
      rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 20 as const, value: 1 })),
      });
    }
    expect(left(t)).toBe(13);
    const search = () =>
      ({ type: 'RecoverAmmunition', payload: { characterId: id, seq: t.state.lastSeq } }) as const;
    t.rejected(t.player('guest', search()), 'not-now');
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    expect(
      t.session.projectFor('guest').creatures.find((c) => c.entityId === id)?.recoverableAmmo,
    ).toBe(1);
    t.rejected(t.player('host', search()), 'not-authorized');
    const stale = search();
    t.ok(t.player('guest', stale));
    expect(left(t)).toBe(14);
    t.rejected(t.player('guest', stale), 'not-now');
    t.rejected(t.player('guest', search()), 'not-now');
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });
});

describe('enemy tactics and the end of the fight', () => {
  it('absorbs part of an incoming bite after resistance and records the actual HP loss', () => {
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as Record<string, unknown>),
        attacks: [
          {
            id: 'bite',
            name: 'Bite',
            type: 'melee',
            bonus: 20,
            damage: { average: 5, type: 'piercing' },
          },
        ],
      },
    };
    const hero = {
      ...HERO,
      combat: {
        ...(HERO['combat'] as Record<string, unknown>),
        damageDefenses: { resistances: ['piercing'] },
      },
    };
    const bundle = content({ rat, creatures: [hero] });
    const t = table(3, bundle);
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: 'hero-1',
          resource: { kind: 'hit-points', temporary: { from: 0, to: 1, priorLoss: 0 } },
          expended: 0,
        },
      }),
    );
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    const first = t.session.projectFor('guest').encounter!.combatants;
    expect(first.find((c) => c.creatureId === 'hero-1')?.hitPoints).toMatchObject({
      current: 12,
      maximum: 12,
      temporary: 1,
    });
    expect(first.find((c) => c.side === 'foes')?.hitPoints).toBeUndefined();
    const turnId = t.state.encounter!.turn!.turnId;
    for (const col of [3, 2])
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { characterId: 'hero-1', turnId, destination: { col, row: 2 } },
        }),
      );
    const damage = t.session
      .getEventLog()
      .find((r) => r.event.type === 'DamageDealt' && r.event.payload.targetId === 'hero-1');
    expect(damage?.event.payload).toMatchObject({ amount: 2, absorbed: 1, hitPointsLost: 1 });
    expect(t.state.creatures['hero-1']?.temporaryHp).toBeUndefined();
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState()).toEqual(t.state);
  });
  it('rats close in and bite, with Advantage when another rat is beside the target', () => {
    const t = table(3);
    startFight(t, { 'hero-1': 2, 'hero-2': 2 });
    // The rats (Initiative +2) usually act first; run the heroes' turns until both rats have acted.
    for (let i = 0; i < 6 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: t.state.encounter.turn!.turnId },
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
    if (first.type !== 'AttackRolled') throw Error('Missing first bite');
    expect(first.payload.armorClass).toBeDefined();
    const approach = t.session
      .getEventLog()
      .find(
        ({ event }) =>
          event.type === 'CreatureMoved' && event.payload.entityId === first.payload.attackerId,
      )?.event;
    expect(approach?.seq).toBeLessThan(first.seq);
    expect(approach?.payload).toMatchObject({ distanceFeet: 10 });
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
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter?.turn?.turnId,
        },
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
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const before = t.state.lastSeq;
    for (let i = 0; i < 4 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      const result = t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: t.state.encounter.turn!.turnId },
        }),
      );
      for (const batch of result.batches) copy.session.replay(batch);
    }
    expect(copy.session.getState()).toEqual(t.state);
    const events = t.session
      .getEventLog()
      .map(({ event }) => event)
      .filter((event) => event.seq > before);
    const move = events.find(
      (event) => event.type === 'CreatureMoved' && event.payload.entityId === 'rat-2',
    );
    expect(move?.payload).toMatchObject({ distanceFeet: 15, toRegions: ['tunnel'] });
    expect(move?.type === 'CreatureMoved' && move.payload.path.at(-1)).toEqual({ col: 7, row: 1 });
    expect(
      events.findIndex(
        (event) => event.type === 'CombatantFled' && event.payload.creatureId === 'rat-2',
      ),
    ).toBeGreaterThan(events.indexOf(move!));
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
          payload: { characterId: turn.creatureId, turnId: t.state.encounter.turn!.turnId },
        }),
      );
    }
    expect(t.state.encountersEnded.at(-1)?.outcome).toBe('defeat');
    for (const id of ['hero-1', 'hero-2'])
      expect(t.state.creatures[id]?.survival?.status).toBe('dead');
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
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 }, ...turnOf(t, 'hero-1') },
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

// Review round 1 (owner review of #100): secrecy, stale commands, adjudication, down, tactics.

/** The arena with a closed den east of the tunnel (no doorway) and a third rat hiding in it. */
function denArena(): Record<string, unknown> {
  const base = arena();
  const [pit] = base['locations'] as Record<string, unknown>[];
  const map = pit!['map'] as Record<string, unknown>;
  return {
    ...base,
    locations: [
      {
        ...pit,
        map: {
          ...map,
          layout: ['##########', '#AAAAAABC#', '#AAAAAABC#', '#AAAAAABC#', '##########'],
          regions: { ...(map['regions'] as object), C: { id: 'den', name: 'Den' } },
        },
      },
    ],
    placements: [
      ...(base['placements'] as object[]),
      { entityId: 'rat-3', templateId: 'rat', locationId: 'pit', cell: [8, 2], faction: 'hostile' },
    ],
    encounters: [
      {
        ...(base['encounters'] as Record<string, unknown>[])[0],
        foes: ['rat-1', 'rat-2', 'rat-3'],
      },
    ],
  };
}

describe('secrecy (review round 1)', () => {
  it('leaves a hidden foe out of the fight, every view, event and transcript, and refuses it as absent', () => {
    const t = table(1, content({ adventure: denArena() }));
    // Before the fight: attacking the hidden rat reads exactly like attacking nobody.
    const absent = t.player('guest', {
      type: 'CombatAttack',
      payload: { characterId: 'hero-2', targetId: 'nobody', attackId: 'longsword' },
    });
    const hidden = t.player('guest', {
      type: 'CombatAttack',
      payload: { characterId: 'hero-2', targetId: 'rat-3', attackId: 'longsword' },
    });
    expect(hidden.outcome).toBe('rejected');
    expect('rejection' in hidden && hidden.rejection).toEqual(
      'rejection' in absent && absent.rejection,
    );
    expect(t.state.encounter).toBeNull();
    startFight(t);
    expect(t.state.encounter!.combatants.map((c) => c.creatureId)).not.toContain('rat-3');
    // During the fight too, for both players, and nothing about it reaches either of them.
    const during = t.player('guest', {
      type: 'CombatAttack',
      payload: {
        characterId: 'hero-1',
        targetId: 'rat-3',
        attackId: 'club',
        turnId: t.state.encounter!.turn!.turnId,
      },
    });
    expect(during.outcome).toBe('rejected');
    for (const playerId of ['host', 'guest']) {
      const seen = JSON.stringify([
        t.session.projectFor(playerId),
        t.session.eventsFor(playerId, 0),
      ]);
      expect(seen).not.toContain('rat-3');
    }
  });

  it.each([
    { damageDefenses: { resistances: ['slashing', 'slashing'] }, amount: 2 },
    { damageDefenses: { immunities: ['slashing'] }, amount: 0 },
    { damageDefenses: { vulnerabilities: ['slashing'] }, amount: 10 },
    { damageDefenses: { resistances: ['slashing'], vulnerabilities: ['slashing'] }, amount: 4 },
    { damageDefenses: { immunities: ['cold'] }, amount: 5 },
  ])(
    'applies $damageDefenses to a longsword before Hit Point loss without revealing the profile',
    ({ damageDefenses, amount }) => {
      const rat = {
        ...RAT,
        combat: { ...(RAT['combat'] as Record<string, unknown>), damageDefenses },
      };
      const t = table(1, content({ rat }));
      startFight(t, { 'hero-1': 1, 'hero-2': 20 });
      t.ok(
        t.player('guest', {
          type: 'MoveCharacter',
          payload: {
            characterId: 'hero-2',
            destination: { col: 3, row: 1 },
            ...turnOf(t, 'hero-2'),
          },
        }),
      );
      t.ok(
        t.player('guest', {
          type: 'CombatAttack',
          payload: {
            characterId: 'hero-2',
            targetId: 'rat-1',
            attackId: 'longsword',
            turnId: t.state.encounter!.turn!.turnId,
          },
        }),
      );
      rollPending(t, d20(17));
      rollPending(t, { method: 'manual', dice: [{ sides: 8, value: 2 }] }); // 2 + 3.
      const damage = t.session.getEventLog().find((r) => r.event.type === 'DamageDealt')!.event
        .payload;
      expect(damage).toMatchObject({
        amount,
        hitPointsLost: Math.min(amount, 7),
        down: amount >= 7,
      });
      expect(t.state.creatures['rat-1']?.expended?.hitPointsLost ?? 0).toBe(Math.min(amount, 7));
      for (const id of ['host', 'guest']) {
        const events = t.session.eventsFor(id, 0);
        expect(events.find((e) => e.type === 'DamageDealt')?.payload).toMatchObject({ amount });
        expect(JSON.stringify([events, t.session.projectFor(id)])).not.toContain('damageDefenses');
      }
    },
  );

  it('keeps a foe’s Hit Point total and maximum on the server, also on overkill', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter!.turn!.turnId,
        },
      }),
    );
    rollPending(t, d20(20)); // A Critical Hit: 2d8 + 3.
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 8, value: 8 },
        { sides: 8, value: 8 },
      ],
    });
    const server = t.session.getEventLog().find((r) => r.event.type === 'DamageDealt')!.event;
    expect(server.payload).toMatchObject({ amount: 19, hitPointsLost: 7, down: true });
    for (const playerId of ['host', 'guest']) {
      const sent = t.session.eventsFor(playerId, 0).find((e) => e.type === 'DamageDealt')!;
      expect(sent.payload).toMatchObject({ amount: 19, down: true });
      expect(sent.payload).not.toHaveProperty('hitPointsLost');
      expect(sent.payload).not.toHaveProperty('maximum');
      const view = PlayerViewSchema.parse(t.session.projectFor(playerId));
      const rat = view.encounter!.combatants.find((c) => c.creatureId === 'rat-1')!;
      expect(rat).not.toHaveProperty('hitPoints');
      expect(JSON.stringify(view.transcript)).not.toContain('hitPointsLost');
    }
  });
});

describe('stale commands (review round 1)', () => {
  it('binds a combat roll to its prompt: a repeat never settles the next roll or draws dice', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'longsword',
          turnId: t.state.encounter!.turn!.turnId,
        },
      }),
    );
    const attackRoll = t.state.encounter!.roll!.rollId;
    const send = () =>
      t.player('guest', {
        type: 'RollCombat',
        payload: { characterId: 'hero-2', rollId: attackRoll, input: { method: 'virtual' } },
      });
    t.ok(send());
    const damageRoll = t.state.encounter!.roll;
    if (!damageRoll) return; // A miss leaves nothing to protect; seed 1 hits.
    expect(damageRoll.kind).toBe('damage');
    const before = t.state;
    t.rejected(send(), 'not-awaiting-roll');
    expect(t.state).toBe(before);
  });

  it('binds End turn to its turn: a late one never ends the next turn', () => {
    const t = table();
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    const firstRound = t.state.encounter!.round;
    const firstTurn = t.state.encounter!.turn!.turnId;
    t.ok(
      t.player('host', { type: 'EndTurn', payload: { characterId: 'hero-1', turnId: firstTurn } }),
    );
    // Round on to hero-1's next turn (hero-2 ends, the rats act).
    t.ok(
      t.player('guest', {
        type: 'EndTurn',
        payload: { characterId: 'hero-2', turnId: t.state.encounter!.turn!.turnId },
      }),
    );
    expect(t.state.encounter!.turn!.creatureId).toBe('hero-1');
    expect(t.state.encounter!.round).toBe(firstRound + 1);
    const before = t.state;
    t.rejected(
      t.player('host', { type: 'EndTurn', payload: { characterId: 'hero-1', turnId: firstTurn } }),
      'not-your-turn',
    );
    t.rejected(
      t.player('host', {
        type: 'CombatDash',
        payload: { characterId: 'hero-1', turnId: firstTurn },
      }),
      'not-your-turn',
    );
    expect(t.state).toBe(before);
  });
});

describe('ordinary actions in a fight (review round 1)', () => {
  it('refuses actions the fight has no rule for, keeps talk, and holds combat while the GM decides', () => {
    const t = table();
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    t.rejected(
      t.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', text: 'I search the pit.', intentType: 'search' },
      }),
      'not-now',
    );
    t.ok(
      t.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', text: 'I shout to my friend.', intentType: 'talk' },
      }),
    );
    expect(t.state.attention).not.toBeNull();
    const turnId = t.state.encounter!.turn!.turnId;
    t.rejected(
      t.player('host', { type: 'EndTurn', payload: { characterId: 'hero-1', turnId } }),
      'not-now',
    );
    // Even the active combatant must issue a fresh move when attention returns.
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 2 }, ...turnOf(t, 'hero-1') },
      }),
      'movement-frozen',
    );
    expect(t.state.actionQueue).toEqual([]);
  });

  it('starts no fight while the GM is deciding, not even the GM’s own call', () => {
    const t = table();
    t.ok(
      t.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', text: 'I look around.', intentType: 'search' },
      }),
    );
    t.rejected(t.gm({ type: 'StartEncounter', payload: { encounterId: 'rats' } }), 'not-now');
    t.rejected(
      t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }),
      'not-now',
    );
  });
});

describe('a character at 0 Hit Points (review round 1)', () => {
  const zero = (t: Table, expended = 12) =>
    t.player('guest', {
      type: 'CorrectCharacterResource',
      payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended },
    });

  describe('Healer’s Kit (#421)', () => {
    const hero = {
      ...FIGHTER,
      id: 'hero',
      character: {
        ...(FIGHTER['character'] as object),
        equipment: [{ item: 'longsword' }, { item: 'healers-kit' }],
      },
    };
    const bundle = content({ creatures: [hero] });
    const id = 'hero-1',
      patient = 'hero-2';
    const use = (t: Table, who = 'host', seq = t.state.lastSeq) =>
      t.player(who, {
        type: 'SurvivalAction',
        payload: { characterId: id, action: 'use-kit', targetId: patient, seq },
      });
    it('takes the action, spends one use and rolls only recovery time. Gear remains private on replay', () => {
      const t = table(1, bundle);
      startFight(t);
      t.ok(zero(t));
      const before = t.state;
      t.rejected(use(t, 'guest'), 'not-authorized');
      t.rejected(use(t, 'host', t.state.lastSeq - 1), 'not-now');
      expect(t.state).toEqual(before);
      expect(before.creatures[id]!.gear).toBeUndefined();
      const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!back.ok) throw Error(back.problems.join(', '));
      const result = t.ok(use(t));
      for (const batch of result.batches) back.session.replay(batch);
      expect(back.session.getState()).toEqual(t.state);
      expect(t.eventTypes(result).filter((e) => e === 'RngAdvanced')).toHaveLength(1);
      expect(t.state.encounter!.turn?.actionUsed).toBe(true);
      expect(t.state.encounter!.turn?.bonusUsed).toBeFalsy();
      expect(t.state.creatures[patient]?.survival?.status).toBe('stable');
      expect(t.state.creatures[patient]?.expended?.hitPointsLost).toBe(12);
      const view = (who: string) =>
        PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find((c) => c.entityId === id);
      expect(view('host')?.gear?.[1]).toMatchObject({ kitSpent: 1, quantity: 1 });
      expect(view('guest')?.gear).toBeUndefined();
      expect(JSON.stringify(t.session.eventsFor('guest', before.lastSeq))).not.toContain(
        'kitSpent',
      );
      t.rejected(use(t), 'not-now');
      t.ok(zero(t, 0));
      t.ok(zero(t));
      t.rejected(use(t), 'not-now');
      expect(view('host')?.gear?.[1]?.kitSpent).toBe(1);
    });
    it('allows ten uses between encounters, leaves Medicine available and checks the saved stack', () => {
      const t = table(1, bundle);
      for (let i = 1; i <= 10; i++) {
        t.ok(zero(t));
        t.ok(use(t));
        expect(t.state.creatures[id]!.gear![1]?.kitSpent).toBe(i);
        expect(t.state.creatures[patient]?.survival?.status).toBe('stable');
        expect(t.state.transcript.at(-1)?.item).not.toHaveProperty('dice');
        t.ok(zero(t, 0));
      }
      t.ok(zero(t));
      const before = t.state;
      t.rejected(use(t), 'not-now');
      expect(t.state).toEqual(before);
      const saved = createSaveFile(t.session);
      expect(restoreSession(saved, bundle).ok).toBe(true);
      for (const index of [0, 1]) {
        const changed = JSON.parse(JSON.stringify(saved)) as { state: SessionState };
        changed.state.creatures[id]!.gear![index]!.kitSpent = index === 0 ? 1 : 11;
        expect(restoreSession(changed, bundle).ok).toBe(false);
      }
      t.ok(
        t.player('host', {
          type: 'SurvivalAction',
          payload: {
            characterId: id,
            action: 'stabilize',
            targetId: patient,
            seq: t.state.lastSeq,
          },
        }),
      );
    });
    it('refuses a rescuer without a kit or with a distant patient', () => {
      const unarmed = table();
      unarmed.ok(zero(unarmed));
      unarmed.rejected(use(unarmed), 'not-now');
      const t = table(1, bundle);
      t.ok(zero(t));
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { characterId: id, destination: { col: 3, row: 2 } },
        }),
      );
      t.rejected(use(t), 'not-now');
      expect(t.state.creatures[id]!.gear).toBeUndefined();
    });
  });
  describe('Fast Hands and first aid (#434)', () => {
    function rescue(thief = true, kit = true) {
      const base = thief ? rogue : FIGHTER;
      const hero = {
        ...base,
        id: 'hero',
        character: {
          ...(base['character'] as object),
          equipment: [{ item: 'club' }, ...(kit ? [{ item: 'healers-kit' }] : [])],
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      const id = 'hero-1',
        patient = 'hero-2';
      const aid = (
        action: 'use-kit' | 'fast-kit' | 'stabilize' = 'fast-kit',
        who = 'host',
        seq = t.state.lastSeq,
      ) =>
        t.player(who, {
          type: 'SurvivalAction',
          payload: { characterId: id, targetId: patient, action, seq },
        });
      const view = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find(
          (c) => c.entityId === patient,
        )!;
      const act = (bonus: boolean) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            characterId: id,
            turnId: t.state.encounter!.turn!.turnId,
            ...(bonus ? { action: 'dash' as const, bonus: true } : { action: 'dodge' as const }),
          },
        });
      return { t, bundle, aid, view, act };
    }
    it('offers Fast Hands after a regular action and spends only the Bonus Action and one kit use', () => {
      const { t, bundle, aid, view, act } = rescue();
      startFight(t);
      t.ok(zero(t));
      expect(view().fastKitRescuers).toEqual(['hero-1']);
      expect(view('guest').fastKitRescuers).toBeUndefined();
      t.ok(act(false));
      expect(view().rescuers).toBeUndefined();
      expect(view().fastKitRescuers).toEqual(['hero-1']);
      t.rejected(aid('use-kit'), 'not-now');
      t.rejected(aid('stabilize'), 'not-now');
      t.rejected(aid('fast-kit', 'guest'), 'not-authorized');
      t.rejected(aid('fast-kit', 'host', 0), 'not-now');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = t.ok(aid());
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      expect(t.state.encounter!.turn).toMatchObject({ actionUsed: true, bonusUsed: true });
      expect(t.state.creatures['hero-1']?.gear?.[1]?.kitSpent).toBe(1);
      expect(view().survival?.status).toBe('stable');
      t.ok(zero(t, 0));
      t.ok(zero(t));
      t.rejected(aid(), 'not-now');
    });
    it('keeps the two action budgets separate', () => {
      const fast = rescue();
      startFight(fast.t);
      fast.t.ok(zero(fast.t));
      fast.t.ok(fast.aid());
      expect(fast.t.state.encounter!.turn?.actionUsed).toBeFalsy();
      fast.t.ok(fast.act(false));
      const normal = rescue();
      startFight(normal.t);
      normal.t.ok(zero(normal.t));
      normal.t.ok(normal.act(true));
      expect(normal.view().fastKitRescuers).toBeUndefined();
      normal.t.rejected(normal.aid(), 'not-now');
      normal.t.ok(normal.aid('use-kit'));
    });
    it('requires a Thief on the current turn with a kit and usable stock', () => {
      for (const example of [rescue(false), rescue(true, false)]) {
        const { t, view, aid } = example;
        startFight(t);
        t.ok(zero(t));
        expect(view().fastKitRescuers).toBeUndefined();
        t.rejected(aid(), 'not-now');
      }
      const { t, aid, view } = rescue();
      for (let i = 0; i < 10; i++) {
        t.ok(zero(t));
        expect(view().fastKitRescuers).toBeUndefined();
        t.rejected(aid(), 'not-now');
        t.ok(aid('use-kit'));
        t.ok(zero(t, 0));
      }
      startFight(t);
      t.ok(zero(t));
      expect(view().fastKitRescuers).toBeUndefined();
      t.rejected(aid(), 'not-now');
      expect(t.state.encounter!.turn?.bonusUsed).toBeFalsy();
    });
  });
  it('refuses first aid from beyond reach without spending a roll', () => {
    const t = table();
    t.ok(zero(t));
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 } },
      }),
    );
    const view = t.session.projectFor('host');
    expect(view.creatures.find((c) => c.entityId === 'hero-2')?.rescuers).toBeUndefined();
    const before = t.state;
    t.rejected(
      t.player('host', {
        type: 'SurvivalAction',
        payload: { action: 'stabilize', seq: view.seq, characterId: 'hero-1', targetId: 'hero-2' },
      }),
      'not-now',
    );
    expect(t.state).toEqual(before);
  });
  it('keeps both d4s and Exhaustion separate from the natural death save (#744)', () => {
    const t = table();
    startFight(t);
    t.ok(zero(t));
    const state = SessionStateSchema.parse(t.state);
    state.encounter!.order = ['hero-1', 'hero-2', 'rat-1', 'rat-2'];
    const targetId = 'hero-2';
    state.creatures[targetId]!.exhaustion = 1;
    state.encounter!.effects = [
      { kind: 'bless', targetId, creatureId: 'hero-1', round: 1 },
      { kind: 'bane', targetId, creatureId: 'rat-1', round: 1 },
    ];
    const events = nextTurnEvents(t.session.world, state);
    const save = events.find((e) => e.type === 'SurvivalResolved');
    const roll = save?.payload.roll;
    if (roll?.kind !== 'death-save') throw Error('Missing death save');
    const dice = roll.dice;
    expect(dice.rawDice.map((d) => d.sides)).toEqual([20, 4, 4]);
    expect(dice.kept).toEqual(dice.rawDice.map((d) => d.value));
    const face = dice.kept[0]!;
    const total = face + dice.kept[1]! - dice.kept[2]! - 2;
    expect(dice).toMatchObject({
      initiatedBy: 'system',
      method: 'virtual',
      bane: true,
      modifierTotal: -2,
      total,
    });
    expect(save?.payload.label).toContain('Death save · d20 ' + face + ' · ' + total + ' vs DC 10');
    expect(events.filter((e) => e.type === 'RngAdvanced')).toHaveLength(1);
    const success = face !== 1 && total >= 10;
    expect(save?.payload.result).toEqual(
      face === 20
        ? 'recover'
        : {
            status: 'dying',
            successes: success ? 1 : 0,
            failures: face === 1 ? 2 : success ? 0 : 1,
          },
    );
  });

  it('previews only the legal rescuer’s Medicine request without rolling (#747)', () => {
    const t = table();
    startFight(t);
    t.ok(zero(t));
    const state = SessionStateSchema.parse(t.state);
    const actor = state.creatures['hero-1']!;
    actor.exhaustion = 1;
    state.encounter!.effects = [
      {
        kind: 'guidance',
        targetId: actor.entityId,
        creatureId: 'hero-1',
        round: 1,
        detail: 'medicine',
      },
      { kind: 'poisoned', targetId: actor.entityId, creatureId: 'rat-1', round: 1 },
    ];
    const session = createGameSession(t.session.world, state);
    const patient = (seat: string) =>
      PlayerViewSchema.parse(session.projectFor(seat)).creatures.find(
        (c) => c.entityId === 'hero-2',
      )!;
    const request = combatSkillCheck(t.session.world, state, actor, 'medicine');
    expect(request.terms).toMatchObject([
      { sides: 20, count: 2, keep: { which: 'lowest' } },
      { sides: 4 },
    ]);
    expect(request.modifiers.at(-1)).toMatchObject({ label: 'Exhaustion 1', value: -2 });
    expect(patient('host').medicineChecks).toEqual([{ rescuerId: 'hero-1', request }]);
    expect(patient('guest').medicineChecks).toBeUndefined();
    expect(patient('guest').deathSave).toBeUndefined();
    expect(session.getState()).toEqual(state);
    const result = t.ok(
      session.submit(
        playerIssuer('host'),
        {
          id: 'medicine-preview',
          type: 'SurvivalAction',
          payload: {
            seq: state.lastSeq,
            characterId: 'hero-1',
            action: 'stabilize',
            targetId: 'hero-2',
          },
        },
        t.now,
      ),
    );
    const rolled = result.batches
      .flatMap((b) => b.events.map((e) => e.event))
      .find((e) => e.type === 'SurvivalResolved')?.payload.roll;
    expect(rolled?.dice.rawDice.map((d) => d.sides)).toEqual([20, 20, 4]);
    expect(rolled?.dice.modifierTotal).toBe(request.modifiers.reduce((sum, m) => sum + m.value, 0));
    expect(patient('host').medicineChecks).toBeUndefined();
  });

  it('shows the next death save only to its controller while dying between fights (#747)', () => {
    const t = table();
    t.ok(
      t.player('host', {
        type: 'SetExhaustion',
        payload: { characterId: 'hero-2', level: 1, seq: t.state.lastSeq },
      }),
    );
    t.ok(zero(t));
    const request = (seat: string) =>
      PlayerViewSchema.parse(t.session.projectFor(seat)).creatures.find(
        (c) => c.entityId === 'hero-2',
      )!.deathSave;
    expect(request('host')).toBeUndefined();
    expect(request('guest')).toMatchObject({
      purpose: 'saving-throw',
      terms: [{ sides: 20, count: 1 }],
      modifiers: [{ label: 'Exhaustion 1', value: -2 }],
    });
    t.ok(zero(t, 0));
    expect(request('guest')).toBeUndefined();
  });

  it('gives only an adjacent authorized rescuer the Help action and preserves its cost', () => {
    const t = table();
    startFight(t);
    t.ok(zero(t));
    const view = t.session.projectFor('host');
    const patient = view.creatures.find((c) => c.entityId === 'hero-2');
    expect(patient?.survival).toEqual({ status: 'dying', successes: 0, failures: 0 });
    expect(patient?.rescuers).toEqual(['hero-1']);
    expect(
      t.session.projectFor('guest').creatures.find((c) => c.entityId === 'hero-2')?.rescuers,
    ).toBeUndefined();
    const command = {
      type: 'SurvivalAction',
      payload: { seq: view.seq, characterId: 'hero-1', action: 'stabilize', targetId: 'hero-2' },
    } as const;
    t.rejected(t.player('guest', command), 'not-authorized');
    t.rejected(
      t.player('host', { ...command, payload: { ...command.payload, seq: view.seq - 1 } }),
      'not-now',
    );
    t.rejected(
      t.player('guest', {
        type: 'SurvivalAction',
        payload: { seq: view.seq, characterId: 'hero-2', action: 'death-save' },
      }),
      'not-now',
    );
    expect(t.state.encounter?.turn?.actionUsed).toBe(false);
    const result = t.ok(t.player('host', command));
    const medicine = result.batches
      .flatMap((b) => b.events.map((e) => GameEventSchema.parse(e.event)))
      .find((e) => e.type === 'SurvivalResolved');
    const roll = medicine?.payload.roll;
    if (roll?.kind !== 'medicine') throw Error('Missing Medicine check');
    expect(roll.rescuerId).toBe('hero-1');
    const activity = t.session.getEventLog().findLast((r) => r.event.type === 'SurvivalResolved')!;
    const observer = projectEventFor(t.session.world, t.state, activity, 'guest');
    expect(GameEventSchema.parse(observer).watchableRoll).toBe(true);
    expect(observer?.causedBy).toBeUndefined();
    expect(activity.event.watchableRoll).toBeUndefined();
    expect(
      projectEventFor(t.session.world, t.state, activity, 'host')?.watchableRoll,
    ).toBeUndefined();
    const away = SessionStateSchema.parse(t.state);
    away.creatures['hero-1']!.locationId = 'elsewhere';
    expect(
      projectEventFor(t.session.world, away, activity, 'guest')?.watchableRoll,
    ).toBeUndefined();
    expect(
      projectEventFor(
        t.session.world,
        t.state,
        { ...activity, audience: { kind: 'players', playerIds: ['guest'] } },
        'guest',
      )?.watchableRoll,
    ).toBeUndefined();
    expect(roll.dice).toMatchObject({
      method: 'virtual',
      initiatedBy: 'player',
      rawDice: [{ sides: 20 }],
    });
    expect(roll.dice.total).toBe(roll.dice.kept[0]! + roll.dice.modifierTotal);
    expect(medicine?.payload.label).toContain('Medicine ' + roll.dice.total + ' vs DC 10');
    for (const seat of ['host', 'guest']) {
      const record = PlayerViewSchema.parse(t.session.projectFor(seat)).transcript.filter(
        ({ item }) => item.kind === 'combat-action' && item.rollKind === 'medicine',
      );
      expect(record).toMatchObject([
        {
          private: false,
          item: {
            creatureId: 'hero-1',
            targetId: 'hero-2',
            dice: roll.dice,
            label: medicine?.payload.label,
          },
        },
      ]);
    }
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    expect(t.state.creatures['hero-2']?.expended?.hitPointsLost).toBe(12);
    t.rejected(
      t.player('host', { ...command, payload: { ...command.payload, seq: t.state.lastSeq } }),
      'not-now',
    );
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    expect(restored.session.getState()).toEqual(t.state);
    t.ok(zero(t, 0));
    expect(t.state.creatures['hero-2']?.survival).toBeUndefined();
  });

  it('resolves a dying initiative slot once and replays the same result', () => {
    const t = table();
    startFight(t);
    t.ok(zero(t));
    const saved = createSaveFile(t.session);
    const done = t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
      }),
    );
    const saves = done.batches
      .flatMap((b) => b.events)
      .filter(
        ({ event }) => event.type === 'SurvivalResolved' && event.payload.characterId === 'hero-2',
      );
    expect(saves).toHaveLength(1);
    expect(
      t.session.eventsFor('guest', 0).some((e) => e.type === 'SurvivalResolved' && e.watchableRoll),
    ).toBe(false);
    expect(saves[0]?.event.payload).toMatchObject({
      roll: { kind: 'death-save', dice: { method: 'virtual', initiatedBy: 'system' } },
    });
    const restored = restoreSession(saved, CONTENT);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    for (const batch of done.batches) restored.session.replay(batch);
    expect(restored.session.getState()).toEqual(t.state);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });

  it('leaves survival available after defeat and never lets stale or duplicate clicks roll twice', () => {
    const t = table();
    startFight(t);
    t.ok(zero(t));
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    expect(t.state.encounter).toBeNull();
    const view = t.session.projectFor('guest');
    expect(view.creatures.find((c) => c.entityId === 'hero-2')?.canResolveSurvival).toBe(true);
    const payload = { characterId: 'hero-2', action: 'death-save', seq: view.seq } as const;
    const command = { id: 'survival-after-combat', type: 'SurvivalAction', payload } as const;
    t.ok(t.player('guest', command));
    const offered = (seat: string) =>
      t.session.eventsFor(seat, view.seq).filter((e) => e.watchableRoll);
    expect(offered('guest')).toEqual([]);
    expect(offered('host')).toMatchObject([
      { type: 'SurvivalResolved', payload: { roll: { kind: 'death-save' } } },
    ]);
    expect(offered('host')[0]?.causedBy).toBeUndefined();
    const after = t.state;
    expect(t.player('guest', command).outcome).toBe('duplicate');
    const shared = PlayerViewSchema.parse(t.session.projectFor('host')).transcript.at(-1);
    expect(shared).toMatchObject({
      private: false,
      item: {
        kind: 'combat-action',
        creatureId: 'hero-2',
        rollKind: 'death-save',
        dice: { method: 'virtual', initiatedBy: 'player', rawDice: [{ sides: 20 }] },
      },
    });
    t.rejected(t.player('guest', { ...command, id: 'late-save' }), 'not-now');
    expect(t.state).toEqual(after);
  });

  it('requires confirmation of recovery time and never advances a stable hero twice', () => {
    const t = table();
    t.ok(zero(t));
    // Exercise the full path from a Medicine attempt to a confirmed recovery.
    for (let n = 0; n < 30 && t.state.creatures['hero-2']?.survival?.status !== 'stable'; n++) {
      t.ok(
        t.player('host', {
          type: 'SurvivalAction',
          payload: {
            seq: t.state.lastSeq,
            action: 'stabilize',
            characterId: 'hero-1',
            targetId: 'hero-2',
          },
        }),
      );
    }
    const patient = t.state.creatures['hero-2']!;
    expect(patient.survival?.status).toBe('stable');
    expect(patient.expended?.hitPointsLost).toBe(12);
    const action = (kind: 'wake' | 'death-save') =>
      t.player('guest', {
        type: 'SurvivalAction',
        payload: { seq: t.state.lastSeq, characterId: 'hero-2', action: kind },
      });
    t.rejected(action('death-save'), 'not-now');
    t.ok(action('wake'));
    expect(t.state.transcript.at(-1)?.item).not.toHaveProperty('dice');
    expect(t.state.creatures['hero-2']?.expended?.hitPointsLost).toBe(11);
    expect(t.state.creatures['hero-2']?.survival).toBeUndefined();
    t.rejected(action('wake'), 'not-now');
  });

  it('a correction to 0 on your own turn moves the fight on', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    expect(t.state.encounter!.turn!.creatureId).toBe('hero-2');
    t.ok(zero(t));
    expect(t.state.encounter?.turn?.creatureId).not.toBe('hero-2');
    t.rejected(
      t.player('guest', {
        type: 'CombatDash',
        payload: { characterId: 'hero-2', turnId: t.state.encounter!.turn!.turnId },
      }),
      'not-your-turn',
    );
  });

  it('a correction to 0 during your attack roll lapses the roll; a healing correction brings you back', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-2',
          targetId: 'rat-1',
          attackId: 'shortbow',
          turnId: t.state.encounter!.turn!.turnId,
        },
      }),
    );
    expect(t.state.encounter!.roll?.creatureId).toBe('hero-2');
    t.ok(zero(t));
    expect(t.state.encounter?.roll?.creatureId).not.toBe('hero-2');
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
      'not-now',
    );
    t.ok(zero(t, 0));
    expect(t.state.encounter!.combatants.find((c) => c.creatureId === 'hero-2')).toBeDefined();
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.session.getState()).toEqual(t.state);
  });

  it('after a defeat, a character at 0 still cannot move or act until healed', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    t.ok(zero(t));
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    expect(t.state.encounter).toBeNull();
    expect(t.state.encountersEnded.at(-1)?.outcome).toBe('defeat');
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
      'not-now',
    );
    t.rejected(
      t.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', text: 'I call for help.', intentType: 'talk' },
      }),
      'not-now',
    );
    t.ok(zero(t, 0));
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 6, row: 2 }, ...turnOf(t, 'hero-2') },
      }),
    );
  });
});

describe('automated approach (review round 1)', () => {
  /**
   *   0123
   * 0 ####
   * 1 #RH#   R: rat (1,1) in the west aisle; H: hero-1 (2,1) in the east aisle, a wall between
   * 2 #..#
   * 3 #..#   a doorway joins the aisles only at row 3
   * 4 ####
   */
  function wallArena(): Record<string, unknown> {
    return arena({
      locations: [
        {
          id: 'pit',
          name: 'Pit',
          map: {
            layout: ['####', '#AB#', '#AB#', '#AB#', '####'],
            regions: {
              A: { id: 'west', name: 'West aisle' },
              B: { id: 'east', name: 'East aisle' },
            },
            edges: [
              {
                between: [
                  [1, 3],
                  [2, 3],
                ],
                kind: 'doorway',
              },
            ],
          },
        },
      ],
      placements: [
        {
          entityId: 'hero-1',
          templateId: 'hero',
          locationId: 'pit',
          cell: [2, 1],
          faction: 'party',
        },
        {
          entityId: 'rat-1',
          templateId: 'rat',
          locationId: 'pit',
          cell: [1, 1],
          faction: 'hostile',
        },
      ],
      encounters: [
        { id: 'rats', name: 'Rat', locationId: 'pit', foes: ['rat-1'], provenance: 'homebrew' },
      ],
      state: [],
    });
  }

  const dart = {
    id: 'dart',
    name: 'Dart',
    type: 'ranged',
    bonus: 3,
    range: { normal: 20, long: 40 },
    damage: { average: 1, type: 'piercing' },
  };
  const jab = {
    id: 'jab',
    name: 'Jab',
    type: 'melee',
    bonus: 4,
    damage: { average: 1, type: 'piercing' },
  };
  function armedRat(speedFeet: number, attacks: Record<string, unknown>[]) {
    return { ...RAT, speedFeet, combat: { armorClass: 12, hitPoints: 7, initiative: 2, attacks } };
  }

  function reactionArena(behindStairs: boolean) {
    const adventure = stairArena();
    const cells = adventure.placements as { cell: number[] }[];
    cells[0]!.cell = [9, 1];
    cells[1]!.cell = [behindStairs ? 6 : 5, 2];
    cells[2]!.cell = [behindStairs ? 8 : 3, 2];
    cells[3]!.cell = [1, 3];
    const t = table(1, content({ adventure, rat: armedRat(10, [{ ...jab, reachFeet: 10 }]) }));
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    return t;
  }
  it.each([true, false])(
    'checks sight before leaving a ten-foot reach, stairs=%s (#418)',
    (stairs) => {
      const t = reactionArena(stairs);
      const hints = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.turn!
        .departureRisks;
      expect(hints?.some((c) => c.col === (stairs ? 5 : 6) && c.row === 2) ?? false).toBe(!stairs);
      expect(t.session.projectFor('host').encounter!.turn!.departureRisks).toBeUndefined();
      expect(hints?.some((c) => c.col === 4 && c.row === 2) ?? false).toBe(false);
      const actor = t.state.creatures['hero-2']!;
      const leave = opportunityAttacks(t.session.world, t.state, actor, [
        { col: stairs ? 5 : 6, row: 2 },
      ]);
      expect(leave.steps).toBe(1);
      expect(
        leave.events.some((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1'),
      ).toBe(!stairs);
      expect(
        leave.events.some((e) => e.type === 'CombatActionTaken' && e.payload.cost === 'reaction'),
      ).toBe(!stairs);
    },
  );
  it('shows only the controller a spent Reaction and refreshes it on the reactor’s next turn (#514)', () => {
    const t = reactionArena(false);
    const state = SessionStateSchema.parse(t.state);
    const encounter = state.encounter!;
    encounter.order = ['hero-2', 'hero-1', 'rat-1', 'rat-2'];
    const spent = (who: string) =>
      encounterView(t.session.world, state, who)
        .combatants.filter((c) => c.reactionSpent)
        .map((c) => c.creatureId);
    expect(spent('host')).toEqual([]);
    encounter.effects = [
      { kind: 'reaction', creatureId: 'hero-1', targetId: 'rat-1', round: encounter.round },
      { kind: 'reaction', creatureId: 'rat-2', targetId: 'hero-2', round: encounter.round },
      { kind: 'shield-auto', creatureId: 'hero-2', targetId: 'hero-2', round: encounter.round },
    ];
    expect(encounter.turn!.creatureId).toBe('hero-2');
    expect(spent('host')).toEqual(['hero-1']);
    expect(spent('guest')).toEqual([]);
    expect(
      encounterView(t.session.world, state, 'guest').combatants.some((c) =>
        c.conditions?.includes('reaction'),
      ),
    ).toBe(false);
    encounter.effects = effectsAtTurn(encounter, 'hero-1', encounter.round) ?? [];
    expect(spent('host')).toEqual([]);
    expect(encounter.effects.some((e) => e.kind === 'reaction' && e.creatureId === 'rat-2')).toBe(
      true,
    );
  });
  it('only warns of a visible, usable reaction without spending it (#445)', () => {
    const t = reactionArena(false);
    const state = SessionStateSchema.parse(t.state);
    const risk = () => encounterView(t.session.world, state, 'guest').turn?.departureRisks;
    expect(risk()).toContainEqual({ col: 6, row: 2 });
    expect(state).toEqual(t.state);
    for (const kind of ['hidden', 'blinded', 'paralyzed', 'shocking-grasp', 'reaction'] as const) {
      state.encounter!.effects = [
        { kind, creatureId: 'rat-1', targetId: kind === 'reaction' ? 'hero-2' : 'rat-1', round: 1 },
      ];
      expect(risk()).toBeUndefined();
    }
    state.encounter!.effects = [
      { kind: 'hidden', creatureId: 'hero-2', targetId: 'hero-2', round: 1 },
    ];
    expect(risk()).toBeUndefined();
    state.encounter!.effects = [];
    state.encounter!.turn!.movementLeftFeet = 0;
    expect(risk()).toBeUndefined();
  });
  it('warns of a later exit from reach, with no roll or attacker details (#500)', () => {
    const t = reactionArena(false),
      state = SessionStateSchema.parse(t.state);
    const actor = state.creatures['hero-2']!;
    // Start out of reach. Approach from the east, then withdraw.
    actor.position = positionForAnchor({ col: 6, row: 2 }, 1, actor.position.y);
    const from = { col: 5, row: 2 },
      to = { col: 6, row: 2 };
    const before = SessionStateSchema.parse(state);
    const turn = () => encounterView(t.session.world, state, 'guest').turn!;
    expect(turn().departureRisks).toBeUndefined();
    const risks = turn().routeRisks!;
    const checked = PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.turn!
      .routeRisks!;
    expect(checked.length).toBeLessThanOrEqual(528);
    expect(
      risks
        .flatMap((r) => [r.from, ...r.to])
        .every((c) => c.row >= 1 && c.row <= 3 && c.col > 0 && c.col <= 7),
    ).toBe(true);
    const edge = risks.find((e) => e.from.col === 5 && e.from.row === 2)!;
    expect(Object.keys(edge).sort()).toEqual(['from', 'to']);
    expect(edge.to).toContainEqual(to);
    expect(edge.to).not.toContainEqual({ col: 4, row: 2 });
    expect(encounterView(t.session.world, state, 'host').turn?.routeRisks).toBeUndefined();
    expect(state).toEqual(before);
    expect(
      opportunityAttacks(t.session.world, state, actor, [from, to]).events.some(
        (e) => e.type === 'AttackRolled',
      ),
    ).toBe(true);
    for (const kind of ['hidden', 'blinded', 'reaction'] as const) {
      state.encounter!.effects = [
        {
          kind,
          creatureId: 'rat-1',
          targetId: kind === 'reaction' ? actor.entityId : 'rat-1',
          round: 1,
        },
      ];
      expect(turn().routeRisks?.find((e) => e.from.col === 5 && e.from.row === 2)).toBeUndefined();
    }
    state.encounter!.effects = [];
    state.encounter!.turn!.disengaged = true;
    expect(turn().routeRisks).toBeUndefined();
    state.encounter!.turn!.movementLeftFeet = 5;
    delete state.encounter!.turn!.disengaged;
    expect(turn().routeRisks).toBeUndefined();
  });
  it('spots a mover during a longer route before it leaves reach (#418)', () => {
    const t = reactionArena(false);
    const state = SessionStateSchema.parse(t.state);
    const actor = state.creatures['hero-2']!;
    state.encounter!.effects = [
      { kind: 'hidden', creatureId: actor.entityId, targetId: actor.entityId, round: 1 },
    ];
    const leave = opportunityAttacks(t.session.world, state, actor, [
      { col: 4, row: 2 },
      { col: 5, row: 2 },
      { col: 6, row: 2 },
    ]);
    expect(
      leave.events.filter((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1'),
    ).toHaveLength(1);
    expect(state.encounter!.effects[0]?.kind).toBe('hidden');
  });
  it('keeps a readied shot through a hidden approach and fires once it enters visible reach (#418)', () => {
    const t = reactionArena(true);
    const world = t.session.world,
      id = 'hero-2';
    t.ok(
      t.player('guest', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: t.state.encounter!.turn!.turnId,
          action: 'ready',
          detail: 'shortbow',
        },
      }),
    );
    const state = SessionStateSchema.parse(t.state);
    const foe = state.creatures['rat-1']!;
    const at = (col: number) => ({ ...foe, position: { ...foe.position, x: (col + 0.5) * 600 } });
    const ammo = (s: SessionState) => ammunitionFor(world, s.creatures[id]!, 'shortbow')!.left;
    expect(readiedAttacks(world, state, foe, 0, { approachFrom: at(9) })).toEqual([]);
    expect(ammo(state)).toBe(20);
    const step = at(7);
    const seen = applyPending(state, [
      {
        type: 'RegionsRevealed',
        payload: { locationId: 'pit', regionIds: ['stairs'], holder: { kind: 'party' } },
        audience: { kind: 'party' },
      },
    ]);
    seen.creatures['rat-1'] = step;
    const triggered = readiedAttacks(world, seen, step, 0, { approachFrom: foe });
    expect(triggered.filter((e) => e.type === 'AttackRolled' && e.payload.reaction)).toHaveLength(
      1,
    );
    const next = applyPending(seen, triggered);
    expect(ammo(next)).toBe(19);
    expect(readiedAttacks(world, next, step, 0, { approachFrom: foe })).toEqual([]);
  });

  function firstAttack(options: {
    speedFeet: number;
    attacks: Record<string, unknown>[];
    adjacent?: boolean;
    blocker?: [number, number];
    strong?: [number, number];
  }) {
    const adventure = arena();
    if (options.strong)
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.threeQuartersCover = [
        options.strong,
      ];
    if (options.blocker) {
      (adventure.placements as { cell: number[] }[])[3]!.cell = options.blocker;
      // Keep the intervening ally in place even when it wins initiative at long range.
      const [location] = adventure.locations as { map: Record<string, unknown> }[];
      location!.map.difficultTerrain = [
        [2, 1],
        [2, 2],
        [2, 3],
      ];
    }
    if (options.adjacent) (adventure.placements as { cell: number[] }[])[2]!.cell = [2, 1];
    const t = table(1, content({ adventure, rat: armedRat(options.speedFeet, options.attacks) }));
    startFight(t);
    const before = t.state;
    t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: before.encounter!.turn!.turnId },
      }),
    );
    const events = t.session
      .getEventLog()
      .map((r) => r.event)
      .filter((e) => e.seq > before.lastSeq);
    const attack = events.find(
      (e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1',
    );
    const move = events.find((e) => e.type === 'CreatureMoved' && e.payload.entityId === 'rat-1');
    return {
      attack: attack?.type === 'AttackRolled' ? attack.payload : undefined,
      move: move?.type === 'CreatureMoved' ? move.payload : undefined,
    };
  }

  it.each([
    { ...jab, reachFeet: 10 },
    { ...dart, range: { normal: 10, long: 10 } },
  ])('prefers a visible target on an equal $name choice near stairs (#430)', (weapon) => {
    const run = (near: 'hero-1' | 'hero-2' | 'neither') => {
      const adventure = stairArena();
      const slots = adventure.placements as { cell: number[] }[];
      slots[0]!.cell = [near === 'hero-1' ? 4 : 8, 2];
      slots[1]!.cell = [near === 'hero-2' ? 4 : near === 'neither' ? 1 : 8, 2];
      slots[2]!.cell = [6, 2];
      slots.pop();
      (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
      const bundle = content({ adventure, rat: armedRat(5, [weapon]) });
      const t = table(1, bundle);
      startFight(t);
      t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
        }),
      );
      const event = t.session
        .getEventLog()
        .map((r) => r.event)
        .find((e) => e.type === 'AttackRolled');
      if (event?.type !== 'AttackRolled') throw Error('Expected one immediate attack');
      const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(back.ok && back.session.getState().creatures).toEqual(t.state.creatures);
      return event.payload.targetId;
    };
    expect(run('hero-2')).toBe('hero-2');
    expect(run('hero-1')).toBe('hero-1');
    expect(run('neither')).toBe('hero-1');
  });

  it.each(['clear', 'screen', 'rough', 'rock', 'too far'] as const)(
    'weighs equal-cost firing squares before shooting through a screen, %s (#471)',
    (mode) => {
      const adventure = arena();
      const [location] = adventure.locations as {
        map: { layout: string[]; halfCover?: number[][]; difficultTerrain?: number[][] };
      }[];
      const map = location!.map;
      // Keep the second target screened so this test isolates positions for the first.
      if (mode !== 'clear')
        map.halfCover = [
          [2, 2],
          [2, 3],
        ];
      if (mode === 'rough') map.difficultTerrain = [[3, 1]];
      if (mode === 'rock') map.layout[1] = '#AA#AAABB#';
      const places = adventure.placements as { cell: number[] }[];
      places[0]!.cell = [1, 1];
      places[1]!.cell = [1, 3];
      places[2]!.cell = [mode === 'too far' ? 5 : 4, 2];
      places.pop();
      (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
      const bundle = content({
        adventure,
        rat: armedRat(5, [{ ...dart, range: { normal: 10, long: 30 } }]),
      });
      const t = table(1, bundle);
      startFight(t);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
        }),
      );
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
      const move = events.find((e) => e.type === 'CreatureMoved' && e.payload.entityId === 'rat-1');
      const hit = events.find((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1');
      if (hit?.type !== 'AttackRolled') throw Error('Expected a ranged attack');
      expect(hit.payload).toMatchObject({ attackId: 'dart', targetId: 'hero-1' });
      if (mode === 'too far') {
        expect(move).toBeUndefined();
        expect(hit.payload.edge).toBe('disadvantage');
        return;
      }
      expect(move?.payload).toMatchObject({
        distanceFeet: 5,
        path: [{ col: 3, row: mode === 'screen' ? 1 : 2 }],
      });
      expect(!!hit.payload.halfCover).toBe(mode === 'rough' || mode === 'rock');
    },
  );
  it.each(['clear second', 'equal cover', 'extra cost'] as const)(
    'compares equally affordable shots across targets, %s (#477)',
    (mode) => {
      const adventure = arena();
      const [location] = adventure.locations as {
        map: { halfCover?: number[][]; difficultTerrain?: number[][] };
      }[];
      const map = location!.map;
      map.halfCover =
        mode === 'equal cover'
          ? [
              [2, 1],
              [2, 2],
              [2, 3],
            ]
          : [
              [2, 1],
              [2, 2],
            ];
      if (mode === 'extra cost') map.difficultTerrain = [[3, 3]];
      const places = adventure.placements as { cell: number[] }[];
      places[0]!.cell = [1, 1];
      places[1]!.cell = [1, 3];
      places[2]!.cell = [4, 2];
      places.pop();
      (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
      const bundle = content({
        adventure,
        rat: armedRat(10, [{ ...dart, range: { normal: 10, long: 30 } }]),
      });
      const t = table(1, bundle);
      startFight(t);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
        }),
      );
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
      const move = events.find((e) => e.type === 'CreatureMoved' && e.payload.entityId === 'rat-1');
      const hit = events.find((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1');
      if (hit?.type !== 'AttackRolled') throw Error('Expected a ranged attack');
      const second = mode === 'clear second';
      expect(move?.payload).toMatchObject({
        distanceFeet: 5,
        path: [{ col: 3, row: second ? 3 : 2 }],
      });
      expect(hit.payload).toMatchObject({
        attackId: 'dart',
        targetId: second ? 'hero-2' : 'hero-1',
      });
      expect(!!hit.payload.halfCover).toBe(!second);
    },
  );
  it.each([
    { name: 'prefers Advantage', held: true, second: true, edge: 'advantage' },
    { name: 'avoids Disadvantage', prone: true, second: true, edge: 'none' },
    {
      name: 'evaluates the shot after leaving long range',
      prone: true,
      both: true,
      held: true,
      second: true,
      edge: 'advantage',
    },
    {
      name: 'keeps target order after cancellation',
      both: true,
      held: true,
      poisoned: true,
      edge: 'none',
    },
    {
      name: 'keeps sight ahead of conditions when blind',
      blind: true,
      held: true,
      edge: 'disadvantage',
    },
    { name: 'cannot anticipate conditions beyond stairs', stairs: true, held: true, edge: 'none' },
    { name: 'keeps cover ahead of conditions', cover: true, held: true, edge: 'none' },
    { name: 'never spends more movement for Advantage', farther: true, held: true, edge: 'none' },
  ])('compares visible ranged approaches · $name (#674)', (scenario) => {
    const adventure = scenario.stairs ? stairArena() : arena();
    const places = adventure.placements as { cell: number[] }[];
    places[0]!.cell = scenario.stairs ? [3, 2] : [scenario.farther ? 2 : 1, 1];
    places[1]!.cell = scenario.stairs ? [9, 2] : [1, 3];
    places[2]!.cell = [scenario.stairs ? 6 : scenario.farther ? 5 : 4, 2];
    places.pop();
    (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
    if (scenario.cover)
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.halfCover = [
        [2, 2],
        [2, 3],
      ];
    const bundle = content({
      adventure,
      rat: armedRat(10, [{ ...dart, range: { normal: 10, long: 30 } }]),
    });
    const t = table(1, bundle);
    startFight(t);
    const characterId = 'hero-1',
      turnId = t.state.encounter!.turn!.turnId;
    const apply = (targetId: string, condition: 'restrained' | 'blinded' | 'poisoned') =>
      t.ok(
        t.player('host', {
          type: 'SetCombatCondition',
          payload: { targetId, turnId, condition, active: true },
        }),
      );
    if (scenario.prone)
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { characterId, turnId, action: 'drop-prone' },
        }),
      );
    if (scenario.held) apply('hero-2', 'restrained');
    if (scenario.both) apply(characterId, 'restrained');
    if (scenario.blind) apply('rat-1', 'blinded');
    if (scenario.poisoned) apply('rat-1', 'poisoned');
    if (scenario.stairs) {
      // Each firing square is one step away, but the stair blocks the
      // archer's initial sight of the restrained target.
      const rat = t.state.creatures['rat-1']!;
      for (const [id, col] of [
        ['hero-1', 5],
        ['hero-2', 7],
      ] as const) {
        const target = t.state.creatures[id]!;
        expect(clearPath(t.session.world, t.state, rat, target, 'sight')).toBe(id === 'hero-1');
        const from = { ...rat, position: positionForAnchor({ col, row: 2 }, 1) };
        expect(clearPath(t.session.world, t.state, from, target, 'sight', 10)).toBe(true);
      }
    }
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const result = t.ok(t.player('host', { type: 'EndTurn', payload: { characterId, turnId } }));
    const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
    expect(
      events.filter((e) => e.type === 'CreatureMoved' || e.type === 'AttackRolled'),
    ).toMatchObject([
      {
        type: 'CreatureMoved',
        payload: {
          entityId: 'rat-1',
          distanceFeet: 5,
          path: [
            { col: scenario.stairs ? 5 : scenario.farther ? 4 : 3, row: scenario.cover ? 1 : 2 },
          ],
        },
      },
      {
        type: 'AttackRolled',
        payload: {
          attackerId: 'rat-1',
          attackId: 'dart',
          targetId: scenario.second ? 'hero-2' : 'hero-1',
          edge: scenario.edge,
        },
      },
    ]);
    for (const batch of result.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
  });

  it('takes a clear shot now and breaks equal-distance ties by target id', () => {
    const result = firstAttack({ speedFeet: 5, attacks: [jab, dart] });
    expect(result.move).toBeUndefined();
    expect(result.attack).toMatchObject({ attackId: 'dart', targetId: 'hero-1', edge: 'none' });
  });

  it('takes the less protected shot when both are covered (#479)', () => {
    const choose = (strong: [number, number]) =>
      firstAttack({ speedFeet: 5, attacks: [dart], blocker: [3, 1], strong });
    const shot = choose([2, 2]);
    expect(shot.move).toBeUndefined();
    expect(shot.attack).toMatchObject({ targetId: 'hero-2', halfCover: true });
    expect(shot.attack?.threeQuartersCover).toBeUndefined();
    expect(choose([2, 1]).attack).toMatchObject({ targetId: 'hero-1', halfCover: true });
    expect(choose([3, 1]).attack).toMatchObject({ targetId: 'hero-1', threeQuartersCover: true });
  });

  it.each([20, 5])('breaks equal shots with visible Half Cover at normal range %i ft', (normal) => {
    // Both heroes are 15 ft from rat-1. Its ally can screen either hero or both.
    const shoot = (blocker: [number, number]) =>
      firstAttack({ speedFeet: 5, attacks: [{ ...dart, range: { normal, long: 40 } }], blocker });
    const clear = shoot([2, 2]);
    expect(clear.move).toBeUndefined();
    expect(clear.attack).toMatchObject({
      attackId: 'dart',
      targetId: 'hero-2',
      edge: normal === 5 ? 'disadvantage' : 'none',
    });
    expect(clear.attack?.halfCover).toBeUndefined();
    expect(shoot([2, 1]).attack?.targetId).toBe('hero-1');
    const both = shoot([3, 1]);
    expect(both.attack).toMatchObject({ targetId: 'hero-1', halfCover: true });
  });

  it.each([
    {
      name: 'melee against a restrained target',
      adjacent: true,
      held: true,
      expected: 'hero-2',
      edge: 'advantage',
    },
    { name: 'avoids shooting at a prone target', prone: true, expected: 'hero-2', edge: 'none' },
    {
      name: 'keeps cover priority against a restrained target',
      held: true,
      screen: true,
      expected: 'hero-1',
      edge: 'none',
    },
    {
      name: 'prefers cancelled Disadvantage on a long shot',
      held: true,
      long: true,
      expected: 'hero-2',
      edge: 'none',
    },
    {
      name: 'keeps stable order on two visible advantages',
      both: true,
      held: true,
      expected: 'hero-1',
      edge: 'advantage',
    },
    {
      name: 'keeps stable order when blinded',
      blind: true,
      held: true,
      expected: 'hero-1',
      edge: 'disadvantage',
    },
  ])('compares immediate attack rolls only on a visible tie · $name (#633)', (scenario) => {
    const adventure = arena();
    const places = adventure.placements as { cell: number[] }[];
    if (scenario.adjacent) places[2]!.cell = [2, 1];
    places.pop();
    (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
    if (scenario.screen)
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.halfCover = [[2, 1]];
    const weapon = scenario.adjacent
      ? jab
      : scenario.long
        ? { ...dart, range: { normal: 5, long: 20 } }
        : dart;
    const bundle = content({ adventure, rat: armedRat(5, [weapon]) });
    const t = table(1, bundle);
    startFight(t);
    const characterId = 'hero-1',
      turnId = t.state.encounter!.turn!.turnId;
    const apply = (targetId: string, condition: 'restrained' | 'blinded') =>
      t.ok(
        t.player('host', {
          type: 'SetCombatCondition',
          payload: { targetId, turnId, condition, active: true },
        }),
      );
    if (scenario.held) apply('hero-2', 'restrained');
    if (scenario.both) apply(characterId, 'restrained');
    if (scenario.blind) apply('rat-1', 'blinded');
    if (scenario.prone)
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { characterId, turnId, action: 'drop-prone' },
        }),
      );
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const result = t.ok(t.player('host', { type: 'EndTurn', payload: { characterId, turnId } }));
    const events = result.batches.flatMap((b) => b.events).map((r) => r.event);
    expect(events.filter((e) => e.type === 'AttackRolled')).toMatchObject([
      { payload: { attackerId: 'rat-1', targetId: scenario.expected, edge: scenario.edge } },
    ]);
    expect(events.some((e) => e.type === 'CreatureMoved')).toBe(false);
    for (const batch of result.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
  });

  it('prefers adjacent melee even with a ranged attack listed first', () => {
    const result = firstAttack({ speedFeet: 10, attacks: [dart, jab], adjacent: true });
    expect(result.move).toBeUndefined();
    expect(result.attack).toMatchObject({ attackId: 'jab', edge: 'none' });
  });

  it('uses a long shot when a better attack is out of reach and closes when affordable', () => {
    const short = { ...dart, range: { normal: 5, long: 20 } };
    const shot = firstAttack({ speedFeet: 5, attacks: [jab, short] });
    expect(shot.move).toBeUndefined();
    expect(shot.attack).toMatchObject({ attackId: 'dart', edge: 'disadvantage' });
    const close = firstAttack({ speedFeet: 10, attacks: [jab, short] });
    expect(close.move?.distanceFeet).toBe(10);
    expect(close.attack).toMatchObject({ attackId: 'jab', edge: 'none' });
  });

  it.each([dart, { ...jab, reachFeet: 10 }])(
    'respects walls with $name before and after movement',
    (weapon) => {
      function act(speedFeet: number) {
        const t = new Table({
          seed: 1,
          content: content({ adventure: wallArena(), rat: armedRat(speedFeet, [weapon]) }),
          players: [
            { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
          ],
        });
        const rat = t.state.creatures['rat-1']!,
          hero = t.state.creatures['hero-1']!;
        const option = findAttack(t.session.world, rat, weapon.id)!;
        expect(reachProblem(t.session.world, t.state, rat, hero, option)).toContain('wall');
        t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
        rollPending(t, d20(1));
        return t.session.getEventLog().map((r) => r.event);
      }
      const blocked = act(5);
      expect(blocked.some((e) => e.type === 'AttackRolled')).toBe(false);
      expect(blocked.find((e) => e.type === 'CreatureMoved')?.payload).toMatchObject({
        distanceFeet: 5,
      });
      const around = act(20);
      const move = around.find((e) => e.type === 'CreatureMoved');
      const attack = around.find((e) => e.type === 'AttackRolled');
      expect(move?.type === 'CreatureMoved' && move.payload.path.at(-1)).toEqual({
        col: 2,
        row: 3,
      });
      expect(attack?.payload).toMatchObject({ attackId: weapon.id, targetId: 'hero-1' });
      expect(move!.seq).toBeLessThan(attack!.seq);
    },
  );

  it('keeps blocked squares out of both the spell preview and the target list', () => {
    const t = new Table({
      seed: 1,
      content: content({ adventure: wallArena() }),
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    const actor = t.state.creatures['hero-1']!;
    const areas = waveAreas(t.session.world, t.state, actor);
    expect(areas.find((a) => a.direction === 'west')).toMatchObject({ cells: [], targets: [] });
    expect(areas.find((a) => a.direction === 'south')?.cells).toEqual([
      { col: 2, row: 2 },
      { col: 2, row: 3 },
    ]);
  });

  it('projects an intervening wall for the active player and rejects the actual attack', () => {
    const t = new Table({
      seed: 1,
      content: content({ adventure: wallArena() }),
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    startFight(t);
    const view = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
    const id = view.turn!.turnId;
    expect(view.attacks.find((a) => a.attackId === 'club')?.targetIssues).toEqual([
      { targetId: 'rat-1', reason: 'blocked' },
    ]);
    const before = t.state;
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: { turnId: id, characterId: 'hero-1', targetId: 'rat-1', attackId: 'club' },
      }),
      'unreachable',
    );
    expect(t.state).toEqual(before);
  });

  it('keeps range distinct from cover and reserves weapon hints for the controller', () => {
    const t = table();
    startFight(t);
    const hero = t.session.projectFor('host').encounter!;
    expect(hero.attacks.find((a) => a.attackId === 'club')?.targetIssues).toEqual(
      expect.arrayContaining([
        { targetId: 'rat-1', reason: 'distance' },
        { targetId: 'rat-2', reason: 'distance' },
      ]),
    );
    expect(t.session.projectFor('guest').encounter!.attacks).toEqual([]);
  });

  it('walks around a wall to a legal spot and bites, instead of standing still', () => {
    const t = new Table({
      seed: 1,
      content: content({ adventure: wallArena() }),
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    rollPending(t, d20(1)); // The rat goes first.
    const bites = t.session.getEventLog().filter((r) => r.event.type === 'AttackRolled');
    expect(bites).toHaveLength(1);
    const moved = t.session.getEventLog().find((r) => r.event.type === 'CreatureMoved')!;
    expect(moved.event.type === 'CreatureMoved' && moved.event.payload.path.at(-1)).toEqual({
      col: 2,
      row: 2,
    });
  });

  it('stops a large mover only where its whole footprint may stand', () => {
    const path = [
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 3, row: 0 },
    ];
    // A creature that is down at (3,1): the 2x2 footprint anchored at (2,0) covers it.
    const noStopping = new Set(['3,1']);
    expect(affordable(path, 10, noStopping, 2)).toEqual([{ col: 1, row: 0 }]);
    expect(affordable(path, 10, noStopping, 1)).toEqual(path.slice(0, 2));
  });
});

// Review round 2 (owner review of #100 at 30f43df): hidden survivors, retreat secrecy, stale
// choices across fights, and the fight waiting for the GM everywhere.

/**
 * A chain of rooms: the party's floor (A), a passage (B) and a den (C), with open doorways
 * between them. From A the party sees A and B; the den shows only once someone stands in B.
 *
 *   0123456789
 * 0 ##########
 * 1 #AAAAABBC#
 * 2 #AAAAABBC#
 * 3 #AAAAABBC#
 * 4 ##########
 */
function chainArena(
  placements: Record<string, unknown>[],
  encounter: Record<string, unknown>,
): Record<string, unknown> {
  const doorways = (left: number) =>
    [1, 2, 3].map((row) => ({
      between: [
        [left, row],
        [left + 1, row],
      ],
      kind: 'doorway',
    }));
  return arena({
    locations: [
      {
        id: 'pit',
        name: 'Pit',
        map: {
          layout: ['##########', '#AAAAABBC#', '#AAAAABBC#', '#AAAAABBC#', '##########'],
          regions: {
            A: { id: 'floor', name: 'Floor' },
            B: { id: 'tunnel', name: 'Tunnel' },
            C: { id: 'den', name: 'Den' },
          },
          edges: [...doorways(5), ...doorways(7)],
        },
      },
    ],
    placements: [
      { entityId: 'hero-1', templateId: 'hero', locationId: 'pit', cell: [1, 2], faction: 'party' },
      {
        entityId: 'hero-2',
        templateId: 'fighter',
        locationId: 'pit',
        cell: [2, 1],
        faction: 'party',
      },
      ...placements,
    ],
    encounters: [
      {
        id: 'rats',
        name: 'Rats in the pit',
        locationId: 'pit',
        provenance: 'homebrew',
        onEnd: [{ when: ['victory', 'foes-fled'], setState: ['pit-rats', 'gone'] }],
        ...encounter,
      },
    ],
  });
}

const ratAt = (entityId: string, cell: [number, number]) => ({
  entityId,
  templateId: 'rat',
  locationId: 'pit',
  cell,
  faction: 'hostile',
  npc: { attitude: 'hostile', description: 'A big rat.', gmNotes: 'Hungry.' },
});

/** Rolls every hero's Initiative: 20 for `first`, 1 for the others. */
function rollInitiative(t: Table, first: string) {
  while (t.state.encounter?.roll?.kind === 'initiative') {
    rollPending(t, d20(t.state.encounter.roll.creatureId === first ? 20 : 1));
  }
}

/** Ends every turn but hero-2's until it is hero-2's turn (or the fight is over). */
function untilTurnOf(t: Table, characterId: string) {
  for (let i = 0; i < 20 && t.state.encounter; i += 1) {
    const turn = t.state.encounter.turn;
    if (turn?.creatureId === characterId) return;
    if (!turn || t.state.encounter.roll) throw new Error('The fight is waiting on a roll');
    t.ok(
      t.player(PLAYER_OF[turn.creatureId]!, {
        type: 'EndTurn',
        payload: { characterId: turn.creatureId, turnId: turn.turnId },
      }),
    );
  }
}

/** hero-2 attacks an adjacent target on its turn and kills it with a Critical Hit (2d8 + 3). */
function critOn(t: Table, targetId: string) {
  t.ok(
    t.player('guest', {
      type: 'CombatAttack',
      payload: { characterId: 'hero-2', targetId, attackId: 'longsword', ...turnOf(t, 'hero-2') },
    }),
  );
  rollPending(t, d20(20));
  rollPending(t, {
    method: 'manual',
    dice: [
      { sides: 8, value: 8 },
      { sides: 8, value: 8 },
    ],
  });
}

/** Everything each player has been sent or can read back, now and after a reload. */
function everythingSent(t: Table, bundle: ContentBundle): string {
  const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
  if (!restored.ok) throw new Error('restore failed');
  return JSON.stringify(
    ['host', 'guest'].flatMap((playerId) => [
      t.session.projectFor(playerId),
      t.session.eventsFor(playerId, 0),
      restored.session.projectFor(playerId),
      restored.session.eventsFor(playerId, 0),
    ]),
  );
}

describe('hidden foes and the end of a fight (review round 2)', () => {
  const bundle = content({
    adventure: chainArena([ratAt('rat-1', [3, 1]), ratAt('rat-3', [8, 2])], {
      foes: ['rat-1', 'rat-3'],
    }),
  });

  it('does not complete the encounter while an unseen foe lives; it ends once, after it is found', () => {
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    expect(t.state.encounter!.combatants.map((c) => c.creatureId)).not.toContain('rat-3');
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-1');
    // The fight the party saw is over ...
    expect(t.state.encounter).toBeNull();
    // ... but the encounter is not: nothing recorded, nothing set.
    expect(t.state.encountersEnded).toEqual([]);
    expect(t.state.adventureState['pit-rats']?.value ?? 'nesting').toBe('nesting');
    const ended = t.session.getEventLog().filter((r) => r.event.type === 'EncounterEnded');
    expect(ended.map((r) => r.event.payload)).toMatchObject([
      { outcome: 'victory', unfinished: true },
    ]);
    // Players (live, history, reload) see an ordinary victory and nothing of the den or rat-3.
    const sent = everythingSent(t, bundle);
    expect(sent).toContain('"outcome":"victory"');
    expect(sent).not.toContain('unfinished');
    expect(sent).not.toContain('rat-3');

    // Walking into the passage shows the den and the rat in it; attacking it starts the
    // encounter again.
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 7, row: 2 } },
      }),
    );
    expect(JSON.stringify(t.session.projectFor('guest'))).toContain('rat-3');
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-3', attackId: 'longsword' },
      }),
    );
    while (t.state.encounter?.roll?.kind === 'initiative') {
      rollPending(t, d20(t.state.encounter.roll.creatureId === 'hero-2' ? 20 : 1));
    }
    expect(t.state.encounter!.combatants.map((c) => c.creatureId)).toContain('rat-3');
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-3');
    expect(t.state.encounter).toBeNull();
    expect(t.state.encountersEnded).toEqual([{ encounterId: 'rats', outcome: 'victory' }]);
    expect(t.state.adventureState['pit-rats']?.value).toBe('gone');
    const setOnce = t.session
      .getEventLog()
      .filter((r) => r.event.type === 'AdventureStateChanged' && r.event.payload.id === 'pit-rats');
    expect(setOnce).toHaveLength(1);
    t.rejected(
      t.gm({ type: 'StartEncounter', payload: { encounterId: 'rats' } }),
      'unknown-target',
    );
  });
});

describe('a retreat out of sight (review round 2)', () => {
  const bundle = content({
    adventure: chainArena([ratAt('rat-2', [3, 1]), ratAt('rat-1', [6, 2])], {
      foes: ['rat-1', 'rat-2'],
      retreat: { whenDownAtLeastPercent: 50, toRegion: 'den' },
    }),
  });

  it.each([true, false])(
    'checks sight at Command and standing before a foe approaches, unseen %s (#754)',
    (unseen) => {
      const t = table(1, bundle);
      startFight(t);
      untilTurnOf(t, 'hero-1');
      const state = SessionStateSchema.parse(t.state);
      const fight = state.encounter!;
      const foe = state.creatures['rat-1']!;
      foe.position = positionForAnchor({ col: unseen ? 8 : 6, row: 2 }, 1, foe.position.y);
      fight.order = ['hero-1', 'rat-1', 'hero-2', 'rat-2'];
      fight.effects = [
        { kind: 'prone', creatureId: 'hero-1', targetId: 'rat-1', round: fight.round },
        {
          kind: 'command',
          creatureId: 'hero-1',
          targetId: 'rat-1',
          round: fight.round,
          detail: 'approach',
        },
      ];
      const make = () =>
        createGameSession(
          t.session.world,
          state,
          t.session.getEventLog(),
          t.session.getCommandLedger(),
        );
      const session = make();
      expect(session.projectFor('host').creatures.some((c) => c.entityId === 'rat-1')).toBe(
        !unseen,
      );
      const result = t.ok(
        session.submit(
          playerIssuer('host'),
          {
            id: 'command-visibility',
            type: 'EndTurn',
            payload: { characterId: 'hero-1', turnId: fight.turn!.turnId },
          },
          t.now,
        ),
      );
      const actions = result.batches
        .flatMap((batch) => batch.events)
        .filter(
          ({ event }) => event.type === 'CombatActionTaken' && event.payload.creatureId === 'rat-1',
        );
      expect(actions).toHaveLength(2);
      for (const action of actions) {
        const event = GameEventSchema.parse(action.event);
        if (event.type !== 'CombatActionTaken') throw Error('Expected a combat action');
        expect(event.payload.unseen).toBe(unseen ? true : undefined);
        expect(action.audience.kind).toBe(unseen ? 'server' : 'party');
      }
      const after = session.getState();
      expect(
        after.encounter?.effects?.some((e) => e.kind === 'command' || e.kind === 'prone'),
      ).toBe(false);
      expect(session.projectFor('host').creatures.some((c) => c.entityId === 'rat-1')).toBe(true);
      const replay = make();
      for (const batch of result.batches) replay.replay(batch);
      expect(replay.getState()).toEqual(after);
      const restored = restoreSession(createSaveFile(session), bundle);
      if (!restored.ok) throw Error(restored.problems.join(', '));
      const ids = new Set(actions.map(({ event }) => event.seq));
      for (const seat of ['host', 'guest']) {
        for (const copy of [session, replay, restored.session]) {
          expect(copy.eventsFor(seat, state.lastSeq).filter((e) => ids.has(e.seq))).toHaveLength(
            unseen ? 0 : 2,
          );
          expect(copy.projectFor(seat).transcript.filter((e) => ids.has(e.seq))).toHaveLength(
            unseen ? 0 : 2,
          );
        }
      }
      if (!unseen) return;
      // Prior saves and journals recorded only the server audience on a
      // stand. Preserve that evidence even now that the actor is visible.
      const saved = createSaveFile(session);
      const stand = saved.events.find(({ event }) => event.seq === actions[1]!.event.seq)!.event;
      if (stand.type !== 'CombatActionTaken') throw Error('Expected standing');
      delete stand.payload.unseen;
      saved.state.transcript.push({
        seq: stand.seq,
        holder: { kind: 'party' },
        item: {
          kind: 'combat-action',
          creatureId: 'rat-1',
          label: stand.payload.label,
        },
      });
      const old = restoreSession(saved, bundle);
      expect(old.ok && old.session.getState().transcript).toEqual(after.transcript);
      const legacy = make();
      for (const batch of result.batches)
        legacy.replay({
          ...batch,
          events: batch.events.map((r) => (r.event.seq === stand.seq ? { ...r, event: stand } : r)),
        });
      expect(legacy.getState()).toEqual(after);
    },
  );

  it('records the repeat save on the server while the foe remains out of sight (#756)', () => {
    const t = table(1, bundle);
    startFight(t);
    untilTurnOf(t, 'hero-1');
    const state = SessionStateSchema.parse(t.state);
    const fight = state.encounter!;
    const source = { creatureId: 'hero-1', targetId: 'rat-1', round: fight.round };
    state.creatures['rat-1']!.position = positionForAnchor({ col: 8, row: 2 }, 1);
    fight.order = ['hero-1', 'rat-1', 'hero-2', 'rat-2'];
    fight.effects = [
      { ...source, kind: 'command', detail: 'halt' },
      { ...source, kind: 'deafened', dc: 14, source: 'blindness-deafness', duration: 10 },
    ];
    const session = createGameSession(t.session.world, state);
    const result = t.ok(
      session.submit(
        playerIssuer('host'),
        {
          id: 'private-repeat',
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: fight.turn!.turnId },
        },
        t.now,
      ),
    );
    const record = result.batches
      .flatMap((b) => b.events)
      .find(
        ({ event: e }) =>
          e.type === 'CombatActionTaken' && e.payload.label.startsWith('end of turn'),
      );
    if (record?.event.type !== 'CombatActionTaken') throw Error('Expected end-of-turn save');
    expect(record.audience.kind).toBe('server');
    expect(record.event.payload.roll?.dice.rawDice.map((d) => d.sides)).toEqual([20]);
    for (const seat of ['host', 'guest']) {
      expect(session.eventsFor(seat, state.lastSeq).some((e) => e.seq === record.event.seq)).toBe(
        false,
      );
      expect(session.projectFor(seat).transcript.some((e) => e.seq === record.event.seq)).toBe(
        false,
      );
    }
  });

  it('checks unseen targets, save sources and effect participants independently (#754)', () => {
    const t = table(1, bundle);
    startFight(t);
    const state = SessionStateSchema.parse(t.state);
    state.creatures['rat-1']!.position = positionForAnchor({ col: 8, row: 2 }, 1);
    const effect = { kind: 'prone', creatureId: 'hero-1', targetId: 'rat-1', round: 1 } as const;
    for (const extra of [
      { targetId: 'rat-1' },
      { saveSource: 'rat-1' },
      { effect },
      { effects: [{ ...effect, creatureId: 'rat-1', targetId: 'hero-1' }] },
    ]) {
      const pending = combatActionVisibility(t.session.world, state, {
        type: 'CombatActionTaken',
        audience: { kind: 'party' },
        payload: {
          encounterId: 'rats',
          creatureId: 'hero-1',
          label: 'effect',
          cost: 'free',
          ...extra,
        },
      });
      expect(pending.audience.kind).toBe('server');
      expect(pending.payload.unseen).toBe(true);
    }
  });

  it('keeps unwitnessed flight out of an active roster and reconnect', () => {
    const fight = content({
      adventure: chainArena(
        [ratAt('rat-2', [3, 1]), ratAt('rat-1', [6, 2]), ratAt('rat-3', [1, 3])],
        {
          foes: ['rat-1', 'rat-2', 'rat-3'],
          retreat: { whenDownAtLeastPercent: 30, toRegion: 'den' },
        },
      ),
    });
    const t = table(1, fight);
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-2');
    // A surviving effect on a different target must not require a departed
    // actor to still be present when advancing to the next initiative slot.
    expect(t.state.encounter!.effects).toContainEqual(
      expect.objectContaining({ kind: 'sap', targetId: 'rat-2' }),
    );
    for (let i = 0; i < 4 && !t.state.encountersFled['rats']?.includes('rat-1'); i++) {
      const turn = t.state.encounter!.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: turn.turnId },
        }),
      );
    }
    expect(t.state.encountersFled['rats']).toContain('rat-1');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), fight);
    if (!restored.ok) throw new Error('restore failed');
    for (const session of [t.session, restored.session])
      for (const id of ['host', 'guest']) {
        const roster = session.projectFor(id).encounter!.combatants;
        expect(roster.some((c) => c.creatureId === 'rat-1')).toBe(false);
        expect(JSON.stringify(session.eventsFor(id, 0))).not.toContain('CombatantFled');
      }
  });

  it('never shows where a fleeing foe went: not live, not in history, not after a reload', () => {
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const live: Record<string, unknown[]> = { host: [], guest: [] };
    const send = (playerId: string, command: Parameters<Table['player']>[1]) => {
      const result = t.ok(t.player(playerId, command));
      // As the host delivers a batch: projected against the state right after it.
      for (const viewer of ['host', 'guest']) {
        for (const recorded of result.batches.flatMap((b) => b.events)) {
          const sentEvent = projectEventFor(t.session.world, t.state, recorded, viewer);
          if (sentEvent) live[viewer]!.push(sentEvent);
        }
      }
    };
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-2');
    while (t.state.encounter) {
      const turn = t.state.encounter.turn!;
      send(PLAYER_OF[turn.creatureId]!, {
        type: 'EndTurn',
        payload: { characterId: turn.creatureId, turnId: turn.turnId },
      });
    }
    // On the server, the whole retreat into the den is kept for replay.
    const retreat = t.session
      .getEventLog()
      .find((r) => r.event.type === 'CreatureMoved' && r.event.payload.entityId === 'rat-1')!;
    expect(retreat.event.type === 'CreatureMoved' && retreat.event.payload.toRegions).toEqual([
      'den',
    ]);
    expect(t.state.encountersEnded).toEqual([{ encounterId: 'rats', outcome: 'foes-fled' }]);
    // To players it never arrives anywhere: the rat is gone, and so is its path.
    const sent = JSON.stringify(live) + everythingSent(t, bundle);
    expect(sent).not.toContain('"den"');
    for (const viewer of ['host', 'guest']) {
      const moves = [...live[viewer]!, ...t.session.eventsFor(viewer, 0)].filter(
        (e) =>
          (e as { type: string }).type === 'CreatureMoved' &&
          (e as { payload: { entityId: string } }).payload.entityId === 'rat-1',
      );
      expect(moves).toEqual([]);
    }
  });

  it('cuts a move that leaves the party’s sight at the last cell it can see', () => {
    const t = table(1, bundle);
    const recorded = {
      event: {
        seq: 999,
        type: 'CreatureMoved',
        payload: {
          entityId: 'rat-1',
          locationId: 'pit',
          from: { x: 6 * 600 + 300, y: 0, z: 2 * 600 + 300 },
          to: { x: 8 * 600 + 300, y: 0, z: 2 * 600 + 300 },
          path: [
            { col: 7, row: 2 },
            { col: 8, row: 2 },
          ],
          distanceFeet: 10,
          fromRegions: ['tunnel'],
          toRegions: ['den'],
        },
      },
      audience: { kind: 'party' },
      issuer: { kind: 'system' },
    } as Parameters<typeof projectEventFor>[2];
    const sent = projectEventFor(t.session.world, t.state, recorded, 'host');
    expect(sent?.payload).toEqual({
      entityId: 'rat-1',
      locationId: 'pit',
      from: { x: 6 * 600 + 300, y: 0, z: 2 * 600 + 300 },
      to: { x: 7 * 600 + 300, y: 0, z: 2 * 600 + 300 },
      path: [{ col: 7, row: 2 }],
      distanceFeet: 5,
      fromRegions: [],
      toRegions: [],
    });
  });
});

describe('choices bound to one turn of one fight (review round 2)', () => {
  const bundle = content({
    adventure: arena({
      encounters: [
        {
          id: 'first',
          name: 'First rat',
          locationId: 'pit',
          foes: ['rat-1'],
          provenance: 'homebrew',
        },
        {
          id: 'second',
          name: 'Second rat',
          locationId: 'pit',
          foes: ['rat-2'],
          provenance: 'homebrew',
        },
      ],
    }),
  });

  function gmStart(t: Table, encounterId: string) {
    t.ok(t.gm({ type: 'StartEncounter', payload: { encounterId } }));
    while (t.state.encounter?.roll?.kind === 'initiative') {
      rollPending(t, d20(t.state.encounter.roll.creatureId === 'hero-1' ? 20 : 1));
    }
    untilTurnOf(t, 'hero-1');
    return t.state.encounter!.turn!.turnId;
  }

  it('refuses a choice from an earlier fight in a later one with the same round, and outside any fight', () => {
    const t = table(1, bundle);
    const first = gmStart(t, 'first');
    expect(t.state.encounter!.round).toBe(1);
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'first' } }));
    // Between fights: a late attack starts nothing, a late move does nothing.
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-1', targetId: 'rat-2', attackId: 'club', turnId: first },
      }),
      'not-your-turn',
    );
    expect(t.state.encounter).toBeNull();
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 2 }, turnId: first },
      }),
      'not-your-turn',
    );
    t.rejected(
      t.player('host', {
        type: 'EnterRegion',
        payload: { characterId: 'hero-1', regionId: 'tunnel', turnId: first },
      }),
      'not-your-turn',
    );
    const second = gmStart(t, 'second');
    expect(t.state.encounter!.round).toBe(1);
    expect(second).not.toBe(first);
    const before = t.state;
    for (const late of [
      { type: 'EndTurn', payload: { characterId: 'hero-1', turnId: first } },
      { type: 'CombatDash', payload: { characterId: 'hero-1', turnId: first } },
      {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 2 }, turnId: first },
      },
      // Sent as ordinary movement before the fight, and arriving during it.
      {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 2 } },
      },
      // "Enter the tunnel" in chat is bound the same way.
      {
        type: 'EnterRegion',
        payload: { characterId: 'hero-1', regionId: 'tunnel', turnId: first },
      },
      { type: 'EnterRegion', payload: { characterId: 'hero-1', regionId: 'tunnel' } },
    ] as const) {
      t.rejected(t.player('host', late), 'not-your-turn');
    }
    expect(t.state).toBe(before);
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: {
          characterId: 'hero-1',
          destination: { col: 2, row: 2 },
          immediateOnly: true,
          turnId: second,
        },
      }),
    );
    t.ok(t.player('host', { type: 'EndTurn', payload: { characterId: 'hero-1', turnId: second } }));
    untilTurnOf(t, 'hero-1');
    // hero-1's next turn: a move made for the last one is late.
    expect(t.state.encounter!.turn!.turnId).not.toBe(second);
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: {
          characterId: 'hero-1',
          destination: { col: 2, row: 3 },
          immediateOnly: true,
          turnId: second,
        },
      }),
      'not-your-turn',
    );
    // After the fight, ordinary movement needs no turn.
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'second' } }));
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 3 } },
      }),
    );
  });
});

describe('the fight waits for the GM everywhere (review round 2)', () => {
  it('starts no ruling elsewhere while a combat roll waits, and never auto-rolls under the GM', () => {
    const base = arena();
    const bundle = content({
      adventure: {
        ...base,
        locations: [
          ...(base['locations'] as object[]),
          {
            id: 'hall',
            name: 'Hall',
            map: {
              layout: ['#####', '#HHH#', '#####'],
              regions: { H: { id: 'hall-floor', name: 'Hall' } },
            },
          },
        ],
        placements: (base['placements'] as Record<string, unknown>[]).map((p) =>
          p['entityId'] === 'hero-2' ? { ...p, locationId: 'hall', cell: [1, 1] } : p,
        ),
      },
    });
    const t = table(1, bundle);
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    expect(t.state.encounter!.roll).toMatchObject({ kind: 'initiative', creatureId: 'hero-1' });
    t.rejected(
      t.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', text: 'I search the hall.', intentType: 'search' },
      }),
      'not-now',
    );
    expect(t.state.attention).toBeNull();
    // Had the GM been deciding something, the deadline would wait for it.
    const deadline = t.state.encounter!.roll!.deadlineAt ?? 0;
    const busy = { ...t.state, attention: t.state.attention ?? ({} as never) };
    expect(dueTimers(busy, deadline + 1).map((c) => c.type)).not.toContain('AutoRollCombat');
    expect(dueTimers(t.state, deadline + 1).map((c) => c.type)).toContain('AutoRollCombat');
  });

  it('takes a correction to 0 while the GM decides, and moves the fight on only once the GM is free', () => {
    const t = table();
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    const turn = t.state.encounter!.turn!;
    expect(turn.creatureId).toBe('hero-1');
    const a = t.declare('guest', 'hero-2', 'talk', [], 'Hold on, I am coming!')!;
    expect(t.state.attention).not.toBeNull();
    const correction = t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    // Taken, but nothing in the fight moves while the GM decides.
    expect(t.state.creatures['hero-1']!.expended?.hitPointsLost).toBe(12);
    expect(t.eventTypes(correction)).not.toContain('CombatTurnStarted');
    expect(t.eventTypes(correction)).not.toContain('AttackRolled');
    expect(t.state.encounter!.turn).toEqual(turn);
    const ref = t.start(a, 'adjudication');
    t.ok(
      t.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences: [], purpose: 'converse' } }),
    );
    expect(t.state.encounter!.turn).toEqual(turn);
    const done = t.narrateAndComplete(a);
    // Once the GM is free, the fight goes on past the character at 0 Hit Points.
    expect(t.eventTypes(done)).toContain('CombatTurnStarted');
    expect(t.state.encounter?.turn?.creatureId).not.toBe('hero-1');
  });
});

// Follow-up review (owner comment on #100 and Codex): talk that tries to act, help from someone
// down, and a fight nobody left can finish.

const LEVER_ADVENTURE = () =>
  arena({
    objects: [
      {
        id: 'lever',
        name: 'Lever',
        description: 'An iron lever set in the wall.',
        locationId: 'pit',
        place: { kind: 'feature', cell: [2, 1] },
        state: 'closed',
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
      {
        id: 'gate',
        label: 'Gate',
        values: ['closed', 'open'],
        initial: 'closed',
        visibility: 'party',
        setBy: 'authored',
      },
    ],
    interactions: [
      {
        id: 'pull-lever',
        on: { object: 'lever' },
        label: 'Pull the lever',
        words: ['pull'],
        purpose: 'operate',
        resolution: 'no-roll',
        success: [{ category: 'set-state', id: 'gate', value: 'open' }],
        provenance: 'homebrew',
      },
      {
        id: 'heave-lever',
        on: { object: 'lever' },
        label: 'Heave the stiff lever',
        words: ['heave'],
        purpose: 'operate',
        resolution: { check: { ability: 'strength', skill: 'athletics', dc: 12 } },
        success: [{ category: 'set-state', id: 'gate', value: 'open' }],
        provenance: 'homebrew',
      },
    ],
  });

describe('talking is not acting in a fight (review follow-up)', () => {
  const bundle = content({ adventure: LEVER_ADVENTURE() });

  for (const intentType of ['talk', 'insight'] as const) {
    it(`refuses a lever pulled by ${intentType} off turn, checked or not, and keeps the words`, () => {
      const t = table(1, bundle);
      startFight(t, { 'hero-1': 20, 'hero-2': 1 });
      expect(t.state.encounter!.turn!.creatureId).toBe('hero-1');
      const turn = t.state.encounter!.turn;
      const a = t.declare('guest', 'hero-2', intentType, ['lever'], 'I pull the lever.')!;
      const ref = t.start(a, 'adjudication');
      t.rejected(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: { ref, consequences: [], purpose: 'operate', interactionId: 'pull-lever' },
        }),
        'out-of-bounds',
      );
      t.rejected(
        t.gm({ type: 'CommitCheck', payload: { ref, interactionId: 'heave-lever' } }),
        'out-of-bounds',
      );
      t.rejected(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            consequences: [{ category: 'set-state', id: 'gate', value: 'open' }],
            purpose: 'other',
          },
        }),
        'out-of-bounds',
      );
      expect(t.state.adventureState['gate']?.value ?? 'closed').toBe('closed');
      const types = t.session.getEventLog().map((r) => r.event.type);
      expect(types).not.toContain('RollRequested');
      expect(types).not.toContain('InteractionResolved');
      // What the character says is still answered.
      t.ok(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: { ref, consequences: [], purpose: 'converse' },
        }),
      );
      t.narrateAndComplete(a);
      expect(t.state.encounter!.turn).toEqual(turn);
    });
  }
});

describe('help from someone at 0 Hit Points (review follow-up)', () => {
  const zero = (t: Table) =>
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
  const perception = {
    ability: 'wisdom' as const,
    skill: 'perception' as const,
    permitted: [],
    outcomes: { success: [], failure: [] },
  };
  const help = (t: Table, a: number) =>
    t.player('guest', {
      type: 'Assist',
      payload: { adjudicationId: a, characterId: 'hero-2', kind: 'assist', text: 'I help.' },
    });

  it('refuses the help of a character who is down', () => {
    const t = table();
    zero(t);
    const a = t.declare('host', 'hero-1', 'search', [], 'I look around the pit.')!;
    t.rejected(help(t, a), 'precondition-failed');
  });

  it('gives no Advantage for help from someone who went down before the roll', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'search', [], 'I look around the pit.')!;
    t.ok(help(t, a));
    zero(t);
    t.ok(t.commit(a, perception));
    expect(t.record(a).request!.edges ?? []).toEqual([]);
  });
});

describe('a fight nobody left can finish (review follow-up)', () => {
  /** One room cut in two by a wall: the rat on one side, the heroes on the other. */
  const bundle = content({
    adventure: arena({
      locations: [
        {
          id: 'pit',
          name: 'Pit',
          map: {
            layout: ['#######', '#AA#AA#', '#######'],
            regions: { A: { id: 'floor', name: 'Floor' } },
          },
        },
      ],
      placements: [
        {
          entityId: 'hero-1',
          templateId: 'hero',
          locationId: 'pit',
          cell: [1, 1],
          faction: 'party',
        },
        {
          entityId: 'hero-2',
          templateId: 'fighter',
          locationId: 'pit',
          cell: [2, 1],
          faction: 'party',
        },
        ratAt('rat-1', [5, 1]),
      ],
      encounters: [
        { id: 'rats', name: 'Rat', locationId: 'pit', foes: ['rat-1'], provenance: 'homebrew' },
      ],
    }),
  });

  it('stops, unsettled, when only automated combatants are left and none can reach another', () => {
    const t = new Table({
      seed: 1,
      content: bundle,
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    rollPending(t, d20(20));
    untilTurnOf(t, 'hero-1');
    // hero-1 goes down; hero-2 (nobody plays it) and the rat cannot reach each other.
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    expect(t.state.creatures['hero-1']!.expended?.hitPointsLost).toBe(12);
    expect(t.state.encounter).toBeNull();
    const ended = t.session.getEventLog().filter((r) => r.event.type === 'EncounterEnded');
    expect(ended.map((r) => r.event.payload)).toMatchObject([
      { outcome: 'stopped', unfinished: true },
    ]);
    expect(t.state.encountersEnded).toEqual([]);
    expect(JSON.stringify(t.session.eventsFor('host', 0))).not.toContain('unfinished');
    // It saves and loads; nothing spins on the way back.
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.session.getState().encounter).toBeNull();
  });
});

// Review round 3 (owner review of #100 at 9a8e9ce): the authored roster across partial fights,
// rulings for someone who drops to 0, and off-turn moves that try to wait in the queue.

describe('the whole authored roster counts (review round 3)', () => {
  const fixture = (percent: number, when: string[]) =>
    content({
      adventure: chainArena(
        [ratAt('rat-1', [3, 1]), ratAt('rat-2', [4, 3]), ratAt('rat-3', [8, 2])],
        {
          foes: ['rat-1', 'rat-2', 'rat-3'],
          retreat: { whenDownAtLeastPercent: percent, toRegion: 'tunnel' },
          onEnd: [{ when, setState: ['pit-rats', 'gone'] }],
        },
      ),
    });

  it('breaks at its share of every authored foe, hidden ones included', () => {
    const t = table(1, fixture(50, ['victory', 'foes-fled']));
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-1'); // 1 of 3 down: not half.
    const turn = t.state.encounter!.turn!;
    t.ok(
      t.player('guest', {
        type: 'EndTurn',
        payload: { characterId: 'hero-2', turnId: turn.turnId },
      }),
    );
    expect(t.state.encounter?.combatants.find((c) => c.creatureId === 'rat-2')?.fled).toBe(false);
    const fled = t.session.getEventLog().filter((r) => r.event.type === 'CombatantFled');
    expect(fled).toEqual([]);
  });

  it('keeps a flight from an unfinished fight, so the later end is foes-fled, once, after a reload', () => {
    const bundle = fixture(30, ['foes-fled']);
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-1'); // 1 of 3 down: rat-2 breaks for the tunnel.
    while (t.state.encounter) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: turn.turnId },
        }),
      );
    }
    expect(t.state.encountersEnded).toEqual([]);
    expect(t.state.encountersFled).toEqual({ rats: ['rat-2'] });
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState().encountersFled).toEqual({ rats: ['rat-2'] });
    expect(everythingSent(t, bundle)).not.toContain('encountersFled');
    // Find the rat in the den and finish it.
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 7, row: 2 } },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: 'hero-2', targetId: 'rat-3', attackId: 'longsword' },
      }),
    );
    rollInitiative(t, 'hero-2');
    untilTurnOf(t, 'hero-2');
    critOn(t, 'rat-3');
    expect(t.state.encountersEnded).toEqual([{ encounterId: 'rats', outcome: 'foes-fled' }]);
    expect(t.state.adventureState['pit-rats']?.value).toBe('gone');
    const setOnce = t.session
      .getEventLog()
      .filter((r) => r.event.type === 'AdventureStateChanged' && r.event.payload.id === 'pit-rats');
    expect(setOnce).toHaveLength(1);
  });
});

describe('a ruling for someone who drops to 0 (review round 3)', () => {
  const bundle = content({ adventure: LEVER_ADVENTURE() });
  const zero = (t: Table) =>
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
  const commitHeave = (t: Table) => {
    const a = t.declare('host', 'hero-1', 'interact', ['lever'], 'I heave on the lever.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(t.gm({ type: 'CommitCheck', payload: { ref, interactionId: 'heave-lever' } }));
    return a;
  };

  it('applies nothing when the actor is down by the time of a manual roll, and stays so after a reload', () => {
    const t = table(1, bundle);
    const a = commitHeave(t);
    zero(t);
    t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 20 }] }));
    expect(t.record(a).status).toBe('stale');
    expect(t.state.adventureState['gate']?.value ?? 'closed').toBe('closed');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState().adventureState['gate']?.value).not.toBe(
      'open',
    );
    t.narrateAndComplete(a);
    expect(t.state.attention).toBeNull();
  });

  it('applies nothing on the automatic roll at the deadline either', () => {
    const t = table(1, bundle);
    const a = commitHeave(t);
    zero(t);
    t.advance(t.record(a).rollDeadlineAt! - t.now);
    for (const timer of dueTimers(t.state, t.now)) t.ok(t.system(timer));
    expect(t.record(a).status).toBe('stale');
    expect(t.state.adventureState['gate']?.value ?? 'closed').toBe('closed');
  });

  it('lets no one at 0 Hit Points answer the GM’s call to join in', () => {
    const t = table(1, bundle);
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    const a = t.declare('host', 'hero-1', 'search', [], 'I look around the pit.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(
      t.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Does anyone help?' },
      }),
    );
    t.rejected(
      t.player('guest', {
        type: 'Participate',
        payload: { adjudicationId: a, characterId: 'hero-2', text: 'I help.' },
      }),
      'precondition-failed',
    );
  });
});

describe('off-turn moves never wait in the queue (review round 3)', () => {
  it('refuses a combatant’s move off its turn while the GM decides, board or chat, and never runs it later', () => {
    const t = table();
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    expect(t.state.encounter!.turn!.creatureId).toBe('hero-1');
    t.declare('host', 'hero-1', 'talk', [], 'Hold them off!');
    expect(t.state.attention).not.toBeNull();
    for (const move of [
      {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 } },
      },
      { type: 'EnterRegion', payload: { characterId: 'hero-2', regionId: 'tunnel' } },
    ] as const) {
      t.rejected(t.player('guest', move), 'movement-frozen');
    }
    expect(t.state.actionQueue).toEqual([]);
    // The host stops the fight; nothing was waiting to run as ordinary movement.
    const at = { ...t.state.creatures['hero-2']!.position };
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    expect(t.state.creatures['hero-2']!.position).toEqual(at);
  });

  it('refuses a move during Initiative, and still allows your own turn and ordinary movement', () => {
    const t = table();
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: 'hero-1' } }));
    expect(t.state.encounter!.roll?.kind).toBe('initiative');
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 } },
      }),
      'not-your-turn',
    );
    while (t.state.encounter?.roll?.kind === 'initiative') {
      rollPending(t, d20(t.state.encounter.roll.creatureId === 'hero-1' ? 20 : 1));
    }
    untilTurnOf(t, 'hero-1');
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 2, row: 2 }, ...turnOf(t, 'hero-1') },
      }),
    );
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 } },
      }),
    );
  });
});

describe('a foe built as a character (review round 3)', () => {
  it('records its Hit Points lost and survives a reload', () => {
    const bundle = content({
      adventure: arena({
        placements: [
          ...(arena()['placements'] as Record<string, unknown>[]).filter(
            (p) => p['entityId'] !== 'rat-2',
          ),
          {
            entityId: 'duelist',
            templateId: 'fighter',
            locationId: 'pit',
            cell: [4, 3],
            faction: 'hostile',
          },
        ],
        encounters: [
          {
            id: 'rats',
            name: 'Rat and duelist',
            locationId: 'pit',
            foes: ['rat-1', 'duelist'],
            provenance: 'homebrew',
          },
        ],
      }),
    });
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    untilTurnOf(t, 'hero-1');
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 3 }, ...turnOf(t, 'hero-1') },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-1',
          targetId: 'duelist',
          attackId: 'club',
          ...turnOf(t, 'hero-1'),
        },
      }),
    );
    rollPending(t, d20(20)); // A stat block's club deals its average damage, no damage roll.
    expect(t.state.creatures['duelist']!.expended?.hitPointsLost).toBeGreaterThan(0);
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok).toBe(true);
  });
});

describe('participation and late corrections (review round 3, Codex)', () => {
  const bundle = content({ adventure: LEVER_ADVENTURE() });

  it('keeps a participation ruling in a fight to talk, too', () => {
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 20, 'hero-2': 1 });
    const a = t.declare('host', 'hero-1', 'talk', [], 'Hold them off, friend!')!;
    const ref = t.start(a, 'adjudication');
    t.ok(
      t.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Do you answer?' },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'Participate',
        payload: { adjudicationId: a, characterId: 'hero-2', text: 'I shout back.' },
      }),
    );
    t.rejected(
      t.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'set-state', id: 'pit-rats', value: 'gone' }],
        },
      }),
      'out-of-bounds',
    );
    expect(t.state.adventureState['pit-rats']?.value ?? 'nesting').toBe('nesting');
  });

  it('applies nothing for an actor corrected to 0 after declaring, without a roll', () => {
    const t = table(1, bundle);
    const a = t.declare('host', 'hero-1', 'interact', ['lever'], 'I pull the lever.')!;
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    const ref = t.start(a, 'adjudication');
    const result = t.gm({
      type: 'ResolveWithoutRoll',
      payload: { ref, consequences: [], purpose: 'operate', interactionId: 'pull-lever' },
    });
    if (result.outcome !== 'rejected') expect(t.record(a).status).toBe('stale');
    expect(t.state.adventureState['gate']?.value ?? 'closed').toBe('closed');
  });
});

describe('a companion at 0 Hit Points (review round 3, Codex)', () => {
  /** A frail companion beside both rats, friendly, ready to go with hero-1. */
  const SQUIRE = creatureData('squire', {
    kind: 'character',
    abilities: HERO['abilities'],
    combat: { ...(HERO['combat'] as Record<string, unknown>), armorClass: 5, hitPoints: 1 },
  });
  const bundle = content({
    creatures: [SQUIRE],
    adventure: arena({
      placements: [
        ...(arena()['placements'] as Record<string, unknown>[]),
        {
          entityId: 'squire',
          templateId: 'squire',
          locationId: 'pit',
          cell: [5, 2],
          faction: 'neutral',
          npc: { attitude: 'friendly', description: 'A squire.', gmNotes: 'Brave.' },
        },
      ],
    }),
  });

  /** hero-1 asks the squire along; the GM rules it goes (no roll). */
  function escortSquire(t: Table) {
    const a = t.declare('host', 'hero-1', 'talk', ['squire'], 'Come with me, squire.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref,
          consequences: [{ category: 'escort', npcId: 'squire', leaderId: 'hero-1' }],
          purpose: 'other',
        },
      }),
    );
    t.narrateAndComplete(a);
  }

  it('shows an escorted ally’s Aid bonus only while on the visible party roster (#599)', () => {
    const t = table(1, bundle);
    escortSquire(t);
    startFight(t);
    const state = SessionStateSchema.parse(t.state);
    const current = state.creatures['squire']!;
    expect(current.faction).toBe('neutral');
    current.aid = 5;
    state.creatures['rat-1']!.aid = 10;
    const read = () =>
      PlayerViewSchema.parse(createGameSession(t.session.world, state).projectFor('host'))
        .creatures;
    expect(read().find((c) => c.entityId === 'squire')?.hitPointBonus).toBe(5);
    expect(read().find((c) => c.entityId === 'rat-1')?.hitPointBonus).toBeUndefined();
    const slot = state.encounter!.combatants.find((c) => c.creatureId === 'squire')!;
    slot.fled = true;
    expect(read().find((c) => c.entityId === 'squire')?.hitPointBonus).toBeUndefined();
    state.encounter = null;
    delete current.escortedBy;
    expect(read().find((c) => c.entityId === 'squire')?.hitPointBonus).toBeUndefined();
  });

  it('stops following its leader once it drops, and stays behind after the fight', () => {
    const t = table(1, bundle);
    escortSquire(t);
    expect(t.state.creatures['squire']!.escortedBy).toBe('hero-1');
    startFight(t, { 'hero-1': 1, 'hero-2': 1 });
    expect(t.state.encounter!.combatants.some((c) => c.creatureId === 'squire')).toBe(true);
    // The rats bite the squire (AC 5, 1 Hit Point) until it drops.
    for (let i = 0; i < 12 && t.state.encounter; i += 1) {
      if ((t.state.creatures['squire']!.expended?.hitPointsLost ?? 0) >= 1) break;
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: turn.turnId },
        }),
      );
    }
    expect(t.state.creatures['squire']!.expended?.hitPointsLost).toBe(1);
    expect(t.state.creatures['squire']!.escortedBy).toBeUndefined();
    expect(
      t.session
        .getEventLog()
        .some(
          (r) =>
            r.event.type === 'EscortEnded' &&
            r.event.payload.npcId === 'squire' &&
            r.event.payload.reason === 'unconscious',
        ),
    ).toBe(true);
    // hero-2 finishes a rat; the other flees and the fight ends.
    untilTurnOf(t, 'hero-2');
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 }, ...turnOf(t, 'hero-2') },
      }),
    );
    critOn(t, 'rat-1');
    for (let i = 0; i < 8 && t.state.encounter; i += 1) {
      const turn = t.state.encounter.turn!;
      t.ok(
        t.player(PLAYER_OF[turn.creatureId]!, {
          type: 'EndTurn',
          payload: { characterId: turn.creatureId, turnId: turn.turnId },
        }),
      );
    }
    expect(t.state.encounter).toBeNull();
    // hero-1 walks into the tunnel: the squire, down on the floor, does not follow.
    const before = t.state.creatures['squire']!.position;
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 7, row: 2 } },
      }),
    );
    expect(t.state.creatures['squire']!.position).toEqual(before);
    // Nor can anyone ask it along again while it is down.
    expect(() => t.declare('host', 'hero-1', 'talk', ['squire'], 'Up you get.')).toThrow(
      /cannot respond/,
    );
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });
});

describe('Spare the Dying in First aid (#639)', () => {
  const characterId = 'hero-1',
    targetId = 'hero-2';
  function outside(
    which: typeof clericFive | typeof cleric = clericFive,
    distance = 6,
    wall = false,
  ) {
    const adventure = arena();
    (adventure['placements'] as { cell: number[] }[])[1]!.cell = [1 + distance, 2];
    if (wall)
      (adventure['locations'] as { map: { layout: string[] } }[])[0]!.map.layout[2] = '#A#AAAABB#';
    const actor = {
      ...which,
      id: 'hero',
      character: { ...which.character, equipment: [{ item: 'club' }] },
    };
    const bundle = content({ creatures: [actor], adventure });
    const t = table(1, bundle);
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: targetId, resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    const view = (who = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find(
        (c) => c.entityId === targetId,
      );
    const use = (who = 'host', seq = t.state.lastSeq) =>
      t.player(who, {
        type: 'SurvivalAction',
        payload: { action: 'spare-the-dying', characterId, targetId, seq },
      });
    return { t, bundle, view, use };
  }
  it('uses the prepared spell range independently of adjacent first aid and keeps the rolled timer', () => {
    const { t, bundle, view, use } = outside();
    expect(view()?.spareRescuers).toEqual([characterId]);
    expect(view()?.rescuers).toBeUndefined();
    expect(view('guest')?.spareRescuers).toBeUndefined();
    const before = t.state;
    t.rejected(use('guest'), 'not-authorized');
    t.rejected(use('host', before.lastSeq - 1), 'not-now');
    expect(t.state).toEqual(before);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = t.ok(use());
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    const timer = view()?.survival;
    expect(t.state.transcript.at(-1)?.item).not.toHaveProperty('dice');
    if (timer?.status !== 'stable') throw Error('Expected a stable ally');
    expect([1, 2, 3, 4]).toContain(timer.hours);
    expect(view()?.spareRescuers).toBeUndefined();
    expect(t.state.creatures[targetId]?.expended?.hitPointsLost).toBe(12);
    expect(t.state.creatures[characterId]).toEqual(before.creatures[characterId]);
    const after = t.state;
    t.rejected(use(), 'not-now');
    expect(t.state).toEqual(after);
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState()).toEqual(after);
  });
  it('keeps the combat action mandatory, including when the caster has an unused action', () => {
    const { t, view, use } = outside(clericFive, 1);
    expect(view()?.spareRescuers).toEqual([characterId]);
    startFight(t);
    expect(view()?.spareRescuers).toBeUndefined();
    t.rejected(use(), 'not-now');
    expect(t.session.projectFor('host').encounter?.turn?.actionUsed).toBeFalsy();
  });
  it('requires the cantrip, a clear path and a target within range', () => {
    for (const { t, view, use } of [
      outside(cleric, 1),
      outside(clericFive, 7),
      outside(clericFive, 2, true),
    ]) {
      expect(view()?.spareRescuers).toBeUndefined();
      const before = t.state;
      t.rejected(use(), 'not-now');
      expect(t.state).toEqual(before);
    }
  });
});

describe('Lay On Hands (#415)', () => {
  const id = 'hero-1',
    ally = 'hero-2';
  function outside(spent = 0, distant = false) {
    const adventure = arena();
    if (distant) (adventure['placements'] as { cell: number[] }[])[1]!.cell = [3, 1];
    const bundle = content({ creatures: [paladinData()], adventure });
    const t = table(1, bundle);
    for (const [characterId, expended] of [
      [id, 6],
      [ally, 12],
    ] as const)
      t.ok(
        t.player(PLAYER_OF[characterId]!, {
          type: 'CorrectCharacterResource',
          payload: { characterId, resource: { kind: 'hit-points' }, expended },
        }),
      );
    if (spent)
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: {
            characterId: id,
            resource: { kind: 'uses', resourceId: 'lay-on-hands' },
            expended: spent,
          },
        }),
      );
    const view = (who = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find((c) => c.entityId === id)
        ?.healingTouch;
    const use = (targetId: string, heal: number, who = 'host', seq = t.state.lastSeq) =>
      t.player(who, {
        type: 'SurvivalAction',
        payload: { characterId: id, targetId, heal, seq, action: 'lay-on-hands' },
      });
    return { t, bundle, view, use };
  }
  it('shares touch healing and points across exploration, saves and combat (#628)', () => {
    const { t, bundle, use, view } = outside(16);
    expect(view('guest')).toBeUndefined();
    expect(view()?.pool).toBe(9);
    expect(view()?.targets).toEqual(
      expect.arrayContaining([
        { targetId: id, limit: 6 },
        { targetId: ally, limit: 9 },
      ]),
    );
    const before = t.state;
    t.rejected(use(ally, 2, 'guest'), 'not-authorized');
    t.rejected(use(ally, 1, 'host', before.lastSeq - 1), 'not-now');
    t.rejected(use(id, 7), 'out-of-bounds');
    t.rejected(use(ally, 10), 'out-of-bounds');
    t.rejected(use('rat-1', 1), 'out-of-bounds');
    expect(t.state).toEqual(before);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    for (const result of [t.ok(use(ally, 2)), t.ok(use(id, 6))])
      for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(t.state.creatures[ally]!.survival).toBeUndefined();
    expect(t.state.creatures[ally]!.expended?.hitPointsLost).toBe(10);
    expect(t.state.creatures[id]!.expended?.uses).toEqual({ 'lay-on-hands': 24 });
    expect(view()).toEqual({ pool: 1, targets: [{ targetId: ally, limit: 1 }] });
    t.rejected(use(id, 1), 'out-of-bounds');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    expect(restored.session.getState()).toEqual(t.state);
    startFight(t);
    expect(view()).toBeUndefined();
    expect(t.session.projectFor('host').encounter!.turn?.layOnHands?.pool).toBe(1);
    t.rejected(use(ally, 1), 'not-now');
  });
  it('withholds out of reach, exhausted and unavailable healing choices (#628)', () => {
    const { t, use, view } = outside(19, true);
    expect(view()?.targets).toEqual([{ targetId: id, limit: 6 }]);
    t.rejected(use(ally, 1), 'out-of-bounds');
    t.ok(use(id, 6));
    expect(view()).toBeUndefined();
    t.rejected(use(id, 1), 'not-now');
    const down = outside();
    down.t.ok(
      down.t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: id,
          resource: { kind: 'hit-points' },
          expended: resourceLimitsOf(down.t.session.world, down.t.state.creatures[id]!)!
            .hitPointMaximum,
        },
      }),
    );
    expect(down.view()).toBeUndefined();
    down.t.rejected(down.use(ally, 1), 'not-now');
  });
  it('offers help to stable characters and declines to revive the dead (#628)', () => {
    const { t, bundle } = outside();
    const save = createSaveFile(t.session);
    for (const survival of [{ status: 'stable', hours: 3 }, { status: 'dead' }] as const) {
      const state = SessionStateSchema.parse(t.state);
      state.creatures[ally]!.survival = survival;
      const copy = restoreSession({ ...save, state }, bundle);
      if (!copy.ok) throw Error(copy.problems.join(', '));
      const helper = copy.session.projectFor('host').creatures.find((c) => c.entityId === id)!;
      expect(helper.healingTouch?.targets.some((row) => row.targetId === ally)).toBe(
        survival.status === 'stable',
      );
    }
  });
  function fight(spent = 0, distant = false) {
    const { t, bundle } = outside(spent, distant);
    startFight(t);
    const turnId = t.state.encounter!.turn!.turnId;
    const view = (who = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn?.layOnHands;
    const use = (targetId: string, heal: number, cure = false, who = 'host') =>
      t.player(who, {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId,
          action: 'lay-on-hands',
          targetId,
          hands: { heal, ...(cure ? { curePoison: true as const } : {}) },
        },
      });
    return { t, bundle, view, use, turnId };
  }
  it('lets only the controller spend a Bonus Action, returns a dying ally to play and restores exactly', () => {
    const { t, bundle, view, use } = fight(20);
    expect(view('guest')).toBeUndefined();
    expect(view()?.pool).toBe(5);
    expect(view()?.targets).toContainEqual({ targetId: ally, limit: 5, poisoned: false });
    expect(view()?.targets).toContainEqual({ targetId: id, limit: 5, poisoned: false });
    const before = t.state;
    t.rejected(use(ally, 3, false, 'guest'), 'not-authorized');
    t.rejected(use(ally, 0), 'out-of-bounds');
    t.rejected(use(ally, 6), 'out-of-bounds');
    t.rejected(use('rat-1', 1), 'out-of-bounds');
    t.rejected(use(ally, 0, true), 'out-of-bounds');
    expect(t.state).toEqual(before);
    const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!back.ok) throw Error(back.problems.join(', '));
    const result = t.ok(use(ally, 5));
    for (const batch of result.batches) back.session.replay(batch);
    expect(back.session.getState()).toEqual(t.state);
    expect(t.state.creatures[ally]?.survival).toBeUndefined();
    expect(t.state.creatures[ally]?.expended?.hitPointsLost).toBe(7);
    expect(t.state.creatures[id]?.expended?.uses).toEqual({ 'lay-on-hands': 25 });
    expect(t.state.encounter?.turn).toMatchObject({ bonusUsed: true, actionUsed: false });
    expect(t.state.encounter?.turn?.slotUsed).toBeFalsy();
    expect(view()?.pool).toBe(0);
    t.rejected(use(id, 1), 'not-now');
  });
  it('requires a clear touch and never spends more than the missing HP', () => {
    const { t, use, view } = fight(0, true);
    expect(view()?.targets.map((e) => e.targetId)).toEqual([id]);
    t.rejected(use(ally, 1), 'out-of-bounds');
    t.rejected(use(id, 7), 'out-of-bounds');
    t.ok(use(id, 4));
    expect(t.state.creatures[id]?.expended).toMatchObject({
      hitPointsLost: 2,
      uses: { 'lay-on-hands': 4 },
    });
    t.rejected(use(id, 2), 'not-now');
    const other = table();
    startFight(other);
    other.rejected(
      other.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: other.state.encounter!.turn!.turnId,
          action: 'lay-on-hands',
          targetId: id,
          hands: { heal: 1 },
        },
      }),
      'not-now',
    );
  });
  it.each([0, 2])('spends five points to cure Poisoned in addition to %i healing', (heal) => {
    const { t, turnId } = fight(18);
    if (!heal)
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'hit-points' }, expended: 0 },
        }),
      );
    const state = SessionStateSchema.parse({
      ...t.state,
      encounter: {
        ...t.state.encounter,
        effects: ['prone', 'poisoned'].map((kind) => ({
          kind,
          targetId: id,
          creatureId: 'rat-1',
          round: 1,
          duration: 10,
        })),
      },
    });
    const use = (hp: number) =>
      combatAction.handle(
        { state, world: t.session.world, issuer: playerIssuer('host'), at: t.now },
        {
          id: 'test',
          type: 'CombatAction',
          payload: {
            characterId: id,
            turnId,
            action: 'lay-on-hands',
            targetId: id,
            hands: { heal: hp, curePoison: true },
          },
        },
      );
    expect(use(3).ok).toBe(false);
    const result = use(heal);
    if (!result.ok) throw Error(result.rejection.message);
    const next = applyPending(state, result.events);
    expect(next.encounter?.effects?.map((e) => e.kind)).toEqual(['prone']);
    expect(next.creatures[id]?.expended?.hitPointsLost ?? 0).toBe(heal ? 6 - heal : 0);
    expect(next.creatures[id]?.expended?.uses?.['lay-on-hands']).toBe(23 + heal);
  });
});

describe('Mass Healing Word (#547)', () => {
  const id = 'hero-1',
    ally = 'hero-2',
    spellId = 'mass-healing-word';
  function setup(bard = false) {
    const hero = bard
      ? bardData(5)
      : {
          ...clericFive,
          id: 'hero',
          character: {
            ...clericFive.character,
            equipment: [{ item: 'club' }, { item: 'holy-symbol-amulet' }],
          },
        };
    const bundle = content({ creatures: [hero] });
    const t = table(1, bundle);
    for (const [characterId, expended] of [
      [id, 2],
      [ally, 12],
    ] as const)
      t.ok(
        t.player(PLAYER_OF[characterId]!, {
          type: 'CorrectCharacterResource',
          payload: { characterId, resource: { kind: 'hit-points' }, expended },
        }),
      );
    startFight(t);
    const choice = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!.find(
      (s) => s.id === spellId,
    )!;
    const cast = (targets: string[], level = 3) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: t.state.encounter!.turn!.turnId,
          action: 'cast',
          spellId,
          source: choice.source,
          level,
          targets,
        },
      });
    return { bundle, t, choice, cast };
  }
  it('charges once and shares the uncapped total with a dying ally, including Disciple of Life', () => {
    const { t, bundle, choice, cast } = setup();
    expect(choice).toMatchObject({
      bonus: true,
      healing: true,
      limit: 6,
      rangeFeet: 60,
      slots: [3],
    });
    expect(choice.targets?.sort()).toEqual([id, ally]);
    t.rejected(cast([id, id]), 'not-now');
    t.rejected(cast([id, 'rat-1']), 'unknown-target');
    t.rejected(cast([]), 'unknown-target');
    t.rejected(cast([id, ally], 2), 'not-now');
    expect(t.state.encounter!.turn?.bonusUsed).toBeFalsy();
    t.ok(cast([id, ally]));
    expect(t.state.encounter!.turn).toMatchObject({
      actionUsed: false,
      bonusUsed: true,
      slotUsed: true,
    });
    expect(t.state.encounter!.roll).toMatchObject({
      kind: 'healing',
      attackId: spellId,
      spell: { targets: [id, ally] },
      request: {
        purpose: 'healing',
        terms: [{ count: 2, sides: 4 }],
        modifiers: [{ value: 4 }, { value: 5, label: 'Disciple of Life' }],
      },
    });
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const result = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 4, value: 1 },
        { sides: 4, value: 1 },
      ],
    });
    const events = result.batches.flatMap((b) =>
      b.events.map((e) => GameEventSchema.parse(e.event)),
    );
    expect(events.filter((e) => e.type === 'CombatHealing')).toMatchObject([
      { payload: { targetId: id, total: 11, amount: 2 } },
    ]);
    expect(
      events.some(
        (e) =>
          e.type === 'CombatActionTaken' &&
          e.payload.targetId === ally &&
          e.payload.restoredHP === 11 &&
          e.payload.cost === 'free',
      ),
    ).toBe(true);
    expect(t.state.creatures[id]?.expended?.spellSlots['3']).toBe(1);
    expect(t.state.creatures[ally]?.expended?.hitPointsLost).toBe(1);
    expect(t.state.creatures[ally]?.survival).toBeUndefined();
    expect(t.state.encounter?.roll ?? null).toBeNull();
    t.rejected(cast([id]), 'not-your-turn');
    for (const batch of result.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });
  it('supports one recipient and a virtual roll without a Life Domain bonus', () => {
    const { t, cast } = setup(true);
    t.ok(cast([ally]));
    // The Bard has Charisma 17 after the level-four increase.
    expect(t.state.encounter!.roll!.request.modifiers).toMatchObject([{ value: 3 }]);
    rollPending(t);
    expect(t.state.creatures[id]?.expended?.hitPointsLost).toBe(2);
    expect(t.state.creatures[ally]?.expended?.hitPointsLost ?? 0).toBeLessThan(12);
  });
  it('validates sight and excludes a dead ally even when the party knows their position', () => {
    const { t } = setup();
    const state = SessionStateSchema.parse(t.state);
    const projected = () =>
      createGameSession(t.session.world, state)
        .projectFor('host')
        .encounter!.spells!.find((s) => s.id === spellId)!;
    state.creatures[ally]!.exhaustion = 6;
    expect(projected().targets).toEqual([id]);
    state.encounter!.effects = [{ kind: 'blinded', creatureId: 'rat-1', targetId: id, round: 1 }];
    expect(projected().targets).toEqual([]);
    expect(projected().unavailable).toContain('requires sight');
  });
});

describe('Preserve Life (#330)', () => {
  function life(symbol = true, spent = 0) {
    const hero = {
      ...cleric,
      id: 'hero',
      character: {
        ...cleric.character,
        equipment: [{ item: 'club' }, ...(symbol ? [{ item: 'holy-symbol-amulet' }] : [])],
      },
    };
    const bundle = content({ creatures: [hero] });
    const t = table(1, bundle);
    const id = 'hero-1',
      ally = 'hero-2';
    // 1/21 and 0/12. The odd maximum must round down. A dying
    // ally is a valid recipient and recovers without a death save.
    for (const [characterId, expended] of [
      [id, 20],
      [ally, 12],
    ] as const)
      t.ok(
        t.player(PLAYER_OF[characterId]!, {
          type: 'CorrectCharacterResource',
          payload: { characterId, resource: { kind: 'hit-points' }, expended },
        }),
      );
    if (spent)
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: {
            characterId: id,
            resource: { kind: 'uses', resourceId: 'channel-divinity' },
            expended: spent,
          },
        }),
      );
    startFight(t);
    const turn = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
    const view = (who = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn?.preserveLife;
    const use = (
      allocations: { targetId: string; amount: number }[],
      who = 'host',
      turnId = turn.turnId,
    ) =>
      t.player(who, {
        type: 'CombatAction',
        payload: { ...turn, turnId, action: 'preserve-life', allocations },
      });
    const self = { targetId: id, amount: 9 },
      friend = { targetId: ally, amount: 6 };
    return { t, bundle, turn, id, ally, view, use, self, friend };
  }
  it('spends one use and one Magic action for the whole split, even when the caster is healed', () => {
    const { t, bundle, id, ally, view, use, self, friend } = life();
    expect(view()).toMatchObject({ pool: 15, uses: 2 });
    expect(view()?.targets).toEqual(
      expect.arrayContaining([
        { targetId: id, limit: 9 },
        { targetId: ally, limit: 6 },
      ]),
    );
    expect(view('guest')).toBeUndefined();
    const before = t.state;
    t.ok(use([self, friend]));
    const actor = t.state.creatures[id]!;
    expect(actor.expended).toMatchObject({
      hitPointsLost: 11,
      uses: { 'channel-divinity': 1 },
      spellSlots: {},
    });
    expect(t.state.creatures[ally]?.expended?.hitPointsLost).toBe(6);
    expect(t.state.creatures[ally]?.survival).toBeUndefined();
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    expect(t.state.encounter?.turn?.bonusUsed).toBeFalsy();
    expect(t.state.encounter?.roll).toBeNull();
    const events = t.session
      .getEventLog()
      .filter(({ event }) => event.seq > before.lastSeq)
      .map(({ event }) => event);
    expect(events.filter((e) => e.type === 'CombatActionTaken')).toHaveLength(3);
    expect(events.some((e) => e.type === 'CombatRollRequested')).toBe(false);
    expect(events.reduce(applyEvent, before)).toEqual(t.state);
    for (const who of ['guest', 'host'])
      expect(JSON.stringify(t.session.projectFor(who).transcript)).toContain('restores 6 HP');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState()).toEqual(t.state);
    expect(
      shortRecovery(t.session.world, actor).expended?.uses['channel-divinity'],
    ).toBeUndefined();
  });
  it('rejects duplicate, excessive, invalid, stale and unauthorized choices without a partial heal', () => {
    const { t, use, self, friend, turn } = life();
    const before = t.state;
    for (const bad of [
      [self, { ...friend, amount: 7 }],
      [{ ...self, amount: 10 }],
      [self, { ...friend, targetId: 'rat-1' }],
      [
        { ...friend, amount: 1 },
        { ...friend, amount: 1 },
      ],
    ]) {
      t.rejected(use(bad), 'out-of-bounds');
    }
    t.rejected(use([self], 'guest'), 'not-authorized');
    t.rejected(use([self], 'host', turn.turnId + 1), 'not-your-turn');
    expect(t.state).toEqual(before);
    t.ok(use([{ ...friend, amount: 1 }]));
    t.rejected(use([self]), 'not-now');
  });
  it.each([
    [false, 0, 'Holy Symbol'],
    [true, 2, 'Channel Divinity'],
  ] as const)('requires the symbol and a charge (%s, %s)', (symbol, used, reason) => {
    const { t, view, use, friend } = life(symbol, used);
    expect(view()?.unavailable).toContain(reason);
    t.rejected(use([friend]), 'not-now');
    expect(t.state.encounter?.turn?.actionUsed).toBeFalsy();
  });
});
describe('Innate Sorcery (#570)', () => {
  const actor = 'hero-1',
    action = 'innate-sorcery';
  function setup(level = 5, expended = 0) {
    const hero = sorcererData(
      level,
      level < 5
        ? {}
        : {
            'sorcerer.prepared': [
              'detect-magic',
              'burning-hands',
              'thunderwave',
              'shield',
              'invisibility',
              'scorching-ray',
              'suggestion',
              'fireball',
              'dispel-magic',
            ],
          },
      [{ item: 'club' }],
    );
    const bundle = content({ creatures: [hero] });
    const t = table(1, bundle);
    if (expended)
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: actor, resource: { kind: 'uses', resourceId: action }, expended },
        }),
      );
    startFight(t);
    const turnId = t.state.encounter!.turn!.turnId;
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
    const enable = () =>
      t.player('host', {
        type: 'CombatAction',
        payload: { characterId: actor, turnId, action: 'innate-sorcery' },
      });
    const cast = (id: string, detail?: string) => {
      const spell = view().spells!.find((s) => s.id === id)!;
      return t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: actor,
          turnId,
          action: 'cast',
          spellId: id,
          source: spell.source,
          level: spell.level,
          ...(spell.areas ? {} : { targetId: 'rat-1' }),
          ...(detail ? { detail } : {}),
        },
      });
    };
    return { t, view, enable, cast, bundle };
  }
  it('charges one Bonus Action and use, saves the effect and expires at ten rounds', () => {
    const { t, view, enable, bundle } = setup(1);
    expect(view().turn?.innateSorcery).toBe(2);
    expect(t.session.projectFor('guest').encounter!.turn?.innateSorcery).toBeUndefined();
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    const used = t.ok(enable());
    expect(view().turn).toMatchObject({ actionUsed: false, bonusUsed: true });
    expect(view().turn?.innateSorcery).toBeUndefined();
    expect(t.state.creatures[actor]!.expended!.uses).toEqual({ [action]: 1 });
    t.rejected(enable(), 'not-now');
    const fight = t.state.encounter!;
    const effect = fight.effects!.find((e) => e.kind === action)!;
    expect(effect).toMatchObject({ targetId: actor, duration: 10 });
    expect(effectsAtTurn(fight, actor, effect.round + 9)).toContainEqual(effect);
    expect(effectsAtTurn(fight, actor, effect.round + 10)).not.toContainEqual(effect);
    for (const batch of used.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
    const exhausted = setup(5, 2);
    expect(exhausted.view().turn?.innateSorcery).toBeUndefined();
    exhausted.t.rejected(exhausted.enable(), 'not-now');
  });
  it('applies Advantage to each ray but never to a weapon or another spell source', () => {
    const { t, enable, cast, view } = setup();
    t.ok(enable());
    const world = t.session.world,
      state = t.state,
      hero = state.creatures[actor]!,
      foe = state.creatures['rat-1']!;
    const club = findAttack(world, hero, 'club', state)!;
    for (const source of [undefined, 'magic-initiate', 'wizard']) {
      expect(
        attackRollRequest(world, state, hero, foe, club, source).edges?.some(
          (e) => e.label === 'Innate Sorcery',
        ),
      ).toBeFalsy();
    }
    t.ok(cast('scorching-ray'));
    for (let i = 0; i < 3; i++) {
      expect(view().roll?.request).toMatchObject({
        edges: [{ effect: 'advantage', label: 'Innate Sorcery', provenance: 'srd-5.2.1' }],
        terms: [{ count: 2, sides: 20, keep: { which: 'highest' } }],
      });
      rollPending(t, {
        method: 'manual',
        dice: [
          { value: 1, sides: 20 },
          { value: 1, sides: 20 },
        ],
      });
    }
    expect(view().roll).toBeNull();
    expect(t.state.creatures[actor]!.expended!.uses).toEqual({ [action]: 1 });
  });
  it.each(['command', 'burning-hands'])('raises the Sorcerer save DC once for %s', (id) => {
    const { t, view, enable, cast } = setup();
    const preview = () => view().spells!.find((s) => s.id === id)!.saveDc;
    const base = combatLoadout(t.session.world, t.state.creatures[actor]!).spells.find(
      (s) => s.option.id === id,
    )!.numbers.saveDc.total;
    expect(preview()).toBe(base);
    t.ok(enable());
    expect(preview()).toBe(base + 1);
    expect(view().spells!.find((s) => s.id === 'scorching-ray')).not.toHaveProperty('saveDc');
    expect(t.session.projectFor('guest').encounter?.spells).toBeUndefined();
    const result = t.ok(cast(id, id === 'command' ? 'halt' : 'east'));
    const events = id === 'command' ? result : rollPending(t);
    const saves = events.batches
      .flatMap((b) => b.events.map((e) => e.event))
      .flatMap((e) =>
        e.type === 'CombatActionTaken' && e.payload.label.includes(' vs DC ')
          ? [e.payload.label]
          : [],
      );
    expect(saves.length).toBeGreaterThan(0);
    expect(saves.every((label) => label.includes(' vs DC ' + (base + 1) + ' '))).toBe(true);
  });
});

describe('SRD combat actions', () => {
  function magic(
    which: typeof wizard | typeof wizardFive | typeof cleric | typeof clericFive = wizard,
    allyDown = false,
    seed = 1,
    water: boolean | 'packed' = false,
    rat: Record<string, unknown> = RAT,
    adventure = arena(),
  ) {
    const caster = {
      ...which,
      id: 'hero',
      character: {
        ...which.character,
        equipment: [
          { item: 'club' },
          ...(water ? [{ item: water === 'packed' ? 'flask-pack' : 'holy-water' }] : []),
        ],
      },
    };
    const bundle = content({
      creatures: [caster],
      adventure,
      rat: water ? { ...rat, creatureType: 'undead' } : rat,
    });
    const t = table(seed, bundle);
    if (allyDown)
      t.ok(
        t.player('guest', {
          type: 'CorrectCharacterResource',
          payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
        }),
      );
    startFight(t);
    const turn = t.state.encounter!.turn!;
    expect(turn.creatureId).toBe('hero-1');
    const view = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
    expect(t.session.projectFor('guest').encounter?.spells).toBeUndefined();
    const cast = (spellId: string, targetId = 'rat-1', level?: number) => {
      const option = view.spells?.find((s) => s.id === spellId);
      return t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          spellId,
          targetId,
          level: level ?? option?.level,
          source: option?.source,
        },
      });
    };
    return { t, cast, turn, bundle };
  }
  const manual = (sides: 4 | 6 | 8 | 10, count: number, value: number): RollInput => ({
    method: 'manual',
    dice: Array.from({ length: count }, () => ({ sides, value })),
  });
  describe('Spare the Dying (#637)', () => {
    const id = 'spare-the-dying',
      ally = 'hero-2',
      actor = 'hero-1';
    it('stabilizes at 30 feet with no healing, kit, slot or check and restores the timer', () => {
      const adventure = arena();
      (adventure['placements'] as { cell: number[] }[])[1]!.cell = [7, 2];
      const { t, cast, bundle } = magic(clericFive, true, 1, false, RAT, adventure);
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      expect(view().spells!.find((s) => s.id === id)).toMatchObject({
        rangeFeet: 30,
        level: 0,
        slots: [0],
        bonus: false,
        kind: 'party',
        targets: [ally],
      });
      const before = t.state;
      t.rejected(cast(id, actor), 'unknown-target');
      t.rejected(cast(id, 'rat-1'), 'unknown-target');
      t.rejected(cast(id, ally, 1), 'not-now');
      expect(t.state).toEqual(before);
      const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!copy.ok) throw Error(copy.problems.join(', '));
      const result = t.ok(cast(id, ally));
      for (const batch of result.batches) copy.session.replay(batch);
      expect(copy.session.getState()).toEqual(t.state);
      expect(t.state.creatures[ally]?.survival).toMatchObject({ status: 'stable' });
      expect(t.state.creatures[ally]?.expended?.hitPointsLost).toBe(12);
      expect(t.state.creatures[actor]?.expended).toEqual(before.creatures[actor]?.expended);
      expect(view().turn?.actionUsed).toBe(true);
      expect(view().turn?.bonusUsed).toBeFalsy();
      expect(view().turn?.slotUsed).toBeFalsy();
      expect(view().roll).toBeNull();
      const events = result.batches.flatMap((b) => b.events).map((r) => r.event);
      expect(events.filter((e) => e.type === 'SurvivalResolved')).toHaveLength(1);
      expect(
        events.some(
          (e) =>
            e.type === 'EquipmentChanged' ||
            e.type === 'CombatRollRequested' ||
            e.type === 'CombatHealing',
        ),
      ).toBe(false);
      const after = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(after.ok && after.session.getState()).toEqual(t.state);
    });
    it.each(['standing', 'stable', 'dead', 'range', 'wall'] as const)(
      'refuses %s without spending the action or changing recovery',
      (reason) => {
        const adventure = arena();
        if (reason === 'range') (adventure['placements'] as { cell: number[] }[])[1]!.cell = [8, 2];
        if (reason === 'wall') {
          (adventure['placements'] as { cell: number[] }[])[1]!.cell = [3, 2];
          (adventure['locations'] as { map: { layout: string[] } }[])[0]!.map.layout[2] =
            '#A#AAAABB#';
        }
        const { t, turn } = magic(clericFive, reason !== 'standing', 1, false, RAT, adventure);
        const state = SessionStateSchema.parse(t.state);
        if (reason === 'stable') state.creatures[ally]!.survival = { status: 'stable', hours: 2 };
        if (reason === 'dead') state.creatures[ally]!.survival = { status: 'dead' };
        const session = createGameSession(t.session.world, state);
        const spell = session.projectFor('host').encounter!.spells!.find((s) => s.id === id)!;
        expect(spell.targets).toEqual([]);
        expect(spell.unavailable).toContain('dying ally');
        const result = session.submit(
          playerIssuer('host'),
          {
            id: 'refuse-spare',
            type: 'CombatAction',
            payload: {
              action: 'cast',
              turnId: turn.turnId,
              characterId: actor,
              targetId: ally,
              source: spell.source,
              level: 0,
              spellId: id,
            },
          },
          t.now,
        );
        expect(result.outcome).toBe('rejected');
        expect(session.getState()).toEqual(state);
      },
    );
  });
  it('concentrates on one skill, validates it and adds a single replayable d4 only to matching checks', () => {
    const { t, turn, bundle } = magic(cleric);
    const option = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'guidance')!;
    const use = (detail: string) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          characterId: 'hero-1',
          turnId: turn.turnId,
          spellId: option.id,
          source: option.source,
          targetId: 'hero-2',
          detail,
        },
      });
    t.rejected(use('wisdom'), 'not-now');
    expect(t.state.encounter?.turn?.actionUsed).toBe(false);
    t.ok(use('perception'));
    expect(t.session.projectFor('guest').encounter?.spells).toBeUndefined();
    expect(t.state.encounter?.effects).toContainEqual(
      expect.objectContaining({
        kind: 'guidance',
        detail: 'perception',
        duration: 10,
        concentration: true,
      }),
    );
    const id = t.declare('guest', 'hero-2', 'insight', [], 'I watch for movement.')!;
    t.ok(
      t.commit(id, {
        ability: 'wisdom',
        skill: 'perception',
        permitted: [],
        outcomes: { success: [], failure: [] },
      }),
    );
    expect(t.record(id).request?.terms).toEqual([
      { count: 1, sides: 20 },
      { count: 1, sides: 4 },
    ]);
    t.ok(
      t.roll('guest', id, {
        method: 'manual',
        dice: [
          { sides: 20, value: 10 },
          { sides: 4, value: 4 },
        ],
      }),
    );
    expect(t.record(id).roll?.total).toBeGreaterThanOrEqual(14);
    expect(everythingSent(t, bundle)).toContain('guidance');
  });
  it.each([true, 'packed'] as const)(
    'tracks a flask just for its owner through consumption and restore (%s)',
    (water) => {
      const { t, cast, bundle } = magic(cleric, false, 1, water);
      const count = (view: ReturnType<typeof t.session.projectFor>) =>
        PlayerViewSchema.parse(view).creatures.find((c) => c.entityId === 'hero-1')!.spellSupplies;
      expect(count(t.session.projectFor('host'))).toEqual([
        { index: 1, item: 'holy-water', remaining: 1 },
      ]);
      expect(count(t.session.projectFor('guest'))).toBeUndefined();
      t.ok(cast('protection-from-evil-and-good', 'hero-1'));
      expect(count(t.session.projectFor('host'))).toEqual([
        { index: 1, item: 'holy-water', remaining: 0 },
      ]);
      expect(count(t.session.projectFor('guest'))).toBeUndefined();
      expect(
        t.session
          .projectFor('host')
          .encounter?.spells?.find((s) => s.id === 'protection-from-evil-and-good')?.unavailable,
      ).toContain('25 GP');
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      if (!restored.ok) throw Error(restored.problems.join(', '));
      expect(count(restored.session.projectFor('host'))).toEqual(
        count(t.session.projectFor('host')),
      );
    },
  );
  it('checks expensive materials before paying, then consumes one and wards only against listed types', () => {
    const missing = magic(cleric);
    missing.t.rejected(missing.cast('protection-from-evil-and-good', 'hero-1'), 'not-now');
    expect(missing.t.state.encounter?.turn?.actionUsed).toBe(false);
    const { t, cast, bundle } = magic(cleric, false, 1, true);
    t.ok(cast('protection-from-evil-and-good', 'hero-1'));
    const actor = t.state.creatures['hero-1']!;
    expect(actor.holyWaterSpent).toBe(1);
    expect(actor.expended?.spellSlots['1'] ?? 0).toBe(0);
    expect(t.state.encounter?.turn?.slotUsed).toBeFalsy();
    expect(actor.spentInitiate).toEqual(['background.feat']);
    const foe = t.state.creatures['rat-1']!;
    const weapon = findAttack(t.session.world, actor, 'club')!;
    const against = (attacker: typeof foe) =>
      attackEdges(t.session.world, t.state, attacker, actor, weapon).map((e) => e.label);
    expect(against(foe)).toContain('Protection from Evil and Good');
    expect(against(t.state.creatures['hero-2']!)).not.toContain('Protection from Evil and Good');
    expect(
      t.session
        .projectFor('host')
        .encounter?.spells?.find((s) => s.id === 'protection-from-evil-and-good')?.unavailable,
    ).toContain('25 GP');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState().creatures['hero-1']?.holyWaterSpent).toBe(1);
  });
  function condition(
    t: Table,
    targetId: string,
    condition: 'blinded' | 'deafened' | 'paralyzed' | 'poisoned' | 'restrained',
    active = true,
    who = 'host',
  ) {
    return t.player(who, {
      type: 'SetCombatCondition',
      payload: { turnId: t.state.encounter!.turn!.turnId, targetId, condition, active },
    });
  }
  describe('seeing a hidden opponent (#319)', () => {
    function hiddenHero() {
      // Pick the first successful Stealth check from deterministic session seeds.
      for (let seed = 1; seed <= 32; seed++) {
        const t = table(seed);
        startFight(t);
        const turn = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
        const hide = () =>
          t.player('host', { type: 'CombatAction', payload: { ...turn, action: 'hide' } });
        t.ok(condition(t, 'rat-1', 'blinded'));
        const before = t.state;
        t.rejected(hide(), 'not-now');
        expect(t.state).toBe(before);
        t.ok(condition(t, 'rat-2', 'blinded'));
        const attempt = t.ok(hide());
        const events = attempt.batches.flatMap((b) => b.events);
        expect(events.filter((r) => r.event.type === 'RngAdvanced')).toHaveLength(1);
        const action = events.find(
          (r) =>
            r.event.type === 'CombatActionTaken' && r.event.payload.label.includes('tries to Hide'),
        )?.event;
        if (action?.type !== 'CombatActionTaken') throw Error('Missing Hide check');
        expect(action.payload.roll).toMatchObject({
          kind: 'check',
          dice: { method: 'virtual', initiatedBy: 'system' },
        });
        expect(action.payload.label).toContain(
          'Stealth ' + action.payload.roll!.dice.total + ' vs DC 15',
        );
        for (const seat of ['host', 'guest']) {
          const row = t.session.projectFor(seat).transcript.find((e) => e.seq === action.seq);
          expect(row?.item).toMatchObject({ rollKind: 'check', dice: action.payload.roll!.dice });
        }
        if (
          t.state.encounter?.effects?.some((e) => e.kind === 'hidden' && e.targetId === 'hero-1')
        ) {
          const move = () =>
            t.player('host', {
              type: 'MoveCharacter',
              payload: { ...turn, destination: { col: 2, row: 2 } },
            });
          const view = (who: string) =>
            PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.combatants.find(
              (c) => c.creatureId === 'hero-1',
            )!.conditions;
          return { t, turn, move, view };
        }
      }
      throw Error('No successful Hide');
    }
    it('keeps the mover hidden from blind opponents, with the same view after replay and restore', () => {
      const { t, move, view } = hiddenHero();
      const before = t.state;
      t.ok(move());
      expect(view('host')).toContain('hidden');
      expect(view('guest')).toContain('hidden');
      const events = t.session
        .getEventLog()
        .filter((r) => r.event.seq > before.lastSeq)
        .map((r) => r.event);
      expect(events.reduce(applyEvent, before).encounter).toEqual(t.state.encounter);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), CONTENT);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
    });
    it('spots movement when even one foe regains sight', () => {
      const { t, move, view } = hiddenHero();
      t.ok(condition(t, 'rat-2', 'blinded', false));
      t.ok(move());
      expect(view('host')).not.toContain('hidden');
      expect(view('guest')).not.toContain('hidden');
      expect(JSON.stringify(t.state.transcript)).toContain('steps into view');
    });
    it.each([false, true])(
      'checks sight again on automated turns (sight restored %s)',
      (restored) => {
        const { t, turn, view } = hiddenHero();
        if (restored) t.ok(condition(t, 'rat-2', 'blinded', false));
        t.ok(t.player('host', { type: 'EndTurn', payload: turn }));
        const next = t.state.encounter?.turn;
        if (next?.creatureId === 'hero-2')
          t.ok(
            t.player('guest', {
              type: 'EndTurn',
              payload: { characterId: 'hero-2', turnId: next.turnId },
            }),
          );
        expect(t.state.encounter?.round).toBe(2);
        expect(view('host')?.includes('hidden')).toBe(!restored);
        expect(JSON.stringify(t.state.transcript).includes('is spotted')).toBe(restored);
      },
    );
  });

  it.each([
    ['deafened', 'listen for movement'],
    ['blinded', 'look for a tripwire'],
  ] as const)(
    'resolves an explicitly impossible %s Search once without a check',
    (kind, detail) => {
      const { t, turn } = magic();
      t.ok(condition(t, 'hero-1', kind));
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { turnId: turn.turnId, characterId: 'hero-1', action: 'search', detail },
        }),
      );
      expect(t.state.encounter?.turn?.actionUsed).toBe(true);
      expect(t.state.attention).toBeNull();
      expect(JSON.stringify(t.state.transcript.at(-1))).toContain('no roll');
    },
  );
  it.each(['Assist', 'Participate'] as const)('rejects %s by an incapacitated helper', (type) => {
    const { t } = magic();
    t.ok(condition(t, 'hero-2', 'paralyzed'));
    const adjudicationId = t.declare('host', 'hero-1', 'insight', [], 'I study their intentions.')!;
    const payload = { adjudicationId, characterId: 'hero-2', text: 'I help.' };
    if (type === 'Participate') {
      const ref = t.start(adjudicationId, 'adjudication');
      t.ok(
        t.gm({
          type: 'RequestParticipation',
          payload: { ref, characterIds: ['hero-2'], prompt: 'Anything to add?' },
        }),
      );
      t.rejected(t.player('guest', { type, payload }), 'precondition-failed');
    } else
      t.rejected(
        t.player('guest', { type, payload: { ...payload, kind: 'assist' } }),
        'precondition-failed',
      );
    expect(t.record(adjudicationId).participants).toHaveLength(0);
  });
  it('holds unspent movement and leaves ordinary actions and concentration available (#621)', () => {
    const { t, cast, turn, bundle } = magic(cleric, false, 1, true);
    const id = 'hero-1';
    t.ok(cast('protection-from-evil-and-good', 'hero-2'));
    const sendMove = () =>
      t.player('host', {
        type: 'MoveCharacter',
        payload: {
          characterId: id,
          destination: { col: 3, row: 1 },
          turnId: turn.turnId,
        },
      });
    const read = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
    t.rejected(condition(t, id, 'restrained', true, 'guest'), 'not-authorized');
    t.rejected(condition(t, 'missing', 'restrained'), 'unknown-target');
    const before = t.state;
    const apply = t.ok(condition(t, id, 'restrained'));
    expect(read().turn).toMatchObject({ movementLeftFeet: 0, speedFeet: 0 });
    expect(read().turn?.paralyzed).toBeUndefined();
    expect(read().turn?.concentration).toBeTruthy();
    expect(read().attacks.length).toBeGreaterThan(0);
    expect(read().combatants.find((c) => c.creatureId === id)?.conditions).toContain('restrained');
    expect(
      apply.batches
        .flatMap((b) => b.events)
        .map((r) => r.event)
        .reduce(applyEvent, before),
    ).toEqual(t.state);
    t.rejected(condition(t, id, 'restrained'), 'not-now');
    t.rejected(sendMove(), 'not-now');
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(copy.ok && copy.session.getState()).toEqual(t.state);
    t.ok(condition(t, id, 'restrained', false));
    expect(read().turn?.movementLeftFeet).toBe(turn.movementLeftFeet);
    t.ok(sendMove());
    const left = read().turn!.movementLeftFeet;
    expect(left).toBeLessThan(turn.movementLeftFeet);
    t.ok(condition(t, id, 'restrained'));
    expect(read().turn?.movementLeftFeet).toBe(0);
    t.ok(condition(t, id, 'restrained', false));
    expect(read().turn?.movementLeftFeet).toBe(left);
  });
  it('keeps restraints across initiative, excludes them from Lesser Restoration and respects a second Speed limit (#621)', () => {
    const { t, cast } = magic(cleric);
    t.ok(condition(t, 'hero-2', 'restrained'));
    t.rejected(cast('lesser-restoration', 'hero-2'), 'not-now');
    t.ok(condition(t, 'hero-2', 'paralyzed'));
    untilTurnOf(t, 'hero-2');
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(0);
    t.ok(condition(t, 'hero-2', 'paralyzed', false));
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(0);
    t.ok(condition(t, 'hero-2', 'restrained', false));
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(30);
  });
  it('applies both attack edges and only Disadvantage on Dexterity saves without incapacitation (#621)', () => {
    const { t, turn } = magic();
    const world = t.session.world;
    const hero = t.state.creatures['hero-1']!,
      foe = t.state.creatures['rat-1']!;
    const attack = () =>
      attackRollRequest(world, t.state, hero, foe, findAttack(world, hero, 'club')!);
    t.ok(condition(t, hero.entityId, 'restrained'));
    expect(attack().terms[0]).toMatchObject({ count: 2, keep: { which: 'lowest' } });
    expect(savingThrowRequest(world, t.state, hero, 'dexterity')).toMatchObject({
      terms: [{ count: 2, keep: { which: 'lowest' } }],
      edges: [{ label: 'Restrained', effect: 'disadvantage', provenance: 'srd-5.2.1' }],
    });
    expect(savingThrowRequest(world, t.state, hero, 'strength')).toMatchObject({
      terms: [{ count: 1 }],
    });
    const payload = { characterId: hero.entityId, turnId: turn.turnId };
    t.rejected(t.player('host', { type: 'CombatDash', payload }), 'not-now');
    t.ok(t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'disengage' } }));
    expect(t.state.encounter?.turn?.disengaged).toBe(true);
    t.ok(condition(t, foe.entityId, 'restrained'));
    expect(attack().terms[0]?.count).toBe(1);
    t.ok(condition(t, hero.entityId, 'restrained', false));
    expect(attack().terms[0]).toMatchObject({ count: 2, keep: { which: 'highest' } });
  });
  it.each(['restrained', 'paralyzed'] as const)(
    'does not refund two stands after clearing %s, even on a turn that started at zero (#621)',
    (kind) => {
      for (const startHeld of [false, true]) {
        const { t, bundle } = magic();
        const characterId = startHeld ? 'hero-2' : 'hero-1';
        if (startHeld) {
          t.ok(condition(t, characterId, kind));
          untilTurnOf(t, characterId);
          expect(t.state.encounter!.turn!.movementPending).toBe(true);
          const saved = restoreSession(
            JSON.parse(JSON.stringify(createSaveFile(t.session))),
            bundle,
          );
          if (!saved.ok) throw Error(saved.problems.join(', '));
          expect(saved.session.getState()).toEqual(t.state);
          const release = t.ok(condition(t, characterId, kind, false));
          for (const batch of release.batches) saved.session.replay(batch);
          expect(saved.session.getState()).toEqual(t.state);
        }
        const current = () => t.state.encounter!.turn!;
        const turnId = current().turnId;
        expect(current().movementLeftFeet).toBe(30);
        for (const action of ['drop-prone', 'stand', 'drop-prone', 'stand'] as const)
          t.ok(
            t.player(startHeld ? 'guest' : 'host', {
              type: 'CombatAction',
              payload: { turnId, characterId, action },
            }),
          );
        expect(current().movementLeftFeet).toBe(0);
        expect(current().moved).toBeFalsy();
        expect(current().movementPending).toBeFalsy();
        t.ok(condition(t, characterId, kind));
        const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!copy.ok) throw Error(copy.problems.join(', '));
        const release = t.ok(condition(t, characterId, kind, false));
        expect(current().movementLeftFeet).toBe(0);
        for (const batch of release.batches) copy.session.replay(batch);
        expect(copy.session.getState()).toEqual(t.state);
      }
    },
  );
  it('recovers unused Speed when the host clears paralysis on a turn that started with zero Speed', () => {
    const { t } = magic();
    t.ok(condition(t, 'hero-2', 'paralyzed'));
    untilTurnOf(t, 'hero-2');
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(0);
    t.ok(condition(t, 'hero-2', 'paralyzed', false));
    expect(t.state.encounter?.turn?.movementLeftFeet).toBe(30);
  });
  it('limits condition edits and restores one impairment with replay', () => {
    const { t, cast, bundle } = magic(cleric);
    t.rejected(condition(t, 'hero-1', 'poisoned', true, 'guest'), 'not-authorized');
    t.rejected(condition(t, 'missing', 'poisoned'), 'unknown-target');
    t.ok(condition(t, 'hero-1', 'blinded'));
    t.ok(condition(t, 'hero-2', 'deafened'));
    t.ok(condition(t, 'hero-2', 'poisoned'));
    t.rejected(condition(t, 'hero-1', 'blinded'), 'not-now');
    t.rejected(cast('healing-word', 'hero-1'), 'not-now');
    t.ok(cast('lesser-restoration', 'hero-1'));
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(
      restored.ok && restored.session.getState().encounter?.effects?.map((e) => e.kind),
    ).toEqual(['deafened', 'poisoned']);
    expect(t.state.encounter?.turn).toMatchObject({ bonusUsed: true, actionUsed: false });
  });
  it('breaks concentration, locks actions and permits ending a paralyzed turn', () => {
    const { t, cast, turn } = magic(cleric, false, 1, true);
    t.ok(cast('protection-from-evil-and-good', 'hero-2'));
    t.ok(condition(t, 'hero-1', 'paralyzed'));
    const view = t.session.projectFor('host').encounter!;
    expect(view.turn).toMatchObject({ paralyzed: true, movementLeftFeet: 0, speedFeet: 0 });
    expect(view.attacks).toEqual([]);
    expect(view.spells).toBeUndefined();
    expect(t.state.encounter?.effects?.some((e) => e.concentration)).toBe(false);
    t.rejected(cast('lesser-restoration', 'hero-1'), 'not-now');
    t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: turn.turnId },
      }),
    );
  });
  it('adds Poisoned to checks and attacks, and Blinded to incoming attacks', () => {
    const { t } = magic();
    t.ok(condition(t, 'hero-1', 'poisoned'));
    const check = () =>
      guidedCheck(t.state, 'hero-1', 'athletics', {
        purpose: 'ability-check',
        terms: [{ count: 1, sides: 20 }],
        modifiers: [],
      });
    expect(check().terms[0]).toMatchObject({ count: 2, keep: { which: 'lowest' } });
    const actor = t.state.creatures['hero-1']!,
      enemy = t.state.creatures['rat-1']!;
    const edges = () =>
      attackEdges(
        t.session.world,
        t.state,
        actor,
        enemy,
        findAttack(t.session.world, actor, 'club')!,
      );
    expect(edges().map((e) => e.effect)).toEqual(['disadvantage']);
    t.ok(condition(t, 'rat-1', 'blinded'));
    expect(edges().map((e) => e.effect)).toEqual(['disadvantage', 'advantage']);
    t.ok(condition(t, 'hero-1', 'poisoned', false));
    expect(check().terms[0]?.count).toBe(1);
  });
  it('fails physical saves without dice and scores a close critical on 19 against a paralyzed foe', () => {
    const { t, turn } = magic();
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 1 }, turnId: turn.turnId },
      }),
    );
    t.ok(condition(t, 'rat-1', 'paralyzed'));
    for (const stat of ['strength', 'dexterity'] as const) {
      const events: never[] = [];
      expect(
        save(t.session.world, t.state, t.state.creatures['rat-1']!, stat, -10, events).success,
      ).toBe(false);
      expect(events).toEqual([]);
    }
    t.ok(
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          targetId: 'rat-1',
          attackId: 'club',
        },
      }),
    );
    expect(t.state.encounter?.roll?.request.terms[0]?.keep?.which).toBe('highest');
    t.rejected(condition(t, 'rat-1', 'paralyzed', false), 'not-now');
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 19 },
        { sides: 20, value: 4 },
      ],
    });
    expect(t.state.encounter?.roll).toMatchObject({ kind: 'damage', critical: true });
  });
  it('requires one actual condition and ends only that condition with a bonus action', () => {
    const { t, cast, turn } = magic(cleric);
    t.rejected(cast('lesser-restoration', 'hero-2'), 'not-now');
    const option = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'lesser-restoration')!;
    const state = SessionStateSchema.parse({
      ...t.state,
      encounter: {
        ...t.state.encounter,
        effects: ['blinded', 'poisoned', 'prone'].map((kind) => ({
          kind,
          targetId: 'hero-2',
          creatureId: 'rat-1',
          round: 1,
          duration: 10,
        })),
      },
    });
    const use = (detail?: string) =>
      combatAction.handle(
        { state, world: t.session.world, issuer: playerIssuer('host'), at: t.now },
        {
          id: 'test',
          type: 'CombatAction',
          payload: {
            characterId: 'hero-1',
            turnId: turn.turnId,
            action: 'cast',
            spellId: option.id,
            source: option.source,
            targetId: 'hero-2',
            detail,
          },
        },
      );
    expect(use().ok).toBe(false);
    expect(use('prone').ok).toBe(false);
    const accepted = use('poisoned');
    if (!accepted.ok) throw Error(accepted.rejection.message);
    const result = applyPending(state, accepted.events);
    expect(result.encounter?.turn).toMatchObject({
      bonusUsed: true,
      slotUsed: true,
      actionUsed: false,
    });
    expect(result.encounter?.effects?.map((e) => e.kind)).toEqual(['blinded', 'prone']);
  });
  it.each(['minor-illusion', 'light', 'mage-hand', 'thaumaturgy'])(
    'binds %s to a prepared caster, turn and accepted ruling',
    (id) => {
      const { t, turn, bundle } = magic(id === 'thaumaturgy' ? cleric : wizard);
      const option = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === id)!;
      const pay = (source: string) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            characterId: 'hero-1',
            turnId: turn.turnId,
            action: 'cast',
            source,
            spellId: id,
            detail: 'Distract the visible foe.',
          },
        });
      t.rejected(pay('invalid'), 'not-now');
      t.ok(pay(option.source));
      const a = t.state.attention!.adjudicationId;
      expect(t.record(a).combatChoice).toBe(id);
      expect(t.state.encounter?.turn?.actionUsed).toBe(false);
      const ref = t.start(a, 'adjudication');
      t.ok(
        t.gm({ type: 'ResolveWithoutRoll', payload: { ref, purpose: 'other', consequences: [] } }),
      );
      expect(t.state.encounter?.turn?.actionUsed).toBe(true);
      expect(t.state.creatures['hero-1']?.expended?.spellSlots ?? {}).toEqual({});
      expect(everythingSent(t, bundle)).toContain(id);
    },
  );
  it('requires personal sight even if the party has revealed the far side of the stair (#363)', () => {
    const map = stairArena();
    const cells = map.placements as { cell: number[] }[];
    cells[0]!.cell = [3, 2];
    cells[1]!.cell = [9, 1];
    cells[3]!.cell = [9, 2];
    const { t, cast, turn } = magic(wizard, false, 1, false, RAT, map);
    const view = t.session.projectFor('host');
    const spells = view.encounter!.spells!;
    expect(view.creatures.some((c) => c.entityId === 'rat-2')).toBe(true);
    const missile = spells.find((s) => s.id === 'magic-missile')!;
    expect(missile.targets).toContain('rat-1');
    expect(missile.targets).not.toContain('rat-2');
    const step = spells.find((s) => s.id === 'misty-step')!;
    const available = (col: number) => step.destinations!.some((d) => d.col === col && d.row === 2);
    expect(available(7)).toBe(true);
    expect(available(8)).toBe(false);
    const teleport = (col: number) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          source: step.source,
          spellId: step.id,
          destination: { col, row: 2 },
        },
      });
    const before = t.state;
    t.rejected(cast('magic-missile', 'rat-2'), 'unknown-target');
    t.rejected(teleport(8), 'not-now');
    expect(t.state).toEqual(before);
    t.ok(teleport(6));
    expect(t.state.encounter!.turn).toMatchObject({
      bonusUsed: true,
      slotUsed: true,
      actionUsed: false,
      movementLeftFeet: turn.movementLeftFeet,
    });
  });
  it('keeps unprepared pages out, checks teleport spaces and leaves movement and the action intact', () => {
    const { t, turn } = magic();
    const spells = t.session.projectFor('host').encounter!.spells!;
    expect(spells.map((s) => s.id)).not.toContain('web');
    const step = spells.find((s) => s.id === 'misty-step')!;
    const dest = step.destinations!.find((d) => d.col === 3 && d.row === 2)!;
    expect(dest).toBeDefined();
    const go = (col: number, row: number) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          source: step.source,
          spellId: step.id,
          destination: { col, row },
        },
      });
    t.rejected(go(4, 1), 'not-now');
    t.rejected(go(0, 0), 'not-now');
    t.ok(go(dest.col, dest.row));
    expect(t.state.encounter?.turn).toMatchObject({
      actionUsed: false,
      bonusUsed: true,
      slotUsed: true,
      movementLeftFeet: turn.movementLeftFeet,
    });
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toEqual({ '2': 1 });
  });
  it('enforces armor restrictions, enables Shield without spending a slot early and exposes the new AC', () => {
    const { t, cast, turn } = magic();
    const row = () =>
      t.session.projectFor('host').encounter!.combatants.find((c) => c.creatureId === 'hero-1')!;
    const before = row().armorClass!;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { action: 'shield-auto', turnId: turn.turnId, characterId: 'hero-1' },
      }),
    );
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toBeUndefined();
    t.rejected(cast('mage-armor', 'hero-2'), 'unknown-target');
    t.ok(cast('mage-armor', 'hero-1'));
    expect(row().armorClass).toBe(before + 3);
    expect(row().conditions).toContain('mage armor');
  });
  it('keeps a dying ally within an area of effect and records damage at zero', () => {
    const { t, turn } = magic(wizard, true);
    const spell = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'thunderwave')!;
    const north = spell.areas!.find((a) => a.direction === 'north')!;
    expect(north.targets).toContain('hero-2');
    expect(north.cells).toContainEqual({ col: 1, row: 1 });
    // This ally was down before initiative and already passed the first save.
    expect(t.state.creatures['hero-2']?.survival).toEqual({
      status: 'dying',
      successes: 1,
      failures: 0,
    });
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          detail: 'north',
        },
      }),
    );
    rollPending(t, manual(8, 2, 2));
    expect(t.state.creatures['hero-2']?.survival).toEqual({
      status: 'dying',
      successes: 1,
      failures: 1,
    });
  });
  function lightningLine(obstruction = false) {
    const adventure = arena();
    const room = (adventure['locations'] as { map: { layout: string[]; edges: unknown[] } }[])[0]!;
    // Twenty-two open squares from the caster, with the rear foe just
    // beyond the maximum. Row two can be interrupted after two steps.
    const aisle = '#' + 'A'.repeat(23) + 'BB#';
    const wall = '#'.repeat(aisle.length);
    room.map.layout = [wall, aisle, obstruction ? '#AAA#' + aisle.slice(5) : aisle, aisle, wall];
    room.map.edges = [1, 2, 3].map((row) => ({
      between: [
        [23, row],
        [24, row],
      ],
      kind: 'doorway',
    }));
    const placements = adventure.placements as { cell: number[] }[];
    placements[1]!.cell = [2, 2];
    placements[2]!.cell = [21, 2];
    placements[3]!.cell = [22, 2];
    const choices = wizardFive.character.choices;
    const prepared = {
      ...wizardFive,
      character: {
        ...wizardFive.character,
        choices: {
          ...choices,
          'wizard.prepared': choices['wizard.prepared'].map((id) =>
            id === 'fireball' ? 'lightning-bolt' : id,
          ),
        },
      },
    };
    const { t, bundle, turn } = magic(
      prepared,
      false,
      1,
      false,
      { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 50 } },
      adventure,
    );
    const spell = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!.find(
      (s) => s.id === 'lightning-bolt',
    )!;
    const east = spell.areas!.find((a) => a.direction === 'east')!;
    const cast = (detail: string, level = 3) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          source: spell.source,
          spellId: spell.id,
          detail,
          level,
        },
      });
    return { t, bundle, east, spell, cast };
  }
  it('ends the lightning line at a wall and traces a single diagonal without spilling sideways (#390)', () => {
    const { east, spell } = lightningLine(true);
    expect(east.cells).toEqual([
      { col: 2, row: 2 },
      { col: 3, row: 2 },
    ]);
    expect(east.targets).toEqual(['hero-2']);
    expect(spell.areas).toHaveLength(8);
    const diagonal = spell.areas!.find((a) => a.direction === 'northeast')!;
    expect(diagonal.cells).toEqual([{ col: 2, row: 1 }]);
    expect(diagonal.targets).toEqual([]);
  });
  it('checks the entire lightning line, slot and saves, then restores without pushing (#390)', () => {
    const { t, bundle, east, spell, cast } = lightningLine();
    expect(spell.kind).toBe('line');
    expect(east.cells).toHaveLength(20);
    expect(east.cells?.at(-1)).toEqual({ col: 21, row: 2 });
    expect([...east.targets].sort()).toEqual(['hero-2', 'rat-1']);
    expect(east.halfCoverTargets).toEqual(['rat-1']);
    const before = t.state;
    t.rejected(cast('east', 2), 'not-now');
    t.rejected(cast('northwest'), 'unknown-target');
    expect(t.state).toBe(before);
    t.ok(cast('east'));
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ sides: 6, count: 8 }]);
    expect(t.state.creatures['hero-1']!.expended?.spellSlots['3']).toBe(1);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = rollPending(t, manual(6, 8, 1));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
    const damage = events.flatMap((e) => (e.type === 'DamageDealt' ? [e.payload] : []));
    expect(damage).toHaveLength(2);
    expect(
      events.filter(
        (e) => e.type === 'CombatActionTaken' && e.payload.label.includes('Dexterity save'),
      ),
    ).toHaveLength(2);
    for (const targetId of east.targets) {
      expect(damage.find((d) => d.targetId === targetId)?.damageType).toBe('lightning');
      expect([4, 8]).toContain(t.state.creatures[targetId]!.expended?.hitPointsLost);
      expect(t.state.creatures[targetId]!.position).toEqual(before.creatures[targetId]!.position);
    }
    expect(t.state.creatures['rat-2']!.expended?.hitPointsLost).toBeUndefined();
  });
  it('resolves the entire Fireball before replacing the caster’s temporary HP once (#474)', () => {
    const { t, id, player } = fiendFight(5, true, false, 2);
    const view = t.session.projectFor(player).encounter!;
    const option = view.spells!.find((s) => s.id === 'fireball')!;
    t.ok(
      t.player(player, {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: view.turn!.turnId,
          action: 'cast',
          source: option.source,
          spellId: option.id,
          level: 3,
          detail: 'at 4, 1',
        },
      }),
    );
    const result = rollPending(t, manual(6, 8, 2));
    const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
    const damage = events.filter((e) => e.type === 'DamageDealt');
    expect(damage).toHaveLength(4);
    expect(damage.find((e) => e.payload.targetId === id)?.payload.absorbed).toBe(2);
    const blessings = events.filter((e) => e.type === 'CombatActionTaken' && e.payload.blessingHp);
    expect(blessings).toHaveLength(1);
    expect(events.indexOf(blessings[0]!)).toBeGreaterThan(events.indexOf(damage.at(-1)!));
    expect([6, 14]).toContain(t.state.creatures[id]!.expended?.hitPointsLost);
    expect(t.state.creatures[id]!.temporaryHp).toBe(8);
  });
  function sphereFight(wall = false, shatter?: 3 | 5) {
    const adventure = arena();
    const room = (adventure.locations as { map: { layout: string[] } }[])[0]!;
    if (wall) room.map.layout[2] = '#AAAA#ABB#';
    const placements = adventure.placements as { cell: number[] }[];
    placements[1]!.cell = [3, 2];
    placements[2]!.cell = [4, 2];
    placements[3]!.cell = [6, 2];
    const hero = shatter === 3 ? wizard : wizardFive;
    function prepare<T extends typeof wizard | typeof wizardFive>(template: T) {
      const choices = template.character.choices;
      return {
        ...template,
        character: {
          ...template.character,
          choices: {
            ...choices,
            'wizard.prepared': choices['wizard.prepared'].map((s) =>
              s === 'shield' ? 'shatter' : s,
            ),
          },
        },
      };
    }
    const { t, bundle, turn } = magic(
      shatter ? prepare(hero) : hero,
      false,
      1,
      false,
      {
        ...RAT,
        ...(shatter ? { creatureType: 'construct' } : {}),
        combat: {
          ...(RAT['combat'] as object),
          hitPoints: 50,
          ...(shatter ? { damageDefenses: { resistances: ['thunder'] } } : {}),
        },
      },
      adventure,
    );
    const option = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!.find(
      (s) => s.id === (shatter ? 'shatter' : 'fireball'),
    )!;
    const blast = option.areas!.find((a) => a.direction === 'at 4, 2')!;
    const cast = (detail: string, level = 3) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          source: option.source,
          spellId: option.id,
          detail,
          level,
        },
      });
    return { t, bundle, blast, option, cast };
  }
  it('restricts Shatter centers and the blast to clear paths (#490)', () => {
    const { t, blast, option, cast } = sphereFight(true, 3);
    expect(option).toMatchObject({ kind: 'sphere', rangeFeet: 60, level: 2 });
    expect(blast.cells).not.toContainEqual({ col: 6, row: 2 });
    expect(blast.targets).not.toContain('rat-2');
    expect(option.areas?.some((a) => a.direction === 'at 6, 2')).toBe(false);
    const before = t.state;
    t.rejected(cast('at 6, 2', 2), 'unknown-target');
    t.rejected(cast('at 4, 2', 1), 'not-now');
    expect(t.state).toBe(before);
  });
  it.each([3, 5] as const)(
    'resolves Shatter at Wizard level %i and keeps Construct penalties specific to this save (#490)',
    (level) => {
      const { t, blast, bundle, option, cast } = sphereFight(false, level);
      const slot = level === 5 ? 3 : 2,
        count = slot + 1;
      expect([...blast.targets].sort()).toEqual(['hero-2', 'rat-1', 'rat-2']);
      expect(blast.cells).toContainEqual({ col: 2, row: 2 });
      expect(blast.cells).not.toContainEqual({ col: 2, row: 1 });
      expect(blast.halfCoverTargets).toBeUndefined();
      expect(blast.threeQuartersCoverTargets).toBeUndefined();
      const near = option.areas!.find((a) => a.direction === 'at 3, 2')!;
      expect([...near.targets].sort()).toEqual(['hero-1', 'hero-2', 'rat-1']);
      expect(near.halfCoverTargets).toBeUndefined();
      const before = t.state,
        enemy = before.creatures['rat-1']!;
      const request = (id: string, spell?: string) =>
        savingThrowRequest(
          t.session.world,
          before,
          before.creatures[id]!,
          'constitution',
          0,
          spell,
        );
      expect(request(enemy.entityId, 'shatter')).toMatchObject({
        terms: [{ sides: 20, count: 2, keep: { which: 'lowest' } }],
        edges: [
          { effect: 'disadvantage', label: 'Shatter against a Construct', provenance: 'srd-5.2.1' },
        ],
      });
      for (const r of [
        request(enemy.entityId),
        request(enemy.entityId, 'thunderwave'),
        request('hero-2', 'shatter'),
      ])
        expect(r).toMatchObject({ terms: [{ count: 1, sides: 20 }] });
      t.ok(cast('at 4, 2', slot));
      expect(t.state.creatures['hero-1']!.expended?.spellSlots[String(slot)]).toBe(1);
      expect(t.state.encounter!.roll!.request.terms).toEqual([{ sides: 8, count }]);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = rollPending(t, manual(8, count, 3));
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const events = result.batches.flatMap((b) =>
        b.events.map((e) => GameEventSchema.parse(e.event)),
      );
      const saves = events.flatMap((e) =>
        e.type === 'CombatActionTaken' && e.payload.label.includes('Constitution save')
          ? [e.payload]
          : [],
      );
      const damage = events.flatMap((e) => (e.type === 'DamageDealt' ? [e.payload] : []));
      expect(saves).toHaveLength(3);
      expect(damage).toHaveLength(3);
      for (const id of blast.targets) {
        const hit = damage.find((d) => d.targetId === id)!;
        const record = saves.find((s) => s.creatureId === id)!;
        expect(record.label).not.toContain('Cover');
        expect(hit.damageType).toBe('thunder');
        expect(hit.dice?.total).toBe(3 * count);
        const amount = record.label.includes('succeeds') ? Math.floor((3 * count) / 2) : 3 * count;
        expect(hit.amount).toBe(id === 'hero-2' ? amount : Math.floor(amount / 2));
        expect(t.state.creatures[id]!.position).toEqual(before.creatures[id]!.position);
      }
    },
  );
  it('limits Fireball centers and rays to the known map and includes the point of origin (#396)', () => {
    const { t, blast, option, cast } = sphereFight(true);
    expect(option.kind).toBe('sphere');
    expect(blast.cells).toContainEqual({ col: 4, row: 2 });
    expect(blast.cells).not.toContainEqual({ col: 6, row: 2 });
    expect(blast.targets).not.toContain('rat-2');
    expect(option.areas?.some((a) => a.direction === 'at 6, 2')).toBe(false);
    const before = t.state;
    t.rejected(cast('at 6, 2'), 'unknown-target');
    t.rejected(cast('at 4, 2', 2), 'not-now');
    expect(t.state).toBe(before);
  });
  it('saves the exposed caster, ally and foes against the same Fireball from the chosen point (#396)', () => {
    const { t, bundle, blast, option, cast } = sphereFight();
    expect([...blast.targets].sort()).toEqual(['hero-1', 'hero-2', 'rat-1', 'rat-2']);
    expect(blast.halfCoverTargets).toEqual(['hero-1']);
    const distant = option.areas!.find((a) => a.direction === 'at 6, 2')!;
    expect(distant.cells).toContainEqual({ col: 2, row: 2 });
    expect(distant.cells).not.toContainEqual({ col: 2, row: 1 });
    expect(distant.targets).not.toContain('hero-1');
    const before = t.state;
    t.ok(cast('at 4, 2'));
    expect(t.state.creatures['hero-1']!.expended?.spellSlots['3']).toBe(1);
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ sides: 6, count: 8 }]);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = rollPending(t, manual(6, 8, 1));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
    expect(
      events.filter(
        (e) => e.type === 'CombatActionTaken' && e.payload.label.includes('Dexterity save'),
      ),
    ).toHaveLength(4);
    const damage = events.flatMap((e) => (e.type === 'DamageDealt' ? [e.payload] : []));
    expect(damage).toHaveLength(4);
    for (const id of blast.targets) {
      const hit = damage.find((d) => d.targetId === id)!;
      expect(hit.damageType).toBe('fire');
      expect(hit.dice?.total).toBe(8);
      expect([4, 8]).toContain(hit.amount);
      expect(t.state.creatures[id]!.position).toEqual(before.creatures[id]!.position);
    }
  });
  function fireCone(blocked = false, cover = false, terrain = false, high = false) {
    const adventure = arena();
    const [room] = adventure.locations as { map: { layout: string[] } }[];
    if (blocked) room!.map.layout[2] = '#A#AAAABB#';
    if (terrain) Object.assign(room!.map, { halfCover: [[2, 2]] });
    if (high) Object.assign(room!.map, { threeQuartersCover: [[2, 2]] });
    if (cover) (adventure.placements as { cell: number[] }[])[1]!.cell = [2, 2];
    const choices = wizard.character.choices;
    const prepared = {
      ...wizard,
      character: {
        ...wizard.character,
        choices: {
          ...choices,
          'wizard.prepared': choices['wizard.prepared'].map((id) =>
            id === 'shield' ? 'burning-hands' : id,
          ),
        },
      },
    };
    const { t, turn, bundle } = magic(prepared, false, 1, false, RAT, adventure);
    const spell = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'burning-hands')!;
    const east = spell.areas!.find((a) => a.direction === 'east')!;
    const castCone = (detail: string, level = 1) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          detail,
          level,
        },
      });
    return { t, bundle, spell, east, castCone };
  }
  it('cuts off a fire cone behind a wall and spends nothing on a blocked direction (#372)', () => {
    const { t, east, castCone } = fireCone(true);
    expect(east.cells).toEqual([]);
    expect(east.targets).toEqual([]);
    const before = t.state;
    t.rejected(castCone('east'), 'unknown-target');
    expect(t.state).toBe(before);
  });
  it('uses one centered cone of known squares and the selected slot (#372)', () => {
    const { t, spell, east, castCone } = fireCone();
    expect(spell.kind).toBe('cone');
    expect(east.cells).toHaveLength(7);
    expect(east.cells).not.toContainEqual({ col: 2, row: 1 });
    expect(east.cells).toContainEqual({ col: 3, row: 1 });
    expect(east.halfCoverTargets).toBeUndefined();
    expect([...east.targets].sort()).toEqual(['rat-1', 'rat-2']);
    const before = t.state;
    t.rejected(castCone('west'), 'unknown-target');
    t.rejected(castCone('east', 3), 'not-now');
    expect(t.state).toBe(before);
    t.ok(castCone('east'));
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ sides: 6, count: 3 }]);
  });
  it.each([true, false])(
    'locks terrain Half Cover before area damage, overlapping creature %s (#470)',
    (overlap) => {
      const { t, east, castCone, bundle } = fireCone(false, overlap, true);
      expect([...east.halfCoverTargets!].sort()).toEqual(['rat-1', 'rat-2']);
      t.ok(castCone('east'));
      const snapshot = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      if (!snapshot.ok) throw Error(snapshot.problems.join(', '));
      const result = rollPending(t, manual(6, 3, 1));
      for (const batch of result.batches) snapshot.session.replay(batch);
      expect(snapshot.session.getState()).toEqual(t.state);
      expect(
        t.session
          .getEventLog()
          .filter(
            ({ event: e }) =>
              e.type === 'CombatActionTaken' && e.payload.label.includes('Half Cover (+2)'),
          ),
      ).toHaveLength(2);
    },
  );
  it('freezes the strongest cover with the targets and rolls a single +5 bonus for each exposed foe (#479)', () => {
    const { t, east, castCone, bundle } = fireCone(false, true, true, true);
    expect([...east.threeQuartersCoverTargets!].sort()).toEqual(['rat-1', 'rat-2']);
    expect(east.halfCoverTargets).toBeUndefined();
    const check = savingThrowRequest(
      t.session.world,
      t.state,
      t.state.creatures['rat-1']!,
      'dexterity',
      5,
    );
    if (typeof check === 'string') throw Error(check);
    expect(check.modifiers.filter((m) => m.label.includes('Cover'))).toEqual([
      { label: 'Three-Quarters Cover', value: 5, provenance: 'srd-5.2.1' },
    ]);
    t.ok(castCone('east'));
    expect(t.state.encounter!.roll!.spell!.threeQuartersCoverTargets).toEqual(
      east.threeQuartersCoverTargets,
    );
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = rollPending(t, manual(6, 3, 1));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(
      t.session
        .getEventLog()
        .filter(
          ({ event: e }) =>
            e.type === 'CombatActionTaken' && e.payload.label.includes('Three-Quarters Cover (+5)'),
        ),
    ).toHaveLength(2);
  });
  it('locks Half Cover and every affected creature before resolving simultaneous fire damage (#372)', () => {
    const { t, bundle, east, castCone } = fireCone(false, true);
    expect([...east.targets].sort()).toEqual(['hero-2', 'rat-1', 'rat-2']);
    expect([...east.halfCoverTargets!].sort()).toEqual(['rat-1', 'rat-2']);
    const positions = () => east.targets.map((id) => t.state.creatures[id]!.position);
    const before = positions();
    const request = savingThrowRequest(
      t.session.world,
      t.state,
      t.state.creatures['rat-1']!,
      'dexterity',
      2,
    );
    if (typeof request === 'string') throw Error(request);
    expect(request.modifiers.filter((m) => m.label === 'Half Cover')).toEqual([
      { label: 'Half Cover', value: 2, provenance: 'srd-5.2.1' },
    ]);
    t.ok(castCone('east', 2));
    expect(t.state.encounter!.roll!.request.terms).toEqual([{ sides: 6, count: 4 }]);
    expect(t.state.creatures['hero-1']?.expended?.spellSlots['2']).toBe(1);
    const snapshot = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!snapshot.ok) throw Error(snapshot.problems.join(', '));
    const result = rollPending(t, manual(6, 4, 1));
    for (const batch of result.batches) snapshot.session.replay(batch);
    expect(snapshot.session.getState()).toEqual(t.state);
    expect(positions()).toEqual(before);
    for (const id of east.targets)
      expect([2, 4]).toContain(t.state.creatures[id]?.expended?.hitPointsLost);
    const labels = t.session
      .getEventLog()
      .flatMap(({ event: e }) =>
        e.type === 'CombatActionTaken' && e.payload.label.includes('Dexterity save')
          ? [e.payload.label]
          : [],
      );
    expect(labels).toHaveLength(3);
    expect(labels.filter((l) => l.includes('Half Cover (+2)'))).toHaveLength(2);
  });
  it('rolls Thunderwave once for its whole area and resolves a separate save per creature', () => {
    const { t, turn } = magic();
    const spell = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'thunderwave')!;
    const east = spell.areas!.find((a) => a.direction === 'east')!;
    expect(east.cells).toHaveLength(9);
    expect(east.cells).toEqual(
      expect.arrayContaining([
        { col: 4, row: 1 },
        { col: 4, row: 3 },
      ]),
    );
    expect(spell.areas!.find((a) => a.direction === 'west')!.cells).toEqual([]);
    expect(east.targets.sort()).toEqual(['rat-1', 'rat-2']);
    const wave = (detail: string) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          detail,
        },
      });
    t.rejected(wave('west'), 'unknown-target');
    t.ok(wave('east'));
    rollPending(t, manual(8, 2, 2));
    expect(t.state.encounter?.roll).toBeNull();
    const saves = t.state.transcript.flatMap(({ item }) =>
      item.kind === 'combat-action' && item.rollKind === 'save' ? [item] : [],
    );
    expect(saves.map((s) => s.creatureId).sort()).toEqual(['rat-1', 'rat-2']);
    for (const s of saves) {
      expect(s.dice?.rawDice.map((d) => d.sides)).toEqual([20]);
      expect(s.label).toContain(' · ' + s.dice!.total + ' vs DC ');
    }
    for (const id of ['rat-1', 'rat-2'])
      expect([2, 4]).toContain(t.state.creatures[id]?.expended?.hitPointsLost);
    expect(
      t.session
        .getEventLog()
        .filter(
          ({ event: e }) =>
            e.type === 'CombatActionTaken' && e.payload.label.includes('Constitution save'),
        ),
    ).toHaveLength(2);
  });
  it('allocates individual darts, checks every target before paying and groups simultaneous damage', () => {
    const { t, turn } = magic();
    const spell = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'magic-missile')!;
    const fire = (targets: string[]) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          targets,
        },
      });
    t.rejected(fire(['rat-1', 'hero-2', 'rat-1']), 'unknown-target');
    const before = t.state;
    t.rejected(fire(['rat-1', 'rat-2']), 'not-now');
    t.rejected(fire(['rat-1', 'rat-2', 'rat-2', 'rat-1']), 'not-now');
    expect(t.state).toBe(before);
    t.ok(fire(['rat-1', 'rat-2', 'rat-1']));
    rollPending(t, manual(4, 3, 1));
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(4);
    expect(t.state.creatures['rat-2']?.expended?.hitPointsLost).toBe(2);
  });
  it('reports only the extra Aid HP per target while replacing the full effect (#599)', () => {
    const { t, turn } = magic(clericFive);
    const state = SessionStateSchema.parse(t.state);
    state.creatures['hero-1']!.aid = 5;
    const game = createGameSession(t.session.world, state),
      copy = createGameSession(t.session.world, state);
    const source = game.projectFor('host').encounter!.spells!.find((s) => s.id === 'aid')!.source;
    const cast = (level: number) =>
      game.submit(
        playerIssuer('host'),
        {
          id: 'renew-' + level,
          type: 'CombatAction',
          payload: {
            characterId: 'hero-1',
            turnId: turn.turnId,
            action: 'cast',
            spellId: 'aid',
            source,
            level,
            targets: ['hero-2', 'hero-1'],
          },
        },
        t.now,
      );
    const hp = (id: string) =>
      game.projectFor('host').encounter!.combatants.find((c) => c.creatureId === id)!.hitPoints!
        .current;
    const self = hp('hero-1'),
      ally = hp('hero-2');
    expect(cast(2).outcome).toBe('rejected');
    expect(game.getState()).toEqual(copy.getState());
    const result = cast(3);
    expect(result.outcome).toBe('accepted');
    expect(
      result.batches.flatMap((b) =>
        b.events.flatMap(({ event }) =>
          event.type === 'CombatActionTaken' && event.payload.aid ? [event.payload] : [],
        ),
      ),
    ).toMatchObject([
      { targetId: 'hero-2', aid: 10, label: 'grants +10 maximum and current HP to' },
      { targetId: 'hero-1', aid: 10, label: 'grants +5 maximum and current HP to' },
    ]);
    expect(game.getState().creatures['hero-1']!.expended!.spellSlots).toEqual({ 3: 1 });
    expect(hp('hero-1')).toBe(self + 5);
    expect(hp('hero-2')).toBe(ally + 10);
    for (const batch of result.batches) copy.replay(batch);
    expect(copy.getState()).toEqual(game.getState());
  });
  it.each(['bless', 'aid'])('validates all %s targets first and charges only one slot', (id) => {
    const { t, turn } = magic(cleric);
    const spell = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === id)!;
    const multi = (targets: string[]) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          action: 'cast',
          spellId: id,
          source: spell.source,
          targets,
        },
      });
    t.rejected(multi(['hero-1', 'hero-1']), 'not-now');
    t.rejected(multi(['hero-1', 'rat-2']), 'unknown-target');
    const party = () =>
      t.session.projectFor('host').encounter!.combatants.filter((c) => c.side === 'party');
    const hp = party().map((c) => c.hitPoints!.current);
    t.ok(multi(['hero-1', 'hero-2']));
    expect(t.state.creatures['hero-1']!.expended!.spellSlots).toEqual({ [spell.level]: 1 });
    expect(party().every((c) => c.conditions!.includes(id))).toBe(true);
    if (id === 'aid') {
      expect(party().map((c) => c.hitPoints!.current)).toEqual(hp.map((h) => h + 5));
      expect(
        t.session.projectFor('host').creatures.find((c) => c.entityId === 'hero-1')?.hitPointBonus,
      ).toBe(5);
    } else {
      expect(t.session.projectFor('host').encounter!.turn?.concentration).toBe('bless');
      const focus = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.turn?.concentrationDetail;
      expect(focus()).toEqual({ name: 'Bless', rounds: 10 });
      expect(t.session.projectFor('guest').encounter!.turn?.concentrationDetail).toBeUndefined();
      const timers = (seat: string) =>
        PlayerViewSchema.parse(t.session.projectFor(seat))
          .encounter!.combatants.filter((row) => row.concentrationDetail)
          .map((row) => [row.creatureId, row.concentrationDetail]);
      expect(timers('host')).toEqual([['hero-1', focus()]]);
      expect(timers('guest')).toEqual([]);
      // An ally acts first during the expiry round. The caster's
      // initiative position has not passed yet.
      const state = SessionStateSchema.parse(t.state);
      const fight = state.encounter!;
      fight.order = ['hero-2', 'hero-1', 'rat-1', 'rat-2'];
      fight.turn!.creatureId = 'hero-2';
      const timer = (reader: string) =>
        encounterView(t.session.world, state, reader).combatants.find(
          (c) => c.creatureId === 'hero-1',
        )?.concentrationDetail;
      fight.round += 9;
      expect(timer('host')).toEqual({ name: 'Bless', rounds: 1 });
      expect(timer('guest')).toBeUndefined();
      fight.round++;
      expect(timer('host')).toEqual({ name: 'Bless', rounds: 0 });
      fight.effects = effectsAtTurn(fight, 'hero-1', fight.round);
      expect(timer('host')).toBeUndefined();
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { turnId: turn.turnId, characterId: 'hero-1', action: 'drop-concentration' },
        }),
      );
      expect(focus()).toBeUndefined();
      expect(timers('host')).toEqual([]);
      expect(t.state.encounter?.effects).toEqual([]);
    }
  });
  it.each([1, 2])(
    'touches a foe with Inflict Wounds, including saves and resistance at slot %i (#510)',
    (level) => {
      const choices = cleric.character.choices;
      const hero = {
        ...cleric,
        character: {
          ...cleric.character,
          choices: {
            ...choices,
            'cleric.prepared': choices['cleric.prepared'].map((id) =>
              id === 'command' ? 'inflict-wounds' : id,
            ),
          },
        },
      };
      const adventure = arena();
      (adventure.placements as { cell: number[] }[])[2]!.cell = [2, 2];
      const rat = {
        ...RAT,
        combat: {
          ...(RAT['combat'] as object),
          hitPoints: 50,
          initiative: -10,
          damageDefenses: { resistances: ['necrotic'] },
        },
      };
      const outcomes = new Set<boolean>();
      for (let seed = 1; seed <= 24 && outcomes.size < 2; seed++) {
        const { t, bundle, cast } = magic(hero, false, seed, false, rat, adventure);
        const option = t.session
          .projectFor('host')
          .encounter!.spells!.find((s) => s.id === 'inflict-wounds')!;
        expect(option).toMatchObject({ rangeFeet: 5, targets: ['rat-1'], slots: [1, 2] });
        expect(option.enemyClose).toBeUndefined();
        const before = t.state;
        t.rejected(cast('inflict-wounds', 'rat-2', level), 'unknown-target');
        t.rejected(cast('inflict-wounds', 'rat-1', 3), 'not-now');
        expect(t.state).toEqual(before);
        t.ok(cast('inflict-wounds', 'rat-1', level));
        expect(t.state.creatures['hero-1']!.expended?.spellSlots[String(level)]).toBe(1);
        const pending = t.state.encounter!.roll!;
        expect(pending).toMatchObject({
          kind: 'damage',
          attackId: 'inflict-wounds',
          spell: { level, source: 'cleric' },
          request: { terms: [{ sides: 10, count: level + 1 }] },
        });
        const half = pending.spell!.half;
        if (typeof half !== 'boolean') throw Error('Missing save result');
        outcomes.add(half);
        expect(JSON.stringify(t.state.transcript)).toContain('Constitution save');
        expect(t.state.encounter!.turn).toMatchObject({ actionUsed: true, slotUsed: true });
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const result = rollPending(t, manual(10, level + 1, 5));
        for (const batch of result.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        const total = 5 * (level + 1);
        const hits = result.batches
          .flatMap((b) => b.events.map((e) => GameEventSchema.parse(e.event)))
          .flatMap((e) => (e.type === 'DamageDealt' ? [e.payload] : []));
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({
          targetId: 'rat-1',
          damageType: 'necrotic',
          dice: { total },
          amount: Math.floor((half ? Math.floor(total / 2) : total) / 2),
        });
      }
      expect(outcomes.size).toBe(2);
    },
  );
  it('keeps the original remaining duration after a repeat Spiritual Weapon attack (#574)', () => {
    const { t, cast, turn } = magic(cleric);
    const focus = () =>
      PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.turn?.concentrationDetail;
    t.ok(cast('spiritual-weapon'));
    rollPending(t, d20(1));
    expect(focus()).toEqual({ name: 'Spiritual Weapon', rounds: 10 });
    // Keep enemy attacks from forcing an unrelated concentration save.
    for (const foe of ['rat-1', 'rat-2']) t.ok(condition(t, foe, 'paralyzed'));
    t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: turn.turnId },
      }),
    );
    untilTurnOf(t, 'hero-1');
    for (const foe of ['rat-1', 'rat-2']) t.ok(condition(t, foe, 'paralyzed', false));
    const view = t.session.projectFor('host').encounter!;
    const repeat = view.spells!.find((s) => s.id === 'spiritual-weapon' && s.repeat)!;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          characterId: 'hero-1',
          turnId: view.turn!.turnId,
          spellId: repeat.id,
          source: repeat.source,
          repeat: true,
          targetId: 'rat-1',
          level: repeat.level,
        },
      }),
    );
    rollPending(t, d20(1));
    expect(focus()).toEqual({ name: 'Spiritual Weapon', rounds: 9 });
    expect(
      t.session.projectFor('host').encounter!.combatants.find((row) => row.creatureId === 'hero-1')
        ?.concentrationDetail,
    ).toEqual(focus());
    const snapshot = SessionStateSchema.parse(t.state),
      fight = snapshot.encounter!;
    const current = fight.effects!.find((e) => e.kind === 'spiritual-weapon')!;
    fight.round = current.round + 9;
    expect(encounterView(t.session.world, snapshot, 'host').turn?.concentrationDetail?.rounds).toBe(
      1,
    );
    fight.effects = effectsAtTurn(fight, 'hero-1', fight.round + 1);
    fight.round++;
    expect(
      encounterView(t.session.world, snapshot, 'host').turn?.concentrationDetail,
    ).toBeUndefined();
  });
  it.each([false, true])(
    'records Sacred Flame dice only if a save was rolled, paralyzed %s (#756)',
    (automatic) => {
      const { t, cast } = magic(cleric);
      if (automatic) t.ok(condition(t, 'rat-1', 'paralyzed'));
      const before = t.state;
      const result = t.ok(cast('sacred-flame'));
      const events = result.batches.flatMap((b) =>
        b.events.map(({ event }) => GameEventSchema.parse(event)),
      );
      const spell = events.find(
        (e) => e.type === 'CombatActionTaken' && e.payload.label.includes('Dex save'),
      );
      if (spell?.type !== 'CombatActionTaken') throw Error('Missing Sacred Flame');
      const row = t.state.transcript.find((x) => x.seq === spell.seq)!.item;
      expect(events.filter((e) => e.type === 'RngAdvanced')).toHaveLength(automatic ? 0 : 1);
      expect(events.reduce(applyEvent, before)).toEqual(t.state);
      if (automatic) {
        expect(spell.payload.label).toContain('automatic failure (Paralyzed)');
        expect(spell.payload.roll).toBeUndefined();
        expect(row).not.toHaveProperty('dice');
        expect(row).not.toHaveProperty('rollKind');
      } else {
        expect(spell.payload.roll?.dice.rawDice.map((die) => die.sides)).toEqual([20]);
        expect(row).toMatchObject({ rollKind: 'save', dice: spell.payload.roll?.dice });
      }
    },
  );

  it('Spiritual Weapon uses the bonus, attacks in melee and allows an action cantrip', () => {
    const { t, cast } = magic(cleric);
    t.ok(cast('spiritual-weapon'));
    expect(t.state.encounter?.roll?.request.terms).toEqual([{ sides: 20, count: 1 }]);
    rollPending(t, d20(1));
    expect(t.state.encounter?.turn).toMatchObject({
      actionUsed: false,
      bonusUsed: true,
      slotUsed: true,
    });
    expect(
      t.session.projectFor('host').encounter!.spells?.find((s) => s.id === 'spiritual-weapon')
        ?.repeat,
    ).toBe(true);
    t.ok(cast('sacred-flame'));
  });
  it('spends one Bonus Action and slot on Shield of Faith until concentration changes (#564)', () => {
    const { t, cast, bundle, turn } = magic(clericFive);
    const id = 'shield-of-faith',
      ally = 'hero-2';
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
    const row = () => view().combatants.find((c) => c.creatureId === ally)!;
    const base = row().armorClass!;
    const spell = view().spells!.find((s) => s.id === id)!;
    expect(spell).toMatchObject({
      level: 1,
      bonus: true,
      rangeFeet: 60,
      concentration: true,
      kind: 'party',
    });
    expect(spell.targets?.slice().sort()).toEqual(['hero-1', ally]);
    const before = t.state;
    t.rejected(cast(id, 'rat-1'), 'unknown-target');
    expect(t.state).toEqual(before);
    t.ok(cast(id, ally));
    expect(row().armorClass).toBe(base + 2);
    const label = 'Shield of Faith · +2 AC · ends by round 101';
    expect(row().conditions).toContain(label);
    expect(t.state.creatures['hero-1']!.expended!.spellSlots).toEqual({ '1': 1 });
    expect(t.state.encounter!.turn).toMatchObject({
      actionUsed: false,
      bonusUsed: true,
      slotUsed: true,
    });
    const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!copy.ok) throw Error(copy.problems.join(', '));
    expect(copy.session.getState()).toEqual(t.state);
    expect(
      copy.session.projectFor('host').encounter?.combatants.find((c) => c.creatureId === ally)
        ?.conditions,
    ).toContain(label);
    const guidance = view().spells!.find((s) => s.id === 'guidance')!;
    const replacement = t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          characterId: 'hero-1',
          turnId: turn.turnId,
          spellId: guidance.id,
          source: guidance.source,
          level: 0,
          targetId: 'hero-1',
          detail: 'athletics',
        },
      }),
    );
    expect(row().armorClass).toBe(base);
    expect(row().conditions?.some((c) => c.startsWith('Shield of Faith'))).toBe(false);
    for (const batch of replacement.batches) copy.session.replay(batch);
    expect(copy.session.getState()).toEqual(t.state);
  });
  it('shows the last active defense expiry including the partial final round (#625)', () => {
    const { t, cast } = magic(clericFive);
    t.ok(cast('shield-of-faith', 'hero-2'));
    const state = SessionStateSchema.parse(t.state);
    const fight = state.encounter!;
    const original = fight.effects!.find((e) => e.kind === 'shield-of-faith')!;
    const labels = () =>
      encounterView(t.session.world, state, 'guest')
        .combatants.find((c) => c.creatureId === 'hero-2')!
        .conditions?.filter((l) => l.includes('Shield of Faith'));
    fight.round = 4;
    fight.effects!.push({ ...original, creatureId: 'hero-2', round: 4 });
    expect(labels()).toEqual(['Shield of Faith · +2 AC · ends by round 104']);
    fight.effects!.pop();
    expect(labels()).toEqual(['Shield of Faith · +2 AC · ends by round 101']);
    fight.round = 101;
    expect(labels()).toEqual(['Shield of Faith · +2 AC · ends this round']);
  });
  it('checks the actual hit against +2 once, combines with Shield and respects 100 rounds (#564)', () => {
    const { t, cast } = magic(clericFive);
    t.ok(cast('shield-of-faith', 'hero-2'));
    const world = t.session.world,
      state = SessionStateSchema.parse(t.state),
      fight = state.encounter!;
    const first = fight.effects!.find((e) => e.kind === 'shield-of-faith')!;
    expect(first).toMatchObject({
      concentration: true,
      duration: 100,
      creatureId: 'hero-1',
      targetId: 'hero-2',
    });
    expect(effectsAtTurn(fight, 'hero-1', fight.round + 99)).toContainEqual(first);
    expect(effectsAtTurn(fight, 'hero-1', fight.round + 100)).not.toContainEqual(first);
    const target = state.creatures['hero-2']!,
      rat = state.creatures['rat-1']!,
      base = profileOf(world, target)!.armorClass;
    fight.effects!.push({ ...first, creatureId: 'hero-2' });
    expect(armorClassOf(world, state, target)).toBe(base + 2);
    const guard = encounterView(world, state, 'guest')?.combatants.find(
      (c) => c.creatureId === 'hero-2',
    );
    expect(guard?.conditions?.filter((l) => l.includes('Shield of Faith'))).toEqual([
      'Shield of Faith · +2 AC · ends by round 101',
    ]);
    const bite = findAttack(world, rat, 'bite', state)!;
    fight.roll = {
      kind: 'attack',
      rollId: state.lastSeq,
      creatureId: rat.entityId,
      targetId: target.entityId,
      attackId: bite.id,
      attackName: bite.name,
      deadlineAt: null,
      request: attackRollRequest(world, state, rat, target, bite),
    };
    const events = resolveCombatRoll(world, state, d20(base - 4), 'system', 0);
    if (!Array.isArray(events)) throw Error(events.problem);
    expect(events.find((e) => e.type === 'AttackRolled')?.payload).toMatchObject({
      total: base,
      armorClass: base + 2,
      hit: false,
    });
    fight.effects!.push({
      kind: 'shield',
      creatureId: 'hero-2',
      targetId: 'hero-2',
      round: fight.round,
    });
    expect(armorClassOf(world, state, target)).toBe(base + 7);
  });
  describe('Protection from Energy (#566)', () => {
    const id = 'protection-from-energy',
      actor = 'hero-1';
    function setup(allyDown = false) {
      const choices = clericFive.character.choices;
      const caster = {
        ...clericFive,
        character: {
          ...clericFive.character,
          choices: {
            ...choices,
            'cleric.prepared': choices['cleric.prepared'].map((spell) =>
              spell === 'command' ? id : spell,
            ),
          },
        },
      };
      const rat = {
        ...RAT,
        combat: {
          armorClass: 10,
          hitPoints: 8,
          initiative: -10,
          attacks: [
            {
              id: 'bite',
              name: 'Bite',
              type: 'melee',
              bonus: 4,
              damage: { type: 'fire', average: 9 },
            },
          ],
        },
      };
      const adventure = arena();
      (adventure.placements as { cell: number[] }[])[2]!.cell = [2, 2];
      const { t, bundle, turn } = magic(caster, allyDown, 1, false, rat, adventure);
      const option = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!.find(
        (s) => s.id === id,
      )!;
      const cast = (detail: string, targetId = actor) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            action: 'cast',
            characterId: actor,
            turnId: turn.turnId,
            spellId: id,
            targetId,
            level: 3,
            detail,
            source: option.source,
          },
        });
      return { t, option, cast, bundle };
    }
    it('checks the type and willingness before spending, then replays the chosen protection', () => {
      const { t, cast, bundle, option } = setup(true);
      expect(option).toMatchObject({
        level: 3,
        rangeFeet: 5,
        concentration: true,
        bonus: false,
        targets: [actor],
      });
      const before = t.state;
      t.rejected(cast('piercing'), 'not-now');
      t.rejected(cast('poison'), 'not-now');
      t.rejected(cast('fire', 'hero-2'), 'unknown-target');
      t.rejected(cast('fire', 'rat-1'), 'unknown-target');
      expect(t.state).toEqual(before);
      const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!copy.ok) throw Error(copy.problems.join(', '));
      const result = t.ok(cast('fire'));
      expect(t.state.creatures[actor]!.expended!.spellSlots).toEqual({ '3': 1 });
      expect(t.state.encounter!.turn).toMatchObject({ actionUsed: true, slotUsed: true });
      expect(t.state.encounter!.turn!.bonusUsed).toBeFalsy();
      const ward = t.state.encounter!.effects!.find((e) => e.kind === id)!;
      expect(ward).toMatchObject({
        detail: 'fire',
        duration: 600,
        concentration: true,
        targetId: actor,
      });
      expect(effectsAtTurn(t.state.encounter!, actor, ward.round + 599)).toContainEqual(ward);
      expect(effectsAtTurn(t.state.encounter!, actor, ward.round + 600)).not.toContainEqual(ward);
      for (const batch of result.batches) copy.session.replay(batch);
      expect(copy.session.getState()).toEqual(t.state);
    });
    it.each(['acid', 'cold', 'fire', 'lightning', 'thunder'])(
      'uses the newest choice once (%s) and restores the older one on expiration',
      (type) => {
        const { t, cast, option } = setup();
        expect(option.targets).toContain('hero-2');
        t.ok(cast(type));
        const world = t.session.world,
          state = SessionStateSchema.parse(t.state),
          fight = state.encounter!;
        const target = state.creatures[actor]!,
          foe = state.creatures['rat-1']!,
          weapon = findAttack(world, foe, 'bite', state)!;
        fight.roll = {
          rollId: state.lastSeq,
          kind: 'attack',
          targetId: actor,
          creatureId: foe.entityId,
          attackId: weapon.id,
          attackName: weapon.name,
          deadlineAt: null,
          request: attackRollRequest(world, state, foe, target, weapon),
        };
        const hit = () => {
          const events = resolveCombatRoll(world, state, d20(16), 'system', 0);
          if (!Array.isArray(events)) throw Error(events.problem);
          return events.find((e) => e.type === 'DamageDealt')?.payload.amount;
        };
        const status = () =>
          encounterView(world, state, 'host')
            .combatants.find((c) => c.creatureId === actor)!
            .conditions?.filter((c) => c.startsWith('Protection from Energy'));
        const original = fight.effects!.find((e) => e.kind === id)!;
        expect(status()).toEqual([
          'Protection from Energy · ' + type + ' resistance · ends by round 601',
        ]);
        expect(hit()).toBe(type === 'fire' ? 4 : 9);
        fight.round = 2;
        fight.effects!.push({ ...original, creatureId: 'hero-2', detail: 'fire', round: 2 });
        expect(status()).toEqual(['Protection from Energy · fire resistance · ends by round 602']);
        expect(hit()).toBe(4);
        fight.effects!.pop();
        expect(hit()).toBe(type === 'fire' ? 4 : 9);
        expect(status()).toEqual([
          'Protection from Energy · ' + type + ' resistance · ends by round 601',
        ]);
      },
    );
  });
  describe('Longstrider (#604)', () => {
    const actor = 'hero-1',
      ally = 'hero-2';
    function setup() {
      const adventure = arena();
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.difficultTerrain = [
        [2, 2],
      ];
      const { t, bundle, turn } = magic(stridingWizard(), false, 1, false, RAT, adventure);
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      const spell = view().spells!.find((s) => s.id === 'longstrider')!;
      const group = (level: number, targets: string[]) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            turnId: turn.turnId,
            characterId: actor,
            action: 'cast',
            source: spell.source,
            spellId: spell.id,
            level,
            targets,
          },
        });
      return { t, turn, bundle, view, spell, group };
    }
    it('adds only new movement after a difficult step, then uses the new Speed for the ally and Dash', () => {
      const { t, turn, bundle, view, spell, group } = setup();
      expect(spell).toMatchObject({ rangeFeet: 5, level: 1, kind: 'party', limit: 1 });
      expect(spell.concentration).toBeFalsy();
      const base = turn.movementLeftFeet;
      const allySpeed = combatSpeed(t.session.world, t.state, t.state.creatures[ally]!);
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { characterId: actor, turnId: turn.turnId, destination: { col: 2, row: 2 } },
        }),
      );
      expect(view().turn!.movementLeftFeet).toBe(base - 10);
      const before = t.state;
      t.rejected(group(1, [actor, ally]), 'not-now');
      t.rejected(group(2, [actor, actor]), 'not-now');
      t.rejected(group(2, [actor, 'rat-1']), 'unknown-target');
      expect(t.state).toBe(before);
      const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!copy.ok) throw Error(copy.problems.join(', '));
      const cast = t.ok(group(2, [actor, ally]));
      expect(view().turn).toMatchObject({
        speedFeet: base + 10,
        movementLeftFeet: base,
        actionUsed: true,
        slotUsed: true,
      });
      expect(t.state.creatures[actor]!.expended!.spellSlots).toEqual({ 2: 1 });
      expect(t.state.encounter!.effects?.filter((e) => e.kind === 'longstrider')).toHaveLength(2);
      for (const batch of cast.batches) copy.session.replay(batch);
      expect(copy.session.getState()).toEqual(t.state);
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      expect(restored.ok && restored.session.getState()).toEqual(t.state);
      untilTurnOf(t, ally);
      const active = t.state.encounter!.turn!;
      expect(active.movementLeftFeet).toBe(allySpeed + 10);
      t.ok(
        t.player('guest', {
          type: 'CombatDash',
          payload: { characterId: ally, turnId: active.turnId },
        }),
      );
      expect(t.state.encounter!.turn!.movementLeftFeet).toBe((allySpeed + 10) * 2);
    });
    it('refreshes without stacking, respects grapple, and expires on the caster’s initiative', () => {
      const { t, view, group, spell, turn } = setup();
      const base = turn.movementLeftFeet;
      t.ok(group(1, [actor]));
      const fight = t.state.encounter!;
      const effect = fight.effects!.find((e) => e.kind === 'longstrider')!;
      expect(effect.duration).toBe(600);
      expect(effectsAtTurn(fight, actor, effect.round + 599)).toContainEqual(effect);
      expect(effectsAtTurn(fight, actor, effect.round + 600)).not.toContainEqual(effect);
      expect(view().turn!.movementLeftFeet).toBe(base + 10);
      const state = SessionStateSchema.parse(t.state);
      const current = state.encounter!;
      current.turn!.slotUsed = false;
      current.turn!.actionUsed = false;
      current.effects!.push({ ...effect, creatureId: ally });
      const game = createGameSession(t.session.world, state);
      const result = game.submit(
        playerIssuer('host'),
        {
          id: 'again',
          type: 'CombatAction',
          payload: {
            turnId: turn.turnId,
            characterId: actor,
            action: 'cast',
            source: spell.source,
            spellId: spell.id,
            level: 1,
            targetId: actor,
          },
        },
        t.now,
      );
      expect(result.outcome).toBe('accepted');
      const check = game.projectFor('host').encounter!;
      expect(check.turn).toMatchObject({ movementLeftFeet: base + 10, speedFeet: base + 10 });
      expect(
        check.combatants
          .find((c) => c.creatureId === actor)
          ?.conditions?.filter((c) => c.startsWith('Longstrider')),
      ).toEqual(['Longstrider · +10 ft Speed']);
      const speed = (kind: 'slow' | 'ray-of-frost' | 'grapple') =>
        combatSpeed(t.session.world, state, state.creatures[actor]!, [
          ...current.effects!,
          { kind, creatureId: 'rat-1', targetId: actor, round: 1 },
        ]);
      expect(speed('grapple')).toBe(0);
      expect(speed('slow')).toBe(base);
      expect(speed('ray-of-frost')).toBe(base);
    });
  });

  describe('Bane (#623)', () => {
    function setup(seed = 1) {
      const choices = cleric.character.choices;
      const result = magic(
        {
          ...cleric,
          character: {
            ...cleric.character,
            choices: {
              ...choices,
              'cleric.prepared': choices['cleric.prepared'].map((id) =>
                id === 'command' ? 'bane' : id,
              ),
            },
          },
        },
        false,
        seed,
      );
      const { t, turn } = result;
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      const spell = () => view().spells!.find((s) => s.id === 'bane')!;
      const group = (targets: string[], level = 1) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            action: 'cast',
            spellId: 'bane',
            characterId: 'hero-1',
            turnId: turn.turnId,
            source: spell().source,
            targets,
            level,
          },
        });
      return { ...result, view, spell, group };
    }
    it('requires unique visible enemies and clear sight before spending anything', () => {
      const { t, spell, group } = setup();
      expect(spell()).toMatchObject({ level: 1, limit: 3, concentration: true, rangeFeet: 30 });
      expect(spell().targets?.slice().sort()).toEqual(['rat-1', 'rat-2']);
      const before = t.state;
      t.rejected(group(['hero-2']), 'unknown-target');
      t.rejected(group(['rat-1', 'rat-1']), 'not-now');
      expect(t.state).toBe(before);
      t.ok(condition(t, 'hero-1', 'blinded'));
      expect(spell().unavailable).toContain('sight');
      t.rejected(group(['rat-1']), 'not-now');
      expect(t.state.encounter?.turn?.actionUsed).toBe(false);
    });
    it('ends the previous Bane before the new save so a recast cannot penalize itself', () => {
      const { t, cast, turn, spell } = setup();
      const copy = SessionStateSchema.parse(t.state);
      copy.encounter!.effects = [
        {
          kind: 'bane',
          creatureId: 'hero-1',
          targetId: 'rat-1',
          duration: 10,
          round: copy.encounter!.round,
          concentration: true,
        },
      ];
      const recast = createGameSession(t.session.world, copy);
      const result = recast.submit(
        playerIssuer('host'),
        {
          id: 'recast',
          type: 'CombatAction',
          payload: {
            action: 'cast',
            characterId: 'hero-1',
            turnId: turn.turnId,
            spellId: 'bane',
            targetId: 'rat-1',
            source: spell().source,
            level: 1,
          },
        },
        t.now,
      );
      expect(result.outcome).toBe('accepted');
      t.ok(cast('bane', 'rat-1'));
      // Both casts use the same one d20. The recast must not draw an extra d4.
      expect(recast.getState().rng).toEqual(t.state.rng);
      expect(recast.getState().encounter?.effects).toEqual(t.state.encounter?.effects);
    });
    it('rolls independent saves, maintains only failures, and ends the whole casting together', () => {
      let resisted = 0,
        affected = 0;
      for (let seed = 1; seed <= 12 && (!resisted || !affected); seed++) {
        const { t, bundle, group, view, turn } = setup(seed);
        const before = t.state;
        const result = t.ok(group(['rat-1', 'rat-2'], 2));
        const events = result.batches.flatMap((b) => b.events).map((r) => r.event);
        expect(events.reduce(applyEvent, before)).toEqual(t.state);
        const saves = events.flatMap((e) =>
          e.type === 'CombatActionTaken' && e.payload.label.startsWith('Charisma save ')
            ? [e.payload]
            : [],
        );
        expect(saves.map((s) => s.creatureId)).toEqual(['rat-1', 'rat-2']);
        for (const [index, entry] of saves.entries()) {
          const dice = entry.roll!.dice;
          expect(dice).toMatchObject({ method: 'virtual', initiatedBy: 'system' });
          expect(dice.rawDice.map((d) => d.sides)).toEqual([20]);
          expect(dice.kept).toEqual([dice.rawDice[0]!.value]);
          expect(dice.total).toBe(dice.kept[0]! + dice.modifierTotal);
          expect(entry.label).toContain('Charisma save ' + dice.total + ' vs DC ');
          for (const seat of ['host', 'guest']) {
            const rows = PlayerViewSchema.parse(t.session.projectFor(seat)).transcript.filter(
              ({ item }) => item.kind === 'combat-action' && item.rollKind === 'save',
            );
            expect(rows).toHaveLength(2);
            expect(rows[index]!.item).toMatchObject({ creatureId: entry.creatureId, dice });
          }
        }
        expect(view().turn).toMatchObject({ actionUsed: true, slotUsed: true });
        expect(t.state.creatures['hero-1']!.expended?.spellSlots).toEqual({ '2': 1 });
        const fight = t.state.encounter!;
        for (const choice of saves) {
          const foe = t.state.creatures[choice.creatureId]!;
          const spell = fight.effects?.find(
            (e) => e.targetId === foe.entityId && e.kind === 'bane',
          );
          const held = !choice.label.includes('resists');
          const attack = attackRollRequest(
            t.session.world,
            t.state,
            foe,
            t.state.creatures['hero-1']!,
            findAttack(t.session.world, foe, 'bite')!,
          );
          expect(!!attack.bane).toBe(held);
          const check = savingThrowRequest(t.session.world, t.state, foe, 'strength');
          expect(typeof check !== 'string' && !!check.bane).toBe(held);
          expect(!!spell).toBe(held);
          if (!held) {
            resisted++;
            continue;
          }
          affected++;
          expect(spell).toMatchObject({ duration: 10, concentration: true, creatureId: 'hero-1' });
          expect(effectsAtTurn(fight, 'hero-1', spell!.round + 9)).toContainEqual(spell);
          expect(effectsAtTurn(fight, 'hero-1', spell!.round + 10)).not.toContainEqual(spell);
        }
        const restored = restoreSession(
          JSON.parse(JSON.stringify(createSaveFile(t.session))),
          bundle,
        );
        expect(restored.ok && restored.session.getState()).toEqual(t.state);
        if (fight.effects?.some((e) => e.kind === 'bane')) {
          expect(view().turn?.concentration).toBe('bane');
          t.ok(
            t.player('host', {
              type: 'CombatAction',
              payload: {
                characterId: 'hero-1',
                turnId: turn.turnId,
                action: 'drop-concentration',
              },
            }),
          );
          expect(t.state.encounter!.effects?.some((e) => e.kind === 'bane')).toBeFalsy();
        } else expect(view().turn?.concentration).toBeUndefined();
      }
      expect(resisted).toBeGreaterThan(0);
      expect(affected).toBeGreaterThan(0);
    });
    it('rolls one Bane d4 alongside Bless and keeps a natural 20 on a manual attack', () => {
      const { t } = setup();
      const state = SessionStateSchema.parse(t.state),
        world = t.session.world;
      const hero = state.creatures['hero-1']!,
        foe = state.creatures['rat-1']!;
      const fight = state.encounter!;
      const base = {
        targetId: hero.entityId,
        round: fight.round,
        concentration: true,
        duration: 10,
      };
      fight.effects = [
        { ...base, kind: 'bless', creatureId: 'hero-2' },
        { ...base, kind: 'bane', creatureId: 'rat-1' },
        { ...base, kind: 'bane', creatureId: 'rat-2' },
      ];
      const club = findAttack(world, hero, 'club')!;
      const request = attackRollRequest(world, state, hero, foe, club);
      expect(request.terms.map((s) => s.sides)).toEqual([20, 4, 4]);
      expect(combatSkillCheck(world, state, hero, 'athletics').terms.map((s) => s.sides)).toEqual([
        20,
      ]);
      fight.roll = {
        rollId: state.lastSeq,
        kind: 'attack',
        creatureId: hero.entityId,
        attackId: club.id,
        attackName: club.name,
        targetId: foe.entityId,
        request,
        deadlineAt: null,
      };
      const events = resolveCombatRoll(
        world,
        state,
        {
          method: 'manual',
          dice: [
            { sides: 20, value: 20 },
            { sides: 4, value: 2 },
            { sides: 4, value: 4 },
          ],
        },
        'player',
        0,
      );
      if ('problem' in events) throw Error(events.problem);
      const roll = events.find((e) => e.type === 'AttackRolled');
      if (roll?.type !== 'AttackRolled') throw Error('Missing attack');
      expect(roll.payload).toMatchObject({
        hit: true,
        critical: true,
        bane: true,
        kept: [20, 2, 4],
        total: 18 + roll.payload.modifierTotal,
      });
    });
  });

  describe('Protection from Poison (#571)', () => {
    const id = 'protection-from-poison',
      actor = 'hero-1',
      ally = 'hero-2';
    function setup(type = 'poison') {
      const choices = cleric.character.choices;
      const caster = {
        ...cleric,
        character: {
          ...cleric.character,
          choices: {
            ...choices,
            'cleric.prepared': choices['cleric.prepared'].map((spell) =>
              spell === 'command' ? id : spell,
            ),
          },
        },
      };
      const rat = {
        ...RAT,
        combat: {
          armorClass: 10,
          hitPoints: 8,
          initiative: -10,
          attacks: [
            {
              id: 'bite',
              name: 'Bite',
              type: 'melee',
              bonus: 4,
              damage: { type, average: 9 },
            },
          ],
        },
      };
      const adventure = arena();
      (adventure.placements as { cell: number[] }[])[2]!.cell = [2, 2];
      return magic(caster, false, 1, false, rat, adventure);
    }
    it('cures only Poisoned, leaves concentration alone, and replays both the cure and ward', () => {
      const { t, bundle, turn } = setup();
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      const spell = view().spells!.find((s) => s.id === id)!;
      expect(spell).toMatchObject({ level: 2, rangeFeet: 5, bonus: false, kind: 'party' });
      expect(spell.concentration).toBeFalsy();
      const guidance = view().spells!.find((s) => s.id === 'guidance')!;
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            action: 'cast',
            characterId: actor,
            turnId: turn.turnId,
            spellId: 'guidance',
            source: guidance.source,
            level: 0,
            targetId: actor,
            detail: 'perception',
          },
        }),
      );
      // Keep enemy attacks from forcing an unrelated concentration save.
      for (const foe of ['rat-1', 'rat-2']) t.ok(condition(t, foe, 'paralyzed'));
      t.ok(
        t.player('host', { type: 'EndTurn', payload: { characterId: actor, turnId: turn.turnId } }),
      );
      untilTurnOf(t, actor);
      for (const foe of ['rat-1', 'rat-2']) t.ok(condition(t, foe, 'paralyzed', false));
      t.ok(condition(t, ally, 'poisoned'));
      t.ok(condition(t, ally, 'deafened'));
      const cast = (targetId: string) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            action: 'cast',
            characterId: actor,
            turnId: t.state.encounter!.turn!.turnId,
            spellId: id,
            targetId,
            level: 2,
            source: spell.source,
          },
        });
      const before = t.state;
      t.rejected(cast('rat-1'), 'unknown-target');
      expect(t.state).toEqual(before);
      const copy = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!copy.ok) throw Error(copy.problems.join(', '));
      const result = t.ok(cast(ally));
      expect(t.state.creatures[actor]!.expended!.spellSlots).toEqual({ '2': 1 });
      expect(t.state.encounter!.turn).toMatchObject({ slotUsed: true, actionUsed: true });
      expect(t.state.encounter!.turn!.bonusUsed).toBeFalsy();
      const effects = t.state.encounter!.effects!;
      expect(effects.map((e) => e.kind)).toEqual(
        expect.arrayContaining(['guidance', 'deafened', id]),
      );
      expect(effects.some((e) => e.kind === 'poisoned')).toBe(false);
      const ward = effects.find((e) => e.kind === id)!;
      expect(ward).toMatchObject({ duration: 600, targetId: ally });
      expect(effectsAtTurn(t.state.encounter!, actor, ward.round + 599)).toContainEqual(ward);
      expect(effectsAtTurn(t.state.encounter!, actor, ward.round + 600)).not.toContainEqual(ward);
      for (const batch of result.batches) copy.session.replay(batch);
      expect(copy.session.getState()).toEqual(t.state);
    });
    it.each(['poison', 'acid'])(
      'limits Protection to poison saves and damage, even under two wards (%s)',
      (type) => {
        const { t, cast } = setup(type);
        t.ok(cast(id, actor));
        const world = t.session.world,
          state = SessionStateSchema.parse(t.state),
          fight = state.encounter!;
        const ward = fight.effects!.find((e) => e.kind === id)!;
        fight.effects!.push({ ...ward, creatureId: ally });
        const status = encounterView(world, state, 'host').combatants.find(
          (c) => c.creatureId === actor,
        )!.conditions;
        expect(status?.filter((l) => l.startsWith('Protection from Poison'))).toEqual([
          'Protection from Poison · Poison resistance and save Advantage · ends by round 601',
        ]);
        const target = state.creatures[actor]!,
          foe = state.creatures['rat-1']!,
          bite = findAttack(world, foe, 'bite', state)!;
        expect(savingThrowRequest(world, state, target, 'constitution')).toMatchObject({
          terms: [{ count: 1, sides: 20 }],
        });
        expect(
          savingThrowRequest(world, state, target, 'constitution', 0, 'cunning-poison'),
        ).toMatchObject({
          terms: [{ count: 2, sides: 20, keep: { which: 'highest' } }],
          edges: [
            { effect: 'advantage', label: 'Protection from Poison', provenance: 'srd-5.2.1' },
          ],
        });
        fight.roll = {
          rollId: state.lastSeq,
          kind: 'attack',
          targetId: actor,
          creatureId: foe.entityId,
          attackId: bite.id,
          attackName: bite.name,
          deadlineAt: null,
          request: attackRollRequest(world, state, foe, target, bite),
        };
        const events = resolveCombatRoll(world, state, d20(16), 'system', 0);
        if (!Array.isArray(events)) throw Error(events.problem);
        expect(events.find((e) => e.type === 'DamageDealt')?.payload.amount).toBe(
          type === 'poison' ? 4 : 9,
        );
      },
    );
  });
  it.each([
    ['command', 'rat-1', 'fire', 'halt'],
    ['resistance', 'hero-1', 'halt', 'piercing'],
  ] as const)(
    'rejects another spell’s choice before paying for %s (#712)',
    (spellId, targetId, wrong, valid) => {
      const { t, turn } = magic(cleric);
      const spell = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === spellId)!;
      const submit = (detail: string) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            characterId: 'hero-1',
            turnId: turn.turnId,
            action: 'cast',
            spellId,
            targetId,
            detail,
            level: spell.level,
            source: spell.source,
          },
        });
      const before = t.state.lastSeq;
      t.rejected(submit(wrong), 'not-now');
      expect(t.state.lastSeq).toBe(before);
      t.ok(submit(valid));
    },
  );
  it('keeps the Wisdom die used by a visible attacker testing Sanctuary (#756)', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { t, cast, turn } = magic(cleric, false, seed);
      t.ok(cast('sanctuary', 'hero-1'));
      t.ok(
        t.player('host', {
          type: 'EndTurn',
          payload: { characterId: 'hero-1', turnId: turn.turnId },
        }),
      );
      for (const { item } of t.state.transcript) {
        if (item.kind !== 'combat-action' || !item.label.startsWith('tests Sanctuary')) continue;
        expect(item.rollKind).toBe('save');
        expect(item.dice?.rawDice.map((d) => d.sides)).toEqual([20]);
        expect(item.label).toContain('Wisdom ' + item.dice!.total + ' vs DC ');
        return;
      }
    }
    throw Error('Expected an attack against the warded caster');
  });

  it('validates Command before paying and ends Sanctuary when casting', () => {
    const { t, cast, turn } = magic(cleric);
    t.rejected(cast('command'), 'not-now');
    t.ok(cast('sanctuary', 'hero-1'));
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'sanctuary')).toBe(true);
    t.ok(cast('sacred-flame'));
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'sanctuary')).toBe(false);
    expect(t.state.encounter?.turn?.turnId).toBe(turn.turnId);
  });
  describe('Mirror Image (#607)', () => {
    const id = 'hero-1',
      kind = 'mirror-image';
    function setup(seed = 1) {
      const choices = wizardFive.character.choices;
      const caster = {
        ...wizardFive,
        character: {
          ...wizardFive.character,
          choices: {
            ...choices,
            'wizard.prepared': choices['wizard.prepared'].map((s) =>
              s === 'mage-armor' ? kind : s,
            ),
          },
        },
      };
      const room = arena();
      (room.placements as { cell: number[] }[])[2]!.cell = [2, 1];
      const result = magic(caster, false, seed, false, RAT, room);
      const { t, cast } = result;
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      const before = t.state;
      t.rejected(cast(kind, 'hero-2'), 'unknown-target');
      expect(t.state).toBe(before);
      t.ok(cast(kind, id));
      return { ...result, view };
    }
    it('spends one action and slot on the caster, refreshing three images for ten rounds', () => {
      const { t, bundle, view, turn } = setup();
      expect(view().turn).toMatchObject({ actionUsed: true, slotUsed: true });
      expect(view().turn?.concentration).toBeUndefined();
      expect(view().combatants.find((c) => c.creatureId === id)?.conditions).toContain(
        'Mirror Image · 3 duplicates',
      );
      expect(t.state.creatures[id]!.expended?.spellSlots).toEqual({ 2: 1 });
      const fight = t.state.encounter!,
        effect = fight.effects!.find((e) => e.kind === kind)!;
      expect(effect).toMatchObject({ targetId: id, creatureId: id, value: 3, duration: 10 });
      expect(effectsAtTurn(fight, id, effect.round + 9)).toContainEqual(effect);
      expect(effectsAtTurn(fight, id, effect.round + 10)).not.toContainEqual(effect);
      const state = SessionStateSchema.parse(t.state);
      state.encounter!.effects!.find((e) => e.kind === kind)!.value = 1;
      state.encounter!.turn!.actionUsed = false;
      state.encounter!.turn!.slotUsed = false;
      const again = createGameSession(t.session.world, state);
      const renewed = again.submit(
        playerIssuer('host'),
        {
          id: 'refresh',
          type: 'CombatAction',
          payload: {
            action: 'cast',
            characterId: id,
            turnId: turn.turnId,
            spellId: kind,
            source: 'wizard',
            level: 2,
            targetId: id,
          },
        },
        t.now,
      );
      expect(renewed.outcome).toBe('accepted');
      expect(again.getState().encounter!.effects!.filter((e) => e.kind === kind)).toEqual([effect]);
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      expect(restored.ok && restored.session.getState()).toEqual(t.state);
    });
    function attack(seed: number, count: number, face: number, mode?: 'blind' | 'shield') {
      const { t } = setup(seed);
      const world = t.session.world,
        state = SessionStateSchema.parse(t.state),
        fight = state.encounter!;
      const defender = state.creatures[id]!,
        foe = state.creatures['rat-1']!;
      fight.effects!.find((e) => e.kind === kind)!.value = count;
      if (mode === 'blind')
        fight.effects!.push({
          kind: 'blinded',
          creatureId: foe.entityId,
          targetId: foe.entityId,
          round: fight.round,
        });
      if (mode === 'shield') {
        fight.turn!.slotUsed = false;
        fight.effects!.push({
          kind: 'shield-auto',
          creatureId: id,
          targetId: id,
          round: fight.round,
        });
      }
      const bite = findAttack(world, foe, 'bite', state)!;
      const request = attackRollRequest(world, state, foe, defender, bite);
      fight.roll = {
        kind: 'attack',
        rollId: state.lastSeq,
        creatureId: foe.entityId,
        targetId: id,
        attackId: bite.id,
        attackName: bite.name,
        deadlineAt: null,
        request,
      };
      const value = mode === 'shield' ? armorClassOf(world, state, defender) - 4 : face;
      const events = resolveCombatRoll(
        world,
        state,
        {
          method: 'manual',
          dice: Array.from({ length: request.terms[0]!.count }, () => ({
            sides: 20 as const,
            value,
          })),
        },
        'system',
        0,
      );
      if (!Array.isArray(events)) throw Error(events.problem);
      const result = events.find((e) => e.type === 'AttackRolled')!;
      if (result.type !== 'AttackRolled') throw Error('Missing attack');
      const remaining = applyPending(state, events).encounter?.effects?.find(
        (e) => e.kind === kind,
      )?.value;
      return {
        p: result.payload,
        remaining,
        damage: events.some((e) => e.type === 'DamageDealt'),
        events,
      };
    }
    it('rolls after Shield, skips misses and lets a blinded attacker bypass the images', () => {
      const miss = attack(1, 3, 1);
      expect(miss.p.hit).toBe(false);
      const shield = attack(1, 3, 10, 'shield');
      expect(shield.p.hit).toBe(false);
      expect(
        shield.events.some(
          (e) => e.type === 'CombatActionTaken' && e.payload.label.startsWith('casts Shield'),
        ),
      ).toBe(true);
      const blind = attack(1, 3, 20, 'blind');
      expect(blind.p).toMatchObject({ hit: true, critical: true });
      expect(blind.damage).toBe(true);
      for (const result of [miss, shield, blind]) {
        expect(result.p.mirrorImage).toBeUndefined();
        expect(result.remaining).toBe(3);
      }
    });
    it('rolls one d6 per image, redirects even a critical, and removes the last image only on success', () => {
      const outcomes = new Set<boolean>();
      for (let seed = 1; seed <= 16 && outcomes.size < 2; seed++) {
        const { p, damage, remaining } = attack(seed, 1, 20);
        const mirror = p.mirrorImage!;
        expect(mirror.faces).toHaveLength(1);
        const diverted = mirror.faces[0]! >= 3;
        outcomes.add(diverted);
        expect([p.hit, p.critical, damage]).toEqual([!diverted, !diverted, !diverted]);
        expect(remaining).toBe(diverted ? undefined : 1);
        expect(mirror.remaining).toBe(diverted ? 0 : 1);
      }
      expect(outcomes.size).toBe(2);
      for (const count of [2, 3]) {
        const { p, remaining } = attack(2, count, 20);
        expect(p.mirrorImage?.faces).toHaveLength(count);
        expect(remaining).toBe(count - Number(p.mirrorImage!.faces.some((v) => v >= 3)));
        expect(p.attackName).toContain('Mirror Image d6');
      }
    });
    it('replays an Opportunity Attack and the same image count without a new roll', () => {
      for (let seed = 1; seed <= 12; seed++) {
        const { t, turn, bundle } = setup(seed);
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const move = t.ok(
          t.player('host', {
            type: 'MoveCharacter',
            payload: { characterId: id, turnId: turn.turnId, destination: { col: 1, row: 3 } },
          }),
        );
        const events = move.batches.flatMap((b) => b.events.map((r) => r.event));
        const hit = events.find((e) => e.type === 'AttackRolled' && e.payload.reaction);
        if (hit?.type !== 'AttackRolled' || !hit.payload.mirrorImage) continue;
        expect(hit.payload.mirrorImage.faces).toHaveLength(3);
        for (const batch of move.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        return;
      }
      throw Error('Expected an Opportunity Attack to reach Mirror Image');
    });
  });

  it('spends Shield at most once for a blockable hit and resolves that hit against raised AC', () => {
    let blocks = 0,
      hits = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { t, turn } = magic(wizard, false, seed);
      const payload = { characterId: 'hero-1', turnId: turn.turnId };
      const ac = t.session
        .projectFor('host')
        .encounter!.combatants.find((c) => c.creatureId === 'hero-1')!.armorClass!;
      t.ok(
        t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'shield-auto' } }),
      );
      t.ok(t.player('host', { type: 'EndTurn', payload }));
      const events = t.session
        .getEventLog()
        .map(({ event }) => event)
        .filter((e) => e.seq > turn.turnId);
      const uses = events.filter(
        (e) => e.type === 'CombatActionTaken' && e.payload.label.startsWith('casts Shield'),
      );
      expect(uses.length).toBeLessThanOrEqual(1);
      for (const event of events) {
        if (event.type !== 'AttackRolled' || event.payload.targetId !== 'hero-1') continue;
        const p = event.payload;
        if (p.total >= ac && p.total < ac + 5) {
          expect(p.armorClass).toBe(ac + 5);
          expect(p.hit).toBe(false);
          blocks++;
        } else if (p.total >= ac + 5) {
          expect(p.hit).toBe(true);
          hits++;
        }
      }
      expect(t.state.creatures['hero-1']?.expended?.spellSlots['1'] ?? 0).toBe(uses.length);
    }
    expect(blocks).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
  });
  it('still checks concentration when temporary HP absorb all damage', () => {
    let checks = 0;
    for (let seed = 1; seed <= 8 && checks === 0; seed++) {
      const { t, turn } = magic(cleric, false, seed);
      const characterId = 'hero-1';
      const payload = { characterId, turnId: turn.turnId };
      const priorLoss = t.state.creatures[characterId]?.expended?.hitPointsLost ?? 0;
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: {
            characterId,
            resource: { kind: 'hit-points', temporary: { from: 0, to: 30, priorLoss } },
            expended: priorLoss,
          },
        }),
      );
      const spell = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === 'bless')!;
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            ...payload,
            action: 'cast',
            spellId: 'bless',
            source: spell.source,
            targets: ['hero-1', 'hero-2'],
          },
        }),
      );
      t.ok(t.player('host', { type: 'EndTurn', payload }));
      checks += t.session
        .getEventLog()
        .filter(
          (r) =>
            r.event.type === 'CombatActionTaken' && r.event.payload.label.includes('Concentration'),
        ).length;
      if (checks) {
        const actor = t.state.creatures[characterId]!;
        expect(actor.temporaryHp).toBeLessThan(30);
        expect(actor.expended?.hitPointsLost ?? 0).toBe(priorLoss);
      }
    }
    expect(checks).toBeGreaterThan(0);
  });
  it('uses a separate save on each hit and clears every Bless target on a failed Concentration save', () => {
    let saves = 0,
      losses = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { t, turn } = magic(cleric, false, seed);
      const payload = { characterId: 'hero-1', turnId: turn.turnId };
      const spell = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === 'bless')!;
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            ...payload,
            action: 'cast',
            spellId: 'bless',
            source: spell.source,
            targets: ['hero-1', 'hero-2'],
          },
        }),
      );
      t.ok(t.player('host', { type: 'EndTurn', payload }));
      for (const { event } of t.session.getEventLog()) {
        if (event.type !== 'CombatActionTaken' || !event.payload.label.includes('Concentration'))
          continue;
        saves++;
        expect(event.payload.roll?.dice.rawDice.map((d) => d.sides)).toEqual([20, 4]);
        expect(event.payload.label).toContain('Con ' + event.payload.roll!.dice.total + ' vs DC ');
        if (event.payload.breakConcentration) {
          losses++;
          expect(t.state.encounter?.effects?.some((e) => e.kind === 'bless')).toBe(false);
        }
      }
    }
    expect(saves).toBeGreaterThan(0);
    expect(losses).toBeGreaterThan(0);
  });
  it.each(['halt', 'approach', 'flee'] as const)(
    'obeys Command %s without an automated attack and replays the turn',
    (detail) => {
      // A rat that wins initiative may already be adjacent when Command
      // lands. Start the movement case before either rat gets a normal turn.
      const rat = {
        ...RAT,
        ...(detail === 'flee' ? { speedFeet: 10 } : {}),
        combat: { ...(RAT['combat'] as object), initiative: -10 },
      };
      const { t, turn, bundle } =
        detail === 'halt' ? magic(cleric) : magic(cleric, false, 1, false, rat);
      if (detail !== 'halt') {
        expect(t.state.creatures['rat-1']!.position).toEqual(
          positionForAnchor({ col: 4, row: 1 }, 1),
        );
        expect(t.state.creatures['rat-2']!.position).toEqual(
          positionForAnchor({ col: 4, row: 3 }, 1),
        );
      }
      const payload = { characterId: 'hero-1', turnId: turn.turnId };
      const spell = t.session
        .projectFor('host')
        .encounter!.spells!.find((s) => s.id === 'command')!;
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            ...payload,
            action: 'cast',
            spellId: 'command',
            source: spell.source,
            level: 2,
            targets: ['rat-1', 'rat-2'],
            detail,
          },
        }),
      );
      expect(
        t.state.transcript.filter(
          ({ item }) =>
            item.kind === 'combat-action' &&
            item.rollKind === 'save' &&
            item.label.startsWith('commands '),
        ),
      ).toHaveLength(2);
      const commanded = t.state
        .encounter!.effects!.filter((e) => e.kind === 'command')
        .map((e) => e.targetId);
      expect(commanded.length).toBeGreaterThan(0);
      expect(t.state.encounter!.turn!.actionUsed).toBe(true);
      expect(t.state.creatures['hero-1']!.expended?.spellSlots['2']).toBe(1);
      const replay = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!replay.ok) throw Error(replay.problems.join(', '));
      const first = t.ok(t.player('host', { type: 'EndTurn', payload }));
      for (const batch of first.batches) replay.session.replay(batch);
      const other = t.state.encounter?.turn;
      if (other?.creatureId === 'hero-2') {
        const next = t.ok(
          t.player('guest', {
            type: 'EndTurn',
            payload: { characterId: 'hero-2', turnId: other.turnId },
          }),
        );
        for (const batch of next.batches) replay.session.replay(batch);
      }
      expect(replay.session.getState()).toEqual(t.state);
      const events = t.session
        .getEventLog()
        .map(({ event }) => event)
        .filter((e) => e.seq > turn.turnId);
      for (const id of commanded) {
        const move = events.find((e) => e.type === 'CreatureMoved' && e.payload.entityId === id);
        if (detail === 'approach') {
          expect(move?.payload).toMatchObject({ distanceFeet: 10 });
          expect(move?.type === 'CreatureMoved' && move.payload.path.at(-1)?.col).toBe(2);
        } else if (detail === 'flee') {
          // Twice 10 ft of Speed reaches the far side, without leaving combat.
          expect(move?.payload).toMatchObject({ distanceFeet: 20 });
          expect(move?.type === 'CreatureMoved' && move.payload.path.at(-1)?.col).toBe(8);
          expect(events.some((e) => e.type === 'CombatantFled')).toBe(false);
        } else expect(move).toBeUndefined();
        expect(
          events.some(
            (e) =>
              e.type === 'CombatActionTaken' &&
              e.payload.creatureId === id &&
              e.payload.label.includes('obeys Command'),
          ),
        ).toBe(true);
        expect(events.some((e) => e.type === 'AttackRolled' && e.payload.attackerId === id)).toBe(
          false,
        );
      }
    },
  );
  it('continues split rays at the next assigned target after the first one goes down', () => {
    const { t, turn } = magic();
    const spell = t.session
      .projectFor('host')
      .encounter!.spells!.find((s) => s.id === 'scorching-ray')!;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: 'hero-1',
          turnId: turn.turnId,
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          targets: ['rat-1', 'rat-1', 'rat-2'],
        },
      }),
    );
    rollPending(t, d20(17));
    rollPending(t, manual(6, 2, 6));
    expect(t.state.encounter?.roll).toMatchObject({
      kind: 'attack',
      targetId: 'rat-2',
      spell: { rays: 1 },
    });
    rollPending(t, d20(1));
    expect(t.state.encounter?.roll).toBeNull();
  });
  it('ends every Concentration benefit when an HP correction drops the caster', () => {
    const { t, cast } = magic(cleric);
    t.ok(cast('bless', 'hero-2'));
    expect(
      t.state.encounter?.effects?.some((e) => e.kind === 'bless' && e.targetId === 'hero-2'),
    ).toBe(true);
    const hp = t.session
      .projectFor('host')
      .encounter!.combatants.find((c) => c.creatureId === 'hero-1')!.hitPoints!;
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: hp.maximum },
      }),
    );
    expect(t.state.encounter).toBeTruthy();
    expect(t.state.encounter?.effects?.some((e) => e.concentration)).toBe(false);
  });
  it('checks preparation, side, slots and minimum level before spending a single upcast slot', () => {
    const { t, cast, turn } = magic();
    t.rejected(cast('scorching-ray', 'rat-1', 1), 'not-now');
    t.rejected(cast('fire-bolt', 'hero-2'), 'unknown-target');
    t.rejected(cast('healing-word', 'hero-1'), 'not-now');
    t.rejected(cast('magic-missile', 'rat-1', 3), 'not-now');
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          attackId: 'fire-bolt',
          targetId: 'rat-1',
        },
      }),
      'unknown-target',
    );
    expect(t.state.encounter!.turn!.actionUsed).toBe(false);
    t.ok(cast('magic-missile', 'rat-2', 2));
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toEqual({ '2': 1 });
    expect(t.state.encounter?.roll).toMatchObject({
      kind: 'damage',
      targetId: 'rat-2',
      request: { terms: [{ count: 4, sides: 4 }] },
    });
    t.rejected(cast('fire-bolt'), 'not-now');
    rollPending(t, manual(4, 4, 1));
    expect(t.state.creatures['rat-2']?.expended?.hitPointsLost).toBe(7);
    t.rejected(cast('fire-bolt'), 'not-your-turn');
  });
  it('rolls each ray, including misses and criticals, for one action and slot', () => {
    const { t, cast } = magic();
    t.ok(cast('scorching-ray'));
    rollPending(t, d20(1));
    expect(t.state.encounter?.roll?.spell?.rays).toBe(2);
    rollPending(t, d20(20));
    rollPending(t, manual(6, 4, 1));
    expect(t.state.encounter?.roll?.spell?.rays).toBe(1);
    rollPending(t, d20(1));
    expect(t.state.encounter?.roll).toBeNull();
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(4);
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toEqual({ '2': 1 });
  });
  it('applies Potent Cantrip on a miss without slowing or spending a slot', () => {
    const { t, cast } = magic();
    t.ok(cast('ray-of-frost'));
    rollPending(t, d20(1));
    expect(t.state.encounter?.roll?.spell?.half).toBe(true);
    rollPending(t, manual(8, 1, 5));
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(2);
    expect(t.state.encounter?.effects).toEqual([]);
    expect(t.state.encounter?.turn?.slotUsed).toBeFalsy();
  });
  it('heals an ally, applying Disciple of Life and preserving an action but no second slot', () => {
    const { t, cast } = magic(cleric);
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 10 },
      }),
    );
    t.ok(cast('healing-word', 'hero-2'));
    expect(t.state.encounter?.roll?.request.modifiers).toContainEqual(
      expect.objectContaining({ label: 'Disciple of Life', value: 3 }),
    );
    rollPending(t, manual(4, 2, 4));
    expect(t.state.creatures['hero-2']?.expended).toBeUndefined();
    expect(t.state.encounter?.turn).toMatchObject({
      actionUsed: false,
      bonusUsed: true,
      slotUsed: true,
    });
    t.rejected(cast('guiding-bolt'), 'not-now');
    t.ok(cast('sacred-flame'));
    expect(t.state.encounter?.roll?.kind ?? 'save').not.toBe('attack');
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toEqual({ '1': 1 });
  });
  it.each([true, false])(
    'shows close pressure on a ranged spell attack only, adjacent=%s (#440)',
    (close) => {
      const adventure = arena();
      if (close) (adventure.placements as { cell: number[] }[])[3]!.cell = [2, 3];
      // Keep both rats behind the caster in initiative so neither can
      // approach before we compare the two starting positions.
      const rat = {
        ...RAT,
        combat: { ...(RAT['combat'] as Record<string, unknown>), initiative: -10 },
      };
      const { t, cast } = magic(cleric, false, 1, false, rat, adventure);
      const options = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!;
      const bolt = options.find((s) => s.id === 'guiding-bolt')!;
      expect(bolt.targets).toContain('rat-1');
      expect(bolt.enemyClose).toBe(close ? true : undefined);
      expect(options.find((s) => s.id === 'sacred-flame')?.enemyClose).toBeUndefined();
      expect(options.find((s) => s.id === 'healing-word')?.enemyClose).toBeUndefined();
      t.ok(cast('guiding-bolt'));
      expect(
        t.state.encounter!.roll!.request.edges?.some(
          (e) => e.label === 'Ranged attack with an enemy within 5 ft',
        ) ?? false,
      ).toBe(close);
      const w = magic(wizard, false, 1, false, rat, adventure);
      const book = w.t.session.projectFor('host').encounter!.spells!;
      expect(book.find((s) => s.id === 'magic-missile')!.enemyClose).toBeUndefined();
    },
  );
  it('applies +5 once to a ranged spell across an obstacle and another creature (#479)', () => {
    const adventure = arena(),
      places = adventure['placements'] as { cell: number[] }[];
    places[0]!.cell = [1, 1];
    places[1]!.cell = [2, 1];
    (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.threeQuartersCover = [
      [3, 1],
    ];
    // Keep the target in the tested line until the caster's turn.
    const rat = { ...RAT, combat: { ...(RAT['combat'] as object), initiative: -10 } };
    const { t, cast } = magic(cleric, false, 1, false, rat, adventure);
    expect(t.state.creatures['rat-1']!.position).toMatchObject({ x: 2700, z: 900 });
    const options = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.spells!;
    expect(options.find((s) => s.id === 'guiding-bolt')?.threeQuartersCoverTargets).toContain(
      'rat-1',
    );
    expect(options.find((s) => s.id === 'sacred-flame')?.threeQuartersCoverTargets).toBeUndefined();
    t.ok(cast('guiding-bolt'));
    const bonus = t.state.encounter!.roll!.request.modifiers.reduce((n, m) => n + m.value, 0);
    rollPending(t, d20(16 - bonus));
    const hit = t.session
      .eventsFor('host', 0)
      .find((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'hero-1');
    expect(hit?.payload).toMatchObject({ hit: false, threeQuartersCover: true });
    expect(hit?.payload).not.toHaveProperty('halfCover');
  });
  it('includes a creature in the line of a ranged spell attack in the same AC rule', () => {
    const adventure = arena();
    const placements = adventure['placements'] as { cell: number[] }[];
    placements[0]!.cell = [1, 1];
    placements[1]!.cell = [2, 1];
    const rat = {
      ...RAT,
      combat: { ...(RAT['combat'] as Record<string, unknown>), initiative: -10 },
    };
    const { t, cast } = magic(cleric, false, 1, false, rat, adventure);
    const options = t.session.projectFor('host').encounter!.spells!;
    expect(options.find((s) => s.id === 'guiding-bolt')?.halfCoverTargets).toContain('rat-1');
    expect(options.find((s) => s.id === 'sacred-flame')?.halfCoverTargets).toBeUndefined();
    t.ok(cast('guiding-bolt'));
    const bonus = t.state.encounter!.roll!.request.modifiers.reduce((n, m) => n + m.value, 0);
    rollPending(t, d20(12 - bonus));
    const hit = t.session
      .eventsFor('host', 0)
      .find((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'hero-1');
    expect(hit?.payload).toMatchObject({ hit: false, halfCover: true });
    expect(hit?.payload).not.toHaveProperty('armorClass');
  });

  it('uses the same damage defenses for a spell attack while charging its slot', () => {
    const rat = {
      ...RAT,
      combat: {
        ...(RAT['combat'] as Record<string, unknown>),
        damageDefenses: { immunities: ['radiant'] },
      },
    };
    const { t, cast } = magic(cleric, false, 1, false, rat);
    t.ok(cast('guiding-bolt'));
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 17 },
        { sides: 20, value: 17 },
      ],
    });
    rollPending(t, manual(6, 4, 5));
    expect(
      t.session
        .getEventLog()
        .find(
          ({ event }) =>
            event.type === 'DamageDealt' &&
            event.payload.attackerId === 'hero-1' &&
            event.payload.targetId === 'rat-1',
        )?.event.payload,
    ).toMatchObject({ amount: 0, down: false, damageType: 'radiant' });
    expect(t.state.creatures['hero-1']?.expended?.spellSlots).toEqual({ '1': 1 });
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost ?? 0).toBe(0);
  });

  it('grants Advantage on the next attack after a hit with Guiding Bolt, even if the attack misses', () => {
    const { t, cast, turn } = magic(cleric);
    t.ok(cast('guiding-bolt'));
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 17 },
        { sides: 20, value: 17 },
      ],
    });
    rollPending(t, manual(6, 4, 1));
    t.ok(
      t.player('host', {
        type: 'EndTurn',
        payload: { characterId: 'hero-1', turnId: turn.turnId },
      }),
    );
    expect(t.state.encounter?.turn?.creatureId).toBe('hero-2');
    const payload = { characterId: 'hero-2', turnId: t.state.encounter!.turn!.turnId };
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 1 } },
      }),
    );
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { ...payload, attackId: 'longsword', targetId: 'rat-1' },
      }),
    );
    const request = t.state.encounter!.roll!.request;
    expect(request.edges).toContainEqual(
      expect.objectContaining({ label: 'Guiding Bolt', effect: 'advantage' }),
    );
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 1 },
        { sides: 20, value: 1 },
      ],
    });
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'guiding-bolt')).toBe(false);
  });
  it.each([
    ['cure-wounds', 8],
    ['healing-word', 4],
  ] as const)(
    'offers %s to an ally who entered at zero HP and gives them their next turn',
    (id, sides) => {
      const { t, cast } = magic(cleric, true);
      const view = PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      expect(view.combatants.find((c) => c.creatureId === 'hero-2')?.status).toBe('down');
      expect(view.spells!.find((s) => s.id === id)!.targets).toContain('hero-2');
      expect(view.spells!.find((s) => s.id === 'guiding-bolt')!.targets).not.toContain('hero-2');
      expect(
        t.session
          .getEventLog()
          .some(
            (r) =>
              r.event.type === 'CombatRollRequested' && r.event.payload.creatureId === 'hero-2',
          ),
      ).toBe(false);
      t.ok(cast(id, 'hero-2'));
      rollPending(t, manual(sides, 2, 4));
      untilTurnOf(t, 'hero-2');
      expect(t.state.encounter?.turn?.creatureId).toBe('hero-2');
    },
  );
  it('expires effects before computing Speed when the next turn skips a downed caster', () => {
    const { t, cast } = magic();
    t.ok(cast('ray-of-frost'));
    rollPending(t, d20(16));
    rollPending(t, manual(8, 1, 1));
    const state = SessionStateSchema.parse(t.state);
    const encounter = state.encounter!;
    const rat = state.creatures['rat-1']!;
    expect(combatSpeed(t.session.world, state, rat)).toBe(20);
    encounter.order = ['hero-1', 'rat-1', 'rat-2', 'hero-2'];
    encounter.turn!.creatureId = 'hero-2';
    state.creatures['hero-1']!.effects.push('knocked-out');
    encounter.effects!.push({
      kind: 'guiding-bolt',
      targetId: 'rat-2',
      creatureId: 'hero-1',
      round: encounter.round,
    });
    const next = applyPending(state, nextTurnEvents(t.session.world, state));
    expect(next.encounter?.turn).toMatchObject({ creatureId: 'rat-1', movementLeftFeet: 30 });
    expect(next.encounter?.effects).toEqual([]);
  });
  it('uses Cure Wounds at touch range and can return a downed ally to the fight', () => {
    const { t, cast } = magic(cleric);
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    t.ok(cast('cure-wounds', 'hero-2', 2));
    rollPending(t, manual(8, 4, 3));
    expect(t.state.creatures['hero-2']?.expended).toBeUndefined();
    expect(
      t.session.projectFor('host').encounter?.combatants.find((c) => c.creatureId === 'hero-2')
        ?.status,
    ).toBe('fighting');
  });
  describe('Uncanny Dodge (#325)', () => {
    function fight(seed = 1, eligible = true, bonus = 18) {
      const base = eligible ? rogueFive : rogue;
      const hero = {
        ...base,
        id: 'hero',
        character: { ...base.character, equipment: [{ item: 'club' }] },
      };
      const dart = {
        id: 'dart',
        name: 'Dart',
        type: 'ranged',
        bonus,
        range: { normal: 20, long: 40 },
        damage: { average: 5, type: 'piercing' },
      };
      const rat = {
        ...RAT,
        combat: { armorClass: 12, hitPoints: 7, initiative: 2, attacks: [dart] },
      };
      const bundle = content({ creatures: [hero], rat });
      const t = table(seed, bundle);
      startFight(t);
      const id = 'hero-1';
      const view = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn;
      const toggle = (who = 'host', turnId = t.state.encounter!.turn!.turnId) =>
        t.player(who, {
          type: 'CombatAction',
          payload: { characterId: id, turnId, action: 'uncanny-auto' },
        });
      const round = () => {
        const before = t.state;
        const end = () => {
          const { creatureId: characterId, turnId } = t.state.encounter!.turn!;
          t.ok(
            t.player(PLAYER_OF[characterId]!, {
              type: 'EndTurn',
              payload: { characterId, turnId },
            }),
          );
        };
        end();
        if (t.state.encounter?.turn?.creatureId === 'hero-2') end();
        const events = t.session
          .getEventLog()
          .filter((r) => r.event.seq > before.lastSeq)
          .map((r) => r.event);
        const reactions = events.filter(
          (e) => e.type === 'CombatActionTaken' && e.payload.label.includes('uses Uncanny Dodge'),
        );
        const damage = events.flatMap((e) =>
          e.type === 'DamageDealt' && e.payload.targetId === id ? [e.payload.amount] : [],
        );
        return { events, damage, reactions, before };
      };
      return { t, id, bundle, view, toggle, round };
    }
    it('gates the free switch by level, controller and turn and leaves it off by default', () => {
      const low = fight(1, false);
      expect(low.view()?.uncannyAuto).toBeUndefined();
      low.t.rejected(low.toggle(), 'not-now');
      const { t, toggle, view, round } = fight();
      expect(view()?.uncannyAuto).toBe(false);
      expect(view('guest')?.uncannyAuto).toBeUndefined();
      t.rejected(toggle('guest'), 'not-authorized');
      t.rejected(toggle('host', 1), 'not-your-turn');
      t.ok(toggle());
      expect(view()).toMatchObject({ uncannyAuto: true, actionUsed: false });
      expect(view()?.bonusUsed).toBeFalsy();
      t.ok(toggle());
      expect(view()?.uncannyAuto).toBe(false);
      expect(round().reactions).toHaveLength(0);
    });
    it('halves one hit rounded down per Reaction, recovers next turn and replays the result', () => {
      for (let seed = 1; seed <= 20; seed++) {
        const { t, id, toggle, view, round, bundle } = fight(seed);
        t.ok(toggle());
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        expect(saved.ok && saved.session.getState()).toEqual(t.state);
        const first = round();
        if (first.damage.length !== 2) continue;
        expect(first.damage).toEqual([2, 5]);
        expect(first.reactions).toHaveLength(1);
        const index = first.events.findIndex(
          (e) => e.type === 'CombatActionTaken' && e.payload.label.includes('uses Uncanny Dodge'),
        );
        const reacted = first.events.slice(0, index + 1).reduce(applyEvent, first.before);
        const row = (player: string) =>
          encounterView(t.session.world, reacted, player).combatants.find(
            (c) => c.creatureId === id,
          );
        expect(row('host')?.reactionSpent).toBe(true);
        expect(row('guest')?.reactionSpent).toBeUndefined();
        expect(first.events.reduce(applyEvent, first.before).creatures[id]).toEqual(
          t.state.creatures[id],
        );
        expect(view()?.uncannyAuto).toBe(true);
        const next = round();
        if (!next.damage.length) continue;
        expect(next.damage[0]).toBe(2);
        expect(next.reactions).toHaveLength(1);
        return;
      }
      throw Error('No pair of visible hits');
    });
    it.each(['blinded', 'paralyzed'] as const)('does not react while %s', (kind) => {
      const { t, id, toggle, round } = fight();
      t.ok(toggle());
      t.ok(condition(t, id, kind));
      const { damage, reactions } = round();
      expect(reactions).toHaveLength(0);
      expect(damage.length).toBeGreaterThan(0);
      expect(damage.every((n) => n === 5)).toBe(true);
    });
    it('does not spend a Reaction on misses', () => {
      for (let seed = 1; seed <= 12; seed++) {
        const { t, toggle, round } = fight(seed, true, -5);
        t.ok(toggle());
        const { events, reactions } = round();
        const attacks = events.filter((e) => e.type === 'AttackRolled');
        if (attacks.length !== 2 || attacks.some((a) => a.payload.hit)) continue;
        expect(reactions).toHaveLength(0);
        return;
      }
      throw Error('No pair of misses');
    });
  });

  describe('Divine Spark (#332)', () => {
    function spark(seed = 1, ward = false, channel = true) {
      const hero = {
        ...cleric,
        id: 'hero',
        character: {
          ...cleric.character,
          equipment: [{ item: 'club' }, { item: 'holy-symbol-amulet' }],
        },
      };
      const rat = ward
        ? {
            ...RAT,
            combat: {
              ...(RAT['combat'] as Record<string, unknown>),
              damageDefenses: { resistances: ['necrotic'] },
            },
          }
        : RAT;
      const base = content({ creatures: [hero], rat });
      const classes = new Map(base.classes);
      if (!channel) {
        // Keep the resource table and both option grants. Only the shared
        // Channel Divinity grant is missing in this neutral definition.
        const definition = classes.get('cleric')!;
        classes.set(
          'cleric',
          ClassDefinitionSchema.parse({
            ...definition,
            features: definition.features.map((feature) =>
              feature.name === 'Channel Divinity'
                ? { ...feature, grants: [], automation: { status: 'described' } }
                : feature,
            ),
          }),
        );
      }
      const bundle = { ...base, classes };
      const t = table(seed, bundle);
      t.ok(
        t.player('guest', {
          type: 'CorrectCharacterResource',
          payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 10 },
        }),
      );
      startFight(t);
      const turn = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
      const view = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn;
      const use = (detail = 'heal', targetId = 'hero-2') =>
        t.player('host', {
          type: 'CombatAction',
          payload: { ...turn, action: 'divine-spark', targetId, detail },
        });
      return { t, bundle, use, view };
    }
    it('requires the shared grant for either option even if resource capacity is present', () => {
      const { t, view, use } = spark(1, false, false);
      const actor = t.state.creatures['hero-1']!;
      expect(resourceLimitsOf(t.session.world, actor)?.uses).toContainEqual(
        expect.objectContaining({ id: 'channel-divinity', uses: 2 }),
      );
      expect(view()?.divineSpark).toMatchObject({ uses: 0, healing: [], foes: [] });
      expect(view()?.preserveLife).toMatchObject({ uses: 0, targets: [] });
      const before = t.state;
      t.rejected(use(), 'not-now');
      t.rejected(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            characterId: actor.entityId,
            turnId: t.state.encounter!.turn!.turnId,
            action: 'preserve-life',
            allocations: [{ targetId: 'hero-2', amount: 1 }],
          },
        }),
        'not-now',
      );
      expect(t.state).toEqual(before);
      expect(view()?.actionUsed).toBe(false);
      expect(t.state.creatures[actor.entityId]!.expended?.uses['channel-divinity']).toBeUndefined();
    });
    it('heals with Wisdom without a slot, spell healing bonus, or second Channel Divinity use', () => {
      const { t, use, view, bundle } = spark();
      expect(view()?.divineSpark).toMatchObject({
        dc: 13,
        count: 1,
        modifier: 3,
        uses: 2,
        healing: ['hero-2'],
      });
      expect(view('guest')?.divineSpark).toBeUndefined();
      t.ok(use());
      expect(t.state.encounter?.roll?.request.purpose).toBe('healing');
      t.rejected(use(), 'not-now');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
      rollPending(t, manual(8, 1, 2));
      expect(t.state.creatures['hero-2']?.expended?.hitPointsLost).toBe(5);
      expect(t.state.creatures['hero-1']?.expended).toMatchObject({
        spellSlots: {},
        uses: { 'channel-divinity': 1 },
      });
      expect(view()).toMatchObject({
        actionUsed: true,
        divineSpark: { uses: 1 },
        preserveLife: { uses: 1 },
      });
    });
    it.each(['radiant', 'necrotic'] as const)(
      'resolves a save and applies defenses to %s after halving',
      (type) => {
        const totals = new Set<number>();
        for (let seed = 1; seed <= 40 && totals.size < 2; seed++) {
          const { t, use, bundle } = spark(seed, true);
          t.ok(use(type, 'rat-1'));
          const before = t.state;
          expect(before.encounter?.roll).toMatchObject({
            kind: 'damage',
            divineSpark: { dc: 13, type },
          });
          const restored = restoreSession(
            JSON.parse(JSON.stringify(createSaveFile(t.session))),
            bundle,
          );
          expect(restored.ok && restored.session.getState()).toEqual(before);
          rollPending(t, manual(8, 1, 4));
          const events = t.session
            .getEventLog()
            .filter(({ event }) => event.seq > before.lastSeq)
            .map(({ event }) => event);
          const saved = events.some(
            (e) =>
              e.type === 'CombatActionTaken' && e.payload.label.includes('succeeds, half damage'),
          );
          const amount = Math.floor((saved ? 3 : 7) / (type === 'necrotic' ? 2 : 1));
          expect(
            events.some(
              (e) =>
                e.type === 'CombatActionTaken' &&
                e.payload.label.startsWith('Divine Spark · Constitution') &&
                e.payload.roll?.dice.rawDice[0]?.sides === 20,
            ),
          ).toBe(true);
          totals.add(amount);
          expect(events.find((e) => e.type === 'DamageDealt')?.payload).toMatchObject({
            amount,
            damageType: type,
            critical: false,
          });
          expect(events.some((e) => e.type === 'AttackRolled')).toBe(false);
          expect(events.reduce(applyEvent, before)).toEqual(t.state);
        }
        expect(totals.size).toBe(2);
      },
    );
    it('rejects self-targeting, wrong sides, non-options and targets lost to blindness before committing', () => {
      const { t, use, view } = spark();
      for (const [mode, target] of [
        ['heal', 'hero-1'],
        ['heal', 'rat-1'],
        ['radiant', 'hero-2'],
        ['force', 'rat-1'],
      ] as const)
        t.rejected(use(mode, target), 'out-of-bounds');
      t.ok(condition(t, 'hero-1', 'blinded'));
      expect(view()?.divineSpark?.foes).toEqual([]);
      t.rejected(use('radiant', 'rat-1'), 'not-now');
      expect(view()?.divineSpark?.uses).toBe(2);
      expect(view()?.actionUsed).toBe(false);
    });
  });
  it('permits a rogue to Disengage and still Help an ally, without a second bonus action', () => {
    const hero = {
      ...rogue,
      id: 'hero',
      character: {
        ...rogue.character,
        equipment: [{ item: 'club' }],
        choices: { ...rogue.character.choices, 'rogue.weapon-mastery': ['club', 'shortbow'] },
      },
    };
    const t = table(1, content({ creatures: [hero] }));
    startFight(t);
    const payload = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
    expect(t.session.projectFor('host').encounter?.turn?.cunningAction).toBe(true);
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'disengage', bonus: true },
      }),
    );
    t.rejected(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'dash', bonus: true },
      }),
      'not-your-turn',
    );
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 2 } },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'help', targetId: 'rat-1' },
      }),
    );
    expect(t.state.encounter?.turn).toMatchObject({
      bonusUsed: true,
      actionUsed: true,
      disengaged: true,
    });
    expect(t.state.encounter?.effects?.[0]?.kind).toBe('help');
  });
  it('keeps both sight modifiers on a known shot across a stair and restores the same dice (#417)', () => {
    const adventure = stairArena();
    const cells = adventure.placements as { cell: number[] }[];
    cells[0]!.cell = [9, 1];
    cells[1]!.cell = [2, 2];
    cells[3]!.cell = [9, 2];
    const bundle = content({ adventure });
    const t = table(1, bundle);
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const world = t.session.world,
      id = 'hero-2',
      far = 'rat-2';
    const actor = t.state.creatures[id]!,
      weapon = findAttack(world, actor, 'shortbow')!;
    const near = attackEdges(world, t.state, actor, t.state.creatures['rat-1']!, weapon);
    expect(near).toEqual([]);
    const labels = ['Unseen attacker', 'Unseen target'];
    const state = SessionStateSchema.parse(t.state);
    const edges = () => attackEdges(world, state, actor, state.creatures[far]!, weapon);
    expect(edges().map((e) => e.label)).toEqual(labels);
    expect(edgeOf(edges())).toBe('none');
    state.encounter!.effects = [
      { kind: 'blinded', creatureId: id, targetId: id, round: 1 },
      { kind: 'hidden', creatureId: id, targetId: id, round: 1 },
    ];
    expect(edges().map((e) => e.label)).toEqual(['Blinded', 'Hidden']);
    state.encounter!.effects = [{ kind: 'blinded', creatureId: id, targetId: far, round: 1 }];
    expect(edges().map((e) => e.label)).toEqual(['Blinded target', 'Unseen target']);
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: id, ...turnOf(t, id), attackId: 'shortbow', targetId: far },
      }),
    );
    const request = t.state.encounter!.roll!.request;
    expect(request.edges?.map((e) => e.label)).toEqual(labels);
    expect(request.terms[0]!.count).toBe(1);
    const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!back.ok) throw Error(back.problems.join(', '));
    expect(back.session.getState().encounter!.roll!.request).toEqual(request);
    rollPending(t, d20(1));
    const attack = t.session.getEventLog().find((e) => e.event.type === 'AttackRolled');
    expect(attack?.event.payload).toMatchObject({ attackerId: id, targetId: far, edge: 'none' });
  });
  it('gives the unseen target edge only to the party that cannot see (#417)', () => {
    const t = table();
    startFight(t);
    const state = SessionStateSchema.parse(t.state);
    const world = t.session.world,
      actor = state.creatures['hero-2']!,
      target = state.creatures['rat-1']!;
    state.encounter!.effects = [
      { kind: 'hidden', creatureId: target.entityId, targetId: target.entityId, round: 1 },
    ];
    const edges = attackEdges(world, state, actor, target, findAttack(world, actor, 'shortbow')!);
    expect(edges.map((e) => e.label)).toEqual(['Unseen target']);
    expect(edgeOf(edges)).toBe('disadvantage');
  });
  it('warns only the shooter about a different enemy close enough to interfere (#428)', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const id = 'hero-2';
    const bow = () =>
      PlayerViewSchema.parse(t.session.projectFor('guest')).encounter!.attacks.find(
        (a) => a.attackId === 'shortbow',
      )!;
    expect(bow().enemyClose).toBeUndefined();
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: id, ...turnOf(t, id), destination: { col: 3, row: 1 } },
      }),
    );
    expect(bow().enemyClose).toBe(true);
    expect(t.session.projectFor('host').encounter!.attacks).toEqual([]);
    t.ok(
      t.player('guest', {
        type: 'CombatAttack',
        payload: { characterId: id, ...turnOf(t, id), attackId: 'shortbow', targetId: 'rat-2' },
      }),
    );
    expect(t.state.encounter!.roll!.request.edges).toContainEqual({
      label: 'Ranged attack with an enemy within 5 ft',
      effect: 'disadvantage',
      provenance: 'srd-5.2.1',
    });
  });
  it('only applies Dodge and close interference if the enemy can see the attacker (#321)', () => {
    const t = table();
    startFight(t, { 'hero-1': 1, 'hero-2': 20 });
    const id = 'hero-2',
      victim = 'rat-1';
    const before = SessionStateSchema.parse(t.state);
    const shoot = (s: SessionState) => {
      const a = s.creatures[id]!,
        d = s.creatures[victim]!;
      return attackEdges(t.session.world, s, a, d, findAttack(t.session.world, a, 'shortbow')!);
    };
    const interference = 'Ranged attack with an enemy within 5 ft';
    const dodge = { kind: 'dodge' as const, creatureId: victim, targetId: victim, round: 1 };
    before.encounter!.effects = [dodge];
    expect(shoot(before).map((e) => e.label)).toEqual(['Dodge']);
    t.ok(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: id, ...turnOf(t, id), destination: { col: 3, row: 1 } },
      }),
    );
    const close = SessionStateSchema.parse(t.state);
    close.encounter!.effects = [dodge];
    expect(shoot(close).map((e) => e.label)).toEqual(['Dodge', interference]);
    close.encounter!.effects.push({ kind: 'hidden', creatureId: id, targetId: id, round: 1 });
    expect(shoot(close).map((e) => e.label)).toEqual(['Hidden']);
    expect(edgeOf(shoot(close))).toBe('advantage');
    close.encounter!.effects = [
      dodge,
      { kind: 'blinded', creatureId: victim, targetId: victim, round: 1 },
    ];
    expect(shoot(close).map((e) => e.label)).toEqual(['Blinded target']);
    close.encounter!.effects = [
      dodge,
      { kind: 'paralyzed', creatureId: victim, targetId: victim, round: 1 },
    ];
    expect(shoot(close).map((e) => e.label)).toEqual(['Paralyzed target']);
    close.encounter!.effects = [
      dodge,
      { kind: 'grapple', creatureId: id, targetId: victim, round: 1 },
    ];
    expect(shoot(close).map((e) => e.label)).toEqual([interference]);
  });
  it('keeps Dodge through the enemy attacks and uses Help only within 5 feet', () => {
    const t = table();
    startFight(t);
    const turnId = t.state.encounter!.turn!.turnId;
    const payload = { characterId: 'hero-1', turnId };
    t.rejected(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'help', targetId: 'rat-1' },
      }),
      'unreachable',
    );
    t.ok(t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'dodge' } }));
    t.ok(t.player('host', { type: 'EndTurn', payload }));
    const attacks = t.session
      .getEventLog()
      .map((r) => r.event)
      .filter((e) => e.type === 'AttackRolled' && e.payload.targetId === 'hero-1');
    expect(
      attacks.some((e) => e.type === 'AttackRolled' && e.payload.edge === 'disadvantage'),
    ).toBe(true);
  });
  it.each([true, false])('respects Disengage when leaving reach, disengaged=%s', (disengaged) => {
    const t = table();
    startFight(t);
    const payload = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
    const move = (col: number) =>
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...payload, destination: { col, row: 2 } },
        }),
      );
    move(3);
    if (disengaged)
      t.ok(
        t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'disengage' } }),
      );
    const warnings = t.session.projectFor('host').encounter!.turn!.departureRisks;
    expect(warnings?.some((c) => c.row === 2 && c.col === 2) ?? false).toBe(!disengaged);
    move(2);
    expect(t.state.encounter?.effects?.filter((e) => e.kind === 'reaction') ?? []).toHaveLength(
      disengaged ? 0 : 2,
    );
    expect(t.state.encounter?.turn?.actionUsed).toBe(disengaged);
  });
});

it.each([true, false])(
  'a forced move breaks a grapple when either end is pushed away (grappler %s)',
  (grappler) => {
    const adventure = arena();
    const placements = adventure['placements'] as { cell: number[] }[];
    placements[1]!.cell = [3, 2];
    placements[2]!.cell = [2, 1];
    const t = table(1, content({ adventure }));
    startFight(t);
    const creatureId = grappler ? 'hero-2' : 'rat-1',
      targetId = grappler ? 'rat-1' : 'hero-2';
    const state = SessionStateSchema.parse({
      ...t.state,
      encounter: {
        ...t.state.encounter,
        effects: [{ creatureId, targetId, kind: 'grapple', round: 1 }],
      },
    });
    const world = t.session.world;
    expect(combatSpeed(world, state, state.creatures[targetId]!)).toBe(0);
    const next = applyPending(
      state,
      pushAway(world, state, state.creatures['hero-1']!, state.creatures['hero-2']!, 2),
    );
    expect(next.encounter!.effects?.some((e) => e.kind === 'grapple')).toBe(false);
    expect(combatSpeed(world, next, next.creatures[targetId]!)).toBeGreaterThan(0);
  },
);
it.each([true, false])(
  'Action Surge and Nick preserve the action and grant just one extra Light attack (surge first %s)',
  (surgeFirst) => {
    const base = (FIGHTER as { character: { choices: object } }).character;
    const hero = {
      ...FIGHTER,
      id: 'hero',
      character: {
        ...base,
        classes: [{ class: 'fighter', level: 2 }],
        equipment: [{ item: 'shortsword' }, { item: 'dagger' }],
        choices: { ...base.choices, 'fighter.weapon-mastery': ['shortsword', 'dagger', 'club'] },
      },
    };
    const t = table(1, content({ creatures: [hero] }));
    startFight(t);
    const payload = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 3, row: 2 } },
      }),
    );
    const attack = (bonusAttack: boolean) =>
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          ...payload,
          attackId: bonusAttack ? 'dagger' : 'shortsword',
          targetId: 'rat-1',
          bonusAttack,
        },
      });
    t.ok(attack(false));
    rollPending(t, d20(1));
    const surge = () =>
      t.ok(
        t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'action-surge' } }),
      );
    if (surgeFirst) surge();
    t.ok(attack(true));
    rollPending(t, d20(1));
    expect(t.state.encounter!.turn!.bonusUsed).toBeFalsy();
    if (!surgeFirst) surge();
    expect(t.state.encounter!.turn!.actionUsed).toBe(false);
    t.ok(attack(false));
    rollPending(t, d20(1));
    expect(t.session.projectFor('host').encounter?.attacks.some((a) => a.offhand)).toBe(false);
    t.rejected(attack(true), 'not-now');
  },
);
describe('Two-Weapon Fighting (#337)', () => {
  it.each([
    [false, false, 16],
    [true, false, 16],
    [false, true, 16],
    [true, true, 20],
  ] as const)(
    'keeps the correct ability once (style %s, Nick %s, d20 %s)',
    (style, nick, natural) => {
      const base = (FIGHTER as { character: { choices: object } }).character;
      const hero = {
        ...FIGHTER,
        id: 'hero',
        character: {
          ...base,
          equipment: [{ item: 'shortsword' }, { item: 'dagger' }],
          choices: {
            ...base.choices,
            'fighter.fighting-style': style ? 'two-weapon-fighting' : 'defense',
            'fighter.weapon-mastery': ['shortsword', nick ? 'dagger' : 'longsword', 'club'],
          },
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      startFight(t);
      const turn = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...turn, destination: { col: 3, row: 2 } },
        }),
      );
      const attack = (bonusAttack: boolean) =>
        t.player('host', {
          type: 'CombatAttack',
          payload: {
            ...turn,
            attackId: bonusAttack ? 'dagger' : 'shortsword',
            bonusAttack,
            targetId: 'rat-1',
          },
        });
      const option = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.attacks.find(
          (a) => a.attackId === 'dagger',
        )!;
      expect(option().damage).toBe('1d4 + 3 piercing');
      t.ok(attack(false));
      rollPending(t, d20(1));
      expect(option()).toMatchObject({
        offhand: true,
        nick,
        damage: style ? '1d4 + 3 piercing' : '1d4 piercing',
      });
      t.ok(attack(true));
      rollPending(t, d20(natural));
      expect(!!t.state.encounter?.turn?.bonusUsed).toBe(!nick);
      const before = t.state;
      const count = natural === 20 ? 2 : 1;
      expect(before.encounter?.roll?.request.terms).toMatchObject([{ count, sides: 4 }]);
      expect(before.encounter?.roll?.request.modifiers.map((m) => m.value)).toEqual(
        style ? [3] : [],
      );
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        bundle,
      );
      expect(restored.ok && restored.session.getState()).toEqual(before);
      rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 4 as const, value: 1 })),
      });
      const events = t.session
        .getEventLog()
        .filter(({ event }) => event.seq > before.lastSeq)
        .map(({ event }) => event);
      expect(events.find((e) => e.type === 'DamageDealt')?.payload.amount).toBe(
        count + (style ? 3 : 0),
      );
      expect(events.reduce(applyEvent, before)).toEqual(t.state);
      t.rejected(attack(true), 'not-now');
    },
  );

  it.each([true, false])('keeps a negative Light modifier exactly once (style %s)', (style) => {
    const t = table();
    const weapon = findAttack(t.session.world, t.state.creatures['hero-2']!, 'longsword')!;
    const modifier = [{ value: -1, label: 'Strength', provenance: 'srd-5.2.1' as const }];
    const light = {
      ...weapon,
      light: true,
      twoWeaponFighting: style,
      damage: {
        kind: 'dice' as const,
        dice: { count: 1, die: 4 as const },
        type: 'piercing' as const,
        modifier,
      },
    };
    expect(weaponDamageModifiers(light, true)).toEqual(modifier);
  });
});

it('spends Second Wind and Action Surge once and limits healing to the missing HP', () => {
  const hero = {
    ...FIGHTER,
    id: 'hero',
    character: {
      ...(FIGHTER as { character: object }).character,
      classes: [{ class: 'fighter', level: 2 }],
    },
  };
  const t = table(1, content({ creatures: [hero] }));
  t.ok(
    t.player('host', {
      type: 'CorrectCharacterResource',
      payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 6 },
    }),
  );
  startFight(t);
  const act = (action: 'dodge' | 'second-wind' | 'action-surge' | 'dash') =>
    t.player('host', {
      type: 'CombatAction',
      payload: { action, characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId },
    });
  t.rejected(act('action-surge'), 'not-now');
  t.ok(act('second-wind'));
  expect(t.state.encounter?.roll?.request.modifiers[0]?.value).toBe(2);
  rollPending(t, { method: 'manual', dice: [{ sides: 10, value: 9 }] });
  const healing = PlayerViewSchema.parse(t.session.projectFor('host')).transcript.at(-1)?.item;
  expect(healing).toEqual({
    kind: 'combat-action',
    creatureId: 'hero-1',
    label: 'regains 6 HP',
    dice: {
      method: 'manual',
      initiatedBy: 'player',
      rawDice: [{ sides: 10, value: 9 }],
      kept: [9],
      modifierTotal: 2,
      total: 11,
    },
  });
  t.rejected(act('second-wind'), 'not-now');
  t.ok(act('dodge'));
  t.ok(act('action-surge'));
  expect(t.state.encounter?.turn).toMatchObject({
    actionUsed: false,
    bonusUsed: true,
    surged: true,
  });
  t.ok(act('dash'));
  t.rejected(act('action-surge'), 'not-now');
  expect(t.state.creatures['hero-1']?.expended).toMatchObject({
    hitPointsLost: 0,
    uses: { 'second-wind': 1, 'action-surge': 1 },
  });
});
it('refuses all three oversized maneuvers before any roll or turn change (#586)', () => {
  const adventure = arena();
  (adventure['placements'] as { cell: number[] }[])[2]!.cell = [2, 2];
  const t = table(
    1,
    content({ adventure, creatures: [{ ...HERO, size: 'tiny' }], rat: { ...RAT, size: 'medium' } }),
  );
  startFight(t);
  const before = t.state;
  const length = t.session.getEventLog().length;
  const turnId = before.encounter!.turn!.turnId;
  for (const action of ['grapple', 'trip', 'shove'] as const) {
    t.rejected(
      t.player('host', {
        type: 'CombatAction',
        payload: { characterId: 'hero-1', turnId, action, targetId: 'rat-1' },
      }),
      'not-now',
    );
    expect(t.state).toBe(before);
    expect(t.session.getEventLog()).toHaveLength(length);
  }
  t.ok(
    t.player('host', {
      type: 'CombatAttack',
      payload: { characterId: 'hero-1', turnId, attackId: 'club', targetId: 'rat-1' },
    }),
  );
});

describe('SRD rogue combat and actions', () => {
  function scout(ally = false, nick = false, threatened = false) {
    const hero = {
      ...rogue,
      id: 'hero',
      character: {
        ...rogue.character,
        ...(nick
          ? {
              choices: {
                ...rogue.character.choices,
                'rogue.weapon-mastery': ['dagger', 'shortbow'],
              },
            }
          : {}),
        equipment: ['shortsword', 'dagger', 'shortbow', 'club', 'arrows'].map((item) => ({
          item,
          ...(nick && item === 'dagger' ? { quantity: 2 } : {}),
        })),
      },
    };
    const adventure = arena();
    if (ally) (adventure['placements'] as { cell: number[] }[])[1]!.cell = [4, 2];
    if (threatened) (adventure['placements'] as { cell: number[] }[])[0]!.cell = [3, 3];
    const t = table(1, content({ creatures: [hero], adventure }));
    startFight(t);
    const payload = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
    const attack = (attackId: string, bonusAttack = false, sneak?: boolean, nonlethal = false) =>
      t.player('host', {
        type: 'CombatAttack',
        payload: { ...payload, attackId, targetId: 'rat-1', bonusAttack, sneak, nonlethal },
      });
    const close = () =>
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...payload, destination: { col: 3, row: 2 } },
        }),
      );
    const aim = () =>
      t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'aim' } });
    return { t, payload, attack, close, aim };
  }
  it('keeps Bonus Hide after the action and waits out a pending attack (#758)', () => {
    const { t, payload, attack } = scout();
    const preview = (seat = 'host') =>
      PlayerViewSchema.parse(t.session.projectFor(seat)).encounter!.turn?.hideChecks;
    const before = t.state;
    const request = combatSkillCheck(
      t.session.world,
      before,
      before.creatures['hero-1']!,
      'stealth',
    );
    expect(preview()).toEqual({ stealth: request });
    expect(preview('guest')).toBeUndefined();
    expect(t.state).toBe(before);
    t.ok(attack('shortbow'));
    expect(t.state.encounter!.roll).toBeTruthy();
    expect(preview()).toBeUndefined();
    rollPending(t, d20(1));
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    expect(t.state.encounter?.turn?.bonusUsed ?? false).toBe(false);
    expect(preview()).toEqual({ stealth: request });
    const hide = () =>
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'hide', bonus: true },
      });
    const observed = t.state;
    t.rejected(hide(), 'not-now');
    expect(t.state).toBe(observed);
    for (const targetId of ['rat-1', 'rat-2'])
      t.ok(
        t.player('host', {
          type: 'SetCombatCondition',
          payload: { turnId: payload.turnId, targetId, condition: 'blinded', active: true },
        }),
      );
    expect(preview()).toEqual({ stealth: request });
    t.ok(hide());
    expect(preview()).toBeUndefined();
    const check = t.state.transcript.at(-1)!.item;
    if (check.kind !== 'combat-action' || check.rollKind !== 'check')
      throw Error('Expected Bonus Hide');
    expect(check.dice?.modifierTotal).toBe(request.modifiers.reduce((n, m) => n + m.value, 0));
  });

  describe('Cunning Strike · Trip (#409)', () => {
    const hero = {
      ...rogueFive,
      id: 'hero',
      character: { ...rogueFive.character, equipment: [{ item: 'shortbow' }, { item: 'arrows' }] },
    };
    const bundle = content({
      creatures: [hero],
      rat: { ...RAT, combat: { ...(RAT['combat'] as object), hitPoints: 50, initiative: -10 } },
    });
    const archer = (seed = 1, scenario = bundle) => {
      const t = table(seed, scenario);
      startFight(t);
      const turnId = t.state.encounter!.turn!.turnId;
      const payload = { characterId: 'hero-1', turnId, attackId: 'shortbow', targetId: 'rat-1' };
      const trip = (sneak = true) =>
        t.player('host', {
          type: 'CombatAttack',
          payload: { ...payload, sneak, cunningTrip: true },
        });
      const aim = () =>
        t.ok(
          t.player('host', {
            type: 'CombatAction',
            payload: { characterId: 'hero-1', turnId, action: 'aim' },
          }),
        );
      const bow = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.attacks.find(
          (a) => a.attackId === 'shortbow',
        )!;
      return { t, trip, aim, bow };
    };
    const hit = (t: Table, value: number) =>
      rollPending(t, {
        method: 'manual',
        dice: [
          { sides: 20, value },
          { sides: 20, value },
        ],
      });
    const damage = (t: Table, count: number) =>
      rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 6 as const, value: 1 })),
      });
    function toxinBundle(kit = 'poisoners-kit', immune = false, dwarf = false) {
      const fighter = FIGHTER['character'] as Record<string, unknown>;
      const choices = Object.fromEntries(
        Object.entries(fighter['choices'] as Record<string, unknown>).filter(
          ([name]) => !name.startsWith('species.'),
        ),
      );
      return content({
        creatures: [
          ...(dwarf
            ? [
                {
                  ...FIGHTER,
                  size: 'medium',
                  speedFeet: 30,
                  character: { ...fighter, choices, species: 'dwarf' },
                },
              ]
            : []),
          {
            ...hero,
            character: {
              ...hero.character,
              equipment: [...hero.character.equipment, { item: kit }],
            },
          },
        ],
        rat: {
          ...RAT,
          combat: {
            ...(RAT['combat'] as object),
            hitPoints: 50,
            initiative: -10,
            ...(immune ? { damageDefenses: { immunities: ['piercing'] } } : {}),
          },
        },
      });
    }
    const poison = (
      t: Table,
      options: { cunningWithdraw?: true; cunningTrip?: true; sneak?: boolean } = {},
    ) =>
      t.player('host', {
        type: 'CombatAttack',
        payload: {
          characterId: 'hero-1',
          turnId: t.state.encounter!.turn!.turnId,
          attackId: 'shortbow',
          targetId: 'rat-1',
          cunningPoison: true,
          ...options,
        },
      });
    it('requires the kit and one eligible direct Sneak Attack for Poison (#524)', () => {
      const noKit = archer();
      noKit.aim();
      expect(noKit.bow().sneak?.poisonDc).toBeUndefined();
      noKit.t.rejected(poison(noKit.t), 'not-now');
      const { t, bow, aim } = archer(1, toxinBundle('toxin-pack'));
      t.rejected(poison(t), 'not-now');
      aim();
      expect(bow().sneak?.poisonDc).toBe(15);
      expect(t.session.projectFor('guest').encounter!.attacks.some((w) => w.sneak?.poisonDc)).toBe(
        false,
      );
      const before = t.state;
      t.rejected(poison(t, { cunningTrip: true }), 'not-now');
      t.rejected(poison(t, { cunningWithdraw: true }), 'not-now');
      t.rejected(poison(t, { sneak: false }), 'not-now');
      expect(t.state).toEqual(before);
      t.ok(poison(t));
      hit(t, 1);
      expect(t.state.encounter!.roll).toBeNull();
      expect(t.state.encounter!.effects?.some((e) => e.kind === 'poisoned')).toBeFalsy();
    });
    it.each([false, true])(
      'skips Poison on an ordinary attack or immunity (immune %s) (#524)',
      (immune) => {
        const { t, aim } = archer(1, toxinBundle('poisoners-kit', immune));
        aim();
        if (immune) t.ok(poison(t));
        else
          t.ok(
            t.player('host', {
              type: 'CombatAttack',
              payload: {
                characterId: 'hero-1',
                turnId: t.state.encounter!.turn!.turnId,
                attackId: 'shortbow',
                targetId: 'rat-1',
              },
            }),
          );
        hit(t, 16);
        const events = damage(t, immune ? 3 : 4).batches.flatMap((b) =>
          b.events.map((e) => e.event),
        );
        expect(
          events.some(
            (e) =>
              e.type === 'CombatActionTaken' &&
              e.payload.label.includes('Poison · Constitution save'),
          ),
        ).toBe(false);
        expect(t.state.encounter?.effects?.some((e) => e.kind === 'poisoned')).toBeFalsy();
      },
    );
    it('applies Dwarven Resilience on the first and repeat Poison save only (#557)', () => {
      const { t, aim } = archer(1, toxinBundle('poisoners-kit', false, true));
      aim();
      t.ok(poison(t));
      hit(t, 16);
      const world = t.session.world;
      const state = SessionStateSchema.parse(t.state);
      const target = state.creatures['hero-2']!;
      const request = savingThrowRequest(world, state, target, 'constitution', 0, 'cunning-poison');
      expect(request).toMatchObject({
        terms: [{ count: 2, sides: 20, keep: { which: 'highest' } }],
        edges: [{ effect: 'advantage', label: 'Dwarven Resilience', provenance: 'srd-5.2.1' }],
      });
      if (typeof request === 'string') throw Error(request);
      expect(savingThrowRequest(world, state, target, 'constitution')).toMatchObject({
        terms: [{ count: 1, sides: 20 }],
      });
      expect(
        savingThrowRequest(
          world,
          state,
          state.creatures['rat-1']!,
          'constitution',
          0,
          'cunning-poison',
        ),
      ).toMatchObject({ terms: [{ count: 1, sides: 20 }] });
      // Aim the committed damage at the Dwarf in a copy of the encounter.
      // This exercises the resolver without enabling attacks on party members.
      state.encounter!.roll!.targetId = target.entityId;
      const expected: ReturnType<typeof nextTurnEvents> = [];
      virtualDice(state, request, expected);
      const resolved = resolveCombatRoll(
        world,
        state,
        {
          method: 'manual',
          dice: Array.from({ length: 3 }, () => ({ sides: 6 as const, value: 1 })),
        },
        'player',
        0,
      );
      if (!Array.isArray(resolved)) throw Error(resolved.problem);
      expect(resolved.filter((e) => e.type === 'RngAdvanced')).toEqual(expected);
      const fight = state.encounter!;
      fight.turn!.creatureId = target.entityId;
      fight.roll = null;
      fight.effects = [
        {
          kind: 'poisoned',
          source: 'cunning-poison',
          round: fight.round,
          creatureId: 'hero-1',
          targetId: target.entityId,
          dc: 15,
          duration: 10,
        },
      ];
      expect(nextTurnEvents(world, state).filter((e) => e.type === 'RngAdvanced')).toEqual(
        expected,
      );
    });
    it('binds Poison to damage through restore and replay, then repeats a failed save each turn (#524)', () => {
      const scenario = toxinBundle(),
        outcomes = new Set<boolean>();
      for (let seed = 1; seed <= 24 && outcomes.size < 2; seed++) {
        const { t, aim } = archer(seed, scenario);
        aim();
        t.ok(poison(t));
        expect(t.state.encounter!.roll).toMatchObject({ poisonDc: 15, sneakDice: 2 });
        hit(t, 20);
        const roll = t.state.encounter!.roll!;
        expect(roll.poisonDc).toBe(15);
        expect(roll.request.terms).toEqual([
          { sides: 6, count: 2 },
          { sides: 6, count: 4 },
        ]);
        const back = restoreSession(
          JSON.parse(JSON.stringify(createSaveFile(t.session))),
          scenario,
        );
        if (!back.ok) throw Error(back.problems.join(', '));
        const result = damage(t, 6);
        for (const batch of result.batches) back.session.replay(batch);
        expect(back.session.getState()).toEqual(t.state);
        const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
        const dealt = events.findIndex((e) => e.type === 'DamageDealt');
        const idx = events.findIndex(
          (e) =>
            e.type === 'CombatActionTaken' &&
            e.payload.label.includes('Poison · Constitution save'),
        );
        expect(dealt).toBeGreaterThanOrEqual(0);
        expect(idx).toBeGreaterThan(dealt);
        const action = events[idx]!;
        if (action.type !== 'CombatActionTaken') throw Error('Missing save');
        const failed = action.payload.label.includes('vs DC 15 fails');
        outcomes.add(failed);
        const effect = t.state.encounter?.effects?.find((e) => e.source === 'cunning-poison');
        expect(!!effect).toBe(failed);
        if (!failed) continue;
        expect(effect).toMatchObject({
          kind: 'poisoned',
          creatureId: 'hero-1',
          targetId: 'rat-1',
          dc: 15,
          duration: 10,
        });
        const state = SessionStateSchema.parse(t.state),
          fight = state.encounter!;
        expect(effectsAtTurn(fight, 'hero-1', fight.round + 9)).toContainEqual(effect);
        expect(effectsAtTurn(fight, 'hero-1', fight.round + 10)).not.toContainEqual(effect);
        fight.turn!.creatureId = 'rat-1';
        fight.effects!.push({
          kind: 'poisoned',
          creatureId: 'hero-1',
          targetId: 'rat-1',
          round: fight.round,
        });
        const refreshed = applyPending(state, [
          { type: 'CombatActionTaken', payload: action.payload, audience: { kind: 'party' } },
        ]);
        expect(refreshed.encounter!.effects!.filter((e) => e.kind === 'poisoned')).toHaveLength(2);
        for (const dc of [99, -1]) {
          const current = SessionStateSchema.parse(refreshed);
          current.encounter!.effects!.find((e) => e.source === 'cunning-poison')!.dc = dc;
          const end = nextTurnEvents(t.session.world, current);
          expect(
            end.filter(
              (e) =>
                e.type === 'CombatActionTaken' && e.payload.label.includes('constitution save'),
            ),
          ).toHaveLength(1);
          const remaining = applyPending(current, end).encounter!.effects!.filter(
            (e) => e.kind === 'poisoned',
          );
          expect(remaining.some((e) => !e.source)).toBe(true);
          expect(remaining.some((e) => e.source === 'cunning-poison')).toBe(dc === 99);
        }
      }
      expect(outcomes.size).toBe(2);
    });
    function withdrawFight(immune = false) {
      const adventure = arena();
      const places = adventure.placements as { cell: number[] }[];
      places[0]!.cell = [4, 2];
      places[1]!.cell = [3, 1];
      (adventure.locations as { map: Record<string, unknown> }[])[0]!.map.difficultTerrain = [
        [2, 1],
        [2, 2],
        [2, 3],
      ];
      const duelist = {
        ...hero,
        character: { ...hero.character, equipment: [{ item: 'shortsword' }] },
      };
      const setup = content({
        adventure,
        creatures: [duelist],
        rat: {
          ...RAT,
          combat: {
            ...(RAT['combat'] as object),
            hitPoints: 50,
            initiative: -10,
            ...(immune ? { damageDefenses: { immunities: ['piercing'] } } : {}),
          },
        },
      });
      const t = table(1, setup);
      startFight(t);
      const turn = { characterId: 'hero-1', turnId: t.state.encounter!.turn!.turnId };
      const choose = (alsoTrip = false, sneak = true) =>
        t.player('host', {
          type: 'CombatAttack',
          payload: {
            ...turn,
            attackId: 'shortsword',
            targetId: 'rat-1',
            sneak,
            cunningWithdraw: true,
            ...(alsoTrip ? { cunningTrip: true as const } : {}),
          },
        });
      const move = (withdrawId: number, col = 2, who = 'host') =>
        t.player(who, {
          type: 'CombatAction',
          payload: { ...turn, action: 'withdraw', withdrawId, destination: { col, row: 2 } },
        });
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      return { setup, t, turn, choose, move, view };
    }
    it.each([18, 20])(
      'locks Withdraw for one Sneak Attack, damage roll and protected move on %i (#484)',
      (face) => {
        const { setup, t, choose, move, view } = withdrawFight();
        expect(view().attacks.find((a) => a.attackId === 'shortsword')!.sneak).toMatchObject({
          dice: 3,
          withdrawFeet: 15,
        });
        t.rejected(choose(true), 'not-now');
        t.rejected(choose(false, false), 'not-now');
        t.rejected(move(10), 'not-now');
        t.ok(choose());
        expect(t.state.encounter!.roll).toMatchObject({ sneakDice: 2, cunningWithdraw: true });
        rollPending(t, d20(face));
        expect(view().turn!.withdraw).toBeUndefined();
        const pending = restoreSession(
          JSON.parse(JSON.stringify(createSaveFile(t.session))),
          setup,
        );
        if (!pending.ok) throw Error(pending.problems.join(', '));
        const result = damage(t, face === 20 ? 6 : 3);
        for (const batch of result.batches) pending.session.replay(batch);
        expect(pending.session.getState()).toEqual(t.state);
        const offer = view().turn!.withdraw!;
        expect(offer.feet).toBe(15);
        expect(t.session.projectFor('guest').encounter!.turn!.withdraw).toBeUndefined();
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), setup);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        expect(saved.session.projectFor('host').encounter!.turn!.withdraw).toEqual(offer);
        t.rejected(move(offer.id + 1), 'not-now');
        t.rejected(move(offer.id, 2, 'guest'), 'not-authorized');
        t.rejected(move(offer.id, 1), 'out-of-bounds');
        const before = t.state;
        t.ok(move(offer.id));
        const events = t.session
          .getEventLog()
          .filter(({ event }) => event.seq > before.lastSeq)
          .map((e) => e.event);
        expect(events.find((e) => e.type === 'CreatureMoved')?.payload).toMatchObject({
          withdrawMove: true,
          distanceFeet: 15,
        });
        expect(events.some((e) => e.type === 'AttackRolled')).toBe(false);
        expect(events.reduce(applyEvent, before)).toEqual(t.state);
        expect(view().turn!.movementLeftFeet).toBe(30);
        expect(view().turn!.bonusUsed).toBeFalsy();
        expect(view().turn!.withdraw).toBeUndefined();
        t.rejected(move(offer.id, 3), 'not-now');
      },
    );
    it('cannot Withdraw after aiming, missing, immunity or taking another action (#484)', () => {
      const aim = withdrawFight();
      aim.t.ok(
        aim.t.player('host', { type: 'CombatAction', payload: { ...aim.turn, action: 'aim' } }),
      );
      expect(
        aim.view().attacks.find((a) => a.attackId === 'shortsword')?.sneak?.withdrawFeet,
      ).toBeUndefined();
      aim.t.rejected(aim.choose(), 'not-now');
      for (const mode of ['miss', 'immune', 'next']) {
        const { t, view, turn, choose, move } = withdrawFight(mode === 'immune');
        t.ok(choose());
        rollPending(t, d20(mode === 'miss' ? 1 : 18));
        if (mode !== 'miss') damage(t, 3);
        if (mode === 'next') {
          const id = view().turn!.withdraw!.id;
          t.ok(
            t.player('host', {
              type: 'CombatAction',
              payload: { ...turn, action: 'disengage', bonus: true },
            }),
          );
          t.rejected(move(id), 'not-now');
        }
        expect(view().turn!.withdraw).toBeUndefined();
      }
      const low = scout(true);
      low.t.rejected(
        low.t.player('host', {
          type: 'CombatAttack',
          payload: {
            ...low.payload,
            attackId: 'shortbow',
            targetId: 'rat-1',
            cunningWithdraw: true,
          },
        }),
        'not-now',
      );
    });

    it('requires an eligible Sneak Attack and the grant before reserving any dice', () => {
      const { t, aim, trip, bow } = archer();
      expect(bow().sneak).toBeUndefined();
      t.rejected(trip(), 'not-now');
      aim();
      const sneak = bow().sneak;
      expect(sneak).toMatchObject({ dice: 3, trip: { dc: 15 } });
      expect(sneak?.trip?.targets).toContain('rat-1');
      const before = t.state;
      t.rejected(trip(false), 'not-now');
      expect(t.state).toEqual(before);
      t.ok(trip());
      hit(t, 1);
      expect(t.state.encounter!.roll).toBeNull();
      expect(t.state.encounter!.turn?.sneakUsed ?? []).not.toContain('hero-1');
      expect(t.state.encounter!.effects?.some((e) => e.kind === 'prone')).not.toBe(true);
      const low = scout();
      low.t.ok(low.aim());
      low.t.rejected(
        low.t.player('host', {
          type: 'CombatAttack',
          payload: { ...low.payload, attackId: 'shortbow', targetId: 'rat-1', cunningTrip: true },
        }),
        'not-now',
      );
      low.t.ok(low.attack('shortbow'));
      expect(low.t.state.encounter!.roll!.sneakDice).toBe(2);
    });
    it.each(['large', 'huge'] as const)(
      'keeps the size limit and skips the save for a downed %s target',
      (size) => {
        const adventure = arena();
        (adventure.placements as unknown[]).pop();
        (adventure.encounters as { foes: string[] }[])[0]!.foes = ['rat-1'];
        const { t, bow, aim, trip } = archer(
          1,
          content({
            adventure,
            creatures: [hero],
            rat: {
              ...RAT,
              size,
              combat: { ...(RAT['combat'] as object), hitPoints: 1, initiative: -10 },
            },
          }),
        );
        aim();
        expect(bow().sneak?.targets).toContain('rat-1');
        if (size === 'huge') {
          expect(bow().sneak?.trip).toBeUndefined();
          t.rejected(trip(), 'not-now');
          return;
        }
        expect(bow().sneak?.trip?.targets).toEqual(['rat-1']);
        t.ok(trip());
        hit(t, 16);
        const events = damage(t, 3).batches.flatMap((b) => b.events.map((e) => e.event));
        expect(events.some((e) => e.type === 'DamageDealt' && e.payload.down)).toBe(true);
        expect(
          events.some(
            (e) =>
              e.type === 'CombatActionTaken' && e.payload.label.includes('Trip · Dexterity save'),
          ),
        ).toBe(false);
      },
    );
    it('trades one die before critical doubling and restores the same save after damage', () => {
      const { t, aim, trip } = archer();
      aim();
      t.ok(trip());
      expect(t.state.encounter!.roll).toMatchObject({ tripDc: 15, sneakDice: 2 });
      hit(t, 20);
      const roll = t.state.encounter!.roll!;
      expect(roll.tripDc).toBe(15);
      expect(roll.request.terms).toEqual([
        { sides: 6, count: 2 },
        { sides: 6, count: 4 },
      ]);
      expect(t.state.encounter!.turn?.sneakUsed).toEqual(['hero-1']);
      expect(t.state.encounter!.effects?.some((e) => e.kind === 'prone')).not.toBe(true);
      const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!back.ok) throw Error(back.problems.join(', '));
      const result = damage(t, 6);
      for (const batch of result.batches) back.session.replay(batch);
      expect(back.session.getState()).toEqual(t.state);
      const events = result.batches.flatMap((b) => b.events.map((e) => e.event));
      const first = events.findIndex((e) => e.type === 'DamageDealt');
      expect(first).toBeGreaterThanOrEqual(0);
      expect(
        events.findIndex(
          (e) =>
            e.type === 'CombatActionTaken' && e.payload.label.includes('Trip · Dexterity save'),
        ),
      ).toBeGreaterThan(first);
    });
    it('knocks the target Prone only after a failed Dexterity save', () => {
      const outcomes = new Set<boolean>();
      for (let seed = 1; seed <= 24 && outcomes.size < 2; seed++) {
        const { t, aim, trip } = archer(seed);
        aim();
        t.ok(trip());
        hit(t, 16);
        expect(t.state.encounter!.roll!.request.terms).toEqual([
          { sides: 6, count: 1 },
          { sides: 6, count: 2 },
        ]);
        const events = damage(t, 3).batches.flatMap((b) => b.events.map((e) => e.event));
        const labels = events.flatMap((e) =>
          e.type === 'CombatActionTaken' && e.payload.label.includes('Trip · Dexterity save')
            ? [e.payload.label]
            : [],
        );
        expect(labels).toHaveLength(1);
        expect(
          events.some(
            (e) =>
              e.type === 'CombatActionTaken' &&
              e.payload.label === labels[0] &&
              e.payload.roll?.dice.rawDice[0]?.sides === 20,
          ),
        ).toBe(true);
        const failed = labels[0]!.includes('vs DC 15 fails');
        expect(
          !!t.state.encounter!.effects?.some((e) => e.kind === 'prone' && e.targetId === 'rat-1'),
        ).toBe(failed);
        outcomes.add(failed);
      }
      expect(outcomes.size).toBe(2);
    });
  });
  it('allows aiming at a distant foe even when a different enemy cancels the ranged Advantage', () => {
    const { t, attack, aim } = scout(false, false, true);
    const bow = () =>
      t.session.projectFor('host').encounter!.attacks.find((a) => a.attackId === 'shortbow')!;
    expect(bow().afterAim).toBeUndefined();
    t.ok(aim());
    expect(bow().sneak).toBeUndefined();
    t.ok(attack('shortbow'));
    expect(t.state.encounter?.roll?.request.terms).toEqual([{ sides: 20, count: 1 }]);
    expect(t.state.encounter?.roll?.sneakDice).toBeFalsy();
  });
  it('refuses a Savage Attacker declaration without the feat, leaving the attack available', () => {
    const { t, payload, attack } = scout();
    expect(t.session.projectFor('host').encounter!.attacks.some((a) => a.savageAttacker)).toBe(
      false,
    );
    const before = t.state;
    t.rejected(
      t.player('host', {
        type: 'CombatAttack',
        payload: { ...payload, attackId: 'shortbow', targetId: 'rat-1', savageAttacker: true },
      }),
      'not-now',
    );
    expect(t.state).toEqual(before);
    t.ok(attack('shortbow'));
  });
  it('does not let Steady Aim become a free drop with zero Speed (#579)', () => {
    const { t, aim, payload } = scout();
    t.ok(aim());
    const before = t.state;
    t.rejected(
      t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'drop-prone' } }),
      'not-now',
    );
    expect(t.state).toEqual(before);
  });
  it('previews and locks Steady Aim, checks eligibility before rolling and doubles all dice on a critical', () => {
    const { t, attack, aim, payload } = scout();
    const bow = () =>
      PlayerViewSchema.parse(t.session.projectFor('host')).encounter!.attacks.find(
        (a) => a.attackId === 'shortbow',
      )!;
    expect(bow().sneak).toBeUndefined();
    expect(bow().afterAim).toContain('rat-1');
    t.rejected(attack('shortbow', false, true), 'not-now');
    t.ok(aim());
    expect(bow().sneak?.dice).toBe(2);
    expect(t.state.encounter?.turn).toMatchObject({
      bonusUsed: true,
      actionUsed: false,
      movementLeftFeet: 0,
    });
    t.rejected(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 2, row: 2 } },
      }),
      'out-of-bounds',
    );
    t.ok(attack('shortbow'));
    expect(t.state.encounter?.roll?.sneakDice).toBe(2);
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 20, value: 20 },
        { sides: 20, value: 5 },
      ],
    });
    expect(t.state.encounter?.roll?.request.terms).toEqual([
      { count: 2, sides: 6 },
      { count: 4, sides: 6 },
    ]);
    rollPending(t, {
      method: 'manual',
      dice: Array.from({ length: 6 }, () => ({ sides: 6, value: 2 })),
    });
    expect(t.state.encounter?.turn?.sneakUsed).toEqual(['hero-1']);
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(7);
  });
  it('a close ally enables finesse, never a club or a disadvantaged bow. A miss preserves the dice for a Light bonus attack', () => {
    const { t, attack, close, aim } = scout(true);
    close();
    t.rejected(aim(), 'not-now');
    t.rejected(attack('club', false, true), 'not-now');
    t.rejected(attack('shortbow', false, true), 'not-now');
    t.rejected(attack('dagger', true), 'not-now');
    t.ok(attack('shortsword'));
    expect(t.state.encounter?.roll?.sneakDice).toBe(2);
    rollPending(t, d20(1));
    t.rejected(attack('shortsword', true), 'not-now');
    t.ok(attack('dagger', true, true));
    rollPending(t, d20(18));
    expect(t.state.encounter?.roll?.request).toMatchObject({
      terms: [
        { count: 1, sides: 4 },
        { count: 2, sides: 6 },
      ],
      modifiers: [],
    });
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 4, value: 1 },
        { sides: 6, value: 1 },
        { sides: 6, value: 1 },
      ],
    });
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(3);
    expect(t.state.encounter?.turn).toMatchObject({
      actionUsed: true,
      bonusUsed: true,
      sneakUsed: ['hero-1'],
    });
  });
  it('uses Nick once, with a distinct second dagger, even after spending the bonus action', () => {
    const { t, attack, close, payload } = scout(false, true);
    close();
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'disengage', bonus: true },
      }),
    );
    t.ok(attack('dagger'));
    rollPending(t, d20(1));
    expect(
      t.session.projectFor('host').encounter?.attacks.find((a) => a.attackId === 'dagger'),
    ).toMatchObject({ nick: true, offhand: true });
    t.ok(attack('dagger', true));
    rollPending(t, d20(1));
    t.rejected(attack('dagger', true), 'not-now');
  });
  it('does not spend Sneak Attack twice on a turn', () => {
    const { t, attack, close } = scout(true);
    close();
    t.ok(attack('dagger'));
    rollPending(t, d20(18));
    rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 4, value: 1 },
        { sides: 6, value: 1 },
        { sides: 6, value: 1 },
      ],
    });
    t.rejected(attack('shortsword', true, true), 'not-now');
    t.ok(attack('shortsword', true));
    expect(t.state.encounter?.roll?.sneakDice).toBeUndefined();
  });
  it('can knock out instead of killing with a melee attack', () => {
    const { t, attack, close } = scout();
    close();
    t.rejected(attack('shortbow', false, false, true), 'not-now');
    t.ok(attack('shortsword', false, false, true));
    rollPending(t, d20(18));
    rollPending(t, { method: 'manual', dice: [{ sides: 6, value: 6 }] });
    expect(t.state.creatures['rat-1']?.effects).toContain('knocked-out');
    expect(t.state.creatures['rat-1']?.expended?.hitPointsLost).toBe(6);
    expect(
      t.session.projectFor('host').encounter!.combatants.find((c) => c.creatureId === 'rat-1')
        ?.status,
    ).toBe('down');
  });
  it('clears the readied weapon and trigger immediately on paralysis (#764)', () => {
    const { t, payload } = scout();
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready', detail: 'shortbow' },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'SetCombatCondition',
        payload: {
          targetId: payload.characterId,
          turnId: payload.turnId,
          condition: 'paralyzed',
          active: true,
        },
      }),
    );
    const fight = t.session.projectFor('host').encounter!;
    expect(fight.turn?.ready).toBeFalsy();
    const conditions = fight.combatants.find(
      (c) => c.creatureId === payload.characterId,
    )!.conditions!;
    expect(conditions).toContain('paralyzed');
    expect(conditions.some((label) => label.startsWith('Ready ·'))).toBe(false);
  });

  it.each(['ready', 'ready-counter'] as const)(
    'keeps the committed %s trigger with the controller through replay and expiry (#764)',
    (action) => {
      const { t, payload } = scout();
      const before = t.state;
      const result = t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { ...payload, action, detail: 'shortbow' },
        }),
      );
      const label =
        'Ready · ' +
        findAttack(t.session.world, before.creatures['hero-1']!, 'shortbow', before)!.name +
        (action === 'ready' ? ' · when a foe enters visible reach' : ' · after a foe attacks you');
      const conditions = (state: typeof before, seat = 'host') =>
        encounterView(t.session.world, state, seat).combatants.find(
          (c) => c.creatureId === 'hero-1',
        )!.conditions;
      expect(conditions(t.state)).toContain(label);
      expect(conditions(t.state, 'guest')).toContain('ready');
      expect(conditions(t.state, 'guest')).not.toContain(label);
      const replay = createGameSession(t.session.world, before);
      for (const batch of result.batches) replay.replay(batch);
      expect(conditions(replay.getState())).toContain(label);
      const other = SessionStateSchema.parse(t.state);
      const encounter = other.encounter!;
      encounter.turn!.creatureId = 'hero-2';
      // A later grapple can temporarily occupy the weapon hand. It
      // doesn’t rewrite the earlier declaration or guarantee a trigger.
      encounter.effects!.push({
        kind: 'grapple',
        creatureId: 'hero-1',
        targetId: 'rat-1',
        round: encounter.round,
      });
      expect(conditions(other)).toContain(label);
      encounter.effects = effectsAtTurn(encounter, 'hero-1', encounter.round + 1);
      expect(conditions(other)).not.toContain(label);
      t.ok(
        t.player('host', { type: 'CombatAction', payload: { ...payload, action: 'cancel-ready' } }),
      );
      expect(conditions(t.state)).not.toContain(label);
      expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    },
  );

  it('spends ammunition when the readied shot fires, never when it is readied', () => {
    const { t, payload, close } = scout();
    close();
    const left = () =>
      ammunitionFor(t.session.world, t.state.creatures['hero-1']!, 'shortbow')!.left;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready-counter', detail: 'shortbow' },
      }),
    );
    expect(left()).toBe(20);
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 2, row: 2 } },
      }),
    );
    expect(left()).toBe(19);
    const reactor = t.session
      .projectFor('host')
      .encounter?.combatants.find((c) => c.creatureId === 'hero-1');
    expect(reactor?.reactionSpent).toBe(true);
    expect(reactor?.conditions?.some((c) => c.startsWith('Ready ·'))).toBeFalsy();
  });
  it('counters a provoking attack at the old square before moving, only once', () => {
    const { t, payload, close } = scout();
    close();
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready-counter', detail: 'shortsword' },
      }),
    );
    const result = t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { ...payload, destination: { col: 2, row: 2 } },
      }),
    );
    const attacks = result.batches.flatMap((batch) =>
      batch.events.flatMap(({ event: e }) => (e.type === 'AttackRolled' ? [e.payload] : [])),
    );
    expect(attacks.filter((a) => a.attackerId === 'hero-1')).toHaveLength(1);
    expect(attacks[1]).toMatchObject({
      attackerId: 'hero-1',
      targetId: attacks[0]!.attackerId,
      reaction: true,
    });
    const types = t.eventTypes(result);
    expect(types.lastIndexOf('AttackRolled')).toBeLessThan(types.indexOf('CreatureMoved'));
    expect(t.state.encounter?.effects?.some((e) => e.kind === 'ready')).toBe(false);
  });
  it('waits for the enemy attack before a readied counterattack and spends only one reaction', () => {
    const { t, payload, close } = scout();
    close();
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready-counter', detail: 'shortsword' },
      }),
    );
    t.ok(t.player('host', { type: 'EndTurn', payload }));
    const rolls = t.session
      .getEventLog()
      .flatMap(({ event }) => (event.type === 'AttackRolled' ? [event.payload] : []));
    const reactions = rolls.filter((r) => r.attackerId === 'hero-1' && r.reaction);
    expect(reactions).toHaveLength(1);
    expect(rolls[rolls.indexOf(reactions[0]!) - 1]).toMatchObject({
      attackerId: reactions[0]!.targetId,
      targetId: 'hero-1',
    });
  });
  it('resolves a readied melee weapon only on approach and consumes the reaction', () => {
    const { t, payload } = scout();
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: { ...payload, action: 'ready', detail: 'shortsword' },
      }),
    );
    t.ok(t.player('host', { type: 'EndTurn', payload }));
    expect(
      t.session
        .getEventLog()
        .some(
          ({ event: e }) =>
            e.type === 'AttackRolled' && e.payload.reaction && e.payload.attackerId === 'hero-1',
        ),
    ).toBe(true);
    expect(t.state.encounter?.roll ?? null).toBeNull();
  });
  it.each(['grapple', 'trip', 'shove'] as const)(
    'checks reach and spends an action on %s even on a save',
    (action) => {
      const { t, payload, close } = scout();
      const act = () =>
        t.player('host', {
          type: 'CombatAction',
          payload: { ...payload, action, targetId: 'rat-1' },
        });
      t.rejected(act(), 'unreachable');
      close();
      t.ok(act());
      expect(
        t.state.transcript.some(
          ({ item }) =>
            item.kind === 'combat-action' &&
            item.rollKind === 'save' &&
            item.dice?.rawDice[0]?.sides === 20,
        ),
      ).toBe(true);
      expect(t.state.encounter?.turn?.actionUsed).toBe(true);
      expect(
        t.session
          .getEventLog()
          .some(
            ({ event: e }) => e.type === 'CombatActionTaken' && e.payload.label.includes('vs DC'),
          ),
      ).toBe(true);
    },
  );
});

describe('turn-bound rulings and grapples (#148)', () => {
  it.each(['search', 'study', 'influence', 'utilize'] as const)(
    'validates %s before reserving the turn and pays only for a ruling',
    (action) => {
      const bundle = content({ adventure: LEVER_ADVENTURE() });
      const t = table(1, bundle);
      startFight(t);
      const turn = t.state.encounter!.turn!;
      const targetId =
        action === 'influence' ? 'rat-1' : action === 'utilize' ? 'lever' : undefined;
      const use = (turnId: number, target = targetId) =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            turnId,
            characterId: 'hero-1',
            action,
            detail: 'Look for a way out',
            targetId: target,
          },
        });
      t.rejected(use(turn.turnId - 1), 'not-your-turn');
      t.rejected(use(turn.turnId, 'missing'), 'unknown-target');
      expect(t.state.attention).toBeNull();
      t.ok(use(turn.turnId));
      expect(t.session.projectFor('host').encounter?.turn?.hideChecks).toBeUndefined();
      const a = t.state.attention!.adjudicationId;
      expect(t.record(a).combatChoice).toBe(action);
      t.rejected(use(turn.turnId), 'not-now');
      t.ok(t.player('host', { type: 'CancelIntent', payload: { adjudicationId: a } }));
      expect(t.state.attention).not.toBeNull();
      expect(t.session.projectFor('host').encounter?.turn?.hideChecks).toBeUndefined();
      expect(t.state.encounter?.turn?.actionUsed).toBe(false);
      t.narrateAndComplete(a);
      expect(t.state.attention).toBeNull();
      expect(t.session.projectFor('host').encounter?.turn?.hideChecks?.stealth).toBeDefined();
      t.ok(use(turn.turnId));
      const ref = t.start(t.state.attention!.adjudicationId, 'adjudication');
      t.rejected(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            purpose: 'operate',
            consequences: [{ category: 'environment', objectId: 'wrong', state: 'open' }],
          },
        }),
        'out-of-bounds',
      );
      t.ok(
        t.gm({ type: 'ResolveWithoutRoll', payload: { ref, purpose: 'other', consequences: [] } }),
      );
      expect(t.state.encounter?.turn?.actionUsed).toBe(true);
      expect(everythingSent(t, bundle)).not.toContain('pit-rats');
    },
  );
  it.each(['check', 'direct', 'committed'] as const)(
    'invalidates a stopped fight before applying a %s ruling',
    (mode) => {
      const t = table();
      startFight(t);
      const turn = t.state.encounter!.turn!;
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            turnId: turn.turnId,
            characterId: 'hero-1',
            action: 'study',
            detail: 'Recall their habits',
          },
        }),
      );
      const id = t.state.attention!.adjudicationId;
      const check = {
        interpretation: 'committed' as const,
        ability: 'intelligence' as const,
        skill: 'nature' as const,
        dc: 10,
        successText: 'Recall',
        failureText: 'Nothing',
        permitted: [],
        outcomes: { success: [], failure: [] },
      };
      const ref = mode === 'committed' ? undefined : t.start(id, 'adjudication');
      if (mode === 'committed') t.ok(t.commit(id, check));
      t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
      const result = t.ok(
        mode === 'committed'
          ? t.roll('host', id)
          : mode === 'check'
            ? t.gm({ type: 'CommitCheck', payload: { ref: ref!, check } })
            : t.gm({
                type: 'ResolveWithoutRoll',
                payload: { ref: ref!, purpose: 'other', consequences: [] },
              }),
      );
      expect(t.record(id).status).toBe('stale');
      expect(t.eventTypes(result)).not.toContain('CombatActionTaken');
      expect(t.state.encounter).toBeNull();
    },
  );
  it('commits Study once and cannot cancel after seeing the check', () => {
    const t = table();
    startFight(t);
    const turn = t.state.encounter!.turn!;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: turn.turnId,
          characterId: 'hero-1',
          action: 'study',
          detail: 'Recall their habits',
        },
      }),
    );
    const id = t.state.attention!.adjudicationId;
    t.ok(
      t.commit(id, {
        ability: 'intelligence',
        skill: 'nature',
        permitted: [],
        outcomes: { success: [], failure: [] },
      }),
    );
    t.rejected(
      t.player('host', { type: 'CancelIntent', payload: { adjudicationId: id } }),
      'not-now',
    );
    expect(t.state.encounter?.turn?.actionUsed).toBe(true);
    t.ok(t.roll('host', id));
    expect(
      t.session
        .getEventLog()
        .filter((r) => r.event.type === 'CombatActionTaken' && r.event.payload.cost === 'action'),
    ).toHaveLength(1);
  });
  it.each([1, 100])(
    'resolves a grapple escape against the actual DC %i, restoring speed only on success',
    (dc) => {
      const t = table();
      startFight(t);
      const state = SessionStateSchema.parse({
        ...t.state,
        encounter: {
          ...t.state.encounter,
          turn: { ...t.state.encounter!.turn, movementLeftFeet: 0 },
          effects: [{ kind: 'grapple', dc, round: 1, creatureId: 'rat-1', targetId: 'hero-1' }],
        },
      });
      const result = combatAction.handle(
        { state, world: t.session.world, issuer: playerIssuer('host'), at: t.now },
        {
          id: 'escape',
          type: 'CombatAction',
          payload: {
            action: 'escape',
            detail: 'acrobatics',
            characterId: 'hero-1',
            turnId: state.encounter!.turn!.turnId,
          },
        },
      );
      if (!result.ok) throw Error(result.rejection.message);
      const next = applyPending(state, result.events);
      expect(next.encounter?.turn?.actionUsed).toBe(true);
      expect(next.encounter?.turn?.movementLeftFeet).toBe(dc === 1 ? 30 : 0);
      const check = next.transcript.at(-1)!.item;
      if (check.kind !== 'combat-action') throw Error('Expected escape');
      expect(check.rollKind).toBe('check');
      expect(check.dice?.rawDice.map((d) => d.sides)).toEqual([20]);
      expect(check.label).toContain('Acrobatics ' + check.dice!.total + ' vs DC ' + dc);
      expect(next.encounter?.effects?.length).toBe(dc === 1 ? 0 : 1);
    },
  );
  it('lets a retreating foe attempt escape without also disengaging, attacking or fleeing', () => {
    const t = table();
    startFight(t);
    const state = SessionStateSchema.parse({
      ...t.state,
      creatures: {
        ...t.state.creatures,
        'rat-2': { ...t.state.creatures['rat-2'], effects: ['knocked-out'] },
      },
      encounter: {
        ...t.state.encounter,
        turn: { ...t.state.encounter!.turn, creatureId: 'rat-1', movementLeftFeet: 0 },
        effects: [{ kind: 'grapple', round: 1, creatureId: 'hero-1', targetId: 'rat-1', dc: 1 }],
      },
    });
    const events = continueCombat(t.session.world, state, t.now);
    expect(
      events.some(
        (e) =>
          e.type === 'CombatActionTaken' &&
          e.payload.label.includes('escaped') &&
          e.payload.roll?.kind === 'check' &&
          e.payload.roll.dice.initiatedBy === 'system',
      ),
    ).toBe(true);
    expect(events.map((e) => e.type)).not.toContain('CombatantFled');
    expect(events.map((e) => e.type)).not.toContain('AttackRolled');
  });
  it.each([true, false])(
    'applies Grappler only to the held foe and separates terrain, crawling and dragging costs (trained %s)',
    (trained) => {
      const base = (FIGHTER as { character: { choices: object } }).character;
      const hero = {
        ...FIGHTER,
        id: 'hero',
        character: {
          ...base,
          classes: [{ class: 'fighter', level: 5 }],
          choices: {
            ...base.choices,
            'fighter.weapon-mastery-4': ['dagger'],
            'fighter.subclass': 'champion',
            'fighter.feat-4': trained ? 'grappler' : 'ability-score-improvement',
            'fighter.feat-4.increase': { strength: trained ? 1 : 2 },
          },
        },
      };
      const adventure = arena();
      (adventure['placements'] as { cell: number[] }[])[2]!.cell = [2, 1];
      (adventure['locations'] as { map: Record<string, unknown> }[])[0]!.map.difficultTerrain = [
        [2, 2],
      ];
      const bundle = content({ adventure, creatures: [hero], rat: { ...RAT, size: 'medium' } });
      for (let seed = 1; seed <= 30; seed++) {
        const t = table(seed, bundle);
        startFight(t);
        const id = 'hero-1',
          targetId = 'rat-1';
        const baseTurn = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
        const start = t.state.encounter!.turn!.movementLeftFeet;
        const turn = (who = 'host') =>
          PlayerViewSchema.parse(t.session.projectFor(who)).encounter!.turn!;
        t.ok(
          t.player('host', {
            type: 'CombatAction',
            payload: { ...baseTurn, action: 'grapple', targetId },
          }),
        );
        if (!t.state.encounter?.effects?.some((e) => e.kind === 'grapple')) continue;
        const hasEdge = (attacker: string, target: string) => {
          const actor = t.state.creatures[attacker]!;
          return attackEdges(
            t.session.world,
            t.state,
            actor,
            t.state.creatures[target]!,
            findAttack(t.session.world, actor, 'longsword')!,
          ).some((e) => e.label === 'Grappler');
        };
        expect(hasEdge(id, targetId)).toBe(trained);
        expect(hasEdge(id, 'rat-2')).toBe(false);
        expect(hasEdge('hero-2', targetId)).toBe(false);
        expect(turn().movementCostFactor).toBe(trained ? 1 : 2);
        expect(turn('guest').movementCostFactor).toBeUndefined();
        const prone: SessionState = {
          ...t.state,
          encounter: {
            ...t.state.encounter,
            effects: [
              ...(t.state.encounter.effects ?? []),
              { kind: 'prone', creatureId: id, targetId: id, round: 1 },
            ],
          },
        };
        expect(movementCostFactor(t.session.world, prone, id)).toBe(trained ? 2 : 3);
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const move = t.ok(
          t.player('host', {
            type: 'MoveCharacter',
            payload: { ...baseTurn, destination: { col: 2, row: 2 } },
          }),
        );
        for (const batch of move.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        expect(turn().movementLeftFeet).toBe(start - (trained ? 10 : 15));
        t.ok(
          t.player('host', {
            type: 'CombatAttack',
            payload: { ...baseTurn, targetId, attackId: 'longsword' },
          }),
        );
        expect(t.state.encounter?.roll?.request.terms[0]!.count).toBe(trained ? 2 : 1);
        rollPending(t, {
          method: 'manual',
          dice: Array.from({ length: trained ? 2 : 1 }, () => ({ sides: 20 as const, value: 1 })),
        });
        t.ok(
          t.player('host', { type: 'CombatAction', payload: { ...baseTurn, action: 'release' } }),
        );
        expect(turn().movementCostFactor).toBe(1);
        expect(hasEdge(id, targetId)).toBe(false);
        return;
      }
      throw Error('No failed grapple save');
    },
  );
  it('drags a grappled target along the vacated trail at double cost, without an Opportunity Attack by that target', () => {
    const adventure = arena();
    (adventure['placements'] as { cell: number[] }[])[2]!.cell = [2, 1];
    const bundle = content({ adventure });
    for (let seed = 1; seed <= 30; seed++) {
      const t = table(seed, bundle);
      startFight(t);
      const turn = t.state.encounter!.turn!;
      const base = { characterId: 'hero-1', turnId: turn.turnId };
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: { ...base, action: 'grapple', targetId: 'rat-1' },
        }),
      );
      if (!t.state.encounter?.effects?.some((e) => e.kind === 'grapple')) continue;
      expect(t.session.projectFor('host').encounter?.turn?.movementCostFactor).toBe(2);
      expect(t.session.projectFor('guest').encounter?.turn?.movementCostFactor).toBeUndefined();
      const move = (col: number) =>
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...base, destination: { col, row: 2 } },
        });
      t.rejected(move(5), 'out-of-bounds');
      t.ok(move(3));
      expect(t.state.encounter?.turn?.movementLeftFeet).toBe(turn.movementLeftFeet - 20);
      const trail = t.session
        .getEventLog()
        .flatMap(({ event: e }) =>
          e.type === 'CreatureMoved' && e.payload.entityId === 'rat-1' ? [e.payload.path] : [],
        );
      expect(trail).toEqual([
        [
          { col: 1, row: 2 },
          { col: 2, row: 2 },
        ],
      ]);
      expect(t.state.encounter?.effects?.map((e) => e.kind)).toEqual(['grapple']);
      expect(everythingSent(t, bundle)).toContain('grapple');
      return;
    }
    throw Error('No failed save');
  });
});
describe('casting between fights', () => {
  const id = 'hero-1';
  function setup(
    which = 'cleric',
    supply = false,
    seed = 1,
    humanoid = false,
    unarmoredAlly = false,
    adventure = arena(),
  ) {
    const template =
      which === 'stride'
        ? stridingWizard()
        : which === 'cleric'
          ? cleric
          : which === 'wizard-five'
            ? wizardFive
            : wizard;
    const hero = {
      ...template,
      id: 'hero',
      character: {
        ...template.character,
        equipment: [
          { item: 'club' },
          ...(supply ? [{ item: 'incense' }] : []),
          ...(which === 'wizard-with-book' ? [{ item: 'spellbook' }] : []),
        ],
      },
    };
    const bundle = content({
      adventure,
      creatures: unarmoredAlly ? [hero, { ...hero, id: 'fighter' }] : [hero],
      ...(humanoid ? { rat: { ...RAT, creatureType: 'humanoid' } } : {}),
    });
    const t = table(seed, bundle);
    const begin = (choice: ExtendedChoice, who = 'host', seq = t.state.lastSeq) =>
      t.player(who, { type: 'BeginCasting', payload: { characterId: id, seq, choice } });
    const finish = (complete = true, castingId = t.state.casting!.castingId) =>
      t.player('host', {
        type: 'FinishCasting',
        payload: { characterId: id, castingId, complete },
      });
    return { t, begin, finish, bundle };
  }
  const prayer: ExtendedChoice = {
    spellId: 'prayer-of-healing',
    targets: [id, 'hero-2'],
    level: 2,
  };
  const mending: ExtendedChoice = { spellId: 'mending', repair: 'my cloak', inches: 3 };
  const summon: ExtendedChoice = {
    spellId: 'find-familiar',
    familiar: { form: 'owl', spirit: 'fey' },
    ritual: true,
  };
  it('reserves the full interval, checks ownership, interrupting play and stale completion', () => {
    const { t, begin, finish } = setup();
    t.rejected(begin(prayer, 'guest'), 'not-authorized');
    t.rejected(begin({ ...prayer, targets: [id, id] }), 'not-now');
    t.rejected(begin({ ...prayer, targets: ['rat-1'] }), 'not-now');
    t.ok(begin(prayer));
    const first = t.state.casting!.castingId;
    expect(t.state.casting?.minutes).toBe(10);
    expect(t.session.projectFor('guest').extendedBooks).toEqual([]);
    t.rejected(begin(mending), 'not-now');
    t.ok(finish(false));
    t.ok(begin(mending));
    t.rejected(finish(true, first), 'not-now');
    expect(t.state.casting?.minutes).toBe(1);
    t.ok(finish());
    expect(JSON.stringify(t.state.transcript.at(-1))).toContain('my cloak');
    t.ok(begin(prayer));
    const interrupted = t.state.casting!.castingId;
    startFight(t);
    expect(t.state.casting).toBeUndefined();
    t.rejected(finish(true, interrupted), 'not-now');
    t.rejected(begin(mending), 'not-now');
    expect(t.state.creatures[id]?.expended?.spellSlots['2']).toBeUndefined();
  });
  it('pays once, heals both, restores Short Rest uses and remembers recipients on reload', () => {
    const { t, begin, finish, bundle } = setup();
    for (const characterId of prayer.targets)
      t.ok(
        t.player(PLAYER_OF[characterId]!, {
          type: 'CorrectCharacterResource',
          payload: { characterId, resource: { kind: 'hit-points' }, expended: 9 },
        }),
      );
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: 'hero-2',
          resource: { kind: 'uses', resourceId: 'second-wind' },
          expended: 2,
        },
      }),
    );
    t.ok(begin(prayer));
    const castingId = t.state.casting!.castingId;
    t.ok(finish());
    t.rejected(finish(true, castingId), 'not-now');
    t.rejected(begin(prayer), 'not-now');
    expect(t.state.creatures[id]?.expended?.spellSlots['2']).toBe(1);
    expect(t.state.creatures['hero-2']?.expended?.uses['second-wind']).toBe(1);
    for (const characterId of prayer.targets)
      expect(t.state.creatures[characterId]?.expended?.hitPointsLost).toBeLessThan(9);
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.getState().creatures).toEqual(t.state.creatures);
  });
  function rest(
    t: Table,
    action: 'begin' | 'finish' | 'cancel' | 'extend',
    extra: Partial<CommandOf<'LongRest'>['payload']> = {},
    who = 'host',
  ) {
    return t.player(who, {
      type: 'LongRest',
      payload: {
        characterId: id,
        seq: t.state.lastSeq,
        action,
        restId: t.state.creatures[id]?.resting?.restId,
        ...extra,
      },
    });
  }
  describe('Ranger and Paladin preparation (#542)', () => {
    it.each(['ranger', 'paladin'] as const)(
      'changes one spell and both weapon choices together for a %s',
      (kind) => {
        const ranger = kind === 'ranger';
        const bundle = content({ creatures: [ranger ? rangerData() : paladinData()] }),
          t = table(1, bundle);
        const options = () =>
          PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
            (c) => c.characterId === id,
          )!.preparation!;
        const active = () =>
          combatLoadout(t.session.world, t.state.creatures[id]!).spells.map((s) => s.option.id);
        const savedList = (who: string) =>
          PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find((c) => c.entityId === id)
            ?.preparation;
        const fresh = ranger ? 'lesser-restoration' : 'prayer-of-healing';
        const fixed = ranger ? 'hunters-mark' : 'aid';
        const key = ranger ? ('ranger.prepared' as const) : ('paladin.prepared' as const);
        t.ok(rest(t, 'begin'));
        expect(options()).toMatchObject({ key, limit: 1 });
        expect(options().choices.some((s) => s.id === fixed)).toBe(false);
        expect(options().choices.find((s) => s.id === 'detect-poison-and-disease')).toMatchObject({
          sheetOnly: true,
        });
        expect(t.session.projectFor('guest').camps?.some((c) => c.characterId === id)).toBe(false);
        const original = options().ids,
          ids = [fresh, ...original.slice(1)],
          preparation = { key, ids };
        expect(original).toHaveLength(6);
        expect(original[0]).toBe('cure-wounds');
        expect(active()).toContain('cure-wounds');
        const old = t.state;
        for (const bad of [
          [fresh, 'detect-poison-and-disease', ...original.slice(2)],
          [fixed, ...ids.slice(1)],
          ['magic-missile', ...ids.slice(1)],
          ['detect-magic', ...ids.slice(1)],
          ids.slice(1),
        ]) {
          t.rejected(rest(t, 'finish', { preparation: { key, ids: bad } }), 'not-now');
        }
        t.rejected(rest(t, 'finish', { preparation: { key: 'wizard.prepared', ids } }), 'not-now');
        t.rejected(rest(t, 'finish', { preparation }, 'guest'), 'not-authorized');
        expect(t.state).toBe(old);
        t.ok(rest(t, 'cancel'));
        expect(savedList('host')).toBeUndefined();
        t.ok(rest(t, 'begin'));
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const result = t.ok(
          rest(t, 'finish', { preparation, masteryWeapons: ['shortbow', 'club'] }),
        );
        for (const batch of result.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        expect(t.state.creatures[id]!.masteryWeapons).toEqual(['shortbow', 'club']);
        const record = t.session
          .getEventLog()
          .find((r) => r.event.type === 'RestChanged' && r.event.payload.preparation)!;
        expect(projectEventFor(t.session.world, t.state, record, 'host')?.payload).toHaveProperty(
          'preparation',
          preparation,
        );
        expect(
          projectEventFor(t.session.world, t.state, record, 'guest')?.payload,
        ).not.toHaveProperty('preparation');
        expect(savedList('guest')).toBeUndefined();
        expect(savedList('host')).toEqual(preparation);
        expect(active()).not.toContain('cure-wounds');
        if (ranger) expect(active()).toContain(fresh);
        else expect(active()).toContain(fixed);
        t.ok(rest(t, 'begin', { elapsed16: true }));
        expect(options().ids).toEqual(ids);
        const final = [fresh, 'detect-poison-and-disease', ...original.slice(2)];
        t.ok(rest(t, 'finish', { preparation: { key, ids: final } }));
        expect(active()).not.toContain('detect-poison-and-disease');
        const file = createSaveFile(t.session);
        expect(restoreSession(file, bundle).ok).toBe(true);
        for (const invalid of [
          { key, ids: [fixed, ...final.slice(1)] },
          { key: 'wizard.prepared' as const, ids: final },
          { key, ids: final.slice(1) },
        ]) {
          const modified = JSON.parse(JSON.stringify(file)) as typeof file;
          modified.state.creatures[id]!.preparation = invalid;
          expect(restoreSession(modified, bundle).ok).toBe(false);
        }
      },
    );
    it.each(['ranger', 'paladin'] as const)(
      'uses %s level one slots, including after a reorder',
      (name) => {
        const ranger = name === 'ranger';
        const t = table(1, content({ creatures: [ranger ? rangerData(1) : paladinData(1)] }));
        t.ok(rest(t, 'begin'));
        const list = t.session
          .projectFor('host')
          .camps!.find((c) => c.characterId === id)!.preparation!;
        expect(list.ids).toEqual(['cure-wounds', 'detect-magic']);
        expect(list.choices.some((s) => s.id === 'lesser-restoration')).toBe(false);
        t.rejected(
          rest(t, 'finish', {
            preparation: { key: list.key, ids: ['lesser-restoration', 'detect-magic'] },
          }),
          'not-now',
        );
        const ids = ['detect-magic', ranger ? 'alarm' : 'bless'];
        t.ok(rest(t, 'finish', { preparation: { key: list.key, ids } }));
        expect(t.state.creatures[id]!.preparation?.ids).toEqual(ids);
      },
    );
  });
  describe('Weapon Mastery practice (#496)', () => {
    function drills(level = 1) {
      const base = (FIGHTER as { character: { choices: object } }).character;
      const hero = {
        ...FIGHTER,
        id: 'hero',
        character: {
          ...base,
          classes: [{ class: 'fighter', level }],
          equipment: [{ item: 'greatsword' }, { item: 'quarterstaff' }, { item: 'longsword' }],
          choices: {
            ...base.choices,
            ...(level === 5
              ? {
                  'fighter.weapon-mastery-4': ['greatsword'],
                  'fighter.subclass': 'champion',
                  'fighter.feat-4': 'ability-score-improvement',
                  'fighter.feat-4.increase': { strength: 2 },
                }
              : {}),
          },
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      const practice = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
          (c) => c.characterId === id,
        )?.practice;
      return { t, bundle, practice };
    }
    it.each([1, 5])(
      'keeps one change private, plays it and restores it at Fighter level %i',
      (level) => {
        const { t, bundle, practice } = drills(level);
        const gear = t.state.creatures[id]!.gear;
        const original = ['longsword', 'shortbow', 'club', ...(level === 5 ? ['greatsword'] : [])];
        const ids = [...original.slice(0, -1), 'quarterstaff'];
        expect(practice()).toBeUndefined();
        t.rejected(rest(t, 'begin', { masteryWeapons: ids }), 'not-now');
        t.ok(rest(t, 'begin'));
        expect(practice()).toMatchObject({ limit: 1, ids: original });
        expect(
          t.session.projectFor('guest').camps?.find((c) => c.characterId === id),
        ).toBeUndefined();
        const before = t.state;
        for (const bad of [
          ids.slice(1),
          [...ids.slice(0, -1), 'shortbow'],
          ['dagger', ...ids.slice(1)],
          [...ids.slice(0, -1), 'chain-mail'],
        ]) {
          t.rejected(rest(t, 'finish', { masteryWeapons: bad }), 'not-now');
        }
        t.rejected(rest(t, 'finish', { masteryWeapons: ids, seq: 0 }), 'not-now');
        t.rejected(rest(t, 'finish', { masteryWeapons: ids }, 'guest'), 'not-authorized');
        expect(t.state).toBe(before);
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const result = t.ok(rest(t, 'finish', { masteryWeapons: ids }));
        for (const batch of result.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        const record = t.session
          .getEventLog()
          .find((r) => r.event.type === 'RestChanged' && r.event.payload.masteryWeapons)!;
        expect(projectEventFor(t.session.world, t.state, record, 'host')?.payload).toHaveProperty(
          'masteryWeapons',
          ids,
        );
        expect(
          projectEventFor(t.session.world, t.state, record, 'guest')?.payload,
        ).not.toHaveProperty('masteryWeapons');
        const mine = (who: string) =>
          PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find(
            (c) => c.entityId === id,
          )!.masteryWeapons;
        expect(mine('host')).toEqual(ids);
        expect(mine('guest')).toBeUndefined();
        expect(t.state.creatures[id]!.gear).toEqual(gear);
        const file = createSaveFile(t.session);
        const loaded = restoreSession(JSON.parse(JSON.stringify(file)), bundle);
        expect(loaded.ok && loaded.session.getState().creatures[id]?.masteryWeapons).toEqual(ids);
        const corrupt = JSON.parse(JSON.stringify(file)) as typeof file;
        corrupt.state.creatures[id]!.masteryWeapons = ['dagger', 'dagger', 'shortbow'];
        expect(restoreSession(corrupt, bundle).ok).toBe(false);
        t.ok(rest(t, 'begin', { elapsed16: true }));
        expect(practice()?.ids).toEqual(ids);
        t.ok(rest(t, 'finish'));
        startFight(t);
        const weapons = t.session.projectFor('host').encounter!.attacks;
        expect(weapons.find((w) => w.attackId === 'quarterstaff')?.toppleDc).toBe(
          level === 5 ? 15 : 13,
        );
        expect(weapons.find((w) => w.attackId === 'greatsword')?.grazeDamage).toBeUndefined();
        expect(weapons.find((w) => w.attackId === 'longsword')?.sap).toBe(true);
      },
    );
    it('rejects edits after interruption and keeps training intact on cancellation', () => {
      const { t, practice } = drills();
      t.ok(rest(t, 'begin'));
      const masteryWeapons = ['dagger', 'shortbow', 'club'];
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'hit-points' }, expended: 1 },
        }),
      );
      expect(t.state.creatures[id]!.resting?.interrupted).toBe(true);
      expect(practice()).toBeUndefined();
      t.rejected(rest(t, 'finish', { masteryWeapons }), 'not-now');
      t.rejected(rest(t, 'cancel', { masteryWeapons }), 'not-now');
      t.ok(rest(t, 'cancel'));
      expect(t.state.creatures[id]!.masteryWeapons).toBeUndefined();
    });
    it.each([1, 3, 4, 5])(
      'keeps one melee swap at Barbarian level %i through the next rest (#529)',
      (level) => {
        const later = level >= 4;
        const hero = barbarianData(level, [{ item: 'longsword' }, { item: 'club' }], {
          'barbarian.weapon-mastery': ['dagger', 'longsword'],
          ...(later ? { 'barbarian.weapon-mastery-4': ['greatsword'] } : {}),
        });
        const bundle = content({ creatures: [hero] }),
          t = table(1, bundle);
        const original = ['dagger', 'longsword', ...(later ? ['greatsword'] : [])];
        const practice = () =>
          PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
            (c) => c.characterId === id,
          )?.practice;
        const gear = t.state.creatures[id]!.gear;
        t.ok(rest(t, 'begin'));
        expect(practice()).toMatchObject({ ids: original, limit: 1 });
        expect(practice()!.choices.map((c) => c.id)).not.toContain('shortbow');
        const next = [...original.slice(0, -1), 'club'];
        for (const ids of [
          [...original.slice(0, -1), 'shortbow'],
          ['quarterstaff', ...next.slice(1)],
          [...next.slice(0, -1), 'dagger'],
        ]) {
          t.rejected(rest(t, 'finish', { masteryWeapons: ids }), 'not-now');
        }
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!saved.ok) throw Error(saved.problems.join(', '));
        const result = t.ok(rest(t, 'finish', { masteryWeapons: next }));
        for (const batch of result.batches) saved.session.replay(batch);
        expect(saved.session.getState()).toEqual(t.state);
        expect(t.state.creatures[id]!.gear).toEqual(gear);
        const file = createSaveFile(t.session);
        expect(restoreSession(file, bundle).ok).toBe(true);
        const bad = JSON.parse(JSON.stringify(file)) as typeof file;
        bad.state.creatures[id]!.masteryWeapons = [...next.slice(0, -1), 'shortbow'];
        expect(restoreSession(bad, bundle).ok).toBe(false);
        t.ok(rest(t, 'begin', { elapsed16: true }));
        expect(practice()?.ids).toEqual(next);
        t.ok(rest(t, 'finish'));
        startFight(t);
        expect(
          t.session.projectFor('host').encounter!.attacks.find((w) => w.attackId === 'club')?.slow,
        ).toBe(true);
      },
    );
    it.each(['paladin', 'ranger'])(
      'allows either or both choices without exposing the %s plan (#529)',
      (kind) => {
        const hero = kind === 'ranger' ? rangerData() : paladinData();
        const bundle = content({ creatures: [hero] }),
          t = table(1, bundle);
        const practice = (who: string) =>
          t.session.projectFor(who).camps?.find((c) => c.characterId === id)?.practice;
        t.ok(rest(t, 'begin'));
        expect(practice('host')).toMatchObject({ limit: 2, ids: ['longsword', 'dagger'] });
        expect(practice('guest')).toBeUndefined();
        t.rejected(rest(t, 'finish', { masteryWeapons: ['club', 'club'] }), 'not-now');
        t.ok(rest(t, 'finish', { masteryWeapons: ['shortbow', 'club'] }));
        t.ok(rest(t, 'begin', { elapsed16: true }));
        expect(practice('host')?.ids).toEqual(['shortbow', 'club']);
        t.ok(rest(t, 'finish', { masteryWeapons: ['longsword', 'club'] }));
        expect(t.state.creatures[id]!.masteryWeapons).toEqual(['longsword', 'club']);
        expect(restoreSession(createSaveFile(t.session), bundle).ok).toBe(true);
      },
    );
    it('lets a Rogue change both weapons but rejects nonproficient choices', () => {
      const hero = {
        ...rogueFive,
        id: 'hero',
        character: {
          ...rogueFive.character,
          equipment: [
            { item: 'dagger' },
            { item: 'shortbow' },
            { item: 'arrows' },
            { item: 'club' },
          ],
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      t.ok(rest(t, 'begin'));
      const plan = t.session.projectFor('host').camps!.find((c) => c.characterId === id)!.practice!;
      expect(plan.limit).toBe(2);
      expect(plan.choices.map((c) => c.id)).not.toContain('greatsword');
      t.rejected(rest(t, 'finish', { masteryWeapons: ['greatsword', 'dagger'] }), 'not-now');
      t.ok(rest(t, 'finish', { masteryWeapons: ['club', 'dagger'] }));
      expect(t.state.creatures[id]!.masteryWeapons).toEqual(['club', 'dagger']);
      startFight(t);
      const attacks = t.session.projectFor('host').encounter!.attacks;
      expect(attacks.find((w) => w.attackId === 'club')?.slow).toBe(true);
    });
  });
  function order(
    t: Table,
    action: CommandOf<'FamiliarOrder'>['payload']['action'],
    extra: Partial<CommandOf<'FamiliarOrder'>['payload']> = {},
    who = 'host',
  ) {
    return t.player(who, {
      type: 'FamiliarOrder',
      payload: { characterId: id, seq: t.state.lastSeq, action, ...extra },
    });
  }
  describe('Magical Cunning (#348)', () => {
    function setupRite(level = 5) {
      const bundle = content({ creatures: [warlockData(level)] });
      const t = table(1, bundle);
      const use = (extra: Partial<CommandOf<'Recover'>['payload']> = {}, who = 'host') =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, action: 'cunning', seq: t.state.lastSeq, ...extra },
        });
      const info = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
          (c) => c.characterId === id,
        )!.recovery?.cunning;
      const spend = (expended: number) =>
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: {
              characterId: id,
              resource: { kind: 'spell-slot', level: Math.ceil(level / 2) },
              expended,
            },
          }),
        );
      return { t, bundle, use, info, spend };
    }
    it.each([
      [2, 1],
      [5, 2],
    ] as const)(
      'restores only one Pact Magic slot at level %i and resets on a Long Rest',
      (level, spent) => {
        const { t, bundle, use, info, spend } = setupRite(level);
        const slot = Math.ceil(level / 2);
        expect(info()).toMatchObject({ count: 0, level: slot });
        t.rejected(use(), 'not-now');
        const seq = t.state.lastSeq;
        spend(spent);
        expect(info()).toEqual({ count: 1, level: slot });
        t.rejected(use({ seq }), 'not-now');
        t.rejected(use({}, 'guest'), 'not-authorized');
        t.rejected(use({ slots: [slot] }), 'out-of-bounds');
        t.rejected(use({ die: 8 }), 'out-of-bounds');
        const before = t.state;
        const batch = t.ok(use());
        const actor = () => t.state.creatures[id]!;
        expect(actor().expended?.spellSlots[String(slot)] ?? 0).toBe(spent - 1);
        expect(actor().expended?.uses['magical-cunning']).toBe(1);
        expect(info()?.unavailable).toContain('Long Rest');
        expect(
          batch.batches
            .flatMap((b) => b.events)
            .map((r) => r.event)
            .reduce(applyEvent, before),
        ).toEqual(t.state);
        const restored = restoreSession(
          JSON.parse(JSON.stringify(createSaveFile(t.session))),
          bundle,
        );
        expect(restored.ok && restored.session.getState()).toEqual(t.state);
        t.rejected(use(), 'not-now');
        t.ok(use({ action: 'begin' }));
        t.ok(use({ action: 'finish' }));
        t.ok(use({ action: 'done' }));
        expect(info()?.unavailable).toContain('Long Rest');
        t.ok(rest(t, 'begin'));
        t.ok(rest(t, 'finish'));
        spend(1);
        t.ok(use());
        expect(actor().expended?.spellSlots).toEqual({});
      },
    );
    it('requires the feature and a free table between rests', () => {
      const first = setupRite(1);
      first.spend(1);
      expect(first.info()).toBeUndefined();
      first.t.rejected(first.use(), 'not-now');
      const { t, use, info, spend } = setupRite();
      spend(2);
      t.ok(use({ action: 'begin' }));
      expect(info()).toBeUndefined();
      t.rejected(use(), 'not-now');
      t.ok(use({ action: 'cancel' }));
      t.ok(rest(t, 'begin'));
      t.rejected(use(), 'not-now');
      t.ok(rest(t, 'cancel'));
      startFight(t);
      t.rejected(use(), 'not-now');
    });
  });
  describe('Arcane Recovery (#312)', () => {
    function spent(which = 'wizard-with-book') {
      const { t, bundle } = setup(which);
      const recover = (
        action: CommandOf<'Recover'>['payload']['action'],
        extra: Partial<CommandOf<'Recover'>['payload']> = {},
        who = 'host',
      ) =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq, ...extra },
        });
      const offer = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
          (c) => c.characterId === id,
        )!.recovery?.arcane;
      for (const level of [1, 2])
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: {
              characterId: id,
              resource: { kind: 'spell-slot', level },
              expended: level === 1 ? 2 : 1,
            },
          }),
        );
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'hit-points' }, expended: 6 },
        }),
      );
      return { t, bundle, recover, offer };
    }
    it.each([{ slots: [1, 1] }, { slots: [2] }, { slots: [1] }])(
      'restores the selected slots $slots together',
      ({ slots }) => {
        const { t, bundle, recover, offer } = spent();
        expect(offer()).toBeUndefined();
        t.rejected(recover('arcane', { slots }), 'not-now');
        t.ok(recover('begin'));
        const stale = t.state.lastSeq;
        t.ok(recover('finish'));
        expect(offer()).toMatchObject({ budget: 2, options: [[1], [1, 1], [2]] });
        t.rejected(recover('arcane', { slots }, 'guest'), 'not-authorized');
        t.rejected(recover('arcane', { slots, seq: stale }), 'not-now');
        for (const invalid of [[1, 2], [3], [1, 1, 1], [2, 2]])
          t.rejected(recover('arcane', { slots: invalid }), 'out-of-bounds');
        t.rejected(recover('arcane', { slots, die: 6 }), 'out-of-bounds');
        t.rejected(recover('arcane'), 'out-of-bounds');
        const prior = t.state;
        t.ok(recover('arcane', { slots }));
        const after = t.state.creatures[id]!;
        expect(after.hitDiceUsed).toBeUndefined();
        expect(after.shortRest).toBe('spending');
        expect(after.expended?.hitPointsLost).toBe(6);
        expect(after.expended?.uses['arcane-recovery']).toBe(1);
        expect(after.expended?.spellSlots['1'] ?? 0).toBe(2 - slots.filter((s) => s === 1).length);
        expect(after.expended?.spellSlots['2'] ?? 0).toBe(1 - slots.filter((s) => s === 2).length);
        expect(offer()?.unavailable).toContain('Already used');
        const events = t.session
          .getEventLog()
          .filter((r) => r.event.seq > prior.lastSeq)
          .map((r) => r.event);
        expect(events.map((e) => e.type)).toEqual(['RecoveryChanged']);
        expect(events.reduce(applyEvent, prior).creatures[id]).toEqual(after);
        const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        expect(saved.ok && saved.session.getState()).toEqual(t.state);
        t.rejected(recover('arcane', { slots }), 'not-now');
        t.ok(recover('spend', { die: 6, manual: 2 }));
        expect(t.state.creatures[id]?.expended?.hitPointsLost).toBe(2);
        t.ok(recover('done'));
        t.ok(recover('begin'));
        t.ok(recover('finish'));
        expect(offer()?.unavailable).toContain('Already used');
        t.ok(recover('done'));
        t.ok(rest(t, 'begin'));
        t.ok(rest(t, 'finish'));
        expect(t.state.creatures[id]?.expended).toBeUndefined();
        t.ok(recover('begin'));
        t.ok(recover('finish'));
        expect(offer()?.unavailable).toContain('No eligible');
      },
    );
    it.each(['wizard', 'cleric'])('requires the feature and the book for %s', (which) => {
      const { t, recover, offer } = spent(which);
      t.ok(recover('begin'));
      t.ok(recover('finish'));
      if (which === 'wizard') expect(offer()?.unavailable).toContain('spellbook');
      else expect(offer()).toBeUndefined();
      t.rejected(recover('arcane', { slots: [2] }), 'not-now');
    });
    it('can finish without spending the use', () => {
      const { t, recover } = spent();
      t.ok(recover('begin'));
      t.ok(recover('finish'));
      t.ok(recover('done'));
      t.rejected(recover('arcane', { slots: [1] }), 'not-now');
      expect(t.state.creatures[id]?.expended?.uses['arcane-recovery']).toBeUndefined();
    });
  });
  it('keeps Ranger slots and Favored Enemy charges spent until a Long Rest (#366)', () => {
    const bundle = content({ creatures: [rangerData()] });
    const t = table(1, bundle);
    const actor = () => t.state.creatures[id]!;
    const uses = (expended: number) =>
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: id,
          resource: { kind: 'uses', resourceId: 'favored-enemy' },
          expended,
        },
      });
    t.rejected(uses(4), 'out-of-bounds');
    t.ok(uses(3));
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: id, resource: { kind: 'spell-slot', level: 2 }, expended: 1 },
      }),
    );
    for (const action of ['begin', 'finish', 'done'] as const)
      t.ok(
        t.player('host', {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq },
        }),
      );
    expect(actor().expended).toMatchObject({
      spellSlots: { '2': 1 },
      uses: { 'favored-enemy': 3 },
    });
    expect(
      combatLoadout(t.session.world, actor()).spells.some((s) => s.option.id === 'hunters-mark'),
    ).toBe(false);
    t.ok(rest(t, 'begin'));
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = t.ok(rest(t, 'finish'));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(actor().expended?.uses['favored-enemy']).toBeUndefined();
    expect(actor().expended?.spellSlots['2']).toBeUndefined();
  });
  describe('Font of Magic (#619)', () => {
    function sorcerer(level = 5) {
      const bundle = content({
        creatures: [sorcererData(level)],
        rat: { ...RAT, combat: { ...(RAT['combat'] as object), initiative: -10 } },
      });
      const t = table(1, bundle);
      const spend = (expended: number, slot?: number) =>
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: {
              characterId: id,
              expended,
              resource: slot
                ? { kind: 'spell-slot', level: slot }
                : { kind: 'uses', resourceId: 'sorcery-points' },
            },
          }),
        );
      const spendSlot = (slots: number[], seq = t.state.lastSeq, who = 'host') =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, seq, slots, action: 'font-of-magic' },
        });
      const usage = () => t.state.creatures[id]!.expended;
      const options = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps?.find(
          (c) => c.characterId === id,
        )?.recovery?.magicSlots;
      return { t, bundle, usage, options, spend, spendSlot };
    }
    it('pays one slot, caps the actual gain and replays the private balances together', () => {
      const { t, bundle, options, spend, spendSlot, usage } = sorcerer();
      expect(options()).toBeUndefined();
      t.rejected(spendSlot([1]), 'not-now');
      spend(4);
      spend(3, 2);
      expect(options()).toEqual([
        { level: 1, gain: 1 },
        { level: 3, gain: 3 },
      ]);
      const before = t.state;
      t.rejected(spendSlot([2]), 'not-now');
      t.rejected(spendSlot([1, 3]), 'out-of-bounds');
      t.rejected(spendSlot([3], before.lastSeq, 'guest'), 'not-authorized');
      expect(t.state).toBe(before);
      const result = t.ok(spendSlot([3]));
      expect(usage()).toMatchObject({
        uses: { 'sorcery-points': 1 },
        spellSlots: { '2': 3, '3': 1 },
      });
      expect(options()).toEqual([
        { level: 1, gain: 1 },
        { level: 3, gain: 1 },
      ]);
      expect(
        result.batches
          .flatMap((b) => b.events)
          .map((r) => r.event)
          .reduce(applyEvent, before),
      ).toEqual(t.state);
      const record = t.session
        .getEventLog()
        .find(
          (r) => r.event.type === 'RecoveryChanged' && r.event.payload.action === 'font-of-magic',
        )!;
      expect(projectEventFor(t.session.world, t.state, record, 'host')?.payload).toHaveProperty(
        'expended',
      );
      expect(
        projectEventFor(t.session.world, t.state, record, 'guest')?.payload,
      ).not.toHaveProperty('expended');
      t.rejected(spendSlot([1], before.lastSeq), 'not-now');
      t.ok(spendSlot([3]));
      expect(usage()?.uses['sorcery-points']).toBeUndefined();
      expect(usage()?.spellSlots).toEqual({ '2': 3, '3': 2 });
      expect(options()).toBeUndefined();
      t.rejected(spendSlot([1]), 'not-now');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
      t.ok(rest(t, 'begin'));
      t.ok(rest(t, 'finish'));
      expect(usage()?.spellSlots['3']).toBeUndefined();
    });
    it('requires level two, a free character and a matching resource', () => {
      const early = sorcerer(1);
      early.t.rejected(early.spendSlot([1]), 'not-now');
      const { t, spend, spendSlot, options } = sorcerer(2);
      spend(1);
      expect(options()).toEqual([{ level: 1, gain: 1 }]);
      t.rejected(
        t.player('host', {
          type: 'Recover',
          payload: {
            characterId: id,
            seq: t.state.lastSeq,
            action: 'font-of-inspiration',
            slots: [1],
          },
        }),
        'not-now',
      );
      t.ok(rest(t, 'begin'));
      expect(options()).toBeUndefined();
      t.rejected(spendSlot([1]), 'not-now');
    });
    it('binds the conversion to an owned turn and snapshot without changing that turn', () => {
      const { t, spend, spendSlot, usage } = sorcerer();
      spend(5);
      startFight(t);
      const turn = t.state.encounter!.turn!;
      expect(turn.creatureId).toBe(id);
      const use = (level: number, fontSeq = t.state.lastSeq, who = 'host', turnId = turn.turnId) =>
        t.player(who, {
          type: 'CombatAction',
          payload: { action: 'font-of-magic', characterId: id, level, fontSeq, turnId },
        });
      const read = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).encounter?.turn?.magicSlots;
      expect(read()).toEqual([
        { level: 1, gain: 1 },
        { level: 2, gain: 2 },
        { level: 3, gain: 3 },
      ]);
      expect(read('guest')).toBeUndefined();
      const before = t.state;
      t.rejected(spendSlot([1]), 'not-now');
      t.rejected(use(2, before.lastSeq, 'guest'), 'not-authorized');
      t.rejected(use(2, before.lastSeq, 'host', turn.turnId + 1), 'not-your-turn');
      t.rejected(use(4), 'not-now');
      expect(t.state).toBe(before);
      t.ok(use(2));
      t.rejected(use(2, before.lastSeq), 'not-now');
      expect(usage()).toMatchObject({ spellSlots: { '2': 1 }, uses: { 'sorcery-points': 3 } });
      t.ok(use(3));
      expect(t.state.encounter!.turn).toEqual(turn);
      expect(read()).toBeUndefined();
      t.rejected(use(1), 'not-now');
    });
  });

  describe('Font of Inspiration (#590)', () => {
    function bard(level = 5) {
      const bundle = content({
        creatures: [bardData(level)],
        rat: { ...RAT, combat: { ...(RAT['combat'] as object), initiative: -10 } },
      });
      const t = table(1, bundle);
      const usage = () => t.state.creatures[id]!.expended;
      const spend = (expended: number, slot?: number) =>
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: {
              characterId: id,
              expended,
              resource: slot
                ? { kind: 'spell-slot', level: slot }
                : { kind: 'uses', resourceId: 'bardic-inspiration' },
            },
          }),
        );
      const info = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps?.find(
          (c) => c.characterId === id,
        )?.recovery?.fontSlots;
      const exchange = (slots: number[], seq = t.state.lastSeq, who = 'host') =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, seq, slots, action: 'font-of-inspiration' },
        });
      return { t, bundle, usage, spend, info, exchange };
    }
    it('uses one current slot to restore exactly one spent use and replays both balances', () => {
      const { t, bundle, usage, spend, info, exchange } = bard();
      expect(info()).toBeUndefined();
      t.rejected(exchange([1]), 'not-now');
      spend(2);
      expect(info()).toEqual([1, 2, 3]);
      spend(3, 2);
      expect(info()).toEqual([1, 3]);
      expect(t.session.projectFor('guest').camps?.some((c) => c.characterId === id)).toBe(false);
      const before = t.state;
      t.rejected(exchange([3], before.lastSeq, 'guest'), 'not-authorized');
      t.rejected(exchange([1, 3]), 'out-of-bounds');
      t.rejected(exchange([2]), 'not-now');
      t.rejected(exchange([4]), 'not-now');
      expect(t.state).toBe(before);
      const result = t.ok(exchange([3]));
      expect(usage()).toMatchObject({
        spellSlots: { '2': 3, '3': 1 },
        uses: { 'bardic-inspiration': 1 },
      });
      expect(
        result.batches
          .flatMap((b) => b.events)
          .map((r) => r.event)
          .reduce(applyEvent, before),
      ).toEqual(t.state);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      expect(saved.session.getState()).toEqual(t.state);
      const record = t.session
        .getEventLog()
        .find(
          (r) =>
            r.event.type === 'RecoveryChanged' && r.event.payload.action === 'font-of-inspiration',
        )!;
      expect(projectEventFor(t.session.world, t.state, record, 'host')?.payload).toHaveProperty(
        'expended',
      );
      expect(
        projectEventFor(t.session.world, t.state, record, 'guest')?.payload,
      ).not.toHaveProperty('expended');
      t.rejected(exchange([3], before.lastSeq), 'not-now');
      t.ok(exchange([1]));
      expect(usage()?.uses['bardic-inspiration']).toBeUndefined();
      expect(usage()?.spellSlots).toEqual({ '1': 1, '2': 3, '3': 1 });
      t.rejected(exchange([3]), 'not-now');
      expect(info()).toBeUndefined();
      t.ok(rest(t, 'begin'));
      t.ok(rest(t, 'finish'));
      expect(usage()?.spellSlots['3']).toBeUndefined();
    });
    it('requires the class feature, an available slot and no rest underway', () => {
      const early = bard(4);
      early.spend(1);
      expect(early.info()).toBeUndefined();
      early.t.rejected(early.exchange([1]), 'not-now');
      const { t, spend, info, exchange } = bard();
      spend(1);
      spend(4, 1);
      spend(3, 2);
      spend(2, 3);
      expect(info()).toBeUndefined();
      t.rejected(exchange([1]), 'not-now');
      spend(1, 3);
      expect(info()).toEqual([3]);
      t.ok(rest(t, 'begin'));
      expect(info()).toBeUndefined();
      t.rejected(exchange([3]), 'not-now');
    });
    it('requires the current clear turn and preserves its resources and casting allowance', () => {
      const { t, spend, exchange, usage, bundle } = bard();
      spend(2);
      startFight(t);
      const turn = t.state.encounter!.turn!;
      expect(turn.creatureId).toBe(id);
      const use = (level: number, fontSeq = t.state.lastSeq, who = 'host', turnId = turn.turnId) =>
        t.player(who, {
          type: 'CombatAction',
          payload: { action: 'font-of-inspiration', characterId: id, level, fontSeq, turnId },
        });
      const read = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).encounter?.turn?.fontSlots;
      expect(read()).toEqual([1, 2, 3]);
      expect(read('guest')).toBeUndefined();
      const before = t.state;
      t.rejected(exchange([1]), 'not-now');
      t.rejected(use(2, before.lastSeq, 'guest'), 'not-authorized');
      t.rejected(use(2, before.lastSeq, 'host', turn.turnId + 1), 'not-your-turn');
      t.rejected(use(4), 'not-now');
      expect(t.state).toBe(before);
      t.ok(use(2));
      t.rejected(use(2, before.lastSeq), 'not-now');
      expect(t.state.encounter!.turn).toEqual(turn);
      expect(usage()).toMatchObject({ spellSlots: { '2': 1 }, uses: { 'bardic-inspiration': 1 } });
      t.ok(use(2));
      expect(t.state.encounter!.turn).toEqual(turn);
      expect(read()).toBeUndefined();
      t.rejected(use(1), 'not-now');
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
    });
  });

  it('uses the same Jack of All Trades modifier in combat and prompted checks (#472)', () => {
    const t = table(1, content({ creatures: [bardData(5)] }));
    const parts = combatSkillCheck(
      t.session.world,
      t.state,
      t.state.creatures[id]!,
      'medicine',
    ).modifiers;
    expect(parts.at(-1)).toEqual({
      label: 'Jack of All Trades',
      value: 1,
      provenance: 'srd-5.2.1',
    });
    const check = t.declare('host', id, 'improvise', [])!;
    t.ok(
      t.commit(check, {
        ability: 'wisdom',
        skill: 'medicine',
        dc: 11,
        permitted: [],
        outcomes: { failure: [], success: [] },
      }),
    );
    expect(t.session.projectFor('host').adjudication?.roll?.request.modifiers).toEqual(parts);
    t.ok(t.roll('host', check, d20(10)));
    expect(t.record(check).roll).toMatchObject({ success: true, total: 11 });
    const item = t.session.projectFor('guest').transcript.find((e) => e.item.kind === 'roll')!.item;
    expect(item).toMatchObject({
      kind: 'roll',
      modifiers: [{ value: 0 }, { label: 'Jack of All Trades', value: 1 }],
      total: 11,
    });
  });

  it.each([4, 5])(
    'restores Inspiration at level %i without converting spell slots (#371)',
    (level) => {
      const t = table(1, content({ creatures: [bardData(level)] }));
      const usage = () => t.state.creatures[id]!.expended;
      const limit = (expended: number) =>
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: {
            characterId: id,
            resource: { kind: 'uses', resourceId: 'bardic-inspiration' },
            expended,
          },
        });
      t.rejected(limit(4), 'out-of-bounds');
      t.ok(limit(3));
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'spell-slot', level: 1 }, expended: 1 },
        }),
      );
      const recover = (action: 'begin' | 'finish' | 'done') =>
        t.ok(
          t.player('host', {
            type: 'Recover',
            payload: { characterId: id, action, seq: t.state.lastSeq },
          }),
        );
      recover('begin');
      expect(usage()?.uses['bardic-inspiration']).toBe(3);
      recover('finish');
      recover('done');
      expect(usage()?.uses['bardic-inspiration']).toBe(level === 5 ? undefined : 3);
      expect(usage()?.spellSlots['1']).toBe(1);
      if (level === 5) t.ok(limit(2));
      t.ok(rest(t, 'begin'));
      t.ok(rest(t, 'finish'));
      expect(usage()?.uses['bardic-inspiration']).toBeUndefined();
      expect(usage()?.spellSlots['1']).toBeUndefined();
    },
  );
  it('restores one Paladin Channel Divinity on a Short Rest and the four pools on a Long Rest (#374)', () => {
    const bundle = content({ creatures: [paladinData()] });
    const t = table(1, bundle);
    const actor = () => t.state.creatures[id]!;
    const uses = (resourceId: string, expended: number) =>
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: id,
          resource: { kind: 'uses', resourceId },
          expended,
        },
      });
    const spent = {
      'lay-on-hands': 25,
      'paladins-smite': 1,
      'faithful-steed': 1,
      'paladin-channel-divinity': 2,
    };
    for (const [key, limit] of Object.entries(spent)) {
      t.rejected(uses(key, limit + 1), 'out-of-bounds');
      t.ok(uses(key, limit));
    }
    expect(combatLoadout(t.session.world, actor()).divineSpark).toBeUndefined();
    expect(combatLoadout(t.session.world, actor()).preserveLife).toBeUndefined();
    expect(combatLoadout(t.session.world, actor()).handsPool).toBe(0);
    for (const action of ['begin', 'finish', 'done'] as const)
      t.ok(
        t.player('host', {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq },
        }),
      );
    expect(actor().expended?.uses).toEqual({ ...spent, 'paladin-channel-divinity': 1 });
    t.ok(rest(t, 'begin'));
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = t.ok(rest(t, 'finish'));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(actor().expended?.uses ?? {}).toEqual({});
    expect(combatLoadout(t.session.world, actor()).handsPool).toBe(25);
  });
  describe('Sorcerous Restoration (#422)', () => {
    function sorcererAtRest(level: number, points: number) {
      const bundle = content({ creatures: [sorcererData(level)] });
      const t = table(1, bundle);
      const cmd = (
        action: CommandOf<'Recover'>['payload']['action'],
        extra: Partial<CommandOf<'Recover'>['payload']> = {},
        who = 'host',
      ) =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq, ...extra },
        });
      const option = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
          (c) => c.characterId === id,
        )!.recovery?.sorcery;
      const actor = () => t.state.creatures[id]!;
      const spend = (resourceId: string, expended: number) =>
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: { characterId: id, resource: { kind: 'uses', resourceId }, expended },
          }),
        );
      spend('innate-sorcery', 1);
      if (points) spend('sorcery-points', points);
      return { t, bundle, cmd, option, actor, spend };
    }
    const restore = 'restore-sorcery';
    it.each([1, 2, 5])(
      'restores the eligible points from a deficit of %i only on request and preserves other uses',
      (points) => {
        const { t, bundle, cmd, option, actor, spend } = sorcererAtRest(5, points);
        expect(option()).toBeUndefined();
        t.rejected(cmd(restore), 'not-now');
        t.ok(cmd('begin'));
        t.rejected(cmd(restore), 'not-now');
        t.ok(cmd('finish'));
        expect(option()?.count).toBe(Math.min(2, points));
        expect(t.session.projectFor('guest').camps?.some((c) => c.characterId === id)).not.toBe(
          true,
        );
        const before = t.state;
        t.rejected(cmd(restore, {}, 'guest'), 'not-authorized');
        t.rejected(cmd(restore, { seq: t.state.lastSeq - 1 }), 'not-now');
        t.rejected(cmd(restore, { slots: [1] }), 'out-of-bounds');
        t.rejected(cmd(restore, { die: 6 }), 'out-of-bounds');
        expect(t.state).toEqual(before);
        const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
        if (!back.ok) throw Error(back.problems.join(', '));
        const result = t.ok(cmd(restore));
        for (const batch of result.batches) back.session.replay(batch);
        expect(back.session.getState()).toEqual(t.state);
        expect(actor().shortRest).toBe('spending');
        expect(actor().expended?.uses?.['sorcery-points'] ?? 0).toBe(Math.max(0, points - 2));
        expect(actor().expended?.uses).toMatchObject({
          'innate-sorcery': 1,
          'sorcerous-restoration': 1,
        });
        expect(option()?.unavailable).toContain('Long Rest');
        t.rejected(cmd(restore), 'not-now');
        t.ok(cmd('done'));
        t.ok(cmd('begin'));
        t.ok(cmd('finish'));
        t.rejected(cmd(restore), 'not-now');
        t.ok(cmd('done'));
        t.ok(rest(t, 'begin'));
        t.ok(rest(t, 'finish'));
        spend('sorcery-points', 2);
        t.ok(cmd('begin'));
        t.ok(cmd('finish'));
        expect(option()).toEqual({ count: 2 });
      },
    );
    it.each([
      [4, 3],
      [5, 0],
    ] as const)('does not spend a use at level %i with %i spent points', (level, points) => {
      const { t, cmd, option, actor } = sorcererAtRest(level, points);
      t.ok(cmd('begin'));
      t.ok(cmd('finish'));
      if (level < 5) expect(option()).toBeUndefined();
      else expect(option()?.unavailable).toBe('No Sorcery Points spent.');
      t.rejected(cmd(restore), 'not-now');
      expect(actor().expended?.uses?.['sorcerous-restoration']).toBeUndefined();
    });
  });
  it('keeps Sorcerous Restoration optional and clears each Sorcerer pool after a Long Rest (#376)', () => {
    const bundle = content({ creatures: [sorcererData()] });
    const t = table(1, bundle);
    const actor = () => t.state.creatures[id]!;
    const use = (resourceId: string, expended: number) =>
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: id,
          resource: { kind: 'uses', resourceId },
          expended,
        },
      });
    const spent = { 'innate-sorcery': 2, 'sorcery-points': 5 };
    for (const [key, limit] of Object.entries(spent)) {
      t.rejected(use(key, limit + 1), 'out-of-bounds');
      t.ok(use(key, limit));
    }
    for (const action of ['begin', 'finish', 'done'] as const)
      t.ok(
        t.player('host', {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq },
        }),
      );
    expect(actor().expended?.uses).toEqual(spent);
    t.ok(use('sorcerous-restoration', 1));
    t.ok(rest(t, 'begin'));
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const result = t.ok(rest(t, 'finish'));
    for (const batch of result.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(actor().expended?.uses ?? {}).toEqual({});
  });
  it('recovers Pact Magic only upon finishing the rest, without restoring Magical Cunning (#341)', () => {
    const bundle = content({ creatures: [warlockData()] });
    const t = table(1, bundle);
    const actor = () => t.state.creatures[id]!;
    const spend = (level: number, expended: number) =>
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: id, resource: { kind: 'spell-slot', level }, expended },
      });
    const recover = (action: CommandOf<'Recover'>['payload']['action']) =>
      t.player('host', {
        type: 'Recover',
        payload: { characterId: id, action, seq: t.state.lastSeq },
      });
    const options = () =>
      combatLoadout(t.session.world, actor()).spells.find((s) => s.option.id === 'command')?.option
        .slots;
    expect(options()).toEqual([3]);
    t.rejected(spend(1, 1), 'unknown-target');
    t.rejected(spend(2, 1), 'unknown-target');
    t.rejected(spend(3, 3), 'out-of-bounds');
    t.ok(spend(3, 2));
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: id,
          resource: { kind: 'uses', resourceId: 'magical-cunning' },
          expended: 1,
        },
      }),
    );
    expect(options()).toEqual([]);
    t.ok(recover('begin'));
    t.ok(recover('cancel'));
    expect(actor().expended?.spellSlots).toEqual({ '3': 2 });
    t.ok(recover('begin'));
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    const finished = t.ok(recover('finish'));
    for (const batch of finished.batches) saved.session.replay(batch);
    expect(saved.session.getState()).toEqual(t.state);
    expect(options()).toEqual([3]);
    expect(actor().expended).toMatchObject({ spellSlots: {}, uses: { 'magical-cunning': 1 } });
    t.ok(recover('done'));
    t.ok(rest(t, 'begin'));
    t.ok(rest(t, 'finish'));
    expect(actor().expended?.uses['magical-cunning']).toBeUndefined();
  });
  describe('Memorize Spell (#315)', () => {
    function study(level = 5, book = true) {
      const template = level === 5 ? wizardFive : wizard;
      const hero = {
        ...template,
        id: 'hero',
        character: {
          ...template.character,
          equipment: [{ item: 'club' }, ...(book ? [{ item: 'spellbook' }] : [])],
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      const recover = (
        action: CommandOf<'Recover'>['payload']['action'],
        extra: Partial<CommandOf<'Recover'>['payload']> = {},
        who = 'host',
      ) =>
        t.player(who, {
          type: 'Recover',
          payload: { characterId: id, action, seq: t.state.lastSeq, ...extra },
        });
      const camp = () =>
        PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find(
          (c) => c.characterId === id,
        )!;
      const slots = () => t.state.creatures[id]?.expended;
      const spells = () =>
        combatLoadout(t.session.world, t.state.creatures[id]!).spells.map((s) => s.option.id);
      return { t, recover, camp, bundle, slots, spells };
    }
    const memorize = { from: 'magic-missile', to: 'sleep' };
    function expectPrivateChoices(t: Table, type: 'RestChanged' | 'RecoveryChanged') {
      const record = t.session
        .getEventLog()
        .find((r) => r.event.type === type && r.event.payload.preparation)!;
      const view = (player: string) => projectEventFor(t.session.world, t.state, record, player);
      expect(view('host')?.payload).toHaveProperty(
        'preparation',
        t.state.creatures[id]?.preparation,
      );
      expect(view('guest')?.type).toBe(type);
      expect(view('guest')?.payload).not.toHaveProperty('preparation');
      expect(
        t.session.projectFor('guest').creatures.find((c) => c.entityId === id)?.preparation,
      ).toBeUndefined();
    }
    it('offers a carried book at level five, preserves other benefits and allows only one replacement', () => {
      const { t, recover, camp, bundle, slots, spells } = study();
      const original = camp().preparation!.ids;
      expect(spells()).toContain('magic-missile');
      t.ok(
        t.player('host', {
          type: 'CorrectCharacterResource',
          payload: { characterId: id, resource: { kind: 'spell-slot', level: 1 }, expended: 2 },
        }),
      );
      t.ok(recover('begin'));
      const stale = t.state.lastSeq;
      expect(camp().recovery?.memorize).toBeUndefined();
      t.rejected(recover('done', { memorize }), 'not-now');
      t.ok(recover('finish'));
      t.ok(recover('arcane', { slots: [1] }));
      const before = slots();
      expect(before?.spellSlots['1']).toBe(1);
      expect(camp().recovery?.memorize).toBe(true);
      expect(camp().preparation?.choices).toContainEqual({
        name: 'Sleep',
        id: 'sleep',
        sheetOnly: true,
      });
      t.rejected(recover('done', { memorize }, 'guest'), 'not-authorized');
      t.rejected(recover('done', { memorize, seq: stale }), 'not-now');
      t.rejected(recover('spend', { memorize, die: 6 }), 'not-now');
      t.rejected(recover('done', { memorize, slots: [1] }), 'out-of-bounds');
      for (const bad of [
        { ...memorize, from: 'find-familiar' },
        { ...memorize, to: 'fire-bolt' },
        { ...memorize, to: 'shield' },
        { ...memorize, to: 'cure-wounds' },
        { ...memorize, to: 'ray-of-sickness' },
      ])
        t.rejected(recover('done', { memorize: bad }), 'out-of-bounds');
      const prior = t.state;
      t.ok(recover('done', { memorize }));
      expectPrivateChoices(t, 'RecoveryChanged');
      expect(camp().preparation?.ids).toEqual(
        original.map((s) => (s === memorize.from ? memorize.to : s)),
      );
      expect(camp().recovery?.short).toBeUndefined();
      expect(spells()).not.toContain('magic-missile');
      expect(spells()).not.toContain('sleep');
      expect(slots()).toEqual(before);
      const events = t.session
        .getEventLog()
        .filter((r) => r.event.seq > prior.lastSeq)
        .map((r) => r.event);
      expect(events.reduce(applyEvent, prior).creatures[id]).toEqual(t.state.creatures[id]);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      expect(saved.ok && saved.session.getState()).toEqual(t.state);
      const back = { memorize: { from: 'sleep', to: 'magic-missile' } };
      t.rejected(recover('done', back), 'not-now');
      t.ok(recover('begin'));
      t.ok(recover('finish'));
      t.ok(recover('done', back));
      expect(camp().preparation?.ids).toEqual(original);
      expect(spells()).toContain('magic-missile');
      expect(slots()).toEqual(before);
    });
    it.each([
      { level: 3, book: true },
      { level: 5, book: false },
    ])('checks the feature and the spellbook at level $level', ({ level, book }) => {
      const { t, camp, recover } = study(level, book);
      t.ok(recover('begin'));
      t.ok(recover('finish'));
      expect(camp().recovery?.memorize).toBeUndefined();
      t.rejected(recover('done', { memorize }), 'not-now');
      t.ok(recover('done'));
      expect(t.state.creatures[id]?.preparation).toBeUndefined();
    });
    it('makes a sheet-only spell available on a Long Rest and keeps it when declining the next swap', () => {
      const { t, camp, recover } = study();
      t.ok(rest(t, 'begin'));
      const ids = camp().preparation!.ids.map((s) => (s === memorize.from ? memorize.to : s));
      t.ok(rest(t, 'finish', { preparation: { key: 'wizard.prepared', ids } }));
      expectPrivateChoices(t, 'RestChanged');
      t.ok(recover('begin'));
      t.ok(recover('finish'));
      t.ok(recover('done'));
      expect(camp().preparation?.ids).toEqual(ids);
    });
  });
  it('spends class dice one by one after an hour, persists them and restores them with one level on a Long Rest', () => {
    const { t, bundle } = setup('wizard');
    const info = () =>
      PlayerViewSchema.parse(t.session.projectFor('host')).camps!.find((c) => c.characterId === id)!
        .recovery!;
    const recover = (
      action: CommandOf<'Recover'>['payload']['action'],
      extra: Partial<CommandOf<'Recover'>['payload']> = {},
      who = 'host',
    ) =>
      t.player(who, {
        type: 'Recover',
        payload: { characterId: id, action, seq: t.state.lastSeq, ...extra },
      });
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: id, resource: { kind: 'hit-points' }, expended: 14 },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'SetExhaustion',
        payload: { characterId: id, level: 2, seq: t.state.lastSeq },
      }),
    );
    expect(info()).toMatchObject({
      missing: 14,
      dice: [{ die: 6, count: 3, left: 3 }],
      constitution: 2,
      exhaustion: 2,
    });
    t.rejected(recover('begin', {}, 'guest'), 'not-authorized');
    t.ok(recover('begin'));
    t.rejected(recover('spend', { die: 6 }), 'not-now');
    t.rejected(rest(t, 'begin'), 'not-now');
    t.ok(recover('cancel'));
    t.rejected(recover('finish'), 'not-now');
    t.ok(recover('begin'));
    t.ok(recover('finish'));
    const seq = t.state.lastSeq;
    t.rejected(recover('spend', { die: 8 }), 'not-now');
    t.rejected(recover('spend', { die: 6, manual: 7 }), 'out-of-bounds');
    const history = (seat: string) =>
      PlayerViewSchema.parse(t.session.projectFor(seat)).transcript.filter(
        ({ item }) => item.kind === 'combat-action' && item.rollKind === 'hit-die',
      );
    expect(history('host')).toEqual([]);
    const before = t.state;
    const manual = t
      .ok(recover('spend', { die: 6, manual: 2 }))
      .batches.flatMap((b) => b.events.map((e) => GameEventSchema.parse(e.event)));
    expect(t.state.rng).toEqual(before.rng);
    expect(manual.reduce(applyEvent, before)).toEqual(t.state);
    expect(history('guest')).toEqual(history('host'));
    const shown = (seat: string) =>
      t.session.eventsFor(seat, before.lastSeq).filter((e) => e.watchableRoll);
    expect(shown('guest')).toEqual([]);
    expect(history('host')).toMatchObject([
      {
        private: false,
        item: {
          label: 'spends 1d6 · 2 (own die) · Constitution +2 · restores 4 HP',
          dice: {
            method: 'manual',
            initiatedBy: 'player',
            rawDice: [{ sides: 6, value: 2 }],
            kept: [2],
            modifierTotal: 2,
            total: 4,
          },
        },
      },
    ]);
    // Historical spends omitted the roll record. Replay retains the
    // original label and health change without fabricating faces.
    const old = manual
      .map((e) => {
        if (e.type !== 'RecoveryChanged') return e;
        const { dice: _dice, ...payload } = e.payload;
        return GameEventSchema.parse({ ...e, payload });
      })
      .reduce(applyEvent, before);
    expect(old.creatures).toEqual(t.state.creatures);
    expect(old.transcript.at(-1)?.item).not.toHaveProperty('dice');
    expect(old.transcript.at(-1)?.item).not.toHaveProperty('rollKind');
    t.rejected(recover('spend', { die: 6, seq }), 'not-now');
    expect(info()).toMatchObject({
      short: 'spending',
      missing: 10,
      dice: [{ left: 2 }],
      exhaustion: 2,
    });
    const prior = t.state;
    const events = t
      .ok(recover('spend', { die: 6 }))
      .batches.flatMap((b) => b.events.map((e) => GameEventSchema.parse(e.event)));
    expect(events.filter((e) => e.type === 'RngAdvanced')).toHaveLength(1);
    expect(events.reduce(applyEvent, prior)).toEqual(t.state);
    expect(info().missing).toBeLessThanOrEqual(7);
    const healed = 10 - info().missing;
    expect(shown('host')).toEqual([]);
    expect(shown('guest')).toMatchObject([
      { type: 'RecoveryChanged', payload: { action: 'spend', dice: { total: healed } } },
    ]);
    expect(shown('guest')[0]?.causedBy).toBeUndefined();
    expect(history('guest').at(-1)?.item).toMatchObject({
      dice: {
        method: 'virtual',
        initiatedBy: 'player',
        rawDice: [{ sides: 6, value: healed - 2 }],
        kept: [healed - 2],
        modifierTotal: 2,
        total: healed,
      },
    });
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState().creatures[id]?.hitDiceUsed).toEqual([6, 6]);
    expect(saved.ok && saved.session.getState().transcript).toEqual(t.state.transcript);
    const missing = info().missing;
    t.ok(recover('spend', { die: 6, manual: 6 }));
    expect(history('guest').at(-1)?.item).toMatchObject({
      label: 'spends 1d6 · 6 (own die) · Constitution +2 · restores ' + missing + ' HP',
      dice: { total: 8 },
    });
    expect(info().missing).toBe(0);
    t.rejected(recover('spend', { die: 6 }), 'not-now');
    t.ok(recover('done'));
    t.ok(rest(t, 'begin'));
    t.ok(rest(t, 'finish'));
    expect(info()).toMatchObject({ missing: 0, exhaustion: 1, dice: [{ left: 3 }] });
  });
  it('subtracts Exhaustion once from a committed skill check alongside Guidance', () => {
    const { t } = setup();
    t.ok(
      t.player('host', {
        type: 'SetExhaustion',
        payload: { characterId: 'hero-2', seq: t.state.lastSeq, level: 2 },
      }),
    );
    startFight(t);
    const hero = t.session.projectFor('host').encounter!;
    const spell = hero.spells!.find((s) => s.id === 'guidance')!;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          turnId: hero.turn!.turnId,
          characterId: id,
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          targetId: 'hero-2',
          detail: 'perception',
        },
      }),
    );
    const check = t.declare('guest', 'hero-2', 'insight', [], 'I watch for movement.')!;
    t.ok(
      t.commit(check, {
        ability: 'wisdom',
        skill: 'perception',
        permitted: [],
        outcomes: { success: [], failure: [] },
      }),
    );
    const request = t.record(check).request!;
    expect(request.modifiers.filter((m) => m.label === 'Exhaustion 2')).toEqual([
      { label: 'Exhaustion 2', value: -4, provenance: 'srd-5.2.1' },
    ]);
    const base = request.modifiers
      .filter((m) => m.label !== 'Exhaustion 2')
      .reduce((n, m) => n + m.value, 0);
    t.ok(
      t.roll('guest', check, {
        method: 'manual',
        dice: [
          { sides: 20, value: 10 },
          { sides: 4, value: 3 },
        ],
      }),
    );
    expect(t.record(check).roll?.total).toBe(10 + 3 + base - 4);
  });
  it('subtracts Exhaustion once from the first Concentration save while Blessed', () => {
    // Identical seed, actions and initiative order. Recording Exhaustion consumes no dice.
    function firstSave(level: number) {
      const { t } = setup();
      if (level)
        t.ok(
          t.player('host', {
            type: 'SetExhaustion',
            payload: { characterId: id, seq: t.state.lastSeq, level },
          }),
        );
      startFight(t);
      const fight = t.session.projectFor('host').encounter!;
      const spell = fight.spells!.find((s) => s.id === 'bless')!;
      const actor = { turnId: fight.turn!.turnId, characterId: id };
      t.ok(
        t.player('host', {
          type: 'CombatAction',
          payload: {
            ...actor,
            action: 'cast',
            spellId: spell.id,
            source: spell.source,
            targets: [id],
          },
        }),
      );
      expect(t.state.encounter?.effects?.some((e) => e.kind === 'bless' && e.targetId === id)).toBe(
        true,
      );
      t.ok(t.player('host', { type: 'EndTurn', payload: actor }));
      for (const { event } of t.session.getEventLog()) {
        if (event.type !== 'CombatActionTaken' || event.payload.creatureId !== id) continue;
        const total = /Concentration · Con (-?\d+) vs DC/.exec(event.payload.label);
        if (total) return Number(total[1]);
      }
      throw Error('Expected the caster to take a hit.');
    }
    const healthy = firstSave(0);
    expect(firstSave(2)).toBe(healthy - 4);
  });
  it('requires host confirmation of lethal Exhaustion and reduces initiative, speed and actual attack rolls exactly once', () => {
    const { t } = setup('wizard');
    const level = (level: number, confirmDeath = false, who = 'host') =>
      t.player(who, {
        type: 'SetExhaustion',
        payload: { characterId: id, level, seq: t.state.lastSeq, confirmDeath },
      });
    t.rejected(level(3, false, 'guest'), 'not-authorized');
    t.rejected(level(6), 'not-now');
    t.ok(level(6, true));
    t.rejected(rest(t, 'begin'), 'not-now');
    t.ok(level(2));
    t.ok(t.player('host', { type: 'StartEncounter', payload: { characterId: id } }));
    const modifiers = () =>
      t.state
        .encounter!.roll!.request.modifiers.filter((m) => m.label === 'Exhaustion 2')
        .map((m) => m.value);
    expect(modifiers()).toEqual([-4]);
    while (t.state.encounter?.roll?.kind === 'initiative')
      rollPending(t, d20(t.state.encounter.roll.creatureId === id ? 20 : 1));
    t.rejected(level(0), 'not-now');
    expect(t.state.encounter!.turn!.movementLeftFeet).toBe(20);
    expect(
      t.session.projectFor('host').encounter?.combatants.find((c) => c.creatureId === id)
        ?.conditions,
    ).toContain('Exhaustion 2');
    const turnId = t.state.encounter!.turn!.turnId;
    t.ok(
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId,
          action: 'cast',
          spellId: 'fire-bolt',
          source: 'wizard',
          targetId: 'rat-1',
          level: 0,
        },
      }),
    );
    expect(modifiers()).toEqual([-4]);
  });
  it('opens a separate Hit Dice decision for each Prayer recipient, ending it on combat', () => {
    const { t, begin, finish } = setup();
    t.ok(begin(prayer));
    t.ok(finish());
    for (const who of prayer.targets) expect(t.state.creatures[who]?.shortRest).toBe('spending');
    startFight(t);
    for (const who of prayer.targets) expect(t.state.creatures[who]?.shortRest).toBeUndefined();
  });
  it.each([1, 16, 20])(
    'resolves a melee Shocking Grasp roll of %i and only blocks Opportunity Attacks on a hit (#388)',
    (roll) => {
      const { t, bundle } = setup('wizard-five');
      startFight(t);
      const turn = { characterId: id, turnId: t.state.encounter!.turn!.turnId };
      const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).encounter!;
      const spell = () => view().spells!.find((s) => s.id === 'shocking-grasp')!;
      const cast = () =>
        t.player('host', {
          type: 'CombatAction',
          payload: {
            ...turn,
            action: 'cast',
            source: 'wizard',
            level: 0,
            spellId: 'shocking-grasp',
            targetId: 'rat-1',
          },
        });
      expect(spell().targets).toEqual([]);
      t.rejected(cast(), 'unknown-target');
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { ...turn, destination: { col: 3, row: 1 } },
        }),
      );
      expect(spell().targets).toEqual(['rat-1']);
      expect(spell().halfCoverTargets).toBeUndefined();
      expect(spell().enemyClose).toBeUndefined();
      t.ok(cast());
      expect(t.state.encounter!.roll!.request.terms).toEqual([{ count: 1, sides: 20 }]);
      rollPending(t, d20(roll));
      const hit = roll !== 1;
      const count = roll === 20 ? 4 : 2;
      expect(t.state.encounter!.roll!.request.terms).toEqual([{ count, sides: 8 }]);
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const damage = rollPending(t, {
        method: 'manual',
        dice: Array.from({ length: count }, () => ({ sides: 8 as const, value: 1 })),
      });
      for (const batch of damage.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const encounter = SessionStateSchema.parse(t.state).encounter!;
      expect(encounter.turn!.slotUsed).toBeFalsy();
      expect(t.state.creatures['rat-1']!.expended?.hitPointsLost).toBe(hit ? count : 1);
      expect(
        view()
          .combatants.find((c) => c.creatureId === 'rat-1')!
          .conditions?.includes('Shocking Grasp · No Opportunity Attacks until next turn'),
      ).toBe(hit);
      expect(
        encounter.effects?.some((e) => e.kind === 'reaction' && e.creatureId === 'rat-1'),
      ).toBeFalsy();
      const leave = opportunityAttacks(t.session.world, t.state, t.state.creatures[id]!, [
        { col: 2, row: 1 },
      ]);
      expect(
        leave.events.some((e) => e.type === 'AttackRolled' && e.payload.attackerId === 'rat-1'),
      ).toBe(!hit);
      encounter.order = ['hero-1', 'hero-2', 'rat-1', 'rat-2'];
      const active = (next: string, round: number) =>
        !!effectsAtTurn(encounter, next, round)?.some((e) => e.kind === 'shocking-grasp');
      expect(active('hero-2', encounter.round)).toBe(hit);
      expect(active('rat-1', encounter.round)).toBe(false);
      expect(active('rat-2', encounter.round)).toBe(false);
      encounter.order = ['rat-1', 'hero-1', 'hero-2', 'rat-2'];
      expect(active('rat-2', encounter.round)).toBe(hit);
      expect(active('rat-1', encounter.round + 1)).toBe(false);
    },
  );
  it('uses a familiar for just one Longstrider delivery even at level two (#604)', () => {
    const { t, begin, finish } = setup('stride', true);
    t.ok(begin(summon));
    t.ok(finish());
    startFight(t);
    const view = () => t.session.projectFor('host');
    const spell = view().encounter!.spells!.find((s) => s.id === 'longstrider')!;
    expect(spell.familiarTargets).toContain(id);
    const cast = (targets?: string[]) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: t.state.encounter!.turn!.turnId,
          action: 'cast',
          spellId: spell.id,
          source: spell.source,
          level: 2,
          targetId: id,
          viaFamiliar: true,
          ...(targets ? { targets } : {}),
        },
      });
    t.rejected(cast([id, 'hero-2']), 'not-now');
    expect(view().companions![0]!.reactionReady).toBe(true);
    t.ok(cast());
    expect(view().companions![0]!.reactionReady).toBe(false);
    expect(t.state.encounter!.effects?.filter((e) => e.kind === 'longstrider')).toMatchObject([
      { targetId: id },
    ]);
  });

  it('spends the spirit’s Reaction to deliver the caster’s melee spell attack (#388)', () => {
    const adventure = arena();
    (adventure['placements'] as { cell: number[] }[])[2]!.cell = [3, 1];
    const { t, begin, finish } = setup('wizard-five', true, 1, false, false, adventure);
    t.ok(begin(summon));
    t.ok(finish());
    startFight(t);
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host'));
    const spell = view().encounter!.spells!.find((s) => s.id === 'shocking-grasp')!;
    expect(spell.familiarTargets).toContain('rat-1');
    expect(spell.directTargets).not.toContain('rat-1');
    const cast = (viaFamiliar: boolean) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          characterId: id,
          turnId: t.state.encounter!.turn!.turnId,
          action: 'cast',
          source: spell.source,
          level: 0,
          spellId: spell.id,
          targetId: 'rat-1',
          viaFamiliar,
        },
      });
    t.rejected(cast(false), 'not-now');
    expect(view().companions![0]!.reactionReady).toBe(true);
    t.ok(cast(true));
    expect(view().companions![0]!.reactionReady).toBe(false);
    expect(t.state.encounter!.roll).toMatchObject({
      creatureId: id,
      kind: 'attack',
      attackId: 'shocking-grasp',
    });
    rollPending(t, d20(16));
    expect(t.state.encounter!.effects).toContainEqual(
      expect.objectContaining({ kind: 'shocking-grasp', creatureId: id, targetId: 'rat-1' }),
    );
  });
  it('reaches an unarmored ally only through the familiar and pays both costs exactly once', () => {
    const { t, begin, finish, bundle } = setup('wizard', true, 1, false, true);
    const targetId = 'hero-2';
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host'));
    t.ok(begin(summon));
    t.ok(finish());
    startFight(t);
    const turnId = t.state.encounter!.turn!.turnId;
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: id, turnId, destination: { col: 3, row: 2 } },
      }),
    );
    const armor = view().encounter!.spells!.find((s) => s.id === 'mage-armor')!;
    expect(armor.targets).toContain(targetId);
    expect(armor.directTargets).not.toContain(targetId);
    expect(armor.familiarTargets).toContain(targetId);
    const cast = (viaFamiliar: boolean) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          spellId: armor.id,
          source: armor.source,
          characterId: id,
          level: 1,
          targetId,
          turnId,
          viaFamiliar,
        },
      });
    const seq = t.state.lastSeq;
    t.rejected(cast(false), 'not-now');
    expect(t.state.lastSeq).toBe(seq);
    expect(view().encounter!.turn!.actionUsed).toBe(false);
    expect(view().companions![0]!.reactionReady).toBe(true);
    expect(t.state.creatures[id]?.expended?.spellSlots['1']).toBeUndefined();
    t.ok(cast(true));
    expect(t.state.creatures[targetId]?.mageArmor).toBe(true);
    expect(t.state.creatures[id]?.mageArmor).toBeFalsy();
    expect(t.state.creatures[id]?.expended?.spellSlots).toEqual({ '1': 1 });
    expect(view().encounter!.turn).toMatchObject({ actionUsed: true, slotUsed: true });
    expect(view().companions![0]!.reactionReady).toBe(false);
    expect(view().companions![0]!.senses?.active).toBe(false);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.projectFor('host').companions![0]!.reactionReady).toBe(false);
    expect(saved.ok && saved.session.getState().creatures[targetId]?.mageArmor).toBe(true);
  });
  it('limits familiar perception to the owner and separates the summoner bonus from the spirit reaction', () => {
    const { t, begin, finish, bundle } = setup('wizard', true);
    t.ok(begin(summon));
    t.ok(finish());
    const pet = () => PlayerViewSchema.parse(t.session.projectFor('host')).companions![0]!;
    const spirit = pet().entityId!;
    const duringAnswer = {
      ...t.state,
      attention: {
        adjudicationId: 1,
        actorId: id,
        phase: 'presenting' as const,
        presentationDeadlineAt: null,
      },
    };
    expect(
      companionFor(t.session.world, duringAnswer, t.state.creatures[id]!)?.senses?.available,
    ).toBe(true);
    expect(companionFor(t.session.world, duringAnswer, t.state.creatures[id]!)?.steps).toEqual([]);
    expect(pet().senses?.visible).toBeUndefined();
    t.rejected(order(t, 'senses', {}, 'guest'), 'not-authorized');
    t.ok(order(t, 'senses'));
    expect(pet().senses).toMatchObject({
      active: true,
      special: 'Darkvision 120 ft',
      canHear: true,
      canSee: true,
    });
    expect(pet().senses?.visible?.length).toBeGreaterThan(0);
    expect(t.session.projectFor('guest').companions?.some((c) => c.characterId === id)).toBeFalsy();
    t.ok(order(t, 'release-senses'));
    expect(pet().senses?.visible).toBeUndefined();
    t.ok(order(t, 'senses'));
    startFight(t);
    expect(pet().senses?.active).toBe(false);
    t.ok(order(t, 'senses'));
    expect(t.state.encounter!.turn).toMatchObject({ actionUsed: false, bonusUsed: true });
    t.rejected(order(t, 'senses'), 'not-now');
    const turnId = t.state.encounter!.turn!.turnId;
    const cast = (spellId: string, targetId: string) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          spellId,
          source: 'wizard',
          level: 1,
          targetId,
          turnId,
          characterId: id,
          viaFamiliar: true,
        },
      });
    t.rejected(cast('magic-missile', 'rat-1'), 'not-now');
    t.rejected(cast('mage-armor', 'hero-2'), 'not-now');
    expect(pet().reactionReady).toBe(true);
    t.ok(cast('mage-armor', id));
    expect(t.state.creatures[id]?.mageArmor).toBeTruthy();
    expect(t.state.creatures[id]?.expended?.spellSlots).toEqual({ '1': 1 });
    expect(pet().reactionReady).toBe(false);
    // Step between the spirit and the oncoming foes.
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: id, turnId, destination: { col: 3, row: 2 } },
      }),
    );
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.projectFor('host').companions![0]!.senses?.active).toBe(true);
    untilTurnOf(t, spirit);
    expect(pet().reactionReady).toBe(true);
    expect(pet().senses?.active).toBe(true);
    t.ok(order(t, 'end'));
    untilTurnOf(t, id);
    expect(pet().senses?.active).toBe(false);
  });
  it('interrupts a rest on damage, preserves light activity and offers dice after a qualifying hour', () => {
    const { t, begin, finish } = setup();
    const hour = () =>
      t.player('host', {
        type: 'Recover',
        payload: { characterId: id, seq: t.state.lastSeq, action: 'begin' },
      });
    const wound = (expended: number) =>
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: id, resource: { kind: 'hit-points' }, expended },
      });
    t.ok(hour());
    t.ok(begin(mending));
    t.ok(finish());
    expect(t.state.creatures[id]?.shortRest).toBe('resting');
    t.ok(wound(4));
    expect(t.state.creatures[id]?.shortRest).toBeUndefined();
    t.ok(hour());
    t.ok(wound(3));
    expect(t.state.creatures[id]?.shortRest).toBe('resting');
    t.ok(begin(prayer));
    t.ok(finish(false));
    expect(t.state.creatures[id]?.shortRest).toBeUndefined();
    t.ok(rest(t, 'begin'));
    t.ok(wound(8));
    expect(t.state.creatures[id]?.resting?.interrupted).toBe(true);
    t.ok(rest(t, 'extend', { restedHour: true }));
    expect(t.state.creatures[id]?.shortRest).toBe('spending');
    t.ok(
      t.player('host', {
        type: 'Recover',
        payload: { characterId: id, action: 'spend', die: 8, manual: 1, seq: t.state.lastSeq },
      }),
    );
    expect(t.state.creatures[id]?.resting?.hours).toBe(9);
  });
  it('recovers HP, slots and prayer eligibility only after completing a current Long Rest', () => {
    const { t, begin, finish, bundle } = setup();
    t.ok(begin(prayer));
    t.ok(finish());
    t.ok(
      t.player('host', {
        type: 'CorrectCharacterResource',
        payload: { characterId: id, resource: { kind: 'hit-points' }, expended: 6 },
      }),
    );
    t.rejected(rest(t, 'begin', {}, 'guest'), 'not-authorized');
    t.ok(rest(t, 'begin'));
    const pending = t.state.creatures[id]!.resting!;
    expect(pending.hours).toBe(8);
    t.rejected(begin(prayer), 'not-now');
    t.ok(rest(t, 'extend'));
    expect(t.state.creatures[id]?.resting?.hours).toBe(9);
    t.rejected(rest(t, 'finish', { restId: pending.restId }), 'not-now');
    expect(t.state.creatures[id]?.expended?.hitPointsLost).toBe(6);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(saved.ok && saved.session.getState().creatures[id]?.resting?.hours).toBe(9);
    t.ok(rest(t, 'finish'));
    expect(t.state.creatures[id]?.expended).toBeUndefined();
    expect(t.state.creatures[id]?.prayerReceived).toBeUndefined();
    expect(t.state.creatures['hero-2']?.prayerReceived).toBe(true);
    t.rejected(rest(t, 'begin'), 'not-now');
    t.ok(begin({ ...prayer, targets: [id] }));
    t.ok(finish(false));
    t.ok(rest(t, 'begin', { elapsed16: true }));
    startFight(t);
    expect(t.state.creatures[id]?.resting?.interrupted).toBe(true);
    t.rejected(rest(t, 'finish'), 'not-now');
    t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
    t.rejected(rest(t, 'finish'), 'not-now');
    t.ok(rest(t, 'extend', { restedHour: true }));
    expect(t.state.creatures[id]?.resting?.hours).toBe(9);
    t.ok(rest(t, 'finish'));
  });
  it.each([true, false])(
    'reports the remaining incense after interruption and completion, starting gear=%s',
    (starting) => {
      const { t, begin, finish } = setup('wizard', starting);
      const balances = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who)).creatures.find((c) => c.entityId === id)!
          .spellSupplies;
      if (!starting) {
        expect(balances()).toBeUndefined();
        t.ok(order(t, 'incense'));
      }
      t.rejected(order(t, 'incense'), 'not-now');
      const stock = { item: 'incense', ...(starting ? { index: 1 } : {}) };
      expect(balances()).toEqual([{ ...stock, remaining: 1 }]);
      expect(balances('guest')).toBeUndefined();
      t.ok(begin(summon));
      t.ok(finish(false));
      expect(balances()).toEqual([{ ...stock, remaining: 1 }]);
      t.ok(begin(summon));
      t.ok(finish());
      expect(balances()).toEqual([{ ...stock, remaining: 0 }]);
      t.ok(order(t, 'incense'));
      t.rejected(order(t, 'incense'), 'not-now');
      expect(balances()).toEqual([
        ...(starting ? [{ ...stock, remaining: 0 }] : []),
        { item: 'incense', remaining: 1 },
      ]);
      expect(balances('guest')).toBeUndefined();
    },
  );
  it('keeps a single movable spirit through Trance, saves, dismissal and recall without refunding incense', () => {
    const { t, begin, finish, bundle } = setup('wizard');
    t.rejected(order(t, 'incense', {}, 'guest'), 'not-authorized');
    t.ok(order(t, 'incense'));
    t.rejected(order(t, 'incense'), 'not-now');
    t.ok(begin({ ...summon, ritual: false }));
    t.ok(finish());
    const view = () => PlayerViewSchema.parse(t.session.projectFor('host')).companions![0]!;
    const spirit = view();
    expect(spirit.speed).toBe(60);
    expect(spirit.feet).toBeLessThanOrEqual(10);
    expect(t.session.projectFor('guest').companions).toEqual([]);
    const direction = spirit.steps[0] as 'east';
    expect(direction).toBeTruthy();
    const seq = t.state.lastSeq,
      prior = t.state.creatures[spirit.entityId!]!.position;
    t.rejected(order(t, 'move', { direction, feet: 65 }), 'not-now');
    t.rejected(order(t, 'move', { direction }, 'guest'), 'not-authorized');
    t.ok(order(t, 'move', { direction }));
    t.rejected(order(t, 'move', { direction, seq }), 'not-now');
    expect(t.state.creatures[spirit.entityId!]!.position).not.toEqual(prior);
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.projectFor('host').companions?.[0]).toEqual(view());
    t.ok(order(t, 'dismiss'));
    expect(view().entityId).toBeUndefined();
    t.ok(order(t, 'return'));
    t.rejected(order(t, 'return'), 'not-now');
    expect(Object.values(t.state.creatures).filter((c) => c.familiarOf === id)).toHaveLength(1);
    t.ok(rest(t, 'begin'));
    expect(t.state.creatures[id]?.resting?.hours).toBe(4);
    t.ok(rest(t, 'finish'));
    expect(t.state.creatures[id]?.spentInitiate).toBeUndefined();
    expect(t.state.creatures[id]?.incenseSpent).toBe(1);
    t.rejected(begin(summon), 'not-now');
  });
  it.each([true, false])(
    'a familiar distracts for one allied roll or until its next turn, attack = %s',
    (attack) => {
      const { t, begin, finish } = setup('wizard', true);
      t.ok(begin(summon));
      t.ok(finish());
      const view = () => t.session.projectFor('host').companions![0]!;
      const entityId = view().entityId!;
      const targetId = 'rat-1';
      startFight(t);
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { characterId: id, ...turnOf(t, id), destination: { col: 2, row: 3 } },
        }),
      );
      untilTurnOf(t, entityId);
      expect(view().helpTargets).toEqual([]);
      t.rejected(order(t, 'help', { targetId }), 'not-now');
      t.ok(order(t, 'move', { direction: 'east' }));
      t.rejected(order(t, 'help', { targetId }, 'guest'), 'not-authorized');
      t.rejected(order(t, 'help', { targetId: id }), 'not-now');
      expect(view().helpTargets).toContain(targetId);
      t.ok(order(t, 'help', { targetId }));
      expect(view().helpTargets).toBeUndefined();
      t.rejected(order(t, 'help', { targetId }), 'not-now');
      t.rejected(order(t, 'dodge'), 'not-now');
      const helped = () =>
        !!t.state.encounter?.effects?.some(
          (e) => e.kind === 'help' && e.creatureId === entityId && e.targetId === targetId,
        );
      expect(helped()).toBe(true);
      t.ok(order(t, 'move', { direction: 'southwest', feet: 10 }));
      t.ok(order(t, 'end'));
      if (attack) {
        untilTurnOf(t, 'hero-2');
        const payload = { characterId: 'hero-2', turnId: t.state.encounter!.turn!.turnId };
        t.ok(
          t.player('guest', {
            type: 'MoveCharacter',
            payload: { ...payload, destination: { col: 2, row: 1 } },
          }),
        );
        t.ok(
          t.player('guest', {
            type: 'CombatAttack',
            payload: { ...payload, attackId: 'longsword', targetId },
          }),
        );
        expect(t.state.encounter!.roll!.request.edges).toContainEqual(
          expect.objectContaining({ label: 'Help', effect: 'advantage' }),
        );
        rollPending(t, {
          method: 'manual',
          dice: [
            { sides: 20, value: 1 },
            { sides: 20, value: 1 },
          ],
        });
      } else {
        expect(helped()).toBe(true);
        untilTurnOf(t, entityId);
        expect(view().turn).toBe(true);
      }
      expect(helped()).toBe(false);
    },
  );
  it('sends an owl through a visible ally to open ground at the shown price (#426)', () => {
    const data = arena();
    const slots = data.placements as { cell: number[] }[];
    slots[0]!.cell = [2, 2];
    slots[1]!.cell = [2, 1];
    slots[2]!.cell = [6, 1];
    slots[3]!.cell = [6, 3];
    const [location] = data.locations as { map: Record<string, unknown> }[];
    location!.map.difficultTerrain = [[2, 1]];
    const { t, begin, finish, bundle } = setup('wizard', true, 1, false, false, data);
    t.ok(begin(summon));
    t.ok(finish());
    const pet = () => PlayerViewSchema.parse(t.session.projectFor('host')).companions![0]!;
    const east = () => pet().passages?.find((p) => p.direction === 'east');
    const entityId = pet().entityId!;
    expect(east()).toEqual({ direction: 'east', distance: 10, cost: 10 });
    expect(pet().steps).not.toContain('east');
    t.rejected(order(t, 'move', { direction: 'east' }), 'not-now');
    const move = { direction: 'east', feet: 10 } as const;
    t.rejected(order(t, 'move', move, 'guest'), 'not-authorized');
    t.rejected(order(t, 'move', { ...move, seq: 0 }), 'not-now');
    const blocked = SessionStateSchema.parse(t.state);
    blocked.creatures['rat-1']!.position = positionForAnchor({ col: 3, row: 1 }, 1, 0);
    expect(
      companionFor(t.session.world, blocked, blocked.creatures[id]!)!.passages?.some(
        (p) => p.direction === 'east',
      ),
    ).not.toBe(true);
    t.ok(order(t, 'move', move));
    expect(pet().passages).toContainEqual({ direction: 'west', distance: 10, cost: 10 });
    expect(t.session.projectFor('guest').companions).toEqual([]);
    startFight(t, { 'hero-1': 1, 'hero-2': 1, [entityId]: 20 });
    if (!pet().turn) untilTurnOf(t, entityId);
    const back = { direction: 'west', feet: 10 } as const;
    expect(pet().passages).toContainEqual({ direction: 'west', distance: 10, cost: 15 });
    const short = SessionStateSchema.parse(t.state);
    short.encounter!.turn!.movementLeftFeet = 10;
    expect(
      companionFor(t.session.world, short, short.creatures[id]!)!.passages?.some(
        (p) => p.direction === 'west',
      ),
    ).not.toBe(true);
    const speed = pet().speed!;
    t.rejected(order(t, 'move', { direction: 'west', feet: 5 }), 'not-now');
    t.ok(order(t, 'move', back));
    expect(pet().speed).toBe(speed - 15);
    expect(east()).toEqual({ direction: 'east', distance: 10, cost: 15 });
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restored.ok && restored.session.projectFor('host').companions?.[0]).toEqual(pet());
  });
  it('prices familiar steps on explored terrain, charges only in combat and keeps prices with the owner', () => {
    const arenaData = arena();
    const [location] = arenaData.locations as { map: Record<string, unknown> }[];
    location!.map.difficultTerrain = [1, 2, 3].flatMap((row) => [1, 2, 3].map((col) => [col, row]));
    const { t, begin, finish, bundle } = setup('wizard', true, 1, false, false, arenaData);
    t.ok(begin(summon));
    t.ok(finish());
    const pet = () => PlayerViewSchema.parse(t.session.projectFor('host')).companions![0]!;
    const entityId = pet().entityId!;
    expect(pet().steps.length).toBeGreaterThan(0);
    expect(pet().stepCosts).toBeUndefined();
    startFight(t);
    if (!pet().turn) untilTurnOf(t, entityId);
    const before = pet();
    expect(before.turn).toBe(true);
    expect(t.session.projectFor('guest').companions).toEqual([]);
    const direction = before.steps[0] as 'east';
    expect(before.stepCosts).toContainEqual({ direction, feet: 10 });
    const short = SessionStateSchema.parse(t.state);
    const combat = short.encounter!;
    const turn = combat.turn!;
    turn.movementLeftFeet = 5;
    const preview = () => companionFor(t.session.world, short, short.creatures[id]!)!;
    expect(preview().steps).not.toContain(direction);
    expect(preview().stepCosts).toContainEqual({ direction, feet: 10 });
    turn.movementLeftFeet = 20;
    combat.effects = [{ kind: 'prone', creatureId: entityId, targetId: entityId, round: 1 }];
    expect(preview().stepCosts).toContainEqual({ direction, feet: 15 });
    combat.roll = {
      rollId: 1,
      kind: 'attack',
      creatureId: id,
      deadlineAt: null,
      request: { purpose: 'attack', terms: [{ count: 1, sides: 20 }], modifiers: [] },
    };
    expect(preview().steps).toEqual([]);
    expect(preview().stepCosts).toBeUndefined();
    t.ok(order(t, 'move', { direction }));
    expect(pet().speed).toBe(before.speed! - 10);
    const restore = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    expect(restore.ok && restore.session.projectFor('host').companions?.[0]).toEqual(pet());
  });
  it('restrains a familiar without removing its other orders or the movement already earned (#621)', () => {
    const { t, begin, finish } = setup('wizard', true);
    t.ok(begin(summon));
    t.ok(finish());
    const view = () => t.session.projectFor('host').companions![0]!;
    const targetId = view().entityId!;
    startFight(t);
    if (!view().turn) untilTurnOf(t, targetId);
    const hold = (active: boolean) =>
      t.player('host', {
        type: 'SetCombatCondition',
        payload: {
          turnId: t.state.encounter!.turn!.turnId,
          condition: 'restrained',
          targetId,
          active,
        },
      });
    const available = view().speed;
    const direction = view().steps[0] as 'north';
    t.ok(hold(true));
    expect(view()).toMatchObject({ speed: 0, turn: true, steps: [] });
    for (const a of ['dash', 'dodge'] as const) t.rejected(order(t, a), 'not-now');
    t.rejected(order(t, 'move', { direction }), 'not-now');
    t.ok(order(t, 'disengage'));
    t.ok(hold(false));
    expect(view().speed).toBe(available);
  });
  it('gives the owl its own initiative and movement without giving it a weapon or the owner another action', () => {
    const { t, begin, finish } = setup('wizard', true);
    t.ok(begin(summon));
    t.ok(finish());
    const view = () => t.session.projectFor('host').companions![0]!;
    const entityId = view().entityId!;
    startFight(t);
    expect(t.state.encounter?.order).toContain(entityId);
    if (!view().turn) {
      t.rejected(order(t, 'dash'), 'not-now');
      untilTurnOf(t, entityId);
    }
    expect(view().turn).toBe(true);
    t.ok(order(t, 'dash'));
    expect(view().speed).toBe(120);
    t.rejected(order(t, 'dodge'), 'not-now');
    t.rejected(order(t, 'incense'), 'not-now');
    t.ok(order(t, 'move', { direction: view().steps[0] as 'north' }));
    expect(view().speed).toBe(115);
    t.ok(order(t, 'end'));
    expect(t.state.encounter?.turn?.creatureId).not.toBe(entityId);
  });
  it('does not offer Help for an attack when the only available ally is a familiar', () => {
    const { t, begin, finish } = setup('wizard', true);
    t.ok(begin(summon));
    t.ok(finish());
    t.ok(
      t.player('guest', {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-2', resource: { kind: 'hit-points' }, expended: 12 },
      }),
    );
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: id, destination: { col: 3, row: 2 } },
      }),
    );
    startFight(t);
    const turn = t.session.projectFor('host').encounter!.turn!;
    expect(turn.creatureId).toBe(id);
    expect(turn.hasAttackAlly).toBe(false);
    t.rejected(
      t.player('host', {
        type: 'CombatAction',
        payload: { action: 'help', characterId: id, targetId: 'rat-1', turnId: turn.turnId },
      }),
      'not-now',
    );
    expect(t.state.encounter?.turn?.actionUsed).toBe(false);
  });
  it('removes a defeated familiar from the board and lets combat continue', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { t, begin, finish } = setup('wizard', true, seed);
      t.ok(begin(summon));
      t.ok(finish());
      const spirit = t.session.projectFor('host').companions![0]!;
      t.ok(order(t, 'move', { direction: 'east' }));
      startFight(t);
      for (let step = 0; step < 7 && t.state.encounter; step++) {
        if (!t.state.creatures[id]?.familiar) {
          expect(t.state.encounter?.effects?.some((e) => e.kind === 'familiar-senses')).toBeFalsy();
          const view = t.session.projectFor('host');
          expect(view.companions).toEqual([]);
          expect(view.creatures.map((c) => c.entityId)).not.toContain(spirit.entityId);
          expect(view.encounter?.combatants.map((c) => c.creatureId)).not.toContain(
            spirit.entityId,
          );
          expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual(
            [],
          );
          t.ok(t.player('host', { type: 'EndEncounter', payload: { encounterId: 'rats' } }));
          expect(t.state.creatures[spirit.entityId!]).toBeUndefined();
          t.rejected(order(t, 'return'), 'not-now');
          return;
        }
        const turn = t.state.encounter.turn!;
        if (
          turn.creatureId === id &&
          t.session.projectFor('host').companions?.[0]?.senses?.available
        )
          t.ok(order(t, 'senses'));
        if (turn.creatureId === spirit.entityId) t.ok(order(t, 'end'));
        else
          t.ok(
            t.player(PLAYER_OF[turn.creatureId]!, {
              type: 'EndTurn',
              payload: { characterId: turn.creatureId, turnId: turn.turnId },
            }),
          );
      }
    }
    throw Error('No familiar took damage');
  });
  function prepare(t: Table, spellId: string) {
    t.ok(rest(t, 'begin'));
    const { key, ids } = t.session.projectFor('host').camps![0]!.preparation!;
    t.rejected(
      rest(t, 'finish', { preparation: { key, ids: ['wish', ...ids.slice(1)] } }),
      'not-now',
    );
    t.ok(rest(t, 'finish', { preparation: { key, ids: [spellId, ...ids.slice(1)] } }));
    startFight(t);
    const s = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === spellId)!;
    return (detail?: string) =>
      t.player('host', {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          characterId: id,
          turnId: t.state.encounter!.turn!.turnId,
          detail,
          targetId: 'rat-1',
          spellId,
          source: s.source,
          level: s.level,
        },
      });
  }
  it('prepares Inflict Wounds over a Long Rest and downs a foe at touch range (#510)', () => {
    const adventure = arena();
    (adventure.placements as { cell: number[] }[])[2]!.cell = [2, 2];
    const { t } = setup('cleric', false, 1, false, false, adventure);
    const cast = prepare(t, 'inflict-wounds');
    t.ok(cast());
    const result = rollPending(t, {
      method: 'manual',
      dice: [
        { sides: 10, value: 10 },
        { sides: 10, value: 10 },
      ],
    });
    const events = result.batches.flatMap((b) =>
      b.events.map((e) => GameEventSchema.parse(e.event)),
    );
    expect(
      events.some(
        (e) => e.type === 'DamageDealt' && e.payload.targetId === 'rat-1' && e.payload.down,
      ),
    ).toBe(true);
    expect(t.state.creatures[id]?.expended?.spellSlots['1']).toBe(1);
  });
  it.each(['blinded', 'deafened'])(
    'inflicts %s on a failed save and repeats the save on the affected turn',
    (kind) => {
      let applied = false,
        resisted = false;
      for (let seed = 1; seed <= 24; seed++) {
        const { t } = setup('cleric', false, seed);
        const cast = prepare(t, 'blindness-deafness');
        t.rejected(cast('paralyzed'), 'not-now');
        t.ok(cast(kind));
        expect(t.state.creatures[id]?.expended?.spellSlots['2']).toBe(1);
        if (!t.state.encounter?.effects?.some((e) => e.kind === kind)) {
          resisted = true;
          continue;
        }
        applied = true;
        expect(t.state.encounter.effects).toContainEqual(
          expect.objectContaining({
            kind,
            source: 'blindness-deafness',
            targetId: 'rat-1',
            duration: 10,
          }),
        );
        t.ok(
          t.player('host', {
            type: 'EndTurn',
            payload: { characterId: id, turnId: t.state.encounter.turn!.turnId },
          }),
        );
        untilTurnOf(t, id);
        const labels = t.state.transcript.flatMap(({ item }) =>
          item.kind === 'combat-action' &&
          item.creatureId === 'rat-1' &&
          item.label.startsWith('end of turn')
            ? [item.label]
            : [],
        );
        expect(labels).toHaveLength(1);
        expect(
          t.state.transcript.some(
            ({ item }) =>
              item.kind === 'combat-action' &&
              item.label === labels[0] &&
              item.rollKind === 'save' &&
              item.dice?.rawDice[0]?.sides === 20,
          ),
        ).toBe(true);
        expect(!!t.state.encounter?.effects?.some((e) => e.kind === kind)).toBe(
          labels[0]!.includes('still '),
        );
        if (resisted) break;
      }
      expect([applied, resisted]).toEqual([true, true]);
    },
  );
  it.each(['hold-person', 'blindness-deafness'])(
    'uses the concentration still in force at the initial %s save (#701)',
    (spellId) => {
      const { t, bundle } = setup('cleric', false, 1, true, true);
      prepare(t, spellId);
      const spell = t.session.projectFor('host').encounter!.spells!.find((s) => s.id === spellId)!;
      const resolve = (...casters: string[]) => {
        const before = SessionStateSchema.parse(t.state);
        before.encounter!.effects = casters.map((creatureId) => ({
          kind: 'bane' as const,
          creatureId,
          targetId: 'rat-1',
          duration: 10,
          round: before.encounter!.round,
          concentration: true,
        }));
        const session = createGameSession(t.session.world, before);
        const die = (seat: string) =>
          PlayerViewSchema.parse(session.projectFor(seat)).encounter!.combatants.find(
            (row) => row.creatureId === 'rat-1',
          )?.retainedRollEffect;
        // The acting player learns only whether the die remains. The
        // result cannot depend on which source appears first in the list.
        expect(die('host')).toBe(
          casters.includes(id) && casters.includes('hero-2') ? 'bane' : undefined,
        );
        expect(die('guest')).toBeUndefined();
        const cast = (level: number) =>
          session.submit(
            playerIssuer('host'),
            {
              id: 'condition-' + level,
              type: 'CombatAction',
              payload: {
                characterId: id,
                turnId: before.encounter!.turn!.turnId,
                action: 'cast',
                spellId,
                targetId: 'rat-1',
                source: spell.source,
                level,
                ...(spellId === 'blindness-deafness' ? { detail: 'blinded' } : {}),
              },
            },
            t.now,
          );
        t.rejected(cast(1), 'not-now');
        expect(session.getState()).toEqual(before);
        const result = t.ok(cast(2));
        const after = session.getState();
        const events = result.batches.flatMap((b) => b.events.map((r) => r.event));
        expect(events.reduce(applyEvent, before)).toEqual(after);
        expect(after.creatures[id]?.expended?.spellSlots['2']).toBe(1);
        expect(after.encounter!.turn).toMatchObject({ actionUsed: true, slotUsed: true });
        const restored = restoreSession(
          JSON.parse(JSON.stringify(createSaveFile(session))),
          bundle,
        );
        expect(restored.ok && restored.session.getState()).toEqual(after);
        const saves = events.flatMap((e) =>
          e.type === 'CombatActionTaken' &&
          e.payload.label.startsWith(
            spellId === 'hold-person' ? 'Wisdom save ' : 'Constitution save ',
          )
            ? [e.payload.label]
            : [],
        );
        expect(saves).toHaveLength(1);
        const record = after.transcript.flatMap(({ item }) =>
          item.kind === 'combat-action' && item.label === saves[0] && item.rollKind === 'save'
            ? [item.dice!]
            : [],
        );
        expect(record).toHaveLength(1);
        const dice = record[0]!;
        const penalty = after.encounter!.effects?.some((e) => e.kind === 'bane');
        expect(dice.rawDice.map((d) => d.sides)).toEqual(penalty ? [20, 4] : [20]);
        expect(!!dice.bane).toBe(!!penalty);
        expect(dice.total).toBe(dice.kept[0]! - (dice.kept[1] ?? 0) + dice.modifierTotal);
        return {
          roll: { rng: after.rng, saves },
          sources:
            after.encounter!.effects?.filter((e) => e.kind === 'bane').map((e) => e.creatureId) ??
            [],
        };
      };
      const clear = resolve(),
        own = resolve(id),
        other = resolve('hero-2'),
        both = resolve(id, 'hero-2');
      expect(other.roll.rng).not.toEqual(clear.roll.rng);
      expect(own.roll).toEqual(spellId === 'hold-person' ? clear.roll : other.roll);
      expect(own.sources).toEqual(spellId === 'hold-person' ? [] : [id]);
      expect(both.roll).toEqual(other.roll);
      expect(resolve('hero-2', id).roll).toEqual(other.roll);
      expect(both.sources).toEqual(spellId === 'hold-person' ? ['hero-2'] : [id, 'hero-2']);
    },
  );

  it('restricts Hold Person to Humanoids and marks a failed save as concentration', () => {
    const wrong = setup();
    wrong.t.rejected(prepare(wrong.t, 'hold-person')(), 'not-now');
    expect(wrong.t.state.creatures[id]?.expended?.spellSlots['2']).toBeUndefined();
    for (let seed = 1; seed <= 12; seed++) {
      const { t } = setup('cleric', false, seed, true);
      const cast = prepare(t, 'hold-person');
      t.ok(cast());
      if (t.state.encounter?.effects?.length) {
        expect(t.state.encounter.effects).toContainEqual(
          expect.objectContaining({
            kind: 'paralyzed',
            source: 'hold-person',
            targetId: 'rat-1',
            concentration: true,
          }),
        );
        expect(t.session.projectFor('host').encounter!.turn?.concentrationDetail).toEqual({
          name: 'Hold Person',
          rounds: 10,
        });
        const details = (seat: string) =>
          t.session
            .projectFor(seat)
            .encounter!.combatants.flatMap((row) =>
              row.concentrationDetail ? [row.concentrationDetail] : [],
            );
        expect(details('host')).toEqual([{ name: 'Hold Person', rounds: 10 }]);
        expect(details('guest')).toEqual([]);
        return;
      }
    }
    throw Error('No failed save');
  });
  it.each([1, 17])(
    'Ray of Sickness poisons only on a hit (d20 %i), through the end of the next caster turn',
    (value) => {
      const { t } = setup('wizard');
      t.ok(prepare(t, 'ray-of-sickness')());
      rollPending(t, d20(value));
      const poisoned = () =>
        !!t.state.encounter?.effects?.some((e) => e.kind === 'poisoned' && e.targetId === 'rat-1');
      expect(poisoned()).toBe(value === 17);
      if (value === 1) return;
      rollPending(t, {
        method: 'manual',
        dice: [
          { sides: 8, value: 1 },
          { sides: 8, value: 1 },
        ],
      });
      const end = () =>
        t.ok(
          t.player('host', {
            type: 'EndTurn',
            payload: { characterId: id, turnId: t.state.encounter!.turn!.turnId },
          }),
        );
      end();
      untilTurnOf(t, id);
      expect(poisoned()).toBe(true);
      end();
      expect(poisoned()).toBe(false);
    },
  );
  describe('Ritual Adept (#350)', () => {
    function reader(book = true, initiate = false) {
      const base = wizard.character;
      const choices = base.choices;
      const hero = {
        ...wizard,
        id: 'hero',
        character: {
          ...base,
          equipment: book ? [{ item: 'spellbook' }] : [],
          choices: {
            ...choices,
            'wizard.spellbook': choices['wizard.spellbook'].map((spell) =>
              spell === 'sleep' ? 'find-familiar' : spell,
            ),
            'background.feat.spell': [initiate ? 'find-familiar' : 'protection-from-evil-and-good'],
          },
        },
      };
      const bundle = content({ creatures: [hero] });
      const t = table(1, bundle);
      const options = (who = 'host') =>
        PlayerViewSchema.parse(t.session.projectFor(who))
          .extendedBooks?.find((b) => b.characterId === id)
          ?.spells.filter((s) => s.id === 'find-familiar') ?? [];
      const begin = (ritual = true, who = 'host') =>
        t.player(who, {
          type: 'BeginCasting',
          payload: {
            characterId: id,
            seq: t.state.lastSeq,
            choice: { spellId: 'find-familiar', familiar: { form: 'owl', spirit: 'fey' }, ritual },
          },
        });
      const finish = (complete: boolean) =>
        t.player('host', {
          type: 'FinishCasting',
          payload: { characterId: id, castingId: t.state.casting!.castingId, complete },
        });
      return { t, bundle, options, begin, finish };
    }
    it('offers the unprepared ritual only with a carried book, without exposing the list', () => {
      const missing = reader(false);
      expect(missing.options()).toEqual([]);
      missing.t.rejected(order(missing.t, 'incense'), 'not-now');
      missing.t.rejected(missing.begin(), 'not-now');
      const { t, options, begin } = reader();
      expect(options('guest')).toEqual([]);
      expect(options()[0]?.unavailable).toContain('incense');
      t.rejected(begin(), 'not-now');
      t.ok(order(t, 'incense'));
      expect(options()).toMatchObject([{ source: 'wizard', ritualOnly: true, slots: [] }]);
      expect(
        combatLoadout(t.session.world, t.state.creatures[id]!).spells.some(
          (s) => s.option.id === 'find-familiar',
        ),
      ).toBe(false);
      t.rejected(begin(true, 'guest'), 'not-authorized');
      t.rejected(begin(false), 'not-now');
      expect(t.state.casting).toBeUndefined();
    });
    it('replays completion after an interruption without a slot or a change in preparation', () => {
      const { t, bundle, options, begin, finish } = reader();
      t.ok(order(t, 'incense'));
      t.ok(begin());
      expect(t.state.casting!.minutes).toBe(70);
      t.ok(finish(false));
      expect(t.state.creatures[id]!.incenseSpent).toBeUndefined();
      t.ok(begin());
      const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!saved.ok) throw Error(saved.problems.join(', '));
      const result = t.ok(finish(true));
      for (const batch of result.batches) saved.session.replay(batch);
      expect(saved.session.getState()).toEqual(t.state);
      const hero = t.state.creatures[id]!;
      expect(hero).toMatchObject({ familiar: summon.familiar, incenseSpent: 1 });
      expect(hero.expended?.spellSlots['1']).toBeUndefined();
      expect(hero.spentInitiate).toBeUndefined();
      expect(hero.preparation).toBeUndefined();
      expect(options()[0]?.unavailable).toContain('incense');
    });
    it('keeps an existing Magic Initiate option instead of duplicating the book spell', () => {
      const { t, options, begin } = reader(true, true);
      t.ok(order(t, 'incense'));
      expect(options()).toMatchObject([{ freeInitiate: true }]);
      expect(options()[0]?.ritualOnly).toBeUndefined();
      t.ok(begin(false));
      expect(t.state.casting!.minutes).toBe(60);
    });
  });
  it('uses Magic Initiate and the material on a nonritual familiar, and no slot', () => {
    const { t, begin, finish } = setup('wizard', true);
    t.ok(begin({ ...summon, ritual: false }));
    expect(t.state.casting?.minutes).toBe(60);
    t.ok(finish());
    expect(t.state.creatures[id]?.incenseSpent).toBe(1);
    expect(t.state.creatures[id]?.spentInitiate).toHaveLength(1);
    expect(t.state.creatures[id]?.expended?.spellSlots['1']).toBeUndefined();
  });
  it('requires an actual consumed material even for rituals and keeps a single familiar', () => {
    const missing = setup('wizard');
    missing.t.rejected(missing.begin(summon), 'not-now');
    const { t, begin, finish } = setup('wizard', true);
    t.ok(begin(summon));
    expect(t.state.casting?.minutes).toBe(70);
    t.ok(finish(false));
    t.ok(begin(summon));
    t.ok(finish());
    expect(t.state.creatures[id]).toMatchObject({ familiar: summon.familiar, incenseSpent: 1 });
    expect(t.state.creatures[id]?.spentInitiate).toBeUndefined();
    t.rejected(begin(summon), 'not-now');
  });
});
