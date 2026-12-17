import { Raycaster, Vector2, type Camera, type Ray } from 'three';
import type { PointerIntentHandlers } from '../intents';

/**
 * Mouse picking on the canvas. A press-and-release without movement selects; dragging is left to
 * the camera controls. Right click cancels.
 */
export class DesktopPointer {
  /** Motion inside this radius is click jitter, shared with desktop navigation. */
  static readonly clickTolerance = 6;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private pressed: { x: number; y: number; button: number } | null = null;
  private enabled = true;

  constructor(
    private readonly element: HTMLElement,
    private readonly camera: Camera,
    private readonly handlers: PointerIntentHandlers,
  ) {
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.cancelPress);
    element.addEventListener('lostpointercapture', this.cancelPress);
    element.addEventListener('contextmenu', this.onContextMenu);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.pressed = null;
  }

  dispose(): void {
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
    this.pressed = null;
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (!this.enabled) return;
    const press = this.pressed;
    if (
      press &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > DesktopPointer.clickTolerance
    )
      this.cancelPress();
    this.handlers.hover(this.rayFor(event), 'mouse');
  };

  private readonly onDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    this.pressed = { x: event.clientX, y: event.clientY, button: event.button };
  };

  private readonly onUp = (event: PointerEvent): void => {
    const pressed = this.pressed;
    this.pressed = null;
    if (!this.enabled || !pressed) return;
    const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
    if (moved > DesktopPointer.clickTolerance) return;
    if (pressed.button === 0) this.handlers.select(this.rayFor(event), 'mouse');
    else if (pressed.button === 2) this.handlers.cancel();
  };

  private readonly onContextMenu = (event: Event): void => event.preventDefault();
}
