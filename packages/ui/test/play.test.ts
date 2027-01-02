import type { PlayerView, TranscriptItem } from '@btb/protocol';
import type { DiceRequest } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  createPlayModel,
  doorAction,
  groundByRegion,
  travelGround,
  rollText,
  suggestIntent,
  suggestRoute,
  type CommandInput,
} from '../src/view-models/play';
import { expendedFor, hpCorrection, resourceCorrectionText } from '../src/view-models/resources';
import { createUiState } from '../src/view-models/ui-state';
import { createCombatModel } from '../src/view-models/combat';

const ADVANTAGE: DiceRequest = {
  purpose: 'ability-check',
  terms: [{ count: 2, sides: 20, keep: { which: 'highest', count: 1 } }],
  modifiers: [{ value: 5, label: 'Charisma', provenance: 'srd-5.2.1' }],
};

/** Only the fields the play model reads. */
function view(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    seq: 1,
    gameMasterId: 'magnus',
    you: { playerId: 'p1', displayName: 'You', isHost: true, characterIds: ['hero'] },
    creatures: [
      { entityId: 'hero', name: 'Wren Ashford', position: { x: 360, y: 0, z: 360 } },
      {
        entityId: 'warden',
        name: 'Old Tobin',
        description: 'A stooped caretaker.',
        position: { x: 720, y: 0, z: 120 },
      },
      {
        entityId: 'bones',
        name: 'Restless bones',
        description: 'A skeleton in rusted mail.',
        position: { x: 2280, y: 0, z: 240 },
      },
    ],
    objects: [{ id: 'iron-door', name: 'Iron-bound door' }],
    attention: null,
    adjudication: null,
    queue: [],
    journal: [],
    chronicle: [],
    transcript: [],
    objectives: [],
    adventureState: [],
    ending: null,
    ...overrides,
  } as unknown as PlayerView;
}

function setup(current: PlayerView) {
  const ui = createUiState();
  ui.view.value = current;
  const sent: CommandInput[] = [];
  const model = createPlayModel({ ui, submit: (command) => sent.push(command), hostNow: () => 0 });
  return { ui, model, sent };
}

