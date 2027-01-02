// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { AdventureTools } from '../src/components/AdventureTools';
import { Hud } from '../src/components/Hud';
import { PartyPanel } from '../src/components/PartyPanel';
import { createHandoutReader } from '../src/view-models/adventure';
import type { CharacterSheet } from '../src/view-models/character';
import { createCombatModel } from '../src/view-models/combat';
import { createPlayModel, nearbyGuide, type CommandInput } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

it('guides from signed cells to the nearest local side of an object (#506)', () => {
  const at = (col: number, row: number) => ({
    position: { x: col * 600 + 300, y: 0, z: row * 600 + 300 },
  });
  const view = {
    location: {
      map: {
        minCol: -3,
        rows: ['AAAAA', 'AAAAA', 'AABAA', 'AAAAA', 'AAAAA'],
        regions: [
          { key: 'A', id: 'west' },
          { key: 'B', id: 'east' },
        ],
      },
    },
    creatures: [{ ...at(-2, 2), entityId: 'hero' }],
  } as unknown as PlayerView;
  const guide = nearbyGuide(view, 'hero')!;
  const toward = (col: number, row: number) =>
    guide(at(col, row) as PlayerView['creatures'][number]);
  expect(toward(-2, 2)).toBe('Here');
  expect(toward(-3, 1)).toBe('5 ft northwest');
  expect(toward(0, 4)).toBe('10 ft southeast');
  expect(toward(1, 3)).toBe('15 ft east');
  expect(toward(-2, 4)).toBe('10 ft south');
  expect(toward(-1, 2)).toBeUndefined();
  expect(toward(-5, 1)).toBeUndefined();
  expect(nearbyGuide(view, 'missing')).toBeUndefined();
  const north = nearbyGuide(view, 'hero', 'north')!;
  expect(north(at(-2, 2) as PlayerView['creatures'][number])).toBe('Here');
  const eastTarget = at(1, 3) as PlayerView['creatures'][number];
  const clockwise = [
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest',
    'north',
    'northeast',
  ];
  expect(clockwise.map((facing) => nearbyGuide(view, 'hero', facing)!(eastTarget))).toEqual([
    '15 ft east · Ahead',
    '15 ft east · Ahead to your left',
    '15 ft east · To your left',
    '15 ft east · Behind to your left',
    '15 ft east · Behind you',
    '15 ft east · Behind to your right',
    '15 ft east · To your right',
    '15 ft east · Ahead to your right',
  ]);
  expect(nearbyGuide(view, 'hero', 'unknown')!(eastTarget)).toBe('15 ft east');
  const gate = {
    cells: [
      { col: -1, row: 2 },
      { col: 0, row: 2 },
    ],
  } as PlayerView['objects'][number];
  expect(guide(gate)).toBe('10 ft east');
  expect(
    guide({
      ...gate,
      cells: [
        { col: 1, row: 2 },
        { col: 0, row: 2 },
      ],
    }),
  ).toBe('10 ft east');
  expect(guide({ ...gate, carriedBy: 'hero' })).toBeUndefined();
});
it('inspects only the current known area, preserving the draft and targets (#447)', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const play = createPlayModel({ ui, submit: (c: CommandInput) => sent.push(c), hostNow: () => 0 });
  const handouts = createHandoutReader();
  const root = document.createElement('div');
  document.body.append(root);
  const person = (entityId: string, name: string, col: number) => ({
    entityId,
    name,
    position: { x: col * 600 + 300, y: 0, z: 300 },
    description: 'Known ' + name,
    controlledBy: null,
    effects: [],
  });
  const door = {
    id: 'gate',
    name: 'Iron gate',
    kind: 'door',
    state: 'closed',
    cells: [
      { col: -1, row: 0 },
      { col: 0, row: 0 },
    ],
    description: 'A dented latch.',
  };
  const base = {
    you: { playerId: 'p', characterIds: ['west', 'east'] },
    location: {
      id: 'scene',
      map: {
        minCol: -1,
        rows: ['AB#'],
        regions: [
          { key: 'A', id: 'west', name: 'West bank' },
          { key: 'B', id: 'east', name: 'East bank' },
        ],
      },
    },
    creatures: [
      { ...person('west', 'First', -1), controlledBy: 'p' },
      { ...person('east', 'Second', 0), controlledBy: 'p' },
      person('mystery', 'Traveller', -1),
      person('guard', 'Warden', 0),
    ],
    objects: [
      door,
      { ...door, id: 'bag', name: 'Hidden sack', carriedBy: 'west' },
      { ...door, id: 'box', name: 'Box', kind: 'feature', cells: [{ col: 0, row: 0 }] },
    ],
    journal: [],
    queue: [],
    chronicle: [],
    transcript: [],
    handouts: [],
    objectives: [],
    adventureState: [],
    gameMasterId: 'aldric',
  } as unknown as PlayerView;
  const draw = async (view: PlayerView, shortcutsPaused = false) =>
    act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, {
          view,
          play,
          handouts,
          facing: ui.walkFacing,
          shortcutsPaused,
          character: undefined,
          combat: undefined,
        }),
        root,
      );
    });
  const press = async (target: EventTarget = window, extra: KeyboardEventInit = {}) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true, ...extra }));
    });
  const nearby = () => root.querySelector('.nearby');
  try {
    play.draft.value = 'I signal to my friend.';
    play.chosenTargets.value = ['gate'];
    await draw(base);
    const field = document.createElement('input');
    root.append(field);
    await press(field);
    await press(window, { ctrlKey: true });
    await press(window, { repeat: true });
    expect(nearby()).toBeNull();
    for (const key of ['m', 'J', 'b', 'K', 'l', 'O']) {
      await press(field, { key });
      await press(window, { key, repeat: true });
      await press(window, { key, altKey: true });
      expect(root.querySelector('.adventure-page')).toBeNull();
    }
    await draw(base, true);
    await press();
    expect(nearby()).toBeNull();
    await draw(base);
    for (const [key, name] of [
      ['B', 'Inventory'],
      ['K', 'Equipment'],
      ['M', 'Travel'],
      ['I', 'Nearby'],
      ['J', 'Journal'],
      ['L', 'Party'],
    ] as const) {
      const nav = root.querySelector('[aria-keyshortcuts="' + key + '"]');
      expect(nav?.textContent).toBe(name);
      expect(nav?.getAttribute('title')).toBe(name + ' (' + key + ')');
    }
    await press(window, { key: 'b' });
    expect(root.textContent).toContain('In your possession');
    const page = () => root.querySelector('[data-adventure-panel]');
    expect(document.activeElement).toBe(page());
    expect(page()?.getAttribute('aria-label')).toBe('Inventory panel');
    await press(window, { key: 'K' });
    expect(document.activeElement).toBe(page());
    expect(page()?.getAttribute('aria-label')).toBe('Equipment panel');
    expect(root.textContent).not.toContain('In your possession');
    expect(root.querySelector('[aria-keyshortcuts="K"]')?.getAttribute('aria-expanded')).toBe(
      'true',
    );
    await press(window, { key: 'k' });
    expect(root.querySelector('.adventure-page')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[aria-keyshortcuts="K"]'));
    await press(window, { key: 'M' });
    expect(root.textContent).toContain('Known places');
    await press(window, { key: 'j' });
    expect(root.textContent).not.toContain('Known places');
    expect(root.querySelector('[aria-label="Journal view"]')).not.toBeNull();
    await press(window, { key: 'j' });
    expect(root.querySelector('.adventure-page')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[aria-keyshortcuts="J"]'));
    await press(window, { key: 'l' });
    expect(root.querySelector('[aria-label="Party on this map"]')).not.toBeNull();
    await press(window, { key: 'O' });
    expect(root.querySelector('[aria-label="Party on this map"]')).not.toBeNull();
    await press(window, { key: 'L' });
    expect(root.querySelector('.adventure-page')).toBeNull();
    expect(play.draft.value).toBe('I signal to my friend.');
    expect(play.chosenTargets.value).toEqual(['gate']);
    await press();
    expect(nearby()!.textContent).toContain('West bank');
    expect(nearby()!.textContent).toContain('Known Traveller');
    expect(nearby()!.textContent).not.toMatch(/Warden|Box|Hidden sack|mystery/);
    expect(nearby()!.textContent).toContain('Iron gate · closed');
    // The only controls in the descriptions affect this local reminder.
    expect(
      [...nearby()!.querySelectorAll('button')].map((el) => el.getAttribute('aria-label')),
    ).toEqual(['Pin direction to Traveller', 'Pin direction to Iron gate']);
    const pin = async (name: string) =>
      act(() =>
        nearby()!
          .querySelector<HTMLButtonElement>('[aria-label="Pin direction to ' + name + '"]')!
          .click(),
      );
    const reminder = () => root.querySelector('[aria-label="Pinned direction"]');
    const turns: string[] = [];
    const face = (_view: PlayerView, actor: string, direction: string) =>
      turns.push(actor + ' ' + direction);
    const turnButton = () =>
      reminder()?.querySelector<HTMLButtonElement>('[aria-keyshortcuts="P"]');
    await act(() => {
      ui.walkFacing.value = { actor: 'west', heading: 'west', face };
    });
    await pin('Iron gate');
    expect(turnButton()).toBeNull();
    expect(nearby()!.textContent).toContain('Iron gate · closed · Here');
    expect(nearby()!.textContent).not.toMatch(/Ahead|Behind|To your/);
    expect(reminder()?.textContent).toContain('Iron gate · Here');
    await press();
    expect(nearby()).toBeNull();
    expect(reminder()?.textContent).toContain('Iron gate · Here');
    await press();
    expect(nearby()!.textContent).toContain('Iron gate · closed · Here');
    const moved = {
      ...base,
      location: { ...base.location, map: { ...base.location.map, minCol: -2, rows: ['AAB#'] } },
      creatures: base.creatures.map((c) =>
        c.entityId === 'west' ? { ...c, position: { x: -601, y: 0, z: 300 } } : c,
      ),
    };
    await draw(moved);
    expect(nearby()!.textContent).toContain('Iron gate · closed · 5 ft east · Behind you');
    expect(nearby()!.textContent).toContain('Traveller · 5 ft east · Behind you');
    const gate = nearby()!.querySelectorAll('details')[1]!;
    const latch = gate.querySelector('summary')!;
    gate.open = true;
    latch.focus();
    expect(reminder()?.textContent).toContain('Iron gate · 5 ft east');
    await act(() => {
      ui.walkFacing.value = { actor: 'west', heading: 'east' };
    });
    expect(reminder()?.textContent).toContain('5 ft east · Ahead');
    expect(nearby()!.textContent).toContain('Iron gate · closed · 5 ft east · Ahead');
    expect(nearby()!.textContent).toContain('Traveller · 5 ft east · Ahead');
    expect(document.activeElement).toBe(latch);
    expect(gate.open).toBe(true);
    expect(play.draft.value).toBe('I signal to my friend.');
    expect(play.chosenTargets.value).toEqual(['gate']);
    await act(() => {
      ui.walkFacing.value = { actor: 'west', heading: 'west', face };
    });
    expect(reminder()?.textContent).toContain('5 ft east · Behind you');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', repeat: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }));
    expect(turns).toEqual([]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
    turnButton()!.click();
    expect(turns).toEqual(['west east', 'west east']);
    await act(() => {
      ui.walkFacing.value = { actor: 'east', heading: 'west', face };
    });
    expect(reminder()?.textContent).not.toContain('Behind you');
    expect(nearby()!.textContent).not.toMatch(/Ahead|Behind|To your/);
    expect(turnButton()).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
    expect(turns).toHaveLength(2);
    await act(() => {
      ui.walkFacing.value = undefined;
    });
    await pin('Traveller');
    expect(reminder()?.textContent).toContain('Traveller · 5 ft east');
    expect(nearby()!.textContent).not.toMatch(/Ahead|Behind|To your/);
    expect(reminder()?.textContent).not.toContain('Iron gate');
    expect(nearby()!.textContent).not.toContain('Warden');
    await act(() => nearby()!.querySelector('summary')!.click());
    await draw({ ...base, creatures: base.creatures.filter((c) => c.entityId !== 'mystery') });
    expect(nearby()!.textContent).not.toContain('Traveller');
    expect(reminder()).toBeNull();
    await draw(base);
    expect(reminder()).toBeNull();
    for (const next of [
      { ...base, objects: base.objects.map((o) => ({ ...o, carriedBy: 'west' })) },
      { ...base, you: { ...base.you, playerId: 'new-reader' } },
      { ...base, sessionId: 'other' },
      { ...base, adventureId: 'another' },
      { ...base, location: { ...base.location, id: 'upstairs' } },
    ]) {
      await pin('Iron gate');
      expect(reminder()?.textContent).toContain('Iron gate');
      await draw(next);
      expect(reminder()).toBeNull();
      await draw(base);
      expect(reminder()).toBeNull();
    }
    await pin('Iron gate');
    await act(() => reminder()!.querySelector('button')!.click());
    expect(reminder()).toBeNull();
    await pin('Iron gate');
    await draw({ ...base, you: { ...base.you, characterIds: ['east', 'west'] } });
    expect(reminder()).toBeNull();
    expect(nearby()!.textContent).toContain('East bank');
    expect(nearby()!.textContent).toContain('Iron gate · closed');
    expect(nearby()!.textContent).toContain('Warden');
    expect(nearby()!.textContent).toContain('Box');
    expect(nearby()!.textContent).not.toContain('Traveller');
    await draw({
      ...base,
      creatures: [{ ...base.creatures[0]!, position: { x: 900, y: 0, z: 300 } }],
    });
    expect(root.textContent).toContain('No known area');
    expect(root.textContent).not.toContain('Iron gate');
    await press();
    expect(root.textContent).not.toContain('No known area');
    expect(play.draft.value).toBe('I signal to my friend.');
    expect(play.chosenTargets.value).toEqual(['gate']);
    expect(sent).toEqual([]);
  } finally {
    render(null, root);
    root.remove();
  }
});
it('finds and pins a nearby ally from Party without pointing through an area boundary (#558)', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const play = createPlayModel({ ui, submit: (c: CommandInput) => sent.push(c), hostNow: () => 0 });
  const handouts = createHandoutReader(),
    root = document.createElement('div');
  document.body.append(root);
  const draw = async (col: number, actor = 'hero') => {
    const view = {
      you: { playerId: 'p', characterIds: [actor] },
      gameMasterId: 'aldric',
      players: [],
      location: {
        id: 'scene',
        map: {
          minCol: 0,
          rows: ['AAB'],
          difficultTerrain: [
            [1, 0],
            [2, 0],
          ],
          halfCover: [
            [0, 0],
            [1, 0],
          ],
          threeQuartersCover: [[2, 0]],
          regions: [
            { key: 'A', id: 'arch', name: 'Arch' },
            { key: 'B', id: 'bridge', name: 'Bridge' },
          ],
        },
      },
      creatures: [
        {
          name: 'First',
          entityId: 'hero',
          faction: 'party',
          controlledBy: 'p',
          position: { x: 300, y: 0, z: 300 },
        },
        {
          name: 'Scout',
          entityId: 'scout',
          faction: 'party',
          controlledBy: null,
          down: true,
          position: { x: col * 600 + 300, y: 0, z: 300 },
        },
      ],
      objects: [],
      journal: [],
      queue: [],
      chronicle: [],
      transcript: [],
      objectives: [],
      adventureState: [],
      handouts: [],
      encounter: null,
    } as unknown as PlayerView;
    await act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, {
          view,
          play,
          handouts,
          character: undefined,
          combat: undefined,
          facing: ui.walkFacing,
        }),
        root,
      );
    });
  };
  const party = () => root.querySelector('[aria-label="Party on this map"]')!;
  const toggle = async () =>
    act(() => [...root.querySelectorAll('button')].find((b) => b.textContent === 'Party')!.click());
  const pin = () => root.querySelector('[aria-label="Pinned direction"]');
  try {
    play.draft.value = 'Help our scout.';
    play.chosenTargets.value = ['scout'];
    await draw(1);
    await toggle();
    expect(party().textContent).toContain('First · You · Your position');
    expect(party().textContent).toContain('Arch · 5 ft east');
    expect(party().textContent).toContain('Down');
    expect(party().querySelectorAll('button')).toHaveLength(1);
    await act(() => {
      ui.walkFacing.value = { actor: 'hero', heading: 'north' };
    });
    expect(party().textContent).toContain('5 ft east · To your right');
    await act(() =>
      party().querySelector<HTMLButtonElement>('[aria-label="Pin direction to Scout"]')!.click(),
    );
    await toggle();
    expect(pin()?.textContent).toContain('Scout · 5 ft east · To your right');
    const travel = () =>
      act(() => root.querySelector<HTMLButtonElement>('[aria-keyshortcuts="M"]')!.click());
    await travel();
    const marks = () => [...root.querySelectorAll('.travel__terrain')].map((n) => n.textContent);
    expect(marks()).toEqual([
      '1 difficult square · +5 ft each in combat · Nearest · 5 ft east · To your right',
      'Half Cover · 2 squares · +2 on a line across a mark · Nearest · Here',
      '1 difficult square · +5 ft each in combat',
      'Three-Quarters Cover · 1 square · +5 on a line across a mark',
    ]);
    expect(root.textContent).toContain('Standing on a mark alone gives no bonus');
    expect(pin()?.textContent).toContain('Scout · 5 ft east · To your right');
    await act(() => {
      ui.walkFacing.value = { actor: 'other', heading: 'north' };
    });
    expect(marks()[0]).toMatch(/Nearest · 5 ft east$/);
    await act(() => {
      ui.walkFacing.value = { actor: 'hero', heading: 'north' };
    });
    await travel();
    await toggle();
    expect(party().querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
    await act(() => {
      ui.walkFacing.value = { actor: 'other', heading: 'north' };
    });
    expect(party().textContent).not.toContain('To your right');
    await draw(2);
    expect(party().textContent).toContain('Bridge');
    expect(party().textContent).not.toMatch(/ft|Pin direction/);
    expect(pin()).toBeNull();
    await draw(1, 'absent');
    expect(party().textContent).not.toMatch(/ft|Pin direction|Your position/);
    expect(play.draft.value).toBe('Help our scout.');
    expect(play.chosenTargets.value).toEqual(['scout']);
    expect(sent).toEqual([]);
  } finally {
    await act(() => render(null, root));
    root.remove();
  }
});

