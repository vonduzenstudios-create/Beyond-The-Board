import { Raycaster, Vector2, type Camera, type Ray } from 'three';
import type { PointerIntentHandlers } from '../intents';

/**
 * A click selects. Moving a grabbed miniature previews its path.
 * All other drags belong to the camera. Right click cancels.
 */
export class DesktopPointer {
  /** Motion inside this radius is click jitter, shared with desktop navigation. */
  static readonly clickTolerance = 6;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private pressed: {
    x: number;
    y: number;
    button: number;
    id: number;
    claimed: boolean;
    moved: boolean;
  } | null = null;
  private enabled = true;

  constructor(
    private readonly element: HTMLElement,
    private readonly camera: Camera,
    private readonly handlers: PointerIntentHandlers,
  ) {
    window.addEventListener('blur', this.cancelPress);
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.cancelPress);
    element.addEventListener('lostpointercapture', this.cancelPress);
    element.addEventListener('contextmenu', this.onContextMenu);
  }

  setEnabled(enabled: boolean): void {
    if (!enabled) this.cancelPress();
    this.enabled = enabled;
  }

  dispose(): void {
    this.cancelPress();
    window.removeEventListener('blur', this.cancelPress);
    this.element.removeEventListener('pointermove', this.onMove);
    this.element.removeEventListener('pointerdown', this.onDown);
    this.element.removeEventListener('pointerup', this.onUp);
    this.element.removeEventListener('pointercancel', this.cancelPress);
    this.element.removeEventListener('lostpointercapture', this.cancelPress);
    this.element.removeEventListener('contextmenu', this.onContextMenu);
  }

  private rayFor(event: PointerEvent): Ray {
    const rect = this.element.getBoundingClientRect();
    this.ndc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }

  readonly cancelPress = (): void => {
    const press = this.pressed;
    this.pressed = null;
    if (press?.claimed) this.handlers.cancelDrag?.();
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (!this.enabled) return;
    const press = this.pressed;
    if (press && press.id !== event.pointerId) return;
    if (
      press &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > DesktopPointer.clickTolerance
    ) {
      if (press.claimed) press.moved = true;
      else this.cancelPress();
    }
    this.handlers.hover(this.rayFor(event), 'mouse');
  };

  private readonly onDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.pressed) this.cancelPress();
    const claimed =
      event.button === 0 &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !!this.handlers.beginDrag?.(this.rayFor(event));
    if (claimed) {
      // Reserve the gesture before either orbit or portal panning starts.
      event.preventDefault();
      event.stopImmediatePropagation();
      this.element.focus({ preventScroll: true });
      this.element.setPointerCapture(event.pointerId);
    }
    this.pressed = {
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      id: event.pointerId,
      claimed,
      moved: false,
    };
  };

  private readonly onUp = (event: PointerEvent): void => {
    const press = this.pressed;
    if (!this.enabled || !press || press.id !== event.pointerId) return;
    this.pressed = null;
    if (
      press.moved ||
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > DesktopPointer.clickTolerance
    ) {
      if (press.claimed) this.handlers.drop?.(this.rayFor(event));
      return;
    }
    if (press.claimed) this.handlers.cancelDrag?.();
    if (press.button === 0) this.handlers.select(this.rayFor(event), 'mouse');
    else if (press.button === 2) this.handlers.cancel();
  };

  private readonly onContextMenu = (event: Event): void => event.preventDefault();
}
