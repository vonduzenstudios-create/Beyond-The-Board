// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { AdventureTools } from '../src/components/AdventureTools';
import { createHandoutReader } from '../src/view-models/adventure';
import { EventReview } from '../src/components/EventReview';
import { createPlayModel, type CommandInput } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

const click = async (host: HTMLElement, name: string) => {
  const button = [...host.querySelectorAll('button')].find((e) => e.textContent === name);
  expect(button, name).toBeDefined();
  await act(() => button!.click());
};

it('reviews the public record without sending a command, changing the draft or exposing private entries on reconnect', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const play = createPlayModel({
    ui,
    submit: (command: CommandInput) => sent.push(command),
    hostNow: () => 0,
  });
  const host = document.createElement('div');
  document.body.append(host);
  const draw = async (isHost: boolean, fresh = false) => {
    const view = {
      seq: 46,
      gameMasterId: 'aldric',
      you: { playerId: 'owner', isHost, characterIds: ['hero'] },
      creatures: [
        {
          entityId: 'hero',
          name: 'Scout',
          controlledBy: 'owner',
          position: { x: 300, y: 0, z: 300 },
        },
      ],
      location: { id: 'field' },
      objects: [],
      journal: [],
      queue: [],
      objectives: [],
      adventureState: [],
      handouts: [],
      encounter: null,
      transcript: fresh
        ? []
        : [
            ...Array.from({ length: 14 }, (_, i) => ({
              seq: i + 1,
              private: false,
              item: {
                kind: 'action',
                actorId: 'hero',
                adjudicationId: i + 1,
                text: 'Inspect marker ' + (i + 1) + '.',
              },
            })),
            {
              seq: 25,
              private: true,
              item: { kind: 'action', actorId: 'hero', adjudicationId: 25, text: 'Private order' },
            },
            {
              seq: 26,
              private: false,
              item: {
                kind: 'room',
                locationId: 'field',
                regionId: 'ford',
                regionName: 'The Ford',
                text: 'Water runs beneath the bridge.',
              },
            },
          ],
      chronicle: [{ seq: 30, private: true, adjudicationId: 25, text: 'Private answer' }],
    } as unknown as PlayerView;
    await act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, {
          view,
          play,
          character: undefined,
          combat: undefined,
          handouts: createHandoutReader(),
        }),
        host,
      );
    });
  };
  try {
    await draw(false);
    await click(host, 'Journal');
    expect(host.textContent).not.toContain('Event review');
    await draw(true);
    await act(() => {
      play.draft.value = 'I wait.';
    });
    await click(host, 'Event review');
    const labels = () =>
      [...host.querySelectorAll('.event-review__entries li')].map((e) => e.textContent);
    expect(labels()).toHaveLength(12);
    expect(labels()[0]).toContain('The Ford');
    expect(labels()[1]).toContain('marker 14.');
    await click(host, 'Show older events');
    expect(labels()).toHaveLength(15);
    expect(labels().at(-1)).toContain('marker 1.');
    expect(labels().join(' ')).not.toMatch(/Private order|Private answer/);
    const input = host.querySelector<HTMLInputElement>('[aria-label="Search shared events"]')!;
    await act(() => {
      input.value = ' FORD ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(labels()).toHaveLength(1);
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Event type"]')!;
    await act(() => {
      select.value = 'action';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.textContent).toContain('No matching events.');
    await click(host, 'Clear filters');
    expect(labels()).toHaveLength(12);
    await draw(true);
    expect(labels()).toHaveLength(12);
    await draw(true, true);
    expect(labels()).toHaveLength(0);
    expect(host.textContent).toContain('No shared events yet.');
    await draw(false);
    expect(host.textContent).not.toContain('Event review');
    expect(host.querySelector('.event-review')).toBeNull();
    expect(sent).toEqual([]);
    expect(play.draft.value).toBe('I wait.');
  } finally {
    render(null, host);
    host.remove();
  }
});

it('offers a guest shared dice, excludes text and private rolls, and replaces results on reconnect', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const play = createPlayModel({ ui, submit: (command) => sent.push(command), hostNow: () => 0 });
  const host = document.createElement('div');
  document.body.append(host);
  const dice = {
    initiatedBy: 'player',
    method: 'virtual',
    rawDice: [{ sides: 20, value: 9 }],
    kept: [9],
    modifierTotal: 4,
    total: 13,
  };
  const rows = [
    {
      kind: 'roll',
      actorId: 'a',
      adjudicationId: 1,
      ability: 'wisdom',
      success: true,
      openEnded: true,
      ...dice,
    },
    { kind: 'initiative', creatureId: 'a', dice: { ...dice, initiatedBy: 'system' } },
    {
      kind: 'attack',
      attackerId: 'a',
      targetId: 'b',
      attackName: 'Bow',
      hit: true,
      edge: 'none',
      dice: { ...dice, method: 'manual' },
    },
    { kind: 'combat-action', creatureId: 'a', label: 'takes cover' },
    { kind: 'damage', targetId: 'b', amount: 2, damageType: 'fire' },
    { kind: 'damage', targetId: 'b', amount: 13, damageType: 'cold', dice },
    { kind: 'combat-action', creatureId: 'a', label: 'regains 3 HP', dice },
    {
      kind: 'attack',
      attackerId: 'a',
      targetId: 'b',
      attackName: 'Private weapon',
      hit: true,
      edge: 'none',
      dice,
    },
  ];
  const draw = async (fresh = false) => {
    const view = {
      seq: 20,
      you: { playerId: 'guest', isHost: false, characterIds: ['a'] },
      gameMasterId: 'aldric',
      creatures: [
        { entityId: 'a', name: 'Scout', controlledBy: 'guest', position: { x: 300, y: 0, z: 300 } },
      ],
      location: { id: 'field' },
      encounter: null,
      objects: [],
      journal: [],
      objectives: [],
      adventureState: [],
      queue: [],
      chronicle: [],
      handouts: [],
      transcript: fresh
        ? []
        : rows.map((item, i) => ({ item, seq: i + 1, private: i === rows.length - 1 })),
    } as unknown as PlayerView;
    await act(() => {
      ui.view.value = view;
      render(
        h(AdventureTools, {
          view,
          play,
          character: undefined,
          combat: undefined,
          handouts: createHandoutReader(),
        }),
        host,
      );
    });
  };
  try {
    await draw();
    await act(() => {
      play.draft.value = 'I wait.';
    });
    await click(host, 'Journal');
    expect(host.textContent).not.toContain('Event review');
    await click(host, 'Dice history');
    const results = () =>
      [...host.querySelectorAll('.event-review__entries li')].map((row) => row.textContent);
    expect(results()).toHaveLength(5);
    expect(results()[0]).toContain('Healing · Virtual');
    expect(results()[1]).toContain('Damage · Virtual');
    expect(results()[2]).toContain('Attack · Manual');
    expect(results()[3]).toContain('Initiative · Automatic');
    expect(results()[4]).toContain('Check · Virtual');
    expect(results().join(' ')).not.toMatch(/Private weapon|takes cover|fire damage|Success|vs DC/);
    const search = host.querySelector<HTMLInputElement>('[aria-label="Search dice history"]')!;
    await act(() => {
      search.value = 'manual';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(results()).toHaveLength(1);
    expect(results()[0]).toContain('Bow');
    const type = host.querySelector<HTMLSelectElement>('[aria-label="Roll type"]')!;
    await act(() => {
      type.value = 'Healing';
      type.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.textContent).toContain('No matching rolls.');
    await click(host, 'Clear filters');
    await draw();
    expect(results()).toHaveLength(5);
    await draw(true);
    expect(host.textContent).toContain('No shared rolls yet.');
    expect(results()).toHaveLength(0);
    await click(host, 'Discoveries');
    expect(host.querySelector('.event-review')).toBeNull();
    expect(sent).toEqual([]);
    expect(play.draft.value).toBe('I wait.');
  } finally {
    render(null, host);
    host.remove();
  }
});

it.each([true, false])(
  'keeps shared combat separate from private and between-fight entries, host %s (#451)',
  async (isHost) => {
    const ui = createUiState(),
      sent: CommandInput[] = [];
    const play = createPlayModel({
      ui,
      submit: (c: CommandInput) => sent.push(c),
      hostNow: () => 0,
    });
    const handouts = createHandoutReader();
    const host = document.createElement('div');
    document.body.append(host);
    const dice = {
      initiatedBy: 'player',
      method: 'virtual',
      rawDice: [{ sides: 20, value: 11 }],
      kept: [11],
      modifierTotal: 3,
      total: 14,
    };
    const activity = (label: string) => ({ kind: 'combat-action', creatureId: 'scout', label });
    const end = {
      kind: 'encounter',
      change: 'ended',
      name: 'First fight',
      encounterId: 'one',
      outcome: 'victory',
    };
    const start = {
      kind: 'encounter',
      change: 'started',
      name: 'South bridge',
      encounterId: 'two',
    };
    const attack = {
      kind: 'attack',
      attackerId: 'scout',
      targetId: 'rat',
      attackName: 'Spear',
      hit: true,
      edge: 'none',
      dice,
    };
    const rows = [
      activity('dodges'),
      end,
      activity('stows armor'),
      start,
      { kind: 'initiative', creatureId: 'scout', dice },
      { ...attack, private: true, attackName: 'Hidden weapon' },
      attack,
      { kind: 'damage', attackerId: 'scout', targetId: 'rat', amount: 4, damageType: 'piercing' },
      { kind: 'fled', creatureId: 'rat' },
      { ...end, name: start.name, encounterId: 'two', outcome: 'foes-fled' },
      activity('rests'),
    ];
    const draw = async (items: unknown[], sessionId = 'a', active = false) => {
      const view = {
        seq: 22,
        sessionId,
        gameMasterId: 'aldric',
        you: { playerId: 'owner', isHost, characterIds: ['scout'] },
        creatures:
          sessionId === 'a'
            ? [
                {
                  name: 'Scout',
                  entityId: 'scout',
                  position: { x: 300, y: 0, z: 300 },
                  controlledBy: 'owner',
                },
                { name: 'Rat', entityId: 'rat', position: { x: 900, y: 0, z: 300 } },
              ]
            : [],
        location: { id: 'field' },
        objects: [],
        journal: [],
        queue: [],
        objectives: [],
        adventureState: [],
        handouts: [],
        chronicle: [{ adjudicationId: 12, seq: 12, text: 'Invented attack' }],
        encounter: active
          ? { name: 'Current fight', combatants: [], attacks: [], round: 2, turn: null, roll: null }
          : null,
        transcript: items.map((item, i) => ({
          item,
          seq: i + 1,
          private: !!(item as { private?: boolean }).private,
        })),
      } as unknown as PlayerView;
      await act(() => {
        ui.view.value = view;
        render(
          h(AdventureTools, { view, play, handouts, character: undefined, combat: undefined }),
          host,
        );
      });
    };
    const entries = () =>
      [...host.querySelectorAll('.event-review__entries li')].map((e) => e.textContent);
    try {
      await draw(rows);
      play.draft.value = 'I wait.';
      await click(host, 'Journal');
      await click(host, 'Combat log');
      expect(entries()).toHaveLength(8);
      expect(entries()[0]).toContain('South bridge');
      expect(entries()[1]).toContain('Rat flees');
      expect(entries().at(-1)).toContain('Scout dodges');
      expect(entries().join(' ')).not.toMatch(/Hidden weapon|stows armor|rests|Invented attack/);
      const input = host.querySelector<HTMLInputElement>('[aria-label="Search combat log"]')!;
      await act(() => {
        input.value = 'first FIGHT';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(entries()).toHaveLength(2);
      const type = host.querySelector<HTMLSelectElement>('[aria-label="Combat entry type"]')!;
      await act(() => {
        type.value = 'attack';
        type.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(host.textContent).toContain('No matching combat entries.');
      await act(() => {
        input.value = 'Scout';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(entries()).toHaveLength(1);
      expect(entries()[0]).toContain('Spear');
      await draw([]);
      expect(host.textContent).toContain('No shared combat entries yet.');
      await draw([activity('stows armor'), start, attack], 'b', true);
      await click(host, 'Journal');
      await click(host, 'Combat log');
      expect(entries()).toHaveLength(2);
      expect(entries()[0]).toContain('Someone attacks Someone');
      expect(entries().join(' ')).not.toContain('Scout');
      await draw([activity('dodges'), attack], 'b', true);
      expect(entries()).toHaveLength(2);
      expect(entries()[1]).toContain('Current fight');
      expect(play.draft.value).toBe('I wait.');
      expect(sent).toEqual([]);
    } finally {
      render(null, host);
      host.remove();
    }
  },
);

it('omits provisional text and preserves the event order provided to other panels', async () => {
  const host = document.createElement('div');
  const log = [
    { kind: 'notice', key: 'notice', text: 'An encounter ends.' },
    { kind: 'streaming', key: 'pending', text: 'Unfinished entry' },
  ] as const;
  try {
    await act(() => {
      render(h(EventReview, { log }), host);
    });
    expect(host.textContent).toContain('An encounter ends.');
    expect(host.textContent).not.toContain('Unfinished entry');
    expect(log[0].key).toBe('notice');
  } finally {
    render(null, host);
  }
});
