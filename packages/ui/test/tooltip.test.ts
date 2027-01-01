// @vitest-environment happy-dom
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it, vi } from 'vitest';
import { Tooltip } from '../src/components/Tooltip';
import { createUiState } from '../src/view-models/ui-state';

it('keeps a combat price on the inward side as the pointer crosses the viewport (#488)', async () => {
  const root = document.createElement('div'),
    ui = createUiState();
  const text =
    'Difficult terrain · 2 squares · 25 ft to move · +10 ft crawling or dragging · +5 ft difficult ground · 20 ft available · 5 ft short';
  document.body.append(root);
  try {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 720);
    ui.tooltip.value = { x: 1, y: 2, text };
    await act(() => render(h(Tooltip, { ui }), root));
    const tip = root.querySelector<HTMLElement>('.tooltip')!;
    expect(tip.textContent).toBe(text);
    expect(tip.style.left).toBe('15px');
    expect(tip.style.top).toBe('16px');
    await act(() => {
      ui.tooltip.value = { x: window.innerWidth - 2, y: window.innerHeight - 4, text };
    });
    expect(tip.style.left).toBe('');
    expect(tip.style.top).toBe('');
    expect(tip.style.right).toBe('16px');
    expect(tip.style.bottom).toBe('18px');
    await act(() => {
      ui.tooltip.value = null;
    });
    expect(root.children).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
    await act(() => render(null, root));
    root.remove();
  }
});
