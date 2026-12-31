import { characterResourceLimits, loadContent, type ContentBundle } from '@btb/content';
import {
  barbarianData,
  classFiles,
  creatureData,
  originFiles,
  rawContent,
} from '@btb/content/testing';
import { GameEventSchema, PlayerViewSchema, type GameEvent, type ResourceRef } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { checkInvariants, createGameSession, createSaveFile, restoreSession } from '../src';
import greatsword from '../../../content/items/greatsword.json';
import handaxe from '../../../content/items/handaxe.json';
import longbow from '../../../content/items/longbow.json';
import longsword from '../../../content/items/longsword.json';
import { fixtureContent } from './helpers';
import { Table } from './table';

/**
 * C5b (ADR 0032): players record and correct their own characters' Hit Points, spell slots and
 * limited uses, honor system, against limits derived from content. Expected limits are worked out
 * by hand from SRD 5.2.1: fixed Hit Points (p. 23), Fighter table (Second Wind, Action Surge,
 * p. 46), Cleric table (Channel Divinity, slots, p. 35), Dwarven Toughness (p. 84).
 */

/** A level-5 Soldier Human Champion: Con 13 + 1 = 14 (+2). HP 10 + 4 × 6 + 5 × 2 = 44. */
function fighter(): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'fighter', level: 5 }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'fighter.skills': ['acrobatics', 'survival'],
        'fighter.fighting-style': 'defense',
        'fighter.weapon-mastery': ['longsword', 'greatsword', 'longbow'],
        'fighter.weapon-mastery-4': ['handaxe'],
        'fighter.subclass': 'champion',
        'fighter.feat-4': 'ability-score-improvement',
        'fighter.feat-4.increase': { strength: 2 },
      },
    },
  });
}

/**
 * A level-5 Soldier Dwarf Life Domain Cleric: Con 13 + 2 = 15 (+2), Dwarven Toughness +1 a level.
 * HP 8 + 4 × 5 + 5 × 2 + 5 = 43. Slots 4/3/2, Channel Divinity 2.
 */
function cleric(): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 14,
      dexterity: 8,
      constitution: 13,
      intelligence: 10,
      wisdom: 15,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'cleric', level: 5 }],
      background: 'soldier',
      species: 'dwarf',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { constitution: 2, strength: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'cleric.skills': ['insight', 'medicine'],
        'cleric.divine-order': 'protector',
        'cleric.cantrips': ['guidance', 'sacred-flame', 'thaumaturgy', 'light'],
        'cleric.prepared': [
          'shield-of-faith',
          'guiding-bolt',
          'healing-word',
          'command',
          'sanctuary',
          'spiritual-weapon',
          'hold-person',
          'spirit-guardians',
          'dispel-magic',
        ],
        'cleric.subclass': 'life-domain',
        'cleric.feat-4': 'ability-score-improvement',
        'cleric.feat-4.increase': { wisdom: 2 },
      },
    },
  });
}

