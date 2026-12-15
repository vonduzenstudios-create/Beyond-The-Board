import type { UiState } from '../view-models/ui-state';

/** Developer performance overlay (desktop). In VR the same numbers appear on a world-space panel. */
export function PerfOverlay({ ui }: { readonly ui: UiState }) {
  const stats = ui.perf.value;
  return (
    <aside class="perf" aria-label="Performance">
      {stats ? (
        <dl>
          <dt>FPS</dt>
          <dd>{stats.fps.toFixed(0)}</dd>
          <dt>Frame</dt>
          <dd>{stats.frameMs.toFixed(1)} ms</dd>
          <dt>Worst</dt>
          <dd class={stats.worstFrameMs > 14 ? 'perf--warn' : ''}>
            {stats.worstFrameMs.toFixed(1)} ms
          </dd>
          <dt>CPU</dt>
          <dd>{stats.cpuMs.toFixed(2)} ms</dd>
          <dt>Draw calls</dt>
          <dd>{stats.drawCalls}</dd>
          <dt>Triangles</dt>
          <dd>{stats.triangles.toLocaleString()}</dd>
          <dt>Geometries</dt>
          <dd>{stats.geometries}</dd>
          <dt>Textures</dt>
          <dd>{stats.textures}</dd>
          <dt>Programs</dt>
          <dd>{stats.programs}</dd>
        </dl>
      ) : (
        <p>Measuring…</p>
      )}
      {ui.xrInputs.value.length > 0 && (
        <ul class="perf__xr">
          {ui.xrInputs.value.map((input, index) => (
            <li key={index}>
              {input.handedness} {input.isHand ? 'hand' : 'controller'}:{' '}
              {input.profiles[0] ?? 'unknown profile'}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
