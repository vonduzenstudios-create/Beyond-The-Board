import { footprintCells, GRID_STEP_COST_FEET } from '@btb/rules';
import { METERS_PER_CELL, METERS_PER_UNIT, type Position } from '@btb/core';
import type { CreatureView, PlayerView } from '@btb/protocol';
import {
  fitStandingPoint,
  standingEyeHeight,
  type TabletopScene,
  type WorldPresentation,
} from '@btb/rendering';
import {
  anchorCellAt,
  canFootprintStep,
  cellKey,
  regionIndexAt,
  NEIGHBOR_OFFSETS,
  cellsEqual,
  combatStepCost,
  footprintAt,
  gridMapFromView,
  type GridCell,
  type GridMap,
} from '@btb/spatial';
import {
  adventureShortcut,
  dashOptions,
  doorAction,
  heldKeys,
  movementStatus,
  type UiState,
} from '@btb/ui';
import { rememberControl, type PreferenceStore as WalkStorage } from '../app/desktop-preferences';
import { Color, Euler, Quaternion, Vector3 } from 'three';
import { panelNavigationKey } from '../interaction/panel-navigation';
import type { GameClient } from '../net/game-client';
import { samePosition, walkPosition } from './walk-position';
import { Walker, passageClear } from './walker';
import {
  firstRiskStep,
  disengageOptions,
  movementBalance,
  movementExtras,
  movementPreview,
} from '../interaction/movement-preview';
import {
  stairDestination,
  stairApproach,
  blockedStairApproach,
  COMBAT_STAIRS,
  isCombatExit,
} from './stair-step';

/** Independent desktop preferences. These stay outside campaign saves. */
export function rememberWalkingSpeed(
  percent: UiState['walkPercent'],
  storage: WalkStorage = () => localStorage,
) {
  return rememberControl(percent, storage, 'btb.walkPercent', [50, 75, 100]);
}
export function rememberSnapTurn(
  snap: UiState['snapTurn'],
  storage: WalkStorage = () => localStorage,
) {
  return rememberControl(snap, storage, 'btb.snapTurn', [false, true]);
}

export function rememberFieldOfView(
  value: UiState['walkFov'],
  storage: WalkStorage = () => localStorage,
) {
  return rememberControl(value, storage, 'btb.walkFov', [60, 71, 85]);
}

export function rememberEyeLevel(
  value: UiState['characterEyeLevel'],
  storage: WalkStorage = () => localStorage,
) {
  return rememberControl(value, storage, 'btb.characterEyeLevel', [false, true]);
}

export function rememberLookMode(
  value: UiState['dragLookOnly'],
  storage: WalkStorage = () => localStorage,
) {
  return rememberControl(value, storage, 'btb.dragLookOnly', [false, true]);
}

export function rememberPointerLook(
  ui: Pick<UiState, 'lookPercent' | 'invertLook'>,
  storage: WalkStorage = () => localStorage,
) {
  const speed = rememberControl(
    ui.lookPercent,
    storage,
    'btb.lookPercent',
    [50, 75, 100, 125, 150],
  );
  const invert = rememberControl(ui.invertLook, storage, 'btb.invertLook', [false, true]);
  return () => {
    speed();
    invert();
  };
}

const LOOK_RADIANS_PER_PIXEL = 0.00356;
/** Seconds a move may stay unanswered before the eye goes back to where the character stands. */
const MOVE_TIMEOUT = 2.5;

const bearings = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
/** The local camera looks north at yaw zero and turns left for positive angles. */
export function walkBearing(yaw: number): string {
  const eighth = Math.round((-yaw * 4) / Math.PI);
  return bearings[((eighth % 8) + 8) % 8]!;
}

/** A deliberate single step or a straight route past passable occupants.
 * Outside combat, also allow a deliberate step onto a known stair run.
 * Never choose a detour, predict the far side or quote a combat stair price. */
function passageAhead(view: PlayerView, mover: CreatureView, grid: GridMap, bearing: string) {
  if (footprintCells(mover.size) !== 1) return;
  const angle = (bearings.indexOf(bearing) * Math.PI) / 4;
  const dc = Math.round(Math.sin(angle)),
    dr = -Math.round(Math.cos(angle));
  const { from, impassable, noStopping, pathTo } = movementPreview(view, mover, grid);
  if (!view.encounter && view.location.stairs?.length) {
    const approach = stairApproach(view, grid, mover);
    if (approach && approach.tile.col === from.col + dc && approach.tile.row === from.row + dr) {
      const destination = approach.treads.at(-1)!;
      const path = pathTo(destination);
      if (
        !path ||
        path.cells.length !== approach.treads.length ||
        !path.cells.every((cell, i) => cellsEqual(cell, approach.treads[i]!))
      )
        return;
      return {
        destination,
        feet: path.costFeet,
        steps: path.cells.length,
        line: path.cells,
        stair: true,
      };
    }
  }
  const line: GridCell[] = [];
  // Allow for four occupied squares (one Gargantuan footprint).
  for (let i = 1; i <= 5; i++) {
    const cell = { col: from.col + dc * i, row: from.row + dr * i };
    const key = cellKey(cell);
    if (impassable.has(key) || !canFootprintStep(grid, line.at(-1) ?? from, cell, 1)) return;
    const region = grid.regions[regionIndexAt(grid, cell)]?.id;
    if (
      view.location.stairs?.some((s) => s.via === region) ||
      !cellsEqual(cell, stairDestination(view, grid, mover, cell))
    )
      return;
    line.push(cell);
    if (noStopping.has(key)) continue;
    if (view.encounter && !view.encounter.turn) return;
    const path = pathTo(cell);
    if (!path || path.cells.length !== i || !path.cells.every((c, j) => cellsEqual(c, line[j]!)))
      return;
    return { destination: cell, feet: path.costFeet, steps: i, line, stair: false };
  }
  return undefined;
}

