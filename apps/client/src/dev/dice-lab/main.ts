import {
  DEFAULT_GESTURE,
  DEFAULT_TABLE,
  DIE_KINDS,
  DiceTable,
  type DieKind,
  type DieShape,
  type GestureSample,
  type ReleasedGesture,
  type RollPlan,
  type ThrowParams,
  UP,
  clampToTray,
  cosmeticRandom,
  createDie,
  dieValues,
  initPhysics,
  planRoll,
  quatFromUnitVectors,
  retriesOf,
  throwFromGesture,
  throwSequence,
} from '@btb/dice';
import {
  type MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import { CUP, DiceCup } from './cup';
import { IVORY, createDieMesh } from './die-mesh';
import { PlaybackClock } from './playback-clock';
import {
  type CancelReason,
  PointerThrow,
  type TrayPoint,
  attachPointerThrow,
} from './pointer-throw';
import { createStage } from './scene';
import { projectToTray } from './tray-projection';

/**
 * Dice lab: a development-only page for the dice prototype (D1 planning and playback, D2 mouse
 * throwing, D3 the full set of dice). It stands in for the session by drawing the authoritative result itself (or taking
 * the one picked in the menu) at the moment of release, then asks the dice package for a throw
 * that lands on it and plays the recording back. The gesture only shapes the throw.
 */

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('scene'),
  dieKind: $<HTMLSelectElement>('die'),
  target: $<HTMLSelectElement>('target'),
  strength: $<HTMLInputElement>('strength'),
  speed: $<HTMLSelectElement>('speed'),
  mode: $<HTMLSelectElement>('mode'),
  follow: $<HTMLInputElement>('follow'),
  strategy: $<HTMLSelectElement>('strategy'),
  throwButton: $<HTMLButtonElement>('throw'),
  requested: $('requested'),
  detected: $('detected'),
  verdict: $('verdict'),
  stats: $('stats'),
  batch: $<HTMLButtonElement>('batch'),
  batchCount: $<HTMLSelectElement>('batch-count'),
  batchOut: $('batch-out'),
};

const DIE_NAMES: Record<DieKind, string> = {
  d4: 'd4 (read the number at the top point)',
  d6: 'd6',
  d8: 'd8',
  d10: 'd10 (0 counts as 10)',
  d12: 'd12',
  d20: 'd20',
  'd%': 'Percentile tens die (00 to 90)',
};
for (const kind of DIE_KINDS) ui.dieKind.add(new Option(DIE_NAMES[kind], kind));
ui.dieKind.value = 'd20';

const toQuaternion = (q: { x: number; y: number; z: number; w: number }) =>
  new Quaternion(q.x, q.y, q.z, q.w);

/** How a value reads on the die: "0 (10)" for a d10's 10, otherwise what is printed. */
const glyphOf = (value: number): string => {
  const glyph = shape.glyphs[shape.labels.indexOf(value)] ?? String(value);
  return Number(glyph) === value ? glyph : `${glyph} (${value})`;
};

const stage = createStage(ui.canvas, DEFAULT_TABLE.tray);
let shape: DieShape = createDie('d20');
let die = createDieMesh(shape);
stage.scene.add(die);

/**
 * Swaps the die on the tray for another kind, resting flat at the same spot with its highest
 * value showing, as a die put down by hand would. Only between rolls (the control is locked
 * otherwise), so no die in play ever changes.
 */
