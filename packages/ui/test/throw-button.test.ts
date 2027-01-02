// @vitest-environment happy-dom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { ThrowButton } from '../src/components/ThrowButton';
import type { PlayerView } from '@btb/protocol';
import { createPlayModel, type CommandInput, type CupMotion } from '../src/view-models/play';
import { createUiState } from '../src/view-models/ui-state';

const root = document.createElement('div');
afterEach(async () => {
  await act(() => render(null, root));
  root.remove();
});
async function show(floor = false) {
  document.body.append(root);
  const submit = vi.fn<(motion?: CupMotion) => void>();
  await act(() => render(h(ThrowButton, { floor, submit }), root));
  const button = root.querySelector('button')!;
  const cup = root.querySelector<HTMLElement>('.roll__cup')!;
  const held = new Set<number>();
  button.setPointerCapture = (id) => {
    held.add(id);
  };
  button.hasPointerCapture = (id) => held.has(id);
  button.releasePointerCapture = (id) => {
    held.delete(id);
  };
  const send = (type: string, x = 100, id = 3, buttonIndex = 0) => {
    button.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: id,
        pointerType: 'mouse',
        isPrimary: true,
        button: buttonIndex,
        clientX: x,
        clientY: 90,
      }),
    );
  };
  const click = () => button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
  return { submit, button, cup, held, send, click };
}

it('leans briefly in either direction and keeps the original gesture outside the viewport (#528)', async () => {
  const t = await show();
  vi.useFakeTimers();
  try {
    t.send('pointerdown');
    t.send('pointermove', 450);
    const lean = () => t.cup.style.getPropertyValue('--cup-lean');
    expect(lean()).toBe('12deg');
    t.send('pointermove', -40);
    expect(lean()).toBe('-12deg');
    expect(t.cup.style.getPropertyValue('--cup-x')).toBe('-40px');
    expect(t.cup.style.getPropertyValue('--cup-y')).toBe('90px');
    vi.advanceTimersByTime(150);
    expect(lean()).toBe('');
    expect(t.cup.hidden).toBe(false);
    expect(t.submit).not.toHaveBeenCalled();
    t.send('pointermove', -90);
    t.send('pointerup', -90);
    expect(lean()).toBe('');
    expect(t.submit).toHaveBeenCalledOnce();
    expect(t.submit.mock.calls[0]![0]!.at(-1)).toMatchObject({ x: -0.19, z: 0 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it('keeps pointer capture through a fresh view of the same check and submits once (#798)', async () => {
  const ui = createUiState();
  const check = (seq: number) =>
    ({
      seq,
      sessionId: 'session',
      adventureId: 'test',
      you: { playerId: 'p1' },
      adjudication: {
        adjudicationId: 7,
        actorId: 'hero',
        status: 'awaiting-roll',
        roll: {
          ability: 'charisma',
          deadlineAt: 1000 + seq,
          yours: true,
          request: {
            purpose: 'ability-check',
            terms: [{ count: 1, sides: 20 }],
            modifiers: [],
          },
        },
      },
    }) as unknown as PlayerView;
  ui.view.value = check(1);
  const submit = vi.fn<(command: CommandInput, motion?: CupMotion) => void>();
  const play = createPlayModel({
    ui,
    hostNow: () => 0,
    submit,
    glass: { available: () => true, submit },
  });
  const t = await show();
  const draw = () =>
    act(() => render(h(ThrowButton, { floor: false, submit: play.rollOnGlass.value! }), root));
  await draw();
  t.send('pointerdown');
  t.send('pointermove', 160);
  ui.view.value = check(2);
  await draw();
  expect(t.held.has(3)).toBe(true);
  expect(t.cup.hidden).toBe(false);
  t.send('pointerup', 210);
  t.click();
  expect(submit).toHaveBeenCalledOnce();
  expect(submit.mock.calls[0]![0]).toEqual({
    type: 'RollCheck',
    payload: { adjudicationId: 7, input: { method: 'virtual' } },
  });
  expect(submit.mock.calls[0]![1]?.at(-1)).toMatchObject({ x: 0.11, z: 0 });
});

it('carries one covered cup and releases once despite a follow-up click', async () => {
  const t = await show();
  t.send('pointerdown', 100, 3, 2);
  expect(t.held.size).toBe(0);
  t.send('pointerdown');
  t.send('pointermove', 160, 7);
  expect(t.cup.hidden).toBe(true);
  for (let x = 101; x <= 180; x++) t.send('pointermove', x);
  expect(t.cup.hidden).toBe(false);
  t.send('pointerup', 180, 7);
  expect(t.submit).not.toHaveBeenCalled();
  t.send('pointerup', 200);
  t.click();
  expect(t.held.size).toBe(0);
  expect(t.cup.hidden).toBe(true);
  expect(t.submit).toHaveBeenCalledOnce();
  const samples = t.submit.mock.calls[0]![0]!;
  expect(samples).toHaveLength(32);
  expect(samples.at(-1)).toMatchObject({ x: 0.1, z: 0 });
  t.button.click();
  expect(t.submit).toHaveBeenCalledTimes(2);
  expect(t.submit).toHaveBeenLastCalledWith();
});
it.each([
  'Escape',
  'blur',
  'pointercancel',
  'lostpointercapture',
  'visibilitychange',
  'new prompt',
  'unmount',
])('cancels on %s without a roll', async (reason) => {
  const t = await show();
  t.send('pointerdown');
  t.send('pointermove', 180);
  const next = vi.fn();
  if (reason === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  else if (reason === 'blur') window.dispatchEvent(new Event('blur'));
  else if (reason === 'visibilitychange') document.dispatchEvent(new Event(reason));
  else if (reason === 'new prompt')
    await act(() => render(h(ThrowButton, { floor: false, submit: next }), root));
  else if (reason === 'unmount') await act(() => render(null, root));
  else t.send(reason);
  t.send('pointerup', 200);
  t.click();
  expect(t.held.size).toBe(0);
  expect(t.cup.hidden).toBe(true);
  expect(t.submit).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
});
it.each([false, true])(
  'retains a native click and a small amount of pointer drift, floor %s',
  async (floor) => {
    const t = await show(floor);
    t.send('pointerdown');
    t.send('pointermove', floor ? 180 : 103);
    expect(t.cup.hidden).toBe(true);
    t.send('pointerup', 103);
    t.click();
    expect(t.submit).toHaveBeenCalledExactlyOnceWith();
  },
);
