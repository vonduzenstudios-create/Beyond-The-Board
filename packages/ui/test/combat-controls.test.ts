// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it } from 'vitest';
import { RestPanel, CompanionPanel } from '../src/components/Camp';
import { ExtendedSpells } from '../src/components/ExtendedSpells';
import { extendedOrder } from '../src/view-models/extended';
import { PlayPanel } from '../src/components/PlayPanel';
import { ResourceTrackerView } from '../src/components/ResourceTrackerView';
import { resourceTracker } from '../src/view-models/resources';
import { createHandoutReader } from '../src/view-models/adventure';
import { createCombatModel, combatOrder, combatLogText } from '../src/view-models/combat';
import { suggestIntent, createPlayModel, type CommandInput } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

it('separates restored health from the full healing dice and reads older plain log entries', () => {
  const item = { kind: 'combat-action' as const, creatureId: 'ally', label: 'regains 2 HP' };
  const nameOf = () => 'Ally';
  expect(
    combatLogText(
      {
        ...item,
        dice: {
          method: 'manual',
          initiatedBy: 'player',
          rawDice: [
            { sides: 8, value: 3 },
            { sides: 8, value: 7 },
          ],
          kept: [3, 7],
          modifierTotal: 4,
          total: 14,
        },
      },
      nameOf,
    ),
  ).toBe('Ally regains 2 HP (healing roll 3 + 7 + 4 = 14, own dice).');
  expect(combatLogText({ ...item, label: 'regains 2 HP (rolled 14)' }, nameOf)).toBe(
    'Ally regains 2 HP (rolled 14).',
  );
});

const root = document.createElement('div');
afterEach(() => {
  render(null, root);
  root.remove();
});

it('keeps the selected Prayer party and level until a choice becomes unavailable (#686)', async () => {
  document.body.append(root);
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const all = ['p', 'h', 'a', 'b', 'c', 'd'];
  const draw = async (
    seq: number,
    slots = [2, 3],
    targets = all,
    pending = false,
    characterId = 'p',
  ) => {
    const book = {
      characterId,
      spells: [
        {
          id: 'prayer-of-healing',
          name: 'Prayer of Healing',
          source: 'cleric',
          level: 2,
          slots,
          targets,
          bonus: false,
          healing: true,
          rangeFeet: 30,
          summary: 'Ten minutes',
        },
      ],
      ...(pending
        ? {
            pending: {
              characterId,
              minutes: 10,
              castingId: 9,
              choice: {
                spellId: 'prayer-of-healing' as const,
                level: 3,
                targets: ['p', 'h'],
              },
            },
          }
        : {}),
    };
    const view = {
      seq,
      you: { characterIds: [characterId] },
      creatures: targets.map((entityId) => ({
        entityId,
        name: entityId === 'p' ? 'Ava Marsh' : entityId === 'h' ? 'Hilda Pike' : 'Scout',
      })),
    } as unknown as PlayerView;
    const hp = new Map([
      ['p', { expended: 0 }],
      ['h', { expended: seq === 1 ? 5 : 3 }],
    ]);
    await act(() => render(h(ExtendedSpells, { view, book, combat, hp }), root));
  };
  const inputs = () => [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const begin = () => button('Begin Prayer of Healing');
  const pick = async (index: number) => act(() => inputs()[index]!.click());
  await draw(1);
  expect(root.textContent).toContain('Ava Marsh (you) · Full HP');
  expect(root.textContent).toContain('Hilda Pike · 5 HP missing');
  expect(root.textContent).not.toContain('Scout · Full HP');
  for (let i = 0; i < 5; i++) await pick(i);
  expect(inputs()[5]!.disabled).toBe(true);
  expect(root.textContent).toContain('5 of 5 selected · Level 2');
  await draw(2, [3, 2]);
  expect(root.textContent).toContain('Hilda Pike · 3 HP missing');
  expect(root.textContent).toContain('5 of 5 selected · Level 2');
  await draw(3, [3]);
  expect(begin().disabled).toBe(true);
  expect(inputs().some((box) => box.checked)).toBe(false);
  expect(root.textContent).toContain('choose recipients again');
  await pick(0);
  await pick(1);
  await draw(4, [2, 3], ['p']);
  expect(root.textContent).not.toContain('Hilda');
  expect(begin().disabled).toBe(true);
  await draw(5);
  expect(inputs().some((box) => box.checked)).toBe(false);
  expect(sent).toEqual([]);
  await act(() => {
    const slot = root.querySelector('select')!;
    slot.value = '3';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await pick(0);
  await pick(1);
  expect(root.textContent).toContain('2 of 5 selected · Level 3');
  await act(() => begin().click());
  expect(sent).toEqual([
    {
      type: 'BeginCasting',
      payload: {
        characterId: 'p',
        seq: 5,
        choice: { spellId: 'prayer-of-healing', level: 3, targets: ['p', 'h'] },
      },
    },
  ]);
  await draw(6, [2, 3], all, true);
  expect(root.textContent).toContain('Level 3 · Ava Marsh, Hilda Pike');
  await draw(7);
  expect(begin().disabled).toBe(true);
  await pick(0);
  await draw(8, [2, 3], all, false, 'h');
  expect(begin().disabled).toBe(true);
  expect(sent).toHaveLength(1);
});

it('locks book-only Find Familiar to a ritual for clicks and explicit declarations', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const book = {
    characterId: 'c0',
    spells: [
      {
        id: 'find-familiar',
        name: 'Find Familiar',
        source: 'wizard',
        level: 1,
        slots: [],
        bonus: false,
        healing: false,
        rangeFeet: 10,
        ritualOnly: true as const,
        summary: 'Ritual Adept',
      },
    ],
  };
  const view = {
    seq: 7,
    you: { characterIds: ['c0'] },
    extendedBooks: [book],
  } as unknown as PlayerView;
  await act(() => render(h(ExtendedSpells, { view, book, combat }), root));
  const checkbox = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(true);
  expect(checkbox.disabled).toBe(true);
  expect(extendedOrder('cast find familiar for a fey owl', view)?.command).toBeUndefined();
  await act(() => button('Begin Find Familiar').click());
  expect(sent).toEqual([
    extendedOrder('cast find familiar as a ritual for a fey owl', view)?.command,
  ]);
  expect(sent[0]).toMatchObject({
    type: 'BeginCasting',
    payload: { seq: 7, choice: { ritual: true } },
  });
});
it('shows both complete Savage Attacker sets beside the damage actually counted', () => {
  const text = combatLogText(
    {
      kind: 'damage',
      attackerId: 'ally',
      targetId: 'foe',
      damageType: 'slashing',
      amount: 12,
      critical: false,
      down: false,
      dice: {
        method: 'manual',
        initiatedBy: 'player',
        rawDice: [6, 1, 4, 4].map((value) => ({ sides: 6 as const, value })),
        kept: [4, 4],
        modifierTotal: 4,
        total: 12,
        savageSetSize: 2,
      },
    },
    () => 'Foe',
  );
  expect(text).toContain('4 + 4 + 4 = 12 (Savage Attacker · 6 + 1 or 4 + 4)');
});
it('distinguishes replacing, damaging, and healing on the sheet', async () => {
  const sent: unknown[] = [];
  const tracker = resourceTracker(
    'hero',
    { hitPointMaximum: 20, uses: [], spellSlots: [] },
    { hitPointsLost: 4, spellSlots: {}, uses: {} },
    5,
  );
  document.body.append(root);
  await act(() => {
    render(
      h(ResourceTrackerView, {
        tracker,
        correct: (resource, expended) => sent.push({ resource, expended }),
      }),
      root,
    );
  });
  const apply = async (label: string, amount: string, button: string) => {
    const field = root.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;
    await act(() => {
      field.value = amount;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(() => {
      Array.from(root.querySelectorAll('button'))
        .find((b) => b.textContent === button)!
        .click();
    });
  };
  await apply('New temporary HP balance', '3', 'Replace');
  await apply('Hit Points amount', '7', 'Damage');
  await apply('Hit Points amount', '2', 'Heal');
  expect(sent).toEqual([
    { resource: { kind: 'hit-points', temporary: { from: 5, to: 3, priorLoss: 4 } }, expended: 4 },
    {
      resource: { kind: 'hit-points', temporary: { from: 5, to: 0, damage: true, priorLoss: 4 } },
      expended: 6,
    },
    { resource: { kind: 'hit-points' }, expended: 2 },
  ]);
  expect(
    combatLogText(
      {
        kind: 'damage',
        attackerId: 'foe',
        targetId: 'hero',
        damageType: 'cold',
        amount: 7,
        absorbed: 5,
        critical: false,
        down: false,
      },
      () => 'Hero',
    ),
  ).toBe('Hero takes 7 cold damage. Temporary HP absorb 5.');
});

async function mountFight(
  adjust?: (fight: NonNullable<PlayerView['encounter']>) => void,
  ui = createUiState(),
) {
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
    objectives: [],
    adventureState: [],
    handouts: [],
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
  adjust?.(ui.view.value.encounter!);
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

it('follows equal-length log replacements, respects readback and returns focus at the latest entry (#729)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  const log = root.querySelector<HTMLOListElement>('[aria-label="What has happened"]')!;
  expect(log.tabIndex).toBe(0);
  expect(log.hasAttribute('data-scroll-panel')).toBe(true);
  // Keep a fixed viewport. Only the height of the entries changes.
  let height = 320,
    offset = 0;
  Object.defineProperties(log, {
    scrollHeight: { get: () => height },
    scrollTop: {
      get: () => offset,
      set: (n: number) => {
        offset = Math.min(n, height - log.clientHeight);
      },
    },
  });
  const record = async (seq: number, label: string) =>
    act(() => {
      ui.view.value = {
        ...ui.view.value!,
        seq,
        transcript: [
          { seq, private: false, item: { kind: 'combat-action', creatureId: 'c0', label } },
        ],
      };
    });
  await record(2, 'moves');
  expect(offset).toBe(height - log.clientHeight);
  height = 360;
  await record(3, 'moves');
  expect(offset).toBe(height - log.clientHeight);
  await act(() => {
    log.scrollTop = 15;
    log.dispatchEvent(new Event('scroll'));
  });
  height = 520;
  await record(4, 'moves again');
  expect(offset).toBe(15);
  await act(() => button('Jump to latest').click());
  expect(document.activeElement).toBe(log);
  expect(offset).toBe(height - log.clientHeight);
  expect(root.textContent).not.toContain('Jump to latest');
  height = 600;
  await record(5, 'waits');
  expect(offset).toBe(height - log.clientHeight);
  expect(sent).toEqual([]);
});

it.each([2, 4])(
  'labels each set of %i manual weapon dice and sends unmodified faces (#499)',
  async (count) => {
    const sent = await mountFight((fight) => {
      fight.roll = {
        kind: 'damage',
        attackName: 'Greatsword',
        creatureId: 'c0',
        targetId: 'c1',
        rollId: 72,
        deadlineAt: null,
        yours: true,
        critical: count === 4,
        request: {
          purpose: 'damage',
          terms: [
            { count, sides: 6 },
            { count, sides: 6 },
            { count: 1, sides: 8 },
          ],
          modifiers: [],
          savageAttacker: true,
          greatWeaponFighting: true,
        },
      };
    });
    await act(() => button('Enter my own dice').click());
    const slots = [...root.querySelectorAll<HTMLInputElement>('.roll__slot input')];
    const labels = slots.map((s) => s.getAttribute('aria-label'));
    expect(labels).toEqual([
      ...['Set A', 'Set B'].flatMap((g) =>
        Array.from({ length: count }, (_, i) => g + ', die ' + (i + 1) + ', a d6'),
      ),
      'Extra, die 1, a d8',
    ]);
    expect(slots.map((s) => s.parentElement?.textContent)).toEqual([
      ...Array<string>(count).fill('Set A · d6'),
      ...Array<string>(count).fill('Set B · d6'),
      'Extra · d8',
    ]);
    expect(root.textContent).toContain('Enter extra dice once.');
    expect(root.textContent).toContain('counts each 1 or 2 as a 3');
    const fill = async (i: number, value: number) => {
      await act(() => {
        const s = slots[i]!;
        s.value = String(value);
        s.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const description = (i: number) => {
      const field = slots[i]!;
      expect(field.getAttribute('aria-invalid')).toBe('true');
      return document.getElementById(field.getAttribute('aria-describedby')!)?.textContent;
    };
    await fill(count, 7);
    await fill(2 * count, 9);
    expect(description(count)).toBe('Set B, die 1, a d6 · Enter a whole number from 1 to 6.');
    expect(description(2 * count)).toBe('Extra, die 1, a d8 · Enter a whole number from 1 to 8.');
    expect(slots[0]!.hasAttribute('aria-invalid')).toBe(false);
    expect(button('Confirm dice').disabled).toBe(true);
    await act(() => {
      const field = slots[count]!;
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slots[count]!.hasAttribute('aria-invalid')).toBe(false);
    expect(slots[count]!.hasAttribute('aria-describedby')).toBe(false);
    expect(description(2 * count)).toContain('Extra');
    const faces = slots.map((_, i) => (i === 2 * count ? 8 : 1 + (i % 6)));
    for (const [i, value] of faces.entries()) await fill(i, value);
    expect(root.querySelector('.roll__problem')!.textContent).toBe('');
    expect(root.querySelector('.roll__slot [aria-invalid]')).toBeNull();
    await fill(1, 7);
    expect(button('Confirm dice').disabled).toBe(true);
    expect(sent).toEqual([]);
    await fill(1, 2);
    await act(() => button('Confirm dice').click());
    expect(sent).toEqual([
      {
        type: 'RollCombat',
        payload: {
          characterId: 'c0',
          rollId: 72,
          input: {
            method: 'manual',
            dice: faces.map((value, i) => ({ sides: i === 2 * count ? 8 : 6, value })),
          },
        },
      },
    ]);
  },
);
it('keeps a fresh d20 empty and ignores the previous initiative form (#791)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.roll = {
      kind: 'initiative',
      creatureId: 'c0',
      rollId: 73,
      yours: true,
      deadlineAt: null,
      request: { purpose: 'initiative', terms: [{ count: 1, sides: 20 }], modifiers: [] },
    };
  }, ui);
  await act(() => button('Enter my own dice').click());
  const field = () => root.querySelector<HTMLInputElement>('.roll__slot input')!;
  const edit = (el: HTMLInputElement, value: string) =>
    act(() => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const first = field();
  const oldForm = first.form!;
  await edit(first, '12');
  expect(button('Confirm dice').disabled).toBe(false);
  const preference = root.querySelector<HTMLSelectElement>('.roll__default select')!;
  expect(preference.value).toBe('virtual');
  await act(() => {
    preference.value = 'manual';
    preference.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(field().value).toBe('12');
  expect(sent).toEqual([]);
  const base = ui.view.value!;
  const fight = base.encounter!;
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: { ...fight, roll: { ...fight.roll!, rollId: 74 } },
    };
  });
  expect(field()).not.toBe(first);
  expect(root.querySelector<HTMLSelectElement>('.roll__default select')!.value).toBe('manual');
  expect(field().value).toBe('');
  expect(button('Confirm dice').disabled).toBe(true);
  await edit(first, '8');
  expect(field().value).toBe('');
  await edit(field(), '15');
  await act(() => {
    oldForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(sent).toEqual([]);
  await act(() => button('Confirm dice').click());
  expect(sent).toEqual([
    {
      type: 'RollCombat',
      payload: {
        characterId: 'c0',
        rollId: 74,
        input: { method: 'manual', dice: [{ sides: 20, value: 15 }] },
      },
    },
  ]);
});

it('leaves ordinary manual rolls ungrouped (#499)', async () => {
  await mountFight((fight) => {
    fight.roll = {
      kind: 'initiative',
      creatureId: 'c0',
      rollId: 73,
      yours: true,
      deadlineAt: null,
      request: { purpose: 'initiative', terms: [{ count: 1, sides: 20 }], modifiers: [] },
    };
  });
  await act(() => button('Enter my own dice').click());
  expect(root.querySelector('.roll__slot input')?.getAttribute('aria-label')).toBe('Die 1, a d20');
  expect(root.querySelector('.roll__manual')?.textContent).not.toContain('Set A');
  expect(root.querySelector('.roll__manual')?.textContent).not.toContain('counts each');
});
function button(name: string) {
  const match = [...root.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === name,
  );
  if (!match) throw Error('Missing button ' + name);
  return match;
}

it.each([false, true])(
  'carries a punch into initiative even with only a bow (Extra Attack %s, #720)',
  async (followUp) => {
    const ui = createUiState();
    const sent = await mountFight((fight) => {
      fight.attacks.shift();
      if (followUp) {
        fight.turn!.actionUsed = true;
        fight.turn!.extraAttacks = 1;
      }
    }, ui);
    await draft('I punch the wolf');
    expect(root.querySelector('.combat__status')?.textContent).toContain('Unarmed Strike');
    expect(root.textContent).not.toContain('Knock out · Unarmed Strike');
    expect(root.querySelector('[aria-label="Attack with"] [aria-checked="true"]')).toBeNull();
    const near = button('Attack Wolf in slot 2 with Unarmed Strike');
    const far = button('Attack Wolf in slot 3 with Unarmed Strike · Out of reach');
    expect(near.disabled).toBe(false);
    expect(far.disabled).toBe(true);
    expect(far.title).toBe(button('Wolf · 3 · 10 ft · Out of reach').title);
    const kick = combatOrder('I kick the nearest wolf', ui.view.value!);
    expect(kick?.fixedWeapon).toBe('unarmed-strike');
    await act(() => near.click());
    expect(sent).toEqual([kick?.command]);
    expect(sent[0]?.payload).toEqual({
      characterId: 'c0',
      turnId: 45,
      targetId: 'c1',
      attackId: 'unarmed-strike',
    });
    expect(root.querySelector('textarea')!.value).toBe('');
    if (!followUp) expect(button('Attack Wolf in slot 3 with Shortbow').disabled).toBe(false);
  },
);

it('keeps a blocked kick or ineligible Sneak Attack disabled in both target lists (#720)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.blockedAdjacentTargets = ['c1'];
    f.attacks[1]!.sneak = { dice: 2, targets: ['c1'] };
  }, ui);
  await draft('I kick the wolf');
  const blocked = button('Attack Wolf in slot 2 with Unarmed Strike · Blocked');
  expect(blocked.disabled).toBe(true);
  expect(blocked.title).toBe(button('Wolf · 2 · 5 ft · Blocked').title);
  await draft('I kick slot 2');
  expect(button('Attack Wolf in slot 2 with Unarmed Strike · Blocked').disabled).toBe(true);
  await draft('I sneak attack the wolf with my shortbow');
  const far = button('Attack Wolf in slot 3 with Shortbow · Sneak Attack unavailable');
  expect(far.disabled).toBe(true);
  expect(far.title).toBe(button('Wolf · 3 · 10 ft · Sneak Attack unavailable').title);
  await act(() => button('Attack Wolf in slot 2 with Shortbow').click());
  expect(sent).toMatchObject([{ payload: { targetId: 'c1', attackId: 'bow', sneak: true } }]);
  const view = ui.view.value!;
  const fight = view.encounter!;
  for (const verb of ['punch', 'kick', 'sneak attack'])
    expect(
      combatOrder('I ' + verb + ' the wolf', {
        ...view,
        encounter: { ...fight, turn: { ...fight.turn!, paralyzed: true } },
      }),
    ).toEqual({ kind: 'combat', label: 'Paralyzed. You can only end your turn.' });
});

it.each([false, true])(
  'keeps punches available against larger targets (follow-up %s, #586)',
  async (followUp) => {
    const ui = createUiState();
    const sent = await mountFight((fight) => {
      fight.turn!.hasAttackAlly = true;
      if (followUp) {
        fight.turn!.actionUsed = true;
        fight.turn!.extraAttacks = 1;
        fight.attacks[0]!.extraAttack = true;
      }
    }, ui);
    await act(() => {
      const v = ui.view.value!;
      ui.view.value = {
        ...v,
        creatures: v.creatures.map((c) =>
          c.entityId === 'c0' ? { ...c, size: 'tiny' as const } : c,
        ),
      };
    });
    const view = ui.view.value!;
    const first = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === label)!;
    for (const label of ['Shove', 'Trip', 'Grapple']) {
      expect(first(label).disabled).toBe(true);
      const order = combatOrder('I ' + label.toLowerCase() + ' the wolf 2', view);
      expect(order?.command).toBeUndefined();
      expect(order?.label).toContain('More than one size larger');
    }
    expect(root.textContent).toContain('Cannot Shove, Trip or Grapple.');
    if (!followUp)
      expect(combatOrder('I distract the wolf 2', view)?.command).toMatchObject({
        payload: { action: 'help' },
      });
    await draft('I grapple the wolf');
    const option = button('Wolf · 2 · 5 ft · Too large');
    expect(option.disabled).toBe(true);
    expect(option.title).toContain('More than one size larger');
    expect(root.querySelector('.combat__order')?.textContent).toContain('Too large');
    await draft('');
    expect(first('Punch').disabled).toBe(false);
    await act(() => first('Punch').click());
    expect(sent).toMatchObject([
      { type: 'CombatAttack', payload: { targetId: 'c1', attackId: 'unarmed-strike' } },
    ]);
  },
);

it('explains when to release a hold and keeps other maneuvers available (#586)', async () => {
  const ui = createUiState();
  await mountFight((fight) => {
    fight.turn!.grappling = true;
  }, ui);
  const blocked = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === label)!.disabled;
  expect(blocked('Grapple')).toBe(true);
  expect(blocked('Trip')).toBe(false);
  expect(blocked('Shove')).toBe(false);
  const order = combatOrder('I grapple the wolf 2', ui.view.value!);
  expect(order?.command).toBeUndefined();
  expect(order?.label).toContain('Release your grapple');
  expect(root.textContent).toContain('Release your grapple before starting another.');
  expect(combatOrder('I trip the wolf 2', ui.view.value!)?.command).toMatchObject({
    payload: { action: 'trip' },
  });
});

it('offers follow-up maneuvers at the same reach as a punch, without reopening other actions', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.turn!.actionUsed = true;
    fight.turn!.extraAttacks = 1;
    fight.attacks[0]!.extraAttack = true;
  }, ui);
  const choices = [...root.querySelectorAll('button')].filter(
    (b) => b.textContent.trim() === 'Grapple',
  );
  expect(choices.map((b) => b.disabled)).toEqual([false, true]);
  expect(root.textContent).toContain('More attacks');
  expect(root.textContent).not.toContain('Hide behind cover');
  const view = ui.view.value!;
  expect(combatOrder('I grapple the wolf 2', view)?.command).toMatchObject({
    payload: { action: 'grapple', targetId: 'c1' },
  });
  expect(combatOrder('I distract the wolf 2', view)?.command).toBeUndefined();
  await act(() => choices[0]!.click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { action: 'grapple', targetId: 'c1', turnId: 45 } },
  ]);
});

it.each([true, false])(
  'shows the projected extra Light damage including the fighting style (Nick %s)',
  async (nick) => {
    await mountFight((f) => {
      f.turn!.actionUsed = true;
      Object.assign(f.attacks[0]!, { offhand: true, nick, damage: '1d4 + 3 piercing' });
    });
    await act(() => button('Spellbook').click());
    const light = root.querySelector('[aria-label="Weapon attacks"] .combat__weapon');
    expect(light?.querySelector('strong')?.textContent).toContain('Dagger');
    expect(light?.textContent).toContain((nick ? 'Nick' : 'Bonus attack') + ' · 1d4 + 3 piercing');
  },
);

it('keeps only legal Extra Attack weapons selectable after spending the action', async () => {
  const sent = await mountFight((fight) => {
    fight.turn!.actionUsed = true;
    fight.turn!.extraAttacks = 1;
    fight.attacks[1]!.extraAttack = true;
  });
  expect(root.querySelector('.combat__status')?.textContent).toContain('Extra Attack ready');
  await act(() => button('Spellbook').click());
  const weapons = root.querySelector('[aria-label="Weapon attacks"]')!;
  expect(weapons.textContent).toContain('Shortbow');
  expect(weapons.querySelectorAll('.combat__weapon')).toHaveLength(1);
  await act(() => button('Shortbow attack against Wolf · 3 · 10 ft').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});

it('opens the combat Spellbook from Party without spending a turn or replacing a draft (#706)', async () => {
  const sent = await mountFight();
  await draft('I attack the nearest wolf.');
  const press = (target: EventTarget, key: string, extra: KeyboardEventInit = {}) =>
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }),
      );
    });
  const field = root.querySelector('textarea')!;
  await press(field, 'o');
  await press(window, 'o', { ctrlKey: true });
  await press(window, 'O', { isComposing: true });
  expect(button('Spellbook').getAttribute('aria-expanded')).toBe('false');
  expect(button('Spellbook').getAttribute('aria-keyshortcuts')).toBe('O');
  expect(button('Spellbook').title).toBe('Spellbook (O)');
  await press(window, 'l');
  expect(button('Party').getAttribute('aria-expanded')).toBe('true');
  await press(window, 'O');
  await press(window, 'o', { repeat: true });
  expect(button('Party').getAttribute('aria-expanded')).toBe('false');
  expect(button('Spellbook').getAttribute('aria-expanded')).toBe('true');
  expect(button('Fire Bolt').disabled).toBe(false);
  await press(window, 'o');
  expect(button('Spellbook').getAttribute('aria-expanded')).toBe('false');
  expect(field.value).toBe('I attack the nearest wolf.');
  expect(sent).toEqual([]);
});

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

it.each([true, false])(
  'keeps the Slow choice on the appropriate attack (choose %s)',
  async (use) => {
    const sent = await mountFight((f) => {
      f.attacks[1]!.slow = true;
      f.attacks[1]!.name = 'Sling';
    });
    await act(() => button('Spellbook').click());
    const box = root.querySelector<HTMLInputElement>('input[aria-label="Use Slow with Sling"]')!;
    expect(box.checked).toBe(false);
    if (use) await act(() => box.click());
    await act(() => button('Sling attack against Wolf · 3 · 10 ft').click());
    expect(sent).toEqual([
      {
        type: 'CombatAttack',
        payload: {
          turnId: 45,
          characterId: 'c0',
          attackId: 'bow',
          targetId: 'c2',
          ...(use ? { slow: true } : {}),
        },
      },
    ]);
    const log = combatLogText(
      {
        kind: 'damage',
        attackerId: 'c0',
        targetId: 'c2',
        damageType: 'bludgeoning',
        amount: 1,
        critical: false,
        down: false,
        ...(use ? { slow: true as const } : {}),
      },
      (id) => id,
    );
    expect(log.includes('Slow reduces Speed by 10 ft')).toBe(use);
  },
);

it.each([false, true])(
  'offers fixed Graze damage on a miss without sending the amount (choose %s)',
  async (use) => {
    const sent = await mountFight((f) => {
      const weapon = f.attacks[0]!;
      weapon.name = 'Greatsword';
      weapon.grazeDamage = 3;
      weapon.damageType = 'slashing';
    });
    await act(() => button('Spellbook').click());
    const box = root.querySelector<HTMLInputElement>(
      'input[aria-label="Use Graze with Greatsword"]',
    )!;
    expect(box.checked).toBe(false);
    expect(root.textContent).toContain('Graze on a miss · 3 slashing damage before reductions.');
    if (use) await act(() => box.click());
    await act(() => button('Greatsword attack against Wolf · 2 · 5 ft').click());
    expect(sent).toEqual([
      {
        type: 'CombatAttack',
        payload: {
          turnId: 45,
          characterId: 'c0',
          attackId: 'blade',
          targetId: 'c1',
          ...(use ? { graze: true } : {}),
        },
      },
    ]);
  },
);

it.each(['typed', 'button', 'same'])(
  'shares one Cleave declaration for a valid pair (%s) (#561)',
  async (route) => {
    const sent = await mountFight((f) => {
      f.attacks[0]!.name = 'Halberd';
      f.attacks[0]!.reachFeet = 10;
      f.attacks[0]!.cleaveTargets = [
        { second: 'c2', first: ['c1'] },
        { second: 'c1', first: ['c2'] },
      ];
    });
    const select = (book = false) =>
      root.querySelector<HTMLSelectElement>(
        'select[aria-label="' +
          (book ? 'Cleave with ' : 'Next attack · Cleave with ') +
          'Halberd"]',
      )!;
    expect(select().value).toBe('');
    expect(select().textContent).toContain('Wolf · 3 after 2');
    await act(() => button('Spellbook').click());
    await act(() => {
      const control = select(true);
      control.value = route === 'same' ? 'c1' : 'c2';
      control.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(() => button('Spellbook').click());
    expect(select().value).toBe(route === 'same' ? 'c1' : 'c2');
    expect(sent).toEqual([]);
    if (route === 'typed') {
      await draft('I attack wolf 2 with my halberd.');
      await act(() => button('Attack').click());
    } else await act(() => button('Attack Wolf in slot 2 with Halberd').click());
    expect(select().value).toBe('');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'CombatAttack',
      payload: { attackId: 'blade', targetId: 'c1' },
    });
    if (route === 'same') expect(sent[0]?.payload).not.toHaveProperty('cleaveTargetId');
    else expect(sent[0]?.payload).toHaveProperty('cleaveTargetId', 'c2');
  },
);

