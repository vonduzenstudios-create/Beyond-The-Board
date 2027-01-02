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

it.each([true, false])(
  'reads current party objectives during combat without changing the draft, host %s (#503)',
  async (isHost) => {
    const ui = createUiState(),
      sent: CommandInput[] = [];
    const play = createPlayModel({
      ui,
      submit: (cmd: CommandInput) => sent.push(cmd),
      hostNow: () => 0,
    });
    const host = document.createElement('div'),
      handouts = createHandoutReader();
    document.body.append(host);
    const show = async (playerId: string, adventureId: string, complete = false, empty = false) => {
      const view = {
        sessionId: 'day',
        adventureId,
        seq: complete ? 12 : 10,
        gameMasterId: 'aldric',
        you: { playerId, isHost, characterIds: [] },
        creatures: [],
        location: { id: 'arch' },
        objects: [],
        queue: [],
        transcript: [],
        chronicle: [{ private: true, text: 'Private reply' }],
        journal: [{ private: true, text: 'Private note' }],
        handouts: [{ id: 'letter', private: true, title: 'Unrelated handout' }],
        objectives: empty
          ? []
          : [
              { id: 'one', text: 'Meet the guide', complete, optional: false },
              { id: 'two', text: 'Mark a crossing', complete: true, optional: true },
              { id: 'three', text: 'Light a lantern', complete: false, optional: true },
            ],
        adventureState: empty ? [] : [{ id: 'signal', label: 'Signal', value: 'Green' }],
        ending: complete && !empty ? { id: 'done', text: 'Reached the gate' } : null,
        encounter: {
          encounterId: 'field',
          round: 1,
          combatants: [],
          attacks: [],
          turn: null,
          roll: null,
        },
      } as unknown as PlayerView;
      await act(() => {
        ui.view.value = view;
        render(
          h(AdventureTools, { view, play, character: undefined, combat: undefined, handouts }),
          host,
        );
      });
    };
    const rows = () =>
      [...host.querySelectorAll('[aria-label="Party objectives"] li p')].map((p) => p.textContent);
    const pick = async (status: string) => {
      await act(() => {
        const select = host.querySelector<HTMLSelectElement>('[aria-label="Objective status"]')!;
        select.value = status;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };
    const input = () =>
      host.querySelector<HTMLInputElement>('[aria-label="Search quest journal"]')!;
    const search = async (term: string) => {
      await act(() => {
        input().value = term;
        input().dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    try {
      await show('reader', 'first');
      play.draft.value = 'Unsent plan';
      await click(host, 'Journal');
      await click(host, 'Quests');
      expect(rows()).toEqual(['Meet the guide', 'Mark a crossing', 'Light a lantern']);
      expect(host.textContent).toContain('1 of 3 complete');
      expect(host.textContent).not.toMatch(/Private|Unrelated/);
      await pick('optional');
      expect(rows()).toEqual(['Mark a crossing', 'Light a lantern']);
      expect(host.textContent).toContain('Done · Optional');
      await pick('complete');
      expect(rows()).toEqual(['Mark a crossing']);
      await pick('open');
      await search(' GUIDE ');
      expect(rows()).toEqual(['Meet the guide']);
      await show('reader', 'first', true);
      expect(host.textContent).toContain('No matching quest entries.');
      await click(host, 'Clear filters');
      expect(document.activeElement).toBe(input());
      expect(host.textContent).toContain('2 of 3 complete');
      expect(host.textContent).toContain('Reached the gate');
      await search('green');
      expect(rows()).toEqual([]);
      expect(host.textContent).toContain('Signal');
      expect(host.textContent).not.toContain('Reached the gate');
      await show('another', 'first');
      expect(input().value).toBe('');
      await pick('optional');
      await search('lantern');
      await show('another', 'second', false, true);
      expect(input().value).toBe('');
      expect(host.textContent).toContain('No party objectives or updates yet.');
      expect(play.draft.value).toBe('Unsent plan');
      expect(sent).toEqual([]);
    } finally {
      await act(() => render(null, host));
      host.remove();
    }
  },
);
it.each([true, false])(
  'separates personal notes by recipient and clears private search on switch, host %s (#467)',
  async (isHost) => {
    const ui = createUiState(),
      sent: CommandInput[] = [];
    const play = createPlayModel({
      ui,
      submit: (cmd: CommandInput) => sent.push(cmd),
      hostNow: () => 0,
    });
    const host = document.createElement('div'),
      handouts = createHandoutReader();
    document.body.append(host);
    const draw = async (playerId = 'first', empty = false) => {
      const view = {
        sessionId: 'session',
        adventureId: 'field',
        seq: 8,
        gameMasterId: 'aldric',
        you: { playerId, isHost, characterIds: [] },
        creatures: [],
        location: { id: 'arch' },
        objects: [],
        journal: empty
          ? []
          : [
              { kind: 'fact', title: 'Camp', text: 'Lanterns', private: false },
              { kind: 'told', title: 'Guard', text: 'Whisper for ' + playerId, private: true },
              { kind: 'discovery', title: 'Sign', text: 'Chalk mark', private: true },
            ],
        handouts: empty
          ? []
          : [
              { id: 'a', title: 'Announcement', text: 'Public page', private: false },
              { id: 'b', title: 'Letter', text: 'Handwritten clue', private: true },
            ],
        chronicle: empty
          ? []
          : [
              { seq: 2, adjudicationId: 1, text: 'Quiet reply', private: true },
              { seq: 5, adjudicationId: 3, text: 'Spoken aloud', private: false },
              { seq: 8, adjudicationId: 6, text: 'Latest reply', private: true },
            ],
        transcript: [],
        queue: [],
        objectives: [],
        adventureState: [],
        encounter: null,
      } as unknown as PlayerView;
      await act(() => {
        ui.view.value = view;
        handouts.receive(view);
        render(
          h(AdventureTools, { view, play, character: undefined, combat: undefined, handouts }),
          host,
        );
      });
    };
    const field = () => host.querySelector<HTMLInputElement>('input[type=search]')!;
    const search = async (value: string) =>
      act(() => {
        field().value = value;
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    try {
      await draw();
      await act(() => {
        play.draft.value = 'Waiting.';
      });
      await click(host, 'Journal');
      expect(host.textContent).toContain('Lanterns');
      expect(host.textContent).toContain('Announcement');
      expect(host.textContent).not.toMatch(/Letter|Whisper|Chalk|Quiet reply/);
      await click(host, 'Only you');
      expect(host.textContent).toContain('Whisper for first');
      expect(host.textContent).toContain('Chalk mark');
      expect(host.textContent).not.toMatch(/Lanterns|Announcement|Spoken aloud/);
      const replies = Array.from(host.querySelectorAll('li')).map((el) => el.textContent);
      expect(replies.slice(0, 2)).toEqual(['Latest reply', 'Quiet reply']);
      await search(' HANDwritten ');
      expect(host.textContent).toContain('Letter');
      expect(host.textContent).not.toMatch(/Guard|reply/);
      await click(host, 'Read');
      expect(handouts.current.value?.id).toBe('b');
      handouts.close();
      await click(host, 'Discoveries');
      expect(field().value).toBe('');
      expect(host.textContent).not.toContain('Letter');
      await click(host, 'Only you');
      expect(field().value).toBe('');
      await search('first');
      await draw('second');
      expect(field().value).toBe('');
      expect(host.textContent).toContain('Whisper for second');
      expect(host.textContent).not.toContain('Whisper for first');
      await draw('second', true);
      expect(host.textContent).not.toMatch(/Letter|Whisper|Chalk|Quiet reply/);
      expect(host.textContent).toContain('No personal entries yet.');
      expect(play.draft.value).toBe('Waiting.');
      expect(sent).toEqual([]);
    } finally {
      await act(() => render(null, host));
      host.remove();
    }
  },
);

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
    expect(document.activeElement).toBe(host.querySelectorAll('.event-review__entries > li')[12]);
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
    expect(document.activeElement).toBe(input);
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
      rawDice: [
        { sides: 20, value: 3 },
        { sides: 20, value: 9 },
      ],
      modifiers: [
        { label: 'Wisdom', value: 2 },
        { label: 'Proficiency', value: 2 },
      ],
    },
    { kind: 'initiative', creatureId: 'a', dice: { ...dice, initiatedBy: 'system' } },
    {
      kind: 'attack',
      attackerId: 'a',
      targetId: 'b',
      attackName: 'Bow',
      hit: true,
      edge: 'none',
      dice: {
        ...dice,
        method: 'manual',
        rawDice: [...dice.rawDice, { sides: 4, value: 3 }],
        kept: [9, 3],
        bane: true,
        total: 10,
      },
    },
    { kind: 'combat-action', creatureId: 'a', label: 'takes cover' },
    { kind: 'damage', targetId: 'b', amount: 2, damageType: 'fire' },
    {
      kind: 'damage',
      targetId: 'b',
      amount: 13,
      damageType: 'cold',
      dice: {
        ...dice,
        rawDice: [
          { sides: 6, value: 2 },
          { sides: 6, value: 6 },
        ],
        kept: [2, 6],
        greatWeaponFighting: true,
      },
    },
    { kind: 'combat-action', creatureId: 'a', label: 'regains 3 HP', dice },
    {
      kind: 'attack',
      attackerId: 'a',
      targetId: 'b',
      attackName: 'Private weapon',
      hit: true,
      edge: 'none',
      dice: { ...dice, rawDice: [{ sides: 12, value: 9 }] },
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
    const details = host.querySelectorAll<HTMLDetailsElement>('.event-review__entries details');
    expect(details).toHaveLength(5);
    expect(details[4]!.open).toBe(false);
    const values = (index: number) =>
      [...details[index]!.querySelectorAll('dd')].map((e) => e.textContent);
    expect(values(4)).toEqual(['d20 · 3, d20 · 9', '9', 'Wisdom +2, Proficiency +2', '+4', '13']);
    expect(values(2)).toEqual(['d20 · 9, d4 · 3', '9, −3 (Bane)', '+4', '10']);
    expect(values(1)).toEqual(['d6 · 2, d6 · 6', '2→3, 6', '+4', '13']);
    const search = host.querySelector<HTMLInputElement>('[aria-label="Search dice history"]')!;
    const query = async (value: string) =>
      act(() => {
        search.value = value;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await query('D12');
    expect(results()).toEqual([]);
    await query('d12 9');
    expect(results()).toEqual([]);
    await query('Bane');
    expect(results()).toHaveLength(1);
    expect(results()[0]).toContain('Attack · Manual');
    await query('2→3');
    expect(results()).toHaveLength(1);
    expect(results()[0]).toContain('Damage · Virtual');
    await query('pRoFiCieNCy');
    expect(results()).toHaveLength(1);
    expect(results()[0]).toContain('Check · Virtual');
    await query('d4');
    expect(results()).toHaveLength(1);
    expect(results()[0]).toContain('Attack · Manual');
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
    await query('d6 · 6');
    expect(results()).toHaveLength(1);
    await draw(true);
    expect(host.textContent).toContain('No shared rolls yet.');
    expect(results()).toHaveLength(0);
    expect(host.querySelector('.roll-details')).toBeNull();
    await click(host, 'Discoveries');
    expect(host.querySelector('.event-review')).toBeNull();
    expect(sent).toEqual([]);
    expect(play.draft.value).toBe('I wait.');
  } finally {
    render(null, host);
    host.remove();
  }
});

it('shows recorded weapon sets, adjustments and extras without guessing from the raw totals (#714)', async () => {
  const ui = createUiState();
  const play = createPlayModel({ ui, submit: () => {}, hostNow: () => 0 });
  const host = document.createElement('div');
  const draw = async (faces: number[], kept: number[], total: number, extra = false) => {
    const dice = {
      method: 'manual',
      initiatedBy: 'player',
      modifierTotal: 2,
      total,
      kept,
      rawDice: faces.map((value, i) => ({ sides: extra && i === 4 ? 8 : 6, value })),
      savageSetSize: 2,
      greatWeaponFighting: true,
    };
    const item = { kind: 'damage', targetId: 'b', amount: total, damageType: 'slashing', dice };
    ui.view.value = {
      seq: 2,
      you: { playerId: 'p', characterIds: ['a'] },
      creatures: [],
      objects: [],
      queue: [],
      chronicle: [],
      transcript: [
        { seq: 1, item },
        { seq: 2, item, private: true },
      ],
    } as unknown as PlayerView;
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'dice' }), host));
    expect(host.querySelectorAll('.roll-details')).toHaveLength(1);
    return [...host.querySelectorAll('dl > *')].map((el) => el.textContent);
  };
  try {
    // A counts as nine even though the raw sum of B is higher.
    expect(await draw([6, 1, 4, 4, 7], [6, 1, 7], 18, true)).toEqual([
      'Set A · kept',
      'd6 · 6, d6 · 1',
      'Set B',
      'd6 · 4, d6 · 4',
      'Extra dice',
      'd8 · 7',
      'Kept',
      '6, 1→3, 7',
      'Modifier total',
      '+2',
      'Roll total',
      '18',
    ]);
    expect((await draw([5, 1, 5, 4], [5, 4], 11)).slice(0, 5)).toEqual([
      'Set A',
      'd6 · 5, d6 · 1',
      'Set B · kept',
      'd6 · 5, d6 · 4',
      'Kept',
    ]);
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    for (const text of ['Set A kept', 'Set B · kept', 'd6 1', '']) {
      await act(() => {
        search.value = text;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(host.querySelectorAll('li')).toHaveLength(text === 'Set A kept' ? 0 : 1);
    }
    expect((await draw([5, 2, 5, 2], [5, 2], 10))[0]).toBe('Set A · kept');
    expect((await draw([5, 2, 4, 4], [5, 2], 10))[0]).toBe('Set A · kept');
    expect((await draw([5, 2, 4], [5, 2], 10))[0]).toBe('Rolled');
    expect((await draw([5, 2, 4, 7], [4, 7], 13))[0]).toBe('Rolled');
    expect((await draw([5, 2, 5, 3], [5, 4], 11))[0]).toBe('Rolled');
    expect((await draw([5, 2, 4, 4, 7], [5, 2, 5], 15, true))[0]).toBe('Rolled');
  } finally {
    render(null, host);
  }
});

it('shows a new public saving throw once with its original Bane die (#756)', async () => {
  const ui = createUiState();
  const play = createPlayModel({ ui, submit: () => {}, hostNow: () => 0 });
  const host = document.createElement('div');
  const summary = { kind: 'combat-action', creatureId: 'a', label: 'Wisdom save 13 vs DC 14' };
  const item = {
    ...summary,
    rollKind: 'save',
    dice: {
      method: 'virtual',
      initiatedBy: 'system',
      rawDice: [
        { sides: 20, value: 14 },
        { sides: 4, value: 3 },
      ],
      kept: [14, 3],
      bane: true,
      modifierTotal: 2,
      total: 13,
    },
  };
  ui.view.value = {
    seq: 3,
    you: { playerId: 'p', characterIds: ['a'] },
    creatures: [{ entityId: 'a', name: 'Scout' }],
    objects: [],
    queue: [],
    chronicle: [],
    transcript: [
      { seq: 1, item: summary },
      { seq: 2, item },
      { seq: 3, item, private: true },
    ],
  } as unknown as PlayerView;
  try {
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'dice' }), host));
    expect(host.querySelectorAll('li')).toHaveLength(1);
    expect(host.querySelector('li strong')?.textContent).toBe('Saving throw · Automatic');
    const filter = host.querySelector<HTMLSelectElement>('select')!;
    for (const kind of ['Healing', 'Death save', 'Saving throw']) {
      await act(() => {
        filter.value = kind;
        filter.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(filter.value).toBe(kind);
      expect(host.querySelectorAll('li')).toHaveLength(kind === 'Saving throw' ? 1 : 0);
    }
    expect(host.querySelector('p')?.textContent).toBe('Scout Wisdom save 13 vs DC 14.');
    expect([...host.querySelectorAll('dd')].map((e) => e.textContent)).toEqual([
      'd20 · 14, d4 · 3',
      '14, −3 (Bane)',
      '+2',
      '13',
    ]);
  } finally {
    render(null, host);
  }
});

it('separates automatic death saves from the rescuer’s Medicine check (#744)', async () => {
  const ui = createUiState();
  const play = createPlayModel({ ui, submit: () => {}, hostNow: () => 0 });
  const host = document.createElement('div');
  const dice = {
    initiatedBy: 'player',
    method: 'virtual',
    rawDice: [{ sides: 20, value: 11 }],
    kept: [11],
    modifierTotal: 2,
    total: 13,
  };
  const patient = {
    kind: 'combat-action',
    creatureId: 'a',
    label: 'Death save · d20 11 · 9 vs DC 10',
  };
  const medicine = {
    kind: 'combat-action',
    creatureId: 'b',
    targetId: 'a',
    rollKind: 'medicine',
    dice,
    label: 'First aid · Medicine 13 vs DC 10 · Stable · 1 HP after 3 h',
  };
  ui.view.value = {
    seq: 4,
    you: { playerId: 'p', characterIds: ['a'] },
    creatures: [
      { entityId: 'a', name: 'Scout' },
      { entityId: 'b', name: 'Medic' },
    ],
    objects: [],
    queue: [],
    chronicle: [],
    transcript: [
      { seq: 1, item: patient },
      {
        seq: 2,
        item: {
          ...patient,
          rollKind: 'death-save',
          dice: { ...dice, initiatedBy: 'system', modifierTotal: -2, total: 9 },
        },
      },
      { seq: 3, item: medicine },
      { seq: 4, private: true, item: medicine },
    ],
  } as unknown as PlayerView;
  try {
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'dice' }), host));
    expect([...host.querySelectorAll('li strong')].map((e) => e.textContent)).toEqual([
      'Check · Virtual',
      'Death save · Automatic',
    ]);
    expect(host.querySelector('p')?.textContent).toBe(
      'Medic helps Scout · ' + medicine.label + '.',
    );
    expect(host.textContent).not.toContain('healing roll');
    const filter = host.querySelector<HTMLSelectElement>('select')!;
    await act(() => {
      filter.value = 'Death save';
      filter.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.querySelectorAll('li')).toHaveLength(1);
    expect(host.querySelector('p')?.textContent).toBe('Scout ' + patient.label + '.');
    expect([...host.querySelectorAll('dd')].map((e) => e.textContent)).toEqual([
      'd20 · 11',
      '11',
      '−2',
      '9',
    ]);
  } finally {
    render(null, host);
  }
});

