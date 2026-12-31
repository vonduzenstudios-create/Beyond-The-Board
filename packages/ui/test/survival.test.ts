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