it.each(['typed', 'button'])(
  'shares one Push choice with Spellbook and restricts it to the next eligible attack (%s) (#517)',
  async (route) => {
    const sent = await mountFight((f) => {
      f.attacks[0]!.name = 'Warhammer';
      f.attacks[0]!.pushTargets = ['c1'];
    });
    const select = (book = false) =>
      root.querySelector<HTMLSelectElement>(
        'select[aria-label="' + (book ? 'Push with ' : 'Next attack · Push with ') + 'Warhammer"]',
      )!;
    expect(select().value).toBe('0');
    expect(root.textContent).toContain('Eligible slots · 2');
    await act(() => button('Spellbook').click());
    const pushFeet = route === 'typed' ? 5 : 10;
    await act(() => {
      const control = select(true);
      control.value = String(pushFeet);
      control.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(() => button('Spellbook').click());
    expect(select().value).toBe(String(pushFeet));
    expect(sent).toEqual([]);
    if (route === 'typed') {
      await draft('I attack wolf 2 with my warhammer.');
      await act(() => button('Attack').click());
    } else await act(() => button('Attack Wolf in slot 2 with Warhammer').click());
    expect(select().value).toBe('0');
    expect(sent).toMatchObject([
      {
        type: 'CombatAttack',
        payload: { characterId: 'c0', turnId: 45, attackId: 'blade', targetId: 'c1', pushFeet },
      },
    ]);
  },
);
it('never adds Push to an ordinary shot at an ineligible target (#517)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.name = 'Heavy Crossbow';
    f.attacks[1]!.pushTargets = ['c1'];
  });
  await act(() => button('Spellbook').click());
  const select = root.querySelector<HTMLSelectElement>(
    'select[aria-label="Push with Heavy Crossbow"]',
  )!;
  await act(() => {
    select.value = '10';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('Heavy Crossbow attack against Wolf · 3 · 10 ft').click());
  expect(sent).toHaveLength(1);
  expect(sent[0]?.payload).not.toHaveProperty('pushFeet');
});
it('shows Topple DC at initiative and in Spellbook, then submits only the choice (#494)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[0]!.name = 'Quarterstaff';
    f.attacks[0]!.toppleDc = 13;
  });
  const pick = () =>
    root.querySelector<HTMLInputElement>(
      'input[aria-label="Next attack · Topple with Quarterstaff"]',
    )!;
  expect(pick().checked).toBe(false);
  expect(root.textContent).toContain('Topple on a hit · DC 13 Constitution save');
  await act(() => button('Spellbook').click());
  const book = root.querySelector<HTMLInputElement>(
    'input[aria-label="Use Topple with Quarterstaff"]',
  )!;
  await act(() => book.click());
  await act(() => button('Spellbook').click());
  expect(pick().checked).toBe(true);
  const attack = () => button('Attack Wolf in slot 2 with Quarterstaff');
  await act(() => attack().click());
  expect(pick().checked).toBe(false);
  await act(() => attack().click());
  expect(sent).toEqual(
    [true, false].map((use) => ({
      type: 'CombatAttack',
      payload: {
        turnId: 45,
        characterId: 'c0',
        attackId: 'blade',
        targetId: 'c1',
        ...(use ? { topple: true } : {}),
      },
    })),
  );
});
it('shares a Graze choice with Spellbook and consumes it on just the next matching attack', async () => {
  const sent = await mountFight((f) => {
    f.attacks[0]!.name = 'Greatsword';
    f.attacks[0]!.grazeDamage = 3;
  });
  const choice = () =>
    root.querySelector<HTMLInputElement>(
      'input[aria-label="Next attack · Graze with Greatsword"]',
    )!;
  expect(choice().checked).toBe(false);
  await act(() => choice().click());
  await act(() => button('Spellbook').click());
  expect(
    root.querySelector<HTMLInputElement>('input[aria-label="Use Graze with Greatsword"]')?.checked,
  ).toBe(true);
  await act(() => button('Spellbook').click());
  const attack = () => button('Attack Wolf in slot 2 with Greatsword');
  await act(() => attack().click());
  expect(choice().checked).toBe(false);
  await act(() => attack().click());
  expect(sent).toEqual(
    [true, false].map((use) => ({
      type: 'CombatAttack',
      payload: {
        turnId: 45,
        characterId: 'c0',
        attackId: 'blade',
        targetId: 'c1',
        ...(use ? { graze: true } : {}),
      },
    })),
  );
});
it('adds Slow to a typed attack only after choosing a reachable target', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.slow = true;
    f.attacks[1]!.targetIssues = [{ targetId: 'c1', reason: 'blocked' }];
  });
  await draft('I am shooting the wolf.');
  const choice = root.querySelector<HTMLInputElement>(
    'input[aria-label="Next attack · Slow with Shortbow"]',
  )!;
  await act(() => choice.click());
  const blocked = button('Attack Wolf in slot 2 with Shortbow · Blocked');
  expect(blocked.disabled).toBe(true);
  expect(choice.checked).toBe(true);
  expect(sent).toEqual([]);
  await act(() => button('Attack Wolf in slot 3 with Shortbow').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { attackId: 'bow', characterId: 'c0', turnId: 45, targetId: 'c2', slow: true },
    },
  ]);
});
it('clears an unspent mastery on a weapon or turn change', async () => {
  const ui = createUiState();
  await mountFight((f) => {
    f.attacks[0]!.grazeDamage = 3;
  }, ui);
  const selected = () => root.querySelector<HTMLInputElement>('.combat__mastery input')!;
  const switchTo = async (name: string) =>
    act(() =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
        .find((b) => b.textContent?.includes(name))!
        .click(),
    );
  await act(() => selected().click());
  await switchTo('Shortbow');
  await switchTo('Dagger');
  expect(selected().checked).toBe(false);
  await act(() => selected().click());
  await act(() => {
    const v = ui.view.value!;
    ui.view.value = {
      ...v,
      seq: 3,
      encounter: { ...v.encounter!, turn: { ...v.encounter!.turn!, turnId: 99 } },
    };
  });
  expect(selected().checked).toBe(false);
});

it('explains Sap only for the selected mastered weapon', async () => {
  await mountFight((f) => {
    f.attacks[0]!.name = 'Flail';
    f.attacks[0]!.sap = true;
  });
  await act(() => button('Spellbook').click());
  const status = () => root.querySelector('.combat__status')?.textContent;
  expect(status()).toContain('Sap on hit');
  expect(status()).toContain('before your next turn');
  const bow = Array.from(root.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find(
    (el) => el.textContent?.includes('Shortbow'),
  )!;
  await act(() => bow.click());
  expect(status()).not.toContain('Sap on hit');
});

it('separates the acting character’s penalties from the target and refreshes them (#662)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[0]!.conditions = ['poisoned', 'prone', 'poisoned', 'deafened'];
    fight.combatants[1]!.conditions = ['restrained'];
    fight.attacks[1]!.halfCoverTargets = ['c1'];
  }, ui);
  const penalty = ' · You are Prone and Poisoned (Disadvantage)';
  const target = ' · Restrained target (Advantage)';
  const shot = ' · Half Cover (+2 AC)' + target + penalty;
  const status = () => root.querySelector('.combat__status')?.textContent;
  expect(status()).toContain('Dagger' + penalty);
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 2 · 5 ft' + shot).disabled).toBe(false);
  expect(button('Dagger attack against Wolf · 3 · 10 ft · Out of reach').disabled).toBe(true);
  await act(() => button('Fire Bolt').click());
  expect(button('Cast Fire Bolt on Wolf · 2 · 5 ft' + target + penalty).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I shoot wolf 2.');
  expect(root.textContent).toContain('Shortbow → Wolf · 2' + shot);
  await draft('I cast Fire Bolt on wolf 2.');
  expect(root.textContent).toContain('Fire Bolt → Wolf · 2' + target + penalty);
  const before = ui.view.value!;
  const fight = before.encounter!;
  await act(() => {
    ui.view.value = {
      ...before,
      encounter: {
        ...fight,
        combatants: fight.combatants.map((c) =>
          c.creatureId === 'c0' ? { ...c, conditions: [] } : c,
        ),
      },
    };
  });
  expect(root.textContent).not.toContain(penalty);
  expect(root.textContent).toContain('Fire Bolt → Wolf · 2' + target);
  await draft('');
  await act(() => {
    ui.view.value = {
      ...before,
      you: { ...before.you, characterIds: ['c0', 'c1'] },
      creatures: before.creatures.map((c) =>
        c.entityId === 'c1' ? { ...c, controlledBy: before.you.playerId } : c,
      ),
      encounter: {
        ...fight,
        turn: { ...fight.turn!, turnId: 46, creatureId: 'c1' },
        combatants: fight.combatants.map((c) =>
          c.creatureId === 'c1' ? { ...c, side: 'party' as const } : c,
        ),
      },
    };
  });
  expect(status()).toContain('You are Restrained (Disadvantage)');
  expect(status()).not.toContain(penalty);
  expect(sent).toEqual([]);
});

it('distinguishes both spell dice from the target and drops only a replaced effect (#722)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.turn!.concentration = 'bless';
    fight.combatants[0]!.conditions = ['bless', 'bane', 'bless', 'bane'];
    fight.spells!.push({
      ...fight.spells![1]!,
      id: 'spiritual-weapon',
      name: 'Spiritual Weapon',
      kind: 'weapon',
      source: 'cleric',
      concentration: true,
      level: 2,
      slots: [2],
      bonus: true,
      targets: ['c1'],
    });
  }, ui);
  const dice = ' · Bless (+1d4 to attack) · Bane (−1d4 to attack)';
  expect(root.querySelector('.combat__status')?.textContent).toContain('Dagger' + dice);
  await act(() => button('Spellbook').click());
  expect(button('Dagger attack against Wolf · 2 · 5 ft' + dice).disabled).toBe(false);
  await act(() => button('Fire Bolt').click());
  expect(button('Cast Fire Bolt on Wolf · 2 · 5 ft' + dice).disabled).toBe(false);
  const order = (line: string) => combatOrder('I ' + line, ui.view.value!);
  expect(order('punch slot 2')?.label).toBe('Unarmed Strike → Wolf · 2' + dice);
  expect(order('cast Fire Bolt on slot 2')?.label).toBe('Fire Bolt → Wolf · 2' + dice);
  const weapon = order('cast Spiritual Weapon on slot 2');
  expect(weapon?.command).toBeDefined();
  expect(weapon?.label).toContain(' · Bane (−1d4 to attack)');
  expect(weapon?.label).not.toContain('Bless (+1d4');
  const view = ui.view.value!;
  const fight = view.encounter!;
  const overlap = {
    ...fight,
    combatants: fight.combatants.map((c) =>
      c.creatureId === 'c0' ? { ...c, retainedRollEffect: 'bless' as const } : c,
    ),
  };
  expect(
    combatOrder('I cast Spiritual Weapon on slot 2', { ...view, encounter: overlap })?.label,
  ).toContain(dice);
  await act(() => {
    ui.view.value = {
      ...view,
      encounter: {
        ...fight,
        turn: { ...fight.turn!, concentration: 'spiritual weapon' },
        spells: fight.spells!.map((s) => (s.kind === 'weapon' ? { ...s, repeat: true } : s)),
      },
    };
  });
  expect(order('cast Spiritual Weapon on slot 2')?.label).toContain(dice);
  expect(sent).toEqual([]);
});

it('previews save dice per selected foe after ending concentration and on a changing group (#738)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.concentration = 'bane';
    f.combatants[1]!.conditions = ['bless', 'bane'];
    f.combatants[2]!.conditions = ['bane', 'bane'];
    f.combatants[2]!.retainedRollEffect = 'bane';
    const base = { ...f.spells![1]!, source: 'cleric', targets: ['c1', 'c2'] };
    f.spells!.push(
      { ...base, id: 'bane', name: 'Bane', kind: 'condition', concentration: true, limit: 3 },
      { ...base, id: 'command', name: 'Command', kind: 'command', limit: 1 },
      { ...base, id: 'inflict-wounds', name: 'Inflict Wounds', rangeFeet: 5 },
      {
        ...base,
        id: 'hold-person',
        name: 'Hold Person',
        kind: 'condition',
        level: 2,
        slots: [2, 3],
        concentration: true,
      },
      {
        ...base,
        id: 'blindness-deafness',
        name: 'Blindness/Deafness',
        kind: 'condition',
        level: 2,
        slots: [2, 3],
      },
    );
  }, ui);
  const label = (text: string) => combatOrder('I cast ' + text, ui.view.value!)?.label;
  const plus = ' · Bless (+1d4 to save)',
    minus = ' · Bane (−1d4 to save)';
  for (const spell of ['Command Halt', 'Inflict Wounds', 'Blindness'])
    expect(label(spell + ' on slot 2')).toContain('Wolf · 2' + plus + minus);
  const targets = 'Wolf · 2' + plus + ', Wolf · 3' + minus;
  const group = 'Bane on slot 2 and slot 3';
  expect(label(group)).toContain(targets);
  expect(label('Hold Person on slot 2 and slot 3 at level 3')).toContain(targets);
  expect(label('Command Halt on slot 2 and slot 3 at level 2')).toContain(
    'Wolf · 2' + plus + minus + ', Wolf · 3' + minus,
  );
  expect(label('Magic Missile on slot 2')).not.toContain('1d4 to save');
  await act(() => button('Spellbook').click());
  await act(() => button('Bane').click());
  await act(() => button('Select Bane on Wolf · 2 · 5 ft' + plus).click());
  await act(() => button('Select Bane on Wolf · 3 · 10 ft' + minus).click());
  expect(root.textContent).toContain(targets);
  await act(() => {
    const v = ui.view.value!,
      fight = v.encounter!;
    ui.view.value = {
      ...v,
      encounter: {
        ...fight,
        combatants: fight.combatants.map((c, i) =>
          i === 2 ? { ...c, conditions: ['hidden', 'bane'] } : c,
        ),
      },
    };
  });
  expect(label(group)).not.toContain(minus);
  expect(root.textContent).not.toContain(targets);
  expect(sent).toHaveLength(0);
});

it('clears one-attack effects even when Steady Aim still prevents movement (#815)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.turn!.aimed = true;
    fight.combatants[0]!.conditions = ['aim', 'Sap · next attack at Disadvantage', 'bless'];
    fight.combatants[1]!.conditions = ['guiding bolt'];
    fight.combatants[2]!.conditions = ['guiding bolt', 'hidden'];
  }, ui);
  const actor =
    ' · Bless (+1d4 to attack) · Steady Aim (Advantage on your next attack) · Sap (Disadvantage on your next attack)';
  const marked = ' · Guiding Bolt (Advantage on the next attack against this target)';
  expect(root.querySelector('.combat__status')?.textContent).toContain('Dagger' + actor);
  expect(root.querySelector('.combat__row--foes')?.textContent).toContain(marked);
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 2 · 5 ft' + marked + actor).disabled).toBe(false);
  await act(() => button('Fire Bolt').click());
  expect(button('Cast Fire Bolt on Wolf · 3 · 10 ft' + actor).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I shoot wolf 2.');
  expect(root.textContent).toContain('Shortbow → Wolf · 2' + marked + actor);
  await draft('I cast Fire Bolt on wolf 2.');
  const summary = () => root.querySelector('.play__intent summary')?.textContent ?? '';
  expect(summary()).toContain('Fire Bolt → Wolf · 2' + marked + actor);
  await act(() => {
    const v = ui.view.value!,
      fight = v.encounter!;
    ui.view.value = {
      ...v,
      encounter: {
        ...fight,
        combatants: fight.combatants.map((c) => ({
          ...c,
          conditions: c.creatureId === 'c0' ? ['bless'] : [],
        })),
      },
    };
  });
  expect(summary()).toContain('Fire Bolt → Wolf · 2 · Bless (+1d4 to attack)');
  expect(summary()).not.toMatch(/Steady Aim|Sap|Guiding Bolt/);
  expect(sent).toEqual([]);
});

it('reserves next-attack effects once in the ray order and restores them on undo (#815)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[0]!.conditions = ['Sap · next attack at Disadvantage'];
    fight.combatants[1]!.conditions = ['guiding bolt', 'restrained'];
    fight.combatants[2]!.conditions = ['guiding bolt'];
    fight.spells!.push(
      { ...fight.spells![1]!, id: 'scorching-ray', name: 'Scorching Ray', level: 2, slots: [2] },
      { ...fight.spells![0]!, id: 'sacred-flame', name: 'Sacred Flame' },
    );
  }, ui);
  const sap = ' · Sap (Disadvantage on your next attack)';
  const marked = ' · Guiding Bolt (Advantage on the next attack against this target)';
  const lasting = ' · Restrained target (Advantage)';
  const picks = ' on slot 2, slot 3 and slot 2';
  const order = (spell: string) => combatOrder('I cast ' + spell, ui.view.value!)!;
  const rays = order('Scorching Ray' + picks);
  expect(rays.label).toBe(
    'Scorching Ray · Level 2' +
      sap +
      ' · Ray 1 → Wolf · 2' +
      lasting +
      marked +
      ', Ray 2 → Wolf · 3' +
      marked +
      ', Ray 3 → Wolf · 2' +
      lasting,
  );
  for (const spell of ['Magic Missile' + picks, 'Sacred Flame on slot 2']) {
    expect(order(spell).label).not.toMatch(/Sap|Guiding Bolt/);
  }
  await act(() => button('Spellbook').click());
  await act(() => button('Scorching Ray').click());
  await act(() => button('Split rays').click());
  const first = 'Select Scorching Ray on Wolf · 2 · 5 ft' + lasting;
  const second = 'Select Scorching Ray on Wolf · 3 · 10 ft';
  await act(() => button(first + marked + sap).click());
  expect(button(first).disabled).toBe(false);
  await act(() => button('Undo').click());
  await act(() => button(first + marked + sap).click());
  await act(() => button(second + marked).click());
  await act(() => button(first).click());
  expect(root.textContent).toContain(rays.label);
  expect(sent).toEqual([]);
  await act(() => button('Cast Scorching Ray').click());
  expect(sent).toEqual([rays.command]);
});

it('shows an attacker warning once per split cast and only for attack rolls (#662)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[0]!.conditions = ['blinded', 'restrained', 'bless', 'bane'];
    fight.spells!.push(
      { ...fight.spells![1]!, id: 'scorching-ray', name: 'Scorching Ray', level: 2, slots: [2] },
      { ...fight.spells![0]!, id: 'sacred-flame', name: 'Sacred Flame' },
    );
  }, ui);
  const order = (text: string) => combatOrder('I ' + text, ui.view.value!);
  const picks = ' on slot 2, slot 3 and slot 2';
  const warning =
    ' · You are Restrained and Blinded (Disadvantage) · Bless (+1d4 to attack) · Bane (−1d4 to attack)';
  const rays = order('cast Scorching Ray' + picks)!;
  expect(rays.label).toBe(
    'Scorching Ray · Level 2' + warning + ' · Ray 1 → Wolf · 2, Ray 2 → Wolf · 3, Ray 3 → Wolf · 2',
  );
  expect(rays.command).toMatchObject({ payload: { targets: ['c1', 'c2', 'c1'] } });
  for (const line of [
    'cast Magic Missile' + picks,
    'cast Sacred Flame on slot 2',
    'cast Healing Word on myself',
    'end turn',
  ]) {
    const preview = order(line);
    expect(preview?.command).toBeDefined();
    expect(preview?.label).not.toContain('Disadvantage');
    expect(preview?.label).not.toContain('1d4 to attack');
  }
  await act(() => button('Spellbook').click());
  await act(() => button('Scorching Ray').click());
  await act(() => button('Split rays').click());
  for (const pick of ['2 · 5 ft', '3 · 10 ft', '2 · 5 ft'])
    await act(() => button('Select Scorching Ray on Wolf · ' + pick + warning).click());
  expect(root.textContent).toContain(rays.label);
  expect(sent).toEqual([]);
});

it('shows only visible target effects at the nearest occupied square on all weapon choices (#627)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[1]!.conditions = ['prone', 'blinded'];
    fight.combatants[2]!.conditions = ['prone', 'paralyzed', 'restrained'];
    fight.combatants[2]!.footprintDistanceFeet = 5;
    fight.attacks[1]!.enemyClose = true;
  }, ui);
  await act(() => {
    const view = ui.view.value!;
    ui.view.value = {
      ...view,
      creatures: view.creatures.map((c) =>
        c.entityId === 'c2'
          ? { ...c, size: 'large' as const, position: { x: 1200, y: 0, z: 1200 } }
          : c,
      ),
    };
  });
  const near = ' · Enemy within 5 ft (Disadvantage) · Prone target (Advantage)';
  const one = near + ' · Blinded target (Advantage)';
  const two =
    near + ' · Restrained target (Advantage) · Paralyzed target (Advantage) · Hit becomes critical';
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 2 · 5 ft' + one).disabled).toBe(false);
  expect(button('Shortbow attack against Wolf · 3 · 5 ft' + two).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I shoot the wolf.');
  expect(button('Attack Wolf in slot 3 with Shortbow' + two).disabled).toBe(false);
  const list = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(list[0]!.textContent).toContain(one);
  expect(list[1]!.textContent).toContain(two);
  await draft('I shoot wolf 3.');
  expect(root.textContent).toContain('Wolf · 3' + two);
  expect(sent).toEqual([]);
  await act(() => button('Attack').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});
it('keeps cover and distance separate from target effects and ignores hidden conditions (#627)', async () => {
  const sent = await mountFight((fight) => {
    fight.combatants[1]!.conditions = ['hidden', 'paralyzed'];
    fight.combatants[2]!.conditions = ['prone', 'paralyzed'];
    fight.attacks[1]!.halfCoverTargets = ['c2'];
    fight.attacks[1]!.range = { normal: 5, long: 20 };
    fight.attacks[1]!.longRangeTargets = ['c2'];
  });
  const two =
    ' · Long range (Disadvantage) · Half Cover (+2 AC) · Prone target (Disadvantage) · Paralyzed target (Advantage)';
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 3 · 10 ft' + two).disabled).toBe(false);
  expect(root.textContent).not.toContain('Hit becomes critical');
  await act(() => button('Spellbook').click());
  await draft('I shoot wolf 3.');
  expect(root.textContent).toContain('Wolf · 3' + two);
  expect(sent).toEqual([]);
});
it('warns about an adjacent enemy on all ranged choices, including shots at another target (#428)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.enemyClose = true;
    f.attacks[1]!.halfCoverTargets = ['c2'];
  });
  const note = ' · Enemy within 5 ft (Disadvantage)';
  const protectedShot = note + ' · Half Cover (+2 AC)';
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 3 · 10 ft' + protectedShot).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  const list = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(list[0]!.textContent).toContain(note);
  expect(list[1]!.textContent).toContain(protectedShot);
  expect(button('Attack Wolf in slot 3 with Shortbow' + protectedShot).disabled).toBe(false);
  await act(() => list[1]!.click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});
it('keeps weapon warnings when the player names one target (#440)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.enemyClose = true;
    f.attacks[1]!.halfCoverTargets = ['c2'];
  });
  await draft('I shoot wolf 3.');
  expect(root.textContent).toContain(
    'Wolf · 3 · Enemy within 5 ft (Disadvantage) · Half Cover (+2 AC)',
  );
  expect(sent).toEqual([]);
  await act(() => button('Attack').click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});
it('warns about long range alongside cover without blocking a legal shot', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.range = { normal: 5, long: 20 };
    f.attacks[1]!.longRangeTargets = ['c2'];
    f.attacks[1]!.halfCoverTargets = ['c2'];
  });
  const note = ' · Long range (Disadvantage) · Half Cover (+2 AC)';
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 3 · 10 ft' + note).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  const list = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(list[0]!.textContent).not.toContain('Long range');
  expect(list[1]!.textContent).toContain(note);
  expect(button('Attack Wolf in slot 3 with Shortbow' + note).disabled).toBe(false);
  await act(() => list[1]!.click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});

it('shows distinct Three-Quarters Cover bonuses for shots and area saves (#479)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.threeQuartersCoverTargets = ['c2'];
    f.spells!.push({
      ...f.spells![0]!,
      id: 'burning-hands',
      name: 'Burning Hands',
      kind: 'cone',
      level: 1,
      slots: [1],
      areas: [
        {
          direction: 'east',
          targets: ['c1'],
          cells: [{ col: 2, row: 1 }],
          threeQuartersCoverTargets: ['c1'],
        },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  expect(
    button('Shortbow attack against Wolf · 3 · 10 ft · Three-Quarters Cover (+5 AC)').disabled,
  ).toBe(false);
  await act(() => button('Burning Hands').click());
  await act(() => button('east · Wolf · 2 · Three-Quarters Cover (+5 Dex save)').click());
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  expect(
    button('Attack Wolf in slot 3 with Shortbow · Three-Quarters Cover (+5 AC)').disabled,
  ).toBe(false);
  await draft('I cast Burning Hands east at level 1.');
  expect(root.textContent).toContain('Three-Quarters Cover (+5 Dex save)');
  expect(sent).toEqual([]);
});

it('shows Half Cover in weapon and typed target options while allowing the shot', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.halfCoverTargets = ['c2'];
  });
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 3 · 10 ft · Half Cover (+2 AC)').disabled).toBe(
    false,
  );
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  const buttons = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(buttons[0]!.textContent).not.toContain('Cover');
  expect(buttons[1]!.textContent).toContain('Half Cover (+2 AC)');
  expect(button('Attack Wolf in slot 3 with Shortbow · Half Cover (+2 AC)').disabled).toBe(false);
  await act(() => buttons[1]!.click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: { turnId: 45, characterId: 'c0', attackId: 'bow', targetId: 'c2' },
    },
  ]);
});

it('keeps blocked shots unavailable across the weapon list, typed targets and the tracker', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.targetIssues = [{ targetId: 'c1', reason: 'blocked' }];
  });
  await act(() => button('Spellbook').click());
  const blocked = button('Shortbow attack against Wolf · 2 · 5 ft · Blocked');
  expect(blocked.disabled).toBe(true);
  expect(blocked.title).toContain('No clear path');
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  const buttons = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(buttons).toHaveLength(2);
  expect(buttons[0]!.disabled).toBe(true);
  expect(buttons[0]!.textContent).toContain('Blocked');
  expect(buttons[1]!.disabled).toBe(false);
  const tracker = button('Attack Wolf in slot 2 with Shortbow · Blocked');
  expect(tracker.disabled).toBe(true);
  expect(sent).toEqual([]);
  await act(() => button('Attack Wolf in slot 3 with Shortbow').click());
  expect(sent).toMatchObject([
    { type: 'CombatAttack', payload: { targetId: 'c2', attackId: 'bow' } },
  ]);
});

it('shows an empty quiver before the player tries to roll', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.ammunition = { type: 'arrow', left: 0 };
  });
  await act(() => button('Spellbook').click());
  expect(button('Shortbow attack against Wolf · 2 · 5 ft · No ammo').disabled).toBe(true);
  await act(() => button('Spellbook').click());
  await draft('I am shooting the wolf.');
  expect(button('Attack Wolf in slot 2 with Shortbow · No ammo').disabled).toBe(true);
  await draft('I ready my shortbow.');
  expect(button('Act').disabled).toBe(true);
  expect(root.querySelector('.play__intent summary')?.textContent).toContain(
    'No matching ammunition left.',
  );
  await draft('');
  const bow = Array.from(root.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find(
    (b) => b.textContent?.includes('Shortbow'),
  )!;
  await act(() => bow.click());
  expect(button('Ready Shortbow after I’m attacked').disabled).toBe(true);
  expect(button('Ready Shortbow for a visible approach').title).toContain(
    'No matching ammunition left.',
  );
  expect(sent).toEqual([]);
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
it('restores the current combat suggestion without sending the draft (#784)', async () => {
  const sent = await mountFight();
  await draft('I change my mind');
  await act(() => button('Go there').click());
  const words = 'I cast Fire Bolt at slot 3.';
  await draft(words);
  const field = root.querySelector<HTMLTextAreaElement>('#play-text')!;
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  expect(summary()).toBe('Action · Move');
  await act(() => button('Restore suggested action and targets').click());
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe(words);
  expect(summary()).toContain('Fire Bolt');
  expect(root.textContent).not.toContain('Restore suggested action and targets');
  expect(sent).toEqual([]);
  await act(() => button('Cast').click());
  expect(sent).toEqual([bolt]);
});

it.each([false, true])(
  'leaves composing Enter to the input method before sending (reply %s, #784)',
  async (reply) => {
    const ui = createUiState();
    const sent = await mountFight(undefined, ui);
    if (reply)
      await act(() => {
        ui.view.value = {
          ...ui.view.value!,
          encounter: null,
          adjudication: {
            adjudicationId: 4,
            actorId: 'c0',
            status: 'clarifying',
            clarification: { question: 'Choice' },
          } as unknown as PlayerView['adjudication'],
        };
      });
    const words = reply ? 'The first one.' : 'I cast Fire Bolt at slot 3.';
    await draft(words);
    const field = root.querySelector<HTMLTextAreaElement>('#play-text')!;
    async function enter(options: KeyboardEventInit) {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...options,
      });
      await act(() => {
        field.dispatchEvent(event);
      });
      return event.defaultPrevented;
    }
    expect(await enter({ isComposing: true })).toBe(false);
    expect(await enter({ shiftKey: true })).toBe(false);
    expect(await enter({ repeat: true })).toBe(true);
    expect(sent).toEqual([]);
    expect(field.value).toBe(words);
    expect(await enter({})).toBe(true);
    expect(sent).toEqual([
      reply ? { type: 'AnswerClarification', payload: { adjudicationId: 4, text: words } } : bolt,
    ]);
  },
);

it.each(['typed', 'clicked'])(
  'casts Inflict Wounds by touch (%s) with a single slot (#510)',
  async (route) => {
    const sent = await mountFight((f) => {
      f.spells!.push({
        ...f.spells![0]!,
        name: 'Inflict Wounds',
        id: 'inflict-wounds',
        source: 'cleric',
        level: 1,
        slots: [1, 2],
        rangeFeet: 5,
        summary: 'Touch · 2d10 necrotic · Constitution save for half',
        targets: ['c1'],
      });
    });
    if (route === 'typed') {
      await draft('I cast Inflict Wounds on wolf 2!');
      expect(sent).toEqual([]);
      await act(() => button('Cast').click());
    } else {
      await act(() => button('Spellbook').click());
      await act(() => button('Inflict Wounds').click());
      expect(root.textContent).toContain('2d10 necrotic · Constitution save for half');
      await act(() => {
        const slot = root.querySelector<HTMLSelectElement>('[aria-label="Inflict Wounds slot"]')!;
        slot.value = '2';
        slot.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(root.textContent).toContain('3d10 necrotic · Constitution save for half');
      expect(sent).toEqual([]);
      await act(() => button('Cast Inflict Wounds on Wolf · 2 · 5 ft').click());
    }
    expect(sent).toEqual([
      {
        ...bolt,
        payload: {
          ...bolt.payload,
          spellId: 'inflict-wounds',
          source: 'cleric',
          level: route === 'typed' ? 1 : 2,
          targetId: 'c1',
        },
      },
    ]);
  },
);
it('distinguishes a successful Constitution save from Potent Cantrip (#510)', async () => {
  await mountFight((f) => {
    f.roll = {
      kind: 'damage',
      attackId: 'inflict-wounds',
      attackName: 'Inflict Wounds',
      creatureId: 'c0',
      targetId: 'c1',
      rollId: 78,
      yours: true,
      deadlineAt: null,
      spell: { level: 1, source: 'cleric', rays: 1, half: true },
      request: { purpose: 'damage', terms: [{ count: 2, sides: 10 }], modifiers: [] },
    };
  });
  expect(root.textContent).toContain('Inflict Wounds damage (Constitution save, half damage)');
  expect(root.textContent).not.toContain('Potent Cantrip');
});
it('checks visible spell attack conditions at each distance before casting (#642)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['prone', 'paralyzed'];
    f.combatants[2]!.conditions = ['prone', 'restrained'];
    f.spells![0]!.halfCoverTargets = ['c2'];
  });
  const near = ' · Prone target (Advantage) · Paralyzed target (Advantage) · Hit becomes critical';
  const far = ' · Half Cover (+2 AC) · Prone target (Disadvantage) · Restrained target (Advantage)';
  await act(() => button('Spellbook').click());
  await act(() => button('Fire Bolt').click());
  expect(button('Cast Fire Bolt on Wolf · 2 · 5 ft' + near).disabled).toBe(false);
  expect(button('Cast Fire Bolt on Wolf · 3 · 10 ft' + far).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I cast Fire Bolt on the wolf.');
  const choices = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose action target"] button',
  );
  expect(choices[0]!.textContent).toContain(near);
  expect(choices[1]!.textContent).toContain(far);
  await draft('I cast Fire Bolt on wolf 3.');
  expect(root.textContent).toContain('Wolf · 3' + far);
  expect(sent).toEqual([]);
  await act(() => button('Cast').click());
  expect(sent).toEqual([bolt]);
});
it('does not suggest a critical Magic Missile or reveal hidden target modifiers (#642)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['paralyzed'];
    f.combatants[2]!.conditions = ['hidden', 'blinded'];
  });
  await draft('I cast Magic Missile at the closest wolf.');
  expect(root.textContent).not.toContain('Paralyzed target');
  expect(root.textContent).not.toContain('Hit becomes critical');
  await draft('I cast Fire Bolt on wolf 3.');
  expect(root.textContent).toContain('Wolf · 3');
  expect(root.textContent).not.toContain('Blinded target');
  expect(sent).toEqual([]);
});

