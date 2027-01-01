import type { WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { PerfMonitor } from '../src/perf/perf-monitor';

const renderer = {
  info: {
    render: { calls: 12, triangles: 120 },
    memory: { geometries: 7, textures: 3 },
    programs: [{}, {}],
  },
  xr: { isPresenting: false },
} as unknown as WebGLRenderer;

it.each([0, 1000])(
  'counts CPU durations and drawing intervals separately from %i ms (#664)',
  (start) => {
    const perf = new PerfMonitor(40);
    const frame = (offset: number, cpu: number) => {
      perf.beginFrame(start + offset);
      perf.endFrame(start + offset + cpu, renderer);
    };
    frame(0, 6);
    frame(15, 1);
    expect(perf.snapshot).toBeUndefined();
    frame(40, 2);
    expect(perf.snapshot).toEqual({
      fps: 50,
      frameMs: 20,
      worstFrameMs: 25,
      cpuMs: 3,
      drawCalls: 12,
      triangles: 120,
      geometries: 7,
      textures: 3,
      programs: 2,
      xrActive: false,
    });
    frame(60, 2);
    frame(80, 6);
    expect(perf.snapshot).toMatchObject({ fps: 50, frameMs: 20, worstFrameMs: 20, cpuMs: 4 });
  },
);

it('waits for positive elapsed draw time even with a long first frame (#664)', () => {
  const perf = new PerfMonitor(10);
  perf.beginFrame(0);
  perf.endFrame(20, renderer);
  expect(perf.snapshot).toBeUndefined();
  perf.beginFrame(25);
  perf.endFrame(29, renderer);
  expect(perf.snapshot).toMatchObject({ fps: 40, frameMs: 25, worstFrameMs: 25, cpuMs: 12 });
});