function useDie(kind: DieKind): void {
  const at = die.position.clone();
  stage.scene.remove(die);
  die.geometry.dispose();
  const old = die.material as MeshStandardMaterial;
  old.map?.dispose();
  old.dispose();
  shape = createDie(kind);
  // The percentile tens die is ivory, so a tens and units pair is easy to tell apart.
  die = createDieMesh(shape, kind === 'd%' ? IVORY : undefined);
  die.position.set(at.x, shape.inradius, at.z);
  const values = dieValues(shape);
  const face = shape.labels.indexOf(values[values.length - 1]!);
  const toward = shape.reading === 'bottom' ? new Vector3(0, -1, 0) : UP;
  die.quaternion.copy(toQuaternion(quatFromUnitVectors(shape.normals[face]!, toward)));
  stage.scene.add(die);
  playback = undefined;
  ui.requested.textContent = '–';
  ui.detected.textContent = '–';
  ui.verdict.textContent = 'Throw the die';
  ui.verdict.className = '';
  ui.stats.replaceChildren();
  const previous = ui.target.value;
  ui.target.replaceChildren(new Option('Random (stand-in for the session RNG)', 'random'));
  for (const v of values) ui.target.add(new Option(glyphOf(v), String(v)));
  ui.target.value = values.includes(Number(previous)) ? previous : 'random';
}
const cup = new DiceCup();
stage.scene.add(cup.object);
addEventListener('resize', () => stage.resize());

/** A close-up from above the die, drawn in the corner, so the top number can be read. */
const closeup = new PerspectiveCamera(30, 1, 0.005, 1);
const INSET = 220;
const insetLabel = document.createElement('div');
insetLabel.textContent = 'Close-up (from above)';
insetLabel.style.cssText =
  'position:fixed;right:16px;bottom:' +
  (INSET + 18) +
  'px;font-size:12px;color:#e2c99f;pointer-events:none';
document.body.append(insetLabel);

type Strategy = 'symmetry' | 'search';
const strategy = (): Strategy => (ui.strategy.value === 'search' ? 'search' : 'symmetry');

/** The authoritative result. In the game this comes from the session, never from the client. */
function authoritativeResult(): number {
  if (ui.target.value !== 'random') return Number(ui.target.value);
  const values = dieValues(shape);
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return values[buf[0]! % values.length]!;
}

function cosmeticSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]!;
}

/**
 * Reads the result from the mesh as drawn, using three.js maths and the mesh's own quaternion:
 * independent of the planner's bookkeeping. The face pointing up, or for a d4 the face it rests on
 * (whose value is the number at the top point).
 */
const scratch = new Vector3();
function detectTopFace(orientation: Quaternion): {
  face: number;
  label: number;
  alignment: number;
} {
  const sign = shape.reading === 'bottom' ? -1 : 1;
  let best = { face: 0, label: 0, alignment: -Infinity };
  shape.normals.forEach((n, i) => {
    const y = sign * scratch.set(n.x, n.y, n.z).applyQuaternion(orientation).y;
    if (y > best.alignment) best = { face: i, label: shape.labels[i]!, alignment: y };
  });
  return best;
}

/** How a roll was started: the Throw button (random throw) or a mouse gesture with the cup. */
type Source =
  | { kind: 'button' }
  | { kind: 'gesture'; gesture: ReleasedGesture; releasedAt: number; direction: Vector2 };

interface Planning {
  readonly target: number;
  readonly seed: number;
  readonly source: Source;
  readonly steps: Generator<void, RollPlan, void>;
  readonly started: number;
  busyMs: number;
  frames: number;
  worstSliceMs: number;
}

interface Playback {
  readonly plan: RollPlan;
  readonly symmetry: Quaternion;
  readonly seed: number;
  readonly presimMs: number;
  readonly frames: number;
  readonly worstSliceMs: number;
  readonly clock: PlaybackClock;
  readonly source: Source;
  /** Milliseconds from mouse release to the first frame showing the die (gesture throws). */
  latencyMs?: number;
  /**
   * A gesture throw whose plan is ready but whose cup has not yet covered the die at the release
   * point. Playback (and with it the die's new orientation) starts only once it has.
   */
  waiting: boolean;
  done: boolean;
}

let table: DiceTable | undefined;
let planning: Planning | undefined;
let playback: Playback | undefined;
/** True while the automated check runs: interactive throws must not share its table. */
let checking = false;

