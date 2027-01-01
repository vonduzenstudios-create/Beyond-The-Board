import { SRGBColorSpace, WebGLRenderer } from 'three';

/** Scale the capped desktop drawing buffer. Camera and input keep CSS pixels. */
export function desktopPixelRatio(density: number, percent: 50 | 75 | 100): number {
  return Math.min(density, 2) * (percent / 100);
}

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
  renderer.setPixelRatio(desktopPixelRatio(window.devicePixelRatio, 100));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  // Foveation reduces fragment cost at the lens edges on Quest; harmless elsewhere.
  renderer.xr.setFoveation(1);
  return renderer;
}