it('previews Sacred Flame saves without cover or attack effects on both routes (#651)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['paralyzed', 'prone', 'restrained', 'bane'];
    f.combatants[2]!.conditions = ['restrained', 'blinded', 'bane', 'bless'];
    f.spells!.push({
      ...f.spells![0]!,
      id: 'sacred-flame',
      source: 'cleric',
      name: 'Sacred Flame',
      rangeFeet: 60,
      summary: 'Dex save or 1d8 radiant',
      // Even a stale attack annotation cannot grant cover on this save.
      halfCoverTargets: ['c1'],
      threeQuartersCoverTargets: ['c2'],
      enemyClose: true,
    });
  });
  const near = ' · Paralyzed · Automatic Dex save failure';
  const far = ' · Restrained (Dex save Disadvantage) · Bless (+1d4 to save) · Bane (−1d4 to save)';
  await act(() => button('Spellbook').click());
  await act(() => button('Sacred Flame').click());
  expect(button('Cast Sacred Flame on Wolf · 2 · 5 ft' + near).disabled).toBe(false);
  expect(button('Cast Sacred Flame on Wolf · 3 · 10 ft' + far).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I cast Sacred Flame on the wolf.');
  const choices = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose action target"] button',
  );
  expect(choices[0]!.textContent).toContain(near);
  expect(choices[1]!.textContent).toContain(far);
  await draft('I cast Sacred Flame on slot 2.');
  expect(root.textContent).toContain('Sacred Flame → Wolf · 2' + near);
  expect(sent).toEqual([]);
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Sacred Flame').click());
  await act(() => button('Cast Sacred Flame on Wolf · 2 · 5 ft' + near).click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    payload: { characterId: 'c0', turnId: 45, spellId: 'sacred-flame', level: 0, targetId: 'c1' },
  });
});

it('keeps hidden conditions and Constitution saves out of Dexterity hints (#651)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['paralyzed'];
    f.combatants[2]!.conditions = ['hidden', 'paralyzed', 'restrained', 'bane', 'bless'];
    f.spells!.push(
      { ...f.spells![0]!, id: 'sacred-flame', name: 'Sacred Flame', source: 'cleric' },
      {
        ...f.spells![1]!,
        id: 'inflict-wounds',
        name: 'Inflict Wounds',
        source: 'cleric',
        rangeFeet: 5,
      },
    );
  });
  for (const [name, slot] of [
    ['Sacred Flame', 3],
    ['Inflict Wounds', 2],
  ] as const) {
    await draft('I cast ' + name + ' on slot ' + slot + '.');
    expect(root.textContent).toContain('→ Wolf · ' + slot);
    expect(root.textContent).not.toContain('Automatic Dex save failure');
    expect(root.textContent).not.toContain('Dex save Disadvantage');
    expect(root.textContent).not.toContain('1d4 to save');
  }
  expect(sent).toEqual([]);
});

it('keeps ranged spell warnings on the target list and the final typed choice (#440)', async () => {
  const sent = await mountFight((f) => {
    const spell = f.spells!.find((s) => s.id === 'fire-bolt')!;
    spell.enemyClose = true;
    spell.halfCoverTargets = ['c2'];
  });
  const hint = ' · Enemy within 5 ft (Disadvantage)';
  const both = hint + ' · Half Cover (+2 AC)';
  await act(() => button('Spellbook').click());
  await act(() => button('Fire Bolt').click());
  expect(button('Cast Fire Bolt on Wolf · 3 · 10 ft' + both).disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I cast Fire Bolt at the wolf.');
  const targets = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose action target"] button',
  );
  expect(targets[0]!.textContent).toContain(hint);
  expect(targets[1]!.textContent).toContain(both);
  await draft('I cast Fire Bolt on wolf 3!');
  expect(root.textContent).toContain('Wolf · 3' + both);
  expect(sent).toEqual([]);
  await act(() => button('Cast').click());
  expect(sent).toEqual([bolt]);
});
it.each(['click', 'type'])(
  'offers Spare the Dying only for the reachable dying ally by %s (#637)',
  async (route) => {
    const ui = createUiState();
    const sent = await mountFight((f) => {
      f.combatants[1]!.side = 'party';
      f.combatants[1]!.status = 'down';
      f.spells!.push({
        ...f.spells![0]!,
        id: 'spare-the-dying',
        name: 'Spare the Dying',
        source: 'cleric',
        rangeFeet: 30,
        kind: 'party',
        targets: ['c1'],
        summary: 'Stabilize a dying ally',
      });
    }, ui);
    expect(
      combatOrder('I cast Spare the Dying on myself.', ui.view.value!)?.command,
    ).toBeUndefined();
    if (route === 'click') {
      await act(() => button('Spellbook').click());
      await act(() => button('Spare the Dying').click());
      expect(root.querySelector('[aria-label^="Cast Spare the Dying on Hero"]')).toBeNull();
      expect(sent).toEqual([]);
      await act(() => button('Cast Spare the Dying on Wolf · 2 · 5 ft').click());
    } else {
      await draft('I cast Spare the Dying on slot 2.');
      expect(sent).toEqual([]);
      await act(() => button('Cast').click());
    }
    expect(sent).toEqual([
      {
        type: 'CombatAction',
        payload: {
          action: 'cast',
          characterId: 'c0',
          targetId: 'c1',
          turnId: 45,
          spellId: 'spare-the-dying',
          source: 'cleric',
          level: 0,
        },
      },
    ]);
  },
);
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
it('compares both Ready triggers with a projected automatic defense (#781)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.uncannyAuto = true;
  }, ui);
  const warning = 'Ready and Uncanny Dodge share one Reaction.';
  for (const ending of ['after I’m attacked', 'for a visible approach']) {
    const ready = button('Ready Dagger ' + ending);
    expect(ready.disabled).toBe(false);
    expect(ready.parentElement?.textContent).toContain(warning);
  }
  for (const line of ['Ready my dagger', 'Ready my dagger when a foe attacks me']) {
    await draft(line);
    expect(root.querySelector('.play__intent summary')?.textContent).toContain(warning);
    expect(button('Act').disabled).toBe(false);
  }
  const base = ui.view.value!;
  const fight = base.encounter!;
  const readyWithShield = (slots: number[], uncannyAuto = false) =>
    combatOrder('Ready my dagger', {
      ...base,
      encounter: {
        ...fight,
        turn: { ...fight.turn!, uncannyAuto, shieldAuto: true },
        spells: [{ ...fight.spells![1]!, id: 'shield', kind: 'shield', name: 'Shield', slots }],
      },
    });
  expect(readyWithShield([1])?.label).toContain('Ready and automatic Shield share one Reaction.');
  expect(readyWithShield([1], true)?.label).toContain(
    'Ready, Uncanny Dodge and automatic Shield share one Reaction.',
  );
  expect(readyWithShield([])?.label).not.toContain('Shield');
  expect(readyWithShield([], true)?.label).toContain(warning);
  expect(sent).toEqual([]);
});

it('toggles Uncanny Dodge only when the requested preference differs from the current one (#781)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    Object.assign(f.turn!, { uncannyAuto: false, ready: true, actionUsed: true, bonusUsed: true });
  }, ui);
  const base = ui.view.value!;
  const fight = base.encounter!;
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  const info = button('Enable Uncanny Dodge').parentElement!.querySelector('p')!.textContent;
  expect(info).toContain('halve damage from the first hit by an attacker you can see');
  expect(info).toContain('Ready and Uncanny Dodge share one Reaction.');
  await draft('Disable Uncanny Dodge');
  expect(button('Act').disabled).toBe(true);
  await draft('I enable Uncanny Dodge.');
  expect(summary()).toBe('Action · Enable Uncanny Dodge · ' + info);
  await act(() => button('Act').click());
  await draft('Enable Uncanny Dodge');
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: {
        ...fight,
        turn: { ...fight.turn!, uncannyAuto: true },
        combatants: fight.combatants.map((row, i) => (i ? row : { ...row, reactionSpent: true })),
      },
    };
  });
  expect(summary()).toContain('Uncanny Dodge is already enabled.');
  expect(button('Act').disabled).toBe(true);
  expect(button('Disable Uncanny Dodge').parentElement?.textContent).toContain(
    'Reaction spent until your next turn.',
  );
  await draft('Disable Uncanny Dodge');
  await act(() => button('Act').click());
  const cmd = {
    type: 'CombatAction',
    payload: { characterId: 'c0', turnId: 45, action: 'uncanny-auto' },
  };
  expect(sent).toEqual([cmd, cmd]);
  const line = 'Enable Uncanny Dodge';
  const unavailable = { ...fight.turn! };
  delete unavailable.uncannyAuto;
  for (const blocked of [
    { ...base, attention: {} as NonNullable<typeof base.attention> },
    { ...base, encounter: { ...fight, roll: {} as NonNullable<typeof fight.roll> } },
    ...[unavailable, { ...fight.turn!, yours: false }, { ...fight.turn!, paralyzed: true }].map(
      (turn) => ({ ...base, encounter: { ...fight, turn } }),
    ),
  ]) {
    const order = combatOrder(line, blocked);
    expect(order?.kind).toBe('combat');
    expect(order?.command).toBeUndefined();
  }
  expect(combatOrder(line + '?', base)).toBeUndefined();
  expect(combatOrder(line + ' if possible', base)).toBeUndefined();
  expect(combatOrder(line, { ...base, encounter: null })).toBeUndefined();
});

it.each([false, true])('sets the reaction from a Rogue turn (enabled %s)', async (enabled) => {
  const sent = await mountFight((f) => {
    f.turn!.uncannyAuto = enabled;
  });
  const toggle = button(enabled ? 'Disable Uncanny Dodge' : 'Enable Uncanny Dodge');
  expect(toggle.getAttribute('aria-pressed')).toBe(String(enabled));
  await act(() => toggle.click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'uncanny-auto' } },
  ]);
});
it('chooses only Poison on a marked Sneak Attack and clears it after submission (#524)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.sneak = {
      dice: 3,
      targets: ['c2'],
      trip: { dc: 15, targets: ['c2'] },
      withdrawFeet: 15,
      poisonDc: 15,
    };
  });
  const choice = (name: string, prefix = 'Use') =>
    root.querySelector<HTMLInputElement>(
      'input[aria-label="' + prefix + ' Cunning Strike ' + name + ' with Shortbow"]',
    )!;
  await act(() => button('Spellbook').click());
  expect(root.textContent).toContain('Constitution save DC 15 or Poisoned');
  await act(() => choice('Poison').click());
  await act(() => choice('Trip').click());
  expect(choice('Poison').checked).toBe(false);
  await act(() => choice('Poison').click());
  expect(choice('Trip').checked).toBe(false);
  await act(() => choice('Withdraw').click());
  expect(choice('Poison').checked).toBe(false);
  await act(() => choice('Poison').click());
  expect(choice('Withdraw').checked).toBe(false);
  expect(root.textContent).toContain('Sneak Attack +2d6 · Poison');
  await act(() => button('Spellbook').click());
  expect(choice('Poison', 'Next attack ·').checked).toBe(true);
  await draft('I am shooting the wolf.');
  const targets = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(targets[0]!.textContent).not.toContain('Sneak Attack');
  expect(targets[1]!.textContent).toContain('Sneak Attack +2d6 · Poison');
  await act(() => targets[1]!.click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: {
        turnId: 45,
        characterId: 'c0',
        attackId: 'bow',
        targetId: 'c2',
        cunningPoison: true,
      },
    },
  ]);
  expect(choice('Poison', 'Next attack ·').checked).toBe(false);
});
it('keeps Withdraw exclusive with Trip in initiative and the Spellbook (#484)', async () => {
  const sent = await mountFight((f) => {
    f.attacks[1]!.sneak = {
      dice: 3,
      targets: ['c1', 'c2'],
      trip: { dc: 15, targets: ['c2'] },
      withdrawFeet: 15,
    };
  });
  await act(() => button('Spellbook').click());
  const choice = (name: string, prefix = 'Use') =>
    root.querySelector<HTMLInputElement>(
      'input[aria-label="' + prefix + ' Cunning Strike ' + name + ' with Shortbow"]',
    )!;
  await act(() => choice('Withdraw').click());
  expect(root.textContent).toContain('Sneak Attack +2d6 · Withdraw');
  await act(() => choice('Trip').click());
  expect(choice('Withdraw').checked).toBe(false);
  await act(() => choice('Withdraw').click());
  expect(choice('Trip').checked).toBe(false);
  await act(() => button('Spellbook').click());
  expect(choice('Withdraw', 'Next attack ·').checked).toBe(true);
  await draft('I am shooting the wolf.');
  const list = root.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Choose attack target"] button',
  );
  expect(list[0]!.textContent).toContain('Sneak Attack +2d6 · Withdraw');
  expect(list[1]!.textContent).toContain('Sneak Attack +2d6 · Withdraw');
  await act(() => list[1]!.click());
  expect(sent).toEqual([
    {
      type: 'CombatAttack',
      payload: {
        turnId: 45,
        characterId: 'c0',
        attackId: 'bow',
        targetId: 'c2',
        cunningWithdraw: true,
      },
    },
  ]);
  expect(choice('Withdraw', 'Next attack ·').checked).toBe(false);
});
it('uses the offered move only and accepts a typed Withdraw destination (#484)', async () => {
  const sent = await mountFight((f) => {
    f.turn!.withdraw = { id: 87, feet: 15 };
  });
  await act(() => button('Withdraw · 15 ft').click());
  expect(button('Cancel Withdraw').getAttribute('aria-pressed')).toBe('true');
  await act(() => button('Cancel Withdraw').click());
  expect(sent).toEqual([]);
  await draft('I withdraw to -2, 1.');
  await act(() => button('Act').click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: {
        turnId: 45,
        characterId: 'c0',
        action: 'withdraw',
        withdrawId: 87,
        destination: { col: -2, row: 1 },
      },
    },
  ]);
});

it('keeps the immediate Champion move separate from spending Second Wind (#462)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.criticalMove = { id: 66, feet: 15 };
    f.turn!.secondWind = 2;
    f.turn!.tacticalShiftFeet = 15;
  }, ui);
  await act(() => button('Remarkable Athlete · 15 ft').click());
  expect(button('Cancel Remarkable Athlete').getAttribute('aria-pressed')).toBe('true');
  expect(button('Tactical Shift · 15 ft').getAttribute('aria-pressed')).toBe('false');
  await act(() => button('Tactical Shift · 15 ft').click());
  expect(button('Remarkable Athlete · 15 ft').getAttribute('aria-pressed')).toBe('false');
  await act(() => button('Cancel Tactical Shift').click());
  expect(sent).toEqual([]);
  await draft('I use Remarkable Athlete to -1, 2.');
  await act(() => button('Act').click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: {
        characterId: 'c0',
        turnId: 45,
        action: 'remarkable-athlete',
        criticalMoveId: 66,
        destination: { col: -1, row: 2 },
      },
    },
  ]);
});
it('arms Tactical Shift for this view only and accepts an explicit destination', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.secondWind = 2;
    f.turn!.tacticalShiftFeet = 15;
  }, ui);
  await act(() => button('Tactical Shift · 15 ft').click());
  expect(button('Cancel Tactical Shift').getAttribute('aria-pressed')).toBe('true');
  expect(sent).toHaveLength(0);
  await act(() => {
    ui.view.value = { ...ui.view.value!, seq: 2 };
  });
  expect(button('Tactical Shift · 15 ft').getAttribute('aria-pressed')).toBe('false');
  await draft('I use Second Wind to -1, 2.');
  await act(() => button('Act').click());
  expect(sent).toMatchObject([
    {
      type: 'CombatAction',
      payload: {
        characterId: 'c0',
        turnId: 45,
        action: 'second-wind',
        destination: { col: -1, row: 2 },
      },
    },
  ]);
});
it('compares Second Wind to current wounds without losing a full-HP Tactical Shift (#768)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.secondWind = 2;
    f.turn!.tacticalShiftFeet = 15;
    f.combatants[0]!.hitPoints = { current: 9, maximum: 12, temporary: 6 };
  }, ui);
  const label = 'Second Wind · 2 left · Bonus Action · 1d10 + Fighter level · Missing 3 HP';
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  expect(button(label).disabled).toBe(false);
  await draft('I use Second Wind.');
  expect(summary()).toBe('Action · ' + label);
  await act(() => button('Act').click());
  expect(sent).toEqual([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'second-wind' } },
  ]);
  await draft('Second Wind');
  const base = ui.view.value!;
  const fight = base.encounter!;
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: {
        ...fight,
        combatants: fight.combatants.map((c, i) =>
          i ? c : { ...c, hitPoints: { current: 12, maximum: 12 } },
        ),
      },
    };
  });
  const full = 'Second Wind · 2 left · Bonus Action · Full HP · No healing';
  expect(button(full).disabled).toBe(true);
  expect(button('Act').disabled).toBe(true);
  expect(summary()).toContain(full + ' · Choose Tactical Shift to move.');
  expect(button('Tactical Shift · 15 ft').disabled).toBe(false);
  await draft('I use Tactical Shift to -1, 2.');
  expect(summary()).toContain(full + ' · Tactical Shift up to 15 ft → -1, 2');
  await act(() => button('Act').click());
  expect(sent[1]).toMatchObject({
    type: 'CombatAction',
    payload: {
      characterId: 'c0',
      turnId: 45,
      action: 'second-wind',
      destination: { col: -1, row: 2 },
    },
  });
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 3,
      encounter: { ...fight, turn: { ...fight.turn!, bonusUsed: true } },
    };
  });
  await draft('Second Wind');
  expect(summary()).toContain('Bonus Action spent.');
  expect(button('Act').disabled).toBe(true);
  await draft('I use Second Wind to -1, 2.');
  expect(button('Act').disabled).toBe(true);
  expect(sent).toHaveLength(2);
});

it('binds Action Surge to a spent action and the current turn (#768)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.actionSurge = 1;
  }, ui);
  const base = ui.view.value!;
  const fight = base.encounter!;
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  await draft('I use Action Surge.');
  expect(summary()).toContain('Spend your action before Action Surge.');
  expect(button('Act').disabled).toBe(true);
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: { ...fight, turn: { ...fight.turn!, actionUsed: true } },
    };
  });
  const label = 'Action Surge · 1 left · One extra action except Magic';
  expect(summary()).toBe('Action · ' + label);
  expect(button(label).disabled).toBe(false);
  await act(() => button('Act').click());
  expect(sent).toEqual([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'action-surge' } },
  ]);
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 3,
      encounter: { ...fight, turn: { ...fight.turn!, surged: true } },
    };
  });
  await draft('Action Surge');
  expect(summary()).toContain('Action Surge already used this turn.');
  expect(button('Act').disabled).toBe(true);
  const empty = {
    ...base,
    encounter: { ...fight, turn: { ...fight.turn!, actionSurge: 0, actionUsed: true } },
  };
  for (const feature of ['Second Wind', 'Action Surge']) {
    expect(combatOrder(feature, empty)).toEqual({
      kind: 'combat',
      label: 'No ' + feature + ' available.',
    });
  }
  for (const order of ['Action Surge', 'Second Wind', 'Tactical Shift to -1, 2']) {
    expect(
      combatOrder(order, {
        ...base,
        encounter: { ...fight, turn: { ...fight.turn!, yours: false } },
      }),
    ).toMatchObject({ label: 'Wait for your turn.' });
    expect(
      combatOrder(order, {
        ...base,
        encounter: { ...fight, roll: {} as NonNullable<typeof fight.roll> },
      }),
    ).toEqual({ kind: 'combat', label: 'Finish the pending roll first.' });
    expect(
      combatOrder(order, { ...base, attention: {} as NonNullable<typeof base.attention> }),
    ).toEqual({ kind: 'combat', label: 'Finish the pending ruling first.' });
    expect(
      combatOrder(order, {
        ...base,
        encounter: { ...fight, turn: { ...fight.turn!, paralyzed: true } },
      }),
    ).toEqual({ kind: 'combat', label: 'Paralyzed. You can only end your turn.' });
    expect(combatOrder(order + '?', base)).toBeUndefined();
    expect(combatOrder(order, { ...base, encounter: null })).toBeUndefined();
  }
});

it('compares current escape rolls without committing to the first one (#587)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    const turn = f.turn!;
    turn.canEscape = true;
    turn.primalKnowledge = true;
    const provenance = 'srd-5.2.1' as const;
    turn.escapeChecks = {
      athletics: {
        purpose: 'ability-check',
        terms: [{ count: 2, sides: 20, keep: { which: 'highest', count: 1 } }],
        modifiers: [{ label: 'Strength', value: 3, provenance }],
        edges: [{ effect: 'advantage', label: 'Rage', provenance }],
      },
      acrobatics: {
        purpose: 'ability-check',
        terms: [
          { count: 2, sides: 20, keep: { which: 'lowest', count: 1 } },
          { count: 1, sides: 4 },
        ],
        modifiers: [{ label: 'Dexterity', value: -1, provenance }],
        edges: [{ effect: 'disadvantage', label: 'Poisoned', provenance }],
      },
      primalAcrobatics: {
        purpose: 'ability-check',
        terms: [
          { count: 1, sides: 20 },
          { count: 1, sides: 4 },
        ],
        modifiers: [
          { label: 'Strength', value: 3, provenance },
          { label: 'Proficiency', value: 3, provenance },
        ],
        edges: [
          { effect: 'advantage', label: 'Rage', provenance },
          { effect: 'disadvantage', label: 'Poisoned', provenance },
        ],
      },
    };
  }, ui);
  expect(root.textContent).toContain('Escape the grapple · Choose one check for your action.');
  expect(button('Escape · athletics · 2d20 (keep highest 1) +3 · Advantage (Rage)')).toBeDefined();
  expect(
    button(
      'Escape · Strength (Acrobatics) · 1d20 + 1d4 +6 · Advantage and Disadvantage cancel (Rage, Poisoned)',
    ),
  ).toBeDefined();
  const name = 'Escape · acrobatics · 2d20 (keep lowest 1) + 1d4 −1 · Disadvantage (Poisoned)';
  for (const skill of ['acrobatics', 'athletics']) {
    const order = combatOrder('I escape the grapple with ' + skill, ui.view.value!)!;
    expect(order.label).toBe(
      skill === 'acrobatics'
        ? name
        : 'Escape · athletics · 2d20 (keep highest 1) +3 · Advantage (Rage)',
    );
    expect(order.command).toMatchObject({
      type: 'CombatAction',
      payload: { action: 'escape', detail: skill, turnId: 45 },
    });
  }
  expect(combatOrder('I break free of the grapple', ui.view.value!)).toEqual({
    kind: 'combat',
    label: 'Choose Athletics or Acrobatics to escape.',
  });
  expect(sent).toEqual([]);
  await act(() => button(name).click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { action: 'escape', detail: 'acrobatics', turnId: 45 } },
  ]);
  await act(() => {
    const v = ui.view.value!;
    ui.view.value = {
      ...v,
      encounter: {
        ...v.encounter!,
        turn: {
          ...v.encounter!.turn!,
          actionUsed: true,
          canEscape: false,
          escapeChecks: undefined,
        },
      },
    };
  });
  expect(root.textContent).not.toContain('Escape the grapple');
  expect(root.textContent).not.toContain('Rage, Poisoned');
});

it.each(['hide', 'escape'] as const)(
  'allows a separate Strength choice for %s during Rage (#545)',
  async (action) => {
    const sent = await mountFight((f) => {
      f.turn!.primalKnowledge = true;
      f.turn!.canEscape = action === 'escape';
    });
    expect(button('Hide behind cover')).toBeDefined();
    if (action === 'escape') expect(button('Escape · acrobatics')).toBeDefined();
    else expect(root.textContent).not.toContain('Escape · Strength');
    const name = action === 'hide' ? 'Hide · Strength (Stealth)' : 'Escape · Strength (Acrobatics)';
    await act(() => button(name).click());
    expect(sent).toEqual([
      {
        type: 'CombatAction',
        payload: {
          characterId: 'c0',
          turnId: 45,
          action,
          primalKnowledge: true,
          ...(action === 'escape' ? { detail: 'acrobatics' } : {}),
        },
      },
    ]);
  },
);
it.each(['hide', 'escape'] as const)(
  'matches the explicit Primal Knowledge %s choice and drops stale rolls (#813)',
  async (action) => {
    const ui = createUiState();
    const sent = await mountFight((f) => {
      const turn = f.turn!;
      turn.primalKnowledge = true;
      turn.canEscape = true;
      const request = (value: number) => ({
        purpose: 'ability-check' as const,
        terms: [{ count: 1, sides: 20 as const }],
        edges: [],
        modifiers: [{ label: 'Ability', value, provenance: 'srd-5.2.1' as const }],
      });
      turn.hideChecks = { stealth: request(-1), primalStealth: request(4) };
      turn.escapeChecks = {
        athletics: request(3),
        acrobatics: request(-1),
        primalAcrobatics: request(6),
      };
    }, ui);
    const summary = () => root.querySelector('.play__intent summary')?.textContent;
    const line =
      action === 'hide'
        ? 'I hide with Primal Knowledge.'
        : 'I escape the grapple with Primal Knowledge.';
    const name =
      action === 'hide'
        ? 'Hide · Strength (Stealth) · DC 15 · 1d20 +4 · Stay out of enemy sight'
        : 'Escape · Strength (Acrobatics) · 1d20 +6';
    const original = ui.view.value!;
    const update = async (
      props: Partial<NonNullable<NonNullable<PlayerView['encounter']>['turn']>>,
    ) =>
      act(() => {
        ui.view.value = {
          ...original,
          encounter: { ...original.encounter!, turn: { ...original.encounter!.turn!, ...props } },
        };
      });
    for (const text of [
      'Can I hide with Primal Knowledge?',
      'I hide with Primal Knowledge if the door opens.',
      'I escape the grapple using Primal Knowledge and attack.',
    ]) {
      expect(combatOrder(text, original)?.command).toBeUndefined();
    }
    await draft('Bonus Hide with Primal Knowledge');
    expect(summary()).toContain('This Primal Knowledge shortcut uses an action.');
    expect(button('Act').disabled).toBe(true);
    await draft(action === 'hide' ? 'I hide.' : 'I escape the grapple with Acrobatics.');
    expect(summary()).toContain('1d20 −1');
    await draft(line);
    expect(summary()).toBe('Action · ' + button(name).textContent);
    expect(button('Act').disabled).toBe(false);
    await update({ primalKnowledge: undefined });
    expect(summary()).toContain('Primal Knowledge requires');
    expect(button('Act').disabled).toBe(true);
    await update({ actionUsed: true });
    expect(summary()).toContain('Action spent.');
    await update({ hideChecks: undefined, escapeChecks: undefined });
    expect(summary()).toContain('check unavailable');
    expect(button('Act').disabled).toBe(true);
    await update({});
    expect(summary()).toBe('Action · ' + name);
    expect(sent).toEqual([]);
    await act(() => button('Act').click());
    expect(sent).toEqual([
      {
        type: 'CombatAction',
        payload: {
          turnId: 45,
          characterId: 'c0',
          action,
          primalKnowledge: true,
          ...(action === 'escape' ? { detail: 'acrobatics' } : {}),
        },
      },
    ]);
  },
);

it('compares Dexterity and Strength for Hide without spending either action (#758)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    const turn = fight.turn!;
    turn.cunningAction = true;
    turn.primalKnowledge = true;
    const provenance = 'srd-5.2.1' as const;
    turn.hideChecks = {
      stealth: {
        purpose: 'ability-check',
        terms: [
          { count: 2, sides: 20, keep: { which: 'lowest', count: 1 } },
          { count: 1, sides: 4 },
        ],
        edges: [{ effect: 'disadvantage', label: 'Poisoned', provenance }],
        modifiers: [{ label: 'Dexterity', value: -1, provenance }],
      },
      primalStealth: {
        purpose: 'ability-check',
        terms: [
          { count: 1, sides: 20 },
          { count: 1, sides: 4 },
        ],
        edges: [
          { effect: 'advantage', label: 'Rage', provenance },
          { effect: 'disadvantage', label: 'Poisoned', provenance },
        ],
        modifiers: [{ label: 'Strength', value: 3, provenance }],
      },
    };
  }, ui);
  const ordinary =
    ' · Stealth DC 15 · 2d20 (keep lowest 1) + 1d4 −1 · Guidance d4 · Disadvantage (Poisoned) · Stay out of enemy sight';
  expect(button('Hide behind cover' + ordinary)).toBeDefined();
  await draft('I hide.');
  expect(root.querySelector('.play__intent summary')?.textContent).toContain(
    'Hide behind cover' + ordinary,
  );
  expect(button('Act').disabled).toBe(false);
  expect(
    button(
      'Hide · Strength (Stealth) · DC 15 · 1d20 + 1d4 +3 · Guidance d4 · Advantage and Disadvantage cancel (Rage, Poisoned) · Stay out of enemy sight',
    ),
  ).toBeDefined();
  await act(() => {
    const v = ui.view.value!;
    const turn = v.encounter!.turn!;
    ui.view.value = {
      ...v,
      encounter: {
        ...v.encounter!,
        turn: {
          ...turn,
          actionUsed: true,
          primalKnowledge: undefined,
          hideChecks: { stealth: turn.hideChecks!.stealth },
        },
      },
    };
  });
  expect(root.textContent).not.toContain('Hide behind cover');
  expect(root.textContent).not.toContain('Strength (Stealth)');
  expect(button('Act').disabled).toBe(true);
  expect(root.querySelector('.play__intent summary')?.textContent).toContain('Action spent.');
  await draft('I bonus action hide.');
  expect(root.querySelector('.play__intent summary')?.textContent).toContain(
    'Bonus Hide' + ordinary,
  );
  expect(button('Act').disabled).toBe(false);
  expect(combatOrder('Bonus Hide', ui.view.value!)?.command).toEqual({
    type: 'CombatAction',
    payload: { characterId: 'c0', turnId: 45, action: 'hide', bonus: true },
  });
  await draft('');
  expect(sent).toEqual([]);
  await act(() => button('Bonus Hide' + ordinary).click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { action: 'hide', bonus: true, turnId: 45 } },
  ]);
});

it('keeps direct check declarations on the available turn and leaves other language alone (#762)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  const view = ui.view.value!;
  const fight = view.encounter!;
  const turn = fight.turn!;
  const withTurn = (extra: Partial<typeof turn>) => ({
    ...view,
    encounter: { ...fight, turn: { ...turn, ...extra } },
  });
  const blocked = (text: string, state: PlayerView, label: string) =>
    expect(combatOrder(text, state)).toEqual({ kind: 'combat', label });
  for (const line of ['I hide', 'Bonus Hide', 'I escape the grapple using Athletics']) {
    blocked(line, withTurn({ yours: false }), 'Wait for your turn.');
    blocked(line, withTurn({ paralyzed: true }), 'Paralyzed. You can only end your turn.');
    blocked(
      line,
      { ...view, encounter: { ...fight, roll: {} as NonNullable<typeof fight.roll> } },
      'Finish the pending roll first.',
    );
    blocked(
      line,
      { ...view, attention: {} as NonNullable<typeof view.attention> },
      'Finish the pending ruling first.',
    );
  }
  blocked('I hide', withTurn({ actionUsed: true, cunningAction: true }), 'Action spent.');
  blocked('Bonus Hide', view, 'Bonus Hide requires Cunning Action.');
  blocked(
    'Bonus Action Hide',
    withTurn({ cunningAction: true, bonusUsed: true }),
    'Bonus Action spent.',
  );
  blocked('Escape the grapple with Athletics', view, 'No grapple to escape.');
  blocked(
    'Escape the grapple with Athletics',
    withTurn({ canEscape: true, actionUsed: true }),
    'Action spent.',
  );
  expect(combatOrder('I hide', withTurn({ bonusUsed: true }))?.command).toMatchObject({
    payload: { action: 'hide', bonus: false, turnId: 45 },
  });
  for (const line of [
    'I hide if I can',
    'Could I hide?',
    'I hide the key',
    'I hide and listen',
    'I escape the grapple with Acrobatics if I can',
  ]) {
    expect(combatOrder(line, view)?.command).toBeUndefined();
  }
  expect(combatOrder('I hide', { ...view, encounter: null })?.command).toBeUndefined();
  expect(sent).toEqual([]);
});

