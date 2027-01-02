// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import { h, render } from 'preact';
import { expect, it, vi } from 'vitest';
import { SurvivalPanel } from '../src/components/SurvivalPanel';
it('offers healing points only to the controller between fights and resets the choice on a new view (#628)', async () => {
  const root = document.createElement('div');
  const survival = vi.fn();
  const actor = {
    name: 'Helper',
    entityId: 'helper',
    controlledBy: 'host',
    healingTouch: { pool: 7, targets: [{ targetId: 'ally', limit: 3 }] },
  };
  const draw = (seq: number, playerId = 'host', fight = false) =>
    render(
      h(SurvivalPanel, {
        combat: { survival },
        view: {
          seq,
          you: { playerId },
          encounter: fight ? {} : null,
          creatures: [actor, { entityId: 'ally', name: 'Patient' }],
        } as unknown as PlayerView,
      }),
      root,
    );
  draw(41, 'guest');
  expect(root.querySelector('button')).toBeNull();
  draw(41, 'host', true);
  expect(root.querySelector('button')).toBeNull();
  draw(41);
  expect(root.textContent).toContain('Lay On Hands · 7 points left');
  const select = root.querySelector('select')!;
  expect(select.options).toHaveLength(3);
  select.value = '3';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await Promise.resolve();
  expect(survival).not.toHaveBeenCalled();
  expect(root.textContent).toContain('Spend 3 points · Heal Patient');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenCalledWith({
    action: 'lay-on-hands',
    characterId: 'helper',
    targetId: 'ally',
    heal: 3,
    seq: 41,
  });
  draw(42);
  expect(root.textContent).toContain('Spend 1 point · Heal Patient');
  render(null, root);
});

it('offers a cantrip at a distance only to its controller outside initiative (#639)', () => {
  const root = document.createElement('div'),
    survival = vi.fn();
  const draw = (playerId: string, fight = false) =>
    render(
      h(SurvivalPanel, {
        combat: { survival },
        view: {
          seq: 42,
          you: { playerId },
          encounter: fight ? {} : null,
          creatures: [
            { entityId: 'helper', controlledBy: 'host', name: 'Healer' },
            {
              entityId: 'patient',
              name: 'Patient',
              controlledBy: 'guest',
              survival: { status: 'dying', successes: 0, failures: 1 },
              spareRescuers: ['helper'],
            },
          ],
        } as unknown as PlayerView,
      }),
      root,
    );
  draw('guest');
  expect(root.querySelector('button')).toBeNull();
  draw('host', true);
  expect(root.querySelector('button')).toBeNull();
  draw('host');
  expect(root.querySelectorAll('button')).toHaveLength(1);
  expect(root.textContent).toContain('Healer · Spare the Dying · Stabilize at 0 HP');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenCalledWith({
    seq: 42,
    characterId: 'helper',
    targetId: 'patient',
    action: 'spare-the-dying',
  });
  render(null, root);
});

it('shows each available First aid roll and keeps the command tied to that seat (#747)', () => {
  const root = document.createElement('div');
  const survival = vi.fn();
  const request = {
    purpose: 'ability-check',
    terms: [
      { count: 2, sides: 20, keep: { count: 1, which: 'lowest' } },
      { count: 1, sides: 4 },
    ],
    modifiers: [
      { label: 'Wisdom', value: 3 },
      { label: 'Exhaustion 1', value: -2 },
    ],
    edges: [{ label: 'Poisoned', effect: 'disadvantage' }],
  };
  const patient = {
    entityId: 'down',
    name: 'Scout',
    controlledBy: 'guest',
    survival: { status: 'dying', successes: 0, failures: 1 },
  };
  const draw = (playerId: string, options: object, inCombat = false) => {
    const view = {
      seq: 8,
      you: { playerId },
      encounter: inCombat ? {} : null,
      creatures: [
        { ...patient, ...options },
        { entityId: 'a', name: 'Ally' },
        { entityId: 'b', name: 'Medic' },
      ],
    } as unknown as PlayerView;
    render(h(SurvivalPanel, { view, combat: { survival } }), root);
  };
  draw(
    'host',
    {
      rescuers: ['a', 'b'],
      medicineChecks: [
        { rescuerId: 'b', request },
        { rescuerId: 'a', request: { terms: [{ count: 1, sides: 20 }], modifiers: [] } },
      ],
    },
    true,
  );
  const buttons = root.querySelectorAll('button');
  expect(buttons[0]!.textContent).toContain('Ally · Stabilize · Medicine DC 10 · Action · 1d20 +0');
  expect(buttons[0]!.textContent).not.toContain('Guidance');
  expect(buttons[1]!.textContent).toContain(
    '2d20 (keep lowest 1) + 1d4 +1 · Wisdom +3, Exhaustion 1 −2, Guidance d4 · Disadvantage (Poisoned)',
  );
  buttons[1]!.click();
  expect(survival).toHaveBeenLastCalledWith({
    seq: 8,
    action: 'stabilize',
    characterId: 'b',
    targetId: 'down',
  });
  const options = {
    canResolveSurvival: true,
    deathSave: {
      terms: [{ count: 1, sides: 20 }],
      modifiers: [{ label: 'Exhaustion 1', value: -2 }],
    },
  };
  draw('host', options);
  expect(root.textContent).not.toContain('DC 10');
  draw('guest', options);
  expect(root.textContent).toContain('Roll next death save · DC 10 · 1d20 −2 · Exhaustion 1 −2');
  expect(root.textContent).toContain('Natural 1 counts as two failures. Natural 20 restores 1 HP.');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenLastCalledWith({ seq: 8, characterId: 'down', action: 'death-save' });
  render(null, root);
});

