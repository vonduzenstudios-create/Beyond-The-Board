import { expect, it, vi } from 'vitest';
import { DesktopGpuTimer } from '../src/app/desktop-gpu-timer';

function rig() {
  const extension = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2, QUERY_COUNTER_BITS_EXT: 3 };
  const data = {
    lost: false,
    disjoint: false,
    ready: false,
    ns: 2_500_000,
    bits: 64,
    supported: true,
    occupied: false,
    allocate: true,
  };
  const context = {
    CURRENT_QUERY: 4,
    QUERY_RESULT_AVAILABLE: 5,
    QUERY_RESULT: 6,
    isContextLost: () => data.lost,
    getExtension: vi.fn(() => (data.supported ? extension : null)),
    getQuery: vi.fn((_target: number, name: number) =>
      name === extension.QUERY_COUNTER_BITS_EXT ? data.bits : data.occupied ? {} : null,
    ),
    getParameter: vi.fn(() => data.disjoint),
    createQuery: vi.fn(() => (data.allocate ? {} : null)),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    deleteQuery: vi.fn(),
    getQueryParameter: vi.fn((_query: unknown, name: number) =>
      name === 5 ? data.ready : data.ns,
    ),
  };
  const timer = new DesktopGpuTimer(context as unknown as WebGL2RenderingContext);
  function draw() {
    timer.begin();
    timer.end();
  }
  const reads = () =>
    context.getQueryParameter.mock.calls.filter(([, name]) => name === context.QUERY_RESULT).length;
  return { context, data, timer, draw, reads };
}

it('polls one desktop GPU draw and reuses the timer only after its result is ready (#690)', () => {
  const { context, data, timer, draw, reads } = rig();
  expect(context.getExtension).not.toHaveBeenCalled();
  data.occupied = true;
  draw();
  expect(timer.sample()).toBe('pending');
  expect(context.createQuery).not.toHaveBeenCalled();
  expect(context.endQuery).not.toHaveBeenCalled();
  data.occupied = false;
  draw();
  expect(context.getExtension).toHaveBeenCalledWith('EXT_disjoint_timer_query_webgl2');
  for (let i = 0; i < 30; i++) draw();
  expect(timer.sample()).toBe('pending');
  expect(reads()).toBe(0);
  expect(context.beginQuery).toHaveBeenCalledTimes(1);
  expect(context.endQuery).toHaveBeenCalledTimes(1);
  data.ready = true;
  data.occupied = true;
  expect(timer.sample()).toBe('pending');
  expect(context.getParameter).toHaveBeenCalledTimes(1);
  expect(reads()).toBe(0);
  data.occupied = false;
  expect(timer.sample()).toBe(2.5);
  expect(timer.sample()).toBe('pending');
  expect(reads()).toBe(1);
  draw();
  expect(context.createQuery).toHaveBeenCalledTimes(1);
  expect(context.beginQuery).toHaveBeenCalledTimes(2);
  timer.reset();
  timer.reset();
  expect(context.deleteQuery).toHaveBeenCalledTimes(1);
  expect(timer.sample()).toBe('pending');
});

it('drops disjoint, invalid and lost samples and probes the restored context anew (#690)', () => {
  const { context, data, timer, draw, reads } = rig();
  draw();
  data.disjoint = true;
  data.ready = true;
  expect(timer.sample()).toBe('pending');
  expect(reads()).toBe(0);
  expect(context.deleteQuery).toHaveBeenCalledTimes(1);
  data.disjoint = false;
  for (const ns of [Number.NaN, -1, Infinity]) {
    data.ns = ns;
    draw();
    expect(timer.sample()).toBe('pending');
  }
  data.ns = 100_000;
  draw();
  data.lost = true;
  expect(timer.sample()).toBe('pending');
  draw();
  expect(context.deleteQuery).toHaveBeenCalledTimes(1);
  data.lost = false;
  draw();
  expect(context.getExtension).toHaveBeenCalledTimes(3);
  expect(timer.sample()).toBe(0.1);
  timer.begin();
  timer.reset();
  expect(context.endQuery).toHaveBeenCalledTimes(context.beginQuery.mock.calls.length);
  expect(context.deleteQuery).toHaveBeenCalledTimes(2);
});

it.each([{ supported: false }, { bits: 0 }, { allocate: false }])(
  'handles unavailable GPU timing %j without repeated probes (#690)',
  (reason) => {
    const { context, data, timer, draw } = rig();
    Object.assign(data, reason);
    draw();
    draw();
    expect(timer.sample()).toBe('unavailable');
    expect(context.getExtension).toHaveBeenCalledTimes(1);
    expect(context.beginQuery).not.toHaveBeenCalled();
    expect(context.getQueryParameter).not.toHaveBeenCalled();
    expect(new DesktopGpuTimer({} as WebGLRenderingContext).sample()).toBe('unavailable');
  },
);
