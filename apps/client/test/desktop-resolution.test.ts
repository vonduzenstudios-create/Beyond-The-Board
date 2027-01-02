import { desktopPixelRatio } from '@btb/rendering';
import { createUiState } from '@btb/ui';
import { expect, it } from 'vitest';
import {
  rememberResolution,
  rollPreferences,
  rememberFrameLimit,
  rememberBackgroundLimit,
  rememberReadingSize,
  rememberTableHeight,
  DesktopFrameLimit,
} from '../src/app/desktop-preferences';

it('stores a supported roll method in this browser and tolerates unavailable storage (#794)', () => {
  const saved = new Map([['btb.rollMethod', 'unknown']]);
  const storage = () => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
  });
  const prefs = rollPreferences(storage);
  expect(prefs.get()).toBeUndefined();
  for (const method of ['manual', 'virtual'] as const) {
    prefs.set(method);
    expect(rollPreferences(storage).get()).toBe(method);
    expect(saved.get('btb.rollMethod')).toBe(method);
  }
  const denied = rollPreferences(() => {
    throw Error('Storage unavailable');
  });
  expect(denied.get()).toBeUndefined();
  expect(() => denied.set('manual')).not.toThrow();
});

it('saves only a supported local table height and can work without storage (#679)', () => {
  const saved = new Map([['btb.tableHeight', '99']]);
  const storage = () => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
  });
  const ui = createUiState();
  const stop = rememberTableHeight(ui.tableHeight, storage);
  expect(ui.tableHeight.value).toBe(0);
  for (const height of [1, -1, 0] as const) {
    ui.tableHeight.value = height;
    const fresh = createUiState();
    const done = rememberTableHeight(fresh.tableHeight, storage);
    expect(fresh.tableHeight.value).toBe(height);
    expect(saved.get('btb.tableHeight')).toBe(String(height));
    done();
  }
  stop();
  const off = rememberTableHeight(ui.tableHeight, () => {
    throw Error('Storage disabled');
  });
  ui.tableHeight.value = -1;
  expect(ui.tableHeight.value).toBe(-1);
  expect(saved.get('btb.tableHeight')).toBe('0');
  off();
});