/** Controls that start a simulation or change its settings. */
const simulationControls = () => [
  ui.dieKind,
  ui.throwButton,
  ui.target,
  ui.strength,
  ui.mode,
  ui.strategy,
  ui.batch,
  ui.batchCount,
];
/** True from planning until the dice have settled: the dice on the tray must not be swapped. */
const rolling = (): boolean => !!planning || (!!playback && !playback.done);
function lockControls(locked: boolean): void {
  // A running check keeps every control locked, even when an overlapping roll settles: the check
  // throws the die it started with. The Die menu also stays locked through playback, because
  // swapping the die would cut a roll short.
  for (const c of simulationControls())
    c.disabled = locked || checking || (c === ui.dieKind && rolling());
}
const SLICE_BUDGET_MS = 4;

function throwDie(): void {
  if (!table || planning || checking || pointerThrow.holding || cup.busy) return;
  if (ui.throwButton.disabled) return;
  const seed = cosmeticSeed();
  const strength = Number(ui.strength.value);
  startRoll(
    authoritativeResult(),
    seed,
    throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(seed), strength),
    { kind: 'button' },
  );
}

/**
 * Starts planning a roll. `target` is already decided (in the game, by the session) before this
 * is called and nothing here can change it; the throw only decides the path.
 */
function startRoll(
  target: number,
  seed: number,
  throwFor: (attempt: number) => ThrowParams,
  source: Source,
): void {
  if (!table) return;
  playback = undefined;
  // A button throw hides the die at once: it is first seen at its first recorded pose, never
  // re-oriented. A gesture throw leaves it to the cup: it is hidden only once covered.
  if (source.kind === 'button') die.visible = false;
  lockControls(true);
  ui.requested.textContent = glyphOf(target);
  ui.detected.textContent = '…';
  ui.verdict.textContent = 'Preparing throw…';
  ui.verdict.className = '';
  planning = {
    target,
    seed,
    source,
    steps: planRoll(table, shape, target, throwFor, { twist: seed % 3, strategy: strategy() }),
    started: performance.now(),
    busyMs: 0,
    frames: 0,
    worstSliceMs: 0,
  };
  if (ui.mode.value === 'sync') advancePlanning(Infinity);
}

/** Runs pre-simulation for up to `budgetMs`; starts playback when the plan is ready. */
function advancePlanning(budgetMs: number): void {
  const p = planning;
  if (!p) return;
  const t0 = performance.now();
  let result: IteratorResult<void, RollPlan>;
  do {
    result = p.steps.next();
  } while (!result.done && performance.now() - t0 < budgetMs);
  const spent = performance.now() - t0;
  p.busyMs += spent;
  p.frames++;
  p.worstSliceMs = Math.max(p.worstSliceMs, spent);
  if (!result.done) return;
  planning = undefined;
  const plan = result.value;
  playback = {
    plan,
    symmetry: toQuaternion(plan.symmetry),
    seed: p.seed,
    presimMs: p.busyMs,
    frames: p.frames,
    worstSliceMs: p.worstSliceMs,
    clock: new PlaybackClock(),
    source: p.source,
    waiting: p.source.kind === 'gesture',
    done: false,
  };
  if (!playback.waiting) beginPlayback();
  else ui.verdict.textContent = 'Releasing…';
}

/** Gesture throws: the plan is ready; start once the cup covers the die at the release point. */
function tryBeginPlayback(pb: Playback): void {
  if (!pb.waiting || !cup.readyForRelease) return;
  pb.waiting = false;
  if (pb.source.kind === 'gesture') cup.lift(pb.source.direction.x, pb.source.direction.y);
  beginPlayback();
}

function beginPlayback(): void {
  lockControls(false);
  ui.verdict.textContent = 'Rolling…';
  showStats();
}