it('keeps ordinary Hide when Primal Knowledge is absent (#545)', async () => {
  await mountFight(() => {});
  expect(root.textContent).not.toContain('Primal Knowledge');
  expect(button('Hide behind cover')).toBeDefined();
});
it.each(['button', 'typed'])(
  'uses Innate Sorcery by %s and lets the host spend one use (#570)',
  async (route) => {
    const sent = await mountFight((f) => {
      f.turn!.innateSorcery = 2;
    });
    const control = button('Innate Sorcery · 2 left · Bonus Action');
    expect(control.title).toContain('Sorcerer spell attacks');
    if (route === 'typed') {
      await draft('I activate Innate Sorcery.');
      await act(() => button('Act').click());
    } else await act(() => control.click());
    expect(sent).toEqual([
      {
        type: 'CombatAction',
        payload: { characterId: 'c0', turnId: 45, action: 'innate-sorcery' },
      },
    ]);
  },
);

it.each(['rage', 'extend-rage'] as const)(
  'submits only the offered %s action and its turn (#531)',
  async (action) => {
    const sent = await mountFight((f) => {
      f.turn!.rage = { action, left: action === 'rage' ? 2 : 0 };
    });
    const start = action === 'rage';
    const control = button(start ? 'Rage · 2 left · Bonus Action' : 'Extend Rage · Bonus Action');
    expect(control.title).toContain(start ? 'Concentration' : 'without another use');
    expect(sent).toEqual([]);
    await act(() => control.click());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'CombatAction',
      payload: { characterId: 'c0', turnId: 45, action },
    });
  },
);
it('recognizes a direct declaration to extend Rage and leaves the use count to the host (#531)', async () => {
  const sent = await mountFight((f) => {
    f.turn!.rage = { action: 'extend-rage', left: 0 };
  });
  await draft('I extend Rage.');
  await act(() => button('Act').click());
  expect(sent).toEqual([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'extend-rage' } },
  ]);
});
it.each(['', '0'])(
  'protects a Lay On Hands draft and allows an intentional cure with HP %s (#819)',
  async (blank) => {
    const ui = createUiState();
    const sent = await mountFight((f) => {
      f.turn!.layOnHands = { pool: 8, targets: [{ targetId: 'c1', limit: 8, poisoned: true }] };
      f.combatants[1]!.side = 'party';
      f.combatants[1]!.hitPoints = { current: 1, maximum: 10, temporary: 5 };
    }, ui);
    const field = () => root.querySelector<HTMLInputElement>('[aria-label="Lay On Hands HP"]')!;
    const panel = () => field().closest('details')!;
    const cure = () => panel().querySelector<HTMLInputElement>('input[type=checkbox]')!;
    const spend = () => panel().querySelector('button')!;
    const enter = async (value: string) =>
      act(() => {
        field().value = value;
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    await act(() => cure().click());
    for (const raw of ['1e', '-', '1.2', '4']) {
      await enter(raw);
      expect(field().value).toBe(raw);
      expect(field().getAttribute('aria-invalid')).toBe('true');
      expect(
        document.getElementById(field().getAttribute('aria-describedby')!)?.textContent,
      ).toContain('Enter whole HP from 0 to 3.');
      expect(spend().disabled).toBe(true);
      await act(() => spend().click());
      expect(sent).toEqual([]);
    }
    await enter('2');
    expect(field().hasAttribute('aria-invalid')).toBe(false);
    expect(panel().textContent).toContain('Wolf · 1 → 3/10 HP');
    expect(panel().textContent).toContain('1 point left after spending');
    const prior = ui.view.value!;
    await act(() => {
      ui.view.value = { ...prior, seq: prior.seq + 1, encounter: { ...prior.encounter! } };
    });
    expect(field().value).toBe('2');
    expect(cure().checked).toBe(true);
    const stale = spend();
    const change = async (pool: number, poisoned: boolean) =>
      act(() => {
        const v = ui.view.value!,
          fight = v.encounter!,
          turn = fight.turn!;
        ui.view.value = {
          ...v,
          encounter: {
            ...fight,
            turn: {
              ...turn,
              layOnHands: {
                pool,
                targets: [{ targetId: 'c1', limit: Math.min(8, pool), poisoned }],
              },
            },
          },
        };
      });
    await change(8, false);
    await act(() => stale.click());
    expect(sent).toEqual([]);
    expect(cure()).toBeNull();
    expect(field().value).toBe('');
    await enter('3');
    await change(6, true);
    expect(field().value).toBe('');
    expect(cure().checked).toBe(false);
    await act(() => cure().click());
    await enter(blank);
    expect(spend().disabled).toBe(false);
    expect(panel().textContent).toContain('1 point left after spending');
    await act(() => spend().click());
    expect(sent).toEqual([
      {
        type: 'CombatAction',
        payload: {
          turnId: 45,
          characterId: 'c0',
          action: 'lay-on-hands',
          targetId: 'c1',
          hands: { heal: 0, curePoison: true },
        },
      },
    ]);
  },
);

it('limits Lay On Hands to the available pool and clears the first recipient’s inputs', async () => {
  const sent = await mountFight((f) => {
    f.turn!.layOnHands = {
      pool: 7,
      targets: [
        { targetId: 'c0', limit: 3, poisoned: false },
        { targetId: 'c1', limit: 5, poisoned: true },
      ],
    };
    f.combatants[1]!.side = 'party';
  });
  const input = root.querySelector<HTMLInputElement>('[aria-label="Lay On Hands HP"]')!;
  const amount = async (n: number) =>
    act(() => {
      input.value = String(n);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await amount(4);
  expect(button('Spend 4 points · Lay On Hands').disabled).toBe(true);
  const recipient = root.querySelector<HTMLSelectElement>('[aria-label="Lay On Hands recipient"]')!;
  await act(() => {
    recipient.value = 'c1';
    recipient.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(input.value).toBe('');
  const cure = root.querySelector<HTMLInputElement>('.combat__preserve input[type=checkbox]')!;
  await act(() => cure.click());
  expect(root.querySelector('#hands-limit')?.textContent).toBe('Restore up to 2 HP');
  expect(button('Spend 5 points · Lay On Hands').disabled).toBe(false);
  await amount(3);
  expect(button('Spend 8 points · Lay On Hands').disabled).toBe(true);
  expect(sent).toEqual([]);
  await amount(2);
  await act(() => button('Spend 7 points · Lay On Hands').click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: {
        turnId: 45,
        characterId: 'c0',
        action: 'lay-on-hands',
        targetId: 'c1',
        hands: { heal: 2, curePoison: true },
      },
    },
  ]);
});

it('keeps incomplete Preserve Life fields visible without letting another allocation spend the use (#817)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.turn!.preserveLife = {
      pool: 15,
      uses: 2,
      targets: [
        { targetId: 'c1', limit: 6 },
        { targetId: 'c2', limit: 4 },
      ],
    };
    for (const c of fight.combatants) c.side = 'party';
    fight.combatants[1]!.hitPoints = { current: 0, maximum: 13, temporary: 5 };
    fight.combatants[2]!.hitPoints = { current: 3, maximum: 14 };
  }, ui);
  const field = (slot: number) =>
    root.querySelector<HTMLInputElement>('input[aria-label="Restore HP to Wolf · ' + slot + '"]')!;
  const edit = async (slot: number, value: string) =>
    act(() => {
      const input = field(slot);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const area = () => field(2).closest('details')!;
  const spend = () => area().querySelector('button')!;
  await edit(2, '6');
  expect(area().textContent).toContain('Wolf · 2 · up to 6 HP · 0 → 6/13 HP');
  expect(area().textContent).toContain('9 HP left to assign');
  expect(spend().disabled).toBe(false);
  for (const raw of ['1e', '1e0', '3.5', '-1', '5']) {
    await edit(3, raw);
    const input = field(3);
    expect(input.value).toBe(raw);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const warning = input.getAttribute('aria-describedby')!.split(' ').at(-1)!;
    expect(document.getElementById(warning)?.textContent).toContain('Enter whole HP from 0 to 4.');
    expect(spend().disabled).toBe(true);
    await act(() => spend().click());
    expect(sent).toEqual([]);
  }
  await edit(3, '2');
  expect(field(3).hasAttribute('aria-invalid')).toBe(false);
  expect(area().textContent).toContain('3 → 5/14 HP');
  const current = ui.view.value!;
  await act(() => {
    ui.view.value = { ...current, seq: current.seq + 1, encounter: { ...current.encounter! } };
  });
  expect(field(2).value).toBe('6');
  expect(field(3).value).toBe('2');
  expect(spend().disabled).toBe(false);
  const stale = spend();
  const v = ui.view.value!,
    fight = v.encounter!,
    turn = fight.turn!;
  await act(() => {
    ui.view.value = {
      ...v,
      encounter: {
        ...fight,
        turn: {
          ...turn,
          preserveLife: { ...turn.preserveLife!, targets: [{ targetId: 'c1', limit: 6 }] },
        },
      },
    };
  });
  await act(() => stale.click());
  expect(sent).toEqual([]);
  expect(field(3)).toBeNull();
  expect(field(2).value).toBe('');
  await edit(2, '5');
  await act(() => {
    const now = ui.view.value!,
      fight = now.encounter!,
      turn = fight.turn!;
    ui.view.value = {
      ...now,
      encounter: {
        ...fight,
        turn: {
          ...turn,
          preserveLife: { ...turn.preserveLife!, targets: [{ targetId: 'c1', limit: 4 }] },
        },
      },
    };
  });
  expect(field(2).value).toBe('');
  expect(spend().disabled).toBe(true);
  await edit(2, '3');
  await act(() => spend().click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: {
        turnId: 45,
        characterId: 'c0',
        action: 'preserve-life',
        allocations: [{ targetId: 'c1', amount: 3 }],
      },
    },
  ]);
});

it('keeps Preserve Life allocations local until a valid split is committed', async () => {
  const sent = await mountFight((f) => {
    f.turn!.preserveLife = {
      pool: 15,
      uses: 2,
      targets: [
        { targetId: 'c0', limit: 11 },
        { targetId: 'c1', limit: 6 },
      ],
    };
    f.combatants[1]!.side = 'party';
  });
  const enter = async (name: string, n: number) => {
    const field = root.querySelector<HTMLInputElement>(
      'input[aria-label="Restore HP to ' + name + '"]',
    )!;
    await act(() => {
      field.value = String(n);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  expect(button('Spend 1 use · restore 0 HP').disabled).toBe(true);
  await enter('Hero', 12);
  expect(button('Spend 1 use · restore 12 HP').disabled).toBe(true);
  await enter('Hero', 11);
  await enter('Wolf', 5);
  expect(button('Spend 1 use · restore 16 HP').disabled).toBe(true);
  expect(sent).toHaveLength(0);
  await enter('Hero', 10);
  await act(() => button('Spend 1 use · restore 15 HP').click());
  expect(sent).toMatchObject([
    {
      type: 'CombatAction',
      payload: {
        action: 'preserve-life',
        characterId: 'c0',
        turnId: 45,
        allocations: [
          { targetId: 'c0', amount: 10 },
          { targetId: 'c1', amount: 5 },
        ],
      },
    },
  ]);
});
it.each([
  ['Heal Wolf', 'heal', 'c1'],
  ['Radiant damage to Wolf · 3', 'radiant', 'c2'],
  ['Necrotic damage to Wolf · 3', 'necrotic', 'c2'],
] as const)('asks for Divine Spark via %s', async (label, detail, targetId) => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.side = 'party';
    f.turn!.divineSpark = { count: 1, dc: 13, uses: 1, modifier: 3, healing: ['c1'], foes: ['c2'] };
  });
  expect(root.textContent).toContain('Constitution save DC 13 for half damage');
  await act(() => button(label).click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: { action: 'divine-spark', characterId: 'c0', turnId: 45, detail, targetId },
    },
  ]);
});
it('shares the Versatile grip for exactly one matching attack', async () => {
  const sent = await mountFight((f) => {
    f.attacks[0]!.name = 'Quarterstaff';
    f.attacks[0]!.damage = '1d6 + 1 bludgeoning';
    f.attacks[0]!.twoHandedDamage = '1d8 + 1 bludgeoning';
  });
  const choice = () =>
    root.querySelector<HTMLInputElement>(
      'input[aria-label="Next attack · Two hands with Quarterstaff"]',
    )!;
  expect(choice().checked).toBe(false);
  await act(() => choice().click());
  const change = async (name: string) =>
    act(() =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
        .find((b) => b.textContent?.includes(name))!
        .click(),
    );
  await change('Shortbow');
  await change('Quarterstaff');
  expect(choice().checked).toBe(false);
  await act(() => choice().click());
  await act(() => button('Spellbook').click());
  expect(
    root.querySelector<HTMLInputElement>('input[aria-label="Use two hands with Quarterstaff"]')
      ?.checked,
  ).toBe(true);
  await act(() => button('Spellbook').click());
  const attack = () => button('Attack Wolf in slot 2 with Quarterstaff');
  await act(() => attack().click());
  expect(choice().checked).toBe(false);
  await act(() => attack().click());
  expect(sent).toEqual(
    [true, false].map((use) => ({
      type: 'CombatAttack',
      payload: {
        turnId: 45,
        characterId: 'c0',
        attackId: 'blade',
        targetId: 'c1',
        ...(use ? { twoHanded: true } : {}),
      },
    })),
  );
});
it('requires a choice for Reckless Attack and explains incoming Advantage', async () => {
  const sent = await mountFight((f) => {
    f.turn!.canReckless = true;
    f.attacks[0]!.name = 'Longsword';
  });
  const input = () =>
    root.querySelector<HTMLInputElement>('input[aria-label="Declare Reckless Attack"]')!;
  expect(input().checked).toBe(false);
  expect(root.textContent).toContain('Attacks against you also have Advantage.');
  await act(() => input().click());
  expect(sent).toHaveLength(0);
  await act(() => button('Attack Wolf in slot 2 with Longsword').click());
  expect(sent).toMatchObject([
    { type: 'CombatAttack', payload: { attackId: 'blade', reckless: true } },
  ]);
  expect(input().checked).toBe(false);
});
it.each([
  ['restrained', 'Restrained (Dex save Disadvantage)'],
  ['paralyzed', 'Paralyzed · Automatic Dex save failure'],
  ['prone', 'Already Prone'],
] as const)(
  'previews the Trip die and %s only on the marked target across all controls (#673)',
  async (condition, hint) => {
    const ui = createUiState();
    const sent = await mountFight((f) => {
      f.attacks[1]!.sneak = {
        dice: 3,
        targets: ['c1', 'c2'],
        trip: { dc: 15, targets: ['c2'] },
        poisonDc: 15,
      };
      f.combatants[1]!.conditions = [condition];
      f.combatants[2]!.conditions = [condition];
    }, ui);
    const preview = 'Sneak Attack +2d6 · Trip · ' + hint;
    await act(() => button('Spellbook').click());
    const toggle = (effect: string) =>
      root.querySelector<HTMLInputElement>(
        'input[aria-label="Use Cunning Strike ' + effect + ' with Shortbow"]',
      )!;
    const book = (slot: number) =>
      root.querySelector<HTMLButtonElement>(
        '[aria-label^="Shortbow attack against Wolf · ' + slot + ' ·"]',
      )!;
    expect(book(3).textContent).toContain('Sneak Attack +3d6');
    await act(() => toggle('Trip').click());
    expect(book(3).textContent).toContain(preview);
    expect(book(3).getAttribute('aria-label')).toContain(preview);
    expect(book(2).getAttribute('aria-label')).toContain('Sneak Attack +3d6');
    expect(book(2).textContent).not.toContain(hint);
    await act(() => toggle('Poison').click());
    expect(book(3).getAttribute('aria-label')).toContain('Sneak Attack +2d6 · Poison');
    expect(book(3).textContent).not.toContain(hint);
    await act(() => toggle('Trip').click());
    await act(() => button('Spellbook').click());
    expect(root.querySelectorAll('.combat__sneak')[1]!.textContent).toContain(preview);
    await draft('I shoot wolf.');
    const choices = root.querySelectorAll('[aria-label="Choose attack target"] button');
    expect(choices[0]!.textContent).toContain('Sneak Attack +3d6');
    expect(choices[0]!.textContent).not.toContain(hint);
    expect(choices[1]!.textContent).toContain(preview);
    await draft('I stab wolf 2.');
    expect(root.textContent).toContain('Dagger → Wolf · 2');
    expect(root.textContent).not.toContain('Dagger → Wolf · 2 · Sneak Attack');
    await draft('I shoot wolf 3.');
    expect(root.textContent).toContain('Shortbow → Wolf · 3 · ' + preview);
    const previous = ui.view.value!;
    await act(() => {
      ui.view.value = { ...previous };
    });
    expect(root.textContent).not.toContain(preview);
    expect(root.textContent).toContain('Shortbow → Wolf · 3 · Sneak Attack +3d6');
    expect(sent).toEqual([]);
  },
);

it('keeps hidden target details out of the Trip preview (#673)', async () => {
  await mountFight((f) => {
    f.attacks[1]!.sneak = { dice: 3, targets: ['c2'], trip: { dc: 15, targets: ['c2'] } };
    f.combatants[2]!.conditions = ['hidden', 'paralyzed'];
  });
  await act(() => button('Spellbook').click());
  await act(() =>
    root
      .querySelector<HTMLInputElement>('input[aria-label="Use Cunning Strike Trip with Shortbow"]')!
      .click(),
  );
  expect(root.textContent).not.toContain('Automatic Dex save failure');
  expect(
    root
      .querySelector('[aria-label^="Shortbow attack against Wolf · 3"]')!
      .getAttribute('aria-label'),
  ).not.toContain('Trip');
  await act(() => button('Spellbook').click());
  await draft('I shoot wolf 3.');
  expect(root.textContent).not.toContain('Sneak Attack +2d6');
  expect(root.textContent).not.toContain('Automatic Dex save failure');
});

it.each([true, false])(
  'applies Trip only to the designated Sneak Attack targets for a typed order (eligible %s)',
  async (eligible) => {
    const sent = await mountFight((f) => {
      f.attacks[1]!.sneak = { dice: 3, targets: ['c1', 'c2'], trip: { dc: 15, targets: ['c2'] } };
    });
    await act(() => button('Spellbook').click());
    const choose = (prefix: string) =>
      root.querySelector<HTMLInputElement>(
        'input[aria-label="' + prefix + ' Cunning Strike Trip with Shortbow"]',
      )!;
    expect(choose('Use').checked).toBe(false);
    await act(() => choose('Use').click());
    expect(root.textContent).toContain('Sneak Attack +2d6 · Trip');
    expect(root.textContent).toContain('Sneak Attack +3d6');
    await act(() => button('Spellbook').click());
    expect(choose('Next attack ·').checked).toBe(true);
    await draft('I am shooting the wolf.');
    const list = root.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Choose attack target"] button',
    );
    await act(() => list[eligible ? 1 : 0]!.click());
    expect(sent).toEqual([
      {
        type: 'CombatAttack',
        payload: {
          turnId: 45,
          characterId: 'c0',
          attackId: 'bow',
          targetId: eligible ? 'c2' : 'c1',
          ...(eligible ? { cunningTrip: true } : {}),
        },
      },
    ]);
    expect(choose('Next attack ·').checked).toBe(false);
  },
);

it('shares the Savage Attacker choice, keeps the grip independent and clears both on attack', async () => {
  const sent = await mountFight((f) =>
    Object.assign(f.attacks[0]!, {
      name: 'Longsword',
      savageAttacker: true,
      twoHandedDamage: '1d10 + 3 slashing',
    }),
  );
  const check = (label: string) =>
    root.querySelector<HTMLInputElement>('input[aria-label="' + label + ' with Longsword"]')!;
  expect(check('Next attack · Savage Attacker').checked).toBe(false);
  await act(() => check('Next attack · Two hands').click());
  await act(() => check('Next attack · Savage Attacker').click());
  await act(() => button('Spellbook').click());
  expect(check('Use Savage Attacker').checked).toBe(true);
  expect(check('Use two hands').checked).toBe(true);
  await act(() => button('Spellbook').click());
  await act(() => button('Attack Wolf in slot 2 with Longsword').click());
  expect(sent).toMatchObject([
    { type: 'CombatAttack', payload: { attackId: 'blade', savageAttacker: true, twoHanded: true } },
  ]);
  expect(check('Next attack · Savage Attacker').checked).toBe(false);
  expect(check('Next attack · Two hands').checked).toBe(false);
});
it('requires two hands with a Versatile weapon before enabling Great Weapon Fighting (#382)', async () => {
  const sent = await mountFight((f) =>
    Object.assign(f.attacks[0]!, {
      name: 'Longsword',
      greatWeaponFighting: true,
      twoHandedDamage: '1d10 + 3 slashing',
    }),
  );
  const check = (label: string) =>
    root.querySelector<HTMLInputElement>('input[aria-label="' + label + ' with Longsword"]')!;
  const style = () => check('Next attack · Great Weapon Fighting');
  const toggleGrip = () => act(() => check('Next attack · Two hands').click());
  expect(style().disabled).toBe(true);
  await toggleGrip();
  await act(() => style().click());
  await toggleGrip();
  expect(style().checked).toBe(false);
  await toggleGrip();
  await act(() => button('Spellbook').click());
  await act(() => check('Use Great Weapon Fighting').click());
  await act(() => button('Spellbook').click());
  expect(style().checked).toBe(true);
  await act(() => button('Attack Wolf in slot 2 with Longsword').click());
  expect(sent).toMatchObject([
    {
      type: 'CombatAttack',
      payload: { attackId: 'blade', greatWeaponFighting: true, twoHanded: true },
    },
  ]);
  expect(style().checked).toBe(false);
});
it('shows exactly how Great Weapon Fighting changed the chosen faces', () => {
  const text = combatLogText(
    {
      kind: 'damage',
      attackerId: 'ally',
      targetId: 'foe',
      damageType: 'slashing',
      amount: 13,
      critical: false,
      down: false,
      dice: {
        method: 'manual',
        initiatedBy: 'player',
        rawDice: [6, 1, 4, 4].map((value) => ({ sides: 6 as const, value })),
        kept: [6, 1],
        modifierTotal: 4,
        total: 13,
        savageSetSize: 2,
        greatWeaponFighting: true,
      },
    },
    () => 'Foe',
  );
  expect(text).toContain('6 + 1→3 + 4 = 13 (Savage Attacker · 6 + 1 or 4 + 4)');
});
it('quotes both defensive actions and handles blindness on a turn with no movement left (#806)', async () => {
  const sent = await mountFight((fight) => {
    Object.assign(fight.turn!, { speedFeet: 30, movementLeftFeet: 0, cunningAction: true });
    fight.combatants[0]!.conditions = ['blinded', 'dodge'];
  });
  const dodge = button('Dodge');
  expect(dodge.disabled).toBe(false);
  expect(dodge.title).toContain('Already dodging. No extra benefit.');
  expect(dodge.title).toContain('Blinded. No Dodge penalty on incoming attacks.');
  expect(dodge.title).toContain('Advantage on Dexterity saves');
  expect(dodge.title).not.toContain('Attackers you can see');
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  await draft('I Dodge.');
  expect(summary()).toBe('Action · ' + dodge.title);
  await draft('I use my bonus action to Dodge.');
  expect(summary()).toContain('Dodge takes an action.');
  expect(button('Act').disabled).toBe(true);
  const disengage = button('Bonus Disengage');
  expect(disengage.title).toContain(
    'Bonus Action · Your movement provokes no Opportunity Attacks this turn',
  );
  expect(disengage.title).toContain('0 ft left. This adds no movement.');
  await draft('I use my Bonus Action to Disengage.');
  expect(summary()).toBe('Action · ' + disengage.title);
  expect(sent).toEqual([]);
  await act(() => button('Act').click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { turnId: 45, action: 'disengage', bonus: true } },
  ]);
});

it('preserves Disengage at zero Speed and never assigns a familiar order to the actor (#806)', async () => {
  const sent = await mountFight((fight) => {
    Object.assign(fight.turn!, { speedFeet: 0, movementLeftFeet: 0 });
    fight.combatants[1]!.conditions = ['blinded', 'dodge'];
  });
  await draft('I take the Dodge action.');
  expect(button('Dodge').disabled).toBe(true);
  expect(button('Act').disabled).toBe(true);
  expect(root.querySelector('.play__intent summary')?.textContent).toContain(
    'Dodge gives no benefit at zero Speed.',
  );
  for (const text of [
    'I use Dodge through my owl.',
    'I use Disengage via my familiar.',
    'Do I Dodge?',
    'I Disengage if the wolf attacks.',
  ]) {
    await draft(text);
    expect(root.querySelector('.play__intent summary')?.textContent ?? '').not.toMatch(
      /Dodge gives no benefit|Disengage · Action/,
    );
  }
  await draft('I disengage.');
  expect(button('Disengage').disabled).toBe(false);
  expect(button('Act').disabled).toBe(false);
  expect(sent).toEqual([]);
  await act(() => button('Act').click());
  expect(sent).toMatchObject([
    { type: 'CombatAction', payload: { turnId: 45, action: 'disengage', bonus: false } },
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

it('shows the exact Sneak Attack dice on a legal foe and sends the same weapon by declaration', async () => {
  const sent = await mountFight((f) => {
    f.attacks[0]!.sneak = { dice: 2, targets: ['c1'] };
    f.turn!.canAim = true;
  });
  expect(root.querySelector('.combat__sneak')?.textContent).toContain('Sneak Attack +2d6');
  await draft('Aldric, I sneak attack the nearest wolf with my dagger.');
  await act(() => button('Attack').click());
  expect(sent).toMatchObject([
    { type: 'CombatAttack', payload: { attackId: 'blade', targetId: 'c1', sneak: true } },
  ]);
  await draft('Can I Sneak Attack the wolf?');
  expect(sent).toHaveLength(1);
});
it('prices Steady Aim and refreshes visible Sneak Attack slots with the chosen weapon (#778)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.canAim = true;
    f.attacks[0]!.afterAim = ['c1'];
    f.attacks[1]!.afterAim = ['c2'];
  }, ui);
  const base = ui.view.value!;
  const fight = base.encounter!;
  const cost = 'Bonus Action · Speed 0 · Advantage on the next attack this turn unless canceled';
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  const preview = () => button('Steady Aim').parentElement?.querySelector('p')?.textContent;
  expect(preview()).toBe(cost + ' · Dagger · Sneak Attack against Wolf · 2');
  await draft('I take Steady Aim.');
  expect(summary()).toBe('Action · Steady Aim · ' + preview());
  const bow = [...root.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find((el) =>
    el.textContent?.includes('Shortbow'),
  )!;
  await act(() => bow.click());
  expect(preview()).toBe(cost + ' · Shortbow · Sneak Attack against Wolf · 3');
  expect(summary()).toBe('Action · Steady Aim · ' + preview());
  expect(root.querySelector('.combat__row button[aria-label^="Attack Wolf"]')).toBeNull();
  expect(sent).toEqual([]);
  await act(() => button('Act').click());
  expect(sent).toEqual([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'aim' } },
  ]);
  await draft('Steady Aim');
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: { ...fight, turn: { ...fight.turn!, canAim: false } },
    };
  });
  expect(summary()).toContain('Steady Aim unavailable');
  expect(button('Act').disabled).toBe(true);
  expect(sent).toHaveLength(1);
  for (const blocked of [
    { ...base, attention: {} as NonNullable<typeof base.attention> },
    { ...base, encounter: { ...fight, roll: {} as NonNullable<typeof fight.roll> } },
    ...[{ bonusUsed: true }, { yours: false }, { paralyzed: true }].map((change) => ({
      ...base,
      encounter: { ...fight, turn: { ...fight.turn!, ...change } },
    })),
  ]) {
    const order = combatOrder('Steady Aim', blocked);
    expect(order?.kind).toBe('combat');
    expect(order?.command).toBeUndefined();
  }
  const spent = combatOrder('Steady Aim', {
    ...base,
    encounter: { ...fight, turn: { ...fight.turn!, actionUsed: true } },
  });
  expect(spent?.label).toContain('Regular action spent');
  expect(spent?.command).toMatchObject({ payload: { action: 'aim' } });
  expect(combatOrder('Steady Aim?', base)).toBeUndefined();
  expect(combatOrder('Steady Aim if I can', base)).toBeUndefined();
  expect(combatOrder('Steady Aim', { ...base, encounter: null })).toBeUndefined();
});

it('omits hidden, missing and out-of-ammunition Sneak Attack suggestions after aiming (#778)', async () => {
  const ui = createUiState();
  await mountFight((f) => {
    f.turn!.canAim = true;
    f.attacks[0]!.afterAim = ['c0', 'c1', 'c2', 'absent'];
    f.combatants[1]!.conditions = ['hidden'];
    f.attacks[1]!.afterAim = ['c2'];
    f.attacks[1]!.ammunition = { type: 'arrow', left: 0 };
  }, ui);
  const view = ui.view.value!;
  const label = combatOrder('Steady Aim', view, 'blade')?.label;
  expect(label).toContain('Dagger · Sneak Attack against Wolf · 3');
  expect(label).not.toMatch(/Hero|Wolf · 2|Creature|absent/);
  expect(combatOrder('Steady Aim', view, 'bow')?.label).not.toContain('Sneak Attack');
});

it('keeps initiative visible but waits for a ruling to finish before allowing Steady Aim', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.canAim = true;
  }, ui);
  const ready = ui.view.value!;
  expect(button('Steady Aim').disabled).toBe(false);
  for (const phase of ['adjudicating', 'presenting'] as const) {
    await act(() => {
      ui.view.value = {
        ...ready,
        attention: { adjudicationId: 7, phase, characterId: phase === 'presenting' ? 'c0' : 'c1' },
      };
    });
    expect(root.querySelector('.combat__who')?.textContent).toBe(
      phase === 'presenting' ? 'GM narrating…' : 'GM deciding…',
    );
    expect(root.querySelectorAll('.combat__row')).toHaveLength(3);
    expect(root.querySelector('.combat')?.textContent).not.toMatch(
      /Steady Aim|Action ready|End turn/,
    );
    expect(root.querySelector('[aria-label^="Attack Wolf"]')).toBeNull();
    await draft('I use Steady Aim.');
    expect(button('Act').disabled).toBe(true);
    await act(() => button('Act').click());
    expect(sent).toEqual([]);
  }
  await act(() => {
    ui.view.value = ready;
  });
  expect(button('Act').disabled).toBe(false);
  await act(() => button('Steady Aim').click());
  expect(sent).toMatchObject([{ type: 'CombatAction', payload: { turnId: 45, action: 'aim' } }]);
});