it('announces a controlled roll or turn on another board without changing focus (#606)', async () => {
  const ui = createUiState();
  const root = document.createElement('div');
  const changes: string[] = [];
  const idle = () => {};
  const actions = {
    focusCharacter: (id: string) => changes.push(id),
    changeGameMaster: idle,
    toggleGrid: idle,
    togglePerf: idle,
    toggleHelp: idle,
    resetBoard: idle,
    enterVr: idle,
  };
  const make = (active = 'one', controller = 'me', roster = ['one', 'two']) => {
    const person = (entityId: string, name: string, controlledBy: string) => ({
      entityId,
      name,
      controlledBy,
    });
    const first = {
      location: { id: 'field', name: 'Field' },
      creatures: [person('one', 'Scout', 'me')],
    };
    const second = {
      location: { id: 'bridge', name: 'Bridge' },
      creatures: [person('two', 'Guide', controller), person('three', 'Stranger', 'guest')],
      encounter: {
        turn: { yours: true, creatureId: 'two' },
        roll: null,
      },
    };
    return {
      ...(active === 'one' ? first : second),
      locations: [first, second],
      queue: [],
      you: { characterIds: roster, playerId: 'me', isHost: false },
    } as unknown as PlayerView;
  };
  const show = async (view: PlayerView) => {
    await act(() => {
      ui.view.value = view;
      render(h(Hud, { ui, gm: undefined, actions }), root);
    });
    return root.querySelector('[role=status]')?.textContent ?? '';
  };
  try {
    const view = make();
    expect(await show(view)).toBe('Turn waiting for Guide · Bridge');
    const select = root.querySelector('select')!;
    expect(select.value).toBe('one');
    expect(select.getAttribute('aria-describedby')).toBe('hud-other-board');
    const rollView = make();
    const fight = rollView.locations[1]!.encounter!;
    fight.roll = { yours: true, creatureId: 'two', kind: 'initiative' } as NonNullable<
      typeof fight.roll
    >;
    expect(await show(rollView)).toBe('Roll waiting for Guide · Bridge');
    for (const [creatureId, yours] of [
      ['three', false],
      ['three', true],
      ['two', false],
      ['one', true],
    ] as const) {
      const next = make();
      next.locations[1]!.encounter!.roll = { ...fight.roll, creatureId, yours };
      expect(await show(next)).toBe('');
    }
    expect(await show({ ...view, attention: {} as NonNullable<PlayerView['attention']> })).toBe('');
    expect(await show(make('two'))).toBe('');
    expect(await show(make('one', 'guest'))).toBe('');
    expect(root.querySelector('select')).toBeNull();
    expect(await show(make('one', 'me', []))).toBe('');
    expect(root.textContent).not.toContain('Stranger');
    expect(await show(view)).toContain('Guide');
    expect(changes).toEqual([]);
    expect(ui.view.value?.you.characterIds[0]).toBe('one');
    const pick = root.querySelector('select')!;
    await act(() => {
      pick.value = 'two';
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(changes).toEqual(['two']);
  } finally {
    await act(() => render(null, root));
  }
});

it.each([true, false])(
  'tracks each visible turn and pending roll in Party, controller %s (#683)',
  async (controller) => {
    const root = document.createElement('div');
    const creatures = ['Scout', 'Guard', 'Bystander'].map((name, col) => ({
      entityId: name.toLowerCase(),
      name,
      controlledBy: 'owner',
      faction: 'party',
      position: { x: 300 + 600 * col, y: 0, z: 300 },
    }));
    const draw = async (active?: string, roller?: string, kind = 'initiative') => {
      const view = {
        you: {
          playerId: controller ? 'owner' : 'guest',
          characterIds: controller ? ['scout', 'guard'] : [],
        },
        players: [{ playerId: 'owner', displayName: 'Walker' }],
        creatures,
        location: { map: { rows: ['AAA'], regions: [{ key: 'A', id: 'camp', name: 'Camp' }] } },
        encounter:
          active || roller
            ? {
                combatants: [
                  {
                    creatureId: 'scout',
                    side: 'party',
                    status: 'fighting',
                    ...(active === 'guard' && roller
                      ? {
                          reactionSpent: true,
                          concentrationDetail: { name: 'Bless', rounds: 0 },
                        }
                      : {}),
                  },
                  { creatureId: 'guard', side: 'party' },
                  { creatureId: 'bystander', side: 'foes' },
                  { creatureId: 'absent', side: 'party' },
                ],
                turn: active ? { creatureId: active, yours: controller } : null,
                roll: roller
                  ? {
                      creatureId: roller,
                      kind,
                      yours: controller,
                      attackName: 'Hidden weapon',
                      targetId: 'Hidden target',
                    }
                  : null,
              }
            : null,
      } as unknown as PlayerView;
      await act(() =>
        render(
          h(PartyPanel, {
            view,
            hp: new Map(),
            actor: controller ? 'scout' : undefined,
            facing: undefined,
            pinControl: () => null,
          }),
          root,
        ),
      );
      expect(root.textContent).not.toMatch(/Hidden weapon|Hidden target|absent/);
      return root.querySelectorAll('li');
    };
    try {
      let members = await draw(undefined, 'guard');
      expect(members[1]!.textContent).toContain('Initiative roll pending');
      expect(root.textContent).not.toContain('Current turn');
      members = await draw('guard', 'scout', 'attack');
      expect(members[0]!.textContent).toContain('Attack roll pending');
      expect(members[0]!.textContent?.includes('Concentrating on Bless · ends this round')).toBe(
        controller,
      );
      expect(members[0]!.textContent?.includes('Reaction spent until your next turn')).toBe(
        controller,
      );
      expect(members[1]!.textContent).not.toMatch(/Concentrating|Reaction spent/);
      expect(members[0]!.textContent?.includes('Your position')).toBe(controller);
      expect(members[0]!.hasAttribute('aria-current')).toBe(false);
      expect(members[1]!.textContent).toContain('Current turn');
      expect(members[1]!.getAttribute('aria-current')).toBe('true');
      expect(members[1]!.textContent).not.toContain('roll pending');
      for (const label of ['Damage', 'Healing']) {
        members = await draw('scout', 'scout', label.toLowerCase());
        expect(members[0]!.textContent).toContain('Current turn · ' + label + ' roll pending');
        expect(members[1]!.textContent).not.toContain('Current turn');
      }
      await draw('guard');
      expect(root.textContent).not.toMatch(/roll pending|Concentrating|Reaction spent/);
      for (const id of ['bystander', 'absent', undefined]) {
        await draw(id, id);
        expect(root.textContent).not.toMatch(/Current turn|roll pending/);
        expect(root.querySelector('[aria-current]')).toBeNull();
      }
    } finally {
      await act(() => render(null, root));
    }
  },
);

it('uses only the projected party AC and current effects during a fight (#568)', async () => {
  const root = document.createElement('div');
  const draw = async (armorClass?: number, conditions?: string[]) => {
    const view = {
      you: { playerId: 'reader', characterIds: [] },
      players: [],
      location: { map: { rows: ['A'], regions: [{ key: 'A', id: 'camp', name: 'Camp' }] } },
      creatures: [
        {
          entityId: 'guard',
          name: 'Scout',
          faction: 'party',
          exhaustion: 1,
          position: { x: 300, z: 300, y: 0 },
        },
      ],
      encounter:
        armorClass === undefined
          ? null
          : {
              combatants: [
                { creatureId: 'foe', side: 'foes', armorClass: 44, conditions: ['Hidden sentry'] },
                { creatureId: 'other', side: 'party', armorClass: 55, conditions: ['Off board'] },
                { creatureId: 'guard', side: 'party', armorClass, conditions },
              ],
            },
    } as unknown as PlayerView;
    await act(() => {
      render(
        h(PartyPanel, {
          view,
          hp: new Map(),
          actor: undefined,
          facing: undefined,
          pinControl: () => null,
        }),
        root,
      );
    });
  };
  try {
    await draw(19, [
      'Shield of Faith · +2 AC',
      'Protection from Energy · fire resistance',
      'Exhaustion 1',
    ]);
    expect(root.textContent).toContain('Armor Class 19');
    expect(root.textContent).toContain('Shield of Faith · +2 AC');
    expect(root.textContent).toContain('fire resistance');
    expect(root.textContent?.match(/Exhaustion 1/g)).toHaveLength(1);
    expect(root.textContent).not.toMatch(/Hidden sentry|Off board|44|55/);
    await draw(17);
    expect(root.textContent).toContain('Armor Class 17');
    expect(root.textContent).not.toMatch(/Shield of Faith|fire resistance|19/);
    await draw();
    expect(root.textContent).not.toMatch(/Armor Class|17/);
    expect(root.textContent).toContain('Scout');
  } finally {
    await act(() => render(null, root));
  }
});

it('shows current-map party HP to a guest without interrupting a draft (#456)', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [],
    lookups: string[] = [];
  const play = createPlayModel({
    ui,
    submit: (c: CommandInput) => sent.push(c),
    hostNow: () => 0,
    resourceLimits: (id) => {
      lookups.push(id);
      return id === 'scout' ? { hitPointMaximum: 18, spellSlots: [], uses: [] } : undefined;
    },
  });
  const root = document.createElement('div');
  document.body.append(root);
  const handouts = createHandoutReader();
  const member = {
    name: 'Scout',
    entityId: 'hero',
    templateId: 'scout',
    faction: 'party',
    controlledBy: 'owner',
    position: { x: -300, y: 0, z: 300 },
    hitPointBonus: 5,
    temporaryHp: 3,
    expended: { hitPointsLost: 7, spellSlots: {}, uses: {} },
    exhaustion: 1,
    keys: ['private-lock'],
  };
  const draw = async (step: number) => {
    const view = {
      seq: step + 1,
      gameMasterId: 'aldric',
      you: { playerId: 'reader', characterIds: [], isHost: false },
      players: [{ playerId: 'owner', displayName: 'Walker' }],
      creatures:
        step === 2
          ? []
          : [
              {
                ...member,
                ...(step === 1
                  ? {
                      down: true,
                      survival: { status: 'dying', successes: 1, failures: 2 },
                      expended: { ...member.expended, hitPointsLost: 23 },
                      temporaryHp: undefined,
                      position: { x: 300, y: 0, z: 300 },
                    }
                  : {}),
              },
              {
                name: 'Guard',
                entityId: 'guard',
                faction: 'party',
                controlledBy: null,
                position: { x: 900, y: 0, z: 300 },
              },
              { ...member, entityId: 'foe', faction: 'hostile', name: 'Rival', templateId: 'foe' },
              {
                ...member,
                entityId: 'passer',
                faction: 'neutral',
                name: 'Passerby',
                templateId: 'other',
              },
            ],
      location: {
        id: step === 2 ? 'elsewhere' : 'field',
        map: {
          minCol: -1,
          rows: ['AB#'],
          regions: [
            { key: 'A', id: 'arch', name: 'Arch' },
            { key: 'B', id: 'bridge', name: 'Bridge' },
          ],
        },
      },
      objects: [],
      journal: [],
      queue: [],
      transcript: [],
      chronicle: [],
      objectives: [],
      adventureState: [],
      handouts: [],
      encounter: null,
    } as unknown as PlayerView;
    await act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, { view, play, combat: undefined, character: undefined, handouts }),
        root,
      );
    });
  };
  try {
    await draw(0);
    await act(() => {
      play.draft.value = 'Wait here.';
    });
    await act(() =>
      [...root.querySelectorAll('button')].find((b) => b.textContent === 'Party')!.click(),
    );
    const panel = () => root.querySelector('[aria-label="Party on this map"]')!;
    const first = () => panel().querySelector('li')!.textContent;
    expect(first()).toContain('Scout · Walker');
    expect(first()).toContain('Arch');
    expect(first()).toContain('16/23 HP · 3 temporary HP · Exhaustion 1');
    expect(panel().querySelectorAll('li')[1]!.textContent).toBe('Guard');
    expect(panel().textContent).not.toMatch(/private-lock|Rival|Passerby/);
    await draw(1);
    expect(first()).toContain('Bridge');
    expect(first()).toContain('0/23 HP');
    expect(first()).toContain('1/3 successes · 2/3 failures');
    expect(first()).not.toMatch(/temporary HP|Arch/);
    await draw(2);
    expect(panel().textContent).toContain('No party members in view.');
    expect(panel().textContent).not.toContain('Scout');
    expect(lookups).toEqual(['scout']);
    expect(play.draft.value).toBe('Wait here.');
    expect(sent).toEqual([]);
  } finally {
    await act(() => render(null, root));
    root.remove();
  }
});