const body = new Quaternion();
let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  if (planning) advancePlanning(SLICE_BUDGET_MS);
  // Playback may begin only if the cup already covered the die on an earlier frame, so at least
  // one frame shows the covered cup with the die hidden before the die's new orientation exists.
  const coveredBefore = cup.covered;
  cup.update(dt);
  // Once the cup covers the die, the die is out of sight until its throw's first recorded pose.
  if (cup.covered && (pointerThrow.holding || playback?.waiting || planning)) die.visible = false;
  if (playback?.waiting && coveredBefore) tryBeginPlayback(playback);
  const pb = playback;
  if (pb && !pb.done && !pb.waiting) {
    const first = pb.latencyMs === undefined && pb.source.kind === 'gesture';
    const elapsed = pb.clock.tick(dt, Number(ui.speed.value));
    const pose = pb.plan.trajectory.sample(elapsed);
    die.position.set(pose.position.x, pose.position.y, pose.position.z);
    body.set(pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w);
    die.quaternion.copy(body).multiply(pb.symmetry);
    die.visible = true;
    if (first && pb.source.kind === 'gesture') {
      pb.latencyMs = performance.now() - pb.source.releasedAt;
      latencies.push(pb.latencyMs);
      showStats();
    }
    if (elapsed >= pb.plan.trajectory.duration) {
      pb.done = true;
      settle(pb);
    }
  }
  // Not while holding: the target is part of the pointer-to-tray mapping, which must not change
  // mid-gesture (a converging follow camera would drag the cup off a still hand).
  if (ui.follow.checked && !pointerThrow.holding) {
    stage.controls.target.lerp(die.position, Math.min(1, dt * 4));
  }
  // The camera stays exactly still while the die is held, even if an orbit was still coasting
  // (damping) when the die was grabbed: the pointer-to-tray mapping must not change mid-gesture.
  if (!pointerThrow.holding) stage.controls.update();
  frameLog.record(now);
  renderViews();
  requestAnimationFrame(frame);
}

function renderViews(): void {
  const { renderer, scene, camera } = stage;
  const canvas = renderer.domElement;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.render(scene, camera);
  if (playback?.done && shape.reading === 'bottom') {
    // Straight down at the top point of a d4: its number reads upright on the faces below it.
    closeup.up.set(0, 0, -1);
    closeup.position.set(die.position.x, die.position.y + 0.09, die.position.z);
  } else if (playback?.done) {
    // Straight down, turned so the top number reads upright (its face's first vertex up-screen).
    const top = shape.faces[detectTopFace(die.quaternion).face]![0]!;
    const apex = shape.vertices[top]!;
    closeup.up.set(apex.x, apex.y, apex.z).applyQuaternion(die.quaternion).setY(0).normalize();
    closeup.position.set(die.position.x, die.position.y + 0.09, die.position.z);
  } else {
    closeup.up.set(0, 0, -1);
    closeup.position.set(die.position.x, die.position.y + 0.085, die.position.z + 0.03);
  }
  closeup.lookAt(die.position);
  renderer.setScissorTest(true);
  renderer.setScissor(w - INSET - 12, 12, INSET, INSET);
  renderer.setViewport(w - INSET - 12, 12, INSET, INSET);
  renderer.render(scene, closeup);
  renderer.setScissorTest(false);
}

function settle(pb: Playback): void {
  lockControls(false);
  const shown = detectTopFace(die.quaternion);
  ui.detected.textContent = glyphOf(shown.label);
  const ok = shown.label === pb.plan.target;
  ui.verdict.textContent = ok
    ? pb.plan.method === 'physics'
      ? 'Match: landed by physics'
      : 'Match: guided settle used'
    : 'MISMATCH';
  ui.verdict.className = ok ? 'ok' : 'bad';
  showStats(shown.alignment);
}