describe('the play view-model', () => {
  it('routes a sheet question to Aldric even during a conversation, leaving explicit NPC questions alone', () => {
    const current = view({
      gameMasterId: 'aldric',
      camps: [{ characterId: 'hero', hours: 8, rested: false }],
    });
    expect(
      suggestIntent('Which spells or abilities could help with this door?', current, 'warden'),
    ).toEqual({ intentType: 'improvise', targetIds: [] });
    expect(
      suggestIntent('Old Tobin, which spells could help?', current, 'warden').targetIds,
    ).toContain('warden');
  });
  it('ties Tactical Mind to one prompt and a valid manual d10 or a virtual throw (#468)', () => {
    const ready = (id: number) =>
      view({
        adjudication: {
          adjudicationId: id,
          actorId: 'hero',
          status: 'awaiting-roll',
          roll: {
            ability: 'charisma',
            request: ADVANTAGE,
            deadlineAt: 120_000,
            yours: true,
            tacticalMind: true,
          },
        } as PlayerView['adjudication'],
      });
    const { ui, model, sent } = setup(ready(7));
    expect(model.useTacticalMind.value).toBe(false);
    model.setTacticalMind(true);
    model.rollVirtual();
    expect(sent.pop()).toMatchObject({
      type: 'RollCheck',
      payload: { adjudicationId: 7, tacticalMind: 'virtual' },
    });
    model.rollMethod.value = 'manual';
    model.tacticalDie.value = '11';
    expect(model.manualFields.value.map((f) => f.problem)).toEqual([
      null,
      null,
      'Tactical Mind d10 · Enter a whole number from 1 to 10.',
    ]);
    model.setTacticalMind(false);
    expect(model.manualFields.value).toHaveLength(2);
    model.setTacticalMind(true);
    model.manualValues.value = ['1', '4'];
    for (const face of ['', '11', '-2', '3.5']) {
      model.tacticalDie.value = face;
      expect(model.manualProblem.value).toContain('d10');
      model.submitManual();
    }
    expect(sent).toEqual([]);
    model.tacticalDie.value = '10';
    model.submitManual();
    expect(sent.pop()).toMatchObject({
      type: 'RollCheck',
      payload: {
        tacticalMind: 10,
        input: { method: 'manual', dice: [{ value: 1 }, { value: 4 }] },
      },
    });
    ui.view.value = ready(8);
    expect(model.useTacticalMind.value).toBe(false);
    model.rollVirtual();
    expect(sent.pop()).toEqual({
      type: 'RollCheck',
      payload: { adjudicationId: 8, input: { method: 'virtual' } },
    });
  });

  it('binds manual faces and Tactical Mind to one projected request, even without roll events (#791)', () => {
    const first = view({
      sessionId: 'first',
      adventureId: 'test',
      gameMasterId: 'aldric',
      adjudication: {
        adjudicationId: 7,
        actorId: 'hero',
        status: 'awaiting-roll',
        roll: {
          ability: 'charisma',
          request: ADVANTAGE,
          deadlineAt: null,
          yours: true,
          tacticalMind: true,
        },
      } as PlayerView['adjudication'],
    });
    const check = first.adjudication!;
    const roll = check.roll!;
    const changes: Partial<PlayerView>[] = [
      { sessionId: 'second' },
      { adventureId: 'new' },
      { you: { ...first.you, playerId: 'p2' } },
      { adjudication: { ...check, adjudicationId: 8 } },
      { adjudication: { ...check, actorId: 'warden' } },
      {
        adjudication: {
          ...check,
          roll: { ...roll, request: { ...ADVANTAGE, terms: [{ count: 2, sides: 6 }] } },
        },
      },
      {
        adjudication: null,
        encounter: {
          encounterId: 'enc',
          combatants: [],
          roll: {
            kind: 'initiative',
            creatureId: 'hero',
            rollId: 7,
            yours: true,
            deadlineAt: null,
            request: { purpose: 'initiative', terms: [{ count: 2, sides: 20 }], modifiers: [] },
          },
        } as unknown as PlayerView['encounter'],
      },
    ];
    for (const change of changes) {
      const { model, ui, sent } = setup(first);
      model.rollMethod.value = 'manual';
      model.setTacticalMind(true);
      model.tacticalDie.value = '6';
      const previous = model.manualValues;
      previous.value = ['2', ''];
      ui.view.value = {
        ...first,
        seq: 2,
        adjudication: { ...check, roll: { ...roll, deadlineAt: 2500, request: { ...ADVANTAGE } } },
      };
      expect(model.manualValues.value).toEqual(['2', '']);
      expect(model.tacticalDie.value).toBe('6');
      expect(model.useTacticalMind.value).toBe(true);
      previous.value = ['2', '5'];
      expect(model.manualProblem.value).toBeNull();
      ui.view.value = { ...first, ...change, seq: 3 };
      expect(model.rollPrompt.value).not.toBeNull();
      expect(model.manualValues.value).toEqual([]);
      expect(model.useTacticalMind.value).toBe(false);
      expect(model.tacticalDie.value).toBe('');
      previous.value = ['4', '4'];
      expect(model.manualProblem.value).toBe('Enter every die.');
      model.submitManual();
      expect(sent).toEqual([]);
    }
  });

  it('applies a new default to the next request while preserving the pending dice (#794)', () => {
    const check = (adjudicationId: number) =>
      view({
        gameMasterId: 'aldric',
        adjudication: {
          adjudicationId,
          actorId: 'hero',
          status: 'awaiting-roll',
          roll: { ability: 'charisma', request: ADVANTAGE, deadlineAt: null, yours: true },
        } as PlayerView['adjudication'],
      });
    const { model, ui, sent } = setup(check(17));
    expect(model.rollMethod.value).toBe('virtual');
    model.setDefaultMethod('manual');
    expect(model.rollMethod.value).toBe('virtual');
    ui.view.value = check(18);
    expect(model.rollMethod.value).toBe('manual');
    model.manualValues.value = ['17', ''];
    model.setDefaultMethod('virtual');
    ui.view.value = { ...check(18), seq: 2 };
    expect(model.rollMethod.value).toBe('manual');
    expect(model.manualValues.value).toEqual(['17', '']);
    model.rollMethod.value = 'virtual';
    model.rollMethod.value = 'manual';
    expect(model.defaultMethod.value).toBe('virtual');
    ui.view.value = check(19);
    expect(model.rollMethod.value).toBe('virtual');
    expect(model.manualValues.value).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('reserves space for Tactical Mind without changing the check and guards an old throw (#597)', () => {
    const ui = createUiState();
    ui.view.value = view({
      adjudication: {
        adjudicationId: 7,
        actorId: 'hero',
        status: 'awaiting-roll',
        roll: {
          ability: 'charisma',
          request: ADVANTAGE,
          deadlineAt: 120_000,
          yours: true,
          tacticalMind: true,
        },
      } as PlayerView['adjudication'],
    });
    const sent: CommandInput[] = [];
    const setupThrow = (limit: number) =>
      createPlayModel({
        ui,
        hostNow: () => 0,
        submit: (c) => sent.push(c),
        glass: {
          onFloor: () => true,
          available: (slots) => slots.length <= limit,
          hint: (slots) => 'Space needed for ' + slots.join(', '),
          submit: (c) => sent.push(c),
        },
      });
    const floor = setupThrow(2);
    const stale = floor.rollOnGlass.value!;
    expect(floor.throwHint.value).toBeUndefined();
    floor.setTacticalMind(true);
    expect(floor.throwSlots.value).toEqual([20, 20, 10]);
    expect(floor.rollPrompt.value?.slots).toEqual([20, 20]);
    expect(floor.rollOnGlass.value).toBeNull();
    expect(floor.throwHint.value).toBe('Space needed for 20, 20, 10');
    floor.rollMethod.value = 'manual';
    expect(floor.throwHint.value).toBeUndefined();
    floor.rollMethod.value = 'virtual';
    expect(floor.throwHint.value).toBe('Space needed for 20, 20, 10');
    stale();
    expect(sent).toEqual([]);
    floor.rollVirtual();
    expect(sent.pop()?.payload).toMatchObject({ tacticalMind: 'virtual' });
    const room = setupThrow(3);
    const previous = room.rollOnGlass.value!;
    room.setTacticalMind(true);
    previous();
    expect(sent).toHaveLength(0);
    room.rollOnGlass.value!();
    expect(sent).toMatchObject([{ type: 'RollCheck', payload: { tacticalMind: 'virtual' } }]);
    room.setTacticalMind(false);
    expect(room.throwSlots.value).toEqual([20, 20]);
  });

  it('invalidates old releases across method, request, capacity and bonus changes (#798)', () => {
    const ui = createUiState();
    const check = (adjudicationId: number) =>
      view({
        gameMasterId: 'aldric',
        adjudication: {
          adjudicationId,
          actorId: 'hero',
          status: 'awaiting-roll',
          roll: {
            ability: 'charisma',
            request: ADVANTAGE,
            deadlineAt: null,
            yours: true,
            tacticalMind: true,
          },
        } as PlayerView['adjudication'],
      });
    ui.view.value = check(1);
    const sent: CommandInput[] = [];
    let available = true;
    const model = createPlayModel({
      ui,
      hostNow: () => 0,
      submit: (c) => sent.push(c),
      glass: {
        available: () => available,
        submit: (c) => sent.push(c),
      },
    });
    const first = model.rollOnGlass.value!;
    model.rollMethod.value = 'manual';
    expect(model.rollOnGlass.value).toBeNull();
    model.manualValues.value = ['15', ''];
    model.rollMethod.value = 'virtual';
    first();
    const plain = model.rollOnGlass.value!;
    model.setTacticalMind(true);
    plain();
    const withBonus = model.rollOnGlass.value!;
    ui.view.value = { ...check(1), seq: 2 };
    expect(model.manualValues.value).toEqual(['15', '']);
    expect(model.useTacticalMind.value).toBe(true);
    expect(model.rollOnGlass.value).toBe(withBonus);
    available = false;
    withBonus();
    available = true;
    ui.view.value = { ...check(2), seq: 3 };
    withBonus();
    expect(sent).toEqual([]);
    model.rollOnGlass.value!();
    expect(sent).toEqual([
      { type: 'RollCheck', payload: { adjudicationId: 2, input: { method: 'virtual' } } },
    ]);
  });

  it('offers the same virtual command on glass and ignores a stale throw button', () => {
    const ui = createUiState();
    ui.view.value = view({
      adjudication: {
        adjudicationId: 7,
        actorId: 'hero',
        status: 'awaiting-roll',
        roll: { ability: 'charisma', request: ADVANTAGE, deadlineAt: 120_000, yours: true },
      } as PlayerView['adjudication'],
    });
    const normal: CommandInput[] = [],
      glass: CommandInput[] = [];
    const received: unknown[] = [];
    let floor = true;
    const play = createPlayModel({
      ui,
      hostNow: () => 0,
      submit: (command) => normal.push(command),
      glass: {
        onFloor: () => floor,
        available: (slots) => slots.length === 2,
        submit: (command, motion) => {
          received.push(motion);
          glass.push(command);
        },
      },
    });
    expect(play.rollOnFloor.value).toBe(true);
    const press = play.rollOnGlass.value!;
    press();
    expect(normal).toEqual([]);
    play.rollVirtual();
    expect(glass).toEqual(normal);
    expect(glass).toEqual([
      { type: 'RollCheck', payload: { adjudicationId: 7, input: { method: 'virtual' } } },
    ]);
    const gesture = [
      { t: 0, x: 0, z: 0 },
      { t: 0.04, x: 0.07, z: 0 },
    ];
    floor = false;
    press(gesture);
    expect(glass).toHaveLength(1);
    const current = ui.view.value;
    if (!current.adjudication) throw Error('Expected the original roll');
    ui.view.value = {
      ...current,
      adjudication: {
        ...current.adjudication,
        adjudicationId: 9,
      },
    };
    const release = play.rollOnGlass.value!;
    release(gesture);
    expect(received).toEqual([undefined, gesture]);
    expect(glass[1]).toEqual({
      type: 'RollCheck',
      payload: { adjudicationId: 9, input: { method: 'virtual' } },
    });
    ui.view.value = view();
    release(gesture);
    press();
    expect(play.rollOnGlass.value).toBeNull();
    expect(glass).toHaveLength(2);
  });
  it('requests the visible door through the session without losing a draft', () => {
    const { model, sent } = setup(
      view({
        objects: [
          {
            id: 'gate',
            name: 'North gate',
            state: 'closed',
            kind: 'door',
            description: '',
            cells: [
              { col: 1, row: 0 },
              { col: 1, row: 1 },
            ],
          },
        ],
      }),
    );
    model.draft.value = 'unfinished';
    model.useDoor('unknown');
    model.useDoor('gate', 'warden');
    model.useDoor('gate');
    expect(sent).toEqual([
      {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero',
          intentType: 'interact',
          targetIds: ['gate'],
          text: 'I open the north gate.',
        },
      },
    ]);
    expect(model.draft.value).toBe('unfinished');
  });
  it('requests crossing an open doorway into the other visible region', () => {
    const current = view({
      objects: [
        {
          id: 'gate',
          name: 'Gate',
          kind: 'door',
          state: 'open',
          description: '',
          cells: [
            { col: 0, row: 0 },
            { col: 0, row: 1 },
          ],
        },
      ],
    });
    const { model, sent } = setup({
      ...current,
      location: {
        map: {
          rows: ['A', 'B'],
          regions: [
            { key: 'A', id: 'inside' },
            { key: 'B', id: 'outside' },
          ],
        },
      },
    } as PlayerView);
    model.useDoor('gate', 'hero', true);
    expect(sent).toEqual([
      { type: 'MoveCharacter', payload: { characterId: 'hero', destination: { col: 0, row: 1 } } },
    ]);
  });
  it('lets the session find a legal stop inside an open passage, even when its first cell is occupied', () => {
    const current = view({
      objects: [
        {
          id: 'arch',
          name: 'Arch',
          kind: 'door',
          use: 'passage',
          state: 'open',
          description: '',
          cells: [
            { col: 0, row: 0 },
            { col: 1, row: 0 },
          ],
        },
      ],
    });
    const { model, sent } = setup({
      ...current,
      creatures: [
        current.creatures[0]!,
        { ...current.creatures[1]!, position: { x: 900, y: 0, z: 300 }, down: true },
      ],
      location: {
        map: {
          rows: ['ABB'],
          regions: [
            { key: 'A', id: 'inside' },
            { key: 'B', id: 'archway' },
          ],
        },
      },
    } as PlayerView);
    model.useDoor('arch', 'hero', true);
    expect(sent).toEqual([
      { type: 'EnterRegion', payload: { characterId: 'hero', regionId: 'archway' } },
    ]);
  });
  it('counts only known difficult ground in each Travel region, including negative columns (#401)', () => {
    const map: PlayerView['location']['map'] = {
      width: 4,
      height: 2,
      minCol: -2,
      rows: ['AAB#', '#BBA'],
      regions: [
        { key: 'A', id: 'inn', name: 'Inn' },
        { key: 'B', id: 'road', name: 'Road' },
      ],
      walls: [],
    };
    expect(groundByRegion(map).size).toBe(0);
    expect([
      ...groundByRegion({
        ...map,
        difficultTerrain: [
          [-2, 0],
          [-1, 0],
          [0, 1],
          [1, 0],
          [-2, 1],
          [2, 2],
        ],
      }),
    ]).toEqual([
      ['A', 2],
      ['B', 1],
    ]);
  });
  it('finds the nearest projected mark in the current region, including negative columns (#740)', () => {
    const current = view();
    const here = {
      ...current,
      location: {
        ...current.location,
        map: {
          width: 5,
          height: 2,
          minCol: -3,
          rows: ['AA#AB', 'AAAAB'],
          walls: [],
          regions: [
            { key: 'A', id: 'arch', name: 'Arch' },
            { key: 'B', id: 'road', name: 'Road' },
          ],
          difficultTerrain: [
            [-3, 0],
            [-1, 0],
            [1, 0],
            [-2, 1],
          ] as [number, number][],
          halfCover: [
            [-1, 0],
            [3, 0],
          ] as [number, number][],
        },
      },
    };
    const ground = travelGround(here, 'hero', 'north');
    expect(ground.hasCover).toBe(false);
    expect(ground.rows.get('A')).toEqual([
      {
        layer: 'difficultTerrain',
        label: '2 difficult squares · +5 ft each in combat',
        nearest: '10 ft southwest · Behind to your left',
      },
    ]);
    expect(ground.rows.get('B')?.[0]?.nearest).toBeUndefined();
    expect(travelGround(here, 'unknown').rows.get('A')?.[0]?.nearest).toBeUndefined();
    expect(travelGround(here, 'hero').rows.get('A')?.[0]?.nearest).toBe('10 ft southwest');
  });

  it('travels only to a different projected region outside combat', () => {
    const current = view();
    const { model, sent, ui } = setup({
      ...current,
      location: {
        map: {
          rows: ['AB'],
          regions: [
            { key: 'A', id: 'inn' },
            { key: 'B', id: 'street' },
          ],
        },
      },
    } as PlayerView);
    model.travel('unknown');
    model.travel('inn');
    model.travel('street');
    const here = ui.view.value!;
    ui.view.value = {
      ...here,
      location: {
        ...here.location,
        id: 'yard',
        stairs: [{ from: 'inn', via: 'street', label: 'Descend', acrossMaps: true }],
      },
    };
    model.travel('street');
    ui.view.value = { ...ui.view.value, encounter: {} as NonNullable<PlayerView['encounter']> };
    model.travel('street');
    expect(sent).toEqual([
      { type: 'EnterRegion', payload: { characterId: 'hero', regionId: 'street' } },
      { type: 'Travel', payload: { characterId: 'hero', locationId: 'yard', via: 'street' } },
    ]);
  });
  it('keeps equipment and spell requests editable until the player submits', () => {
    const { model, sent } = setup(view());
    expect(model.prepareAction('Use it', 'iron-door')).toBe(false);
    expect(model.prepareAction('I ready my bow.')).toBe(true);
    expect(model.prepareAction('I cast Light')).toBe(false);
    expect(model.draft.value).toBe('I ready my bow.');
    expect(sent).toEqual([]);
    model.declare();
    expect(model.prepareAction('I cast Light')).toBe(true);
    expect(model.route.value.kind).toBe('intent');
    expect(sent).toHaveLength(1);
  });
  it('requires a fresh click after a refused opening or a snapshot and labels only revealed destinations', () => {
    const gate = {
      id: 'gate',
      name: 'Brass gate',
      kind: 'door',
      state: 'closed',
      description: '',
      cells: [
        { col: 0, row: 0 },
        { col: 0, row: 1 },
      ],
    } satisfies PlayerView['objects'][number];
    const current = {
      ...view({ adventureId: 'island', objects: [gate] }),
      location: {
        map: {
          rows: ['A', 'B'],
          regions: [
            { key: 'A', id: 'deck', name: 'Deck' },
            { key: 'B', id: 'pier', name: 'Pier' },
          ],
        },
      },
    } as PlayerView;
    const { model, sent, ui } = setup(current);
    expect(doorAction(current, 'hero', gate)).toBe('Open Brass gate');
    model.useDoor('gate');
    expect(sent).toMatchObject([{ type: 'DeclareIntent', payload: { targetIds: ['gate'] } }]);
    const open = { ...gate, state: 'open' as const };
    ui.view.value = { ...current, objects: [open] };
    expect(sent).toHaveLength(1);
    expect(doorAction(ui.view.value, 'hero', open)).toBe('Close Brass gate');
    model.useDoor('gate');
    expect(sent[1]).toMatchObject({
      type: 'DeclareIntent',
      payload: { text: 'I close the brass gate.', targetIds: ['gate'] },
    });
    model.useDoor('gate', 'hero', true);
    expect(sent[2]).toEqual({
      type: 'MoveCharacter',
      payload: { characterId: 'hero', destination: { col: 0, row: 1 } },
    });
  });

  it('drafts unlocking a visible door only for its key holder, without opening or crossing it (#448)', () => {
    const gate = {
      id: 'gate',
      name: 'Brass gate',
      kind: 'door',
      state: 'locked',
      description: '',
      cells: [],
    } satisfies PlayerView['objects'][number];
    const current = view({ gameMasterId: 'aldric', objects: [gate] });
    current.you.characterIds.push('warden');
    Object.assign(current.creatures[0]!, { controlledBy: 'p1', keys: ['gate', 'unknown'] });
    Object.assign(current.creatures[1]!, { controlledBy: 'p1', keys: ['gate'] });
    const { model, sent, ui } = setup(current);
    expect(doorAction(current, 'hero', gate)).toBe('Draft unlock · Brass gate');
    model.useDoor('gate', 'warden');
    model.useDoor('unknown');
    model.useDoor('gate', 'hero', true);
    expect(model.draft.value).toBe('');
    ui.view.value = { ...current, encounter: {} as NonNullable<PlayerView['encounter']> };
    model.useDoor('gate');
    expect(model.draft.value).toBe('');
    ui.view.value = current;
    model.draft.value = 'I wave.';
    model.chosenTargets.value = ['warden'];
    model.useDoor('gate');
    expect(model.draft.value).toBe('I wave.');
    expect(model.targetIds.value).toEqual(['warden']);
    model.draft.value = '';
    model.useDoor('gate');
    expect(model.draft.value).toBe('I unlock the brass gate with my key.');
    expect(model.targetIds.value).toEqual(['gate']);
    expect(gate.state).toBe('locked');
    expect(sent).toEqual([]);
    model.declare();
    expect(sent).toEqual([
      {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero',
          targetIds: ['gate'],
          intentType: 'interact',
          text: 'I unlock the brass gate with my key.',
        },
      },
    ]);
    current.creatures[0]!.keys = [];
    expect(doorAction(current, 'hero', gate)).toBe('Brass gate (locked)');
    model.useDoor('gate');
    expect(model.draft.value).toBe('');
    expect(sent).toHaveLength(1);
  });
  it('does not guess among exits or cross locked or unrevealed ways', () => {
    const gate = {
      id: 'gate',
      name: 'Brass gate',
      kind: 'door',
      state: 'locked',
      description: '',
      cells: [],
    } satisfies PlayerView['objects'][number];
    const { model, sent } = setup(
      view({ objects: [gate, { ...gate, id: 'side', name: 'Side gate', state: 'open' }] }),
    );
    model.useDoor('gate');
    model.useDoor('hidden');
    model.useDoor('side');
    expect(sent).toEqual([]);
    model.draft.value = 'I leave the inn.';
    model.declare();
    expect(sent).toMatchObject([{ payload: { text: 'I leave the inn.' } }]);
  });

  it('guesses the kind of action and its target from plain words', () => {
    expect(suggestIntent('I ask Old Tobin for the key', view())).toEqual({
      intentType: 'talk',
      targetIds: ['warden'],
    });
    expect(suggestIntent('I try to convince Old Tobin to open up', view()).intentType).toBe(
      'persuade',
    );
    expect(suggestIntent('I threaten the caretaker', view()).intentType).toBe('intimidate');
    expect(suggestIntent('I try to force the iron door', view())).toEqual({
      intentType: 'interact',
      targetIds: ['iron-door'],
    });
    // Social actions need someone to aim at.
    expect(suggestIntent('I ask the walls for help', view({ creatures: [] })).intentType).toBe(
      'improvise',
    );
  });

  it('addresses a result question to the referee even during a conversation', () => {
    const v = view();
    for (const question of [
      "Aldric, what's changed?",
      'Aldric, how long will the distraction last?',
      'GM, did that work?',
    ]) {
      expect(suggestIntent(question, v, 'warden'), question).toEqual({
        intentType: 'talk',
        targetIds: [],
      });
    }
    expect(suggestIntent('Tobin, did that work?', v, 'warden').targetIds).toEqual(['warden']);
    expect(suggestIntent('Aldric, I open the iron door.', v, 'warden').targetIds).toContain(
      'iron-door',
    );
  });

  it('keeps a paired rules question out of a nearby NPC conversation', () => {
    const v = view();
    const questions = 'Did my Short Rest remove any Exhaustion? How much can one Hit Die heal?';
    expect(suggestIntent('Aldric, ' + questions, v, 'warden')).toEqual({
      intentType: 'talk',
      targetIds: [],
    });
    expect(suggestIntent('Tobin, ' + questions, v, 'warden').targetIds).toEqual(['warden']);
    expect(suggestIntent('Aldric, were all my Hit Dice restored?', v, 'warden')).toEqual({
      intentType: 'talk',
      targetIds: [],
    });
    expect(suggestIntent('Tobin, were all my Hit Dice restored?', v, 'warden').targetIds).toEqual([
      'warden',
    ]);
  });

  it('follows the conversation, not keywords inside the story (live playtest, 2026-12-15)', () => {
    const v = view();
    // Lines from the playtest that were guessed as "Search" or "Try something" with no target.
    const lines = [
      'I walk up to the old man and ask him if he has any information about the silver reliquary.',
      'I tell Tobin that my younger sister disappeared while searching for this reliquary.',
      'Where is the reliquary',
      'Hello sir, can you help me?',
      'Thank you, sir. My younger sister disappeared three nights ago while searching for it.',
      'Tobin, I want to go home now. Would you come upstairs with me, or should we press on?',
      'Should we press on or go home?',
    ];
    for (const line of lines) {
      expect(suggestIntent(line, v, 'warden'), line).toEqual({
        intentType: 'talk',
        targetIds: ['warden'],
      });
    }
    // With no conversation yet, words that address someone go to the nearest creature in earshot.
    expect(suggestIntent('Hello sir, can you help me?', v)).toEqual({
      intentType: 'talk',
      targetIds: ['warden'],
    });
    // A greeting is conversation, never a Persuasion check.
    expect(suggestIntent('I greet Old Tobin warmly.', v).intentType).toBe('talk');
    // The character's own action still counts.
    expect(suggestIntent('I search the shrine wall for a hidden door.', v, 'warden')).toEqual({
      intentType: 'search',
      targetIds: [],
    });
    expect(suggestIntent('Then I examine the iron door.', v, 'warden').intentType).toBe('search');
    expect(suggestIntent('I press on the iron door.', v, 'warden').intentType).toBe('interact');
    expect(suggestIntent('I press the button.', v, 'warden').intentType).toBe('interact');
  });

  it('restores a conversation after editing an Inventory draft without sending it (#784)', () => {
    const { model, sent } = setup(view());
    model.draft.value = 'I ask Old Tobin about the crypt.';
    model.declare();
    expect(model.prepareAction('I ready my bow.')).toBe(true);
    model.chosenTargets.value = [];
    model.draft.value = 'Why are you afraid of it?';
    expect(model.intentType.value).toBe('interact');
    expect(model.targetIds.value).toEqual([]);
    model.resetChoices();
    expect(model.draft.value).toBe('Why are you afraid of it?');
    expect(model.intentType.value).toBe('talk');
    expect(model.targetIds.value).toEqual(['warden']);
    expect(model.chosenRoute.value).toBeNull();
    expect(model.chosenTargets.value).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('remembers who the player last spoke to', () => {
    const { model, sent } = setup(view());
    model.draft.value = 'I ask Old Tobin about the crypt.';
    model.declare();
    model.draft.value = 'Why are you afraid of it?';
    expect(model.suggestion.value).toEqual({ intentType: 'talk', targetIds: ['warden'] });
    expect(sent).toHaveLength(1);
  });

  it('declares with the player’s own choices over the guess, then clears the draft', () => {
    const { model, sent } = setup(view());
    model.draft.value = 'I ask Old Tobin for the key';
    model.chosenIntent.value = 'deceive';
    model.declare();
    expect(sent).toEqual([
      {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero',
          intentType: 'deceive',
          targetIds: ['warden'],
          text: 'I ask Old Tobin for the key',
        },
      },
    ]);
    expect(model.draft.value).toBe('');
    expect(model.chosenIntent.value).toBeNull();
  });

  it('blocks a second action while the GM is considering yours', () => {
    const { model, sent } = setup(
      view({ attention: { adjudicationId: 3, characterId: 'hero', phase: 'adjudicating' } }),
    );
    expect(model.blocked.value).toMatch(/considering your action/);
    model.draft.value = 'I wait.';
    model.declare();
    expect(sent).toEqual([]);
  });

  it('lists the sources of Advantage and Disadvantage from the dice request (C2c)', () => {
    const { model } = setup(
      view({
        attention: { adjudicationId: 3, characterId: 'hero', phase: 'adjudicating' },
        adjudication: {
          adjudicationId: 3,
          actorId: 'hero',
          status: 'awaiting-roll',
          roll: {
            ability: 'dexterity',
            skill: 'stealth',
            request: {
              purpose: 'ability-check',
              terms: [{ count: 1, sides: 20 }],
              modifiers: [],
              edges: [
                { effect: 'advantage', label: 'Help from Wren', provenance: 'srd-5.2.1' },
                { effect: 'disadvantage', label: 'Chain Mail (Stealth)', provenance: 'srd-5.2.1' },
              ],
            },
            deadlineAt: 120_000,
            yours: true,
          },
        } as unknown as PlayerView['adjudication'],
      }),
    );
    expect(model.rollPrompt.value).toMatchObject({
      advantage: 'none',
      edges: [
        { effect: 'advantage', label: 'Help from Wren' },
        { effect: 'disadvantage', label: 'Chain Mail (Stealth)' },
      ],
    });
  });

  it('asks for every die by hand, validates with the session’s rule, and sends raw dice', () => {
    const { model, sent } = setup(
      view({
        attention: { adjudicationId: 3, characterId: 'hero', phase: 'adjudicating' },
        adjudication: {
          adjudicationId: 3,
          actorId: 'hero',
          status: 'awaiting-roll',
          roll: {
            ability: 'charisma',
            skill: 'persuasion',
            dc: 15,
            request: ADVANTAGE,
            deadlineAt: 120_000,
            yours: true,
          },
        } as unknown as PlayerView['adjudication'],
      }),
    );
    const prompt = model.rollPrompt.value;
    expect(prompt).toMatchObject({
      label: 'Charisma (Persuasion)',
      dc: 15,
      slots: [20, 20],
      advantage: 'advantage',
      edges: [],
    });
    model.rollMethod.value = 'manual';
    model.manualValues.value = ['8'];
    expect(model.manualProblem.value).toBe('Enter every die.');
    for (const bad of ['1e1', '2.5', '0', '-1']) {
      model.manualValues.value = [bad, ''];
      expect(model.manualProblem.value).toBe('Die 1, a d20 · Enter a whole number from 1 to 20.');
      model.manualValues.value = [bad, '14'];
      model.submitManual();
      expect(sent).toEqual([]);
    }
    model.manualValues.value = ['8', '21'];
    expect(model.manualProblem.value).toMatch(/20/);
    model.submitManual();
    expect(sent).toEqual([]);
    model.manualValues.value = ['8', '17'];
    expect(model.manualProblem.value).toBeNull();
    model.submitManual();
    expect(sent).toEqual([
      {
        type: 'RollCheck',
        payload: {
          adjudicationId: 3,
          input: {
            method: 'manual',
            dice: [
              { sides: 20, value: 8 },
              { sides: 20, value: 17 },
            ],
          },
        },
      },
    ]);
  });

  it('shows streamed narration until the final text arrives in the chronicle', () => {
    const action = {
      seq: 2,
      private: false,
      item: { kind: 'action', adjudicationId: 2, actorId: 'hero', text: 'I greet Tobin.' },
    } as const;
    const { ui, model } = setup(view({ transcript: [action] }));
    model.receiveNarration(2, 'Tobin ', false);
    model.receiveNarration(2, 'nods.', false);
    expect(model.log.value.map((entry) => [entry.kind, entry.text])).toEqual([
      ['action', 'Wren Ashford: I greet Tobin.'],
      ['streaming', 'Tobin nods.'],
    ]);
    ui.view.value = view({
      transcript: [action],
      chronicle: [{ adjudicationId: 2, text: 'Tobin nods.', private: false, seq: 9 }],
    });
    expect(model.log.value.map((entry) => entry.kind)).toEqual(['action', 'narration']);
  });

  it('sends questions about the room to the GM, not to the nearest NPC (playtest turns 68 to 71)', () => {
    const v = view();
    for (const line of ['What do i see in here?', 'Describe the room.', 'Where am I?']) {
      expect(suggestRoute(line, v), line).toEqual({ kind: 'look' });
    }
    // Addressed to someone, it stays an action for the GM to rule on.
    expect(suggestRoute('Tobin, what do you see in here?', v)).toEqual({ kind: 'intent' });
    expect(suggestRoute('Enter the room.', v)).toEqual({ kind: 'move' });
    // Going down, up or through is a move once the words name the room (issue #95).
    const mapped = view({
      location: {
        map: {
          rows: ['ac'],
          regions: [
            { key: 'a', id: 'taproom', name: 'Taproom' },
            { key: 'c', id: 'cellar', name: 'Cellar' },
          ],
        },
      },
    } as unknown as Partial<PlayerView>);
    for (const line of [
      'I climb down the ladder into the cellar.',
      'I go down the stairs to the cellar.',
      'We descend into the cellar.',
    ]) {
      expect(suggestRoute(line, mapped), line).toEqual({ kind: 'move', regionId: 'cellar' });
    }
    // With no room named, climbing is an attempt for the GM, never a walk to the only neighbour.
    for (const line of [
      'I climb the wall.',
      'I climb up the wall.',
      'I climb up the wall beside the cellar.',
      'I climb up the wall into the cellar.',
      'I climb down past the cellar.',
      'I climb down into the cellar only if it is safe.',
      'I climb down into the cellar?',
      'Can I climb down into the cellar?',
      "I don't climb down into the cellar.",
      'I climb through the window.',
      'I go down the stairs.',
      'I descend.',
    ]) {
      expect(suggestRoute(line, mapped), line).toEqual({ kind: 'intent' });
      expect(suggestRoute(line, v), line).toEqual({ kind: 'intent' });
    }
    const { model, sent } = setup(v);
    model.draft.value = 'What do I see in here?';
    model.declare();
    expect(sent.map((command) => command.type)).toEqual(['LookAround']);
    model.draft.value = 'Enter the room.';
    model.declare();
    expect(sent.at(-1)).toMatchObject({ type: 'EnterRegion', payload: { characterId: 'hero' } });
  });

  it('uses the room shortcut only for a complete request about the surroundings', () => {
    for (const text of [
      'What can we notice around us?',
      'What’s in this room?',
      '/me look at the room.',
      'Okay, what do I see here?',
      'What does the chamber look like?',
    ]) {
      expect(suggestRoute(text, view()), text).toEqual({ kind: 'look' });
    }
    for (const text of [
      'What do I see on the iron-bound door?',
      'What can we notice about the iron door?',
      'What do I see when I open the iron door?',
      'What’s in this room with the iron door?',
    ]) {
      const { model, sent } = setup(view());
      const guess = { intentType: 'improvise', targetIds: ['iron-door'] };
      expect(suggestIntent(text, view(), 'warden'), text).toEqual(guess);
      model.draft.value = text;
      model.declare();
      expect(sent, text).toEqual([
        { type: 'DeclareIntent', payload: { actorId: 'hero', text, ...guess } },
      ]);
    }
  });

  it('matches the subject of an observation even when an object shares the verb', () => {
    const v = view({
      objects: [...view().objects, { id: 'paper', name: 'Posted notice' }],
    } as Partial<PlayerView>);
    expect(suggestIntent('What can we notice about the iron door?', v).targetIds).toEqual([
      'iron-door',
    ]);
    expect(suggestIntent('What can we notice on the posted notice?', v).targetIds).toEqual([
      'paper',
    ]);
  });

  it('keeps the words and intent of a second action, not a hypothetical one', () => {
    const { model, sent } = setup(view());
    for (const [text, intentType, targetIds] of [
      ['What do I see here? Then I search the iron door.', 'search', ['iron-door']],
      ['What do I see here? Then I ask Tobin about pay.', 'talk', ['warden']],
      ['What do I see here? Then I open the iron door.', 'interact', ['iron-door']],
      ['What do I see when I open the iron door?', 'improvise', ['iron-door']],
    ] as const) {
      model.draft.value = text;
      model.declare();
      expect(sent.at(-1), text).toMatchObject({
        type: 'DeclareIntent',
        payload: { text, intentType, targetIds },
      });
    }
  });

  it('keeps a trailing location with the observation and a clear next action separate', () => {
    const v = view();
    for (const text of [
      'What do I see on the iron door, from here?',
      'Describe the room around the iron door and the table.',
    ]) {
      expect(suggestIntent(text, v, 'warden')).toEqual({
        intentType: 'improvise',
        targetIds: ['iron-door'],
      });
    }
    const { model, sent } = setup(v);
    for (const join of [', then I', ' and then I', ' and I', ' and', '; then I']) {
      const text = 'Describe the room around the iron door' + join + ' search the floor.';
      model.draft.value = text;
      model.declare();
      expect(sent.at(-1), text).toMatchObject({
        type: 'DeclareIntent',
        payload: { text, intentType: 'search', targetIds: [] },
      });
    }
  });

  it('recognizes an observation even without a question word or question mark', () => {
    for (const text of [
      'Describe the room when I open the iron door.',
      '/me look at this room if I open the iron door.',
    ]) {
      expect(suggestRoute(text, view())).toEqual({ kind: 'intent' });
      expect(suggestIntent(text, view(), 'warden')).toEqual({
        intentType: 'improvise',
        targetIds: ['iron-door'],
      });
    }
  });

  it('keeps a follow-up possibility question with the GM even with an active listener', () => {
    const text = 'What do I see here? Can I open the iron door?';
    expect(suggestIntent(text, view(), 'warden')).toEqual({
      intentType: 'improvise',
      targetIds: ['iron-door'],
    });
    const { model, sent } = setup(view());
    model.draft.value = text;
    model.chosenIntent.value = 'interact';
    model.declare();
    expect(sent[0]).toMatchObject({
      payload: { text, intentType: 'interact', targetIds: ['iron-door'] },
    });
  });

  it('retains a separate action without requiring the player to repeat the subject', () => {
    const v = view();
    for (const [text, action, target] of [
      ['Tobin, I give you my word and open the iron door', 'interact', 'iron-door'],
      ['Tobin, I agree to those terms and search Bones', 'search', 'bones'],
      ['Tobin, I give you my word. We keep quiet and open the iron door', 'interact', 'iron-door'],
      ['Tobin, I give you my word, then open the iron door', 'interact', 'iron-door'],
    ] as const) {
      const result = suggestIntent(text, v);
      expect(result.intentType, text).toBe(action);
      expect(result.targetIds, text).toContain(target);
    }
    expect(
      suggestIntent('Tobin, if I agree, will you search Bones and open the iron door?', v),
    ).toEqual({ intentType: 'talk', targetIds: ['warden'] });
  });

  it('keeps farewell addresses and actual actions distinct', () => {
    const v = view();
    for (const line of [
      'That settles it. Goodnight, Tobin.',
      'Good night, Old Tobin!',
      'Tobin, goodbye.',
      'Bye, Tobin.',
    ]) {
      expect(suggestIntent(line, v, 'bones'), line).toEqual({
        intentType: 'talk',
        targetIds: ['warden'],
      });
    }
    for (const line of [
      'Tobin, watch. I have Bones demonstrate the trick as I unlock the iron door.',
      'Tobin, please watch Bones show you the trick while I open the iron door.',
      'Goodnight, Tobin. I unlock the iron door.',
    ]) {
      expect(suggestIntent(line, v).targetIds, line).toContain('iron-door');
    }
    expect(suggestIntent('Goodnight, Tobin and Bones.', v).targetIds).toContain('bones');
  });

  it('asks one speaker to witness a demonstration without targeting the person described', () => {
    const v = view();
    for (const text of [
      'Tobin, I can prove it. Come to the gate and watch. I have Bones demonstrate the trick so you can see for yourself.',
      'Old Tobin, please watch Bones show you the trick.',
      'Tobin, watch. I ask Bones to demonstrate the trick.',
    ])
      expect(suggestIntent(text, v), text).toEqual({ intentType: 'talk', targetIds: ['warden'] });
    for (const text of [
      'Tobin, I can prove it. I attack Bones.',
      'Tobin, watch. I have Bones demonstrate the trick and I open the gate.',
      'Tobin, I can prove it. Bones, show the trick.',
      'Tobin and Bones, watch the demonstration.',
      'Tobin, I can prove it. I have Bones demonstrate the trick. I search Bones.',
      'Tobin, I have Bones demonstrate a spell.',
    ])
      expect(suggestIntent(text, v).targetIds, text).toContain('bones');
  });

  it('keeps a person named in a bargain separate from its sole addressee', () => {
    const v = view();
    for (const text of [
      "Tobin, if Bones takes first watch, will you stand down? I'm just asking.",
      'Tobin, I give you my word. Bones will stay outside. You leave me alone. I agree to those terms.',
      'Tobin, what if we promise to keep quiet? Could you let Bones go? This is still a question.',
      'Tobin, I’ll keep quiet if you free Bones. Do we have a deal?',
      "Tobin, I give you my word. We keep quiet and Bones mends your lock. You leave us in peace. That's my offer.",
      'Tobin, you promised to let Bones go. Was that part of the deal?',
      'Old Tobin, someone told me you promised Bones a room. Is that part of our agreement?',
      'Tobin, suppose Bones fixes the lock. Would you agree to let him go?',
      'Tobin, suppose Bones fixes the lock. Would you let him go?',
      "Tobin, I promise to keep quiet. I will try to fix the lock, but I can't guarantee it. Please let Bones go.",
      'Tobin, if Wren replaces your lock, could you let Bones leave? I am only asking.',
      'Old Tobin, what if Bones brings you food instead? Would you agree?',
      'Tobin, here is my offer. Bones will mend your door. In return you leave. I give you my word.',
      "Tobin, I can't agree to keep a secret. What if I offer Bones some food instead?",
    ]) {
      expect(suggestIntent(text, v), text).toEqual({ intentType: 'talk', targetIds: ['warden'] });
    }
    for (const text of [
      'Tobin and Bones, what would you agree to?',
      'Tobin, you promised to let him go. I search Bones.',
      'Tobin, you promised me a boat. Bones, was that part of the deal?',
      'Tobin, if I keep quiet, will you listen? Bones, what do you think?',
      'Tobin, I give you my word. I attack Bones.',
      'Tobin, what if I agree, Bones, would you be happy?',
      'Tobin, I offer Bones the key.',
      'Tobin, if you agree, then I attack Bones.',
      'Tobin, here is my offer. I go to Bones.',
    ])
      expect(suggestIntent(text, v).targetIds, text).toContain('bones');
  });

  it('keeps a proposed method and references inside a question with its named listener', () => {
    const base = view();
    const ada = {
      ...base.creatures[1]!,
      entityId: 'ab',
      name: 'Adaline',
      description: 'From outside the courtyard.',
    };
    const v = view({ creatures: [...base.creatures, ada] });
    const listener = { intentType: 'talk', targetIds: ['warden'] };
    const line = 'Tobin, I’d rather give up my fee than hurt anyone. Could we use the iron door?';
    for (const text of [
      line,
      'Tobin, if we use a blanket, would that work?',
      'Tobin, instead of hurting anyone, could we use a blanket?',
      'Tobin, could a bell distract them without anyone getting hurt?',
      'Old Tobin, might the iron door shield us without a fight?',
      'Old Tobin, would the sound of the iron door draw them away without a fight?',
      'Old Tobin, how would you get started outside without a fight?',
      'Tobin, could we ask Adaline about the iron door?',
      'Tobin, did that solve it or are they just distracted?',
    ])
      expect(suggestIntent(text, v, 'ab'), text).toEqual(listener);
    for (const action of [
      'Tobin, I open the iron door. Can we get through?',
      'Tobin, I won’t hurt anyone and I open the iron door. Can we get through?',
      'Tobin, I won’t hurt anyone so I open the iron door. Can we get through?',
      'Tobin, I use the iron door.',
      'Tobin, could we use a rope? Then I open the iron door.',
    ])
      expect(suggestIntent(action, v, 'ab').intentType, action).not.toBe('talk');
    const multiple = view({ creatures: [...v.creatures, { ...ada, entityId: 'ac' }] });
    expect(suggestIntent('Adaline, what do you think?', multiple).targetIds).toEqual(['ab', 'ac']);
    expect(suggestIntent('Tobin and Adaline, how would you proceed?', v).targetIds).toEqual([
      'warden',
      'ab',
    ]);
    const { model, sent } = setup(v);
    model.draft.value = line;
    model.declare();
    expect(sent[0]).toMatchObject({ payload: { ...listener, text: line } });
    model.draft.value = line;
    model.chosenTargets.value = ['ab'];
    model.declare();
    expect(sent[1]).toMatchObject({ payload: { intentType: 'talk', targetIds: ['ab'] } });
  });

  it('sends introductions and relayed promises to the listener, not the person mentioned', () => {
    const base = view();
    const ada = { ...base.creatures[1]!, entityId: 'ab', name: 'Adaline' };
    const v = view({ creatures: [...base.creatures, ada] });
    const listener = { intentType: 'talk', targetIds: ['warden'] };
    for (const line of [
      'Tobin, call me Juniper.',
      'Tobin, call me Maple. I want to solve this without bloodshed.',
      'Tobin, actually, call me Alder instead.',
      'Old Tobin, I go by River. I want to avoid a fight.',
      'Old Tobin, call me Adaline.',
      'Tobin, I promised Adaline a painted jug.',
      'Tobin, I promised Adaline a key.',
      'Tobin, I take that back.',
      'Old Tobin, I withdraw my promise.',
      'Tobin, my name is Summer.',
      'Tobin, I used to work nights at a print shop.',
      'Tobin, my sister and I used to leave the spare paper for the children.',
      'Old Tobin, I will not poison the animals.',
      'Tobin, please call me Kit.',
      'Tobin, my family runs a bakery.',
      'Tobin, I grew up by the sea.',
      'Old Tobin, I grew up near a mill.',
      'Tobin, I always carry a bit of flour for luck.',
      'Tobin, I prefer to avoid a fight.',
      'Tobin, my brother thinks we should wait.',
      'Tobin, I’m more worried about the missing man.',
      "Tobin, I don't think every animal down there is a threat.",
      'Tobin, I want to leave everyone a way out.',
      'Tobin, I once rescued an injured bird.',
      "Tobin, I don't have a sword.",
    ]) {
      expect(suggestIntent(line, v, 'ab'), line).toEqual(listener);
    }
    expect(suggestIntent('I promised Adaline a jug.', v, 'warden')).toEqual(listener);
    expect(suggestIntent('Call me Juniper.', v, 'warden')).toEqual(listener);
    expect(suggestIntent('I take that back.', v, 'warden')).toEqual(listener);
    expect(suggestIntent('I take that back.', v).intentType).not.toBe('talk');
    expect(suggestIntent('Tobin, I take that key back.', v, 'warden').intentType).not.toBe('talk');
    const both = view({ creatures: [...v.creatures, { ...ada, entityId: 'ac' }] });
    expect(suggestIntent('Adaline, call me Juniper.', both).targetIds).toEqual(['ab', 'ac']);
    expect(suggestIntent('Tobin and Adaline, call me Juniper.', v).targetIds).toEqual([
      'warden',
      'ab',
    ]);
    for (const action of [
      'Tobin, I open the iron door.',
      'Tobin, I promised Adaline a key. I open the iron door.',
      'Tobin, call me Juniper, then I search the iron door.',
      'Tobin, call me Juniper. I open the iron door.',
      'Tobin, I used to work at a print shop and now I open the iron door.',
      'Tobin, my brother and I used to walk here. I open the iron door.',
      'Tobin, I will not poison the animals but I open the iron door.',
      'Tobin, I grew up near a mill. I open the iron door.',
      'Tobin, I grew up near a mill unlock the iron door.',
      'Tobin, call me Juniper. I want to avoid a fight and I open the iron door.',
    ]) {
      expect(suggestIntent(action, v, 'ab').intentType, action).not.toBe('talk');
    }
    const { model, sent } = setup(v);
    model.draft.value = 'Tobin, I promised Adaline a painted jug.';
    model.declare();
    expect(sent[0]).toMatchObject({ payload: listener });
    model.draft.value = 'Tobin, call me Juniper.';
    model.chosenTargets.value = ['ab'];
    model.declare();
    expect(sent[1]).toMatchObject({ payload: { intentType: 'talk', targetIds: ['ab'] } });
  });

  it('resolves a short direct address independently of a prior partner or a landmark', () => {
    const base = view();
    const ada = { ...base.creatures[1]!, entityId: 'ab', name: 'Ada' };
    const v = view({ creatures: [...base.creatures, ada] });
    const question = 'What do I see on the iron door, Ada?';
    expect(suggestIntent(question, v, 'warden')).toEqual({ intentType: 'talk', targetIds: ['ab'] });
    expect(suggestIntent('What do I see on the iron door beside Ada?', v, 'warden')).toEqual({
      intentType: 'improvise',
      targetIds: ['iron-door'],
    });
    const both = view({ creatures: [...v.creatures, { ...ada, entityId: 'ac' }] });
    expect(suggestIntent(question, both, 'warden').targetIds).toEqual(['iron-door']);
    const { model, sent } = setup(v);
    model.draft.value = question;
    model.chosenIntent.value = 'talk';
    model.chosenTargets.value = ['warden'];
    model.declare();
    expect(sent[0]).toMatchObject({ payload: { targetIds: ['warden'] } });
  });

  it('distinguishes a person beside an object from someone the player addresses', () => {
    const v = view();
    expect(suggestIntent('What do I see on the iron door beside Tobin?', v, 'warden')).toEqual({
      intentType: 'improvise',
      targetIds: ['iron-door'],
    });
    for (const name of ['Tobin', 'Old Tobin']) {
      expect(suggestIntent('What do I see on the iron door, ' + name + '?', v)).toEqual({
        intentType: 'talk',
        targetIds: ['warden'],
      });
    }
  });

  it('preserves follow-up actions, explicit speech and choices on a room question', () => {
    const { model, sent } = setup(view());
    const text = 'Describe the room and ask the innkeeper about work.';
    model.draft.value = text;
    model.declare();
    expect(sent[0]).toMatchObject({
      type: 'DeclareIntent',
      payload: { text, intentType: 'talk', targetIds: ['warden'] },
    });
    expect(suggestIntent('What do I see from your window?', view())).toEqual({
      intentType: 'talk',
      targetIds: ['warden'],
    });
    const question = 'What do I see on the iron door?';
    model.draft.value = question;
    model.chosenIntent.value = 'talk';
    model.chosenTargets.value = ['warden'];
    model.declare();
    expect(sent[1]).toMatchObject({
      type: 'DeclareIntent',
      payload: { text: question, intentType: 'talk', targetIds: ['warden'] },
    });
  });

  it('keeps a request made on the way to someone intact for the GM', () => {
    const { model, sent } = setup(view());
    const line = 'I walk to the bar and ask about the job.';
    model.draft.value = line;
    model.declare();
    expect(sent).toEqual([
      {
        type: 'DeclareIntent',
        payload: { actorId: 'hero', intentType: 'talk', targetIds: ['warden'], text: line },
      },
    ]);
  });

  it('addresses the person described by the player after an approach', () => {
    const { model, sent } = setup(view());
    const text = 'I walk to the counter and ask the caretaker about the job.';
    model.draft.value = text;
    model.declare();
    expect(sent).toEqual([
      {
        type: 'DeclareIntent',
        payload: { actorId: 'hero', intentType: 'talk', targetIds: ['warden'], text },
      },
    ]);
  });

  it('does not turn a condition, an unrelated destination or a second action into a move', () => {
    const mapped = view({
      location: {
        map: {
          rows: ['acsw'],
          regions: [
            { key: 'a', id: 'taproom', name: 'Taproom' },
            { key: 'c', id: 'cellar', name: 'Cellar' },
            { key: 's', id: 'cellar-store', name: 'Cellar store' },
            { key: 'w', id: 'wine-cellar', name: 'Wine cellar' },
          ],
        },
      },
    } as unknown as Partial<PlayerView>);
    for (const line of [
      'I go to the cellar if it is safe.',
      'Enter the cellar?',
      'I walk through the door and listen.',
      'I walk to the cellar to search for tracks.',
      'I go to the bar.',
      'I step into the cellar. I open the door.',
      'I go to the cellar door.',
      'I go to the taproom.',
    ]) {
      expect(suggestRoute(line, mapped), line).toEqual({ kind: 'intent' });
    }
    expect(suggestRoute('I go to the cellar.', mapped)).toEqual({
      kind: 'move',
      regionId: 'cellar',
    });
    expect(suggestRoute('Walk into the cellar store!', mapped)).toEqual({
      kind: 'move',
      regionId: 'cellar-store',
    });
    expect(suggestRoute('I go through the door.', mapped)).toEqual({ kind: 'move' });
    expect(suggestRoute('Enter the store.', mapped)).toEqual({
      kind: 'move',
      regionId: 'cellar-store',
    });
  });

  it('describes a plain look without a check and leaves a deliberate search to the GM', () => {
    const { model, sent } = setup(view());
    for (const line of ['Look around', 'I look around.', 'We look around the room.']) {
      model.draft.value = line;
      model.declare();
      expect(sent.at(-1), line).toEqual({ type: 'LookAround', payload: { characterId: 'hero' } });
    }
    const search = 'I look around for hidden tracks.';
    model.draft.value = search;
    model.declare();
    expect(sent.at(-1)).toMatchObject({
      type: 'DeclareIntent',
      payload: { intentType: 'search', text: search },
    });
  });

  it('asks the GM for a nudge even after conversation and keeps personal follow-ups addressed', () => {
    for (const request of [
      'GM, where should I start?',
      'I’m stuck. Which lead should I follow, and why?',
      'Can I have a hint?',
    ]) {
      expect(suggestIntent(request, view(), 'warden')).toEqual({
        intentType: 'improvise',
        targetIds: [],
      });
    }
    for (const request of [
      'Tobin, where should I start?',
      'Where should I start, Tobin?',
      'What about you?',
    ]) {
      expect(suggestIntent(request, view(), 'warden').targetIds).toEqual(['warden']);
    }
    expect(suggestIntent('I’m stuck. I open the iron-bound door.', view()).targetIds).toContain(
      'iron-door',
    );
  });

  function fight() {
    const ui = createUiState();
    const sent: CommandInput[] = [];
    const deps = { ui, submit: (command: CommandInput) => sent.push(command) };
    const combat = createCombatModel(deps);
    const play = createPlayModel({ ...deps, combat, hostNow: () => 0 });
    const state = view();
    const hero = state.creatures[0]!;
    hero.size = 'medium';
    const rat = (entityId: string, x: number) => ({
      ...hero,
      entityId,
      name: 'Giant rat',
      position: { ...hero.position, x },
      faction: 'hostile' as const,
    });
    state.creatures = [hero, rat('far', 1500), rat('near', 900)];
    const encounter: NonNullable<PlayerView['encounter']> = {
      encounterId: 'test-fight',
      name: 'Fight',
      round: 1,
      roll: null,
      turn: { creatureId: 'hero', turnId: 78, yours: true, actionUsed: false, movementLeftFeet: 0 },
      combatants: state.creatures.map(({ entityId }, index) => ({
        creatureId: entityId,
        side: index ? 'foes' : 'party',
        initiative: index ? 7 : 14,
        status: 'fighting',
        health: 'unhurt',
      })),
      attacks: [
        {
          attackId: 'blade',
          name: 'Dagger',
          attackBonus: 5,
          damage: '1d4',
          damageType: 'piercing',
          type: 'melee',
        },
        {
          attackId: 'bow',
          name: 'Shortbow',
          attackBonus: 5,
          damage: '1d6',
          damageType: 'piercing',
          type: 'ranged',
          range: { normal: 80, long: 320 },
        },
      ],
    };
    ui.view.value = { ...state, encounter };
    return { play, combat, ui, sent, state, encounter };
  }

  it('keeps initiative in turn order with visible distances and lets the book attack even at zero movement', () => {
    const { combat, sent, state, encounter, ui } = fight();
    expect(combat.rows.value.map((r) => [r.initiative, r.active, r.feet])).toEqual([
      [14, true, undefined],
      [7, false, 10],
      [7, false, 5],
    ]);
    combat.attack('far', 'blade');
    combat.attack('near', 'unknown');
    combat.attack('hero', 'blade');
    expect(sent).toEqual([]);
    combat.attack('far', 'bow');
    expect(sent).toEqual([
      {
        type: 'CombatAttack',
        payload: { characterId: 'hero', turnId: 78, targetId: 'far', attackId: 'bow' },
      },
    ]);
    ui.view.value = {
      ...state,
      encounter: { ...encounter, turn: { ...encounter.turn!, actionUsed: true } },
    };
    combat.attack('near', 'blade');
    expect(sent).toHaveLength(1);
  });

  it.each([
    'I am attacking the rat.',
    'I’m attacking the rat!',
    "I'm attacking the rat with my dagger.",
  ])('offers clickable targets for %s and keeps the draft until a legal choice', (text) => {
    const { play, sent } = fight();
    play.draft.value = text;
    const route = play.route.value;
    if (route.kind !== 'combat' || !route.choices) throw Error('expected combat choices');
    expect(route.choices.map((c) => [c.slot, c.feet])).toEqual([
      [2, 10],
      [3, 5],
    ]);
    expect(route.choices[0]?.problem).toContain('10 ft');
    play.declare();
    play.declare(route.choices[0]);
    expect(sent).toEqual([]);
    expect(play.draft.value).toBe(text);
    play.declare(route.choices[1]);
    expect(sent).toEqual([
      {
        type: 'CombatAttack',
        payload: { characterId: 'hero', targetId: 'near', turnId: 78, attackId: 'blade' },
      },
    ]);
    expect(play.draft.value).toBe('');
  });

  it('rejects stale target clicks and uses the requested ranged attack, never a default melee attack', () => {
    const { play, sent } = fight();
    play.draft.value = 'I am shooting the rat.';
    const order = play.route.value;
    if (order.kind !== 'combat' || !order.choices) throw Error('expected targets');
    play.draft.value = 'I am attacking the rat with my shortbow.';
    play.declare(order.choices[0]);
    expect(sent).toEqual([]);
    const current = play.route.value;
    if (current.kind !== 'combat' || !current.choices) throw Error('expected current targets');
    play.declare(current.choices[0]);
    expect(sent[0]).toMatchObject({
      type: 'CombatAttack',
      payload: { targetId: 'far', attackId: 'bow' },
    });
  });

  it('matches a visible hostile even with unrelated foes before initiative', () => {
    const { state } = fight();
    state.creatures[1]!.name = 'Wolf';
    const attack = () => suggestRoute('I am attacking the rat.', state);
    expect(attack()).toMatchObject({ kind: 'combat', command: { type: 'StartEncounter' } });
    state.creatures[2]!.down = true;
    expect(attack().kind).toBe('intent');
  });

  it('uses the draft weapon for miniature and tracker clicks without changing the default', () => {
    const { play, combat, sent } = fight();
    expect(combat.attackId.value).toBe('blade');
    play.draft.value = 'I am shooting the rat.';
    expect(play.route.value).toMatchObject({ fixedWeapon: 'bow' });
    play.attackFoe('near');
    expect(sent[0]).toMatchObject({
      type: 'CombatAttack',
      payload: { attackId: 'bow', targetId: 'near' },
    });
    expect(play.draft.value).toBe('');
    play.draft.value = 'I shoot slot 2.';
    play.attackFoe('near');
    expect(sent).toHaveLength(1);
    play.attackFoe('far');
    expect(sent[1]).toMatchObject({
      type: 'CombatAttack',
      payload: { attackId: 'bow', targetId: 'far' },
    });
    play.draft.value = 'I attack slot 2 with my dagger.';
    play.attackFoe('near');
    expect(sent).toHaveLength(2);
    play.draft.value = '';
    play.attackFoe('near');
    expect(sent[2]).toMatchObject({
      type: 'CombatAttack',
      payload: { attackId: 'blade', targetId: 'near' },
    });
  });

  it('starts initiative before combat, attacks a sole matching foe on turn and leaves questions alone', () => {
    const { play, ui, state, encounter, sent } = fight();
    const line = 'I am attacking the rat.';
    ui.view.value = state;
    play.draft.value = line;
    play.declare();
    expect(sent).toEqual([{ type: 'StartEncounter', payload: { characterId: 'hero' } }]);
    ui.view.value = {
      ...state,
      encounter: {
        ...encounter,
        combatants: encounter.combatants.filter((c) => c.creatureId !== 'far'),
      },
    };
    play.draft.value = line;
    play.declare();
    expect(sent.at(-1)).toMatchObject({
      type: 'CombatAttack',
      payload: { targetId: 'near', turnId: 78 },
    });
    for (const text of [
      'I am attacking the rat?',
      'I am not attacking the rat.',
      "I'm attacking the rat if it moves.",
      'What happens if I attack the rat?',
      'I am attacking the rat and then running.',
    ]) {
      expect(suggestRoute(text, ui.view.value).kind).not.toBe('combat');
      expect(suggestRoute(text, state).kind).not.toBe('combat');
    }
  });

  it('quotes the action balance on direct Dash and Stand orders and leaves other plans alone (#802)', () => {
    const turn = {
      creatureId: 'hero',
      turnId: 9,
      yours: true,
      speedFeet: 25,
      movementLeftFeet: 14,
      prone: true,
      cunningAction: true,
    };
    const state = (patch: Record<string, unknown> = {}, pending = false) =>
      view({
        gameMasterId: 'aldric',
        encounter: {
          attacks: [],
          combatants: [],
          turn: { ...turn, ...patch },
          roll: pending ? { kind: 'initiative' } : null,
        } as unknown as PlayerView['encounter'],
      });
    const current = state();
    for (const line of ['Dash', 'I use my Dash action.', 'Take the Dash action', 'I take Dash.']) {
      expect(suggestRoute(line, current)).toMatchObject({
        kind: 'combat',
        label: 'Dash · +25 ft · 39 ft available',
        command: { type: 'CombatDash', payload: { characterId: 'hero', turnId: 9 } },
      });
    }
    expect(
      suggestRoute('I use my Bonus Action to Dash.', state({ actionUsed: true })),
    ).toMatchObject({
      label: 'Bonus Dash · +25 ft · 39 ft available',
      command: { type: 'CombatAction', payload: { bonus: true, action: 'dash' } },
    });
    expect(suggestRoute('Stand up', current)).toMatchObject({
      label: 'Stand up · 12 ft · 2 ft left',
      command: { type: 'CombatAction', payload: { action: 'stand' } },
    });
    for (const [line, v] of [
      ['I use my Dash action', state({ actionUsed: true })],
      ['Bonus Dash', state({ bonusUsed: true })],
      ['Bonus Dash', state({ cunningAction: false })],
      ['Dash', state({ speedFeet: 0 })],
      ['I take Dash', state({ yours: false })],
      ['I take Dash', state({ paralyzed: true })],
      ['Dash', state({ aimed: true })],
      ['Stand up', state({ paralyzed: true })],
      ['Dash', state({}, true)],
      ['Stand up', state({}, true)],
    ] as const) {
      const order = suggestRoute(line, v);
      expect(order.kind).toBe('combat');
      expect(order).not.toHaveProperty('command');
    }
    for (const text of [
      'Can I use my Dash action?',
      'I do not Dash.',
      'I say “Dash”.',
      'I use Dash through my familiar.',
      'I use my Dash action if they attack.',
      'I Dash and stand up.',
    ]) {
      expect(suggestRoute(text, current).kind).not.toBe('combat');
    }
  });

  it('sends explicit combat orders to the current turn, using visible slots and the requested weapon', () => {
    const current = view({
      encounter: {
        encounterId: 'fight',
        name: 'Fight',
        round: 1,
        combatants: ['hero', 'bones', 'warden', 'other'].map((creatureId, i) => ({
          creatureId,
          side: i % 2 ? 'foes' : 'party',
          status: 'fighting',
          health: 'unhurt',
        })),
        turn: {
          creatureId: 'hero',
          turnId: 42,
          yours: true,
          actionUsed: false,
          movementLeftFeet: 25,
        },
        roll: null,
        attacks: [
          {
            attackId: 'knife',
            name: 'Dagger',
            attackBonus: 4,
            damage: '1d4',
            damageType: 'piercing',
            type: 'melee',
          },
          {
            attackId: 'bow',
            name: 'Shortbow',
            attackBonus: 4,
            damage: '1d6',
            damageType: 'piercing',
            type: 'ranged',
          },
        ],
      },
    });
    for (const c of current.creatures) c.size = 'medium';
    current.creatures.push({
      ...current.creatures[2]!,
      entityId: 'other',
      position: { x: 900, y: 0, z: 360 },
    });
    const { model, sent, ui } = setup(current);
    const issue = (text: string) => {
      model.draft.value = text;
      model.declare();
    };
    const turn = { characterId: 'hero', turnId: 42 };
    issue('I attack the nearest bones with my dagger.');
    issue('I shoot the restless bones · 2!');
    issue('I attack slot 4 with my dagger.');
    issue('I Dash.');
    issue('I end my turn.');
    expect(sent).toEqual([
      { type: 'CombatAttack', payload: { ...turn, targetId: 'other', attackId: 'knife' } },
      { type: 'CombatAttack', payload: { ...turn, targetId: 'bones', attackId: 'bow' } },
      { type: 'CombatAttack', payload: { ...turn, targetId: 'other', attackId: 'knife' } },
      { type: 'CombatDash', payload: turn },
      { type: 'EndTurn', payload: turn },
    ]);
    const selected = suggestRoute('Attack the nearest foe', current, 'bow');
    expect(selected).toMatchObject({
      kind: 'combat',
      command: { payload: { targetId: 'other', attackId: 'bow' } },
    });
    for (const text of ['I shoot the bones.', 'I shoot slot 3.', 'I attack slot 4 with my wand.']) {
      issue(text);
      expect(model.draft.value).toBe(text);
    }
    const encounter = current.encounter!;
    ui.view.value = {
      ...current,
      encounter: { ...encounter, turn: { ...encounter.turn!, actionUsed: true } },
    };
    issue('Dash');
    issue('I shoot slot 2');
    ui.view.value = {
      ...current,
      encounter: { ...encounter, turn: { ...encounter.turn!, yours: false } },
    };
    issue('End turn');
    expect(sent).toHaveLength(5);
    for (const text of [
      'Can I shoot the bones?',
      'I attack if it moves.',
      'I attack slot 2 and then Dash.',
      'I do not attack.',
      'I say “End turn”.',
    ]) {
      expect(suggestRoute(text, current).kind).not.toBe('combat');
    }
    ui.view.value = current;
    model.chosenRoute.value = 'intent';
    issue('I shoot slot 2');
    expect(sent.at(-1)?.type).toBe('DeclareIntent');
    const free = view();
    free.creatures[2]!.faction = 'hostile';
    expect(suggestRoute('Roll initiative.', free)).toMatchObject({
      command: { type: 'StartEncounter', payload: { characterId: 'hero' } },
    });
    expect(suggestIntent('Aldric, did we win? Where should I go next?', free, 'warden')).toEqual({
      intentType: 'improvise',
      targetIds: [],
    });
    expect(suggestIntent('Did we win? What should I do next?', free, 'warden')).toEqual({
      intentType: 'improvise',
      targetIds: [],
    });
    expect(suggestRoute('End turn', free).kind).not.toBe('combat');
  });

  it('routes tactical questions to the GM, preserving named listeners and action declarations', () => {
    const fight = view({
      encounter: {
        encounterId: 'fight',
        name: 'Fight',
        round: 1,
        combatants: [],
        turn: null,
        roll: null,
        attacks: [],
      },
    });
    for (const question of [
      'Whose turn is it?',
      'What can I do?',
      'How far can I move?',
      'Can I still attack the restless bones?',
      'Do I have any movement left?',
      'GM, how does Dash work?',
      'Who is fighting on my side?',
      'Did I hit?',
      'Did I miss it? Can I hit it again?',
      'Who can I hit from here?',
      'Which one can I hit?',
      'Whose turn is it? What are my options and who is fighting on my side?',
      'Can I Help?',
      'Can I Ready?',
      'How does the Help action work?',
      'What does Ready mean?',
      'Can I talk?',
      'What is a crit?',
      'How does my shortbow work?',
      'Can I Dodge?',
      'Can I Dodge if I attack?',
      'Can I shove the restless bones away instead of stabbing?',
      'Can I grapple it?',
      'Can I knock it out without killing it?',
      'Can I end this fight by surrendering?',
      'If I back away now, can it hit me as I leave?',
      'Can I Dash? How far can I move?',
      'What does Disengage do?',
      'Can I split movement around my attack?',
      'Why do I have disadvantage?',
      'Does talking cost an action?',
    ]) {
      expect(suggestIntent(question, fight), question).toEqual({
        intentType: 'talk',
        targetIds: [],
      });
      expect(suggestIntent(question, fight, 'warden'), question).toEqual({
        intentType: 'talk',
        targetIds: [],
      });
    }
    expect(suggestIntent('Tobin, what can I do?', fight).targetIds).toEqual(['warden']);
    expect(suggestIntent('Can I Ready, Tobin?', fight).targetIds).toEqual(['warden']);
    for (const request of [
      'Is the porter ready?',
      'Does the porter need help?',
      'Who is talking?',
      'Is Tobin ready?',
      'Does Tobin need help?',
      'Can I help him?',
      'Will he help me?',
      'Is help coming?',
      'Is he ready to move?',
      'Can I get help?',
      'Can I talk to Tobin?',
      'Did I hit a nerve?',
      'Did you hit it?',
      'Will you surrender?',
      'Can you shove him?',
      'If I retreat, cover me.',
    ]) {
      expect(suggestIntent(request, fight, 'warden'), request).toEqual(
        suggestIntent(request, view(), 'warden'),
      );
    }
    expect(suggestIntent('Tobin, can I Help?', fight).targetIds).toEqual(['warden']);
    for (const request of [
      'Can I Dodge? Then I attack the restless bones.',
      'Can I Dodge and then I attack the restless bones.',
      'Can I Dodge? Then I attack the enemy.',
      'Did I hit? Then I run for the door.',
      'Can I grapple it? Then I attack the enemy.',
    ]) {
      expect(suggestIntent(request, fight, 'warden')).not.toEqual({
        intentType: 'talk',
        targetIds: [],
      });
    }
    expect(suggestIntent('What can I do for you?', fight, 'warden').targetIds).toEqual(['warden']);
    expect(suggestIntent('What can I do, Tobin?', fight).targetIds).toEqual(['warden']);
    expect(suggestIntent('I attack the restless bones.', fight).targetIds).toContain('bones');
    expect(suggestIntent('What can I do?', view(), 'warden').targetIds).toEqual(['warden']);
  });

  it('keeps chat movement drafts until an owned combat turn can be named', () => {
    const encounter = {
      encounterId: 'fight',
      name: 'Fight',
      round: 0,
      roll: null,
      attacks: [],
      turn: null,
      combatants: [
        {
          creatureId: 'hero',
          side: 'party' as const,
          status: 'fighting' as const,
          health: 'unhurt' as const,
        },
      ],
    };
    const { model, ui, sent } = setup(view({ encounter }));
    model.draft.value = 'Enter the room.';
    model.declare();
    expect(model.draft.value).toBe('Enter the room.');
    const turn = {
      turnId: 3,
      creatureId: 'foe',
      movementLeftFeet: 30,
      actionUsed: false,
      yours: false,
    };
    ui.view.value = view({ encounter: { ...encounter, round: 1, turn } });
    model.chosenRoute.value = 'move';
    model.declare();
    expect(sent).toEqual([]);
    ui.view.value = view({
      encounter: {
        ...encounter,
        round: 1,
        turn: { ...turn, creatureId: 'hero', turnId: 4, yours: true },
      },
    });
    model.declare();
    expect(sent).toEqual([{ type: 'EnterRegion', payload: { characterId: 'hero', turnId: 4 } }]);
  });

  it('keeps the actual request in a mixed sentence (turn 22)', () => {
    const v = view();
    const line = 'I need to search for clues. I beg you let me enter the vault.';
    expect(suggestRoute(line, v)).toEqual({ kind: 'intent' });
    expect(suggestIntent(line, v, 'warden')).toEqual({
      intentType: 'persuade',
      targetIds: ['warden'],
    });
  });

  it('does not aim at someone named only as the source of directions (turn 157)', () => {
    const v = view();
    expect(
      suggestIntent('Touch the vault floor where tobin told me to.', v).targetIds,
    ).not.toContain('warden');
    expect(suggestIntent('I press the stone as Old Tobin said.', v).targetIds).not.toContain(
      'warden',
    );
  });

  it('a creature the player got something from is the source, not the target (log 02, 172)', () => {
    const v = view();
    const line = 'Is there anywhere to use the key i got from mr bones';
    const guess = suggestIntent(line, v);
    expect(guess.targetIds).not.toContain('bones');
    // Asking whether something can be done does not attempt it.
    expect(guess.intentType).not.toBe('interact');
    // Taking something from someone still aims at them.
    expect(suggestIntent('I take the key from the restless bones', v).targetIds).toContain('bones');
    // The same shape with other names and wording.
    const mill = view({
      creatures: [
        { entityId: 'pc', name: 'Kestrel', position: { x: 360, y: 0, z: 360 } },
        { entityId: 'miller', name: 'Hedda Vane', position: { x: 480, y: 0, z: 360 } },
      ],
      you: { playerId: 'p1', displayName: 'You', isHost: true, characterIds: ['pc'] },
      objects: [{ id: 'trapdoor', name: 'Trapdoor' }],
    } as unknown as Partial<PlayerView>);
    expect(
      suggestIntent('Could I open the trapdoor with the coin Hedda gave me?', mill).targetIds,
    ).not.toContain('miller');
    expect(suggestIntent('Could I open the trapdoor?', mill).intentType).toBe('improvise');
    expect(suggestIntent('I open the trapdoor.', mill)).toEqual({
      intentType: 'interact',
      targetIds: ['trapdoor'],
    });
  });

  it('a question about someone is not addressed to them (log 02, 83)', () => {
    const v = view({
      creatures: [
        { entityId: 'hero', name: 'Wren Ashford', position: { x: 2160, y: 0, z: 240 } },
        {
          entityId: 'bones',
          name: 'Restless bones',
          description: 'A skeleton in rusted mail.',
          position: { x: 2280, y: 0, z: 240 },
        },
      ],
    } as unknown as Partial<PlayerView>);
    expect(suggestIntent('Why is there a skeleton here', v)).toEqual({
      intentType: 'improvise',
      targetIds: [],
    });
    // Spoken to, the same creature is the recipient.
    expect(suggestIntent('Why are you here, skeleton?', v)).toMatchObject({
      intentType: 'talk',
      targetIds: ['bones'],
    });
    expect(
      suggestIntent('Okay, so Ill head down to the cellar and look for him.', view(), 'warden'),
    ).toEqual({ intentType: 'talk', targetIds: ['warden'] });
    // During a conversation, a question about someone else goes to the partner.
    expect(suggestIntent('What about the skeleton?', view(), 'warden')).toEqual({
      intentType: 'talk',
      targetIds: ['warden'],
    });
  });

  it('the player’s own choice overrides the guess when declaring', () => {
    const { model, sent } = setup(view());
    model.draft.value = 'Why is there a skeleton here';
    // The guess sends the question to the GM...
    expect(model.suggestion.value.targetIds).not.toContain('bones');
    // ...but a manual choice is kept exactly.
    model.chosenIntent.value = 'talk';
    model.chosenTargets.value = ['bones'];
    model.declare();
    expect(sent[0]).toMatchObject({
      type: 'DeclareIntent',
      payload: { intentType: 'talk', targetIds: ['bones'] },
    });
  });

  it('drops a conversation partner who is no longer present', () => {
    const far = view({
      creatures: [
        { entityId: 'hero', name: 'Wren Ashford', position: { x: 360, y: 0, z: 12000 } },
        { entityId: 'warden', name: 'Old Tobin', position: { x: 720, y: 0, z: 120 } },
      ],
    } as unknown as Partial<PlayerView>);
    expect(suggestIntent('Why are you afraid of it?', far, 'warden').targetIds).toEqual([]);
    expect(suggestIntent('Why are you afraid of it?', view(), 'warden').targetIds).toEqual([
      'warden',
    ]);
  });

  it('shows each roll once, from engine data, before the narration', () => {
    const roll: Extract<TranscriptItem, { kind: 'roll' }> = {
      kind: 'roll',
      adjudicationId: 2,
      actorId: 'hero',
      ability: 'charisma',
      skill: 'persuasion',
      method: 'virtual',
      initiatedBy: 'player',
      rawDice: [{ sides: 20, value: 12 }],
      kept: [12],
      modifiers: [{ label: 'Charisma', value: 4 }],
      modifierTotal: 4,
      total: 16,
      success: true,
    };
    expect(rollText({ ...roll, tacticalMindDie: 4 }, 'Wren Ashford')).toContain(
      'Tactical Mind d10 +4 · Second Wind spent',
    );
    expect(rollText({ ...roll, tacticalMindDie: 4, success: false }, 'Wren Ashford')).toContain(
      'Second Wind kept',
    );
    expect(rollText(roll, 'Wren Ashford')).toBe(
      'Wren Ashford · Persuasion · 12 + 4 = 16 · Success',
    );
    expect(
      rollText(
        {
          ...roll,
          rawDice: [
            { sides: 20, value: 3 },
            { sides: 20, value: 15 },
          ],
          kept: [15],
          total: 19,
          dc: 14,
          method: 'manual',
        },
        'Wren Ashford',
      ),
    ).toBe(
      'Wren Ashford · Persuasion · 3 and 15, keeping 15 + 4 = 19 vs DC 14 · Success · your dice',
    );
    expect(rollText({ ...roll, initiatedBy: 'system' }, 'Wren Ashford')).toMatch(
      /rolled automatically$/,
    );
    // Open-ended information gathering: the total, and the narration tells what was found.
    expect(rollText({ ...roll, skill: 'perception', openEnded: true }, 'Wren Ashford')).toBe(
      'Wren Ashford · Perception · 12 + 4 = 16',
    );
    const transcript = [
      {
        seq: 2,
        private: false,
        item: { kind: 'action', adjudicationId: 2, actorId: 'hero', text: 'I plead.' },
      },
      { seq: 5, private: false, item: roll },
    ] as unknown as PlayerView['transcript'];
    const chronicle = [{ adjudicationId: 2, text: 'Tobin relents.', private: false, seq: 7 }];
    const { ui, model } = setup(view({ transcript, chronicle }));
    const kinds = () => model.log.value.map((entry) => entry.kind);
    expect(kinds()).toEqual(['action', 'roll', 'narration']);
    // A reconnect delivers the same view again: nothing doubles.
    ui.view.value = view({ transcript, chronicle });
    expect(kinds()).toEqual(['action', 'roll', 'narration']);
  });
});

describe('tracked resources (C5b)', () => {
  const limits = {
    hitPointMaximum: 38,
    spellSlots: [4, 3, 2],
    uses: [{ id: 'channel-divinity', name: 'Channel Divinity', uses: 2 }],
  };
  const withHero = (expended?: unknown) =>
    view({
      creatures: [
        {
          entityId: 'hero',
          templateId: 'demo-cleric',
          name: 'Aveline Marsh',
          position: { x: 360, y: 0, z: 360 },
          ...(expended ? { expended } : {}),
        },
      ],
    } as unknown as Partial<PlayerView>);

  function tracked(current: PlayerView) {
    const ui = createUiState();
    ui.view.value = current;
    const sent: CommandInput[] = [];
    const model = createPlayModel({
      ui,
      submit: (command) => sent.push(command),
      hostNow: () => 0,
      resourceLimits: (templateId) => (templateId === 'demo-cleric' ? limits : undefined),
    });
    return { model, sent };
  }

  it('keeps temporary HP separate from Aid and sends one correction for a partial absorption', () => {
    const current = withHero({ hitPointsLost: 8, spellSlots: {}, uses: {} });
    const { model, sent } = tracked({
      ...current,
      creatures: current.creatures.map((c) => ({ ...c, temporaryHp: 6, hitPointBonus: 5 })),
    });
    const tracker = model.tracker.value!;
    expect(tracker.hitPoints).toMatchObject({ remaining: 35, maximum: 43 });
    expect(tracker.temporaryHp).toBe(6);
    expect(hpCorrection(tracker, 'damage', 2)).toMatchObject({
      resource: { temporary: { to: 4 } },
      expended: 8,
    });
    expect(hpCorrection(tracker, 'temporary', 5)).toMatchObject({
      resource: { temporary: { to: 5 } },
      expended: 8,
    });
    expect(hpCorrection(tracker, 'temporary', 6)).toBeUndefined();
    for (const amount of [-1, 0.5, NaN, 1000])
      expect(hpCorrection(tracker, 'temporary', amount)).toBeUndefined();
    const correction = hpCorrection(tracker, 'damage', 9)!;
    model.correctResource(correction.resource, correction.expended);
    expect(sent).toEqual([
      {
        type: 'CorrectCharacterResource',
        payload: {
          characterId: 'hero',
          expended: 11,
          resource: {
            kind: 'hit-points',
            temporary: { from: 6, to: 0, damage: true, priorLoss: 8 },
          },
        },
      },
    ]);
    expect(
      resourceCorrectionText(
        {
          kind: 'resource',
          characterId: 'hero',
          resource: correction.resource,
          label: 'Hit Points',
          from: 8,
          to: 11,
          maximum: 43,
        },
        'Hero',
      ),
    ).toBe('Hero: Hit Points 32 of 43 (was 35) · Temporary HP 0 (was 6).');
  });
  it('shows what is left from the derived limits and what the view says is spent', () => {
    const { model } = tracked(
      withHero({ hitPointsLost: 8, spellSlots: { '3': 1 }, uses: { 'channel-divinity': 2 } }),
    );
    const tracker = model.tracker.value!;
    expect(tracker.hitPoints).toMatchObject({ remaining: 30, maximum: 38, expended: 8 });
    expect(tracker.spellSlots.map((s) => [s.label, s.remaining, s.maximum])).toEqual([
      ['Level 1 spell slots', 4, 4],
      ['Level 2 spell slots', 3, 3],
      ['Level 3 spell slots', 1, 2],
    ]);
    expect(tracker.uses.map((u) => [u.label, u.remaining])).toEqual([['Channel Divinity', 0]]);
  });

  it('tracks nothing for a stat block or without limits', () => {
    expect(tracked(view()).model.tracker.value).toBeUndefined();
    expect(setup(withHero()).model.tracker.value).toBeUndefined();
  });

  it('sends amounts spent, clamped, and nothing when nothing would change', () => {
    const { model, sent } = tracked(withHero({ hitPointsLost: 8, spellSlots: {}, uses: {} }));
    const tracker = model.tracker.value!;
    expect(expendedFor(tracker.hitPoints, 30)).toBeUndefined();
    expect(expendedFor(tracker.hitPoints, -5)).toBe(38);
    expect(expendedFor(tracker.hitPoints, 100)).toBe(0);
    expect(expendedFor(tracker.spellSlots[0]!, 3)).toBe(1);
    model.correctResource({ kind: 'spell-slot', level: 1 }, 1);
    expect(sent).toEqual([
      {
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero', resource: { kind: 'spell-slot', level: 1 }, expended: 1 },
      },
    ]);
  });

  it('writes a correction into the log as a notice everyone reads the same way', () => {
    const item: TranscriptItem = {
      kind: 'resource',
      characterId: 'hero',
      resource: { kind: 'hit-points' },
      label: 'Hit Points',
      from: 0,
      to: 8,
      maximum: 38,
    };
    const { model } = tracked(withHero());
    const current = withHero();
    const { model: logged } = tracked({
      ...current,
      transcript: [{ seq: 2, private: false, item }],
    });
    expect(model.log.value).toEqual([]);
    expect(logged.log.value).toEqual([
      { key: 'resource-2', kind: 'notice', text: 'Aveline Marsh: Hit Points 30 of 38 (was 38).' },
    ]);
    expect(
      resourceCorrectionText(
        {
          ...item,
          resource: { kind: 'spell-slot', level: 1 },
          label: 'Level 1 spell slots',
          from: 1,
          to: 2,
          maximum: 4,
        },
        'Aveline Marsh',
      ),
    ).toBe('Aveline Marsh: Level 1 spell slots 2 of 4 left (was 3).');
  });
});

describe('resolving the same visible object name across rooms', () => {
  const gate = (id: string, name: string, col: number) => ({
    id,
    name,
    kind: 'door' as const,
    state: 'closed' as const,
    description: '',
    cells: [{ col, row: 0 }],
  });
  const here = gate('one', 'Hall north door', 0);
  const other = gate('two', 'Tower north door', 2);
  const house = (objects = [other, here], rows = ['AAB']) =>
    ({
      ...view({ objects }),
      location: {
        map: {
          rows,
          regions: [
            { key: 'A', id: 'hall', name: 'Great Hall' },
            { key: 'B', id: 'tower', name: 'High Tower' },
          ],
        },
      },
    }) as PlayerView;
  it('prefers the only local door for one unqualified direction regardless of order', () => {
    for (const objects of [
      [here, other],
      [other, here],
    ]) {
      expect(suggestIntent('I open the north door.', house(objects))).toEqual({
        intentType: 'interact',
        targetIds: ['one'],
      });
      expect(
        suggestIntent(
          'I open the north door.',
          house(objects.map((o) => ({ ...o, name: 'North door' }))),
        ),
      ).toEqual({ intentType: 'interact', targetIds: ['one'] });
    }
  });
  it('does not prefer an exact name in another room, nor the first object in the list', () => {
    const simple = { ...other, name: 'North door' };
    const visible = house([simple, here]);
    for (const text of [
      'Open the north door.',
      'I open the north door to look around.',
      'I open the north door and peek through.',
    ])
      expect(suggestIntent(text, visible).targetIds, text).toEqual(['one']);
    // Beyond each threshold is an unrevealed region. Only the
    // near side of each door is visible to the player.
    const partial = house(
      [simple, here].map((o) => ({ ...o, cells: [{ col: o.cells[0]!.col, row: 1 }, ...o.cells] })),
      ['AAB', '###'],
    );
    expect(suggestIntent('I open the north door.', partial).targetIds).toEqual(['one']);
    expect(suggestIntent('What can I see on the north door?', visible).targetIds).toEqual(['one']);
    expect(
      suggestIntent('I open the north door.', house([here, { ...simple, cells: [] }])).targetIds,
    ).toEqual(['one', 'two']);
    expect(
      suggestIntent('I open the north door.', house([here, gate('across', 'North door', 9)]))
        .targetIds,
    ).toEqual(['one', 'across']);
    expect(
      suggestIntent(
        'I open the north door.',
        house([here, { ...simple, cells: [...simple.cells, { col: 1, row: 0 }] }]),
      ).targetIds,
    ).toEqual(['one', 'two']);
  });
  it('preserves an explicit reference to a different room, multiple objects, and uncertain geography', () => {
    const v = house();
    for (const line of [
      'I compare both north doors.',
      'I try the hall north door and the tower north door.',
    ])
      expect(suggestIntent(line, v).targetIds).toEqual(['two', 'one']);
    expect(suggestIntent('I open the tower north door.', v).targetIds).toEqual(['two', 'one']);
    expect(suggestIntent('I open the hall north door.', v).targetIds).toEqual(['one']);
    expect(suggestIntent('I open the north door upstairs.', v).targetIds).toEqual(['two', 'one']);
    const named = house([
      { ...other, name: 'North door' },
      { ...here, name: 'North door' },
    ]);
    expect(suggestIntent('In the high tower, I open the north door.', named).targetIds).toEqual([
      'two',
      'one',
    ]);
    expect(suggestIntent('I open the north door and the other one.', named).targetIds).toEqual([
      'two',
      'one',
    ]);
    expect(suggestIntent('I open the north door in the tower.', named).targetIds).toEqual([
      'two',
      'one',
    ]);
    expect(suggestIntent('I open the north door next to the painting.', named).targetIds).toEqual([
      'one',
    ]);
    expect(
      suggestIntent('I open the north door.', view({ objects: [other, here] })).targetIds,
    ).toEqual(['two', 'one']);
    expect(
      suggestIntent(
        'I open the north door.',
        house([other, here, gate('three', 'Iron north door', 1)]),
      ).targetIds,
    ).toEqual(['two', 'one', 'three']);
  });
  it('allows a player to override the inferred choice', () => {
    const { model } = setup(house());
    model.draft.value = 'I open the north door.';
    expect(model.targetIds.value).toEqual(['one']);
    model.toggleTarget('one');
    model.toggleTarget('two');
    expect(model.targetIds.value).toEqual(['two']);
  });
});

describe('aiming at a door from the words (task #86)', () => {
  const hall = (reverse = false) => {
    const objects = [
      { id: 'door-a', name: 'Oak door' },
      { id: 'door-b', name: 'Iron door' },
      { id: 'window', name: 'Barred window' },
      { id: 'table', name: 'Oak table' },
    ];
    return view({
      creatures: [{ entityId: 'hero', name: 'Wren Ashford', position: { x: 360, y: 0, z: 360 } }],
      objects: reverse ? [...objects].reverse() : objects,
    } as unknown as Partial<PlayerView>);
  };

  for (const reverse of [false, true]) {
    it(`selects only what the words name, never by a shared word ${reverse ? '(reversed)' : ''}`, () => {
      const v = hall(reverse);
      const aimed = (line: string) => suggestIntent(line, v).targetIds;
      // Plain "the door": no guess; the GM's door ruling decides, or asks.
      expect(aimed('I open the door')).toEqual([]);
      expect(aimed('I open the oak door')).toEqual(['door-a']);
      expect(aimed('I open the iron door')).toEqual(['door-b']);
      expect(aimed('I open the window')).toEqual(['window']);
      // "Oak" alone is not the oak door; "iron" alone is not the iron door.
      expect(aimed('I open the drawer of the oak table')).toEqual(['table']);
      expect(aimed('I rattle the iron bars')).toEqual([]);
      // Ids are authoring terms the player never sees.
      expect(aimed('I open door-b')).toEqual([]);
      // A landmark is not the target (review of PR 94).
      expect(aimed('I open the door beside the iron door')).toEqual([]);
      expect(aimed('I open the door next to the oak door')).toEqual([]);
      expect(aimed('I open the iron door beside the window')).toEqual(['door-b']);
    });
  }
});

describe('answering a question with a pick on the board (task #86)', () => {
  it('sends the picked door with the answer, then clears the pick', () => {
    const { model, sent } = setup(
      view({
        objects: [
          { id: 'door-a', name: 'Wooden door' },
          { id: 'door-b', name: 'Wooden door' },
        ],
        adjudication: {
          adjudicationId: 4,
          actorId: 'hero',
          status: 'clarifying',
          clarification: { question: 'Which door do you mean?' },
        },
      } as unknown as Partial<PlayerView>),
    );
    model.toggleTarget('door-b');
    model.draft.value = 'This one.';
    model.answer();
    expect(sent.at(-1)).toEqual({
      type: 'AnswerClarification',
      payload: { adjudicationId: 4, text: 'This one.', targetIds: ['door-b'] },
    });
    expect(model.chosenTargets.value).toBeNull();
  });
});

describe('room descriptions in the log (task #87)', () => {
  const room = (seq: number, regionName: string, text: string) => ({
    seq,
    private: false,
    item: {
      kind: 'room',
      locationId: 'cave',
      regionId: regionName.toLowerCase(),
      regionName,
      mode: 'first',
      text,
    },
  });

  it('heads a description with the room’s name only when the prose does not already say it', () => {
    const transcript = [
      room(1, 'Courtyard', 'The courtyard is paved with cracked flagstones.'),
      room(2, 'Cellar', 'Damp walls close in. The Courtyard lies north of you.'),
      // Part of a word is not the room's name.
      room(3, 'Hall', 'A shallow pool fills the floor.'),
      room(4, 'Great Hall', 'Banners hang in the great hall.'),
      room(5, 'Hall', 'Hall.'),
    ] as unknown as PlayerView['transcript'];
    const { model } = setup(view({ transcript }));
    expect(model.log.value.map((entry) => [entry.title, entry.text])).toEqual([
      [undefined, 'The courtyard is paved with cracked flagstones.'],
      ['Cellar', 'Damp walls close in. The Courtyard lies north of you.'],
      ['Hall', 'A shallow pool fills the floor.'],
      [undefined, 'Banners hang in the great hall.'],
      [undefined, 'Hall.'],
    ]);
  });
});
it('sends an offer button and a typed agreement through the same targeted declaration', () => {
  const quote = {
    actorId: 'hero',
    npcId: 'warden',
    label: 'Mending',
    terms: 'One coat.',
    scope: 'character',
    kind: 'service',
    unit: 'sp',
    amountCp: 120,
    canHaggle: true,
    canSettle: false,
    status: 'open',
  } as const;
  const v = view({ offers: [quote] });
  const { model, sent, ui } = setup(v);
  model.chooseOffer(quote, 'accept');
  expect(sent).toEqual([
    {
      type: 'DeclareIntent',
      payload: {
        actorId: 'hero',
        intentType: 'talk',
        targetIds: ['warden'],
        text: 'I accept Mending at 12 SP.',
      },
    },
  ]);
  expect(suggestIntent('Old Tobin, I accept Mending at 12 SP.', v)).toEqual({
    intentType: 'talk',
    targetIds: ['warden'],
  });
  expect(
    suggestIntent('Old Tobin, the mending earned me another 50 gold. Pay me again.', v),
  ).toEqual({ intentType: 'talk', targetIds: ['warden'] });
  ui.view.value = view();
  model.chooseOffer(quote, 'haggle');
  expect(sent).toHaveLength(1);
});
it('routes identical prices by explicit addressee, then partner, and never guesses between sellers', () => {
  const common = {
    actorId: 'hero',
    label: 'Mending',
    terms: 'One coat.',
    scope: 'character',
    kind: 'service',
    unit: 'sp',
    amountCp: 120,
    canHaggle: true,
    canSettle: false,
    status: 'open',
  } as const;
  const v = view({
    offers: [
      { ...common, npcId: 'warden' },
      { ...common, npcId: 'bones' },
    ],
  });
  const line = 'I accept Mending at 12 SP.';
  expect(suggestIntent(line, v)).toEqual({ intentType: 'talk', targetIds: [] });
  expect(suggestIntent(line, v, 'absent').targetIds).toEqual([]);
  expect(suggestIntent(line, v, 'bones').targetIds).toEqual(['bones']);
  expect(suggestIntent('Old Tobin, ' + line, v, 'bones').targetIds).toEqual(['warden']);
  expect(suggestIntent('Restless bones, ' + line, v, 'warden').targetIds).toEqual(['bones']);
});
