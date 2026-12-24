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
      spells: [
        {
          id: 'fire-bolt',
          source: 'wizard',
          name: 'Fire Bolt',
          level: 0,
          slots: [0],
          rangeFeet: 120,
          bonus: false,
          healing: false,
          summary: '1d10 fire',
        },
        {
          id: 'magic-missile',
          source: 'wizard',
          name: 'Magic Missile',
          level: 1,
          slots: [1, 2],
          rangeFeet: 120,
          bonus: false,
          healing: false,
          summary: '3 darts',
        },
        {
          id: 'healing-word',
          source: 'cleric',
          name: 'Healing Word',
          level: 1,
          slots: [1],
          rangeFeet: 60,
          bonus: true,
          healing: true,
          summary: 'Healing',
        },
      ],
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

async function draft(value: string) {
  const text = root.querySelector('textarea')!;
  await act(() => {
    text.value = value;
    text.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const bolt = {
  type: 'CombatAction',
  payload: {
    turnId: 45,
    characterId: 'c0',
    action: 'cast',
    spellId: 'fire-bolt',
    source: 'wizard',
    level: 0,
    targetId: 'c2',
  },
};
it('clicks a spell and a numbered foe without spending anything on the first click', async () => {
  const sent = await mountFight();
  await act(() => button('Spellbook').click());
  await act(() => button('Fire Bolt').click());
  expect(sent).toEqual([]);
  await act(() => button('Cast Fire Bolt on Wolf · 3 · 10 ft').click());
  expect(sent).toEqual([bolt]);
});
it('resolves the same command from a declaration and does not substitute a weapon on ambiguity', async () => {
  const sent = await mountFight();
  await draft('Aldric, I am casting Fire Bolt at the wolf.');
  expect(root.querySelectorAll('[aria-label="Choose action target"] button')).toHaveLength(2);
  expect(sent).toEqual([]);
  await draft("I'm casting Fire Bolt on wolf 3!");
  await act(() => button('Cast').click());
  expect(sent).toEqual([bolt]);
});
it('selects a higher slot explicitly and supports self healing', async () => {
  const sent = await mountFight();
  await draft('I cast Magic Missile at the closest wolf at level 2.');
  await act(() => button('Cast').click());
  await draft('I cast Healing Word on myself');
  await act(() => button('Cast').click());
  expect(sent).toMatchObject([
    { payload: { level: 2, targetId: 'c1', spellId: 'magic-missile' } },
    { payload: { level: 1, targetId: 'c0', spellId: 'healing-word' } },
  ]);
});
it('binds tactics to the current turn', async () => {
  const sent = await mountFight();
  await act(() => button('Dodge').click());
  await act(() => button('Disengage').click());
  expect(sent).toMatchObject([
    { payload: { turnId: 45, action: 'dodge' } },
    { payload: { turnId: 45, action: 'disengage' } },
  ]);
});

it('accepts spoken ordinal targets and a quoted label while leaving questions alone', async () => {
  const sent = await mountFight();
  await draft('Can I cast Fire Bolt on wolf three?');
  expect(root.querySelectorAll('[aria-label="Choose action target"] button')).toHaveLength(0);
  expect(sent).toEqual([]);
  await draft("Aldric, I'd like to cast Fire Bolt on wolf number three.");
  await act(() => button('Cast').click());
  await draft('I cast Fire Bolt at “Wolf · 3”.');
  await act(() => button('Cast').click());
  expect(sent).toEqual([bolt, bolt]);
});

it('accepts the exact target-slot declaration given to Aldric', async () => {
  const sent = await mountFight();
  await draft('I cast Magic Missile on slot 3 at level 2.');
  await act(() => button('Cast').click());
  await draft('I cast Fire Bolt at the closer wolf.');
  await act(() => button('Cast').click());
  expect(sent).toMatchObject([
    { payload: { targetId: 'c2', spellId: 'magic-missile', level: 2 } },
    { payload: { targetId: 'c1', spellId: 'fire-bolt' } },
  ]);
});