function showStats(alignment?: number): void {
  const pb = playback;
  if (!pb) return;
  const { plan } = pb;
  const rows: [string, string][] = [
    ['Die', shape.name],
    ['Thrown by', describeSource(pb.source)],
    ...(pb.latencyMs !== undefined
      ? ([['Release → first frame', `${pb.latencyMs.toFixed(1)} ms`]] as [string, string][])
      : []),
    ['Method', plan.method],
    ['Matched by', plan.matchedBy === 'search' ? 'search (no rotation)' : 'symmetry rotation'],
    ['Attempts', plan.attempts.map((a) => a.rest).join(', ')],
    ['Pre-simulation', `${pb.presimMs.toFixed(1)} ms over ${pb.frames} frame(s)`],
    ['Worst frame slice', `${pb.worstSliceMs.toFixed(1)} ms`],
    ['Physics steps', `${plan.totalSteps} at ${plan.trajectory.hz} Hz`],
    ['Roll duration', `${plan.trajectory.duration.toFixed(2)} s`],
    ['Throw seed', String(pb.seed)],
  ];
  if (alignment !== undefined)
    rows.push([
      'Tilt of resting face',
      `${((Math.acos(Math.min(1, alignment)) * 180) / Math.PI).toFixed(2)}°`,
    ]);
  ui.stats.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      return [dt, dd];
    }),
  );
}

function describeSource(source: Source): string {
  if (source.kind === 'button') return 'Throw button (random throw)';
  const g = source.gesture;
  if (g.gentle) return 'mouse: gentle drop';
  return `mouse: ${g.speed.toFixed(2)} m/s${g.clamped ? ' (capped)' : ''}`;
}

// --- Mouse throwing (D2) ---------------------------------------------------------------------

const latencies: number[] = [];
const raycaster = new Raycaster();
const pointerNdc = new Vector2();

function rayAt(clientX: number, clientY: number): void {
  const rect = ui.canvas.getBoundingClientRect();
  pointerNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointerNdc, stage.camera);
}

/**
 * The carried cup stays clear of the walls, except that it may always return to the spot the die
 * was picked up from (a die resting near a wall), so a still pickup and put-down moves nothing.
 */
function moveCup(at: TrayPoint): void {
  const c = clampToTray(at.x, at.z, DEFAULT_TABLE.tray, DEFAULT_GESTURE.wallMargin);
  const o = pickedFrom?.position;
  const within = (v: number, clamped: number, origin: number | undefined): number =>
    origin === undefined || clamped === v
      ? clamped
      : v < clamped
        ? Math.max(v, Math.min(clamped, origin))
        : Math.min(v, Math.max(clamped, origin));
  cup.moveTo(within(at.x, c.x, o?.x), within(at.z, c.z, o?.z));
}

let orbitStarts = 0;
stage.controls.addEventListener('start', () => orbitStarts++);

let pickedFrom: { position: Vector3; quaternion: Quaternion } | undefined;

const pointerThrow = new PointerThrow(ui.canvas, {
  canPickUp: () => !!table && !planning && !checking && !cup.busy && (!playback || playback.done),
  hitsDie: (x, y) => {
    if (!die.visible) return false;
    rayAt(x, y);
    // Generous: within about two die widths of the die's centre.
    return raycaster.ray.distanceToPoint(die.position) < 0.025;
  },
  // Unclamped, so a flick that runs past the walls keeps its speed; the cup and the release point
  // are clamped inside the tray.
  // Works at every permitted camera angle and zoom (see tray-projection.ts).
  trayPoint: (x, y): TrayPoint => {
    const rect = ui.canvas.getBoundingClientRect();
    return projectToTray(
      stage.camera,
      stage.controls.target,
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1,
    );
  },
  dieAt: () => ({ x: die.position.x, z: die.position.z }),
  pickUp: (at) => {
    stage.controls.enabled = false;
    pickedFrom = { position: die.position.clone(), quaternion: die.quaternion.clone() };
    lockControls(true);
    cup.cover(at.x, at.z);
    moveCup(at);
    ui.verdict.textContent = 'Holding: release to throw (Esc puts it down)';
    ui.verdict.className = '';
  },
  move: (at) => moveCup(at),
  release: (samples: readonly GestureSample[], releaseT: number) => {
    stage.controls.enabled = true;
    const releasedAt = performance.now();
    // The result is decided first and independently of the gesture.
    const target = authoritativeResult();
    const seed = cosmeticSeed();
    const random = cosmeticRandom(seed);
    const gesture = throwFromGesture(samples, releaseT, DEFAULT_TABLE.tray, random);
    lastGesture = { samples: [...samples], releaseT, speed: gesture.speed };
    const v = gesture.params.linearVelocity;
    const direction = new Vector2(v.x, v.z);
    if (direction.lengthSq() > 0) direction.normalize();
    pickedFrom = undefined;
    // The cup carries the die to the (clamped) release point before it lifts: the die's first
    // recorded pose is there, inside the cup's mouth.
    cup.moveTo(gesture.params.position.x, gesture.params.position.z);
    startRoll(target, seed, retriesOf(gesture.params, random), {
      kind: 'gesture',
      gesture,
      releasedAt,
      direction,
    });
  },
  cancel: (reason: CancelReason) => {
    stage.controls.enabled = true;
    // Put the die down under the cup, exactly as it was: no throw, no new number.
    const from = pickedFrom;
    pickedFrom = undefined;
    if (from) {
      die.quaternion.copy(from.quaternion);
      const at = cup.covered ? cup.object.position : from.position;
      die.position.set(at.x, from.position.y, at.z);
    }
    die.visible = true;
    cup.liftStraight();
    lockControls(false);
    cancellations.push(reason);
    ui.verdict.textContent = `Put down (${reason})`;
  },
});
const cancellations: CancelReason[] = [];
let lastGesture: { samples: GestureSample[]; releaseT: number; speed: number } | undefined;
attachPointerThrow(ui.canvas, pointerThrow);

