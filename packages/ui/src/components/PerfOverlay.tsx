import type { UiState } from '../view-models/ui-state';

function fileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
}

/** Desktop statistics. The draw limit is separate from the measured frame rate. */
export function PerfOverlay({ ui }: { readonly ui: UiState }) {
  const stats = ui.perf.value;
  return (
    <aside class="perf" aria-label="Performance">
      {stats ? (
        <dl>
          <dt>FPS</dt>
          <dd>{stats.fps.toFixed(0)}</dd>
          <dt>Draw limit</dt>
          <dd>{stats.drawLimit ? stats.drawLimit + ' FPS' : 'Display rate'}</dd>
          <dt>Frame</dt>
          <dd>{stats.frameMs.toFixed(1)} ms</dd>
          <dt>Worst</dt>
          <dd>{stats.worstFrameMs.toFixed(1)} ms</dd>
          <dt>CPU</dt>
          <dd>{stats.cpuMs.toFixed(2)} ms</dd>
          <dt title="GPU time for one sampled draw, including visible dice">GPU sample</dt>
          <dd>
            {typeof stats.gpuMs === 'number'
              ? stats.gpuMs.toFixed(2) + ' ms'
              : stats.gpuMs === 'pending'
                ? 'Pending'
                : 'Unavailable'}
          </dd>
          <dt title="Active dynamic bodies and peak count in the current throw">Dice bodies</dt>
          <dd>{stats.diceWork ? stats.diceWork.bodies + ' · peak ' + stats.diceWork.peak : '0'}</dd>
          <dt title="Work preparing dice trajectories, excluding frame waits">Dice prep</dt>
          <dd>{stats.diceWork ? stats.diceWork.ms.toFixed(2) + ' ms' : 'Idle'}</dd>
          <dt>3D pixels</dt>
          <dd>
            {stats.bufferWidth} × {stats.bufferHeight}
          </dd>
          <dt title="Enabled for this camera before culling, masks and occlusion">Scene objects</dt>
          <dd>{stats.sceneObjects}</dd>
          <dt title="Model files loaded for this world and their combined file size before parsing">
            World models
          </dt>
          <dd>
            {stats.modelFiles
              ? stats.modelFiles.count + ' · ' + fileSize(stats.modelFiles.bytes)
              : '0'}
          </dd>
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
