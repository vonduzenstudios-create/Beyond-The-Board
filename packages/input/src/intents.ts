import type { Ray } from 'three';

/**
 * Device-independent input. Desktop and XR adapters translate raw events into these; game code
 * reacts to intents and never needs to know which device produced them.
 */
export type PointerSource = 'mouse' | 'xr-left' | 'xr-right' | 'xr-other';

export interface PointerIntentHandlers {
  /** The pointer ray moved (hover). */
  readonly hover: (ray: Ray, source: PointerSource) => void;
  /** A deliberate select (click, trigger). */
  readonly select: (ray: Ray, source: PointerSource) => void;
  /** Reserve a primary drag, leaving all other gestures with the camera. */
  readonly beginDrag?: (ray: Ray) => boolean;
  readonly drop?: (ray: Ray) => void;
  readonly cancelDrag?: () => void;
  /** Cancel the current selection or action. */
  readonly cancel: () => void;
}

export type BoardIntent =
  | { readonly kind: 'rotate'; readonly radians: number }
  | { readonly kind: 'zoom'; readonly factor: number }
  | { readonly kind: 'pan'; readonly dx: number; readonly dz: number }
  | { readonly kind: 'reset' };

export type ToggleIntent = 'grid' | 'perf';
