import type { WebGLRenderer } from 'three';

export type XrAvailability = 'unsupported' | 'supported' | 'insecure-context';

/**
 * Immersive VR session lifecycle. Desktop play never needs any of this; it is only used when the
 * browser reports immersive-vr support. Requests floor-relative tracking and leaves head pose
 * entirely to the headset (the app never rotates the user's view).
 */
export class XrSessionController {
  private session: XRSession | null = null;
  private readonly listeners = new Set<(active: boolean) => void>();

  constructor(private readonly renderer: WebGLRenderer) {
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local-floor');
  }

  async availability(): Promise<XrAvailability> {
    if (!window.isSecureContext) return 'insecure-context';
    const xr = navigator.xr;
    if (!xr) return 'unsupported';
    try {
      return (await xr.isSessionSupported('immersive-vr')) ? 'supported' : 'unsupported';
    } catch {
      return 'unsupported';
    }
  }

  get active(): boolean {
    return this.session !== null;
  }

  /** Must be called from a user gesture (a click), as browsers require. */
  async enter(): Promise<void> {
    if (this.session) return;
    const xr = navigator.xr;
    if (!xr) throw new Error('WebXR is not available in this browser');
    const session = await xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    session.addEventListener('end', () => {
      this.session = null;
      this.emit(false);
    });
    await this.renderer.xr.setSession(session);
    this.session = session;
    this.emit(true);
  }

  async exit(): Promise<void> {
    await this.session?.end();
  }

  onChange(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(active: boolean): void {
    for (const listener of this.listeners) listener(active);
  }
}