interface BatchSummary {
  throws: number;
  strategy: Strategy;
  mismatches: number;
  guided: number;
  /** Search strategy only: rolls where no nudged throw landed on the target, so a rotation was used. */
  searchFallbacks: number;
  nonFlatAttempts: number;
  rests: Record<string, number>;
  ms: { p50: number; p95: number; max: number; mean: number };
  rollSeconds: { p50: number; p95: number; max: number };
  die: string;
  /** Matches per result, in ascending result order. */
  perTarget: number[];
}

/** Plans `count` throws (every result of the current die in turn), checking each final drawn face. */
async function runBatch(
  count: number,
  strategy: Strategy,
  onProgress?: (done: number) => void,
): Promise<BatchSummary> {
  if (!table) throw new Error('physics not ready');
  let searchFallbacks = 0;
  const random = cosmeticRandom(20261215);
  const times: number[] = [];
  const durations: number[] = [];
  const rests: Record<string, number> = {};
  const values = dieValues(shape);
  const perTarget = new Array<number>(values.length).fill(0);
  let mismatches = 0;
  let guided = 0;
  let nonFlat = 0;
  const q = new Quaternion();
  for (let i = 0; i < count; i++) {
    const target = values[i % values.length]!;
    const seed = Math.floor(random() * 2 ** 32);
    const t0 = performance.now();
    const it = planRoll(
      table,
      shape,
      target,
      throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(seed)),
      { twist: seed % 3, strategy },
    );
    let r = it.next();
    while (!r.done) r = it.next();
    times.push(performance.now() - t0);
    const plan = r.value;
    const f = plan.trajectory.finalOrientation();
    q.set(f.x, f.y, f.z, f.w).multiply(toQuaternion(plan.symmetry));
    if (detectTopFace(q).label !== target) mismatches++;
    else perTarget[i % values.length]!++;
    if (plan.method === 'guided') guided++;
    if (strategy === 'search' && plan.matchedBy !== 'search') searchFallbacks++;
    for (const a of plan.attempts) {
      rests[a.rest] = (rests[a.rest] ?? 0) + 1;
      if (a.rest !== 'flat') nonFlat++;
    }
    durations.push(plan.trajectory.duration);
    if (i % 25 === 24) {
      onProgress?.(i + 1);
      await new Promise((res) => setTimeout(res, 0));
    }
  }
  const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
  const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))]!;
  const st = sorted(times);
  const sd = sorted(durations);
  return {
    throws: count,
    strategy,
    mismatches,
    searchFallbacks,
    guided,
    nonFlatAttempts: nonFlat,
    rests,
    ms: {
      p50: pct(st, 0.5),
      p95: pct(st, 0.95),
      max: st[st.length - 1]!,
      mean: times.reduce((a, b) => a + b, 0) / times.length,
    },
    rollSeconds: { p50: pct(sd, 0.5), p95: pct(sd, 0.95), max: sd[sd.length - 1]! },
    die: shape.name,
    perTarget,
  };
}

