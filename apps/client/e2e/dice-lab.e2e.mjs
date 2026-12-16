/* global document, PointerEvent, dispatchEvent -- used inside page.evaluate, which runs in the browser */
/**
 * Browser interaction check for the dice lab (D2) in headless Chromium.
 *
 * Grabbing, carrying, gentle drops, cancelling, camera orbit and the Throw button use Playwright's
 * real mouse. Flicks are dispatched as DOM PointerEvents from the page at fixed 8 ms spacing,
 * through the same listeners: with software rendering a headless browser delivers real mouse
 * moves only every 100 ms or so, far too slowly to flick.
 *
 *   pnpm build && pnpm preview          (serves http://localhost:4173)
 *   node apps/client/e2e/dice-lab.e2e.mjs [base-url]
 *
 * Needs the `playwright` package and a Chromium it can launch (present in the cloud development
 * environment; not a repository dependency, and not part of `pnpm check`). Exits non-zero on any
 * failure. Prints a JSON summary with release-to-playback latencies.
 */
import { createRequire } from 'node:module';

// CommonJS resolution, so a globally installed Playwright (NODE_PATH) is found too.
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:4173';
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
  console.info(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => failures.push(`page error: ${e.message}`));
await page.goto(`${base}/dice-lab.html`);
await page.waitForFunction(() => !document.getElementById('throw').disabled, null, {
  timeout: 30000,
});

const state = () => page.evaluate(() => globalThis.diceLab.state());
const dieAt = () => page.evaluate(() => globalThis.diceLab.dieOnScreen());
const trayAt = (x, z) => page.evaluate(([a, b]) => globalThis.diceLab.trayOnScreen(a, b), [x, z]);
const settled = () =>
  page.waitForFunction(
    () => {
      const s = globalThis.diceLab.state();
      return !s.planning && !s.rolling && !s.holding && s.shown !== undefined;
    },
    null,
    { timeout: 60000 },
  );
const idle = () =>
  page.waitForFunction(() => {
    const s = globalThis.diceLab.state();
    return !s.planning && !s.rolling && !s.holding;
  });

/** Moves the mouse in `steps` steps of about `ms` each (real timestamps). */
async function glide(from, to, steps, ms) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    if (ms > 0) await page.waitForTimeout(ms);
  }
}

/**
 * A flick as the browser would deliver it: pointerdown on the die, moves every `intervalMs` from
 * tray point `start` to `end` (metres), pointerup. Timestamps are real (busy-wait spacing).
 */
async function flick(start, end, { steps, intervalMs = 8 }) {
  const d = await dieAt();
  const s0 = await trayAt(start[0], start[1]);
  const e0 = await trayAt(end[0], end[1]);
  await page.evaluate(
    ([d, s0, e0, steps, intervalMs]) => {
      const canvas = document.getElementById('scene');
      const fire = (type, x, y) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 41,
            pointerType: 'mouse',
            isPrimary: true,
            button: type === 'pointermove' ? -1 : 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
      const wait = (ms) => {
        const until = performance.now() + ms;
        while (performance.now() < until);
      };
      fire('pointerdown', d.x, d.y);
      // Carry to the start, pause, then flick.
      for (let i = 1; i <= 6; i++) {
        fire('pointermove', d.x + ((s0.x - d.x) * i) / 6, d.y + ((s0.y - d.y) * i) / 6);
        wait(8);
      }
      wait(120);
      for (let i = 1; i <= steps; i++) {
        fire('pointermove', s0.x + ((e0.x - s0.x) * i) / steps, s0.y + ((e0.y - s0.y) * i) / steps);
        wait(intervalMs);
      }
      fire('pointerup', e0.x, e0.y);
    },
    [d, s0, e0, steps, intervalMs],
  );
}

/** Grab the die with the real mouse, carry it to `start`, then move toward `end` and let go. */
async function throwBetween(start, end, { steps, ms, pause = 0 }) {
  const d = await dieAt();
  await page.mouse.move(d.x, d.y);
  await page.mouse.down();
  const s = await trayAt(start[0], start[1]);
  await glide(d, s, 8, 20);
  await page.waitForTimeout(150);
  const e = await trayAt(end[0], end[1]);
  await glide(s, e, steps, ms);
  if (pause) await page.waitForTimeout(pause);
  await page.mouse.up();
}

// 1. Gentle drop: carry slowly, hold still, release.
await page.selectOption('#target', '13');
await throwBetween([0, 0], [0.01, 0], { steps: 4, ms: 40, pause: 250 });
await settled();
let s = await state();
check(s.source === 'mouse: gentle drop', `still release is a gentle drop (${s.source})`);
check(
  s.shown === 13 && s.requested === 13,
  `gentle drop shows the requested 13 (shown ${s.shown})`,
);
check(s.latencies.length === 1, 'release-to-playback latency recorded');

