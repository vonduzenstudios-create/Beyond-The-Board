import { desktopPixelRatio } from '@btb/rendering';
import { createUiState } from '@btb/ui';
import { expect, it } from 'vitest';
import { rememberResolution } from '../src/app/desktop-preferences';

it('scales each desktop dimension after capping device density (#442)', () => {
  expect(desktopPixelRatio(1, 100)).toBe(1);
  expect(desktopPixelRatio(1, 50)).toBe(0.5);
  expect(desktopPixelRatio(1.25, 75)).toBe(0.9375);
  expect(desktopPixelRatio(2, 100)).toBe(2);
  expect(desktopPixelRatio(3, 75)).toBe(1.5);
  expect(desktopPixelRatio(4, 50)).toBe(1);
});
it('keeps scale separate from walking and ignores invalid or blocked storage', () => {
  const saved = new Map([
    ['btb.renderPercent', '25'],
    ['btb.walkPercent', '75'],
  ]);
  const store = () => ({
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      saved.set(k, v);
    },
  });
  const ui = createUiState(),
    stop = rememberResolution(ui.renderPercent, store);
  expect(ui.renderPercent.value).toBe(100);
  ui.renderPercent.value = 50;
  stop();
  ui.renderPercent.value = 75;
  const next = createUiState(),
    done = rememberResolution(next.renderPercent, store);
  expect(next.renderPercent.value).toBe(50);
  expect(saved.get('btb.walkPercent')).toBe('75');
  done();
  const off = rememberResolution(ui.renderPercent, () => {
    throw Error('Storage disabled');
  });
  ui.renderPercent.value = 100;
  expect(saved.get('btb.renderPercent')).toBe('50');
  off();
});
