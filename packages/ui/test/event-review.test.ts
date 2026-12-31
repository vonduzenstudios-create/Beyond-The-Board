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