ui.batch.addEventListener('click', () => void runCheck());

async function runCheck(): Promise<void> {
  // Interactive throws and the check never share the table: wait for a throw being prepared, and
  // lock every control that could start one or change settings until the check ends.
  if (!table || planning || checking) return;
  checking = true;
  lockControls(true);
  ui.batchOut.hidden = false;
  const count = Number(ui.batchCount.value);
  const chosen = strategy();
  const pct = (n: number, of: number) => ((100 * n) / of).toFixed(2);
  try {
    const s = await runBatch(
      count,
      chosen,
      (n) => (ui.batchOut.textContent = `Running… ${n} / ${count}`),
    );
    ui.batchOut.textContent = [
      `${s.die}: ${s.throws} throws, all ${s.perTarget.length} results, matching by ${s.strategy}`,
      `matches: ${s.throws - s.mismatches} / ${s.throws}  (min per result ${Math.min(...s.perTarget)})`,
      `guided settle: ${s.guided} (${pct(s.guided, s.throws)}%)`,
      ...(s.strategy === 'search'
        ? [
            `search fell back to a rotation: ${s.searchFallbacks} (${pct(s.searchFallbacks, s.throws)}%)`,
          ]
        : []),
      `attempt outcomes: ${Object.entries(s.rests)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}`,
      `pre-sim ms  p50 ${s.ms.p50.toFixed(2)}  p95 ${s.ms.p95.toFixed(2)}  max ${s.ms.max.toFixed(2)}`,
      `roll length s  p50 ${s.rollSeconds.p50.toFixed(2)}  p95 ${s.rollSeconds.p95.toFixed(2)}  max ${s.rollSeconds.max.toFixed(2)}`,
      `device: ${navigator.userAgent}`,
    ].join('\n');
  } finally {
    checking = false;
    lockControls(false);
  }
}

ui.throwButton.addEventListener('click', throwDie);
ui.dieKind.addEventListener('change', () => {
  if (!ui.dieKind.disabled && !rolling() && !checking) useDie(ui.dieKind.value as DieKind);
});
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLSelectElement)) {
    e.preventDefault();
    throwDie();
  }
});

/**
 * Per-frame record of the cup and the die, for browser tests that check what was on screen
 * between pointer events (not only the final result). Off unless a test starts it.
 */
interface FrameRecord {
  t: number;
  holding: boolean;
  waiting: boolean;
  rolling: boolean;
  cupPhase: string;
  cupVisible: boolean;
  cup: [number, number, number];
  dieVisible: boolean;
  die: [number, number, number];
  dieQuaternion: [number, number, number, number];
}
const frameLog = {
  on: false,
  frames: [] as FrameRecord[],
  record(t: number): void {
    if (!this.on) return;
    const c = cup.object.position;
    const d = die.position;
    const q = die.quaternion;
    this.frames.push({
      t,
      holding: pointerThrow.holding,
      waiting: !!playback?.waiting,
      rolling: !!playback && !playback.done && !playback.waiting,
      cupPhase: cup.phaseName,
      cupVisible: cup.object.visible,
      cup: [c.x, c.y, c.z],
      dieVisible: die.visible,
      die: [d.x, d.y, d.z],
      dieQuaternion: [q.x, q.y, q.z, q.w],
    });
    if (this.frames.length > 2000) this.frames.shift();
  },
};

