// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it } from 'vitest';
import { PlayPanel } from '../src/components/PlayPanel';
import { createHandoutReader } from '../src/view-models/adventure';
import { createCombatModel } from '../src/view-models/combat';
import { createPlayModel, type CommandInput } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

const root = document.createElement('div');
afterEach(() => {
  render(null, root);
  root.remove();
});

async function mountFight() {
  const ui = createUiState();
  const sent: CommandInput[] = [];
  const deps = { ui, submit: (command: CommandInput) => sent.push(command) };
  const combat = createCombatModel(deps);
  const play = createPlayModel({ ...deps, combat, hostNow: () => 0 });
  const people = ['Hero', 'Wolf', 'Wolf'].map((name, i) => ({
    name,
    entityId: 'c' + i,
    size: 'medium',
    position: { x: 300 + i * 600, y: 0, z: 300 },
    controlledBy: i ? null : 'p1',
  }));
  ui.view.value = {
    seq: 1,
    gameMasterId: 'aldric',
    you: { playerId: 'p1', characterIds: ['c0'], isHost: false },
    creatures: people,
    location: { id: 'field' },
    objects: [],
    journal: [],
    queue: [],
    transcript: [],
    chronicle: [],
    encounter: {
      encounterId: 'test',
      name: 'Field',
      round: 2,
      roll: null,
      turn: { creatureId: 'c0', turnId: 45, yours: true, actionUsed: false, movementLeftFeet: 0 },
      combatants: people.map(({ entityId }, i) => ({
        creatureId: entityId,
        side: i ? 'foes' : 'party',
        status: 'fighting',
        health: 'unhurt',
        initiative: 15 - i,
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
    },
  } as unknown as PlayerView;
  document.body.append(root);
  await act(() =>
    render(
      h(PlayPanel, {
        ui,
        play,
        combat,
        newGame: () => {},
        handouts: createHandoutReader(),
        character: {
          entityId: 'c0',
          name: 'Hero',
          description: 'Scout',
          proficiencyBonus: 2,
          abilities: [],
          skills: [],
        },
      }),
      root,
    ),
  );
  return sent;
}

function button(name: string) {
  const match = [...root.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === name,
  );
  if (!match) throw Error('Missing button ' + name);
  return match;
}

it('opens Spellbook for a non-caster and attacks the chosen foe with the clicked weapon', async () => {
  const sent = await mountFight();
  await act(() => button('Spellbook').click());
  expect(root.querySelector('[aria-current="true"]')?.textContent).toContain('Hero');
  expect(root.querySelector('.combat__status')?.textContent).toContain('Action ready');
  expect(button('Dagger attack against Wolf · 3 · 10 ft · Out of reach').disabled).toBe(true);
  expect(sent).toEqual([]);
  await act(() => button('Shortbow attack against Wolf · 3 · 10 ft').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
  expect(button('Spellbook').getAttribute('aria-expanded')).toBe('false');
});

it('uses the drafted shot when the player clicks Attack in the tracker', async () => {
  const sent = await mountFight();
  const text = root.querySelector('textarea')!;
  await act(() => {
    text.value = 'I am shooting the wolf.';
    text.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const targets = root.querySelectorAll('[aria-label="Choose attack target"] button');
  expect(targets).toHaveLength(2);
  expect(sent).toEqual([]);
  await act(() => button('Attack Wolf in slot 2 with Shortbow').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c1' },
    },
  ]);
  expect(text.value).toBe('');
});