/** A terrain price, never a promise that a step is free of obstacles. */
export function difficultGroundHint(
  grid: GridMap,
  from: GridCell,
  size: number,
  factor: number,
): string {
  if (!grid.difficultTerrain) return '';
  const directions: string[] = [];
  let cost = 0;
  for (const [dc, dr] of NEIGHBOR_OFFSETS) {
    const to = { col: from.col + dc, row: from.row + dr };
    const feet = combatStepCost(grid, to, size, factor);
    if (feet <= GRID_STEP_COST_FEET * factor || !canFootprintStep(grid, from, to, size)) continue;
    cost = feet;
    directions.push(walkBearing(Math.atan2(-dc, -dr)));
  }
  return directions.length
    ? ' · Difficult ground ' + directions.join(', ') + ' · ' + cost + ' ft to enter'
    : '';
}

function stepHint(
  cost: number,
  turn: NonNullable<NonNullable<PlayerView['encounter']>['turn']>,
  minimum = false,
): string {
  return (
    (minimum ? 'An ordinary step' : 'This step') +
    ` needs ${cost} ft · ${turn.movementLeftFeet} ft left` +
    dashOptions(turn, cost) +
    ' · Look with the arrow keys · F returns to table'
  );
}

const KEYS: Record<string, 'forward' | 'back' | 'left' | 'right'> = {
  w: 'forward',
  s: 'back',
  a: 'left',
  d: 'right',
};

function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.tagName === 'INPUT' ||
      element.tagName === 'SELECT' ||
      element.tagName === 'TEXTAREA' ||
      element.isContentEditable)
  );
}

/** Prefer the nearest projected doorway in front of the player, in map coordinates. */
export function facingDoor(objects: PlayerView['objects'], eye: Pick<Walker, 'x' | 'z' | 'yaw'>) {
  let nearest: PlayerView['objects'][number] | undefined;
  let distance = 2.5;
  for (const object of objects) {
    if (object.kind !== 'door') continue;
    const [a, b] = object.cells;
    if (!a || !b) continue;
    const dx = (a.col + b.col + 1) / 2 - eye.x / METERS_PER_CELL;
    const dz = (a.row + b.row + 1) / 2 - eye.z / METERS_PER_CELL;
    const d = Math.hypot(dx, dz);
    if (d < distance && -dx * Math.sin(eye.yaw) - dz * Math.cos(eye.yaw) >= d * 0.4) {
      nearest = object;
      distance = d;
    }
  }
  return nearest;
}

export interface WalkModeDeps {
  readonly skipThrow?: () => boolean;
  readonly throwing?: () => boolean;
  readonly aim?: () => void;
  readonly talk?: (id: string) => void;
  readonly canTalk?: (id: string) => boolean;
  readonly doorsBlocked?: () => boolean;
  readonly useDoor: (id: string, actor: string) => void;
  readonly cameraReady: () => boolean;
  readonly scene: TabletopScene;
  readonly ui: UiState;
  readonly client: GameClient;
  readonly canvas: HTMLCanvasElement;
  readonly onModeChange: () => void;
  readonly cancelPress: () => void;
}

/**
 * The eye predicts against projected geometry. One short request may await the
 * host at a time. Exploration stores exact stops, combat uses turn-bound cells.
 */
export class WalkMode {
  private walking = false;
  private crossing = false;

  /** The player is still walking the same character. Forget the old input and
   * wait for the newly authorized pack without requesting pointer capture again. */
  changeBoard(id: string | undefined, loading = false): void {
    if (!this.walking) return;
    if (!id || id !== this.characterId) {
      this.exit();
      return;
    }
    this.crossing = loading;
    this.floor = undefined;
    this.resetStep();
    this.clearInput();
  }

  private sharing = false;
  private passage:
    | {
        view: PlayerView;
        characterId: string;
        bearing: string;
        turnId: number | undefined;
        route: ReturnType<typeof passageAhead>;
      }
    | undefined;
  private paused = false;
  private walkerName = '';
  private get walkHint() {
    const look = this.deps.ui.dragLookOnly.value ? 'Drag to look' : 'Esc frees cursor';
    return `Walking as ${this.walkerName}. WASD to walk · Shift to hurry · E for doors · T to talk · ${look} · F returns to table`;
  }
  private floor: string | undefined;
  private readonly walker = new Walker();
  private readonly frameTurn = new Quaternion();
  private readonly frameScale = new Vector3();
  private readonly lookTurn = new Quaternion();
  private readonly lookAngles = new Euler(0, 0, 0, 'YXZ');
  private readonly held = new Set<'forward' | 'back' | 'left' | 'right'>();
  private readonly looking = new Set<string>();
  private accepted: Position | undefined;
  private elapsed = 0;
  private dirty = false;
  private returning = 0;
  private run = false;
  private turnId: number | undefined;
  private cancelStep: (() => void) | undefined;
  private pending: { cell: GridCell; age: number; exact?: Position; passage?: true } | undefined;
  private map: { key: string; source: PlayerView['location']['map']; grid: GridMap } | undefined;
  private walkOccupancy:
    { view: PlayerView; actor: string; blocked: (cell: GridCell) => boolean } | undefined;
  private departure:
    | { view: PlayerView; grid: GridMap; actor: CreatureView; feet: number; hint: string }
    | undefined;
  private ground:
    { grid: GridMap; cell: GridCell; size: number; factor: number; hint: string } | undefined;
  private characterId: string | undefined;
  private saved:
    | {
        position: Vector3;
        quaternion: Quaternion;
        fov: number;
        near: number;
        far: number;
        background: unknown;
      }
    | undefined;
  private mouseLook = false;
  private drag: { id: number; x: number; y: number; travel: number; lock: boolean } | undefined;
  private readonly hint: HTMLDivElement;
  private readonly sight: HTMLDivElement;