// Automation hook for the headless check in docs/TESTING.md.
Object.assign(globalThis, {
  diceLab: {
    runBatch,
    throwDie,
    /** Switches the die on the tray (as the panel's Die menu), between rolls only. */
    setDie: (kind: DieKind) => {
      if (ui.dieKind.disabled || rolling() || checking || pointerThrow.holding) return false;
      ui.dieKind.value = kind;
      useDie(kind);
      return true;
    },
    detectTopFace,
    /** Snapshot for browser interaction tests. */
    state: () => ({
      holding: pointerThrow.holding,
      planning: !!planning,
      rolling: !!playback && !playback.done,
      checking,
      dieVisible: die.visible,
      cupVisible: cup.object.visible,
      kind: shape.name,
      requested: playback?.plan.target,
      shown: playback?.done ? detectTopFace(die.quaternion).label : undefined,
      source: playback ? describeSource(playback.source) : undefined,
      startSpeed: playback
        ? Math.hypot(
            playback.plan.trajectory.pose(1).position.x -
              playback.plan.trajectory.pose(0).position.x,
            playback.plan.trajectory.pose(1).position.z -
              playback.plan.trajectory.pose(0).position.z,
          ) * playback.plan.trajectory.hz
        : undefined,
      startDirection: playback
        ? (() => {
            const a = playback.plan.trajectory.pose(0).position;
            const b = playback.plan.trajectory.pose(3).position;
            return Math.atan2(b.z - a.z, b.x - a.x);
          })()
        : undefined,
      latencies: [...latencies],
      lastGesture,
      orbitStarts,
      cancellations: [...cancellations],
      camera: stage.camera.position.toArray(),
      die: die.position.toArray(),
    }),
    /** Starts (and clears) the per-frame log. */
    startFrameLog: () => {
      frameLog.frames = [];
      frameLog.on = true;
    },
    /** Stops the per-frame log and returns it. */
    stopFrameLog: (): FrameRecord[] => {
      frameLog.on = false;
      return frameLog.frames;
    },
    /** The cup's geometry, for tests that check the die is inside it. */
    cup: CUP,
    /** Follow camera on or off (as the panel's checkbox). */
    setFollow: (on: boolean) => {
      ui.follow.checked = on;
    },
    /** Aims the camera at the die (or `aimOffset` metres from it) from `distance` and `polar` radians from straight above. */
    setCamera: (distance: number, polar: number, azimuth = 0, aimOffset = [0, 0]) => {
      const c = stage.controls;
      c.target.set(die.position.x + aimOffset[0]!, 0, die.position.z + aimOffset[1]!);
      const d = Math.min(c.maxDistance, Math.max(c.minDistance, distance));
      const p = Math.min(c.maxPolarAngle, Math.max(c.minPolarAngle, polar));
      stage.camera.position.setFromSphericalCoords(d, p, azimuth).add(c.target);
      c.update();
      return { distance: d, polar: p };
    },
    /** The die's centre in client pixels, for tests that grab it. */
    dieOnScreen: () => {
      const p = die.position.clone().project(stage.camera);
      const rect = ui.canvas.getBoundingClientRect();
      return {
        x: rect.left + ((p.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - p.y) / 2) * rect.height,
      };
    },
    /** Client pixels of a point on the felt, for tests that aim a throw (steep views). */
    trayOnScreen: (x: number, z: number) => {
      const p = new Vector3(x, 0, z).project(stage.camera);
      const rect = ui.canvas.getBoundingClientRect();
      return {
        x: rect.left + ((p.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - p.y) / 2) * rect.height,
      };
    },
  },
});

useDie('d20');
lockControls(true);
requestAnimationFrame(frame);
initPhysics()
  .then(() => {
    table = new DiceTable(DEFAULT_TABLE);
    // Warm up Rapier and the JIT so the first real throw is timed fairly.
    const warm = planRoll(
      table,
      shape,
      dieValues(shape)[0]!,
      throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(1)),
    );
    while (!warm.next().done);
    lockControls(false);
    ui.throwButton.textContent = 'Throw (Space)';
  })
  .catch((error: unknown) => {
    // In the game, a die that cannot be simulated falls back to the plain virtual result display.
    ui.throwButton.textContent = 'Physics unavailable';
    ui.verdict.textContent = `Could not load Rapier: ${String(error)}`;
    ui.verdict.className = 'bad';
  });