function content(hero: Record<string, unknown>): ContentBundle {
  const raw = rawContent();
  const origins = originFiles();
  const classes = classFiles();
  const result = loadContent({
    ...raw,
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json' ? { ...file, data: hero } : file,
    ),
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    classes: classes.classes,
    subclasses: classes.subclasses,
    items: [greatsword, handaxe, longbow, longsword].map((data) => ({
      path: `items/${data.id}.json`,
      data,
    })),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const FIGHTER = content(fighter());
const CLERIC = content(cleric());

const HP: ResourceRef = { kind: 'hit-points' };
const slot = (level: number): ResourceRef => ({ kind: 'spell-slot', level });
const uses = (resourceId: string): ResourceRef => ({ kind: 'uses', resourceId });

function correct(
  table: Table,
  playerId: string,
  resource: ResourceRef,
  expended: number,
  options: { characterId?: string; id?: string } = {},
) {
  return table.player(playerId, {
    ...(options.id ? { id: options.id } : {}),
    type: 'CorrectCharacterResource',
    payload: { characterId: options.characterId ?? 'hero-1', resource, expended },
  });
}

/** A save as it comes back from disk. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const expendedOf = (table: Table, id = 'hero-1') => table.state.creatures[id]!.expended;

it('tracks Rage uses across a save, a Short Rest and a Long Rest (SRD 5.2.1 p. 28)', () => {
  const bundle = content(barbarianData());
  const table = new Table({ content: bundle });
  const characterId = 'hero-1';
  table.ok(correct(table, 'host', uses('rage'), 3));
  table.rejected(correct(table, 'host', uses('rage'), 4), 'out-of-bounds');
  const recover = (action: 'begin' | 'finish' | 'done') =>
    table.player('host', {
      type: 'Recover',
      payload: { characterId, action, seq: table.state.lastSeq },
    });
  table.ok(recover('begin'));
  table.ok(recover('finish'));
  table.ok(recover('done'));
  expect(expendedOf(table)?.uses.rage).toBe(2);
  const restored = restoreSession(copy(createSaveFile(table.session)), bundle);
  expect(
    restored.ok && restored.session.getState().creatures[characterId]?.expended?.uses.rage,
  ).toBe(2);
  for (const action of ['begin', 'finish'] as const)
    table.ok(
      table.player('host', {
        type: 'LongRest',
        payload: {
          characterId,
          action,
          seq: table.state.lastSeq,
          restId: table.state.creatures[characterId]?.resting?.restId,
        },
      }),
    );
  expect(expendedOf(table)?.uses.rage ?? 0).toBe(0);
});

describe('derived limits (C5b)', () => {
  it('match the hand-worked SRD values', () => {
    const limits = (bundle: ContentBundle) =>
      characterResourceLimits(bundle.creatures.get('hero')!, bundle);
    expect(limits(FIGHTER)).toEqual({
      hitPointMaximum: 44,
      spellSlots: [],
      uses: [
        { id: 'second-wind', name: 'Second Wind', uses: 3 },
        { id: 'action-surge', name: 'Action Surge', uses: 1 },
      ],
    });
    expect(limits(CLERIC)).toEqual({
      hitPointMaximum: 43,
      spellSlots: [4, 3, 2],
      uses: [{ id: 'channel-divinity', name: 'Channel Divinity', uses: 2 }],
    });
  });

  it('are undefined for a stat block, which has nothing tracked', () => {
    const bundle = fixtureContent();
    expect(characterResourceLimits(bundle.creatures.get('hero')!, bundle)).toBeUndefined();
  });
});

describe('recording and correcting resources (C5b)', () => {
  it('replaces temporary HP, guards both balances and keeps unconscious characters down', () => {
    const table = new Table({ content: FIGHTER });
    const ref = (from: number, to: number, priorLoss = 0): ResourceRef => ({
      kind: 'hit-points',
      temporary: { from, to, priorLoss },
    });
    const hero = () => table.state.creatures['hero-1']!;
    table.rejected(correct(table, 'guest', ref(0, 9), 0), 'not-authorized');
    table.ok(correct(table, 'host', ref(0, 9), 0));
    table.ok(correct(table, 'host', ref(9, 5), 0));
    expect(hero().temporaryHp).toBe(5);
    table.rejected(correct(table, 'host', ref(9, 1), 0), 'not-now');
    table.rejected(correct(table, 'host', ref(5, 3), 2), 'out-of-bounds');
    table.rejected(correct(table, 'host', ref(5, 0), 2), 'out-of-bounds');
    table.ok(
      correct(
        table,
        'host',
        { kind: 'hit-points', temporary: { from: 5, to: 0, priorLoss: 0, damage: true } },
        2,
      ),
    );
    expect(hero().temporaryHp).toBeUndefined();
    expect(expendedOf(table)?.hitPointsLost).toBe(2);
    table.rejected(correct(table, 'host', ref(0, 3), 0), 'not-now');
    table.ok(correct(table, 'host', HP, 44));
    table.ok(correct(table, 'host', ref(0, 6, 44), 44));
    const view = PlayerViewSchema.parse(table.session.projectFor('guest'));
    expect(view.creatures.find((c) => c.entityId === 'hero-1')).toMatchObject({
      temporaryHp: 6,
      down: true,
    });
    expect(view.creatures.filter((c) => c.entityId !== 'hero-1').every((c) => !c.temporaryHp)).toBe(
      true,
    );
    const saved = restoreSession(copy(createSaveFile(table.session)), FIGHTER);
    expect(saved.ok && saved.session.getState().creatures['hero-1']?.temporaryHp).toBe(6);
    table.ok(correct(table, 'host', HP, 0));
    expect(hero().temporaryHp).toBe(6);
  });
  it('interrupts a rest on fully absorbed damage but not on a replacement', () => {
    const table = new Table({ content: FIGHTER });
    const characterId = 'hero-1';
    const record = (from: number, to: number, damage?: true) =>
      correct(
        table,
        'host',
        { kind: 'hit-points', temporary: { from, to, priorLoss: 0, damage } },
        0,
      );
    table.ok(record(0, 8));
    table.ok(
      table.player('host', {
        type: 'LongRest',
        payload: { characterId, action: 'begin', seq: table.state.lastSeq },
      }),
    );
    table.ok(record(8, 5));
    expect(table.state.creatures[characterId]?.resting?.interrupted).toBeFalsy();
    table.ok(record(5, 2, true));
    expect(table.state.creatures[characterId]?.resting?.interrupted).toBe(true);
  });
  it('keeps the balance on a short rest, clears it on a completed long rest', () => {
    const table = new Table({ content: FIGHTER });
    const characterId = 'hero-1';
    table.ok(
      correct(
        table,
        'host',
        { kind: 'hit-points', temporary: { from: 0, to: 8, priorLoss: 0 } },
        0,
      ),
    );
    for (const action of ['begin', 'finish', 'done'] as const)
      table.ok(
        table.player('host', {
          type: 'Recover',
          payload: { characterId, action, seq: table.state.lastSeq },
        }),
      );
    expect(table.state.creatures[characterId]?.temporaryHp).toBe(8);
    for (const action of ['begin', 'finish'] as const)
      table.ok(
        table.player('host', {
          type: 'LongRest',
          payload: {
            characterId,
            action,
            seq: table.state.lastSeq,
            restId: table.state.creatures[characterId]?.resting?.restId,
          },
        }),
      );
    expect(table.state.creatures[characterId]?.temporaryHp).toBeUndefined();
  });
  it('spends Second Wind three times, then refuses a fourth', () => {
    const table = new Table({ content: FIGHTER });
    for (const spent of [1, 2, 3]) table.ok(correct(table, 'host', uses('second-wind'), spent));
    expect(expendedOf(table)).toEqual({
      hitPointsLost: 0,
      spellSlots: {},
      uses: { 'second-wind': 3 },
    });
    table.rejected(correct(table, 'host', uses('second-wind'), 4), 'out-of-bounds');
    expect(expendedOf(table)?.uses['second-wind']).toBe(3);
  });

  it('keeps Hit Points between 0 and the maximum', () => {
    const table = new Table({ content: FIGHTER });
    table.ok(correct(table, 'host', HP, 14)); // 30 of 44
    expect(expendedOf(table)?.hitPointsLost).toBe(14);
    table.ok(correct(table, 'host', HP, 44)); // 0 of 44
    table.rejected(correct(table, 'host', HP, 45), 'out-of-bounds');
    table.ok(correct(table, 'host', HP, 0)); // healed to full: nothing spent, no record
    expect(expendedOf(table)).toBeUndefined();
  });

  it('spends and restores Cleric slots and Channel Divinity within 4/3/2 and 2', () => {
    const table = new Table({ content: CLERIC });
    table.ok(correct(table, 'host', slot(3), 1)); // level 3: 2 -> 1 left
    table.ok(correct(table, 'host', slot(3), 2));
    table.rejected(correct(table, 'host', slot(3), 3), 'out-of-bounds');
    table.ok(correct(table, 'host', slot(1), 4));
    table.rejected(correct(table, 'host', slot(1), 5), 'out-of-bounds');
    table.ok(correct(table, 'host', uses('channel-divinity'), 2));
    table.rejected(correct(table, 'host', uses('channel-divinity'), 3), 'out-of-bounds');
    // A misplay: restore one level 3 slot.
    table.ok(correct(table, 'host', slot(3), 1));
    expect(expendedOf(table)).toEqual({
      hitPointsLost: 0,
      spellSlots: { '1': 4, '3': 1 },
      uses: { 'channel-divinity': 2 },
    });
    // Restoring everything leaves zero entries out.
    table.ok(correct(table, 'host', slot(3), 0));
    expect(expendedOf(table)?.spellSlots).toEqual({ '1': 4 });
  });

  it('refuses slots, levels and uses the character does not have', () => {
    const fighterTable = new Table({ content: FIGHTER });
    fighterTable.rejected(correct(fighterTable, 'host', slot(1), 1), 'unknown-target');
    fighterTable.rejected(
      correct(fighterTable, 'host', uses('channel-divinity'), 1),
      'unknown-target',
    );
    const clericTable = new Table({ content: CLERIC });
    clericTable.rejected(correct(clericTable, 'host', slot(4), 1), 'unknown-target');
    clericTable.rejected(correct(clericTable, 'host', uses('second-wind'), 1), 'unknown-target');
  });

  it('refuses a stat block character and NPCs: nothing is tracked for them', () => {
    const table = new Table();
    table.rejected(correct(table, 'host', HP, 1), 'unknown-target');
    expect(expendedOf(table)).toBeUndefined();
  });

  it('lets a player correct only their own character', () => {
    const table = new Table({ content: FIGHTER });
    table.rejected(correct(table, 'guest', HP, 5), 'not-authorized');
    table.rejected(correct(table, 'host', HP, 5, { characterId: 'hero-2' }), 'not-authorized');
    table.rejected(correct(table, 'host', HP, 5, { characterId: 'guard' }), 'not-authorized');
    table.ok(correct(table, 'guest', HP, 5, { characterId: 'hero-2' }));
    expect(expendedOf(table, 'hero-2')?.hitPointsLost).toBe(5);
    expect(expendedOf(table, 'hero-1')).toBeUndefined();
  });

  it('refuses the GM and the system: no new GM powers', () => {
    const table = new Table({ content: FIGHTER });
    table.rejected(
      table.gm({
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: HP, expended: 5 },
      }),
      'not-authorized',
    );
    expect(expendedOf(table)).toBeUndefined();
  });

  it('states amounts, so a resend or a second click changes nothing more', () => {
    const table = new Table({ content: FIGHTER });
    const first = table.ok(correct(table, 'host', HP, 10, { id: 'hp-1' }));
    const seq = table.state.lastSeq;
    // The same command again: the ledger answers with the original outcome, nothing new.
    expect(correct(table, 'host', HP, 10, { id: 'hp-1' })).toMatchObject({ outcome: 'duplicate' });
    // A new command with the same amount: refused as no change.
    table.rejected(correct(table, 'host', HP, 10), 'no-change');
    expect(table.state.lastSeq).toBe(seq);
    expect(first.outcome).toBe('accepted');
  });

  it('is free while the GM is adjudicating: not queued, and the ruling stays current', () => {
    const table = new Table({ content: FIGHTER });
    const id = table.declare('host', 'hero-1', 'improvise', [])!;
    table.start(id, 'adjudication');
    const rev = table.state.creatures['hero-1']!.rev;
    table.ok(correct(table, 'host', uses('action-surge'), 1));
    expect(table.state.actionQueue).toEqual([]);
    // Bookkeeping the GM does not read: the creature's revision, and so the basis, is unchanged.
    expect(table.state.creatures['hero-1']!.rev).toBe(rev);
    table.ok(table.commit(id, { permitted: [], outcomes: { success: [], failure: [] } }));
  });
});

describe('what the table sees (C5b)', () => {
  it('shows every party member the spent amounts and a correction line, never more', () => {
    const table = new Table({ content: CLERIC });
    table.ok(correct(table, 'host', slot(2), 1));
    for (const playerId of ['host', 'guest']) {
      const view = PlayerViewSchema.parse(table.session.projectFor(playerId));
      const hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
      expect(hero.expended).toEqual({ hitPointsLost: 0, spellSlots: { '2': 1 }, uses: {} });
      expect(view.transcript.at(-1)).toEqual({
        seq: table.state.lastSeq,
        private: false,
        item: {
          kind: 'resource',
          characterId: 'hero-1',
          resource: { kind: 'spell-slot', level: 2 },
          label: 'Level 2 spell slots',
          from: 0,
          to: 1,
          maximum: 3,
        },
      });
      // NPCs and characters with nothing spent carry no record.
      for (const other of view.creatures.filter((c) => c.entityId !== 'hero-1')) {
        expect(other.expended).toBeUndefined();
      }
    }
    const events: GameEvent[] = table.session.eventsFor('guest', 0);
    const corrected = events.filter((e) => e.type === 'CharacterResourceCorrected');
    expect(corrected).toHaveLength(1);
    expect(GameEventSchema.parse(corrected[0])).toEqual(corrected[0]);
    // Only the issuer's own events carry the command id.
    expect(corrected[0]!.causedBy).toBeUndefined();
  });
});

describe('persistence, replay and reconnect (C5b)', () => {
  it('keeps the record through save and restore, and a reconnect sees it', () => {
    const table = new Table({ content: CLERIC });
    table.ok(correct(table, 'host', HP, 7));
    table.ok(correct(table, 'host', slot(1), 2));
    table.ok(correct(table, 'host', uses('channel-divinity'), 1));
    const save = copy(createSaveFile(table.session));
    const restored = restoreSession(save, CLERIC);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState()).toEqual(table.state);
    expect(restored.session.projectFor('guest')).toEqual(table.session.projectFor('guest'));
  });

  it('replays the journaled batches to the same state and ledger', () => {
    const table = new Table({ content: FIGHTER });
    const start = {
      state: table.state,
      log: [...table.session.getEventLog()],
      ledger: table.session.getCommandLedger(),
    };
    const batches = [
      correct(table, 'host', HP, 3),
      correct(table, 'host', uses('second-wind'), 1),
      correct(table, 'host', uses('second-wind'), 4), // rejected: a ledger-only batch
      correct(table, 'host', uses('second-wind'), 0),
    ].flatMap((result) => result.batches);
    const recovered = createGameSession(table.session.world, start.state, start.log, start.ledger);
    for (const batch of batches) recovered.replay(batch);
    expect(recovered.getState()).toEqual(table.state);
    expect(recovered.getCommandLedger()).toEqual(table.session.getCommandLedger());
  });

  it('loads saves from before tracking: nothing spent', () => {
    const table = new Table({ content: FIGHTER });
    const save = copy(createSaveFile(table.session));
    for (const creature of Object.values(save.state.creatures)) {
      expect(creature).not.toHaveProperty('expended');
    }
    const restored = restoreSession(save, FIGHTER);
    expect(restored.ok).toBe(true);
  });

  it('refuses a save that spends more than the current content allows', () => {
    const table = new Table({ content: FIGHTER });
    table.ok(correct(table, 'host', uses('second-wind'), 3));
    const save = copy(createSaveFile(table.session));
    save.state.creatures['hero-1']!.expended!.uses['second-wind'] = 4;
    save.state.creatures['hero-1']!.expended!.spellSlots = { '1': 1 };
    const restored = restoreSession(save, FIGHTER);
    expect(restored.ok).toBe(false);
    if (restored.ok) return;
    expect(restored.problems).toEqual(
      expect.arrayContaining([
        'hero-1 has spent 4 Second Wind of 3',
        'hero-1 has spent level 1 spell slots it does not have',
      ]),
    );
    // An NPC built as a character tracks only its Hit Points (combat damage, ADR 0035): spending
    // anything else is refused.
    const npc = copy(createSaveFile(table.session));
    npc.state.creatures['guard']!.expended = { hitPointsLost: 1, spellSlots: { '1': 1 }, uses: {} };
    const world = table.session.world;
    const problems = checkInvariants(world, npc.state, table.session.getCommandLedger());
    expect(problems.filter((p) => p.startsWith('guard '))).not.toEqual([]);
    expect(problems.join('\n')).not.toContain('guard has spent 1 Hit Points');
  });
});