it('turns only toward a visible initiative row at the current first-person bearing (#612)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  const base = ui.view.value!;
  const view = {
    ...base,
    location: {
      ...base.location,
      map: { rows: ['AAA'], regions: [{ key: 'A', id: 'hall', name: 'Hall' }] },
    },
  } as PlayerView;
  const turns: unknown[][] = [];
  const face = (...args: unknown[]) => {
    turns.push(args);
  };
  const rows = () =>
    root.querySelectorAll<HTMLButtonElement>('.combat__conditions button[aria-label^="Face "]');
  expect(rows()).toHaveLength(0);
  await act(() => {
    ui.view.value = view;
    ui.walkFacing.value = { actor: 'c0', heading: 'north', face };
  });
  expect(rows()).toHaveLength(2);
  const first = button('Face Wolf · 2 · east · To your right');
  await act(() => button('Face Wolf · 3 · east · To your right').click());
  expect(turns).toEqual([[view, 'c0', 'east']]);
  await act(() => {
    ui.walkFacing.value = { actor: 'c0', heading: 'east', face };
  });
  expect(first.textContent).toContain('Ahead');
  const fight = view.encounter!;
  const draw = async (change: Partial<typeof fight>) =>
    act(() => {
      ui.view.value = { ...view, encounter: { ...fight, ...change } };
    });
  await draw({
    combatants: fight.combatants.map((c, i) =>
      i === 1 ? { ...c, conditions: ['hidden'] } : i === 2 ? { ...c, status: 'fled' as const } : c,
    ),
  });
  expect(rows()).toHaveLength(0);
  first.click();
  expect(turns).toHaveLength(1);
  await draw({ turn: { ...fight.turn!, yours: false } });
  expect(rows()).toHaveLength(0);
  await draw({
    roll: {
      kind: 'initiative',
      creatureId: 'c0',
      rollId: 124,
      yours: true,
      deadlineAt: null,
      request: { purpose: 'initiative', terms: [{ sides: 20, count: 1 }], modifiers: [] },
    },
  });
  expect(rows()).toHaveLength(0);
  await act(() => {
    ui.view.value = {
      ...view,
      location: { ...view.location, map: { ...view.location.map, rows: ['AAB'] } },
      creatures: view.creatures.filter((c) => c.entityId !== 'c1'),
    };
  });
  expect(rows()).toHaveLength(0);
  await act(() => {
    ui.view.value = view;
    ui.walkFacing.value = { actor: 'c1', heading: 'east', face };
  });
  expect(rows()).toHaveLength(0);
  await act(() => {
    ui.walkFacing.value = undefined;
  });
  expect(rows()).toHaveLength(0);
  expect(sent).toEqual([]);
});

it('compares large foes by the nearest occupied square without bypassing walls (#592)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.hasAttackAlly = true;
  }, ui);
  const set = async (distance: number, blocked = false) => {
    await act(() => {
      const v = ui.view.value!;
      const fight = v.encounter!;
      ui.view.value = {
        ...v,
        creatures: v.creatures.map((c) =>
          c.entityId === 'c1'
            ? {
                ...c,
                size: 'large' as const,
                position: { x: 600 * (1 + distance / 5), y: 0, z: 600 },
              }
            : c,
        ),
        encounter: {
          ...fight,
          turn: { ...fight.turn!, blockedAdjacentTargets: blocked ? ['c1'] : undefined },
          combatants: fight.combatants.map((c) =>
            c.creatureId === 'c1' ? { ...c, footprintDistanceFeet: distance } : c,
          ),
        },
      };
    });
  };
  const order = (text: string) => combatOrder(text, ui.view.value!);
  const firstPunch = () =>
    [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Punch')!;
  await set(15);
  expect(firstPunch().disabled).toBe(true);
  expect(order('I shoot the nearest wolf')?.command?.payload).toMatchObject({ targetId: 'c2' });
  expect(order('I grapple the wolf 2')?.label).toContain('15 ft away');
  await set(10);
  expect(order('I shoot the nearest wolf')?.choices?.map((c) => c.slot)).toEqual([2, 3]);
  await set(5, true);
  expect(firstPunch().disabled).toBe(true);
  expect(order('I punch the nearest wolf')?.label).toContain('No clear path');
  expect(order('I trip the nearest wolf')?.command).toBeUndefined();
  await set(5);
  expect(firstPunch().disabled).toBe(false);
  expect(order('I punch the nearest wolf')?.command?.payload).toMatchObject({ targetId: 'c1' });
  expect(order('I trip the nearest wolf')?.command?.payload).toMatchObject({ targetId: 'c1' });
  expect(sent).toEqual([]);
});

it('shows a blocked close target on Help and unarmed actions and stops typed orders', async () => {
  const sent = await mountFight((f) => {
    f.turn!.hasAttackAlly = true;
    f.turn!.blockedAdjacentTargets = ['c1'];
  });
  const help = [...root.querySelectorAll('button')].find(
    (b) => b.textContent === 'Wolf · 2 · Blocked',
  );
  expect(help?.disabled).toBe(true);
  const punch = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Punch');
  expect(punch?.disabled).toBe(true);
  for (const command of ['I grapple the wolf 2', 'I distract the wolf 2']) {
    await draft(command);
    expect(root.textContent).toContain('No clear path within reach.');
  }
  expect(sent).toEqual([]);
});

it('keeps the knockout available when only the longer weapon can reach', async () => {
  const sent = await mountFight((f) => {
    f.turn!.blockedAdjacentTargets = ['c1'];
    f.attacks[0]!.name = 'Glaive';
    f.attacks[0]!.reachFeet = 10;
  });
  const buttons = [...root.querySelectorAll('button')];
  const strike = buttons.find((b) => b.textContent === 'Punch')!;
  const knockout = buttons.find((b) => b.textContent === 'Knock out · Glaive')!;
  expect(strike.disabled).toBe(true);
  expect(knockout.closest('fieldset')?.disabled).toBe(false);
  expect(knockout.disabled).toBe(false);
  await act(() => knockout.click());
  expect(sent).toMatchObject([
    { type: 'CombatAttack', payload: { targetId: 'c1', attackId: 'blade', nonlethal: true } },
  ]);
});

it('routes aiming, unarmed actions and commands by name without guessing a target', async () => {
  const sent = await mountFight((f) => {
    f.turn!.canAim = true;
    f.spells!.push({
      ...f.spells![0]!,
      id: 'command',
      name: 'Command',
      kind: 'command',
      level: 1,
      slots: [1],
      limit: 1,
    });
  });
  await draft('I use Steady Aim.');
  await act(() => button('Act').click());
  await draft('I grapple the wolf 2');
  await act(() => button('Act').click());
  await draft('I cast Command Halt on slot 3');
  expect(root.textContent).toContain('Command · Halt · Level 1 → Wolf · 3');
  await act(() => button('Cast').click());
  expect(sent).toMatchObject([
    { payload: { action: 'aim' } },
    { payload: { action: 'grapple', targetId: 'c1' } },
    { payload: { spellId: 'command', detail: 'halt', targetId: 'c2' } },
  ]);
});
function addTeleport(f: NonNullable<PlayerView['encounter']>) {
  f.spells!.push({
    ...f.spells![0]!,
    id: 'misty-step',
    name: 'Misty Step',
    kind: 'teleport',
    bonus: true,
    level: 2,
    slots: [2, 3],
    destinations: [
      { col: -2, row: 1, feet: 10 },
      { col: 1, row: -5, feet: 25 },
    ],
  });
}

it('faces a signed landing in first person without spending the teleport (#617)', async () => {
  const ui = createUiState();
  const sent = await mountFight(addTeleport, ui);
  const turns: string[] = [];
  const face = (view: PlayerView, actor: string, heading: string) => {
    expect(view).toBe(ui.view.value);
    expect(actor).toBe('c0');
    turns.push(heading);
  };
  await act(() => button('Spellbook').click());
  await act(() => button('Misty Step').click());
  const select = root.querySelector<HTMLSelectElement>(
    'select[aria-label="Misty Step destination"]',
  )!;
  const pick = (key: string) =>
    act(() => {
      select.value = key;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  await pick('-2,1');
  expect(root.textContent).not.toContain('Face preview');
  await act(() => {
    ui.walkFacing.value = { actor: 'c0', heading: 'north', face };
  });
  await act(() => button('Face preview · southwest · Behind to your left').click());
  expect(turns).toEqual(['southwest']);
  expect(select.value).toBe('-2,1');
  await act(() => {
    ui.walkFacing.value = { actor: 'c0', heading: 'southwest', face };
  });
  expect(root.textContent).toContain('Face preview · southwest · Ahead');
  await pick('1,-5');
  const past = button('Face preview · north · Behind to your right');
  await pick('');
  past.click();
  expect(turns).toEqual(['southwest']);
  expect(button('Teleport').disabled).toBe(true);
  await pick('-2,1');
  await act(() => {
    ui.walkFacing.value = { actor: 'c1', heading: 'north', face };
  });
  expect(root.textContent).not.toContain('Face preview');
  expect(sent).toEqual([]);
});

it('faces projected spell directions and sphere centers while preserving the ally warning (#617)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    const base = { ...f.spells![0]!, level: 3, slots: [3] };
    const targets = ['c1', 'c0'];
    f.spells!.push(
      {
        ...base,
        id: 'lightning-bolt',
        name: 'Lightning Bolt',
        kind: 'line',
        areas: [{ direction: 'northeast', targets }],
      },
      {
        ...base,
        id: 'fireball',
        name: 'Fireball',
        kind: 'sphere',
        areas: [
          { direction: 'at -3, 2', targets },
          { direction: 'at 0, 0', targets },
        ],
      },
    );
  }, ui);
  const turns: string[] = [];
  const face = (_v: PlayerView, _a: string, h: string) => {
    turns.push(h);
  };
  await act(() => {
    ui.walkFacing.value = { actor: 'c0', heading: 'north', face };
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Lightning Bolt').click());
  await act(() => button('northeast · Wolf · 2, Ally · Hero · 1').click());
  await act(() => button('Face preview · northeast · Ahead to your right').click());
  expect(button('Cast Lightning Bolt northeast').disabled).toBe(false);
  expect(root.textContent).toContain('Allies in blast');
  await act(() => button('Lightning Bolt').click());
  await act(() => button('Fireball').click());
  await act(() => button('at 0, 0 · Wolf · 2, Ally · Hero · 1').click());
  expect(root.textContent).not.toContain('Face preview');
  await act(() => button('at -3, 2 · Wolf · 2, Ally · Hero · 1').click());
  const old = button('Face preview · southwest · Behind to your left');
  await act(() => old.click());
  expect(turns).toEqual(['northeast', 'southwest']);
  expect(root.textContent).toContain('Allies in blast');
  await act(() => {
    ui.view.value = { ...ui.view.value! };
  });
  old.click();
  expect(root.textContent).not.toContain('Face preview');
  expect(turns).toEqual(['northeast', 'southwest']);
  expect(sent).toEqual([]);
});

it('marks only the current projected landing and forgets it on a new view', async () => {
  const ui = createUiState();
  await mountFight(addTeleport, ui);
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui, submit: (c) => sent.push(c) });
  const view = ui.view.value!,
    spell = view.encounter!.spells!.at(-1)!;
  combat.previewArea(spell, { col: 1, row: -5 });
  expect(combat.areaPreview.value).toMatchObject({
    cells: [{ col: 1, row: -5 }],
    targets: [],
    allies: [],
    landing: { feet: 25 },
  });
  combat.previewArea(spell, { col: 1, row: 5 });
  expect(combat.areaPreview.value).toBeUndefined();
  combat.previewArea(spell, { col: -2, row: 1 });
  await act(() => {
    ui.view.value = { ...view };
  });
  expect(combat.areaPreview.value).toBeUndefined();
  expect(sent).toEqual([]);
});

it('previews Misty Step on signed squares before committing the same spell as chat', async () => {
  const ui = createUiState();
  const sent = await mountFight(addTeleport, ui);
  const base = ui.view.value!;
  await act(() => {
    ui.view.value = {
      ...base,
      location: {
        ...base.location,
        map: {
          minCol: -2,
          width: 4,
          height: 2,
          rows: ['AAAA', 'AAAA'],
          regions: [{ key: 'A', id: 'hall', name: 'Hall' }],
          walls: [],
          difficultTerrain: [[-2, 1]],
        },
      },
    };
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Misty Step').click());
  const options = root.querySelectorAll('select[aria-label="Misty Step destination"] option');
  const southwest = '-2, 1 · 10 ft · southwest · Difficult terrain';
  expect(Array.from(options, (o) => o.textContent)).toEqual([
    'Pick a square',
    southwest,
    '1, -5 · 25 ft · north',
  ]);
  const choose = async (value: string) =>
    act(() => {
      const field = root.querySelector<HTMLSelectElement>(
        'select[aria-label="Misty Step destination"]',
      )!;
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
  expect(button('Teleport').disabled).toBe(true);
  await choose('1,-5');
  expect(root.textContent).toContain('Misty Step landing · 1, -5 · 25 ft · north · Level 2');
  await act(() => button('Misty Step').click());
  await act(() => button('Misty Step').click());
  expect(button('Teleport').disabled).toBe(true);
  await choose('-2,1');
  const preview = 'Misty Step landing · ' + southwest + ' · Level 2';
  expect(root.textContent).toContain(preview);
  expect(sent).toEqual([]);
  await act(() => button('Teleport').click());
  await draft('I cast Misty Step to -2, 1.');
  expect(root.textContent).toContain('Action · ' + preview);
  await act(() => button('Cast').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    payload: { action: 'cast', spellId: 'misty-step', level: 2, destination: { col: -2, row: 1 } },
  });
  const order = (line: string) => combatOrder(line, ui.view.value!);
  expect(order('Use Misty Step to square 1,-5 at level 3')).toMatchObject({
    label: 'Misty Step landing · 1, -5 · 25 ft · north · Level 3',
    command: { payload: { level: 3, destination: { col: 1, row: -5 } } },
  });
  expect(order('Cast Misty Step to 1, 5')?.command).toBeUndefined();
  expect(order('Cast Misty Step to -2, 1 at level 4')?.command).toBeUndefined();
});

it('keeps unavailable bearings and blocked Misty Step orders distinct (#698)', async () => {
  const ui = createUiState();
  await mountFight(addTeleport, ui);
  const view = ui.view.value!;
  const fight = view.encounter!;
  const line = 'Cast Misty Step to -2,1';
  expect(combatOrder(line, { ...view, creatures: [] })?.label).toBe(
    'Misty Step landing · -2, 1 · 10 ft · Level 2',
  );
  expect(
    combatOrder(line, { ...view, encounter: { ...fight, turn: { ...fight.turn!, yours: false } } }),
  ).toEqual({ kind: 'combat', label: 'Wait for your turn.' });
  expect(
    combatOrder(line, {
      ...view,
      encounter: {
        ...fight,
        roll: {
          kind: 'initiative',
          creatureId: 'c0',
          rollId: 124,
          yours: true,
          deadlineAt: null,
          request: { purpose: 'initiative', terms: [{ sides: 20, count: 1 }], modifiers: [] },
        },
      },
    }),
  ).toEqual({ kind: 'combat', label: 'Finish the pending roll first.' });
});
it('drops a preview when the projected turn or board changes without sending a command', async () => {
  const ui = createUiState();
  await mountFight((f) => {
    f.spells![0]!.areas = [{ direction: 'north', targets: ['c0'], cells: [{ col: 0, row: 1 }] }];
  }, ui);
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui, submit: (c) => sent.push(c) });
  const view = ui.view.value!;
  const spell = view.encounter!.spells![0]!;
  combat.previewArea(spell, 'north');
  expect(combat.areaPreview.value).toMatchObject({ cells: [{ col: 0, row: 1 }], allies: ['c0'] });
  await act(() => {
    ui.view.value = { ...view, seq: view.seq + 1 };
  });
  expect(combat.areaPreview.value).toBeUndefined();
  combat.previewArea(spell, 'north');
  expect(combat.areaPreview.value?.direction).toBe('north');
  await act(() => {
    ui.view.value = { ...view, location: { ...view.location, id: 'elsewhere' }, encounter: null };
  });
  expect(combat.areaPreview.value).toBeUndefined();
  expect(sent).toEqual([]);
});

it('keeps blocked area orders and missing initiative labels safe (#711)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'burning-hands',
      name: 'Burning Hands',
      kind: 'cone',
      level: 1,
      slots: [1, 2],
      areas: [{ direction: 'east', targets: ['c1', 'c2'] }],
    });
  }, ui);
  const view = ui.view.value!;
  const fight = view.encounter!;
  const line = 'Cast Burning Hands east at level 2';
  expect(combatOrder(line, view)).toMatchObject({
    label: 'Burning Hands east · Level 2 → Wolf · 2, Wolf · 3',
    command: { payload: { level: 2, detail: 'east' } },
  });
  expect(combatOrder(line, { ...view, creatures: view.creatures.slice(0, 2) })?.label).toBe(
    'Burning Hands east · Level 2 → Wolf · 2, Creature',
  );
  expect(combatOrder(line, { ...view, encounter: { ...fight, combatants: [] } })?.label).toBe(
    'Burning Hands east · Level 2 → Creature, Creature',
  );
  expect(
    combatOrder(line, { ...view, encounter: { ...fight, turn: { ...fight.turn!, yours: false } } }),
  ).toEqual({ kind: 'combat', label: 'Wait for your turn.' });
  expect(
    combatOrder(line, {
      ...view,
      encounter: {
        ...fight,
        roll: {
          kind: 'initiative',
          creatureId: 'c0',
          rollId: 124,
          yours: true,
          deadlineAt: null,
          request: { purpose: 'initiative', terms: [{ sides: 20, count: 1 }], modifiers: [] },
        },
      },
    }),
  ).toEqual({ kind: 'combat', label: 'Finish the pending roll first.' });
  expect(sent).toEqual([]);
});

it('shows forced Dexterity failures and restrained saves before an area cast (#643)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[0]!.conditions = ['restrained', 'bless', 'bless'];
    f.combatants[1]!.conditions = ['paralyzed', 'restrained', 'bane'];
    f.combatants[2]!.side = 'party';
    f.combatants[2]!.status = 'down';
    f.combatants[2]!.conditions = ['bless'];
    for (const [id, name, level] of [
      ['shatter', 'Shatter', 2],
      ['fireball', 'Fireball', 3],
    ] as const)
      f.spells!.push({
        ...f.spells![0]!,
        id,
        name,
        kind: 'sphere',
        level,
        slots: [level],
        areas: [
          {
            direction: 'at 2, 1',
            targets: ['c0', 'c1', 'c2'],
            cells: [{ col: 2, row: 1 }],
            halfCoverTargets: ['c0', 'c1'],
            threeQuartersCoverTargets: ['c2'],
          },
        ],
      });
  });
  const first =
    ' · Half Cover (+2 Dex save) · Restrained (Dex save Disadvantage) · Bless (+1d4 to save)';
  const second = ' · Paralyzed · Automatic Dex save failure';
  const third = ' · Unconscious · Automatic Dex save failure';
  await act(() => button('Spellbook').click());
  await act(() => button('Fireball').click());
  await act(() =>
    button(
      'at 2, 1 · Ally · Hero · 1' + first + ', Wolf · 2' + second + ', Ally · Wolf · 3' + third,
    ).click(),
  );
  expect(root.textContent).toContain('Allies in blast');
  await act(() => button('Spellbook').click());
  await draft('I cast Fireball at 2, 1.');
  expect(root.textContent).toContain(
    'Ally · Hero · 1' + first + ', Wolf · 2' + second + ', Ally · Wolf · 3' + third,
  );
  expect(root.textContent).toContain('Allies in blast');
  await draft('I cast Shatter at 2, 1.');
  expect(root.textContent).toContain(
    'Shatter at 2, 1 · Level 2 → Ally · Hero · 1 · Bless (+1d4 to save), Wolf · 2 · Bane (−1d4 to save), Ally · Wolf · 3 · Bless (+1d4 to save) · Allies in blast · Ally · Hero · 1 (caster), Ally · Wolf · 3',
  );
  expect(root.textContent).not.toContain('Automatic Dex save failure');
  expect(root.textContent).not.toContain('Dex save Disadvantage');
  expect(sent).toEqual([]);
});

it('does not describe a hidden target’s save conditions in a cone (#643)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['hidden', 'paralyzed', 'restrained', 'bless', 'bane'];
    f.spells!.push({
      ...f.spells![1]!,
      id: 'thunderwave',
      name: 'Thunderwave',
      kind: 'cube',
      areas: [{ direction: 'east', targets: ['c1'] }],
    });
    f.spells!.push({
      ...f.spells![0]!,
      id: 'burning-hands',
      name: 'Burning Hands',
      kind: 'cone',
      level: 1,
      slots: [1],
      areas: [{ direction: 'east', targets: ['c1'] }],
    });
  });
  await draft('I cast Burning Hands east.');
  expect(root.textContent).toContain('Burning Hands east · Level 1 → Wolf · 2');
  expect(root.textContent).not.toContain('Automatic Dex save failure');
  expect(root.textContent).not.toContain('Dex save Disadvantage');
  expect(root.textContent).not.toContain('1d4 to save');
  await draft('I cast Thunderwave east.');
  expect(root.textContent).toContain('Thunderwave east · Level 1 → Wolf · 2');
  expect(root.textContent).not.toContain('1d4 to save');
  expect(sent).toEqual([]);
});

it('distinguishes a fire cone from a cube and warns about allies and cover before casting (#372)', async () => {
  const sent = await mountFight((f) => {
    for (const [id, name, kind] of [
      ['thunderwave', 'Thunderwave', 'cube'],
      ['burning-hands', 'Burning Hands', 'cone'],
    ] as const)
      f.spells!.push({
        ...f.spells![0]!,
        id,
        name,
        kind,
        level: 1,
        slots: [1],
        areas: [
          {
            direction: 'east',
            targets: ['c1', 'c0'],
            cells: [{ col: 2, row: 1 }],
            ...(kind === 'cone' ? { halfCoverTargets: ['c1'] } : {}),
          },
        ],
      });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Burning Hands').click());
  await act(() => button('east · Wolf · 2 · Half Cover (+2 Dex save), Ally · Hero · 1').click());
  expect(root.textContent).toContain('Allies in blast');
  expect(sent).toEqual([]);
  await act(() => button('Cast Burning Hands east').click());
  await draft('I cast Burning Hands east at level 1.');
  expect(root.textContent).toContain('Half Cover (+2 Dex save)');
  await act(() => button('Cast').click());
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    payload: { spellId: 'burning-hands', detail: 'east', level: 1 },
  });
});
it('sends the same diagonal Lightning Bolt from the Spellbook and typed command (#390)', async () => {
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'lightning-bolt',
      name: 'Lightning Bolt',
      level: 3,
      slots: [3],
      kind: 'line',
      areas: [
        {
          direction: 'northeast',
          targets: ['c1', 'c0'],
          halfCoverTargets: ['c1'],
          cells: Array.from({ length: 20 }, (_, i) => ({ col: i + 1, row: 20 - i })),
        },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Lightning Bolt').click());
  await act(() =>
    button('northeast · Wolf · 2 · Half Cover (+2 Dex save), Ally · Hero · 1').click(),
  );
  expect(root.textContent).toContain('20 squares');
  expect(root.textContent).toContain('Allies in blast');
  expect(sent).toEqual([]);
  await act(() => button('Cast Lightning Bolt northeast').click());
  await draft('I cast Lightning Bolt northeast at level 3.');
  await act(() => button('Cast').click());
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    payload: { spellId: 'lightning-bolt', detail: 'northeast', level: 3 },
  });
});
it('labels Shatter separately from Fireball and confirms the same upcast from the typed center (#490)', async () => {
  const sent = await mountFight((f) => {
    const base = {
      ...f.spells![0]!,
      kind: 'sphere' as const,
      slots: [3],
      areas: [
        {
          direction: 'at -3, 2',
          targets: ['c1', 'c0'],
          cells: [
            { col: -3, row: 2 },
            { col: -2, row: 2 },
          ],
        },
      ],
    };
    f.spells!.push(
      { ...base, id: 'fireball', name: 'Fireball', level: 3 },
      { ...base, id: 'shatter', name: 'Shatter', level: 2 },
    );
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Shatter').click());
  expect(root.textContent).toContain('preview Shatter');
  expect(root.textContent).toContain('Only creatures take damage');
  await act(() => button('at -3, 2 · Wolf · 2, Ally · Hero · 1').click());
  expect(root.textContent).toContain('Allies in blast');
  expect(sent).toEqual([]);
  await act(() => button('Cast Shatter at -3, 2').click());
  await draft('I cast Shatter at -3, 2 at level 3.');
  expect(root.textContent).toContain('Shatter at -3, 2 · Level 3 → Wolf · 2, Ally · Hero · 1');
  await act(() => button('Cast').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({ payload: { spellId: 'shatter', detail: 'at -3, 2', level: 3 } });
});
it('previews the most foes without a party target and respects ties and cancellation (#589)', async () => {
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'burning-hands',
      name: 'Burning Hands',
      kind: 'cone',
      level: 1,
      slots: [1],
      areas: [
        { direction: 'north', targets: ['c0', 'c1', 'c2'] },
        { direction: 'east', targets: ['c1'] },
        { direction: 'south', targets: ['c1', 'c2'], halfCoverTargets: ['c1'] },
        { direction: 'west', targets: ['c2', 'c1'] },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Burning Hands').click());
  const shortcut = () => button('Preview foes only · 2 foes · south');
  await act(() => shortcut().click());
  expect(shortcut().getAttribute('aria-pressed')).toBe('true');
  expect(root.textContent).toContain('Half Cover (+2 Dex save)');
  expect(root.textContent).toContain('Cast Burning Hands south');
  await act(() => shortcut().click());
  expect(root.textContent).not.toContain('Cast Burning Hands south');
  expect(sent).toEqual([]);
  await act(() => shortcut().click());
  await act(() => button('Cast Burning Hands south').click());
  await draft('I cast Burning Hands south.');
  expect(root.textContent).not.toContain('Allies in blast');
  await act(() => button('Cast').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
});

it('flags the other party member on a typed blast without preventing the cast (#589)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.side = 'party';
    f.spells!.push({
      ...f.spells![0]!,
      id: 'thunderwave',
      name: 'Thunderwave',
      kind: 'cube',
      level: 1,
      slots: [1],
      areas: [
        { direction: 'east', targets: ['c1', 'c2'] },
        { direction: 'west', targets: [] },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Thunderwave').click());
  expect(root.textContent).not.toContain('Preview foes only');
  await act(() => button('Spellbook').click());
  await draft('I cast Thunderwave east.');
  expect(root.textContent).toContain('Allies in blast · Ally · Wolf · 2');
  expect(root.textContent).not.toContain('(caster)');
  expect(sent).toEqual([]);
  await act(() => button('Cast').click());
  expect(sent).toMatchObject([{ payload: { spellId: 'thunderwave', detail: 'east' } }]);
});

it('shows the party at risk and confirms a Fireball center by button or typed command (#396)', async () => {
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'fireball',
      name: 'Fireball',
      level: 3,
      slots: [3],
      kind: 'sphere',
      areas: [
        {
          direction: 'at -3, 2',
          targets: ['c1', 'c0'],
          halfCoverTargets: ['c0'],
          cells: [
            { col: -3, row: 2 },
            { col: -2, row: 2 },
          ],
        },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Fireball').click());
  expect(root.textContent).toContain('The caster can be caught');
  await act(() =>
    button('at -3, 2 · Wolf · 2, Ally · Hero · 1 · Half Cover (+2 Dex save)').click(),
  );
  expect(root.textContent).toContain('2 squares');
  expect(root.textContent).toContain('Allies in blast');
  expect(sent).toEqual([]);
  await act(() => button('Cast Fireball at -3, 2').click());
  await draft('I cast Fireball at -3, 2 at level 3.');
  expect(root.textContent).toContain('Allies in blast · Ally · Hero · 1 (caster)');
  expect(root.textContent).toContain('Half Cover (+2 Dex save)');
  await act(() => button('Cast').click());
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({ payload: { spellId: 'fireball', detail: 'at -3, 2', level: 3 } });
});
it('previews a cube before casting, including allies, and supports the same direction in chat', async () => {
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'thunderwave',
      name: 'Thunderwave',
      level: 1,
      slots: [1],
      kind: 'cube',
      areas: [
        {
          direction: 'east',
          targets: ['c1', 'c0'],
          cells: [
            { col: 0, row: 1 },
            { col: 1, row: 1 },
          ],
        },
        { direction: 'west', targets: [], cells: [] },
      ],
    });
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Thunderwave').click());
  expect(sent).toEqual([]);
  const east = button('east · Wolf · 2, Ally · Hero · 1');
  await act(() => east.click());
  expect(east.getAttribute('aria-pressed')).toBe('true');
  expect(root.textContent).toContain('2 squares');
  expect(root.textContent).toContain('Allies in blast');
  await act(() => button('west · Empty').click());
  expect(button('Cast Thunderwave west').disabled).toBe(true);
  expect(root.textContent).not.toContain('Allies in blast');
  await act(() => east.click());
  expect(sent).toEqual([]);
  await act(() => button('Cast Thunderwave east').click());
  await draft('I cast Thunderwave east.');
  await act(() => button('Cast').click());
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({ payload: { detail: 'east', spellId: 'thunderwave' } });
});
it('shows the additional Aid HP and refuses equal or stronger bonuses by slot (#599)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.combatants[1]!.side = 'party';
    f.spells!.push({
      ...f.spells![2]!,
      id: 'aid',
      name: 'Aid',
      kind: 'party',
      level: 2,
      slots: [2, 3],
      rangeFeet: 30,
      healing: false,
      bonus: false,
      limit: 3,
      targets: ['c0', 'c1'],
    });
  }, ui);
  const applyBonus = async (amount: number) =>
    act(() => {
      const view = ui.view.value!;
      ui.view.value = {
        ...view,
        creatures: view.creatures.map((c) =>
          c.entityId === 'c0' ? { ...c, hitPointBonus: amount } : c,
        ),
      };
    });
  await applyBonus(5);
  await draft('I cast Aid on ally');
  expect(button('Hero · 1 · 0 ft · Aid already active').disabled).toBe(true);
  expect(button('Aid already active').disabled).toBe(true);
  await draft('');
  const order = (s: string) => combatOrder('I cast Aid on ' + s, ui.view.value!);
  for (const target of ['myself', 'slot 2 and slot 1 at level 2']) {
    expect(order(target)?.command).toBeUndefined();
    expect(order(target)?.label).toContain('Equal or stronger Aid');
  }
  const both = order('slot 1 and slot 2 at level 3')!;
  expect(both.label).toContain('Hero · 1 · +5 current and maximum HP');
  expect(both.label).toContain('Wolf · 2 · +10 current and maximum HP');
  expect(both.command).toMatchObject({ payload: { level: 3, targets: ['c0', 'c1'] } });
  await act(() => button('Spellbook').click());
  await act(() => button('Aid').click());
  expect(button('Select Aid on Hero · 1 · Aid already +5 HP').disabled).toBe(true);
  await act(() => button('Select Aid on Wolf · 2 · 5 ft · +5 current and maximum HP').click());
  const slot = root.querySelector<HTMLSelectElement>('[aria-label="Aid slot"]')!;
  await act(() => {
    slot.value = '3';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(button('Cast Aid').disabled).toBe(true);
  await act(() => button('Select Aid on Hero · 1 · +5 current and maximum HP').click());
  await act(() => button('Select Aid on Wolf · 2 · 5 ft · +10 current and maximum HP').click());
  expect(root.textContent).toContain(both.label);
  expect(button('Cast Aid').disabled).toBe(false);
  await applyBonus(10);
  expect(button('Cast Aid').disabled).toBe(true);
  expect(order('myself at level 2')?.command).toBeUndefined();
  expect(sent).toEqual([]);
});

it.each(['click', 'type'])(
  'confirms two party members for Mass Healing Word by %s (#547)',
  async (route) => {
    const sent = await mountFight((f) => {
      f.combatants[1]!.side = 'party';
      f.combatants[0]!.hitPoints = { current: 18, maximum: 18 };
      f.combatants[1]!.hitPoints = { current: 0, maximum: 13, temporary: 5 };
      f.combatants[1]!.status = 'down';
      f.spells!.push({
        ...f.spells![2]!,
        id: 'mass-healing-word',
        name: 'Mass Healing Word',
        level: 3,
        slots: [3],
        limit: 6,
        targets: ['c0', 'c1'],
      });
    });
    if (route === 'click') {
      await act(() => button('Spellbook').click());
      await act(() => button('Mass Healing Word').click());
      expect(button('Cast Mass Healing Word').disabled).toBe(true);
      const self = () => button('Select Mass Healing Word on Hero · 1 · Full HP · No healing');
      await act(() => self().click());
      expect(self().disabled).toBe(true);
      const pick = () =>
        button('Select Mass Healing Word on Wolf · 2 · 5 ft · 0 HP · Missing 13 HP');
      await act(() => pick().click());
      const label = 'Ally · Wolf · 2 · 0 HP · Missing 13 HP';
      expect(root.textContent).toContain(label);
      await act(() => button('Undo').click());
      expect(root.textContent).not.toContain(label);
      await act(() => pick().click());
      expect(sent).toEqual([]);
      await act(() => button('Cast Mass Healing Word').click());
    } else {
      await draft('I cast Mass Healing Word on slot 1 and slot 2.');
      expect(root.textContent).toContain('Hero · 1 · Full HP · No healing');
      expect(root.textContent).toContain('Wolf · 2 · 0 HP · Missing 13 HP');
      expect(sent).toEqual([]);
      await act(() => button('Cast').click());
    }
    expect(sent).toMatchObject([
      {
        type: 'CombatAction',
        payload: {
          spellId: 'mass-healing-word',
          source: 'cleric',
          level: 3,
          targets: ['c0', 'c1'],
          turnId: 45,
        },
      },
    ]);
  },
);
it('names the whole healing group in one pending roll (#547)', async () => {
  await mountFight((f) => {
    f.roll = {
      kind: 'healing',
      attackId: 'mass-healing-word',
      attackName: 'Mass Healing Word',
      creatureId: 'c0',
      targetId: 'c0',
      rollId: 78,
      yours: true,
      deadlineAt: null,
      spell: { level: 3, source: 'cleric', rays: 1, targets: ['c0', 'c1'] },
      request: { purpose: 'healing', terms: [{ count: 2, sides: 4 }], modifiers: [] },
    };
  });
  expect(root.textContent).toContain('Mass Healing Word healing for Hero, Wolf');
});

it('checks typed groups at the selected slot before confirmation (#600)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells!.push(
      { ...f.spells![1]!, id: 'command', name: 'Command', kind: 'command', limit: 1 },
      {
        ...f.spells![1]!,
        id: 'blindness-deafness',
        name: 'Blindness/Deafness',
        kind: 'condition',
        level: 2,
        slots: [2, 3],
      },
      { ...f.spells![1]!, id: 'scorching-ray', name: 'Scorching Ray', level: 2, slots: [2, 3] },
    );
  }, ui);
  const order = (text: string) => combatOrder('I cast ' + text, ui.view.value!);
  const blocked = (text: string, reason: string) => {
    expect(order(text)?.command).toBeUndefined();
    expect(order(text)?.label).toContain(reason);
  };
  blocked('Command Halt on slot 2 and slot 3', 'up to 1 target');
  blocked('Command Halt on slot 2 and slot 2 at level 2', 'each target only once');
  expect(order('Command Halt on slot 2 and slot 3 at level 2')?.label).toBe(
    'Command · Halt · Level 2 · Wolf · 2, Wolf · 3',
  );
  for (const [spell, effect] of [
    ['Blindness', 'Blinded'],
    ['Deafness', 'Deafened'],
  ] as const) {
    const cast = order(spell + ' on slot 3 and slot 2 at level 3');
    expect(cast?.label).toBe('Blindness/Deafness · ' + effect + ' · Level 3 · Wolf · 3, Wolf · 2');
    expect(cast?.command).toMatchObject({
      payload: { detail: effect.toLowerCase(), targets: ['c2', 'c1'] },
    });
  }
  expect(order('Command Halt on slot 2 and slot 3 at level 2')?.command).toMatchObject({
    payload: { spellId: 'command', detail: 'halt', targets: ['c1', 'c2'], level: 2 },
  });
  blocked('Magic Missile on slot 2 and slot 3', 'assign all 3 darts');
  blocked('Magic Missile on slot 2, slot 3, slot 2 and slot 2', 'assign all 3 darts');
  blocked('Scorching Ray on slot 2 and slot 3 at level 3', 'assign all 4 rays');
  blocked('Magic Missile on slot 2 at level 2 and slot 3', 'one spell and slot level');
  blocked('Magic Missile on wolf and slot 3', 'Name each target');
  expect(order('Magic Missile on slot 2')?.command).toMatchObject({ payload: { targetId: 'c1' } });
  expect(order('Magic Missile on slot 2, slot 3, and slot 2')?.command).toMatchObject({
    payload: { targets: ['c1', 'c2', 'c1'] },
  });
  expect(
    order('Scorching Ray on slot 2, slot 3, slot 2 and slot 3 at level 3')?.command,
  ).toMatchObject({ payload: { level: 3, targets: ['c1', 'c2', 'c1', 'c2'] } });
  expect(
    combatOrder('Could I cast Magic Missile on slot 2 and slot 3?', ui.view.value!)?.command,
  ).toBeUndefined();
  const view = ui.view.value!;
  view.encounter!.spells![1]!.targets = ['c1'];
  blocked('Magic Missile on slot 2, slot 2 and slot 3', 'Out of range or blocked');
  await draft('I cast Magic Missile on slot 2 and slot 2.');
  expect(root.textContent).toContain('assign all 3 darts');
  expect(sent).toEqual([]);
});

it.each(['direct', 'familiar'])(
  'keeps a Longstrider group separate from %s delivery (#604)',
  async (route) => {
    const ui = createUiState();
    const sent = await mountFight((f) => {
      f.combatants[1]!.side = 'party';
      f.spells!.push({
        ...f.spells![2]!,
        id: 'longstrider',
        name: 'Longstrider',
        kind: 'party',
        rangeFeet: 5,
        bonus: false,
        healing: false,
        limit: 1,
        slots: [1, 2],
        targets: ['c0', 'c1'],
        directTargets: route === 'direct' ? ['c0', 'c1'] : ['c0'],
        familiarTargets: ['c0', 'c1'],
      });
    }, ui);
    const order = combatOrder(
      'I cast Longstrider on slot 1 and slot 2 at level 2.',
      ui.view.value!,
    )!;
    await act(() => button('Spellbook').click());
    await act(() => button('Longstrider').click());
    const slot = root.querySelector<HTMLSelectElement>('[aria-label="Longstrider slot"]')!;
    await act(() => {
      slot.value = '2';
      slot.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const via = () => button('Cast Longstrider on Wolf · 2 · 5 ft · Via familiar only · Reaction');
    expect(sent).toEqual([]);
    if (route === 'direct') {
      expect(order.command).toMatchObject({
        payload: { level: 2, spellId: 'longstrider', targets: ['c0', 'c1'] },
      });
      await act(() => button('Select Longstrider on Hero · 1').click());
      expect(via().disabled).toBe(true);
      await act(() => button('Select Longstrider on Wolf · 2 · 5 ft').click());
      const before = ui.view.value!;
      const fight = before.encounter!;
      await act(() => {
        ui.view.value = {
          ...before,
          encounter: {
            ...fight,
            spells: fight.spells!.map((s) =>
              s.id === 'longstrider' ? { ...s, directTargets: ['c0'] } : s,
            ),
          },
        };
      });
      expect(button('Cast Longstrider').disabled).toBe(true);
      await act(() => {
        ui.view.value = before;
      });
      await act(() => button('Cast Longstrider').click());
      expect(sent).toEqual([order.command]);
    } else {
      expect(order.command).toBeUndefined();
      expect(order.label).toContain('A familiar can touch one target');
      expect(root.querySelector('[aria-label^="Select Longstrider on Wolf"]')).toBeNull();
      await act(() => via().click());
      expect(sent).toMatchObject([{ payload: { level: 2, targetId: 'c1', viaFamiliar: true } }]);
      expect(sent[0]!.payload).not.toHaveProperty('targets');
    }
  },
);

it('casts Mirror Image only on the acting character with an available slot (#607)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.combatants[1]!.side = 'party';
    f.spells!.push({
      ...f.spells![1]!,
      id: 'mirror-image',
      name: 'Mirror Image',
      level: 2,
      slots: [2, 3],
      rangeFeet: 0,
      kind: 'party',
      targets: ['c0'],
    });
  }, ui);
  const order = (line: string) => combatOrder(line, ui.view.value!)?.command;
  const self = order('I cast Mirror Image.');
  expect(self).toMatchObject({
    payload: { spellId: 'mirror-image', source: 'wizard', level: 2, targetId: 'c0' },
  });
  expect(order('I cast Mirror Image on myself')).toEqual(self);
  expect(order('I cast Mirror Image at level 3')).toMatchObject({
    payload: { level: 3, targetId: 'c0' },
  });
  expect(order('I cast Mirror Image on slot 2')).toBeUndefined();
  expect(order('I cast Mirror Image via my familiar')).toBeUndefined();
  expect(order('I cast Mirror Image on myself at level 3')).toEqual(
    order('I cast Mirror Image at level 3'),
  );
  expect(order('I cast Mirror Image at level 1')).toBeUndefined();
  await act(() => button('Spellbook').click());
  await act(() => button('Mirror Image').click());
  expect(root.querySelector('[aria-label^="Cast Mirror Image on Wolf"]')).toBeNull();
  expect(sent).toEqual([]);
  await act(() => button('Cast Mirror Image on Hero · 1').click());
  expect(sent).toEqual([self]);
});

