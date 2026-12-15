/**
 * Dice prototype benchmark (D1, ADR 0025): plans many throws for every result from 1 to 20 and
 * reports correctness, fallback frequency and pre-simulation timing in Node on this machine.
 *
 *   pnpm bench:dice                 10,000 throws
 *   pnpm bench:dice --throws 2000   fewer
 *
 * Desktop Node timings only. Browser timings come from the dice lab's "Run check" button, which
 * also runs on a Quest browser; neither says anything about a headset until run on one.
 */
import {
  DEFAULT_TABLE,
  DiceTable,
  cosmeticRandom,
  createD20,
  initPhysics,
  planRollNow,
  quatMultiply,
  simulateThrow,
  throwSequence,
  upFace,
  visualOrientation,
} from '@btb/dice';
import { cpus } from 'node:os';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};
const THROWS = arg('throws', 10_000);
const RESIM = arg('resim', 1_000);
const SEARCH = arg('search', 2_000);

await initPhysics();
const table = new DiceTable(DEFAULT_TABLE);
const d20 = createD20();
const random = cosmeticRandom(20261215);

// Warm up the JIT and Rapier so the first timed throw is representative.
for (let i = 0; i < 50; i++) {
  planRollNow(table, d20, 1, throwSequence(table.settings.tray, cosmeticRandom(i)));
}

const ms: number[] = [];
const rollSeconds: number[] = [];
const steps: number[] = [];
const rests: Record<string, number> = {};
const perResult = new Array<number>(21).fill(0);
let mismatches = 0;
let guided = 0;
let retried = 0;

for (let i = 0; i < THROWS; i++) {
  const target = (i % 20) + 1;
  const seed = Math.floor(random() * 2 ** 32);
  const strength = 0.6 + random() * 1.2;
  const t0 = performance.now();
  const plan = planRollNow(
    table,
    d20,
    target,
    throwSequence(table.settings.tray, cosmeticRandom(seed), strength),
    { twist: seed % 3 },
  );
  ms.push(performance.now() - t0);
  const shown = upFace(d20, visualOrientation(plan.trajectory.finalOrientation(), plan.symmetry));
  if (shown.label === target) perResult[target]!++;
  else mismatches++;
  if (plan.method === 'guided') guided++;
  if (plan.attempts.length > 1) retried++;
  for (const a of plan.attempts) rests[a.rest] = (rests[a.rest] ?? 0) + 1;
  rollSeconds.push(plan.trajectory.duration);
  steps.push(plan.totalSteps);
}

/**
 * How often re-simulating from the symmetric start (body orientation · g) independently reaches
 * the same face. Not needed for correctness, since playback uses the recording, but it measures
 * how chaotic the throw is under float rounding: the reason we record rather than re-simulate.
 */
let agree = 0;
for (let i = 0; i < RESIM; i++) {
  const target = (i % 20) + 1;
  const throwFor = throwSequence(table.settings.tray, cosmeticRandom(7_000_000 + i));
  const plan = planRollNow(table, d20, target, throwFor, { maxAttempts: 1 });
  if (plan.method !== 'physics') continue;
  const start = throwFor(0);
  const it = simulateThrow(table, d20, {
    ...start,
    orientation: quatMultiply(start.orientation, plan.symmetry),
  });
  let r = it.next();
  while (!r.done) r = it.next();
  if (r.value.up.label === target) agree++;
}

/** The `search` strategy: nudged throw variations until one lands on the target unaided. */
const searchMs: number[] = [];
const searchAttempts: number[] = [];
let searchFallbacks = 0;
let searchMismatches = 0;
for (let i = 0; i < SEARCH; i++) {
  const target = (i % 20) + 1;
  const seed = Math.floor(random() * 2 ** 32);
  const t0 = performance.now();
  const plan = planRollNow(
    table,
    d20,
    target,
    throwSequence(table.settings.tray, cosmeticRandom(seed), 0.6 + random() * 1.2),
    { strategy: 'search' },
  );
  searchMs.push(performance.now() - t0);
  searchAttempts.push(plan.attempts.length);
  if (plan.matchedBy !== 'search') searchFallbacks++;
  const shown = upFace(d20, visualOrientation(plan.trajectory.finalOrientation(), plan.symmetry));
  if (shown.label !== target) searchMismatches++;
}

const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
const pct = (a: number[], p: number) =>
  sorted(a)[Math.min(a.length - 1, Math.floor(a.length * p))]!;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const f = (n: number, d = 2) => n.toFixed(d);

console.info(`# Dice benchmark (Node ${process.version}, ${cpus()[0]?.model ?? 'unknown CPU'})

| Measure | Value |
| --- | --- |
| Throws | ${THROWS} (${THROWS / 20} per result) |
| Shown face ≠ authoritative result | ${mismatches} |
| Fewest correct for any result | ${Math.min(...perResult.slice(1))} |
| Guided settle fallback | ${guided} (${f((100 * guided) / THROWS)}%) |
| Throws needing a retry | ${retried} (${f((100 * retried) / THROWS)}%) |
| Attempt outcomes | ${Object.entries(rests)
  .map(([k, v]) => `${k} ${v}`)
  .join(', ')} |
| Pre-simulation ms: mean / p50 / p95 / p99 / max | ${f(mean(ms))} / ${f(pct(ms, 0.5))} / ${f(pct(ms, 0.95))} / ${f(pct(ms, 0.99))} / ${f(Math.max(...ms))} |
| Physics steps per roll: p50 / p95 / max | ${pct(steps, 0.5)} / ${pct(steps, 0.95)} / ${Math.max(...steps)} |
| Roll length s: p50 / p95 / max | ${f(pct(rollSeconds, 0.5))} / ${f(pct(rollSeconds, 0.95))} / ${f(Math.max(...rollSeconds))} |
| Re-simulation from rotated start reaches the same face | ${agree} / ${RESIM} |

## Search strategy (no symmetry rotation)

| Measure | Value |
| --- | --- |
| Throws | ${SEARCH} |
| Shown face ≠ authoritative result | ${searchMismatches} |
| Fell back to a symmetry rotation | ${searchFallbacks} |
| Simulations per roll: mean / p50 / p95 / max | ${f(mean(searchAttempts), 1)} / ${pct(searchAttempts, 0.5)} / ${pct(searchAttempts, 0.95)} / ${Math.max(...searchAttempts)} |
| Pre-simulation ms: mean / p50 / p95 / p99 / max | ${f(mean(searchMs))} / ${f(pct(searchMs, 0.5))} / ${f(pct(searchMs, 0.95))} / ${f(pct(searchMs, 0.99))} / ${f(Math.max(...searchMs))} |
`);

table.dispose();
process.exitCode = mismatches + searchMismatches === 0 ? 0 : 1;