// 2. Flicks in eight directions, any direction relative to the camera, targets 1..8.
for (let k = 0; k < 8; k++) {
  await page.selectOption('#target', String(k + 1));
  const a = (k / 8) * Math.PI * 2;
  const start = [-0.04 * Math.cos(a), -0.04 * Math.sin(a)];
  const end = [0.06 * Math.cos(a), 0.06 * Math.sin(a)];
  await flick(start, end, { steps: 6 });
  await settled();
  s = await state();
  const err = Math.abs(Math.atan2(Math.sin(s.startDirection - a), Math.cos(s.startDirection - a)));
  check(
    err < 0.35,
    `flick at ${Math.round((a * 180) / Math.PI)}° goes that way (off by ${((err * 180) / Math.PI).toFixed(0)}°)`,
  );
  check(s.shown === k + 1, `flick ${k + 1}: shows ${s.shown}, requested ${k + 1}`);
  check(s.dieVisible, 'die visible after the roll');
}

// 3. Extreme flick: two huge steps with no delay; speed is capped and the die stays in the tray.
await page.selectOption('#target', '20');
await flick([-0.1, 0], [0.4, 0.2], { steps: 2, intervalMs: 2 });
await settled();
s = await state();
check(/capped/.test(s.source), `extreme flick is capped (${s.source})`);
if (!/capped/.test(s.source)) console.info(JSON.stringify(s.lastGesture));
check(s.shown === 20, `extreme flick shows 20 (shown ${s.shown})`);

// 4. Results 9..20 by medium throws, so all 20 results are thrown with the mouse.
for (let target = 9; target <= 20; target++) {
  await page.selectOption('#target', String(target));
  await flick([-0.08, 0.02], [0.02, -0.03], { steps: 6, intervalMs: 10 });
  await settled();
  s = await state();
  check(s.shown === target, `mouse throw for ${target} shows ${s.shown}`);
}

// 5. Rapid input: grabbing again while the die is still rolling does nothing.
await page.selectOption('#speed', '0.25'); // slow the roll so the grab lands mid-roll
await flick([-0.08, 0], [0.04, 0], { steps: 4 });
await page.waitForFunction(() => globalThis.diceLab.state().rolling);
const rolling = await dieAt();
await page.mouse.move(rolling.x, rolling.y);
await page.mouse.down();
s = await state();
check(s.rolling && !s.holding, 'cannot grab a rolling die');
await page.mouse.up();
await settled();
await page.selectOption('#speed', '1');

// 6. Cancellation: Escape and lost focus put the die down; no roll starts.
for (const [how, act] of [
  ['escape', () => page.keyboard.press('Escape')],
  ['blur', () => page.evaluate(() => dispatchEvent(new Event('blur')))],
]) {
  const before = (await state()).latencies.length;
  const d = await dieAt();
  await page.mouse.move(d.x, d.y);
  await page.mouse.down();
  await glide(d, await trayAt(0, 0.05), 5, 20);
  check((await state()).holding, `holding before ${how}`);
  await act();
  await page.mouse.up();
  await page.waitForTimeout(400);
  s = await state();
  check(!s.holding && !s.planning && !s.rolling, `${how} cancels without a throw`);
  check(
    s.cancellations.at(-1) === how,
    `${how} recorded as the reason (${s.cancellations.at(-1)})`,
  );
  check(s.dieVisible, `die visible again after ${how}`);
  check(s.latencies.length === before, `no roll after ${how}`);
}

// 7. Grabbing and carrying the die with the real mouse does not move the camera (checked before
// any orbit, so no orbit damping is still settling).
await idle();
const cam1 = (await state()).camera;
const orbitsBefore = (await state()).orbitStarts;
{
  const d = await dieAt();
  await page.mouse.move(d.x, d.y);
  await page.mouse.down();
  await glide(d, { x: d.x + 90, y: d.y + 40 }, 6, 16);
  check((await state()).holding, 'real mouse picks the die up');
  const during = await state();
  const moved = Math.max(...during.camera.map((v, i) => Math.abs(v - cam1[i])));
  check(
    moved < 1e-5,
    `carrying the die leaves the camera alone (moved ${moved.toExponential(1)} m)`,
  );
  check(during.orbitStarts === orbitsBefore, 'the camera never starts an orbit from a grab');
  await page.mouse.up();
  await settled();
  check((await state()).latencies.length > 0, 'real mouse release starts a roll');
}

// 8. Dragging empty space still orbits the camera and grabs nothing.
const cam0 = (await state()).camera;
const corner = await trayAt(-0.19, -0.12);
await page.mouse.move(corner.x, corner.y);
await page.mouse.down();
await glide(corner, { x: corner.x + 120, y: corner.y + 30 }, 6, 16);
await page.mouse.up();
s = await state();
check(!s.holding, 'empty-space drag does not pick up');
check(
  s.camera.some((v, i) => Math.abs(v - cam0[i]) > 1e-3),
  'empty-space drag orbits the camera',
);

// 9. Throw button and Space still work.
await page.selectOption('#target', '4');
await page.click('#throw');
await settled();
check((await state()).shown === 4, 'Throw button still lands on the requested 4');
await page.selectOption('#target', '17');
await page.focus('#throw');
await page.keyboard.press('Space');
await settled();
check((await state()).shown === 17, 'Space still lands on the requested 17');

s = await state();
const lat = [...s.latencies].sort((a, b) => a - b);
console.info(
  JSON.stringify({
    failures: failures.length,
    mouseThrows: lat.length,
    latencyMs: { p50: lat[Math.floor(lat.length / 2)], max: lat.at(-1) },
    userAgent: await page.evaluate(() => navigator.userAgent),
  }),
);
await browser.close();
if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
