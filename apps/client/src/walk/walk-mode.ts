import { footprintCells } from '@btb/rules';
import { METERS_PER_CELL, METERS_PER_UNIT } from '@btb/core';
import type { CreatureView, PlayerView } from '@btb/protocol';
import type { TabletopScene, WorldPresentation } from '@btb/rendering';
import { anchorCellAt, gridMapFromView, type GridCell, type GridMap } from '@btb/spatial';
import type { UiState } from '@btb/ui';
import { Color, Euler, Quaternion, Vector3 } from 'three';
import type { GameClient } from '../net/game-client';
import { Walker } from './walker';

/** Pixels of drag per radian of turn. */
const LOOK_PX_PER_RADIAN = 380;
/** Seconds without movement keys before the eye follows the miniature again (a click to move). */
const FOLLOW_AFTER = 0.35;
/** Seconds a move may stay unanswered before the eye goes back to where the character stands. */
const MOVE_TIMEOUT = 2.5;

const KEYS: Record<string, 'forward' | 'back' | 'left' | 'right'> = {
  w: 'forward',
  arrowup: 'forward',
  s: 'back',
  arrowdown: 'back',
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
};

function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable)
  );
}

const cellOf = (creature: CreatureView): GridCell => ({
  col: Math.floor((creature.position.x * METERS_PER_UNIT) / METERS_PER_CELL),
  row: Math.floor((creature.position.z * METERS_PER_UNIT) / METERS_PER_CELL),
});

export interface WalkModeDeps {
  readonly cameraReady: () => boolean;
  readonly scene: TabletopScene;
  readonly ui: UiState;
  readonly client: GameClient;
  readonly canvas: HTMLCanvasElement;
  /** Turns the table's orbit camera on or off. */
  readonly setOrbitEnabled: (enabled: boolean) => void;
}

/**
 * Walking as your character inside a world pack's place (slice #95): first person at eye height,
 * WASD or arrows to move, drag to look, F or Esc back to the table. The eye moves freely inside
 * the walls the player's map view shows; whenever it enters a new cell the session is asked to
 * move the character there (MoveCharacter, cell snapped). The session decides: a refused move
 * brings the eye back to where the character stands. Clicking a place still walks there.
 */
export class WalkMode {
  private walking = false;
  private readonly walker = new Walker();
  private readonly held = new Set<'forward' | 'back' | 'left' | 'right'>();
  private run = false;
  private idle = 0;
  private turnId: number | undefined;
  private cancelStep: (() => void) | undefined;
  private pending: { cell: GridCell; age: number } | undefined;
  private map: { key: string; grid: GridMap } | undefined;
  private characterId: string | undefined;
  private saved:
    | { position: Vector3; quaternion: Quaternion; near: number; far: number; background: unknown }
    | undefined;
  private drag: { x: number; y: number } | undefined;
  private readonly hint: HTMLDivElement;

  constructor(private readonly deps: WalkModeDeps) {
    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', () => this.held.clear());
    deps.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', () => (this.drag = undefined));
    this.hint = document.createElement('div');
    this.hint.className = 'walk-hint';
    Object.assign(this.hint.style, {
      position: 'fixed',
      left: '18px',
      bottom: '18px',
      maxWidth: '520px',
      padding: '6px 14px',
      borderRadius: '8px',
      background: 'rgba(20, 14, 8, 0.78)',
      color: '#f3e6cf',
      font: '14px system-ui, sans-serif',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '20',
    });
    document.body.append(this.hint);
  }

  get active(): boolean {
    return this.walking;
  }

  /** Whether walking is possible now: a world pack is drawn and you have a character here. */
  available(): boolean {
    return (
      !this.deps.ui.arriving.value &&
      !!this.deps.ui.view.value?.gameMasterId &&
      this.deps.cameraReady() &&
      !!this.deps.scene.worldPresentation &&
      !!this.yourCharacter(this.deps.ui.view.value)
    );
  }

  toggle(): void {
    if (this.walking) this.exit();
    else this.enter();
  }