it.each([true, false])(
  'pins the offered level and clears lost slot assignments, split %s (#699)',
  async (split) => {
    const ui = createUiState();
    const name = split ? 'Magic Missile' : 'Bane';
    const sent = await mountFight((f) => {
      const missile = f.spells![1]!;
      f.spells = [
        split
          ? { ...missile, slots: [2] }
          : {
              ...missile,
              id: 'bane',
              name,
              source: 'cleric',
              kind: 'condition',
              slots: [2],
              targets: ['c1', 'c2'],
              limit: 3,
              rangeFeet: 30,
              concentration: true,
            },
      ];
    }, ui);
    const refresh = (slots: number[]) =>
      act(() => {
        const v = ui.view.value!;
        const fight = v.encounter!;
        ui.view.value = {
          ...v,
          seq: v.seq + 1,
          encounter: { ...fight, spells: [{ ...fight.spells![0]!, slots }] },
        };
      });
    const level = () => root.querySelector<HTMLSelectElement>('[aria-label="' + name + ' slot"]');
    const cast = () => button('Cast ' + name);
    const pick = () => act(() => button('Select ' + name + ' on Wolf · 2 · 5 ft').click());
    await act(() => button('Spellbook').click());
    await act(() => button(name).click());
    expect(level()?.value).toBe('2');
    if (split) await act(() => button('Split darts').click());
    for (let i = 0; i < (split ? 4 : 1); i++) await pick();
    expect(cast().disabled).toBe(false);
    await refresh([1, 2]);
    expect(level()?.value).toBe('2');
    expect(root.textContent).toContain(name + ' · Level 2 · ');
    const previous = cast();
    expect(previous.disabled).toBe(false);
    await refresh([1]);
    expect(level()?.value).toBe('');
    expect(button(name).disabled).toBe(true);
    expect(root.textContent).toContain(name + ' slot changed.');
    expect(button(name).getAttribute('aria-expanded')).toBe('false');
    expect(root.textContent).not.toContain(name + ' · Level 1 · ');
    await act(() => previous.click());
    await refresh([]);
    expect(level()).toBeNull();
    await refresh([1, 2]);
    expect(level()?.value).toBe('');
    expect(button(name).disabled).toBe(true);
    await act(() => {
      level()!.value = '1';
      level()!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(root.textContent).not.toContain(name + ' slot changed.');
    expect(button(name).getAttribute('aria-expanded')).toBe('true');
    expect(button('Undo').disabled).toBe(true);
    expect(cast().disabled).toBe(true);
    expect(sent).toEqual([]);
    for (let i = 0; i < (split ? 3 : 1); i++) await pick();
    await act(() => cast().click());
    expect(sent).toMatchObject([
      { payload: { level: 1, targets: split ? ['c1', 'c1', 'c1'] : ['c1'] } },
    ]);
  },
);

it('prevents an old single-target cast after its explicit slot is lost (#699)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  await act(() => button('Spellbook').click());
  const slot = root.querySelector<HTMLSelectElement>('[aria-label="Magic Missile slot"]')!;
  await act(() => {
    slot.value = '2';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('Magic Missile').click());
  const old = button('Cast Magic Missile on Wolf · 2 · 5 ft');
  const view = ui.view.value!,
    fight = view.encounter!;
  await act(() => {
    ui.view.value = {
      ...view,
      encounter: {
        ...fight,
        spells: fight.spells!.map((s) => (s.id === 'magic-missile' ? { ...s, slots: [1] } : s)),
      },
    };
    old.click();
  });
  expect(sent).toEqual([]);
  expect(slot.value).toBe('');
  expect(button('Magic Missile').disabled).toBe(true);
  expect(button('Fire Bolt').disabled).toBe(false);
});

it('uses the projected DC once for single and group spell confirmations, or omits it on older views (#736)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![1]!,
      id: 'command',
      name: 'Command',
      kind: 'command',
      slots: [1, 2],
      limit: 1,
      saveDc: 14,
    });
  }, ui);
  const single = 'I cast Command Halt on slot 2.';
  const order = (text: string) => combatOrder(text, ui.view.value!);
  const cast = order(single);
  expect(cast?.label).toBe('Command · Halt · Level 1 → Wolf · 2 · Wisdom save DC 14');
  expect(cast?.command?.payload).not.toHaveProperty('saveDc');
  expect(order('I cast Command Halt on slot 2 and slot 3 at level 2.')?.label).toBe(
    'Command · Halt · Level 2 · Wolf · 2, Wolf · 3 · Wisdom save DC 14',
  );
  await act(() => button('Spellbook').click());
  expect(root.textContent).toContain('Wisdom save DC 14');
  await act(() => {
    const view = ui.view.value!,
      fight = view.encounter!;
    ui.view.value = {
      ...view,
      encounter: { ...fight, spells: fight.spells!.map((s) => ({ ...s, saveDc: undefined })) },
    };
  });
  expect(order(single)?.label).toBe('Command · Halt · Level 1 → Wolf · 2');
  expect(root.textContent).not.toContain('Wisdom save DC 14');
  expect(sent).toEqual([]);
});

it('selects distinct Bane targets in the Spellbook or by initiative slot (#623)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells!.push({
      ...f.spells![0]!,
      id: 'bane',
      name: 'Bane',
      source: 'cleric',
      kind: 'condition',
      slots: [1, 2],
      level: 1,
      targets: ['c1', 'c2'],
      rangeFeet: 30,
      limit: 3,
      healing: false,
      bonus: false,
      concentration: true,
    });
  }, ui);
  await act(() => button('Spellbook').click());
  await act(() => button('Bane').click());
  await act(() => button('Select Bane on Wolf · 2 · 5 ft').click());
  expect(button('Select Bane on Wolf · 2 · 5 ft').disabled).toBe(true);
  await act(() => button('Select Bane on Wolf · 3 · 10 ft').click());
  const typed = combatOrder('I cast Bane on slot 2 and slot 3.', ui.view.value!)!;
  expect(typed.label).toBe('Bane · Level 1 · Wolf · 2, Wolf · 3');
  expect(root.textContent).toContain(typed.label);
  expect(combatOrder('I cast Bane on wolf and slot 3.', ui.view.value!)?.command).toBeUndefined();
  expect(sent).toEqual([]);
  await act(() => button('Cast Bane').click());
  expect(sent).toEqual([typed.command]);
  expect(sent[0]).toMatchObject({ payload: { spellId: 'bane', level: 1, targets: ['c1', 'c2'] } });
  expect(combatOrder('cast Bane on slot 2 and slot 2', ui.view.value!)?.command).toBeUndefined();
  expect(
    combatOrder('cast Bane on slot 2 and slot 3 at level 2', ui.view.value!)?.command,
  ).toMatchObject({ payload: { level: 2 } });
});
it('rechecks selected recipients and the Command word until cast or undo (#661)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells = [
      {
        ...f.spells![1]!,
        id: 'command',
        name: 'Command',
        kind: 'command',
        slots: [2],
        targets: ['c1', 'c2'],
      },
    ];
  }, ui);
  await act(() => button('Spellbook').click());
  await act(() => button('Command').click());
  await act(() => button('Select Command on Wolf · 3 · 10 ft').click());
  await act(() => button('Select Command on Wolf · 2 · 5 ft').click());
  const word = root.querySelector<HTMLSelectElement>('[aria-label="Command word"]')!;
  await act(() => {
    word.value = 'grovel';
    word.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(root.textContent).toContain('Command · Grovel · Level 2 · Wolf · 3, Wolf · 2');
  const before = ui.view.value!;
  const fight = before.encounter!;
  // The second pick leaves. The first one's slot changes, but its identity must not.
  await act(() => {
    ui.view.value = {
      ...before,
      creatures: before.creatures.filter((c) => c.entityId !== 'c1'),
      encounter: { ...fight, combatants: fight.combatants.filter((c) => c.creatureId !== 'c1') },
    };
  });
  expect(root.textContent).toContain('Command · Grovel · Level 2 · Wolf · 2, Target unavailable');
  expect(root.textContent).not.toContain('undefined · 0');
  expect(button('Cast Command').disabled).toBe(true);
  await act(() => button('Undo').click());
  expect(root.textContent).not.toContain('Target unavailable');
  expect(sent).toEqual([]);
  await act(() => button('Cast Command').click());
  expect(sent).toMatchObject([{ payload: { detail: 'grovel', level: 2, targets: ['c2'] } }]);
});
it('labels the final Bane die in both the manual prompt and the attack log (#623)', async () => {
  await mountFight((f) => {
    f.roll = {
      kind: 'attack',
      creatureId: 'c0',
      targetId: 'c1',
      attackName: 'Club',
      rollId: 75,
      deadlineAt: null,
      yours: true,
      request: {
        purpose: 'attack',
        bane: true,
        terms: [
          { count: 1, sides: 20 },
          { count: 1, sides: 4 },
          { count: 1, sides: 4 },
        ],
        modifiers: [],
      },
    };
  });
  await act(() => button('Enter my own dice').click());
  expect(root.textContent).toContain('1d20 + 1d4 − 1d4 (Bane)');
  expect(
    [...root.querySelectorAll('.roll__slot input')].map((s) => s.getAttribute('aria-label')),
  ).toEqual(['Die 1, a d20', 'Die 2, a d4', 'Bane, die 3, a d4']);
  const bane = root.querySelector<HTMLInputElement>('[aria-label="Bane, die 3, a d4"]')!;
  await act(() => {
    bane.value = '5';
    bane.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(bane.getAttribute('aria-invalid')).toBe('true');
  expect(root.querySelector('.roll__problem')!.textContent).toBe(
    'Bane, die 3, a d4 · Enter a whole number from 1 to 4.',
  );
  expect(
    combatLogText(
      {
        kind: 'attack',
        attackerId: 'player',
        targetId: 'wolf',
        attackName: 'Club',
        hit: true,
        critical: false,
        edge: 'none',
        dice: {
          method: 'manual',
          initiatedBy: 'player',
          rawDice: [
            { sides: 20, value: 13 },
            { sides: 4, value: 2 },
            { sides: 4, value: 4 },
          ],
          kept: [13, 2, 4],
          modifierTotal: 3,
          total: 14,
          bane: true,
        },
      },
      (id) => id,
    ),
  ).toContain('13 + 2 − 4 (Bane) + 3 = 14');
});

it('shows the same ordered targets for typed and clicked darts without attack modifiers (#652)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['paralyzed'];
    f.combatants[2]!.conditions = ['prone'];
  });
  const assigned = 'Dart 1 → Wolf · 2, Dart 2 → Wolf · 3, Dart 3 → Wolf · 2';
  await act(() => button('Spellbook').click());
  await act(() => button('Magic Missile').click());
  await act(() => button('Split darts').click());
  for (const name of ['Wolf · 2 · 5 ft', 'Wolf · 3 · 10 ft', 'Wolf · 2 · 5 ft']) {
    expect(button('Cast Magic Missile').disabled).toBe(true);
    await act(() => button('Select Magic Missile on ' + name).click());
  }
  expect(root.textContent).toContain(assigned);
  expect(sent).toEqual([]);
  await act(() => button('Cast Magic Missile').click());
  expect(sent).toMatchObject([{ payload: { targets: ['c1', 'c2', 'c1'], level: 1 } }]);
  await draft('I cast Magic Missile on slot 2, slot 3 and slot 2.');
  expect(root.textContent).toContain('Magic Missile · Level 1 · ' + assigned);
  expect(root.textContent).not.toContain('Hit becomes critical');
  expect(sent).toHaveLength(1);
  await act(() => button('Cast').click());
  expect(sent[1]).toEqual(sent[0]);
});

it('drops a stale assignment label and prevents a cast when a target leaves the list (#652)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  await act(() => button('Spellbook').click());
  await act(() => button('Magic Missile').click());
  await act(() => button('Split darts').click());
  for (let i = 0; i < 3; i++)
    await act(() => button('Select Magic Missile on Wolf · 2 · 5 ft').click());
  expect(button('Cast Magic Missile').disabled).toBe(false);
  const before = ui.view.value!;
  const fight = before.encounter!;
  await act(() => {
    ui.view.value = {
      ...before,
      encounter: {
        ...fight,
        spells: fight.spells!.map((s) =>
          s.id === 'magic-missile' ? { ...s, targets: ['c2'] } : s,
        ),
      },
    };
  });
  expect(root.textContent).toContain('Dart 1 → Target unavailable');
  expect(root.textContent).not.toContain('Dart 1 → Wolf');
  expect(button('Cast Magic Missile').disabled).toBe(true);
  expect(sent).toEqual([]);
});

it('keeps each split ray’s attack hint through undo and resets the list on a slot change (#652)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[1]!.conditions = ['paralyzed'];
    f.combatants[2]!.conditions = ['hidden', 'prone'];
    f.spells!.push({
      ...f.spells![1]!,
      id: 'scorching-ray',
      name: 'Scorching Ray',
      level: 2,
      slots: [2, 3],
      halfCoverTargets: ['c2'],
    });
  });
  const near = ' · Paralyzed target (Advantage) · Hit becomes critical';
  const far = ' · Half Cover (+2 AC)';
  await act(() => button('Spellbook').click());
  await act(() => button('Scorching Ray').click());
  await act(() => button('Split rays').click());
  const pick = async (slot: number) =>
    act(() =>
      button(
        'Select Scorching Ray on Wolf · ' + (slot === 2 ? '2 · 5 ft' + near : '3 · 10 ft' + far),
      ).click(),
    );
  await pick(2);
  await pick(3);
  await act(() => button('Undo').click());
  expect(root.textContent).toContain('Ray 1 → Wolf · 2' + near);
  expect(root.textContent).not.toContain('Ray 2 →');
  const slot = root.querySelector<HTMLSelectElement>('[aria-label="Scorching Ray slot"]')!;
  await act(() => {
    slot.value = '3';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(root.textContent).not.toContain('Ray 1 →');
  const order = [3, 2, 2, 3];
  for (const target of order) {
    expect(button('Cast Scorching Ray').disabled).toBe(true);
    await pick(target);
  }
  const assigned = order
    .map((id, i) => 'Ray ' + (i + 1) + ' → Wolf · ' + id + (id === 2 ? near : far))
    .join(', ');
  expect(root.textContent).toContain(assigned);
  expect(sent).toEqual([]);
  await act(() => button('Cast Scorching Ray').click());
  await draft('I cast Scorching Ray on slot 3, slot 2, slot 2 and slot 3 at level 3.');
  expect(root.textContent).toContain('Scorching Ray · Level 3 · ' + assigned);
  expect(sent).toHaveLength(1);
  await act(() => button('Cast').click());
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[1]).toMatchObject({ payload: { level: 3, targets: ['c2', 'c1', 'c1', 'c2'] } });
});

it('casts Shield of Faith through Spellbook and by name without enabling the Shield reaction (#564)', async () => {
  const sent = await mountFight((fight) => {
    fight.spells!.push({
      ...fight.spells![2]!,
      id: 'shield-of-faith',
      name: 'Shield of Faith',
      healing: false,
      kind: 'party',
      concentration: true,
      targets: ['c0'],
    });
  });
  await draft('I cast Shield of Faith on myself.');
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Shield of Faith').click());
  await act(() => button('Cast Shield of Faith on Hero · 1').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    type: 'CombatAction',
    payload: { action: 'cast', targetId: 'c0', spellId: 'shield-of-faith', turnId: 45 },
  });
});

it('separates Command words from Resistance damage choices before casting (#712)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.spells!.push(
      { ...fight.spells![1]!, id: 'command', name: 'Command', kind: 'command', limit: 1 },
      {
        ...fight.spells![0]!,
        id: 'resistance',
        name: 'Resistance',
        kind: 'resistance',
        targets: ['c0'],
      },
    );
  }, ui);
  const order = (line: string) => combatOrder('I cast ' + line, ui.view.value!);
  expect(order('Command fire on slot 2')).toEqual({
    kind: 'combat',
    label: 'Choose Halt, Grovel, Flee, Approach or Drop. Try “I cast Command Halt on slot 2”.',
  });
  for (const word of ['flee', 'halt', 'psychic', 'force']) {
    expect(order('Resistance ' + word + ' on myself')).toEqual({
      kind: 'combat',
      label: 'Choose a damage type. Try “I cast Resistance piercing on myself”.',
    });
  }
  const choose = order('Command Flee on the wolf');
  expect(choose?.label).toBe('Choose a target for Command · Flee · Level 1.');
  expect(choose?.choices?.map((c) => c.command.payload)).toMatchObject([
    { targetId: 'c1', detail: 'flee' },
    { targetId: 'c2', detail: 'flee' },
  ]);
  await draft('I cast Resistance piercing on myself.');
  expect(root.textContent).toContain('Resistance · Piercing → Hero · 1');
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Resistance').click());
  const select = root.querySelector<HTMLSelectElement>('[aria-label="Damage type"]')!;
  expect([...select.options].map((o) => o.value)).toEqual([
    'piercing',
    'bludgeoning',
    'slashing',
    'acid',
    'cold',
    'fire',
    'lightning',
    'necrotic',
    'poison',
    'radiant',
    'thunder',
  ]);
  await act(() => button('Cast Resistance on Hero · 1').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
});

it('names an implicit single cure for each ally and requires a choice for several (#712)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[1]!.side = 'party';
    fight.spells!.push({
      ...fight.spells![1]!,
      id: 'lesser-restoration',
      name: 'Lesser Restoration',
      kind: 'party',
      targets: ['c0', 'c1'],
      level: 2,
      slots: [2],
      directTargets: ['c0'],
      familiarTargets: ['c1'],
      cures: { c0: ['poisoned'], c1: ['blinded', 'deafened'] },
    });
  }, ui);
  const order = (line: string) =>
    combatOrder('I cast Lesser Restoration on ' + line, ui.view.value!);
  const implicit = order('myself');
  expect(implicit?.label).toContain('Hero · 1 · Ends poisoned');
  expect(implicit?.command?.payload).not.toHaveProperty('detail');
  const options = order('ally')?.choices;
  expect(options?.[0]?.cover).toBe(' · Ends poisoned');
  expect(options?.[1]?.problem).toContain('Choose one condition');
  expect(order('slot 2')?.command).toBeUndefined();
  expect(order('slot 2 to end blinded')).toMatchObject({
    label: 'Lesser Restoration · Blinded · Level 2 → Wolf · 2 via familiar · Reaction',
    command: { payload: { targetId: 'c1', detail: 'blinded', viaFamiliar: true } },
  });
  await draft('I cast Lesser Restoration on ally');
  expect(button('Wolf · 2 · 5 ft · Choose condition').disabled).toBe(true);
  expect(button('Choose condition').disabled).toBe(true);
  await act(() => {
    const current = ui.view.value!;
    const fight = current.encounter!;
    ui.view.value = {
      ...current,
      encounter: {
        ...fight,
        spells: fight.spells!.map((s) =>
          s.id === 'lesser-restoration'
            ? { ...s, targets: ['c0'], cures: { c0: ['poisoned'] } }
            : s,
        ),
      },
    };
  });
  expect(button('Wolf · 2 · 5 ft · No cure available').disabled).toBe(true);
  expect(button('No cure available').disabled).toBe(true);
  await draft('');
  expect(sent).toEqual([]);
});

it('offers only the five Protection from Energy types in Spellbook and typed actions (#566)', async () => {
  const sent = await mountFight((fight) => {
    fight.spells!.push({
      ...fight.spells![0]!,
      id: 'protection-from-energy',
      name: 'Protection from Energy',
      level: 3,
      slots: [3],
      kind: 'resistance',
      rangeFeet: 5,
      concentration: true,
      targets: ['c0'],
    });
  });
  await draft('I cast Protection from Energy poison on myself.');
  expect(root.textContent).toContain('Choose Acid, Cold, Fire, Lightning or Thunder');
  expect(sent).toEqual([]);
  await draft('I cast Protection from Energy lightning on myself.');
  expect(root.textContent).toContain('Protection from Energy · Lightning · Level 3 → Hero · 1');
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Protection from Energy').click());
  const select = root.querySelector<HTMLSelectElement>('[aria-label="Damage type"]')!;
  expect([...select.options].map((o) => o.value)).toEqual([
    'acid',
    'cold',
    'fire',
    'lightning',
    'thunder',
  ]);
  expect(select.value).toBe('fire');
  await act(() => {
    select.value = 'lightning';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('Cast Protection from Energy on Hero · 1').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    type: 'CombatAction',
    payload: {
      action: 'cast',
      spellId: 'protection-from-energy',
      level: 3,
      targetId: 'c0',
      detail: 'lightning',
    },
  });
});

it('allows protective casting on an ally without an existing poison through either control (#571)', async () => {
  const sent = await mountFight((fight) => {
    fight.spells!.push({
      ...fight.spells![0]!,
      id: 'protection-from-poison',
      name: 'Protection from Poison',
      level: 2,
      slots: [2],
      bonus: false,
      healing: false,
      kind: 'party',
      rangeFeet: 5,
      concentration: false,
      targets: ['c0'],
    });
  });
  await draft('I cast Protection from Poison on myself.');
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Protection from Poison').click());
  await act(() => button('Cast Protection from Poison on Hero · 1').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    type: 'CombatAction',
    payload: { action: 'cast', targetId: 'c0', spellId: 'protection-from-poison', level: 2 },
  });
});

