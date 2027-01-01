// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { AdventureTools } from '../src/components/AdventureTools';
import { createHandoutReader } from '../src/view-models/adventure';
import type { CharacterSheet } from '../src/view-models/character';
import { createCombatModel } from '../src/view-models/combat';
import { createPlayModel, type CommandInput } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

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
    await draw(base, true);
    await press();
    expect(nearby()).toBeNull();
    await draw(base);
    await press();
    expect(nearby()!.textContent).toContain('West bank');
    expect(nearby()!.textContent).toContain('Known Traveller');
    expect(nearby()!.textContent).not.toMatch(/Warden|Box|Hidden sack|mystery/);
    expect(nearby()!.textContent).toContain('Iron gate · closed');
    expect(nearby()!.querySelectorAll('button')).toHaveLength(0);
    await act(() => nearby()!.querySelector('summary')!.click());
    await draw({ ...base, creatures: base.creatures.filter((c) => c.entityId !== 'mystery') });
    expect(nearby()!.textContent).not.toContain('Traveller');
    await draw({ ...base, you: { ...base.you, characterIds: ['east', 'west'] } });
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