it('sends the projected rescuer and sequence and offers recovery only to the owner', () => {
  const root = document.createElement('div');
  const survival = vi.fn();
  const patient = {
    entityId: 'down',
    controlledBy: 'guest',
    name: 'Patient',
    survival: { status: 'dying', successes: 1, failures: 2 },
    rescuers: ['helper'],
  };
  const view = {
    seq: 42,
    you: { playerId: 'host' },
    creatures: [patient, { entityId: 'helper', name: 'Ally' }],
    encounter: {},
  } as unknown as PlayerView;
  const draw = (v: PlayerView) => render(h(SurvivalPanel, { view: v, combat: { survival } }), root);
  draw(view);
  expect(root.textContent).toContain('2/3 failures');
  expect(root.querySelectorAll('button')).toHaveLength(1);
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenCalledWith({
    action: 'stabilize',
    characterId: 'helper',
    targetId: 'down',
    seq: 42,
  });
  const withKit = (kitSpent: number) =>
    ({
      ...view,
      creatures: [
        patient,
        {
          entityId: 'helper',
          name: 'Ally',
          gear: [{ item: 'healers-kit', quantity: 1, kitSpent }],
        },
      ],
    }) as unknown as PlayerView;
  draw(withKit(9));
  expect(root.querySelectorAll('button')).toHaveLength(2);
  expect(root.textContent).toContain('Healer’s Kit (1 left) · No check · Utilize action');
  expect(root.textContent).toContain('Medicine DC 10');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenLastCalledWith({
    action: 'use-kit',
    characterId: 'helper',
    targetId: 'down',
    seq: 42,
  });
  const fast = withKit(9);
  draw({
    ...fast,
    creatures: [
      { ...fast.creatures[0]!, rescuers: [], fastKitRescuers: ['helper'] },
      fast.creatures[1]!,
    ],
  });
  expect(root.querySelectorAll('button')).toHaveLength(1);
  expect(root.textContent).toContain('Fast Hands · Bonus Action');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenLastCalledWith({
    action: 'fast-kit',
    characterId: 'helper',
    targetId: 'down',
    seq: 42,
  });
  draw(withKit(10));
  expect(root.querySelectorAll('button')).toHaveLength(1);
  expect(root.textContent).not.toContain('Healer’s Kit');
  expect(root.textContent).toContain('Medicine DC 10');
  const stable = {
    ...patient,
    rescuers: [],
    survival: { status: 'stable', hours: 3 },
    canResolveSurvival: true,
  };
  const after = { ...view, encounter: null, creatures: [stable] } as unknown as PlayerView;
  draw(after);
  expect(root.querySelector('button')).toBeNull();
  draw({ ...after, you: { ...after.you, playerId: 'guest' } });
  expect(root.textContent).toContain('Confirm 3 h');
  root.querySelector('button')!.click();
  expect(survival).toHaveBeenLastCalledWith({ action: 'wake', characterId: 'down', seq: 42 });
  render(null, root);
});
