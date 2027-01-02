// @vitest-environment happy-dom
import '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it } from 'vitest';
import { PerfOverlay } from '../src/components/PerfOverlay';
import { createUiState } from '../src/view-models/ui-state';

it('distinguishes the active cap from measured FPS and shows desktop intervals neutrally (#664)', async () => {
  const ui = createUiState();
  const root = document.createElement('div');
  await act(() => render(h(PerfOverlay, { ui }), root));
  expect(root.textContent).toContain('Measuring');
  for (const [drawLimit, modelFiles, models] of [
    [30, { count: 3, bytes: 120 }, '3 · 120 B'],
    [60, { count: 5, bytes: 1536 }, '5 · 1.5 KiB'],
    [15, { count: 2, bytes: 5242880 }, '2 · 5.00 MiB'],
    [0, undefined, '0'],
  ] as const) {
    await act(() => {
      ui.perf.value = {
        drawLimit,
        bufferWidth: 960,
        bufferHeight: 540,
        sceneObjects: 37,
        modelFiles,
        fps: 29.2,
        frameMs: 34.25,
        worstFrameMs: 34.5,
        cpuMs: 2.75,
        diceWork: drawLimit ? { bodies: drawLimit === 30 ? 2 : 0, peak: 2, ms: 7.5 } : null,
        gpuMs: drawLimit === 30 ? 'pending' : drawLimit === 60 ? 'unavailable' : 1.875,
        drawCalls: 8,
        triangles: 120,
        geometries: 9,
        textures: 4,
        programs: 3,
      };
    });
    const values = Object.fromEntries(
      [...root.querySelectorAll('dt')].map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ]),
    );
    expect(values).toMatchObject({
      FPS: '29',
      'Draw limit': drawLimit ? drawLimit + ' FPS' : 'Display rate',
      '3D pixels': '960 × 540',
      'Scene objects': '37',
      'World models': models,
      'Draw calls': '8',
      Worst: '34.5 ms',
      CPU: '2.75 ms',
      'Dice bodies': drawLimit ? (drawLimit === 30 ? '2 · peak 2' : '0 · peak 2') : '0',
      'Dice prep': drawLimit ? '7.50 ms' : 'Idle',
      'GPU sample': drawLimit === 30 ? 'Pending' : drawLimit === 60 ? 'Unavailable' : '1.88 ms',
    });
    expect(root.querySelector('.perf--warn')).toBeNull();
  }
  await act(() => render(null, root));
});
