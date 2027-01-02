/** Local WebGL 2 draw timing for desktop Perf. See
 * https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/ */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
  readonly QUERY_COUNTER_BITS_EXT: number;
}

export class DesktopGpuTimer {
  private readonly gl: WebGL2RenderingContext | undefined;
  private ext: TimerExtension | null | undefined;
  private query: WebGLQuery | null = null;
  private state: 'idle' | 'drawing' | 'pending' = 'idle';

  constructor(context: WebGLRenderingContext | WebGL2RenderingContext) {
    this.gl = 'beginQuery' in context ? context : undefined;
  }

  /** Sample the first draw after a result was collected. Never nest a timer. */
  begin(): void {
    const gl = this.gl;
    if (!gl || this.state !== 'idle' || this.ext === null || gl.isContextLost()) return;
    if (!this.ext) {
      this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
      if (!this.ext) return;
      // lib.dom only types the core CURRENT_QUERY form of getQuery.
      const bits: unknown = gl.getQuery(this.ext.TIME_ELAPSED_EXT, this.ext.QUERY_COUNTER_BITS_EXT);
      if (typeof bits !== 'number' || !(bits > 0)) {
        this.ext = null;
        return;
      }
    }
    const target = this.ext.TIME_ELAPSED_EXT;
    if (gl.getQuery(target, gl.CURRENT_QUERY)) return;
    this.query ??= gl.createQuery();
    if (!this.query) {
      this.ext = null;
      return;
    }
    gl.beginQuery(target, this.query);
    this.state = 'drawing';
  }

  end(): void {
    if (this.state !== 'drawing' || !this.gl || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.state = 'pending';
  }

  /** Poll only at the overlay refresh rate. No finish, wait or blocking read. */
  sample(): number | 'pending' | 'unavailable' {
    const { gl, ext, query } = this;
    if (!gl || ext === null) return 'unavailable';
    if (!ext || !query || this.state !== 'pending') return 'pending';
    if (gl.isContextLost()) {
      this.reset();
      return 'pending';
    }
    // Reading the disjoint flag clears it. Leave it alone during another timer's draw.
    if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return 'pending';
    const available: unknown = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE);
    if (gl.getParameter(ext.GPU_DISJOINT_EXT) !== false) {
      this.reset();
      return 'pending';
    }
    if (available !== true) return 'pending';
    const ns: unknown = gl.getQueryParameter(query, gl.QUERY_RESULT);
    this.state = 'idle';
    return typeof ns === 'number' && Number.isFinite(ns) && ns >= 0 ? ns / 1_000_000 : 'pending';
  }

  reset(): void {
    if (this.gl && this.query && !this.gl.isContextLost()) {
      this.end();
      this.gl.deleteQuery(this.query);
    }
    this.ext = undefined;
    this.query = null;
    this.state = 'idle';
  }
}