  constructor(private readonly deps: WalkModeDeps) {
    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', () => {
      this.clearInput();
      this.releaseMouse();
    });
    deps.canvas.addEventListener('mousemove', this.onMouseMove);
    deps.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', () => (this.drag = undefined));
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.mouseLook = false;
      else if (!this.mouseLook || deps.ui.dragLookOnly.value) this.releaseMouse();
      this.drag = undefined;
    });
    this.hint = document.createElement('div');
    this.hint.className = 'walk-hint';
    this.hint.hidden = true;
    this.sight = document.createElement('div');
    this.sight.className = 'walk-sight';
    this.sight.hidden = true;
    document.body.append(this.hint, this.sight);
  }

  private readonly facePin = (view: PlayerView, actor: string, heading: string): void => {
    const index = bearings.indexOf(heading);
    const { ui } = this.deps;
    if (
      index < 0 ||
      !this.walking ||
      this.sharing ||
      this.crossing ||
      this.characterId !== actor ||
      ui.view.peek() !== view ||
      ui.helpOpen.peek() ||
      view.pausedByHost ||
      this.deps.throwing?.() ||
      typing(document.activeElement) ||
      this.held.size ||
      this.looking.size ||
      this.drag ||
      this.pending ||
      this.dirty ||
      this.returning
    )
      return;
    // Don't let G reuse a prompt from the previous direction.
    this.passage = undefined;
    this.walker.yaw = (-index * Math.PI) / 4;
  };

  private showHint(message: string) {
    const heading = walkBearing(this.walker.yaw);
    const facing = this.deps.ui.walkFacing;
    const previous = facing.peek();
    const actor = this.sharing ? undefined : this.characterId;
    if (!actor) facing.value = undefined;
    else if (previous?.actor !== actor || previous.heading !== heading)
      facing.value = { actor, heading, face: this.facePin };
    const text = 'Facing ' + heading + ' · ' + message;
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }

  /** Use the play panel's current conversation choices before ranking by distance. */
  private facingPerson(view: PlayerView): CreatureView | undefined {
    if (!this.deps.talk || view.encounter || view.attention || this.sharing) return;
    const { x, z, yaw } = this.walker;
    let nearest: CreatureView | undefined;
    let distance = 4 * METERS_PER_CELL;
    const east = -Math.sin(yaw),
      south = -Math.cos(yaw);
    for (const person of view.creatures) {
      if (person.faction !== 'neutral') continue;
      const dx = person.position.x * METERS_PER_UNIT - x,
        dz = person.position.z * METERS_PER_UNIT - z;
      const d = Math.hypot(dx, dz);
      if (
        d >= distance ||
        dx * east + dz * south < d * 0.55 ||
        this.deps.canTalk?.(person.entityId) === false
      )
        continue;
      nearest = person;
      distance = d;
    }
    return nearest;
  }

  private stairHint:
    { view: PlayerView; grid: GridMap; id: string; text: string; bearing?: string } | undefined;
  private combatStairs(view: PlayerView, grid: GridMap, actor: CreatureView) {
    const cached = this.stairHint;
    if (cached?.view === view && cached.grid === grid && cached.id === actor.entityId)
      return cached.text;
    const approach = blockedStairApproach(view, grid, actor);
    const text = approach ? ' · ' + approach.label + ' · ' + COMBAT_STAIRS : '';
    this.stairHint = { view, grid, id: actor.entityId, text };
    return text;
  }

  // Match the last exploration prompt. A turn or a new projection
  // can change the nearest choice between a frame and a keydown.
  private nearbyView: PlayerView | undefined;
  private shownDoor: string | undefined;
  private shownAction: string | undefined;
  private shownPerson: string | undefined;

  private nearbyHint(view: PlayerView, grid: GridMap, actor: CreatureView): string {
    if (view.encounter || view.attention || this.sharing || this.sight.hidden) return this.walkHint;
    const door = this.deps.doorsBlocked?.() ? undefined : facingDoor(view.objects, this.walker);
    const person = this.facingPerson(view);
    this.nearbyView = view;
    this.shownDoor = undefined;
    this.shownAction = undefined;
    this.shownPerson = person?.entityId;
    const cached = this.stairHint;
    if (cached?.view !== view || cached.grid !== grid || cached.id !== actor.entityId) {
      const approach = stairApproach(view, grid, actor);
      const hint = { view, grid, id: actor.entityId, text: '' };
      if (approach) {
        const here = anchorCellAt(actor.position, 1);
        const bearing = walkBearing(
          Math.atan2(here.col - approach.tile.col, here.row - approach.tile.row),
        );
        this.stairHint = {
          ...hint,
          bearing,
          text: 'Stairs · step ' + bearing + ' · ' + approach.label,
        };
      } else this.stairHint = hint;
    }
    const stairs =
      this.pending || this.returning || this.deps.doorsBlocked?.() ? '' : this.stairHint?.text;
    if (!door && !person && !stairs) return this.walkHint;
    let action = '';
    if (door) {
      if (door.use === 'passage') action = 'Walk through ' + door.name;
      else if (door.state === 'locked' && !heldKeys(view, this.characterId).includes(door.id))
        action = door.name + ' · Locked';
      else {
        this.shownDoor = door.id;
        this.shownAction = doorAction(view, this.characterId, door);
        action = 'E · ' + this.shownAction;
      }
    }
    const talk = person ? 'T · Talk to ' + person.name : '';
    return [
      stairs,
      action,
      talk,
      'WASD to walk',
      this.deps.ui.dragLookOnly.value ? 'Drag to look' : '',
      'F returns to table',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  private transition(): void {
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      this.deps.canvas.animate?.([{ filter: 'brightness(0.15)' }, { filter: 'brightness(1)' }], {
        duration: 180,
        easing: 'ease-out',
      });
  }

  get throwEye() {
    if (
      !this.walking ||
      this.crossing ||
      this.sharing ||
      !this.characterId ||
      this.pending ||
      this.dirty ||
      this.returning
    )
      return;
    const { x, z, yaw } = this.walker;
    return { id: this.characterId, x, z, yaw };
  }

  get active(): boolean {
    return this.walking;
  }

  /** Whether walking is possible now: a world pack is drawn and you have a character here. */
  available(): boolean {
    return (
      !this.deps.ui.arriving.value &&
      !this.deps.ui.view.value?.pausedByHost &&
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
      fov: camera.fov,
      near: camera.near,
      far: camera.far,
      background: scene.scene.background,
    };
    this.paused = false;
    this.walking = true;
    this.turnId = view.encounter?.turn?.turnId;
    this.characterId = character.entityId;
    this.walker.placeAt(
      character.position.x * METERS_PER_UNIT,
      character.position.z * METERS_PER_UNIT,
    );
    if (character.position.heading !== undefined)
      this.walker.yaw = (-character.position.heading * Math.PI) / 180;
    fitStandingPoint(this.walker, scene.board.walkFixtures);
    camera.fov = this.deps.ui.walkFov.value;
    camera.updateProjectionMatrix();
    this.resetStep();
    this.accepted = character.position;
    this.deps.onModeChange();
    world.setWalking(true);
    world.sync(view, character.entityId);
    this.floor = world.activeSceneId;
    scene.board.setCreatureHidden(character.entityId);
    this.applySky(world);
    // Request capture synchronously while F still carries the browser's user activation.
    if (!view.encounter) this.startMouseLook();
    this.walkerName = character.name;
    this.showHint(this.walkHint);
    this.hint.hidden = false;
    this.sight.hidden = false;
    this.transition();
  }

  exit(): void {
    if (!this.walking) return;
    const current = this.deps.ui.view.value;
    const actor = current?.creatures.find((c) => c.entityId === this.characterId);
    if (
      current &&
      actor &&
      this.dirty &&
      !this.pending &&
      !current.encounter &&
      !current.attention &&
      this.accepted &&
      samePosition(this.accepted, actor.position) &&
      this.available()
    ) {
      this.commitPosition(current, actor, anchorCellAt(actor.position, footprintCells(actor.size)));
    }
    this.resetStep();
    this.walking = false;
    this.walkOccupancy = undefined;
    this.deps.ui.walkFacing.value = undefined;
    this.crossing = false;
    this.sharing = false;
    this.clearInput();
    this.releaseMouse();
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
      scene.camera.fov = saved.fov;
      scene.camera.near = saved.near;
      scene.camera.far = saved.far;
      scene.camera.updateProjectionMatrix();
      scene.scene.background = saved.background as Color;
    }
    this.deps.onModeChange();
    this.hint.hidden = true;
    this.sight.hidden = true;
    this.transition();
  }

  update(dt: number): void {
    if (!this.walking) return;
    this.nearbyView = undefined;
    const { scene, ui } = this.deps;
    const world = scene.worldPresentation;
    const view = ui.view.value;
    const character = view?.creatures.find((c) => c.entityId === this.characterId);
    this.sight.hidden =
      !!this.deps.throwing?.() || !world || ui.helpOpen.value || typing(document.activeElement);
    if (this.crossing && !world && character) {
      this.clearInput();
      return;
    }
    this.crossing = false;
    if (!world || !view || !character || !this.available()) {
      this.exit();
      return;
    }
    if (
      ui.dragLookOnly.value ||
      view.encounter ||
      typing(document.activeElement) ||
      ui.helpOpen.value
    )
      this.releaseMouse();
    const link = view.companions?.find(
      (c) => c.characterId === character.entityId && c.senses?.active && c.senses.canSee,
    );
    const eye = link && view.creatures.find((c) => c.entityId === link.entityId);
    world.sync(view, eye?.entityId ?? character.entityId);
    if (this.sharing !== !!eye) {
      this.sharing = !!eye;
      this.resetStep();
      scene.board.setCreatureHidden(eye?.entityId ?? character.entityId);
      this.floor = undefined;
    }
    // A personal lens affects this camera only. Reapply it if a floor
    // change or tabletop layout update reset the camera projection.
    if (scene.camera.fov !== ui.walkFov.value) {
      scene.camera.fov = ui.walkFov.value;
      scene.camera.updateProjectionMatrix();
    }
    // Do not interpolate the eye through the gap between two floor meshes.
    if (this.floor !== world.activeSceneId) {
      this.floor = world.activeSceneId;
      scene.board.setCreatureHidden(eye?.entityId ?? character.entityId);
      this.resetStep();
      this.clearInput();
      this.walker.placeAt(
        character.position.x * METERS_PER_UNIT,
        character.position.z * METERS_PER_UNIT,
      );
      fitStandingPoint(this.walker, scene.board.walkFixtures);
    }
    const turn = view.encounter?.turn;
    if (
      this.turnId !== turn?.turnId ||
      (view.encounter && turn?.creatureId !== character.entityId)
    ) {
      this.turnId = turn?.turnId;
      this.resetStep();
      this.held.clear();
      this.walker.placeAt(
        character.position.x * METERS_PER_UNIT,
        character.position.z * METERS_PER_UNIT,
      );
      fitStandingPoint(this.walker, scene.board.walkFixtures);
    }
    if (typing(document.activeElement) || ui.helpOpen.value) this.clearInput();
    const look = (key: string) => Number(this.looking.has(key));
    this.walker.look(
      (look('arrowleft') - look('arrowright')) * dt * 1.854,
      (look('arrowup') - look('arrowdown')) * dt * 1.45,
    );
    if (eye) {
      this.showHint(
        'Seeing through ' +
          eye.name +
          '. Look with the arrow keys or mouse. Return to your own senses to walk. F to return to the table.',
      );
      this.held.clear();
      this.applySky(world);
      this.placeCamera(world, character, eye);
      return;
    }
    this.paused = !!view.attention;
    if (this.paused) {
      this.showHint(
        'Movement is paused until the Game Master finishes. You can still look around.',
      );
      this.held.clear();
      this.resetStep();
      this.walker.placeAt(
        character.position.x * METERS_PER_UNIT,
        character.position.z * METERS_PER_UNIT,
      );
      fitStandingPoint(this.walker, scene.board.walkFixtures);
      this.applySky(world);
      this.placeCamera(world, character);
      return;
    }
    const grid = this.gridFor(view);
    const size = footprintCells(character.size);
    const standing = anchorCellAt(character.position, size);
    const confirmed = character.position;
    const pending = this.pending;
    if (pending) {
      pending.age += dt;
      const answered = pending.exact
        ? samePosition(pending.exact, confirmed)
        : pending.cell.col === standing.col && pending.cell.row === standing.row;
      if (answered) {
        this.resetStep();
        this.accepted = confirmed;
        // G never predicts a landing. Snap to it before applying new walking input.
        if (pending.exact || pending.passage || !this.held.size) {
          this.walker.placeAt(confirmed.x * METERS_PER_UNIT, confirmed.z * METERS_PER_UNIT);
          fitStandingPoint(this.walker, scene.board.walkFixtures);
        } else this.dirty = true;
      } else if (pending.age > MOVE_TIMEOUT) this.refused();
    }
    // A door approach, another view or a reconnect can move us even within one square.
    // Never send an old prediction from the new source position.
    if (this.accepted && !samePosition(this.accepted, confirmed)) {
      this.resetStep();
      this.clearInput();
      this.walker.placeAt(confirmed.x * METERS_PER_UNIT, confirmed.z * METERS_PER_UNIT);
      fitStandingPoint(this.walker, scene.board.walkFixtures);
    }
    this.accepted = confirmed;
    // Never carry a held key across a roll or an exhausted turn. Looking stays available.
    const locked =
      view.encounter &&
      (!turn?.yours ||
        turn.creatureId !== character.entityId ||
        character.down ||
        turn.paralyzed ||
        turn.aimed ||
        turn.speedFeet === 0 ||
        !!view.encounter.roll);
    const factor = turn?.movementCostFactor ?? (turn?.prone ? 2 : 1);
    const minimum = GRID_STEP_COST_FEET * factor;
    const tooShort = turn && turn.movementLeftFeet < minimum;
    let hint =
      turn?.yours && turn.creatureId === character.entityId
        ? turn.movementLeftFeet + ' ft left · WASD to move · Arrows to look · F returns to table'
        : this.walkHint;
    const motion = turn && turn.creatureId === character.entityId ? movementStatus(turn) : '';
    if (locked || tooShort) {
      this.held.clear();
      if (view.encounter?.roll) hint = 'Waiting for a roll. You can still look around.';
      else if (!turn?.yours || turn.creatureId !== character.entityId)
        hint = 'Waiting for your turn. You can still look around.';
      else if (locked)
        hint = (motion || 'You cannot move right now') + '. You can still look around.';
      else if (turn) hint = stepHint(minimum, turn, true);
    } else if (turn?.yours && grid.difficultTerrain && !this.pending && !this.returning) {
      let ground = this.ground;
      if (
        !ground ||
        ground.grid !== grid ||
        ground.size !== size ||
        ground.factor !== factor ||
        !cellsEqual(ground.cell, standing)
      ) {
        ground = {
          grid,
          cell: standing,
          size,
          factor,
          hint: difficultGroundHint(grid, standing, size, factor),
        };
        this.ground = ground;
      }
      hint += ground.hint;
    }
    if (!locked && motion) hint += ' · ' + motion;
    if (
      !locked &&
      !tooShort &&
      turn?.departureRisks &&
      !turn.disengaged &&
      !this.pending &&
      !this.returning
    ) {
      // Compute only when the projected board changes. Ordinary walking
      // must be able to land. A through move has its own price and hint below.
      const feet = turn.movementLeftFeet;
      if (
        this.departure?.view !== view ||
        this.departure.grid !== grid ||
        this.departure.actor !== character ||
        this.departure.feet !== feet
      ) {
        const preview = movementPreview(view, character, grid);
        const directions = turn.departureRisks
          .filter((cell) => {
            const path = preview.pathTo(cell);
            return path?.cells.length === 1 && path.costFeet <= feet;
          })
          .map((c) => walkBearing(Math.atan2(standing.col - c.col, standing.row - c.row)));
        this.departure = {
          view,
          grid,
          actor: character,
          feet,
          hint: directions.length
            ? ' · Opportunity Attack risk on first step ' + directions.join(', ')
            : '',
        };
      }
      hint += this.departure.hint;
      if (this.departure.hint) hint += disengageOptions(turn);
    } else this.departure = undefined;
    if (this.returning) {
      this.showHint(hint);
      const target = fitStandingPoint(
        new Vector3(confirmed.x * METERS_PER_UNIT, 0, confirmed.z * METERS_PER_UNIT),
        scene.board.walkFixtures,
      );
      this.returning = Math.max(0, this.returning - dt);
      const t = dt / (dt + this.returning);
      this.walker.placeAt(
        this.walker.x + (target.x - this.walker.x) * t,
        this.walker.z + (target.z - this.walker.z) * t,
      );
      this.applySky(world);
      this.placeCamera(world, character);
      return;
    }
    const input = {
      forward: Number(this.held.has('forward')) - Number(this.held.has('back')),
      strafe: Number(this.held.has('right')) - Number(this.held.has('left')),
      run: this.run,
      pacePercent: this.deps.ui.walkPercent.value,
    };
    const moving = input.forward !== 0 || input.strafe !== 0;
    if (turn?.yours && !locked && !tooShort && !this.pending && !this.sight.hidden)
      hint += this.combatStairs(view, grid, character);
    const offset = (size - 1) / 2;
    const anchor = (x: number, z: number) => ({
      col: Math.floor(x / METERS_PER_CELL - offset),
      row: Math.floor(z / METERS_PER_CELL - offset),
    });
    if (moving && !this.pending) {
      if (
        this.walker.step(
          grid,
          input,
          dt,
          this.occupiedCells(view, character.entityId),
          scene.board.walkFixtures,
          turn
            ? (x, z) => {
                const next = anchor(x, z);
                if (cellsEqual(next, standing)) return true;
                // The host rejects changes of map during an encounter. Stop
                // before predicting the automatic trip or spending movement.
                if (
                  view.location.stairs?.length &&
                  isCombatExit(view, grid, stairDestination(view, grid, character, next))
                ) {
                  if (!hint.includes(COMBAT_STAIRS)) hint += ' · ' + COMBAT_STAIRS;
                  return false;
                }
                const cost = combatStepCost(grid, next, size, factor);
                if (cost <= turn.movementLeftFeet) return true;
                hint = stepHint(cost, turn);
                return false;
              }
            : undefined,
        )
      ) {
        this.dirty = true;
      }
      if (this.dirty) this.elapsed += dt;
    }
    if (!view.encounter) hint = this.nearbyHint(view, grid, character);
    if (
      (turn || (!view.encounter && !character.down && !this.deps.doorsBlocked?.())) &&
      !locked &&
      !tooShort &&
      !moving &&
      !this.dirty &&
      !this.pending &&
      !this.returning &&
      !this.sight.hidden
    ) {
      const bearing = walkBearing(this.walker.yaw);
      if (
        this.passage?.view !== view ||
        this.passage.bearing !== bearing ||
        this.passage.characterId !== character.entityId ||
        this.passage.turnId !== turn?.turnId
      ) {
        this.passage = {
          view,
          characterId: character.entityId,
          bearing,
          turnId: turn?.turnId,
          route: this.clearPassage(view, character, grid, bearing),
        };
      }
      const stairs = this.stairHint;
      if (
        !view.encounter &&
        stairs?.view === view &&
        stairs.id === character.entityId &&
        stairs.bearing &&
        stairs.bearing !== bearing
      )
        hint += ' · H · Face stairs';
      const route = this.passage.route;
      if (route)
        hint += !turn
          ? route.stair
            ? ' · G · Take stairs'
            : route.steps === 1
              ? ' · G · Step ' + bearing
              : ' · G · Walk past · ' + route.steps + ' squares ' + bearing
          : route.steps === 1
            ? route.feet <= turn.movementLeftFeet
              ? ' · G · Step ' + bearing + ' · ' + route.feet + ' ft'
              : ' · Step ' + bearing + ' requires ' + route.feet + ' ft'
            : route.feet <= turn.movementLeftFeet
              ? ' · G · Move ' + route.steps + ' squares ' + bearing + ' · ' + route.feet + ' ft'
              : ' · Moving past requires ' + route.feet + ' ft';
      if (route && turn) {
        hint += ' · ' + movementBalance(turn.movementLeftFeet, route.feet);
        hint += movementExtras(turn, route.steps, route.feet);
        hint += dashOptions(turn, route.feet);
      }
      if (route && route.steps > 1 && turn && route.feet <= turn.movementLeftFeet) {
        const step = firstRiskStep(turn, route.line);
        if (step)
          hint +=
            ' · G may provoke an Opportunity Attack on ' +
            (step === 1 ? 'the first step' : 'step ' + step) +
            (this.departure?.hint ? '' : disengageOptions(turn));
      }
    } else this.passage = undefined;
    this.showHint(hint);
    if (this.dirty && !this.pending) {
      const here = anchor(this.walker.x, this.walker.z);
      const away = here.col !== standing.col || here.row !== standing.row;
      if (
        away &&
        (Math.max(Math.abs(standing.col - here.col), Math.abs(standing.row - here.row)) > 1 ||
          (view.encounter && turn?.creatureId !== character.entityId))
      ) {
        this.refused();
      } else if (away || !moving || this.elapsed >= 0.5 - 1e-9) {
        const destination = away ? stairDestination(view, grid, character, here) : here;
        if (view.encounter || destination.col !== here.col || destination.row !== here.row) {
          // Combat and extended stair runs still use the validated grid route.
          if (away) {
            this.dirty = false;
            this.elapsed = 0;
            this.pending = { cell: destination, age: 0 };
            this.cancelStep = this.deps.client.submitStep(
              {
                type: 'MoveCharacter',
                payload: {
                  characterId: character.entityId,
                  destination,
                  immediateOnly: true,
                  ...(turn ? { turnId: turn.turnId } : {}),
                },
              },
              this.refused,
            );
          } else if (!moving) this.refused();
        } else this.commitPosition(view, character, here);
      }
    }
    this.applySky(world);
    this.placeCamera(world, character);
  }

  private clearPassage(view: PlayerView, actor: CreatureView, grid: GridMap, bearing: string) {
    const route = passageAhead(view, actor, grid, bearing);
    if (!route || !passageClear(grid, this.walker, route.line, this.deps.scene.board.walkFixtures))
      return;
    return route;
  }

  private resetStep(): void {
    this.nearbyView = undefined;
    this.departure = undefined;
    this.passage = undefined;
    this.cancelStep?.();
    this.cancelStep = undefined;
    this.pending = undefined;
    this.dirty = false;
    this.elapsed = 0;
    this.returning = 0;
    this.accepted = undefined;
  }

  private readonly refused = (): void => {
    this.resetStep();
    this.held.clear();
    this.returning = 0.16;
  };

  private commitPosition(view: PlayerView, actor: CreatureView, cell: GridCell): void {
    this.dirty = false;
    this.elapsed = 0;
    const from = actor.position;
    const exact = walkPosition(this.walker, cell, footprintCells(actor.size), from.y);
    if (samePosition(exact, from)) return;
    this.pending = { cell, age: 0, exact };
    this.cancelStep = this.deps.client.submitStep(
      {
        type: 'StepCharacter',
        payload: {
          characterId: actor.entityId,
          locationId: view.location.id,
          from,
          destination: exact,
        },
      },
      this.refused,
    );
  }

  private placeCamera(world: WorldPresentation, character: CreatureView, eye?: CreatureView): void {
    const { scene } = this.deps;
    const frame = scene.board.mapFrame;
    frame.updateWorldMatrix(true, false);
    const sceneHeight = world.manifest.eyeHeight;
    const height =
      this.deps.ui.characterEyeLevel.value && character.miniature && !eye
        ? Math.min(sceneHeight, standingEyeHeight(character.miniature) ?? sceneHeight)
        : sceneHeight;
    // Read one current frame matrix. localToWorld and the world getters
    // would each update the same ancestor chain again.
    const camera = scene.camera;
    const matrix = frame.matrixWorld;
    const point = camera.position;
    matrix.decompose(point, this.frameTurn, this.frameScale);
    const scale = this.frameScale.x;
    if (eye) point.set(eye.position.x * METERS_PER_UNIT, 0.5, eye.position.z * METERS_PER_UNIT);
    else point.set(this.walker.x, height, this.walker.z);
    point.applyMatrix4(matrix);
    this.lookTurn.setFromEuler(this.lookAngles.set(this.walker.pitch, this.walker.yaw, 0));
    camera.quaternion.copy(this.frameTurn.multiply(this.lookTurn));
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

  /** A replacement snapshot can have the same sequence after reconnect.
   * Only reuse the visible footprints for this exact projection and walker.
   * Contacts against furniture and doors are still resolved on each step. */
  private occupiedCells(view: PlayerView, actor: string) {
    if (this.walkOccupancy?.view === view && this.walkOccupancy.actor === actor)
      return this.walkOccupancy.blocked;
    const rows = new Map<number, Set<number>>();
    for (const c of view.creatures) {
      if (c.entityId === actor) continue;
      for (const cell of footprintAt(c.position, footprintCells(c.size))) {
        let row = rows.get(cell.row);
        if (!row) {
          row = new Set();
          rows.set(cell.row, row);
        }
        row.add(cell.col);
      }
    }
    const blocked = (cell: GridCell) => rows.get(cell.row)?.has(cell.col) ?? false;
    this.walkOccupancy = { view, actor, blocked };
    return blocked;
  }

  private gridFor(view: PlayerView): GridMap {
    const key = `${view.location.id}:${view.seq}`;
    // Reconnecting can replace the projected map at the same sequence.
    const source = view.location.map;
    if (this.map?.key !== key || this.map.source !== source) {
      this.map = { key, source, grid: gridMapFromView(source) };
      this.ground = undefined;
    }
    return this.map.grid;
  }

  private yourCharacter(view: PlayerView | undefined): CreatureView | undefined {
    if (!view) return undefined;
    const selected = this.deps.ui.selectedCreatureId.value;
    let preferred: CreatureView | undefined;
    for (const creature of view.creatures) {
      if (creature.controlledBy !== view.you.playerId) continue;
      if (creature.entityId === selected) return creature;
      if (!preferred || creature.entityId === view.you.characterIds[0]) preferred = creature;
    }
    return preferred;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (
      typing(event.target) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      panelNavigationKey(event)
    )
      return;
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
    if (key === 'escape' && this.deps.skipThrow?.()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (
      adventureShortcut(key, !!this.deps.ui.view.peek()?.encounter) &&
      !event.repeat &&
      !event.defaultPrevented &&
      !event.isComposing &&
      !this.deps.ui.helpOpen.value
    ) {
      // Leave the shortcut for the panel, which works in either camera.
      this.clearInput();
      this.releaseMouse();
      return;
    }
    if (key === 'h') {
      const stair = this.stairHint;
      const view = this.deps.ui.view.peek();
      if (
        event.repeat ||
        event.defaultPrevented ||
        event.isComposing ||
        !view ||
        view.attention ||
        view.encounter ||
        !stair?.bearing ||
        stair.view !== view ||
        stair.id !== this.characterId ||
        this.passage?.view !== view ||
        this.passage.characterId !== stair.id ||
        this.passage.bearing === stair.bearing ||
        this.sight.hidden ||
        this.deps.doorsBlocked?.()
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.facePin(view, stair.id, stair.bearing);
      return;
    }
    if (key === 'g' && (this.passage?.route || this.deps.ui.view.value?.encounter)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (
        event.repeat ||
        this.sharing ||
        this.crossing ||
        this.deps.ui.helpOpen.value ||
        typing(document.activeElement) ||
        this.deps.throwing?.() ||
        this.pending ||
        this.held.size ||
        this.dirty ||
        this.returning
      )
        return;
      const last = this.passage;
      const view = this.deps.ui.view.value;
      if (!view) return;
      const turn = view.encounter?.turn;
      if (
        !last?.route ||
        view !== last.view ||
        view.attention ||
        (view.encounter
          ? view.encounter.roll ||
            !turn?.yours ||
            turn.turnId !== last.turnId ||
            turn.creatureId !== this.characterId ||
            turn.paralyzed ||
            turn.aimed ||
            turn.speedFeet === 0
          : this.deps.doorsBlocked?.()) ||
        last.bearing !== walkBearing(this.walker.yaw)
      )
        return;
      const actor = view.creatures.find((c) => c.entityId === last.characterId);
      if (!actor || actor.down || actor.entityId !== this.characterId) return;
      const route = this.clearPassage(view, actor, this.gridFor(view), last.bearing);
      if (
        !route ||
        route.stair !== last.route.stair ||
        !cellsEqual(route.destination, last.route.destination) ||
        route.feet !== last.route.feet ||
        (turn && route.feet > turn.movementLeftFeet)
      )
        return;
      this.clearInput();
      this.passage = undefined;
      this.pending = { cell: route.destination, age: 0, passage: true };
      this.cancelStep = this.deps.client.submitStep(
        {
          type: 'MoveCharacter',
          payload: {
            characterId: actor.entityId,
            destination: route.destination,
            immediateOnly: true,
            ...(turn ? { turnId: turn.turnId } : {}),
          },
        },
        this.refused,
      );
      return;
    }
    if (key === 'e' || key === 't') {
      if (event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const view = this.deps.ui.view.value;
      if (
        event.repeat ||
        this.sharing ||
        this.sight.hidden ||
        this.deps.ui.helpOpen.value ||
        this.deps.throwing?.() ||
        !this.characterId ||
        !view ||
        view !== this.nearbyView ||
        view.encounter ||
        view.attention ||
        view.pausedByHost
      )
        return;
      if (key === 't') {
        if (!this.deps.talk) return;
        const npc = this.facingPerson(view);
        if (!npc) this.deps.ui.notify('Face someone nearby to talk.');
        else if (npc.entityId === this.shownPerson) {
          this.clearInput();
          this.releaseMouse();
          this.deps.talk(npc.entityId);
        }
        return;
      }
      if (this.deps.doorsBlocked?.()) return;
      const door = facingDoor(view.objects, this.walker);
      if (!door) this.deps.ui.notify('Face a nearby door or choose one in the play panel.');
      else if (
        door.id === this.shownDoor &&
        door.use !== 'passage' &&
        doorAction(view, this.characterId, door) === this.shownAction
      ) {
        if (door.state === 'locked') {
          this.clearInput();
          this.releaseMouse();
        }
        this.deps.useDoor(door.id, this.characterId);
      }
      return;
    }
    if (key === 'escape') {
      if (this.mouseLook || this.locked) this.releaseMouse();
      else this.exit();
    } else if (key.startsWith('arrow')) {
      if ((key === 'arrowleft' || key === 'arrowright') && this.deps.ui.snapTurn.value) {
        // Apply the increment on the first keydown only. Key-up may come
        // before the next frame and OS auto-repeat must not spin the camera.
        if (
          !event.repeat &&
          !this.deps.ui.helpOpen.value &&
          !typing(document.activeElement) &&
          !this.crossing
        )
          this.walker.look(((key === 'arrowleft' ? 1 : -1) * Math.PI) / 4, 0);
      } else this.looking.add(key);
    } else if (key === 'shift') {
      this.run = true;
    } else {
      const direction = KEYS[key];
      if (!direction) {
        // Board shortcuts (rotate, zoom, slide) mean nothing while walking.
        if (['q', 'e', 'r', '=', '+', '-', '_'].includes(key)) event.stopImmediatePropagation();
        return;
      }
      if (!event.repeat && !this.deps.ui.view.value?.attention) this.held.add(direction);
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    this.looking.delete(key);
    if (key === 'shift') this.run = false;
    const direction = KEYS[key];
    if (direction) this.held.delete(direction);
  };

  private clearInput(): void {
    this.held.clear();
    this.looking.clear();
    this.run = false;
    this.drag = undefined;
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.deps.canvas;
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.walking) return;
    if (this.locked) {
      this.deps.cancelPress();
      if (this.deps.ui.dragLookOnly.value) this.releaseMouse();
      else if (e.button === 0 && !this.sharing && !this.deps.ui.helpOpen.value) this.deps.aim?.();
      return;
    }
    // Reserve plain exploration presses in both modes. They can begin a drag
    // but must never also select, attack, or submit a move.
    const lock =
      e.button === 0 &&
      e.pointerType === 'mouse' &&
      !e.shiftKey &&
      !this.deps.ui.view.value?.encounter;
    if (lock) this.deps.cancelPress();
    this.deps.canvas.focus({ preventScroll: true });
    this.deps.canvas.setPointerCapture(e.pointerId);
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      travel: 0,
      lock: lock && !this.deps.ui.dragLookOnly.value,
    };
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const drag = this.drag;
    if (!this.walking || !drag || drag.id !== e.pointerId) return;
    this.drag = undefined;
    if (drag.lock && drag.travel <= 5 && !this.deps.ui.view.value?.encounter) {
      this.startMouseLook();
    }
  };

  private startMouseLook(): void {
    if (this.deps.ui.dragLookOnly.value) return;
    this.mouseLook = true;
    // Sandboxed browsers can deny capture. Hovering the canvas still turns the eye
    // until Escape, without requiring a button or following the cursor over the UI.
    try {
      this.deps.canvas.requestPointerLock?.()?.catch(() => {});
    } catch {
      // Older browsers may throw synchronously. Use the same hover fallback.
    }
  }

  private releaseMouse(): void {
    this.mouseLook = false;
    if (this.locked) document.exitPointerLock();
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (
      !this.walking ||
      !this.mouseLook ||
      this.deps.ui.dragLookOnly.value ||
      this.drag ||
      this.deps.ui.view.value?.encounter ||
      typing(document.activeElement) ||
      this.deps.ui.helpOpen.value
    )
      return;
    this.lookBy(e.movementX, e.movementY);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const d = this.drag;
    if (!this.walking || this.locked || !d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.travel += Math.abs(dx) + Math.abs(dy);
    this.lookBy(dx, dy);
  };

  private lookBy(dx: number, dy: number): void {
    const ui = this.deps.ui;
    const rate = LOOK_RADIANS_PER_PIXEL * (ui.lookPercent.value / 100);
    this.walker.look(-dx * rate, (ui.invertLook.value ? dy : -dy) * rate);
  }
}
