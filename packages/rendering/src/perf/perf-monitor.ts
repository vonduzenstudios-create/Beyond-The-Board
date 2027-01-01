import type { WebGLRenderer } from 'three';

/** A snapshot of frame and renderer statistics, refreshed a few times per second. */
export interface PerfSnapshot {
  readonly fps: number;
  /** Mean interval between starts of drawn frames, ms. */
  readonly frameMs: number;
  /** Worst frame interval in the window, ms (spikes matter more than averages in VR). */
  readonly worstFrameMs: number;
  /** CPU time spent in the app's update and render calls, ms (mean). */
  readonly cpuMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
  readonly xrActive: boolean;
}

/**
 * Collects frame timing without per-frame allocation. GPU timing needs the
 * EXT_disjoint_timer_query extension and is left for the performance phase.
 */
export class PerfMonitor {
  private frameStart = 0;
  private lastFrame: number | undefined;
  private windowStart = 0;
  private frames = 0;
  private intervals = 0;
  private sumInterval = 0;
  private worstInterval = 0;
  private sumCpu = 0;
  private listeners = new Set<(snapshot: PerfSnapshot) => void>();
  private latest: PerfSnapshot | undefined;

  constructor(private readonly sampleMs = 250) {}

  beginFrame(now: number): void {
    this.frameStart = now;
    if (this.lastFrame !== undefined) {
      const interval = now - this.lastFrame;
      this.sumInterval += interval;
      if (interval > this.worstInterval) this.worstInterval = interval;
      this.intervals += 1;
    } else {
      this.windowStart = now;
    }
    this.lastFrame = now;
  }

  endFrame(now: number, renderer: WebGLRenderer): void {
    // The first frame has a CPU duration but no preceding interval. Later
    // windows carry the gap from the last frame of the previous window.
    this.frames += 1;
    this.sumCpu += now - this.frameStart;
    if (now - this.windowStart < this.sampleMs || this.sumInterval <= 0) return;
    const { render, memory, programs } = renderer.info;
    this.latest = {
      fps: (this.intervals * 1000) / this.sumInterval,
      frameMs: this.sumInterval / this.intervals,
      worstFrameMs: this.worstInterval,
      cpuMs: this.sumCpu / this.frames,
      drawCalls: render.calls,
      triangles: render.triangles,
      geometries: memory.geometries,
      textures: memory.textures,
      programs: programs?.length ?? 0,
      xrActive: renderer.xr.isPresenting,
    };
    this.windowStart = now;
    this.frames = 0;
    this.intervals = 0;
    this.sumInterval = 0;
    this.worstInterval = 0;
    this.sumCpu = 0;
    for (const listener of this.listeners) listener(this.latest);
  }

  get snapshot(): PerfSnapshot | undefined {
    return this.latest;
  }

  subscribe(listener: (snapshot: PerfSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
