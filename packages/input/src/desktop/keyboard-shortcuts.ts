import type { BoardIntent, ToggleIntent } from '../intents';

export interface KeyboardHandlers {
  /** Keys reserved for a focused control must keep their native behaviour. */
  readonly ignore?: (event: KeyboardEvent) => boolean;
  readonly board: (intent: BoardIntent) => void;
  readonly toggle: (intent: ToggleIntent) => void;
  readonly cancel: () => void;
}

const ROTATE_STEP = Math.PI / 12;
const ZOOM_STEP = 1.15;
const PAN_STEP = 0.05;

/** Keyboard bindings, documented in the in-game help and README. */
export const KEY_BINDINGS: readonly { readonly keys: string; readonly action: string }[] = [
  { keys: 'Q / E', action: 'Rotate the board' },
  { keys: '− / =', action: 'Shrink or enlarge the board' },
  { keys: 'Arrow keys', action: 'Slide the board across the table' },
  { keys: 'R', action: 'Reset the board' },
  { keys: 'F', action: 'Walk as your character, where the place has a 3D world' },
  { keys: 'W A S D', action: 'Pan the portal or walk (Shift to hurry)' },
  {
    keys: 'Right or Shift drag',
    action: 'Turn around a landmark or drag vertically to tilt the map',
  },
  { keys: 'T / Home', action: 'Overhead or seat / reset angle' },
  { keys: 'Page Up / Down', action: 'Tilt the map in steps' },
  {
    keys: 'Walking',
    action:
      'Mouse look starts automatically outside combat. Esc frees the cursor, click to resume. Shift-click to select. Drag or arrows also turn.',
  },
  { keys: 'G', action: 'Toggle the grid' },
  { keys: 'F2', action: 'Toggle the performance overlay' },
  { keys: 'Esc / right click', action: 'Cancel selection' },
];

/** Listens on window; ignores keys typed into form fields. */
export class KeyboardShortcuts {
  constructor(private readonly handlers: KeyboardHandlers) {
    window.addEventListener('keydown', this.onKey);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    )
      return;
    if (event.defaultPrevented || this.handlers.ignore?.(event)) return;
    if (this.dispatch(event)) event.preventDefault();
  };

  /** Sends the intent bound to the key, if any. Returns whether the key was handled. */
  private dispatch(event: KeyboardEvent): boolean {
    const { board, toggle, cancel } = this.handlers;
    switch (event.key) {
      case 'q':
      case 'Q':
        board({ kind: 'rotate', radians: ROTATE_STEP });
        return true;
      case 'e':
      case 'E':
        board({ kind: 'rotate', radians: -ROTATE_STEP });
        return true;
      case '=':
      case '+':
        board({ kind: 'zoom', factor: ZOOM_STEP });
        return true;
      case '-':
      case '_':
        board({ kind: 'zoom', factor: 1 / ZOOM_STEP });
        return true;
      case 'ArrowLeft':
        board({ kind: 'pan', dx: 0, dz: PAN_STEP });
        return true;
      case 'ArrowRight':
        board({ kind: 'pan', dx: 0, dz: -PAN_STEP });
        return true;
      case 'ArrowUp':
        board({ kind: 'pan', dx: -PAN_STEP, dz: 0 });
        return true;
      case 'ArrowDown':
        board({ kind: 'pan', dx: PAN_STEP, dz: 0 });
        return true;
      case 'r':
      case 'R':
        board({ kind: 'reset' });
        return true;
      case 'g':
      case 'G':
        toggle('grid');
        return true;
      case 'F2':
        toggle('perf');
        return true;
      case 'Escape':
        cancel();
        return true;
      default:
        return false;
    }
  }
}
