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
  createD10,
  createDie,
  dieValues,
  groupThrowSequence,
  groupThrows,
  initPhysics,
  planGroupRoll,
  planRoll,
  quatFromUnitVectors,
  retriesOf,
  throwFromGesture,
  throwSequence,
} from '@btb/dice';
import {
  type Mesh,
  type MeshStandardMaterial,
  PerspectiveCamera,
  RingGeometry,
  MeshBasicMaterial,
  Mesh as ThreeMesh,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import { CUP, DiceCup } from './cup';
import { CRIMSON, IVORY, createDieMesh } from '../../dice/die-mesh';
import { ROLL_MODES, type RollMode, groupOutcome, keptPair, targetsFor } from './group-roll';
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
 * throwing, D3 the full set of dice and several dice thrown at once). It stands in for the session by drawing the authoritative result itself (or taking
 * the one picked in the menu) at the moment of release, then asks the dice package for a throw
 * that lands on it and plays the recording back. The gesture only shapes the throw.
 */

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('scene'),
  dieKind: $<HTMLSelectElement>('die'),
  dieRow: $('die-row'),
  roll: $<HTMLSelectElement>('roll'),
  target2: $<HTMLSelectElement>('target2'),
  target2Row: $('target2-row'),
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
for (const { mode, name } of ROLL_MODES) ui.roll.add(new Option(name, mode));
ui.roll.value = 'single';
const rollMode = (): RollMode => ui.roll.value as RollMode;

const toQuaternion = (q: { x: number; y: number; z: number; w: number }) =>
  new Quaternion(q.x, q.y, q.z, q.w);

/** How a value reads on a die: "0 (10)" for a d10's 10, otherwise what is printed. */
const glyphOf = (value: number, of: DieShape = shape): string => {
  const glyph = of.glyphs[of.labels.indexOf(value)] ?? String(value);
  return Number(glyph) === value ? glyph : `${glyph} (${value})`;
};

const stage = createStage(ui.canvas, DEFAULT_TABLE.tray);
/** Every die on the tray, in roll order (for percentile: tens, then units). */
let shapes: DieShape[] = [createDie('d20')];
let meshes: Mesh[] = [createDieMesh(shapes[0]!)];
/** The die in focus: the one picked up, followed and shown in the close-up. */
let focus = 0;
let shape: DieShape = shapes[0]!;
let die: Mesh = meshes[0]!;
stage.scene.add(die);

