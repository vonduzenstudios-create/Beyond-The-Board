// @vitest-environment happy-dom
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { Subtitles } from '../src/components/Subtitles';
import { createUiState } from '../src/view-models/ui-state';

it('keeps Dismiss outside scrolling text and starts each caption at the top without taking focus (#730)', async () => {
  const ui = createUiState();
  const root = document.createElement('div');
  const prior = document.createElement('button');
  document.body.append(prior, root);
  prior.focus();
  try {
    ui.readingPercent.value = 150;
    ui.subtitle.value = { speaker: 'Table', text: 'First paragraph.\n\nSecond paragraph.' };
    await act(() => render(h(Subtitles, { ui }), root));
    const body = root.querySelector<HTMLElement>('[aria-label="Subtitles"]')!;
    const close = root.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!;
    expect(body.tabIndex).toBe(0);
    expect(body.closest('[data-scroll-panel]')).not.toBeNull();
    expect(body.getAttribute('aria-live')).toBe('polite');
    expect(body.querySelectorAll('p')).toHaveLength(2);
    expect(body.contains(close)).toBe(false);
    expect(document.activeElement).toBe(prior);
    body.focus();
    Object.defineProperty(body, 'scrollTop', { value: 50, writable: true });
    await act(() => {
      ui.readingPercent.value = 125;
    });
    expect(body.scrollTop).toBe(50);
    await act(() => {
      ui.subtitle.value = { speaker: 'Table', text: 'Next caption.' };
      close.click();
    });
    expect(body.scrollTop).toBe(0);
    expect(body.textContent).toContain('Next caption.');
    expect(document.activeElement).toBe(body);
    await act(() => close.click());
    expect(ui.subtitle.value).toBeNull();
    expect(root.childElementCount).toBe(0);
  } finally {
    await act(() => render(null, root));
    prior.remove();
    root.remove();
  }
});
