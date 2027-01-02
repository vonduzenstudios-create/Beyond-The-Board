// @vitest-environment happy-dom
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import type { PlayerView } from '@btb/protocol';
import { Dictation } from '../src/components/Dictation';
import { createUiState } from '../src/view-models/ui-state';
import { createPlayModel } from '../src/view-models/play';

// Browser callbacks only. No audio device, recognition service or server.
class Recognition {
  static last: Recognition | undefined;
  onresult?: (event: { results: { transcript: string }[][] }) => void;
  onerror?: (event: { error: string }) => void;
  onend?: () => void;
  aborted = false;
  start() {
    Recognition.last = this;
  }
  abort() {
    this.aborted = true;
    this.onend?.();
  }
  result(transcript: string) {
    this.onresult?.({ results: [[{ transcript }]] });
  }
}

const root = document.createElement('div');
afterEach(() => {
  render(null, root);
  root.remove();
  Recognition.last = undefined;
  vi.unstubAllGlobals();
});

async function mount(browser = Recognition) {
  vi.stubGlobal('SpeechRecognition', browser);
  const ui = createUiState();
  const submit = vi.fn();
  const quiet = vi.fn();
  const play = createPlayModel({ ui, submit, hostNow: () => 0 });
  const view = {
    seq: 1,
    you: { playerId: 'p', characterIds: ['actor'] },
    gameMasterId: 'aldric',
    creatures: [],
    objects: [],
    queue: [],
    location: { id: 'here' },
    encounter: {
      encounterId: 'fight',
      turn: { turnId: 5, creatureId: 'actor', yours: true },
      combatants: [],
      attacks: [],
    },
  } as unknown as PlayerView;
  ui.view.value = view;
  play.draft.value = 'I wait';
  document.body.append(root);
  await act(() => render(h(Dictation, { ui, play, quiet, disabled: false }), root));
  const button = root.querySelector('button')!;
  const toggle = async () => act(() => button.click());
  return { ui, view, play, submit, quiet, button, toggle };
}

it('accepts one phrase on an unchanged draft and never sends it (#724)', async () => {
  const { ui, view, play, submit, quiet, toggle, button } = await mount();
  expect(root.textContent).toContain('browser may send audio');
  expect(Recognition.last).toBeUndefined();
  await toggle();
  const session = Recognition.last!;
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(quiet).toHaveBeenCalledTimes(1);
  await act(() => {
    ui.view.value = { ...view, seq: 2 };
    session.result('  by the door.  ');
    session.result('again');
    session.onerror?.({ error: 'not-allowed' });
  });
  expect(play.draft.value).toBe('I wait by the door.');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(root.textContent).toContain('Check the words');
  expect(submit).not.toHaveBeenCalled();
});

it.each(['draft', 'send', 'target', 'pause', 'actor', 'prompt', 'turn', 'stop', 'unmount'])(
  'discards a pending result immediately on %s (#724)',
  async (event) => {
    const { ui, view, play, toggle, button, submit } = await mount();
    if (event === 'send') play.draft.value = 'End turn';
    await toggle();
    const session = Recognition.last!;
    await act(() => {
      switch (event) {
        case 'draft':
          play.draft.value = 'Edited';
          break;
        case 'send':
          play.declare();
          break;
        case 'target':
          play.chosenTargets.value = ['new'];
          break;
        case 'pause':
          ui.view.value = { ...view, pausedByHost: true };
          break;
        case 'actor':
          ui.view.value = { ...view, you: { ...view.you, characterIds: ['ally'] } };
          break;
        case 'prompt':
          ui.view.value = {
            ...view,
            adjudication: {
              adjudicationId: 8,
              actorId: 'actor',
              status: 'clarifying',
              clarification: 'Choice',
            } as unknown as PlayerView['adjudication'],
          };
          break;
        case 'turn':
          ui.view.value = {
            ...view,
            encounter: { ...view.encounter!, turn: { ...view.encounter!.turn!, turnId: 6 } },
          };
          break;
        case 'stop':
          button.click();
          break;
        case 'unmount':
          render(null, root);
          break;
      }
      session.result('late phrase');
    });
    expect(session.aborted).toBe(true);
    expect(play.draft.value).toBe(event === 'send' ? '' : event === 'draft' ? 'Edited' : 'I wait');
    expect(submit).toHaveBeenCalledTimes(event === 'send' ? 1 : 0);
  },
);

it('isolates restarts, enforces the limit and recovers from denied permission (#724)', async () => {
  const { play, submit, toggle, button } = await mount();
  await toggle();
  const old = Recognition.last!;
  await toggle();
  await toggle();
  await act(() => {
    old.result('old');
    old.onend?.();
    Recognition.last!.result('x'.repeat(493));
  });
  expect(play.draft.value).toHaveLength(500);
  await toggle();
  await act(() => Recognition.last!.result('more'));
  expect(root.textContent).toContain('exceed 500');
  expect(play.draft.value).toHaveLength(500);
  await toggle();
  await act(() => Recognition.last!.onerror?.({ error: 'not-allowed' }));
  expect(root.textContent).toContain('Microphone blocked');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(submit).not.toHaveBeenCalled();
});

it.each(['constructor', 'start'])(
  'keeps typing available after a %s error (#724)',
  async (step) => {
    class Broken extends Recognition {
      constructor() {
        super();
        if (step === 'constructor') throw new Error('Unavailable');
      }
      override start() {
        throw new Error('Unavailable');
      }
    }
    const { play, submit, toggle, button } = await mount(Broken);
    await toggle();
    expect(root.textContent).toContain('Dictation unavailable');
    expect(play.draft.value).toBe('I wait');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(submit).not.toHaveBeenCalled();
  },
);
