// @vitest-environment happy-dom
import type { PlayerView } from '@btb/protocol';
import { h, render } from 'preact';
import { expect, it, vi } from 'vitest';
import { SurvivalPanel } from '../src/components/SurvivalPanel';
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