  enter(): void {
    const world = this.deps.scene.worldPresentation;
    const view = this.deps.ui.view.value;
    const character = this.yourCharacter(view);
    if (!world || !view || !character || this.walking || !this.available()) {
      if (!world) this.deps.ui.notify('There is no 3D place to walk in here yet.');
      return;
    }
    const { scene } = this.deps;
    const camera = scene.camera;
    this.saved = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      near: camera.near,
      far: camera.far,
      background: scene.scene.background,
    };
    this.walking = true;
    this.turnId = view.encounter?.turn?.turnId;
    this.characterId = character.entityId;
    const at =
      scene.board.creatureFramePosition(character.entityId) ??
      new Vector3(
        character.position.x * METERS_PER_UNIT,
        0,
        character.position.z * METERS_PER_UNIT,
      );
    this.walker.placeAt(at.x, at.z);
    this.walker.pitch = -0.08;
    this.pending = undefined;
    this.idle = FOLLOW_AFTER;
    this.deps.setOrbitEnabled(false);
    world.setWalking(true);
    world.sync(view, character.entityId);
    scene.board.setCreatureHidden(character.entityId);
    this.applySky(world);
    this.hint.textContent = `Walking as ${character.name}. WASD or arrows to move, Shift to hurry, drag to look, F or Esc to return to the table.`;
    this.hint.style.display = 'block';
  }

  exit(): void {
    if (!this.walking) return;
    this.cancelStep?.();
    this.pending = undefined;
    this.walking = false;
    this.held.clear();
    const { scene } = this.deps;
    const world = scene.worldPresentation;
    world?.setWalking(false);
    const view = this.deps.ui.view.value;
    if (world && view) world.sync(view);
    scene.board.setCreatureHidden(null);
    const saved = this.saved;
    if (saved) {
      scene.camera.position.copy(saved.position);
      scene.camera.quaternion.copy(saved.quaternion);
      scene.camera.near = saved.near;
      scene.camera.far = saved.far;
      scene.camera.updateProjectionMatrix();
      scene.scene.background = saved.background as Color;
    }
    this.deps.setOrbitEnabled(true);
    this.hint.style.display = 'none';
  }

  update(dt: number): void {
    if (!this.walking) return;
    const { scene, ui } = this.deps;
    const world = scene.worldPresentation;
    const view = ui.view.value;
    const character = view?.creatures.find((c) => c.entityId === this.characterId);
    if (!world || !view || !character || !this.available()) {
      this.exit();
      return;
    }
    const turn = view.encounter?.turn;
    if (
      this.turnId !== turn?.turnId ||
      (view.encounter && turn?.creatureId !== character.entityId)
    ) {
      this.turnId = turn?.turnId;
      this.cancelStep?.();
      this.pending = undefined;
      this.held.clear();
      this.walker.placeAt(
        character.position.x * METERS_PER_UNIT,
        character.position.z * METERS_PER_UNIT,
      );
    }
    const grid = this.gridFor(view);
    const input = {
      forward: (this.held.has('forward') ? 1 : 0) - (this.held.has('back') ? 1 : 0),
      strafe: (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0),
      run: this.run,
    };
    const moving = input.forward !== 0 || input.strafe !== 0;
    this.idle = moving ? 0 : this.idle + dt;
    if (moving && !this.pending) {
      // Others' squares are theirs: walk round them (the session would refuse the move anyway).
      const taken = new Set(
        view.creatures
          .filter((c) => c.entityId !== character.entityId)
          .map((c) => {
            const cell = cellOf(c);
            return `${cell.col},${cell.row}`;
          }),
      );
      this.walker.step(grid, input, dt, (cell) => taken.has(`${cell.col},${cell.row}`));
    }

    const size = footprintCells(character.size);
    const standing = anchorCellAt(character.position, size);
    const rollback = () => {
      this.cancelStep?.();
      this.pending = undefined;
      this.held.clear();
      this.walker.placeAt(
        character.position.x * METERS_PER_UNIT,
        character.position.z * METERS_PER_UNIT,
      );
    };
    if (this.pending) {
      this.pending.age += dt;
      const answered =
        this.pending.cell.col === standing.col && this.pending.cell.row === standing.row;
      if (answered) {
        this.cancelStep?.();
        this.pending = undefined;
      } else if (this.pending.age > MOVE_TIMEOUT) {
        // Not allowed (or not yet): back to where the character really is.
        rollback();
        this.idle = FOLLOW_AFTER;
      }
    }
    const offset = (size - 1) / 2;
    const here = {
      col: Math.floor(this.walker.x / METERS_PER_CELL - offset),
      row: Math.floor(this.walker.z / METERS_PER_CELL - offset),
    };
    const away = here.col !== standing.col || here.row !== standing.row;
    if (moving && away && !this.pending) {
      this.pending = { cell: here, age: 0 };
      if (
        Math.max(Math.abs(standing.col - here.col), Math.abs(standing.row - here.row)) > 1 ||
        (view.encounter && turn?.creatureId !== character.entityId)
      ) {
        rollback();
        return;
      }
      this.cancelStep = this.deps.client.submitStep(
        {
          type: 'MoveCharacter',
          payload: {
            characterId: character.entityId,
            destination: here,
            immediateOnly: true,
            ...(turn ? { turnId: turn.turnId } : {}),
          },
        },
        rollback,
      );
    }
    if (!moving && !this.pending && this.idle >= FOLLOW_AFTER) {
      // Follow the miniature: a click to move, a refused move, a push.
      const mini = scene.board.creatureFramePosition(character.entityId);
      if (mini) {
        const k = Math.min(1, dt * 6);
        if (away || Math.hypot(mini.x - this.walker.x, mini.z - this.walker.z) > 0.05) {
          this.walker.placeAt(
            this.walker.x + (mini.x - this.walker.x) * k,
            this.walker.z + (mini.z - this.walker.z) * k,
          );
        }
      }
    }
    world.sync(view, character.entityId);
    this.applySky(world);
    this.placeCamera(world);
  }

  private placeCamera(world: WorldPresentation): void {
    const { scene } = this.deps;
    const frame = scene.board.mapFrame;
    frame.updateWorldMatrix(true, false);
    const eye = frame.localToWorld(
      new Vector3(this.walker.x, world.manifest.eyeHeight, this.walker.z),
    );
    const scale = frame.getWorldScale(new Vector3()).x;
    const frameTurn = frame.getWorldQuaternion(new Quaternion());
    const look = new Quaternion().setFromEuler(
      new Euler(this.walker.pitch, this.walker.yaw, 0, 'YXZ'),
    );
    const camera = scene.camera;
    camera.position.copy(eye);
    camera.quaternion.copy(frameTurn.multiply(look));
    const near = 0.05 * scale;
    if (Math.abs(camera.near - near) > near * 0.01) {
      camera.near = near;
      camera.far = 400 * scale;
      camera.updateProjectionMatrix();
    }
  }

  private applySky(world: WorldPresentation): void {
    const sky = world.activeSky;
    const background = this.deps.scene.scene.background;
    if (sky && background instanceof Color) {
      if (background.getHexString() !== sky.slice(1).toLowerCase()) {
        this.deps.scene.scene.background = new Color(sky);
      }
    } else if (sky) this.deps.scene.scene.background = new Color(sky);
    else if (this.saved) this.deps.scene.scene.background = this.saved.background as Color;
  }

  private gridFor(view: PlayerView): GridMap {
    const key = `${view.location.id}:${view.seq}`;
    if (this.map?.key !== key) this.map = { key, grid: gridMapFromView(view.location.map) };
    return this.map.grid;
  }

  private yourCharacter(view: PlayerView | undefined): CreatureView | undefined {
    if (!view) return undefined;
    const selected = this.deps.ui.selectedCreatureId.value;
    const mine = view.creatures.filter((c) => c.controlledBy === view.you.playerId);
    return mine.find((c) => c.entityId === selected) ?? mine[0];
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'f' && !event.repeat) {
      if (this.walking || this.available()) {
        this.toggle();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (!this.walking) return;
    if (key === 'escape') {
      this.exit();
    } else if (key === 'shift') {
      this.run = true;
    } else {
      const direction = KEYS[key];
      if (!direction) {
        // Board shortcuts (rotate, zoom, slide) mean nothing while walking.
        if (['q', 'e', 'r', '=', '+', '-', '_'].includes(key)) event.stopImmediatePropagation();
        return;
      }
      if (!event.repeat) this.held.add(direction);
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (key === 'shift') this.run = false;
    const direction = KEYS[key];
    if (direction) this.held.delete(direction);
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.walking || event.button !== 0) return;
    this.drag = { x: event.clientX, y: event.clientY };
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.walking || !this.drag) return;
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    this.drag = { x: event.clientX, y: event.clientY };
    this.walker.look(-dx / LOOK_PX_PER_RADIAN, -dy / LOOK_PX_PER_RADIAN);
  };
}