it('shows one replacement warning for a typed group or a legal choice and none for a blocked cast (#702)', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.turn!.concentration = 'bless';
    fight.turn!.concentrationDetail = { name: 'Bless', rounds: 3 };
    const missile = fight.spells![1]!;
    fight.spells!.push(
      {
        ...missile,
        id: 'bane',
        name: 'Bane',
        source: 'cleric',
        kind: 'condition',
        concentration: true,
        targets: ['c1', 'c2'],
        limit: 3,
        rangeFeet: 30,
      },
      {
        ...missile,
        id: 'spiritual-weapon',
        name: 'Spiritual Weapon',
        source: 'cleric',
        kind: 'weapon',
        level: 2,
        slots: [2],
        concentration: true,
        repeat: true,
        bonus: true,
        targets: ['c1'],
      },
    );
  }, ui);
  const order = (line: string) => combatOrder(line, ui.view.value!)!;
  const warning = ' · Replaces Bless · up to 3 rounds left';
  const group = order('Cast Bane on slot 2 and slot 3');
  expect(group.label).toBe('Bane · Level 1 · Wolf · 2, Wolf · 3' + warning);
  expect(group.command).toMatchObject({ payload: { spellId: 'bane', targets: ['c1', 'c2'] } });
  const choice = order('Cast Bane on wolf');
  expect(choice.choices).toHaveLength(2);
  expect(choice.label).toContain(warning);
  const blocked = order('Cast Bane on slot 2 at level 3');
  expect(blocked.command).toBeUndefined();
  expect(blocked.label).not.toContain('Replaces');
  for (const line of ['Cast Magic Missile on slot 2', 'Cast Spiritual Weapon on slot 2']) {
    const safe = order(line);
    expect(safe.command).toBeDefined();
    expect(safe.label).not.toContain('Replaces');
  }
  expect(sent).toEqual([]);
});

it('updates the typed spell and grapple release from the acting seat without spending an action (#772)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    Object.assign(f.turn!, {
      actionUsed: true,
      bonusUsed: true,
      concentration: 'paralyzed',
      concentrationDetail: { name: 'Hold Person', rounds: 1 },
      grappling: true,
      canEscape: true,
    });
  }, ui);
  const base = ui.view.value!;
  const fight = base.encounter!;
  const summary = () => root.querySelector('.play__intent summary')?.textContent;
  expect(button('End Concentration').title).toBe(
    'End Hold Person · up to 1 round left · No action cost',
  );
  await draft('I end concentration.');
  expect(summary()).toBe(
    'Action · End Concentration · Hold Person · up to 1 round left · No action cost',
  );
  await act(() => button('Act').click());
  await draft('I release the grapple.');
  expect(summary()).toContain('Release your grapple · No action cost · You are still held');
  await act(() => button('Act').click());
  expect(sent).toEqual(
    ['drop-concentration', 'release'].map((action) => ({
      type: 'CombatAction',
      payload: { action, characterId: 'c0', turnId: 45 },
    })),
  );
  await draft('Drop concentration');
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 2,
      encounter: {
        ...fight,
        turn: {
          ...fight.turn!,
          concentrationDetail: { name: 'Bless', rounds: 8 },
          concentration: 'bless',
        },
      },
    };
  });
  expect(summary()).toContain('Bless · up to 8 rounds left');
  await act(() => {
    ui.view.value = {
      ...base,
      seq: 3,
      encounter: {
        ...fight,
        turn: {
          creatureId: 'c0',
          turnId: 45,
          actionUsed: true,
          yours: true,
          movementLeftFeet: 0,
          canEscape: true,
        },
      },
    };
  });
  expect(summary()).toContain('You are not concentrating.');
  expect(button('Act').disabled).toBe(true);
  await draft('Release grapple');
  expect(summary()).toContain('You are held. Escaping a grapple takes an action.');
  expect(button('Act').disabled).toBe(true);
  expect(sent).toHaveLength(2);
  for (const text of ['Drop concentration', 'Release grapple']) {
    for (const blocked of [
      { ...base, attention: {} as NonNullable<typeof base.attention> },
      { ...base, encounter: { ...fight, roll: {} as NonNullable<typeof fight.roll> } },
      { ...base, encounter: { ...fight, turn: { ...fight.turn!, yours: false } } },
      { ...base, encounter: { ...fight, turn: { ...fight.turn!, paralyzed: true } } },
    ]) {
      const order = combatOrder(text, blocked);
      expect(order?.kind).toBe('combat');
      expect(order?.command).toBeUndefined();
    }
    expect(combatOrder(text + '?', base)).toBeUndefined();
    expect(combatOrder(text + ' when I move', base)).toBeUndefined();
    expect(combatOrder(text, { ...base, encounter: null })).toBeUndefined();
  }
});

it.each([1, 9])(
  'shows the caster which spell would end with %i round(s) left (#574)',
  async (rounds) => {
    const sent = await mountFight((fight) => {
      fight.turn!.concentration = 'paralyzed';
      fight.turn!.concentrationDetail = { name: 'Hold Person', rounds };
      fight.spells!.push({
        ...fight.spells![0]!,
        id: 'guidance',
        name: 'Guidance',
        kind: 'party',
        rangeFeet: 5,
        concentration: true,
        targets: ['c0'],
      });
    });
    const status =
      'Hold Person · up to ' + rounds + (rounds === 1 ? ' round' : ' rounds') + ' left';
    expect(root.textContent).toContain('Concentrating on ' + status);
    expect(root.textContent).not.toContain('Concentrating on paralyzed');
    await act(() => button('Spellbook').click());
    expect(root.textContent).toContain('Replaces ' + status);
    await act(() => button('Spellbook').click());
    await draft('I cast Guidance on myself for Perception.');
    expect(root.querySelector('.play__intent summary')?.textContent).toContain(
      'Replaces ' + status,
    );
    expect(button('Cast').disabled).toBe(false);
    await draft('');
    expect(sent).toEqual([]);
    await act(() => button('End Concentration').click());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'CombatAction',
      payload: { action: 'drop-concentration', characterId: 'c0', turnId: 45 },
    });
  },
);

it.each(['clicked', 'typed'])(
  'offers Drop Prone after the action with movement already spent (%s, #579)',
  async (mode) => {
    const sent = await mountFight((fight) => {
      Object.assign(fight.turn!, { speedFeet: 30, movementLeftFeet: 0, actionUsed: true });
    });
    if (mode === 'typed') {
      await draft('I drop prone.');
      await act(() => button('Act').click());
    } else await act(() => button('Drop Prone').click());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'CombatAction',
      payload: { characterId: 'c0', turnId: 45, action: 'drop-prone' },
    });
  },
);

it.each([0, 10, 15])('shows the cost to stand with %i feet of movement (#579)', async (feet) => {
  const sent = await mountFight((fight) => {
    Object.assign(fight.turn!, {
      prone: true,
      speedFeet: feet === 0 ? 0 : 30,
      movementLeftFeet: feet,
    });
  });
  expect(root.textContent).not.toContain('Drop Prone');
  const label =
    feet === 0
      ? 'Cannot stand · Speed 0'
      : feet < 15
        ? 'Stand up · 15 ft · 5 ft short'
        : 'Stand up · 15 ft · 0 ft left';
  const stand = button(label);
  expect(stand.disabled).toBe(feet < 15);
  await draft('I stand up.');
  expect(root.querySelector('.play__intent summary')?.textContent).toContain(label);
  expect(root.querySelector<HTMLButtonElement>('.play__send button[type="submit"]')?.disabled).toBe(
    feet < 15,
  );
  if (feet === 15) {
    await act(() => stand.click());
    expect(sent[0]).toMatchObject({
      type: 'CombatAction',
      payload: { characterId: 'c0', action: 'stand' },
    });
  } else expect(sent).toEqual([]);
});

it('casts Guidance on the same ally with the same skill by name or Spellbook', async () => {
  const sent = await mountFight((fight) => {
    fight.spells!.push({
      ...fight.spells![0]!,
      id: 'guidance',
      name: 'Guidance',
      kind: 'party',
      rangeFeet: 5,
      concentration: true,
      targets: ['c0'],
    });
  });
  await draft('I cast Guidance on myself');
  expect(root.textContent).toContain('Choose a skill');
  await draft('I cast Guidance on myself for Sleight of Hand.');
  expect(root.textContent).toContain('Guidance · Sleight of Hand → Hero · 1');
  await act(() => button('Cast').click());
  await act(() => button('Spellbook').click());
  await act(() => button('Guidance').click());
  const pick = root.querySelector<HTMLSelectElement>('[aria-label="Guidance skill"]')!;
  await act(() => {
    pick.value = 'sleight-of-hand';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('Cast Guidance on Hero · 1').click());
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[0]).toMatchObject({
    payload: { targetId: 'c0', detail: 'sleight-of-hand', spellId: 'guidance', turnId: 45 },
  });
});
it('keeps the flask cost visible when a ward switches between Magic Initiate and a slot (#716)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.concentration = 'bless';
    f.spells!.push({
      ...f.spells![1]!,
      id: 'protection-from-evil-and-good',
      name: 'Protection from Evil and Good',
      source: 'magic-initiate',
      kind: 'party',
      freeInitiate: true,
      concentration: true,
      targets: ['c0'],
      summary: 'Consumes Holy Water',
    });
  }, ui);
  const line = 'Cast Protection from Evil and Good on myself';
  const summary = () => root.querySelector('.play__intent summary')!.textContent;
  const free = ' · Magic Initiate · no slot · Consumes Holy Water';
  await draft(line);
  expect(summary()).toContain(free + ' · Replaces');
  expect(combatOrder('Cast Protection from Evil and Good', ui.view.value!)?.label).toContain(free);
  await draft(line + ' at level 2');
  expect(summary()).toContain(' · Uses a spell slot · Consumes Holy Water');
  expect(summary()).not.toContain('Magic Initiate');
  const view = ui.view.value!;
  const fight = view.encounter!;
  const spent = { ...fight, turn: { ...fight.turn!, slotUsed: true } };
  await act(() => {
    ui.view.value = { ...view, encounter: spent };
  });
  expect(summary()).toContain('One spell slot per turn');
  expect(summary()).not.toContain('Consumes Holy Water');
  await draft(line);
  expect(summary()).toContain(free);
  expect(button('Cast').disabled).toBe(false);
  await act(() => {
    ui.view.value = {
      ...view,
      encounter: {
        ...spent,
        spells: spent.spells!.map((s) => ({ ...s, freeInitiate: false })),
      },
    };
  });
  expect(summary()).toContain('One spell slot per turn');
  expect(summary()).not.toContain('Magic Initiate');
  expect(sent).toEqual([]);
});

it('shows a repeat Spiritual Weapon at the original level without advertising a new cast (#716)', async () => {
  const ui = createUiState();
  const summary = 'Move up to 20 ft and strike · no slot';
  const sent = await mountFight((f) => {
    f.turn!.slotUsed = true;
    f.turn!.concentration = 'spiritual-weapon';
    f.spells!.push({
      ...f.spells![1]!,
      id: 'spiritual-weapon',
      name: 'Spiritual Weapon',
      source: 'cleric',
      kind: 'weapon',
      level: 2,
      slots: [3],
      rangeFeet: 60,
      bonus: true,
      concentration: true,
      repeat: true,
      summary,
      targets: ['c1'],
    });
  }, ui);
  const line = 'Cast Spiritual Weapon on slot 2';
  const order = combatOrder(line, ui.view.value!);
  expect(order?.label).toContain('Spiritual Weapon · Level 3 → Wolf · 2');
  expect(order?.label).toContain(summary);
  expect(order?.label).not.toContain('Replaces');
  expect(combatOrder(line + ' at level 3', ui.view.value!)).toEqual(order);
  expect(combatOrder(line + ' at level 2', ui.view.value!)).toEqual({
    kind: 'combat',
    label: 'Spiritual Weapon is already active at level 3. Repeat at that level without a slot.',
  });
  await act(() => button('Spellbook').click());
  const row = button('Spiritual Weapon').closest('.combat__weapon')!;
  expect(row.textContent).toContain(summary);
  expect(row.textContent).toContain('Level 3');
  expect(row.textContent).not.toContain('60 ft');
  await act(() => button('Spiritual Weapon').click());
  await act(() => button('Cast Spiritual Weapon on Wolf · 2 · 5 ft').click());
  expect(sent).toEqual([order?.command]);
  expect(sent[0]).toMatchObject({ payload: { repeat: true, level: 3 } });
});

it('keeps a missing material or unavailable cure out of both submit paths', async () => {
  const sent = await mountFight((fight) => {
    fight.spells!.push({
      ...fight.spells![1]!,
      id: 'protection-from-evil-and-good',
      name: 'Protection from Evil and Good',
      kind: 'party',
      unavailable: 'Needs Holy Water.',
    });
    fight.spells!.push({
      ...fight.spells![1]!,
      id: 'lesser-restoration',
      name: 'Lesser Restoration',
      kind: 'party',
      unavailable: 'No condition to cure.',
    });
  });
  await draft('I cast Protection from Evil and Good on myself');
  expect(root.textContent).toContain('Needs Holy Water.');
  await draft('I cast Lesser Restoration on myself');
  expect(root.textContent).toContain('No condition to cure.');
  await act(() => button('Spellbook').click());
  expect(button('Protection from Evil and Good').disabled).toBe(true);
  expect(button('Lesser Restoration').disabled).toBe(true);
  expect(sent).toEqual([]);
});
it('shows the current automatic Shield cost and leaves a spent Reaction available for later turns (#718)', async () => {
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.spells = [
      {
        ...f.spells![1]!,
        id: 'shield',
        kind: 'shield',
        name: 'Shield',
        slots: [2, 3],
        summary: 'Automatically spend the lowest slot and Reaction when +5 AC blocks a hit',
      },
    ];
    f.combatants[0]!.reactionSpent = true;
    f.turn!.slotUsed = true;
  }, ui);
  await act(() => button('Spellbook').click());
  const off = button('Shield · Off');
  const info = off.closest('.combat__weapon')!.querySelector('small')!.textContent;
  expect(info).toContain('Lowest slot now · Level 2');
  expect(info).toContain('Reaction spent until your next turn');
  expect(info).toContain('A spell slot was already spent this turn');
  await draft('Enable Shield');
  expect(root.querySelector('.play__intent summary')!.textContent).toContain(info);
  const view = ui.view.value!;
  const fight = view.encounter!;
  const order = (line: string) => combatOrder(line, ui.view.value!);
  const cmd = order('Cast Shield')?.command;
  expect(cmd).toMatchObject({ payload: { action: 'shield-auto', turnId: 45 } });
  expect(order('Disable Shield')).toEqual({ kind: 'combat', label: 'Automatic Shield is off.' });
  await act(() => off.click());
  expect(sent).toEqual([cmd]);
  const empty = { ...fight, spells: [{ ...fight.spells![0]!, slots: [] }] };
  await act(() => {
    ui.view.value = { ...view, encounter: empty };
    off.click();
  });
  expect(sent).toEqual([cmd]);
  expect(button('Shield · Off').disabled).toBe(true);
  expect(order('Enable Shield')).toEqual({ kind: 'combat', label: 'No slots left.' });
  const active = { ...empty, turn: { ...fight.turn!, shieldAuto: true } };
  await act(() => {
    ui.view.value = { ...view, encounter: active };
  });
  expect(order('Enable Shield')).toEqual({
    kind: 'combat',
    label: 'Automatic Shield is already enabled.',
  });
  expect(order('Disable Shield')?.command).toEqual(cmd);
  const fighter = { ...fight.combatants[0]! };
  delete fighter.reactionSpent;
  const armed = {
    ...fight,
    turn: { ...fight.turn!, ready: true },
    combatants: [fighter, ...fight.combatants.slice(1)],
  };
  expect(combatOrder('Enable Shield', { ...view, encounter: armed })?.label).toContain(
    'Ready and automatic Shield share one Reaction.',
  );
  await act(() => button('Shield · Automatic').click());
  expect(sent).toEqual([cmd, cmd]);
  expect(
    combatOrder('Enable Shield', {
      ...view,
      encounter: { ...fight, turn: { ...fight.turn!, yours: false } },
    }),
  ).toEqual({ kind: 'combat', label: 'Wait for your turn.' });
  expect(
    combatOrder('Enable Shield', {
      ...view,
      encounter: {
        ...fight,
        roll: {
          kind: 'initiative',
          creatureId: 'c0',
          rollId: 124,
          yours: true,
          deadlineAt: null,
          request: { purpose: 'initiative', terms: [{ sides: 20, count: 1 }], modifiers: [] },
        },
      },
    }),
  ).toEqual({ kind: 'combat', label: 'Finish the pending roll first.' });
});

it.each([true, false])(
  'gates both Ready buttons and declarations when a Reaction has been spent (%s) (#514)',
  async (spent) => {
    const sent = await mountFight((f) => {
      if (spent) f.combatants[0]!.reactionSpent = true;
    });
    const marker = 'Reaction spent until your next turn';
    expect(root.querySelector('.combat__row--active')?.textContent?.includes(marker)).toBe(spent);
    expect(root.querySelector('.combat__row--foes')?.textContent).not.toContain(marker);
    for (const ending of ['after I’m attacked', 'for a visible approach']) {
      const option = button('Ready Dagger ' + ending);
      expect(option.disabled).toBe(spent);
      if (spent) await act(() => option.click());
    }
    for (const text of ['I ready my dagger', 'I ready my dagger when a foe attacks me']) {
      await draft(text);
      expect(button('Act').disabled).toBe(spent);
      if (spent) expect(root.textContent).toContain('Ready is unavailable until your next turn.');
      else {
        const label = root.querySelector('.play__intent summary')?.textContent;
        expect(label).toContain(
          'Ready · Dagger · ' +
            (text.includes('when') ? 'after a foe attacks you' : 'when a foe enters visible reach'),
        );
        expect(label).toContain('Action now · Reaction when triggered');
      }
    }
    expect(sent).toEqual([]);
  },
);
it('keeps Ready on the committed weapon across selection changes and cancels without promising a refund (#764)', async () => {
  const label = 'Ready · Dagger · after a foe attacks you';
  const ui = createUiState();
  const sent = await mountFight((f) => {
    f.turn!.ready = true;
    f.turn!.surged = true;
    f.combatants[0]!.conditions = [label];
  }, ui);
  const bow = Array.from(root.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find(
    (b) => b.textContent?.includes('Shortbow'),
  )!;
  await act(() => bow.click());
  expect(bow.getAttribute('aria-checked')).toBe('true');
  expect(root.querySelector('.combat__row--active')?.textContent).toContain(label);
  const base = ui.view.value!;
  const fight = base.encounter!;
  await act(() => {
    ui.view.value = {
      ...base,
      seq: base.seq + 1,
      encounter: { ...fight, turn: { ...fight.turn!, actionUsed: true } },
    };
  });
  await draft('I ready my shortbow.');
  expect(button('Act').disabled).toBe(true);
  expect(root.querySelector('.play__intent summary')?.textContent).toContain('Action spent.');
  expect(root.querySelector('.combat__row--active')?.textContent).toContain(label);
  await draft('I cancel ready.');
  expect(root.querySelector('.play__intent summary')?.textContent).toContain('No action refunded');
  await act(() => button('Act').click());
  expect(sent).toEqual([
    { type: 'CombatAction', payload: { characterId: 'c0', turnId: 45, action: 'cancel-ready' } },
  ]);
});

it('submits turn bound utility, tactical actions, an escape and counter by name, leaving questions alone', async () => {
  const sent = await mountFight((fight) => {
    fight.turn!.canEscape = true;
    fight.spells!.push({
      ...fight.spells![0]!,
      id: 'minor-illusion',
      name: 'Minor Illusion',
      kind: 'ruling',
    });
  });
  await draft('I study the claw marks if I have time.');
  await draft('Could I search for tracks?');
  await draft('I influence the wolf to leave');
  expect(sent).toEqual([]);
  for (const text of [
    'I study the claw marks',
    'I search the floor for tracks',
    'I influence slot three to leave',
    'I escape the grapple with acrobatics',
    'I ready my shortbow when a foe attacks me',
    'I cast Minor Illusion to make a distant growl',
  ]) {
    await draft(text);
    await act(() => button(text.includes('cast') ? 'Cast' : 'Act').click());
  }
  expect(sent).toMatchObject(
    ['study', 'search', 'influence', 'escape', 'ready-counter', 'cast'].map((action) => ({
      payload: { turnId: 45, action },
    })),
  );
  expect(sent[2]?.payload).toMatchObject({ targetId: 'c2' });
  expect(sent[5]?.payload).toMatchObject({
    spellId: 'minor-illusion',
    detail: 'to make a distant growl',
  });
});
it('tracks projected party death saves in initiative and clears them on recovery (#444)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  const base = ui.view.value!;
  const fight = base.encounter!;
  const update = async (
    survival: PlayerView['creatures'][number]['survival'],
    status: 'down' | 'fighting' | 'fled' = 'down',
    side: 'party' | 'foes' = 'party',
    isHost = false,
  ) => {
    await act(() => {
      ui.view.value = {
        ...base,
        you: { ...base.you, isHost },
        creatures: base.creatures.map((c) =>
          c.entityId === 'c1'
            ? {
                ...c,
                name: 'Scout',
                controlledBy: 'p2',
                down: status === 'down',
                ...(survival ? { survival } : {}),
              }
            : c,
        ),
        encounter: {
          ...fight,
          combatants: fight.combatants.map((c) =>
            c.creatureId === 'c1'
              ? {
                  ...c,
                  side,
                  status,
                  health: status === 'down' ? ('down' as const) : ('unhurt' as const),
                }
              : c,
          ),
        },
      };
    });
  };
  const row = () => root.querySelectorAll('.combat__row')[1]!;
  const note = () => row().querySelector('.combat__survival')?.textContent;
  const dying = { status: 'dying' as const, successes: 1, failures: 2 };
  await update(dying);
  expect(note()).toBe('Dying · Death saves · 1/3 successes · 2/3 failures');
  expect(row().classList.contains('combat__row--out')).toBe(false);
  expect(row().querySelector('.combat__health')?.textContent).not.toContain('saves');
  expect(root.querySelector('.combat__rules')).toBeNull();
  await update({ ...dying, successes: 2 }, 'down', 'party', true);
  expect(note()).toContain('2/3 successes');
  expect(root.querySelector('.combat__rules')!.textContent).toContain(
    'Dying characters roll death saves automatically',
  );
  await update({ status: 'stable', hours: 3 });
  expect(note()).toBe('Stable · Unconscious');
  await update({ status: 'dead' });
  expect(note()).toBe('Dead');
  await update(undefined);
  expect(note()).toBeUndefined();
  await update(dying, 'down', 'foes');
  expect(note()).toBeUndefined();
  await update(dying, 'fled');
  expect(note()).toBeUndefined();
  await update(undefined, 'fighting');
  expect(root.querySelector('.combat__survival')).toBeNull();
  expect(sent).toEqual([]);
});
it('keeps long conditions out of the initiative name and health columns', async () => {
  await mountFight((f) => {
    f.combatants[0]!.conditions = ['protection from evil and good'];
  });
  const row = root.querySelector('.combat__row')!;
  expect(row.querySelector('.combat__conditions')?.textContent).toContain(
    'protection from evil and good',
  );
  expect(row.querySelector('.combat__health')?.textContent).not.toContain('protection');
});
it.each([false, true])(
  'quotes effective Speed on a remaining Dash with an ordinary drag price, bonus %s (#583)',
  async (bonus) => {
    const sent = await mountFight((fight) => {
      Object.assign(fight.turn!, {
        speedFeet: 20,
        actionUsed: bonus,
        cunningAction: bonus,
        movementLeftFeet: 5,
        grappling: true,
        movementCostFactor: 2,
      });
    });
    expect(root.querySelector('.combat__status')?.textContent).toContain(
      'Dragging · 10 ft per ordinary square',
    );
    const label = (bonus ? 'Bonus Dash' : 'Dash') + ' · +20 ft · 25 ft available';
    await draft(bonus ? 'I use my bonus action to Dash.' : 'I use my Dash action.');
    expect(root.querySelector('.play__intent summary')?.textContent).toContain(label);
    expect(sent).toEqual([]);
    await act(() => button(label).click());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject(
      bonus
        ? { type: 'CombatAction', payload: { action: 'dash', bonus: true } }
        : { type: 'CombatDash' },
    );
  },
);
it('does not charge a second price for a trained drag while crawling (#583)', async () => {
  await mountFight((fight) => {
    Object.assign(fight.turn!, {
      prone: true,
      speedFeet: 30,
      grappling: true,
      movementCostFactor: 2,
    });
  });
  const status = root.querySelector('.combat__status')?.textContent;
  expect(status).toContain('Crawling · 10 ft per ordinary square');
  expect(status).not.toContain('dragging');
});

it('limits restraint corrections to host controls and preserves the selected combatant (#621)', async () => {
  const ui = createUiState();
  const sent = await mountFight(undefined, ui);
  expect(root.querySelector('[aria-label="Condition target"]')).toBeNull();
  const base = ui.view.value!;
  const host = { ...base, you: { ...base.you, isHost: true } };
  await act(() => {
    ui.view.value = host;
  });
  const select = root.querySelector<HTMLSelectElement>('[aria-label="Condition target"]')!;
  await act(() => {
    select.value = 'c1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('Apply restrained').click());
  await act(() => {
    ui.view.value = {
      ...host,
      encounter: {
        ...host.encounter!,
        combatants: host.encounter!.combatants.map((c) =>
          c.creatureId === 'c1' ? { ...c, conditions: ['restrained'] } : c,
        ),
      },
    };
  });
  await act(() => button('Remove restrained').click());
  expect(sent).toEqual(
    [true, false].map((active) => ({
      type: 'SetCombatCondition',
      payload: {
        condition: 'restrained',
        targetId: 'c1',
        active,
        turnId: 45,
      },
    })),
  );
});

it('does not offer Dash or walking when Speed is zero after an attack', async () => {
  await mountFight((fight) => {
    Object.assign(fight.turn!, { speedFeet: 0, actionUsed: true, aimed: true, bonusUsed: true });
    fight.spells = [];
  });
  expect(button('Dash').disabled).toBe(true);
  expect(root.querySelector('.combat__status')?.textContent).toContain('Steady Aim · Speed 0');
  expect(root.textContent).toContain('No movement left');
  expect(root.textContent).not.toContain('Move or end');
});
it('targets an extended cast by name and never starts a cast from questions or uncertain targets', () => {
  const view = {
    seq: 31,
    you: { characterIds: ['p'] },
    creatures: [
      { entityId: 'p', name: 'Ava Marsh' },
      { entityId: 'h', name: 'Hilda Pike' },
    ],
    extendedBooks: [
      {
        characterId: 'p',
        spells: [
          { name: 'Prayer of Healing', id: 'prayer-of-healing', slots: [2], targets: ['p', 'h'] },
          { name: 'Mending', id: 'mending', slots: [0] },
          { name: 'Find Familiar', id: 'find-familiar', unavailable: 'Requires incense.' },
        ],
      },
    ],
  } as unknown as PlayerView;
  expect(combatOrder('I cast Prayer of Healing on myself and Hilda.', view)?.label).toContain(
    'Level 2 · Ava Marsh, Hilda Pike',
  );
  expect(combatOrder('I cast Prayer of Healing on myself and Hilda.', view)?.command).toMatchObject(
    {
      type: 'BeginCasting',
      payload: { seq: 31, characterId: 'p', choice: { targets: ['p', 'h'], level: 2 } },
    },
  );
  expect(combatOrder('I cast Mending on a 3-inch tear in my cloak.', view)?.command).toMatchObject({
    type: 'BeginCasting',
    payload: { choice: { inches: 3, spellId: 'mending' } },
  });
  expect(combatOrder('I cast Find Familiar.', view)?.label).toMatch(/incense/);
  for (const text of [
    'Can I cast Mending?',
    'I cast Prayer of Healing on me and me',
    'I cast Prayer of Healing on nobody',
    'I cast Mending on a 16-inch tear in the tent',
    'I cast Mending if the door is stuck.',
  ])
    expect(combatOrder(text, view)?.command).toBeUndefined();
});
it('keeps End turn available under paralysis without offering tactical actions', async () => {
  const sent = await mountFight((fight) => {
    fight.turn!.paralyzed = true;
    fight.attacks = [];
    fight.spells = [];
  });
  expect(root.querySelector('.combat__status')?.textContent).toContain('Paralyzed');
  expect(root.querySelector('.combat__extras')).toBeNull();
  await act(() => button('End turn').click());
  expect(sent).toEqual([{ type: 'EndTurn', payload: { characterId: 'c0', turnId: 45 } }]);
});
it('checks typed Long Rest boundaries and previews only the acting character’s changes (#734)', async () => {
  const combat = createCombatModel({ ui: createUiState(), submit: () => {} });
  const camp = {
    characterId: 'c0',
    hours: 4,
    rested: true,
    pending: { restId: 11, hours: 6 },
    preparation: {
      key: 'wizard.prepared' as const,
      ids: ['ward'],
      choices: [{ id: 'ward', name: 'Ward' }],
    },
    recovery: {
      exhaustion: 1,
      constitution: 2,
      missing: 0,
      dice: [
        { count: 3, left: 1, die: 6 },
        { count: 1, left: 0, die: 10 },
      ],
    },
  };
  const view = {
    seq: 33,
    you: { characterIds: ['c0', 'c1'], playerId: 'me' },
    camps: [camp],
    creatures: [
      { entityId: 'c1', controlledBy: 'me', temporaryHp: 24 },
      { entityId: 'c0', controlledBy: 'me', temporaryHp: 5 },
    ],
  } as unknown as PlayerView;
  const interrupted = {
    ...view,
    camps: [{ ...camp, pending: { ...camp.pending, interrupted: true } }],
  };
  const completion = 'I finish my Long Rest.';
  expect(combatOrder(completion, interrupted)).toEqual({
    kind: 'combat',
    label: 'Resume the interrupted Long Rest in Rest before finishing.',
  });
  const cancel = combatOrder('I cancel the Long Rest.', interrupted);
  expect(cancel?.label).toBe('Cancel Long Rest');
  expect(cancel?.command?.payload).toMatchObject({ action: 'cancel', restId: 11 });
  const duringShort = {
    ...view,
    camps: [
      {
        characterId: 'c0',
        hours: 4,
        rested: false,
        recovery: { ...camp.recovery, short: 'resting' as const },
      },
    ],
  };
  expect(combatOrder('I take a Long Rest.', duringShort)).toEqual({
    kind: 'combat',
    label: 'Finish or cancel your Short Rest first.',
  });
  const summary = '5 temporary HP expire · Restore 3 Hit Dice · Exhaustion 1 → 0';
  const finish = combatOrder(completion, view);
  expect(finish?.label).toBe(
    'Confirm 6 hours and recover · ' + summary + ' · Finish in Rest to apply spell changes.',
  );
  expect(finish?.command).toEqual({
    type: 'LongRest',
    payload: { action: 'finish', characterId: 'c0', seq: 33, restId: 11 },
  });
  await act(() => render(h(RestPanel, { camp, combat, seq: 33, temporaryHp: 5 }), root));
  expect(root.textContent).toContain('On completion · ' + summary);
  const updated = {
    ...camp,
    recovery: { ...camp.recovery, exhaustion: 0, dice: [{ count: 3, left: 3, die: 6 }] },
  };
  await act(() => render(h(RestPanel, { camp: updated, combat, seq: 34 }), root));
  expect(root.textContent).not.toContain('On completion');
  expect(combatOrder(completion, { ...view, camps: [updated], creatures: [] })?.label).toBe(
    'Confirm 6 hours and recover · Finish in Rest to apply spell changes.',
  );
});

it('shows the required duration including each interruption and the cost of recall', async () => {
  const combat = createCombatModel({ ui: createUiState(), submit: () => {} });
  const camp = { characterId: 'c0', rested: false, hours: 4 };
  await act(() =>
    render(
      h(RestPanel, {
        camp: { ...camp, pending: { restId: 1, hours: 5, interrupted: true } },
        combat,
        seq: 1,
      }),
      root,
    ),
  );
  expect(root.querySelector('h3')?.textContent).toContain('6 hours if resumed');
  expect(button('Finish Long Rest').disabled).toBe(true);
  await act(() =>
    render(
      h(RestPanel, { camp: { ...camp, pending: { restId: 1, hours: 6 } }, combat, seq: 2 }),
      root,
    ),
  );
  expect(root.querySelector('h3')?.textContent).toContain('6 hours required');
  expect(root.textContent).toContain('4 hours plus 2 hours for 2 interruptions');
  await act(() =>
    render(
      h(CompanionPanel, {
        companion: {
          characterId: 'c0',
          steps: [],
          turn: false,
          familiar: { spirit: 'fey', form: 'owl' },
        },
        view: { seq: 3 } as PlayerView,
        combat,
      }),
      root,
    ),
  );
  expect(root.textContent).toContain('within 30 ft. No incense or spell slot needed');
});
it('shows the five-foot familiar step separately from its cost and disables an over-budget direction', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const combat = createCombatModel({ ui, submit: (c) => sent.push(c) });
  const companion = {
    characterId: 'c0',
    entityId: 'pet',
    steps: ['south'],
    speed: 5,
    turn: true,
    feet: 5,
    familiar: { form: 'owl', spirit: 'fey' } as const,
    stepCosts: [
      { direction: 'east', feet: 10 },
      { direction: 'south', feet: 5 },
    ],
  };
  const view = {
    seq: 13,
    you: { characterIds: ['c0'] },
    creatures: [
      { entityId: 'c0', name: 'Owner' },
      { entityId: 'pet', name: 'Owl' },
    ],
    objects: [],
    companions: [companion],
  } as unknown as PlayerView;
  await act(() => render(h(CompanionPanel, { companion, view, combat }), root));
  const east = root.querySelector<HTMLButtonElement>('button[aria-label^="Move familiar east"]')!;
  expect(east.disabled).toBe(true);
  expect(east.getAttribute('aria-label')).toContain('5 ft · costs 10 ft · not enough movement');
  expect(east.textContent).toContain('10 ft');
  const south = button('Move familiar south 5 ft · costs 5 ft');
  expect(south.disabled).toBe(false);
  await act(() => south.click());
  expect(sent).toEqual([
    {
      type: 'FamiliarOrder',
      payload: { seq: 13, characterId: 'c0', action: 'move', direction: 'south' },
    },
  ]);
  const blocked = combatOrder('I send my owl east.', view);
  expect(blocked?.command).toBeUndefined();
  expect(blocked?.label).toContain('first step costs 10 ft');
  expect(combatOrder('I send my owl south.', view)?.label).toContain('costs 5 ft');
});
it('offers a priced route past allies separately from a single familiar step (#426)', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const combat = createCombatModel({ ui, submit: (c) => sent.push(c) });
  const companion = {
    characterId: 'c0',
    entityId: 'pet',
    steps: [],
    speed: 15,
    turn: true,
    feet: 5,
    familiar: { form: 'owl', spirit: 'fey' } as const,
    passages: [{ direction: 'east', distance: 10, cost: 15 }],
  };
  const view = {
    seq: 13,
    you: { characterIds: ['c0'] },
    creatures: [
      { entityId: 'c0', name: 'Owner' },
      { entityId: 'pet', name: 'Owl' },
    ],
    objects: [],
    companions: [companion],
  } as unknown as PlayerView;
  await act(() => render(h(CompanionPanel, { companion, view, combat }), root));
  expect(button('Move familiar east 5 ft').disabled).toBe(true);
  const pass = button('Pass allies · east 10 ft · costs 15 ft');
  await act(() => pass.click());
  const typed = combatOrder('I send my owl 10 feet east.', view);
  expect(typed?.label).toContain('costs 15 ft');
  expect(typed?.command).toEqual({
    type: 'FamiliarOrder',
    payload: { characterId: 'c0', seq: 13, action: 'move', direction: 'east', feet: 10 },
  });
  expect(sent).toEqual([typed!.command]);
  expect(combatOrder('I send my owl east.', view)?.command).toBeUndefined();
});
it('separates referee follow-ups from declarations for the player and familiar', () => {
  const view = {
    seq: 12,
    you: { characterIds: ['c0'] },
    creatures: [
      { entityId: 'c0', name: 'Owner' },
      { entityId: 'familiar-1', name: 'fey owl' },
    ],
    objects: [],
    camps: [{ characterId: 'c0', rested: false, hours: 4 }],
    companions: [
      {
        characterId: 'c0',
        entityId: 'familiar-1',
        steps: ['east'],
        speed: 60,
        familiar: { form: 'owl', spirit: 'fey' },
      },
    ],
  } as unknown as PlayerView;
  expect(combatOrder('I take a Long Rest.', view)?.command).toEqual({
    type: 'LongRest',
    payload: { characterId: 'c0', seq: 12, action: 'begin' },
  });
  expect(combatOrder('I send my owl 10 feet east.', view)?.command).toMatchObject({
    type: 'FamiliarOrder',
    payload: { action: 'move', direction: 'east', feet: 10 },
  });
  expect(combatOrder('I send my owl west.', view)?.command).toBeUndefined();
  expect(combatOrder('Do I move my owl east?', view)?.command).toBeUndefined();
  for (const text of [
    'Aldric, where is my familiar now and how do I move it or make it attack?',
    'Aldric, where is my owl now?',
    'Aldric, can I recall my fey owl?',
    "Aldric, I've had two interruptions. How long is my Long Rest now?",
    'Aldric, after that Long Rest can I summon another owl for free, and how long was my rest?',
  ]) {
    expect(suggestIntent(text, view)).toEqual({ intentType: 'talk', targetIds: [] });
  }
});
it.each(['Blindness', 'Deafness'])(
  'accepts %s by initiative number with an explicit choice',
  async (name) => {
    const sent = await mountFight((fight) => {
      fight.spells = [
        {
          ...fight.spells![1]!,
          name: 'Blindness/Deafness',
          level: 2,
          slots: [2],
          kind: 'condition',
          id: 'blindness-deafness',
          targets: ['c1', 'c2'],
        },
      ];
    });
    await draft('I cast ' + name + ' on slot 2.');
    const effect = name === 'Blindness' ? 'Blinded' : 'Deafened';
    expect(root.textContent).toContain('Blindness/Deafness · ' + effect + ' · Level 2 → Wolf · 2');
    await act(() => button('Cast').click());
    expect(sent).toMatchObject([
      {
        type: 'CombatAction',
        payload: {
          targetId: 'c1',
          spellId: 'blindness-deafness',
          detail: name === 'Blindness' ? 'blinded' : 'deafened',
        },
      },
    ]);
  },
);