it.each([30, 60, 75, 90, 120, 144, 165])(
  'paces desktop draws on a %i Hz clock independent of simulation (#481)',
  (hz) => {
    for (const limit of [0, 30, 60] as const) {
      const gate = new DesktopFrameLimit();
      let drawn = 0;
      for (let i = 0; i < 10 * hz; i++) if (gate.shouldDraw((1000 * i) / hz, limit, false)) drawn++;
      expect(drawn).toBe(10 * (limit === 0 ? hz : Math.min(hz, limit)));
    }
  },
);
it('reports the actual desktop draw limit through focus changes and bypasses (#664)', () => {
  const gate = new DesktopFrameLimit();
  expect(gate.activeLimit).toBe(0);
  gate.shouldDraw(0, 60, false);
  expect(gate.activeLimit).toBe(60);
  expect(gate.shouldDraw(1, 60, false)).toBe(false);
  expect(gate.activeLimit).toBe(60);
  gate.shouldDraw(2, 60, false, true);
  expect(gate.activeLimit).toBe(15);
  gate.shouldDraw(3, 60, true, true);
  expect(gate.activeLimit).toBe(0);
  gate.shouldDraw(4, 30, false);
  expect(gate.activeLimit).toBe(30);
  gate.shouldDraw(5, 0, false);
  expect(gate.activeLimit).toBe(0);
});
it('forgets the old deadline across pauses, clock changes, resizes, dice and XR (#481)', () => {
  const gate = new DesktopFrameLimit();
  const tick = (ms: number, limit: 0 | 30 | 60 = 30, active = false) =>
    gate.shouldDraw(ms, limit, active);
  expect([0, 8, 19, 34, 48, 67, 1000, 1004, 1032, 1034].map((t) => tick(t))).toEqual([
    true,
    false,
    false,
    true,
    false,
    true,
    true,
    false,
    false,
    true,
  ]);
  expect(tick(1035, 60)).toBe(true);
  expect(tick(1036, 60)).toBe(false);
  expect(tick(1037, 60, true)).toBe(true);
  expect(tick(1038, 60, true)).toBe(true);
  expect(tick(1039, 60)).toBe(true);
  expect(tick(1040, 60)).toBe(false);
  expect(tick(1, 60)).toBe(true);
  gate.reset();
  expect(tick(2, 60)).toBe(true);
  expect(tick(3, 0)).toBe(true);
  expect(tick(4, 0)).toBe(true);
});
it.each([100, 125, 150] as const)(
  'remembers a reading size of %i independently of rendering (#550)',
  (percent) => {
    const saved = new Map([
      ['btb.readingPercent', '999'],
      ['btb.renderPercent', '50'],
    ]);
    const storage = () => ({
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value);
      },
    });
    const ui = createUiState(),
      stop = rememberReadingSize(ui.readingPercent, storage);
    expect(ui.readingPercent.value).toBe(100);
    ui.readingPercent.value = percent === 125 ? 150 : 125;
    ui.readingPercent.value = percent;
    stop();
    expect(saved.get('btb.renderPercent')).toBe('50');
    const next = createUiState(),
      end = rememberReadingSize(next.readingPercent, storage);
    expect(next.readingPercent.value).toBe(percent);
    end();
    const off = rememberReadingSize(next.readingPercent, () => {
      throw Error('denied');
    });
    next.readingPercent.value = 150;
    expect(next.readingPercent.value).toBe(150);
    off();
  },
);
it.each([0, 30, 60] as const)(
  'uses a separate 15 FPS background cap and resumes at %i immediately (#559)',
  (limit) => {
    const gate = new DesktopFrameLimit();
    let drawn = 0;
    for (let i = 0; i < 1440; i++)
      if (gate.shouldDraw((1000 * i) / 144, limit, false, true)) drawn++;
    expect(drawn).toBe(150);
    expect(gate.shouldDraw(9995, limit, false, true)).toBe(false);
    expect(gate.shouldDraw(9996, limit, false, false)).toBe(true);
    expect(gate.shouldDraw(9997, limit, false, false)).toBe(limit === 0);
    expect(gate.shouldDraw(9998, limit, false, true)).toBe(true);
    expect(gate.shouldDraw(9999, limit, true, true)).toBe(true);
    expect(gate.shouldDraw(10000, limit, false, true)).toBe(true);
  },
);
it('keeps the background setting independent of the foreground limit (#559)', () => {
  const saved = new Map([
    ['btb.frameLimit', '60'],
    ['btb.limitBackground', '15'],
  ]);
  const storage = () => ({
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      saved.set(k, v);
    },
  });
  const ui = createUiState();
  const stop = rememberBackgroundLimit(ui.limitBackground, storage);
  expect(ui.limitBackground.value).toBe(false);
  ui.limitBackground.value = true;
  stop();
  const next = createUiState();
  const reset = rememberBackgroundLimit(next.limitBackground, storage);
  expect(next.limitBackground.value).toBe(true);
  expect(saved.get('btb.frameLimit')).toBe('60');
  next.limitBackground.value = false;
  expect(saved.get('btb.limitBackground')).toBe('false');
  reset();
  const blocked = rememberBackgroundLimit(next.limitBackground, () => {
    throw Error('blocked');
  });
  next.limitBackground.value = true;
  expect(next.limitBackground.value).toBe(true);
  blocked();
});

it('uses only a saved supported frame limit and tolerates blocked storage (#481)', () => {
  const saved = new Map([
    ['btb.frameLimit', '15'],
    ['btb.renderPercent', '50'],
  ]);
  const storage = () => ({
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      saved.set(k, v);
    },
  });
  const ui = createUiState(),
    stop = rememberFrameLimit(ui.frameLimit, storage);
  expect(ui.frameLimit.value).toBe(0);
  ui.frameLimit.value = 30;
  stop();
  ui.frameLimit.value = 60;
  const next = createUiState(),
    done = rememberFrameLimit(next.frameLimit, storage);
  expect(next.frameLimit.value).toBe(30);
  expect(saved.get('btb.renderPercent')).toBe('50');
  done();
  const off = rememberFrameLimit(next.frameLimit, () => {
    throw Error('Storage disabled');
  });
  next.frameLimit.value = 60;
  expect(saved.get('btb.frameLimit')).toBe('30');
  off();
});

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