it('keeps the Hit Die total apart from minimum healing and skips private or legacy entries (#742)', async () => {
  const ui = createUiState();
  const play = createPlayModel({ ui, submit: () => {}, hostNow: () => 0 });
  const host = document.createElement('div');
  const item = {
    kind: 'combat-action',
    creatureId: 'a',
    label: 'spends 1d6 · 1 · Constitution -2 · restores 1 HP',
    rollKind: 'hit-die',
    dice: {
      initiatedBy: 'player',
      method: 'virtual',
      rawDice: [{ sides: 6, value: 1 }],
      kept: [1],
      modifierTotal: -2,
      total: -1,
    },
  };
  ui.view.value = {
    seq: 3,
    you: { playerId: 'p', characterIds: ['a'] },
    creatures: [],
    objects: [],
    queue: [],
    chronicle: [],
    transcript: [
      { seq: 1, item },
      { seq: 2, item: { kind: 'combat-action', creatureId: 'a', label: 'restores 5 HP' } },
      { seq: 3, private: true, item: { ...item, label: 'Private recovery' } },
    ],
  } as unknown as PlayerView;
  try {
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'dice' }), host));
    expect(host.querySelectorAll('li')).toHaveLength(1);
    expect(host.textContent).toContain('Healing · Virtual');
    expect(host.querySelector('p')?.textContent).toBe('Someone ' + item.label + '.');
    expect([...host.querySelectorAll('dd')].map((e) => e.textContent)).toEqual([
      'd6 · 1',
      '1',
      'Constitution −2',
      '−2',
      '-1',
    ]);
  } finally {
    render(null, host);
  }
});

