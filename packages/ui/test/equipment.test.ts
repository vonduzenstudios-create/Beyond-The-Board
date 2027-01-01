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
          canEquip,
          position: { x: 300, y: 0, z: 300 },
        },
      ],
      location: { id: 'field' },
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
