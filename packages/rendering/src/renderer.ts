import { SRGBColorSpace, WebGLRenderer } from 'three';

/**
 * WebGL2 renderer configured for both desktop and Quest: no shadows, no post-processing, pixel
 * ratio capped. WebGPU is deliberately not used yet (see docs/decisions).
 */
export function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    // The world pack's portal masks the map with the stencil buffer (ADR 0034).
    stencil: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  // Foveation reduces fragment cost at the lens edges on Quest; harmless elsewhere.
  renderer.xr.setFoveation(1);
  return renderer;
}