it('lists Tactical Mind once among recorded modifiers without changing the check total (#682)', async () => {
  const ui = createUiState();
  const play = createPlayModel({ ui, submit: () => {}, hostNow: () => 0 });
  const host = document.createElement('div');
  const item = {
    kind: 'roll',
    actorId: 'a',
    adjudicationId: 1,
    ability: 'strength',
    success: true,
    initiatedBy: 'player',
    method: 'manual',
    rawDice: [{ sides: 20, value: 10 }],
    kept: [10],
    tacticalMindDie: 4,
    modifiers: [
      { label: 'Strength', value: -1 },
      { label: 'Tactical Mind (d10)', value: 4 },
    ],
    modifierTotal: 3,
    total: 13,
  };
  ui.view.value = {
    seq: 2,
    you: { playerId: 'p', characterIds: ['a'] },
    creatures: [],
    objects: [],
    queue: [],
    chronicle: [],
    transcript: [
      { seq: 1, item },
      {
        seq: 2,
        private: true,
        item: { ...item, adjudicationId: 2, modifiers: [{ label: 'Private source', value: 3 }] },
      },
    ],
  } as unknown as PlayerView;
  try {
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'dice' }), host));
    expect([...host.querySelectorAll('dd')].map((e) => e.textContent)).toEqual([
      'd20 · 10',
      '10',
      'Strength −1, Tactical Mind (d10) +4',
      '+3',
      '13',
    ]);
    expect(host.textContent).not.toMatch(/Private source|vs DC/);
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    for (const [text, count] of [
      ['STRENGTH -1', 1],
      ['strength −1', 1],
      ['Tactical Mind (d10) +4', 1],
      ['modifier total +3', 1],
      ['roll total 13', 1],
      ['kept 10', 1],
      ['D20 · 10', 1],
      ['d20  10', 1],
      ['d20 1', 0],
      ['kept 1', 0],
      ['private source', 0],
      ['roll total 1', 0],
    ] as const) {
      await act(() => {
        search.value = text;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(host.querySelectorAll('li'), text).toHaveLength(count);
      expect(host.querySelector('details')?.open).not.toBe(true);
    }
    await act(() => render(h(EventReview, { log: play.log.value, mode: 'events' }), host));
    expect(host.querySelector('details')).toBeNull();
  } finally {
    render(null, host);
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

it.each([true, false])(
  'pairs public conversations across interleaved records for host %s (#454)',
  async (isHost) => {
    const ui = createUiState(),
      sent: CommandInput[] = [];
    const play = createPlayModel({
      ui,
      submit: (c: CommandInput) => sent.push(c),
      hostNow: () => 0,
    });
    const host = document.createElement('div');
    document.body.append(host);
    const handouts = createHandoutReader();
    const draw = async (sessionId: string, empty = false) => {
      const entries = Array.from({ length: 14 }, (_, idx) => ({
        seq: idx + 1,
        private: idx === 13,
        item: {
          kind: 'action',
          actorId: 'scout',
          adjudicationId: idx + 1,
          text: idx === 13 ? 'Private question' : 'Marker ' + (idx + 1) + '.',
        },
      }));
      const view = {
        seq: 26,
        sessionId,
        gameMasterId: 'aldric',
        you: { playerId: 'reader', isHost, characterIds: ['scout'] },
        creatures: [
          {
            entityId: 'scout',
            name: 'Scout',
            controlledBy: 'reader',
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
        transcript: empty
          ? []
          : [
              ...entries,
              {
                seq: 16,
                private: false,
                item: { kind: 'room', text: 'Room prose', regionName: 'Bridge' },
              },
            ],
        chronicle: empty
          ? []
          : [
              { seq: 17, private: false, adjudicationId: 12, text: 'Entry twelve' },
              { seq: 18, private: true, adjudicationId: 14, text: 'Private response' },
              { seq: 19, private: false, adjudicationId: 100, text: 'Retained narration' },
              { seq: 20, private: false, adjudicationId: 11, text: 'Entry eleven' },
            ],
      } as unknown as PlayerView;
      await act(() => {
        ui.view.value = view;
        render(
          h(AdventureTools, { view, play, character: undefined, combat: undefined, handouts }),
          host,
        );
      });
    };
    try {
      await draw('first');
      await act(() => {
        play.draft.value = 'Unsent.';
        play.receiveNarration(13, 'Still streaming', false);
      });
      await click(host, 'Journal');
      await click(host, 'Conversation history');
      const rows = () =>
        [...host.querySelectorAll('.event-review__entries li')].map((e) => e.textContent);
      const field = () =>
        host.querySelector<HTMLInputElement>('[aria-label="Search conversation history"]')!;
      const search = async (term: string) =>
        act(() => {
          field().value = term;
          field().dispatchEvent(new Event('input', { bubbles: true }));
        });
      expect(rows()).toHaveLength(12);
      expect(rows().slice(0, 4)).toEqual([
        'DeclarationScout: Marker 11.NarrationEntry eleven',
        'NarrationRetained narration',
        'DeclarationScout: Marker 12.NarrationEntry twelve',
        'DeclarationScout: Marker 13.',
      ]);
      await click(host, 'Show older conversations');
      expect(document.activeElement).toBe(host.querySelectorAll('.event-review__entries > li')[12]);
      expect(rows()).toHaveLength(14);
      expect(rows().join(' ')).not.toMatch(/Private|Still streaming|Room prose|Unsent/);
      await search(' TWELVE ');
      expect(rows()).toEqual(['DeclarationScout: Marker 12.NarrationEntry twelve']);
      await search('scout: marker 11.');
      expect(rows()).toEqual(['DeclarationScout: Marker 11.NarrationEntry eleven']);
      await search('Private');
      expect(host.textContent).toContain('No matching conversations.');
      await click(host, 'Clear search');
      expect(document.activeElement).toBe(field());
      expect(rows()).toHaveLength(12);
      await search('marker');
      await draw('second', true);
      expect(field().value).toBe('');
      expect(rows()).toEqual([]);
      expect(host.textContent).toContain('No shared conversations yet.');
      expect(play.draft.value).toBe('Unsent.');
      expect(sent).toEqual([]);
    } finally {
      await act(() => render(null, host));
      host.remove();
    }
  },
);
it('moves once per older page and ignores incoming history while searching (#775)', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const draw = (count: number) =>
    act(() => {
      const log = Array.from({ length: count }, (_, i) => ({
        kind: 'notice' as const,
        key: 'item' + i,
        text: 'Notice ' + i,
      }));
      render(h(EventReview, { log }), host);
    });
  try {
    await draw(28);
    const field = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    const rows = () => host.querySelectorAll<HTMLElement>('.event-review__entries > li');
    for (const index of [12, 24]) {
      const more = [...host.querySelectorAll('button')].find(
        (b) => b.textContent === 'Show older events',
      )!;
      more.focus();
      await act(() => more.click());
      expect(document.activeElement).toBe(rows()[index]);
      expect(document.activeElement?.textContent).toContain('Notice ' + (27 - index));
      expect([...rows()].every((row) => row.tabIndex === -1)).toBe(true);
    }
    expect(host.textContent).not.toContain('Show older events');
    field.focus();
    await draw(29);
    expect(document.activeElement).toBe(field);
    expect(rows()).toHaveLength(29);
  } finally {
    await act(() => render(null, host));
    host.remove();
  }
});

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