/** Gold rings on the felt under the die (or dice, on a tie) that count. */
const keptMarkers = [0, 1].map(() => {
  const ring = new ThreeMesh(
    new RingGeometry(0.0145, 0.0165, 40),
    new MeshBasicMaterial({ color: '#e0b84a' }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.0004;
  ring.visible = false;
  stage.scene.add(ring);
  return ring;
});

function disposeMesh(mesh: Mesh): void {
  stage.scene.remove(mesh);
  mesh.geometry.dispose();
  const material = mesh.material as MeshStandardMaterial;
  material.map?.dispose();
  material.dispose();
}

function randomOptions(
  select: HTMLSelectElement,
  values: readonly number[],
  name: (v: number) => string,
): void {
  const previous = select.value;
  select.replaceChildren(new Option('Random (stand-in for the session RNG)', 'random'));
  for (const v of values) select.add(new Option(name(v), String(v)));
  select.value = values.includes(Number(previous)) && previous !== '' ? previous : 'random';
}

/**
 * Puts the dice for the chosen roll on the tray (one die of the Die menu, two d20s, or the
 * percentile tens and units dice), resting flat side by side around where the die in focus was,
 * each showing its highest value, as dice put down by hand would. Only between rolls (the controls
 * are locked otherwise), so no die in play ever changes.
 */
function useRoll(): void {
  const mode = rollMode();
  const at = die.position.clone();
  for (const mesh of meshes) disposeMesh(mesh);
  for (const ring of keptMarkers) ring.visible = false;
  shapes =
    mode === 'single'
      ? [createDie(ui.dieKind.value as DieKind)]
      : mode === 'percentile'
        ? [createDie('d%'), createD10({ zero: 0 })]
        : [createDie('d20'), createDie('d20')];
  // The tens die (and the second d20) are ivory, so the two dice of a pair are easy to tell apart.
  const styleOf = (i: number) =>
    shapes[i]!.name === 'd%' || (mode !== 'single' && mode !== 'percentile' && i === 1)
      ? IVORY
      : CRIMSON;
  const spacing = Math.max(...shapes.map((sh) => sh.circumradius)) * 2.4;
  const { width, depth } = DEFAULT_TABLE.tray;
  const margin = 0.04;
  const cx = Math.max(-width / 2 + margin, Math.min(width / 2 - margin - spacing, at.x));
  const cz = Math.max(-depth / 2 + margin, Math.min(depth / 2 - margin, at.z));
  meshes = shapes.map((sh, i) => {
    const mesh = createDieMesh(sh, styleOf(i));
    mesh.position.set(
      shapes.length === 1 ? at.x : cx + i * spacing,
      sh.inradius,
      shapes.length === 1 ? at.z : cz,
    );
    const values = dieValues(sh);
    const face = sh.labels.indexOf(values[values.length - 1]!);
    const toward = sh.reading === 'bottom' ? new Vector3(0, -1, 0) : UP;
    mesh.quaternion.copy(toQuaternion(quatFromUnitVectors(sh.normals[face]!, toward)));
    stage.scene.add(mesh);
    return mesh;
  });
  setFocus(0);
  playback = undefined;
  ui.requested.textContent = '–';
  ui.detected.textContent = '–';
  ui.verdict.textContent = mode === 'single' ? 'Throw the die' : 'Throw the dice';
  ui.verdict.className = '';
  ui.stats.replaceChildren();
  ui.dieRow.hidden = mode !== 'single';
  ui.target2Row.hidden = mode !== 'advantage' && mode !== 'disadvantage';
  const d20 = dieValues(createDie('d20'));
  if (mode === 'single') randomOptions(ui.target, dieValues(shape), (v) => glyphOf(v));
  else if (mode === 'percentile') {
    randomOptions(
      ui.target,
      Array.from({ length: 100 }, (_, i) => i + 1),
      (v) => {
        const { tens, units } = { tens: Math.floor((v % 100) / 10) * 10, units: v % 10 };
        return `${v} (${String(tens).padStart(2, '0')} and ${units})`;
      },
    );
  } else {
    randomOptions(ui.target, d20, String);
    randomOptions(ui.target2, d20, String);
  }
  lockControls(false);
}

function setFocus(i: number): void {
  focus = i;
  shape = shapes[i]!;
  die = meshes[i]!;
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

function randomFrom(values: readonly number[]): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return values[buf[0]! % values.length]!;
}

/**
 * The authoritative result of every die, decided before the throw. In the game this comes from
 * the session, never from the client.
 */
function authoritativeResults(): number[] {
  const mode = rollMode();
  const pick = (select: HTMLSelectElement, values: readonly number[]) =>
    select.value !== 'random' ? Number(select.value) : randomFrom(values);
  if (mode === 'single') return [pick(ui.target, dieValues(shape))];
  if (mode === 'percentile')
    return targetsFor(mode, [
      pick(
        ui.target,
        Array.from({ length: 100 }, (_, i) => i + 1),
      ),
    ]);
  const d20 = dieValues(shapes[0]!);
  return targetsFor(mode, [pick(ui.target, d20), pick(ui.target2, d20)]);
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
function detectTopFace(
  orientation: Quaternion,
  of: DieShape = shape,
): {
  face: number;
  label: number;
  alignment: number;
} {
  const sign = of.reading === 'bottom' ? -1 : 1;
  let best = { face: 0, label: 0, alignment: -Infinity };
  of.normals.forEach((n, i) => {
    const y = sign * scratch.set(n.x, n.y, n.z).applyQuaternion(orientation).y;
    if (y > best.alignment) best = { face: i, label: of.labels[i]!, alignment: y };
  });
  return best;
}

/** How a roll was started: the Throw button (random throw) or a mouse gesture with the cup. */
type Source =
  | { kind: 'button' }
  | { kind: 'gesture'; gesture: ReleasedGesture; releasedAt: number; direction: Vector2 };

/** One die's part of a planned roll: which mesh plays which recording, drawn at body · symmetry. */
interface Part {
  readonly mesh: Mesh;
  readonly shape: DieShape;
  readonly target: number;
  readonly trajectory: RollPlan['trajectory'];
  readonly symmetry: Quaternion;
}

/** A planned roll: the die in focus as a single-die plan (for the panel), and every die's part. */
interface Planned {
  readonly plan: RollPlan;
  readonly parts: readonly Part[];
}

interface Planning {
  readonly targets: readonly number[];
  readonly mode: RollMode;
  readonly seed: number;
  readonly source: Source;
  readonly steps: Generator<void, Planned, void>;
  readonly started: number;
  busyMs: number;
  frames: number;
  worstSliceMs: number;
}

interface Playback {
  readonly plan: RollPlan;
  readonly parts: readonly Part[];
  readonly mode: RollMode;
  /** The longest recording: playback ends when every die has settled. */
  readonly duration: number;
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
   * point. Playback (and with it the dice's new orientations) starts only once it has.
   */
  waiting: boolean;
  done: boolean;
  /** Each die's value as detected from its drawn mesh, once settled. */
  shown?: number[];
}

let table: DiceTable | undefined;
let planning: Planning | undefined;
let playback: Playback | undefined;
/** True while the automated check runs: interactive throws must not share its table. */
let checking = false;

/** Controls that start a simulation or change its settings. */
const simulationControls = () => [
  ui.roll,
  ui.dieKind,
  ui.target2,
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
  // throws the dice it started with. The Roll and Die menus also stay locked through playback,
  // because swapping dice would cut a roll short. Several dice are always matched by symmetry
  // rotation; the search strategy is single-die only.
  for (const c of simulationControls())
    c.disabled =
      locked ||
      checking ||
      ((c === ui.dieKind || c === ui.roll) && rolling()) ||
      (c === ui.strategy && rollMode() !== 'single');
}
const SLICE_BUDGET_MS = 4;

/**
 * Fading for the dice that stay on the tray while the one in focus is carried in the cup: they
 * fade out where they lie (never moving or turning) and appear again only at their first recorded
 * pose, inside the cup. Esc fades them back in, unchanged.
 */
const FADE_SECONDS = 0.1;
const fades = new Map<Mesh, { to: 0 | 1; t: number }>();
function fade(mesh: Mesh, to: 0 | 1): void {
  const material = mesh.material as MeshStandardMaterial;
  material.transparent = true;
  if (to === 1) {
    material.opacity = 0;
    mesh.visible = true;
  }
  fades.set(mesh, { to, t: 0 });
}
function stopFade(mesh: Mesh): void {
  if (!fades.delete(mesh)) return;
  const material = mesh.material as MeshStandardMaterial;
  material.opacity = 1;
  material.transparent = false;
}
function updateFades(dt: number): void {
  for (const [mesh, f] of fades) {
    f.t += dt;
    const k = Math.min(1, f.t / FADE_SECONDS);
    const material = mesh.material as MeshStandardMaterial;
    material.opacity = f.to === 1 ? k : 1 - k;
    if (k >= 1) {
      if (f.to === 0) mesh.visible = false;
      stopFade(mesh);
    }
  }
}

function throwDie(): void {
  if (!table || planning || checking || pointerThrow.holding || cup.busy) return;
  if (ui.throwButton.disabled) return;
  const seed = cosmeticSeed();
  const strength = Number(ui.strength.value);
  const random = cosmeticRandom(seed);
  const single = throwSequence(DEFAULT_TABLE.tray, random, strength);
  startRoll(
    authoritativeResults(),
    seed,
    shapes.length === 1
      ? (a: number) => [single(a)]
      : groupThrowSequence(DEFAULT_TABLE.tray, shapes, random, strength),
    { kind: 'button' },
  );
}

/**
 * Plans a roll of the dice on the tray. Every target is already decided (in the game, by the
 * session) before this is called and nothing here can change it; the throw only decides the paths.
 * One die keeps D1's planner (with its experimental search strategy); several dice are simulated
 * together and each matched by its own symmetry rotation (`planGroupRoll`).
 */
function* planned(
  targets: readonly number[],
  seed: number,
  throwFor: (attempt: number) => ThrowParams[],
  matching: Strategy = strategy(),
): Generator<void, Planned, void> {
  if (!table) throw new Error('physics not ready');
  const dice = shapes.map((sh, i) => ({ shape: sh, target: targets[i]!, mesh: meshes[i]! }));
  if (dice.length === 1) {
    const only = dice[0]!;
    const plan = yield* planRoll(table, only.shape, only.target, (a) => throwFor(a)[0]!, {
      twist: seed % 3,
      strategy: matching,
    });
    return {
      plan,
      parts: [{ ...only, trajectory: plan.trajectory, symmetry: toQuaternion(plan.symmetry) }],
    };
  }
  const group = yield* planGroupRoll(table, dice, throwFor, { twist: seed % 3 });
  const parts = group.dice.map((d, i) => ({
    mesh: dice[i]!.mesh,
    shape: d.shape,
    target: d.target,
    trajectory: d.trajectory,
    symmetry: toQuaternion(d.symmetry),
  }));
  const mine = group.dice[focus]!;
  return {
    plan: {
      target: mine.target,
      trajectory: mine.trajectory,
      symmetry: mine.symmetry,
      method: group.method,
      matchedBy: 'symmetry',
      attempts: group.attempts.map((a) => ({
        rest: a.rests.find((r) => r !== 'flat') ?? 'flat',
        steps: a.steps,
      })),
      totalSteps: group.totalSteps,
    },
    parts,
  };
}

function startRoll(
  targets: readonly number[],
  seed: number,
  throwFor: (attempt: number) => ThrowParams[],
  source: Source,
): void {
  if (!table) return;
  playback = undefined;
  for (const ring of keptMarkers) ring.visible = false;
  // A button throw hides the dice at once: each is first seen at its first recorded pose, never
  // re-oriented. A gesture throw leaves the die in focus to the cup (hidden once covered); the
  // others have already faded out.
  if (source.kind === 'button') for (const mesh of meshes) mesh.visible = false;
  lockControls(true);
  const mode = rollMode();
  ui.requested.textContent = targets.map((t, i) => glyphOf(t, shapes[i])).join(' and ');
  if (mode !== 'single') ui.requested.textContent += ` → ${groupOutcome(mode, targets).result}`;
  ui.detected.textContent = '…';
  ui.verdict.textContent = 'Preparing throw…';
  ui.verdict.className = '';
  planning = {
    targets,
    mode,
    seed,
    source,
    steps: planned(targets, seed, throwFor),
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
  let result: IteratorResult<void, Planned>;
  do {
    result = p.steps.next();
  } while (!result.done && performance.now() - t0 < budgetMs);
  const spent = performance.now() - t0;
  p.busyMs += spent;
  p.frames++;
  p.worstSliceMs = Math.max(p.worstSliceMs, spent);
  if (!result.done) return;
  planning = undefined;
  const { plan, parts } = result.value;
  playback = {
    plan,
    parts,
    mode: p.mode,
    duration: Math.max(...parts.map((part) => part.trajectory.duration)),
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
  if (!pb.waiting || !cup.readyForRelease || fades.size > 0) return;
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
  updateFades(dt);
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
    for (const part of pb.parts) {
      const pose = part.trajectory.sample(elapsed);
      part.mesh.position.set(pose.position.x, pose.position.y, pose.position.z);
      body.set(pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w);
      part.mesh.quaternion.copy(body).multiply(part.symmetry);
      stopFade(part.mesh);
      part.mesh.visible = true;
    }
    if (first && pb.source.kind === 'gesture') {
      pb.latencyMs = performance.now() - pb.source.releasedAt;
      latencies.push(pb.latencyMs);
      showStats();
    }
    if (elapsed >= pb.duration) {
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

const between = new Vector3();
function renderViews(): void {
  const { renderer, scene, camera } = stage;
  const canvas = renderer.domElement;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.render(scene, camera);
  if (playback?.done && meshes.length > 1) {
    // Straight down over the middle of the dice, high enough to see them all.
    between.set(0, 0, 0);
    for (const m of meshes) between.add(m.position);
    between.multiplyScalar(1 / meshes.length);
    const spread = Math.max(...meshes.map((m) => m.position.distanceTo(between)));
    closeup.up.set(0, 0, -1);
    closeup.position.set(between.x, 0.09 + spread * 3.2, between.z);
    closeup.lookAt(between.x, 0, between.z);
  } else {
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
  }
  renderer.setScissorTest(true);
  renderer.setScissor(w - INSET - 12, 12, INSET, INSET);
  renderer.setViewport(w - INSET - 12, 12, INSET, INSET);
  renderer.render(scene, closeup);
  renderer.setScissorTest(false);
}

function settle(pb: Playback): void {
  lockControls(false);
  const detected = pb.parts.map((part) => detectTopFace(part.mesh.quaternion, part.shape));
  const shown = detected.map((d) => d.label);
  pb.shown = shown;
  const ok = pb.parts.every((part, i) => shown[i] === part.target);
  const shownText = pb.parts.map((part, i) => glyphOf(shown[i]!, part.shape)).join(' and ');
  let summary = '';
  if (pb.mode === 'single') ui.detected.textContent = shownText;
  else {
    const outcome = groupOutcome(pb.mode, shown);
    summary = ` (${outcome.summary})`;
    ui.detected.textContent = `${shownText} → ${outcome.result}`;
    // Mark the die that counts (both on a tie) for Advantage and Disadvantage.
    if (pb.mode !== 'percentile')
      outcome.counted.forEach((i, k) => {
        const ring = keptMarkers[k]!;
        ring.position.x = pb.parts[i]!.mesh.position.x;
        ring.position.z = pb.parts[i]!.mesh.position.z;
        ring.visible = true;
      });
  }
  ui.verdict.textContent = ok
    ? (pb.plan.method === 'physics' ? 'Match: landed by physics' : 'Match: guided settle used') +
      summary
    : 'MISMATCH';
  ui.verdict.className = ok ? 'ok' : 'bad';
  showStats(Math.min(...detected.map((d) => d.alignment)));
}

function showStats(alignment?: number): void {
  const pb = playback;
  if (!pb) return;
  const { plan } = pb;
  const rows: [string, string][] = [
    ['Dice', pb.parts.map((part) => part.shape.name).join(' + ')],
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
    ['Roll duration', `${pb.duration.toFixed(2)} s`],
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
    rayAt(x, y);
    // Generous: within about two die widths of a die's centre. With several dice, the nearest one
    // to the ray is the one picked up (and the one in focus).
    let best = -1;
    let bestDistance = 0.025;
    meshes.forEach((mesh, i) => {
      if (!mesh.visible) return;
      const d = raycaster.ray.distanceToPoint(mesh.position);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    if (best < 0) return false;
    setFocus(best);
    return true;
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
    // The other dice go into the cup too: they fade out where they lie, never moving or turning.
    for (const mesh of meshes) if (mesh !== die && mesh.visible) fade(mesh, 0);
    for (const ring of keptMarkers) ring.visible = false;
    ui.verdict.textContent = 'Holding: release to throw (Esc puts it down)';
    ui.verdict.className = '';
  },
  move: (at) => moveCup(at),
  release: (samples: readonly GestureSample[], releaseT: number) => {
    stage.controls.enabled = true;
    const releasedAt = performance.now();
    // The result is decided first and independently of the gesture.
    const targets = authoritativeResults();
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
    const single = retriesOf(gesture.params, random);
    startRoll(
      targets,
      seed,
      shapes.length === 1
        ? (a: number) => [single(a)]
        : groupThrows(gesture.params, shapes, random),
      {
        kind: 'gesture',
        gesture,
        releasedAt,
        direction,
      },
    );
  },
  cancel: (reason: CancelReason) => {
    stage.controls.enabled = true;
    // Restore a group together. The cup may now be directly over a hidden die.
    const from = pickedFrom;
    pickedFrom = undefined;
    if (from) {
      die.quaternion.copy(from.quaternion);
      const at = meshes.length === 1 && cup.covered ? cup.object.position : from.position;
      die.position.set(at.x, from.position.y, at.z);
    }
    die.visible = true;
    // The other dice fade back in, exactly where and as they were.
    for (const mesh of meshes)
      if (mesh !== die && (!mesh.visible || fades.has(mesh))) fade(mesh, 1);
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
  /** Two d20s only: rolls whose dice tied. */
  ties: number;
  /** Matches per result (of the roll, after keeping or reading the pair), in ascending order. */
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
  const mode = rollMode();
  // Every outcome in turn: each value of one die; for two d20s, every kept result from 1 to 20 in
  // turn, with the other die varying below it (Advantage) or above it (Disadvantage), ties
  // included, and the kept die alternating between the two; for percentile, every result 1 to 100.
  const outcomes =
    mode === 'single'
      ? dieValues(shape)
      : mode === 'percentile'
        ? Array.from({ length: 100 }, (_, i) => i + 1)
        : Array.from({ length: 20 }, (_, i) => i + 1);
  const targetsAt = (i: number): number[] =>
    mode === 'single'
      ? [outcomes[i % outcomes.length]!]
      : mode === 'percentile'
        ? targetsFor(mode, [(i % 100) + 1])
        : targetsFor(mode, keptPair(mode, i));
  const perTarget = new Array<number>(outcomes.length).fill(0);
  let mismatches = 0;
  let guided = 0;
  let nonFlat = 0;
  let ties = 0;
  const q = new Quaternion();
  for (let i = 0; i < count; i++) {
    const targets = targetsAt(i);
    const seed = Math.floor(random() * 2 ** 32);
    const t0 = performance.now();
    const it = planned(
      targets,
      seed,
      shapes.length === 1
        ? ((single) => (a: number) => [single(a)])(
            throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(seed)),
          )
        : groupThrowSequence(DEFAULT_TABLE.tray, shapes, cosmeticRandom(seed)),
      strategy,
    );
    let r = it.next();
    while (!r.done) r = it.next();
    times.push(performance.now() - t0);
    const { plan, parts } = r.value;
    // Read every die from its final drawn orientation, then the roll as the game would.
    const shown = parts.map((part) => {
      const f = part.trajectory.finalOrientation();
      q.set(f.x, f.y, f.z, f.w).multiply(part.symmetry);
      return detectTopFace(q, part.shape).label;
    });
    const expected = groupOutcome(mode, targets).result;
    const outcome = groupOutcome(mode, shown);
    if (shown.some((v, k) => v !== targets[k]) || outcome.result !== expected) mismatches++;
    else perTarget[outcomes.indexOf(outcome.result)]!++;
    if (outcome.tie) ties++;
    if (plan.method === 'guided') guided++;
    if (strategy === 'search' && plan.matchedBy !== 'search') searchFallbacks++;
    for (const a of plan.attempts) {
      rests[a.rest] = (rests[a.rest] ?? 0) + 1;
      if (a.rest !== 'flat') nonFlat++;
    }
    durations.push(Math.max(...parts.map((part) => part.trajectory.duration)));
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
    die: shapes.map((sh) => sh.name).join(' + ') + (mode === 'single' ? '' : ` (${mode})`),
    ties,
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
      ...(rollMode() === 'advantage' || rollMode() === 'disadvantage'
        ? [`ties: ${s.ties} (either die counts)`]
        : []),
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
  if (!ui.dieKind.disabled && !rolling() && !checking) useRoll();
});
ui.roll.addEventListener('change', () => {
  if (!ui.roll.disabled && !rolling() && !checking) useRoll();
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
  /** The other dice of a group roll, with their opacity while fading. */
  others: {
    visible: boolean;
    opacity: number;
    at: [number, number, number];
    quaternion: [number, number, number, number];
  }[];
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
      others: meshes
        .filter((mesh) => mesh !== die)
        .map((mesh) => ({
          visible: mesh.visible,
          opacity: (mesh.material as MeshStandardMaterial).opacity,
          at: [mesh.position.x, mesh.position.y, mesh.position.z],
          quaternion: [mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w],
        })),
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
      ui.roll.value = 'single';
      ui.dieKind.value = kind;
      useRoll();
      return true;
    },
    /** Switches what is rolled (as the panel's Roll menu), between rolls only. */
    setRoll: (mode: RollMode) => {
      if (ui.roll.disabled || rolling() || checking || pointerThrow.holding) return false;
      ui.roll.value = mode;
      useRoll();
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
      mode: rollMode(),
      dice: meshes.length,
      focus,
      requestedAll: playback?.parts.map((part) => part.target),
      shownAll: playback?.done ? playback.shown : undefined,
      outcome:
        playback?.done && playback.shown ? groupOutcome(playback.mode, playback.shown) : undefined,
      keptMarkers: keptMarkers.filter((r) => r.visible).map((r) => [r.position.x, r.position.z]),
      allDice: meshes.map((m) => m.position.toArray()),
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

useRoll();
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
