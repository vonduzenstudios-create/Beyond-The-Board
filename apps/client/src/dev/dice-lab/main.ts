import {
  DEFAULT_TABLE,
  DiceTable,
  type RollPlan,
  cosmeticRandom,
  createD20,
  initPhysics,
  planRoll,
  throwSequence,
} from '@btb/dice';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { createDieMesh } from './die-mesh';
import { PlaybackClock } from './playback-clock';
import { createStage } from './scene';

/**
 * Dice lab: a development-only page for watching the D1 prototype. It stands in for the session by
 * drawing the authoritative result itself (or taking the one picked in the menu), then asks the
 * dice package for a throw that lands on it and plays the recording back.
 */

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('scene'),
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

ui.target.add(new Option('Random (stand-in for the session RNG)', 'random'));
for (let n = 1; n <= 20; n++) ui.target.add(new Option(String(n), String(n)));

const shape = createD20();
const stage = createStage(ui.canvas, DEFAULT_TABLE.tray);
const die = createDieMesh(shape);
die.position.set(0, shape.inradius, 0);
stage.scene.add(die);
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
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0]! % 20) + 1;
}

function cosmeticSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]!;
}

/**
 * Reads the face up from the mesh as drawn, using three.js maths and the mesh's own quaternion:
 * independent of the planner's bookkeeping.
 */
const scratch = new Vector3();
function detectTopFace(orientation: Quaternion): {
  face: number;
  label: number;
  alignment: number;
} {
  let best = { face: 0, label: 0, alignment: -Infinity };
  shape.normals.forEach((n, i) => {
    const y = scratch.set(n.x, n.y, n.z).applyQuaternion(orientation).y;
    if (y > best.alignment) best = { face: i, label: shape.labels[i]!, alignment: y };
  });
  return best;
}

const toQuaternion = (q: { x: number; y: number; z: number; w: number }) =>
  new Quaternion(q.x, q.y, q.z, q.w);

interface Planning {
  readonly target: number;
  readonly seed: number;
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
  done: boolean;
}

let table: DiceTable | undefined;
let planning: Planning | undefined;
let playback: Playback | undefined;
/** True while the automated check runs: interactive throws must not share its table. */
let checking = false;

/** Controls that start a simulation or change its settings. */
const simulationControls = () => [
  ui.throwButton,
  ui.target,
  ui.strength,
  ui.mode,
  ui.strategy,
  ui.batch,
  ui.batchCount,
];
function lockControls(locked: boolean): void {
  for (const c of simulationControls()) c.disabled = locked;
}
const SLICE_BUDGET_MS = 4;

function throwDie(): void {
  if (!table || planning || checking || ui.throwButton.disabled) return;
  const target = authoritativeResult();
  const seed = cosmeticSeed();
  const strength = Number(ui.strength.value);
  playback = undefined;
  // Hidden until release: the die is first seen at its first recorded pose, never re-oriented.
  die.visible = false;
  lockControls(true);
  ui.requested.textContent = String(target);
  ui.detected.textContent = '…';
  ui.verdict.textContent = 'Preparing throw…';
  ui.verdict.className = '';
  planning = {
    target,
    seed,
    steps: planRoll(
      table,
      shape,
      target,
      throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(seed), strength),
      { twist: seed % 3, strategy: strategy() },
    ),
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
    done: false,
  };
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
  const pb = playback;
  if (pb && !pb.done) {
    const elapsed = pb.clock.tick(dt, Number(ui.speed.value));
    const pose = pb.plan.trajectory.sample(elapsed);
    die.position.set(pose.position.x, pose.position.y, pose.position.z);
    body.set(pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w);
    die.quaternion.copy(body).multiply(pb.symmetry);
    die.visible = true;
    if (elapsed >= pb.plan.trajectory.duration) {
      pb.done = true;
      settle(pb);
    }
  }
  if (ui.follow.checked) {
    stage.controls.target.lerp(die.position, Math.min(1, dt * 4));
  }
  stage.controls.update();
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
  if (playback?.done) {
    // Straight down, turned so the top number reads upright (its face's apex points up-screen).
    const top = shape.faces[detectTopFace(die.quaternion).face]![0];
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
  const shown = detectTopFace(die.quaternion);
  ui.detected.textContent = String(shown.label);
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
      'Tilt of top face',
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
  perTarget: number[];
}

/** Plans `count` throws (targets 1..20 in turn), checking each final drawn face. */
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
  const perTarget = new Array<number>(21).fill(0);
  let mismatches = 0;
  let guided = 0;
  let nonFlat = 0;
  const q = new Quaternion();
  for (let i = 0; i < count; i++) {
    const target = (i % 20) + 1;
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
    else perTarget[target]!++;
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
    perTarget: perTarget.slice(1),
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
      `${s.throws} throws, all 20 results, matching by ${s.strategy}`,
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
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLSelectElement)) {
    e.preventDefault();
    throwDie();
  }
});

// Automation hook for the headless check in docs/TESTING.md.
Object.assign(globalThis, { diceLab: { runBatch, throwDie, detectTopFace } });

lockControls(true);
requestAnimationFrame(frame);
initPhysics()
  .then(() => {
    table = new DiceTable(DEFAULT_TABLE);
    // Warm up Rapier and the JIT so the first real throw is timed fairly.
    const warm = planRoll(table, shape, 20, throwSequence(DEFAULT_TABLE.tray, cosmeticRandom(1)));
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
