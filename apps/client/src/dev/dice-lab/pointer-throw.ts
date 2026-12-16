import type { GestureSample } from '@btb/dice';

/**
 * Pick up, carry and release the die with a mouse (or pen or touch). Browser input only: it turns
 * pointer events into tray-plane samples and calls the host, which owns the cup, physics and
 * playback. One pointer at a time; anything that interrupts a hold (cancel, lost capture, lost
 * focus, Escape, a hidden tab) puts the die down instead of throwing it.
 */

export interface TrayPoint {
  readonly x: number;
  readonly z: number;
}

export interface PointerThrowHost {
  /** True when nothing is being prepared, rolled or checked. */
  canPickUp(): boolean;
  /** Whether the pointer is over the die (generous, so it is easy to grab). */
  hitsDie(clientX: number, clientY: number): boolean;
  /** Where the die rests now (centre, on the tray plane): the grab keeps its offset from it. */
  dieAt(): TrayPoint;
  /** The pointer projected onto the tray plane (unclamped); undefined if the ray misses it. */
  trayPoint(clientX: number, clientY: number): TrayPoint | undefined;
  pickUp(at: TrayPoint): void;
  move(at: TrayPoint): void;
  /** Release: samples in seconds, newest last; `releaseT` on the same clock. */
  release(samples: readonly GestureSample[], releaseT: number): void;
  cancel(reason: CancelReason): void;
}

export type CancelReason = 'pointercancel' | 'lost-capture' | 'blur' | 'escape' | 'hidden';

/** The parts of a DOM element this needs; a fake in tests. */
export interface CaptureTarget {
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
  hasPointerCapture(pointerId: number): boolean;
}

/** The parts of a PointerEvent this reads. */
export interface PointerLike {
  readonly pointerId: number;
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  /** Milliseconds, same clock as performance.now(). */
  readonly timeStamp: number;
  getCoalescedEvents?(): readonly PointerLike[];
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

/** Keep this much history; release velocity uses the last part of it. */
const HISTORY_SECONDS = 0.25;

export class PointerThrow {
  private pointerId: number | undefined;
  private samples: GestureSample[] = [];
  /** Die centre minus the grab point: added to every sample so a still grab does not move it. */
  private offset: TrayPoint = { x: 0, z: 0 };
  private releasing = false;

  constructor(
    private readonly target: CaptureTarget,
    private readonly host: PointerThrowHost,
  ) {}

  get holding(): boolean {
    return this.pointerId !== undefined;
  }

  /** Returns true when it took the event (the camera must then ignore it). */
  pointerDown(e: PointerLike): boolean {
    if (this.holding || e.button !== 0) return false;
    if (!this.host.canPickUp() || !this.host.hitsDie(e.clientX, e.clientY)) return false;
    const at = this.host.trayPoint(e.clientX, e.clientY);
    if (!at) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.pointerId = e.pointerId;
    this.samples = [];
    const die = this.host.dieAt();
    this.offset = { x: die.x - at.x, z: die.z - at.z };
    this.record(e, at);
    try {
      this.target.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the hold still works until it ends.
    }
    this.host.pickUp(die);
    return true;
  }

  pointerMove(e: PointerLike): void {
    if (e.pointerId !== this.pointerId) return;
    const events = e.getCoalescedEvents?.() ?? [];
    for (const c of events.length > 0 ? events : [e]) {
      const at = this.host.trayPoint(c.clientX, c.clientY);
      if (at) this.record(c, at);
    }
    const last = this.samples[this.samples.length - 1];
    if (last) this.host.move({ x: last.x, z: last.z });
  }

  pointerUp(e: PointerLike): void {
    if (e.pointerId !== this.pointerId || e.button !== 0) return;
    const at = this.host.trayPoint(e.clientX, e.clientY);
    if (at) this.record(e, at);
    const samples = this.samples;
    const releaseT = e.timeStamp / 1000;
    this.end();
    this.host.release(samples, releaseT);
  }

  pointerCancel(e: PointerLike): void {
    if (e.pointerId === this.pointerId) this.cancel('pointercancel');
  }

  /** Capture lost without our own release (for example the element was removed or hidden). */
  lostCapture(e: PointerLike): void {
    if (e.pointerId === this.pointerId && !this.releasing) this.cancel('lost-capture');
  }

  cancel(reason: CancelReason): void {
    if (!this.holding) return;
    this.end();
    this.host.cancel(reason);
  }

  private end(): void {
    const id = this.pointerId;
    this.pointerId = undefined;
    if (id === undefined) return;
    this.releasing = true;
    try {
      if (this.target.hasPointerCapture(id)) this.target.releasePointerCapture(id);
    } finally {
      this.releasing = false;
    }
  }

  private record(e: PointerLike, at: TrayPoint): void {
    const t = e.timeStamp / 1000;
    const prev = this.samples[this.samples.length - 1];
    if (prev && t < prev.t) return; // out-of-order coalesced event
    this.samples.push({ t, x: at.x + this.offset.x, z: at.z + this.offset.z });
    while (this.samples.length > 2 && this.samples[0]!.t < t - HISTORY_SECONDS)
      this.samples.shift();
  }
}

/** Wires a `PointerThrow` to a canvas and the window. Returns a function that removes it all. */
export function attachPointerThrow(canvas: HTMLCanvasElement, throws: PointerThrow): () => void {
  // Capture phase on the canvas: runs before OrbitControls' own listener on the same element, so a
  // grab can stop the camera from also starting an orbit. Empty space falls through to the camera.
  const down = (e: PointerEvent) => void throws.pointerDown(e);
  const move = (e: PointerEvent) => throws.pointerMove(e);
  const up = (e: PointerEvent) => throws.pointerUp(e);
  const cancel = (e: PointerEvent) => throws.pointerCancel(e);
  const lost = (e: PointerEvent) => throws.lostCapture(e);
  const blur = () => throws.cancel('blur');
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') throws.cancel('escape');
  };
  const hidden = () => {
    if (document.visibilityState === 'hidden') throws.cancel('hidden');
  };
  canvas.addEventListener('pointerdown', down, { capture: true });
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', lost);
  addEventListener('blur', blur);
  addEventListener('keydown', key);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    canvas.removeEventListener('pointerdown', down, { capture: true });
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('lostpointercapture', lost);
    removeEventListener('blur', blur);
    removeEventListener('keydown', key);
    document.removeEventListener('visibilitychange', hidden);
  };
}