it('uses the worn instance at its original index and never sends a gear change to chat', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const deps = { ui, submit: (c: CommandInput) => sent.push(c) };
  const combat = createCombatModel(deps);
  const play = createPlayModel({ ...deps, combat, hostNow: () => 0 });
  const gear = [
    { item: 'club', equipped: false, quantity: 1, instanceId: 'club-1' },
    { item: 'chain-mail', equipped: true, quantity: 1, instanceId: 'mail-1', cost: '5 min' },
  ];
  const character = {
    entityId: 'hero',
    details: {
      spellcasting: [],
      equipment: [
        ...gear.map((g) => ({ ...g, name: g.item })),
        {
          name: 'Travel pack',
          quantity: 1,
          equipped: false,
          packed: [
            { name: 'Rope', quantity: 1 },
            { name: 'Holy Water', quantity: 0 },
          ],
        },
      ],
    },
  } as unknown as CharacterSheet;
  const host = document.createElement('div');
  document.body.append(host);
  const draw = async (canEquip: boolean) => {
    const view = {
      seq: 23,
      gameMasterId: 'aldric',
      you: { playerId: 'owner', characterIds: ['hero'] },
      creatures: [
        {
          entityId: 'hero',
          controlledBy: 'owner',
          gear,
          recoverableAmmo: 2,
          keys: canEquip ? ['gate', 'private-lock'] : [],
          canEquip,
          position: { x: 300, y: 0, z: 300 },
        },
      ],
      location: { id: 'field' },
      objects: [{ id: 'gate', kind: 'door', name: 'East gate', state: 'locked', cells: [] }],
      journal: [],
      queue: [],
      transcript: [],
      chronicle: [],
      objectives: [],
      adventureState: [],
      handouts: [],
      encounter: null,
    } as unknown as PlayerView;
    await act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, { view, play, combat, character, handouts: createHandoutReader() }),
        host,
      );
    });
  };
  try {
    await draw(true);
    await act(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Equipment')!.click(),
    );
    const button = () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Stow chain-mail · 5 min"]')!;
    expect(button().disabled).toBe(false);
    await act(() => button().click());
    expect(sent).toEqual([
      {
        type: 'EquipItem',
        payload: {
          characterId: 'hero',
          seq: 23,
          item: { kind: 'item', instanceId: 'mail-1' },
          equipped: false,
        },
      },
    ]);
    await act(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Inventory')!.click(),
    );
    await act(() =>
      [...host.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Recover ammunition'))!
        .click(),
    );
    const keys = () => host.querySelector('[aria-label="Carried keys"]');
    expect(keys()!.textContent).toContain('Key to East gate');
    expect(keys()!.textContent).toContain('1 key · Lock outside this view');
    expect(keys()!.textContent).not.toContain('private-lock');
    expect(sent[1]).toEqual({
      type: 'RecoverAmmunition',
      payload: { characterId: 'hero', seq: 23 },
    });
    expect(play.draft.value).toBe('');
    await act(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Equipment')!.click(),
    );
    await draw(false);
    expect(button().disabled).toBe(true);
    const pack = () => host.querySelector<HTMLDetailsElement>('details.pack-contents')!;
    expect(pack().textContent).toContain('Rope × 1');
    expect(pack().querySelector('button')).toBeNull();
    const inventory = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Inventory')!;
    await act(() => inventory().click());
    expect(keys()).toBeNull();
    await act(() => pack().querySelector('summary')!.click());
    expect(pack().textContent).toContain('Holy Water × 0');
    const use = () => pack().querySelector('button')!;
    expect(pack().querySelectorAll('button')).toHaveLength(1);
    expect(use().textContent).toBe('Use Rope');
    await act(() => use().click());
    expect(play.draft.value).toBe('I use my Rope.');
    expect(sent).toHaveLength(2);
    await act(() => inventory().click());
    expect(use().disabled).toBe(true);
    expect(play.draft.value).toBe('I use my Rope.');
    expect(sent).toHaveLength(2);
  } finally {
    render(null, host);
    host.remove();
  }
});