it('addresses the referee about the familiar and selects only a single legal Help target', () => {
  const companion = {
    characterId: 'c0',
    entityId: 'owl',
    turn: true,
    familiar: { form: 'owl', spirit: 'fey' },
    helpTargets: ['a', 'b'],
  };
  const view = {
    seq: 40,
    you: { characterIds: ['c0'] },
    companions: [companion],
    creatures: [
      { entityId: 'owl', name: 'Owl' },
      { entityId: 'a', name: 'Giant rat' },
      { entityId: 'b', name: 'Giant rat' },
    ],
    encounter: {
      turn: { creatureId: 'owl' },
      combatants: [{ creatureId: 'owl' }, { creatureId: 'a' }, { creatureId: 'b' }],
    },
  } as unknown as PlayerView;
  const result =
    'Aldric, did I miss the rat? Does the owl still give me Advantage for my next attack?';
  expect(suggestIntent(result, view)).toEqual({ intentType: 'talk', targetIds: [] });
  const question = 'Aldric, can my familiar use Help on its turn to distract the rat?';
  expect(suggestIntent(question, view)).toEqual({ intentType: 'talk', targetIds: [] });
  expect(combatOrder(question, view)?.command).toBeUndefined();
  for (const text of [
    'Aldric, can my owl distract a rat with Help now? Which target?',
    'Aldric, my owl used Help. Can my familiar attack or Dodge now?',
    'Aldric, my bat used Help. Can my familiar attack or Dodge now?',
    'Aldric, can my fey bat move north to distract a rat?',
    'Aldric, my cat used Help. Can my cat retreat?',
    'Aldric, what did that rat roll on its saving throw?',
    'Aldric, did my target save?',
    'Aldric, if I use Steady Aim now, which weapons can I use for Sneak Attack and on whom?',
    'Aldric, I used Steady Aim. Can I move or shoot, and who can I Sneak Attack now?',
    'Aldric, what was the DC?',
  ]) {
    expect(suggestIntent(text, view)).toEqual({ intentType: 'talk', targetIds: [] });
    expect(combatOrder(text, view)?.command).toBeUndefined();
  }
  expect(combatOrder('My owl distracts the rat.', view)?.command).toBeUndefined();
  expect(combatOrder('My owl attacks the rat.', view)?.command).toBeUndefined();
  expect(combatOrder('My owl distracts slot 1.', view)?.command).toBeUndefined();
  const command = {
    type: 'FamiliarOrder',
    payload: { action: 'help', targetId: 'b', seq: 40, characterId: 'c0' },
  };
  expect(combatOrder('My owl distracts slot three.', view)?.command).toEqual(command);
  companion.helpTargets = ['b'];
  expect(combatOrder('I tell my owl to distract the rat.', view)?.command).toEqual(command);
  companion.turn = false;
  expect(combatOrder('My owl distracts slot 3.', view)?.command).toBeUndefined();
});
it('shows missing HP before Healing Word and ignores temporary HP (#631)', async () => {
  const sent = await mountFight((f) => {
    f.combatants[0]!.hitPoints = { current: 14, maximum: 21, temporary: 12 };
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Healing Word').click());
  expect(button('Cast Healing Word on Hero · 1 · Missing 7 HP').disabled).toBe(false);
  await act(() => button('Spellbook').click());
  await draft('I cast Healing Word on myself');
  expect(root.textContent).toContain('Hero · 1 · Missing 7 HP');
  expect(sent).toEqual([]);
});
it('clicks and declares the same familiar delivery, keeping direct casts free of Reaction cost', async () => {
  const ui = createUiState();
  const sent = await mountFight((fight) => {
    fight.combatants[2]!.side = 'party';
    fight.combatants[2]!.hitPoints = { current: 5, maximum: 10 };
    fight.spells!.push({
      ...fight.spells![2]!,
      id: 'cure-wounds',
      name: 'Cure Wounds',
      bonus: false,
      rangeFeet: 5,
      targets: ['c0', 'c2'],
      directTargets: ['c0'],
      familiarTargets: ['c0', 'c2'],
    });
  }, ui);
  const view = ui.view.value!;
  view.companions = [
    {
      characterId: 'c0',
      entityId: 'pet',
      familiar: { form: 'owl', spirit: 'fey' },
      turn: false,
      steps: [],
      senses: {
        available: true,
        active: false,
        special: 'Darkvision 120 ft',
        canSee: true,
        canHear: true,
      },
    },
  ];
  await act(() => {
    ui.view.value = { ...view };
  });
  expect(root.querySelector('.combat--active .familiar-senses')).toBeNull();
  expect(button('Share senses · Bonus Action').disabled).toBe(false);
  const cast = (line: string) => combatOrder(line, view)?.command;
  expect(cast("I look through my owl's eyes.")).toMatchObject({
    type: 'FamiliarOrder',
    payload: { action: 'senses' },
  });
  expect(cast('I cast Cure Wounds on myself.')?.payload).not.toHaveProperty('viaFamiliar');
  expect(cast('I cast Cure Wounds on myself through my bat.')).toBeUndefined();
  expect(cast('Can I cast Cure Wounds on myself through my owl?')).toBeUndefined();
  expect(cast('I cast Cure Wounds on myself through my owl.')?.payload).toMatchObject({
    viaFamiliar: true,
  });
  const spells = view.encounter!.spells!;
  const limited = spells.map((spell) =>
    spell.id === 'cure-wounds' ? { ...spell, familiarTargets: ['c2'] } : spell,
  );
  await act(() => {
    ui.view.value = { ...view, encounter: { ...view.encounter!, spells: limited } };
  });
  await draft('I cast Cure Wounds on ally through my owl');
  expect(button('Hero · 1 · 0 ft · Familiar out of reach').disabled).toBe(true);
  expect(button('Familiar out of reach').disabled).toBe(true);
  await draft('');
  await act(() => {
    ui.view.value = { ...view };
  });
  await act(() => button('Spellbook').click());
  await act(() => button('Cure Wounds').click());
  await act(() => button('Wolf · 3 · 10 ft · Missing 5 HP · Via familiar · Reaction').click());
  expect(sent).toEqual([cast('I cast Cure Wounds on slot 3 through my owl.')]);
  expect(sent[0]?.payload).toMatchObject({ targetId: 'c2', viaFamiliar: true });
  expect(cast('I cast Cure Wounds on slot 3.')).toEqual(sent[0]);
});
it('shows the capped gain in Rest and sends only the slot and current sequence (#619)', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = {
    exhaustion: 0,
    constitution: 1,
    missing: 0,
    dice: [],
    magicSlots: [
      { level: 1, gain: 1 },
      { level: 3, gain: 2 },
    ],
  };
  const camp = { characterId: 'c0', rested: false, hours: 8, recovery };
  await act(() => render(h(RestPanel, { camp, combat, seq: 30 }), root));
  expect(root.textContent).toContain('Spend level 1 slot · +1 Sorcery Point');
  expect(root.textContent).not.toContain('Spend level 2 slot');
  expect(sent).toEqual([]);
  await act(() => button('Spend level 3 slot · +2 Sorcery Points').click());
  expect(sent).toEqual([
    {
      type: 'Recover',
      payload: {
        characterId: 'c0',
        seq: 30,
        slots: [3],
        action: 'font-of-magic',
      },
    },
  ]);
});
it('offers Font of Magic even after spending both actions and casting (#619)', async () => {
  const sent = await mountFight((f) => {
    f.turn!.magicSlots = [{ level: 2, gain: 1 }];
    f.turn!.actionUsed = true;
    f.turn!.bonusUsed = true;
    f.turn!.slotUsed = true;
  });
  expect(root.textContent).toContain('Gains stop at your maximum.');
  await act(() => button('Spend level 2 slot · +1 Sorcery Point').click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: { characterId: 'c0', turnId: 45, fontSeq: 1, action: 'font-of-magic', level: 2 },
    },
  ]);
});

it('chooses exactly one available slot for Font of Inspiration between rests (#590)', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = { exhaustion: 0, constitution: 1, missing: 0, dice: [], fontSlots: [1, 3] };
  const camp = { characterId: 'c0', rested: false, hours: 8, recovery };
  await act(() => render(h(RestPanel, { camp, combat, seq: 20 }), root));
  expect(root.textContent).toContain('Restore one Bardic Inspiration');
  expect(root.textContent).not.toContain('Spend level 2 slot');
  await act(() => button('Spend level 3 slot').click());
  expect(sent).toEqual([
    {
      type: 'Recover',
      payload: { characterId: 'c0', seq: 20, action: 'font-of-inspiration', slots: [3] },
    },
  ]);
  await act(() =>
    render(
      h(RestPanel, {
        camp: { ...camp, recovery: { ...recovery, fontSlots: undefined } },
        combat,
        seq: 21,
      }),
      root,
    ),
  );
  expect(root.textContent).not.toContain('Font of Inspiration');
});

it('offers the Font exchange with a spent action, Bonus Action and spell cast (#590)', async () => {
  const sent = await mountFight((f) => {
    f.turn!.fontSlots = [2];
    f.turn!.actionUsed = true;
    f.turn!.bonusUsed = true;
    f.turn!.slotUsed = true;
  });
  expect(root.textContent).toContain('No action or spell cast.');
  await act(() => button('Spend level 2 slot').click());
  expect(sent).toEqual([
    {
      type: 'CombatAction',
      payload: {
        characterId: 'c0',
        turnId: 45,
        action: 'font-of-inspiration',
        level: 2,
        fontSeq: 1,
      },
    },
  ]);
});

it('confirms a Magical Cunning rite without letting the client choose the count or level', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = {
    exhaustion: 0,
    constitution: 2,
    missing: 0,
    dice: [{ count: 5, left: 5, die: 8 }],
    cunning: { count: 1, level: 3 },
  };
  const camp = { characterId: 'c0', rested: false, hours: 8, recovery };
  await act(() => render(h(RestPanel, { camp, combat, seq: 18 }), root));
  expect(root.textContent).toContain('1 level 3 Pact Magic slot');
  await act(() => button('Confirm one-minute rite').click());
  expect(sent).toEqual([
    { type: 'Recover', payload: { characterId: 'c0', seq: 18, action: 'cunning' } },
  ]);
  const used = {
    ...camp,
    recovery: { ...recovery, cunning: { level: 3, count: 0, unavailable: 'Finish a Long Rest.' } },
  };
  await act(() => render(h(RestPanel, { camp: used, combat, seq: 19 }), root));
  expect(root.textContent).toContain('Finish a Long Rest.');
  expect(root.textContent).not.toContain('Confirm one-minute rite');
});
it('offers Sorcerous Restoration without forcing it at full HP', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = {
    short: 'spending' as const,
    exhaustion: 0,
    constitution: 2,
    missing: 0,
    dice: [{ count: 5, left: 5, die: 6 }],
    sorcery: { count: 2 },
  };
  const camp = { characterId: 'c0', rested: false, hours: 8, recovery };
  await act(() => render(h(RestPanel, { camp, combat, seq: 17 }), root));
  expect(sent).toEqual([]);
  await act(() => button('Regain 2 Sorcery Points').click());
  const used = {
    ...camp,
    recovery: { ...recovery, sorcery: { count: 0, unavailable: 'No further use.' } },
  };
  await act(() => render(h(RestPanel, { camp: used, combat, seq: 18 }), root));
  expect(root.textContent).toContain('No further use.');
  expect(root.textContent).not.toContain('Regain 2 Sorcery');
  await act(() => button('Done with Hit Dice · Finish recovery').click());
  expect(sent).toEqual([
    { type: 'Recover', payload: { characterId: 'c0', action: 'restore-sorcery', seq: 17 } },
    { type: 'Recover', payload: { characterId: 'c0', action: 'done', seq: 18 } },
  ]);
});

it('offers Arcane Recovery at full HP and sends one selection with the current sequence', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = {
    short: 'spending' as const,
    exhaustion: 0,
    constitution: 2,
    missing: 0,
    dice: [{ count: 3, left: 3, die: 6 }],
    arcane: { budget: 2, options: [[1], [1, 1], [2]] },
  };
  const camp = { characterId: 'c0', rested: false, hours: 4, recovery };
  await act(() => render(h(RestPanel, { camp, combat, seq: 21 }), root));
  expect(root.textContent).toContain('Combined level up to 2');
  expect(button('Restore level 2').disabled).toBe(false);
  await act(() => button('Restore level 1 + level 1').click());
  expect(sent).toEqual([
    { type: 'Recover', payload: { characterId: 'c0', action: 'arcane', seq: 21, slots: [1, 1] } },
  ]);
  const used = {
    ...camp,
    recovery: { ...recovery, arcane: { budget: 2, options: [], unavailable: 'Already used.' } },
  };
  await act(() => render(h(RestPanel, { camp: used, combat, seq: 22 }), root));
  expect(root.textContent).toContain('Already used.');
  expect(root.textContent).not.toContain('Restore level');
  await act(() => button('Done with Hit Dice · Finish recovery').click());
  expect(sent[1]).toEqual({
    type: 'Recover',
    payload: { characterId: 'c0', action: 'done', seq: 22 },
  });
});

it('shows the Wizard one swap, explains sheet-only choices and keeps declining separate', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const recovery = {
    short: 'spending' as const,
    exhaustion: 0,
    constitution: 2,
    missing: 0,
    dice: [],
    memorize: true as const,
  };
  const preparation = {
    key: 'wizard.prepared' as const,
    ids: ['shield'],
    choices: [
      { id: 'shield', name: 'Shield' },
      { id: 'sleep', name: 'Sleep', sheetOnly: true as const },
    ],
  };
  const camp = { characterId: 'c0', rested: false, hours: 4, recovery, preparation };
  await act(() => render(h(RestPanel, { camp, combat, seq: 22 }), root));
  const finish = () => button('Replace spell and finish recovery');
  expect(finish().disabled).toBe(true);
  const select = async (label: string, value: string) => {
    const field = root.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
    expect(field.options.length).toBe(2);
    await act(() => {
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  await select('Prepared spell to replace', 'shield');
  expect(finish().disabled).toBe(true);
  expect(root.textContent).toContain('Sleep · Sheet only');
  await select('Replacement from spellbook', 'sleep');
  expect(finish().disabled).toBe(false);
  await act(() => finish().click());
  await act(() => button('Done with Hit Dice · Finish without changing spells').click());
  expect(sent).toEqual([
    {
      type: 'Recover',
      payload: {
        characterId: 'c0',
        action: 'done',
        seq: 22,
        memorize: { from: 'shield', to: 'sleep' },
      },
    },
    { type: 'Recover', payload: { characterId: 'c0', action: 'done', seq: 22 } },
  ]);
});

it('prepares one replacement at the end of a Ranger Long Rest (#542)', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const preparation = {
    key: 'ranger.prepared' as const,
    limit: 1 as const,
    ids: ['cure-wounds', 'alarm'],
    choices: ['cure-wounds', 'alarm', 'lesser-restoration', 'goodberry'].map((id) => ({
      id,
      name: id,
      ...(id === 'goodberry' ? { sheetOnly: true as const } : {}),
    })),
  };
  const camp = {
    characterId: 'c0',
    rested: false,
    hours: 8,
    preparation,
    pending: { restId: 7, hours: 8 },
  };
  await act(() => render(h(RestPanel, { camp, combat, seq: 11 }), root));
  const pick = (index: number) =>
    root.querySelector<HTMLSelectElement>('[aria-label="Prepared spell ' + index + '"]')!;
  const select = async () =>
    act(() => {
      pick(1).value = 'lesser-restoration';
      pick(1).dispatchEvent(new Event('change', { bubbles: true }));
    });
  expect(root.textContent).toContain('Change up to one spell');
  expect(root.textContent).toContain('goodberry · Sheet only');
  await select();
  const blocked = (i: number) =>
    pick(i).querySelector<HTMLOptionElement>('[value="goodberry"]')!.disabled;
  expect(blocked(1)).toBe(false);
  expect(blocked(2)).toBe(true);
  await act(() => button('Keep current spells').click());
  expect(pick(1).value).toBe('cure-wounds');
  expect(blocked(2)).toBe(false);
  await select();
  expect(sent).toEqual([]);
  await act(() => button('Finish Long Rest').click());
  expect(sent).toEqual([
    {
      type: 'LongRest',
      payload: {
        characterId: 'c0',
        seq: 11,
        restId: 7,
        action: 'finish',
        preparation: { key: 'ranger.prepared', ids: ['lesser-restoration', 'alarm'] },
      },
    },
  ]);
});
it('limits Fighter practice, clears a draft and submits only the weapon choices at completion (#496)', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const practice = {
    ids: ['greatsword', 'flail', 'javelin'],
    limit: 1,
    choices: ['greatsword', 'flail', 'javelin', 'club', 'quarterstaff', 'greataxe', 'halberd'].map(
      (id, i) => ({
        id,
        name: id,
        mastery: (['graze', 'sap', 'slow', 'slow', 'topple', 'cleave', 'cleave'] as const)[i]!,
      }),
    ),
  };
  const camp = {
    characterId: 'c0',
    rested: false,
    hours: 8,
    practice,
    pending: { restId: 11, hours: 8 },
  };
  const gear = [
    { instanceId: 'weapon-1', item: 'greatsword', quantity: 1, equipped: false },
    { instanceId: 'weapon-2', item: 'javelin', quantity: 2, spent: 2, equipped: false },
  ];
  await act(() => render(h(RestPanel, { camp, combat, seq: 12 }), root));
  expect(root.textContent).not.toContain('Missing from your equipment.');
  expect(root.textContent).not.toContain(' · Carried');
  await act(() => render(h(RestPanel, { camp, combat, seq: 12, gear }), root));
  const pick = (i: number) =>
    root.querySelector<HTMLSelectElement>('[aria-label="Mastery weapon ' + i + '"]')!;
  const drill = async (weapon = 'quarterstaff') =>
    act(() => {
      pick(1).value = weapon;
      pick(1).dispatchEvent(new Event('change', { bubbles: true }));
    });
  expect(pick(1).value).toBe('greatsword');
  const note = (i: number) =>
    root.querySelector('#' + pick(i).getAttribute('aria-describedby'))?.textContent;
  expect(pick(1).selectedOptions[0]?.textContent).toContain('Carried');
  expect(note(1)).toContain('Choose Graze');
  expect(note(1)).not.toContain('Missing');
  expect(note(3)).toContain('Missing from your equipment.');
  expect(note(3)).toContain('Choose Slow');
  expect(pick(2).querySelector<HTMLOptionElement>('[value="greatsword"]')!.disabled).toBe(true);
  for (const weapon of ['greataxe', 'halberd']) {
    await drill(weapon);
    expect(pick(1).value).toBe(weapon);
    expect(pick(1).querySelector('option[value="' + weapon + '"]')?.textContent).toBe(
      weapon + ' · cleave',
    );
    expect(note(1)).toContain('Missing from your equipment.');
    expect(note(1)).toContain('Before a direct attack, choose a second foe');
    await act(() => button('Keep current training').click());
    expect(pick(1).value).toBe('greatsword');
  }
  await drill();
  expect(pick(2).querySelector<HTMLOptionElement>('[value="club"]')!.disabled).toBe(true);
  expect(note(1)).toContain('Missing from your equipment.');
  expect(note(1)).toContain('Constitution save');
  await act(() => button('Keep current training').click());
  expect(pick(1).value).toBe('greatsword');
  expect(note(1)).toContain('Choose Graze');
  expect(note(1)).not.toContain('Missing');
  await drill();
  expect(sent).toEqual([]);
  await act(() => button('Finish Long Rest').click());
  expect(sent).toEqual([
    {
      type: 'LongRest',
      payload: {
        characterId: 'c0',
        seq: 12,
        action: 'finish',
        restId: 11,
        masteryWeapons: ['quarterstaff', 'flail', 'javelin'],
      },
    },
  ]);
});
it('keeps a spell memorized during a resumed Long Rest when finishing without further edits', async () => {
  const sent: CommandInput[] = [];
  const combat = createCombatModel({ ui: createUiState(), submit: (c) => sent.push(c) });
  const pending = { restId: 21, hours: 5 };
  const preparation = {
    key: 'wizard.prepared' as const,
    ids: ['shield'],
    choices: [
      { id: 'shield', name: 'Shield' },
      { id: 'sleep', name: 'Sleep', sheetOnly: true as const },
      { id: 'web', name: 'Web', sheetOnly: true as const },
    ],
  };
  const recovery = {
    short: 'spending' as const,
    exhaustion: 0,
    constitution: 2,
    missing: 0,
    dice: [],
    memorize: true as const,
  };
  const camp = { characterId: 'c0', rested: false, hours: 4, recovery, preparation, pending };
  await act(() => render(h(RestPanel, { camp, combat, seq: 21 }), root));
  const pick = async (selector: string, value: string) => {
    const field = root.querySelector<HTMLSelectElement>(selector)!;
    await act(() => {
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  const long = 'details select';
  await pick(long, 'web');
  await act(() =>
    render(
      h(RestPanel, {
        camp: { ...camp, preparation: { ...preparation, ids: ['shield'] } },
        combat,
        seq: 22,
      }),
      root,
    ),
  );
  expect(root.querySelector<HTMLSelectElement>(long)?.value).toBe('web');
  await pick('select[aria-label="Prepared spell to replace"]', 'shield');
  await pick('select[aria-label="Replacement from spellbook"]', 'sleep');
  await act(() => button('Replace spell and finish recovery').click());
  expect(sent[0]).toMatchObject({
    type: 'Recover',
    payload: { action: 'done', memorize: { from: 'shield', to: 'sleep' } },
  });
  const updated = {
    ...camp,
    recovery: { exhaustion: 0, constitution: 2, missing: 0, dice: [] },
    preparation: { ...preparation, ids: ['sleep'] },
  };
  await act(() => render(h(RestPanel, { camp: updated, combat, seq: 23 }), root));
  expect(root.querySelector<HTMLSelectElement>(long)?.value).toBe('sleep');
  await act(() => button('Finish Long Rest').click());
  expect(sent[1]).toEqual({
    type: 'LongRest',
    payload: { characterId: 'c0', seq: 23, action: 'finish', restId: 21 },
  });
});

it('validates an own Hit Die and sends one result before offering another', async () => {
  const ui = createUiState(),
    sent: CommandInput[] = [];
  const combat = createCombatModel({ ui, submit: (c) => sent.push(c) });
  const camp = {
    characterId: 'c0',
    rested: false,
    hours: 8,
    recovery: {
      exhaustion: 2,
      short: 'spending' as const,
      constitution: 2,
      missing: 8,
      dice: [
        { count: 2, left: 1, die: 6 },
        { count: 1, left: 1, die: 10 },
      ],
    },
  };
  ui.view.value = {
    you: { characterIds: ['c0'] },
    camps: [camp],
    seq: 41,
  } as unknown as PlayerView;
  const order = (line: string) => combatOrder(line, ui.view.value!)?.command;
  expect(order('I spend a Hit Die.')).toBeUndefined();
  expect(order('I spend a d10 Hit Die.')?.payload).toMatchObject({ die: 10 });
  expect(combatOrder('I spend a d10 Hit Die.', ui.view.value)?.label).toBe(
    'Spend 1d10 · Virtual roll · Restore 3–8 HP · To enter your own roll, use Rest.',
  );
  await act(() => render(h(RestPanel, { camp, combat, seq: 41 }), root));
  const own = root.querySelector<HTMLInputElement>('input[placeholder="Virtual"]')!;
  const preview = (die: number) => root.querySelector('#hit-die-' + die)?.textContent;
  expect(preview(6)).toBe('Virtual roll · Restore 3–8 HP');
  expect(button('Spend 1d6 · 1 left').getAttribute('aria-describedby')).toBe('hit-die-6');
  for (const invalid of ['-', '1e', ' ', '0', '0x5', '1.5', '1e0', '11']) {
    await act(() => {
      own.value = invalid;
      own.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(own.value).toBe(invalid);
    expect(button('Spend 1d6 · 1 left').disabled).toBe(true);
    expect(button('Spend 1d10 · 1 left').disabled).toBe(true);
    expect(preview(10)).toContain('Enter a whole number from 1 to 10');
  }
  expect(sent).toHaveLength(0);
  await act(() => {
    own.value = '7';
    own.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(button('Spend 1d6 · 1 left').disabled).toBe(true);
  expect(preview(6)).toContain('Enter a whole number from 1 to 6');
  expect(preview(10)).toBe('Own roll 7 · Restore 8 HP');
  await act(() => button('Spend 1d10 · 1 left').click());
  expect(sent).toEqual([
    {
      type: 'Recover',
      payload: { characterId: 'c0', seq: 41, action: 'spend', die: 10, manual: 7 },
    },
  ]);
  expect(own.value).toBe('');
  const next = {
    ...camp,
    recovery: {
      ...camp.recovery,
      constitution: -3,
      dice: [
        { count: 2, left: 1, die: 6 },
        { count: 1, left: 0, die: 10 },
      ],
    },
  };
  await act(() => render(h(RestPanel, { camp: next, combat, seq: 42 }), root));
  expect(preview(6)).toBe('Virtual roll · Restore 1–3 HP');
  expect(preview(10)).toBe('No dice left');
  expect(button('Spend 1d10 · 0 left').disabled).toBe(true);
  await act(() => button('Spend 1d6 · 1 left').click());
  expect(sent[1]).toEqual({
    type: 'Recover',
    payload: { characterId: 'c0', seq: 42, action: 'spend', die: 6 },
  });
});
