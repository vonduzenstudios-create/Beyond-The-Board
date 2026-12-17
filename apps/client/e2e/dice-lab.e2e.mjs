/* global document, PointerEvent, dispatchEvent, requestAnimationFrame -- used inside page.evaluate, which runs in the browser */
/**
 * Browser interaction check for the dice lab (D2, D3 parts A and B) in headless Chromium.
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
 *
 * Concealment and continuity (PR 21 review) are checked frame by frame: the lab logs the cup and
 * the die on every animation frame, and the pointer events are dispatched with animation frames
 * (or none) between them, so what was drawn between events is checked, not only the result.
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

// In-page helpers: dispatch a pointer event on the canvas, wait for an animation frame, busy-wait.
await page.evaluate(() => {
  const canvas = document.getElementById('scene');
  globalThis.__fire = (type, x, y) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 42,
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
  globalThis.__frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  globalThis.__busy = (ms) => {
    const until = performance.now() + ms;
    while (performance.now() < until);
  };
});

const CUP = await page.evaluate(() => globalThis.diceLab.cup);
const separations = [];

/**
 * Runs `script` in the page (pointer events with or without frames between them) with the frame
 * log on, waits for the roll, then checks every frame up to and including the first playback
 * frame:
 * - until playback, a visible die never moves or turns, and a visible cup is over it;
 * - once the cup covers the die (phase 'held'), the die is hidden until playback;
 * - the die is hidden on the frame before playback begins, so its new orientation is never seen
 *   to change;
 * - on the first playback frame the die is inside the cup: within its mouth horizontally and
 *   between its mouth and top vertically; then the cup lifts away.
 */
async function concealedRun(label, target, script, arg) {
  await idle();
  await page.selectOption('#target', String(target));
  await page.evaluate(() => globalThis.diceLab.startFrameLog());
  await page.evaluate(() => globalThis.__frame().then(globalThis.__frame));
  const d = await dieAt();
  await page.evaluate(script, { d, ...arg });
  await settled();
  const frames = await page.evaluate(() => globalThis.diceLab.stopFrameLog());
  const s = await state();
  check(s.shown === target, `${label}: shows the requested ${target} (shown ${s.shown})`);
  const dts = frames
    .slice(1)
    .map((f, i) => f.t - frames[i].t)
    .sort((a, b) => a - b);
  console.info(
    `     ${label}: release to first frame ${s.latencies.at(-1)?.toFixed(0)} ms (frame time p50 ${dts[Math.floor(dts.length / 2)]?.toFixed(0)} ms)`,
  );
  const first = frames.findIndex((f) => f.rolling);
  if (first < 1) {
    check(false, `${label}: playback frame logged after a resting frame`);
    return;
  }
  const rest = frames[0];
  const same = (a, b, eps) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
  let bad = [];
  for (let i = 0; i < first; i++) {
    const f = frames[i];
    if (
      f.dieVisible &&
      !(same(f.die, rest.die, 1e-9) && same(f.dieQuaternion, rest.dieQuaternion, 1e-9))
    )
      bad.push(`frame ${i}: visible die moved or turned before playback`);
    if (f.dieVisible && f.cupVisible && Math.hypot(f.cup[0] - f.die[0], f.cup[2] - f.die[2]) > 1e-6)
      bad.push(
        `frame ${i}: cup off the visible die by ${Math.hypot(f.cup[0] - f.die[0], f.cup[2] - f.die[2])} m`,
      );
    if (f.cupPhase === 'held' && f.dieVisible) bad.push(`frame ${i}: die visible through the cup`);
  }
  const before = frames[first - 1];
  if (before.dieVisible) bad.push('die visible on the frame before playback');
  const f = frames[first];
  const sep = Math.hypot(f.cup[0] - f.die[0], f.cup[2] - f.die[2]);
  separations.push(sep);
  if (!f.dieVisible || !f.cupVisible)
    bad.push('die and cup not both visible on the first playback frame');
  if (sep > 0.002)
    bad.push(`first playback frame: die ${(sep * 1000).toFixed(1)} mm from the cup's axis`);
  if (!(f.die[1] > f.cup[1] && f.die[1] < f.cup[1] + CUP.height))
    bad.push(
      `first playback frame: die height ${f.die[1]} outside the cup (${f.cup[1]}..${f.cup[1] + CUP.height})`,
    );
  const lifted = frames
    .slice(first + 1, first + 4)
    .every((g) => g.cupPhase === 'lifting' || !g.cupVisible);
  if (!lifted) bad.push('cup does not lift after the first playback frame');
  check(
    bad.length === 0,
    `${label}: concealed until playback, die emerges inside the cup (${frames.length} frames, ${first} before playback, separation ${(sep * 1000).toFixed(2)} mm)`,
  );
  if (bad.length > 0) console.info(bad.slice(0, 6).join('\n'));
}

/** Click on the die (optionally off-centre), hold still across frames, press Escape. */
async function stationaryPickup(label, offPx = { x: 0, y: 0 }) {
  await idle();
  await page.evaluate(() => globalThis.diceLab.startFrameLog());
  await page.evaluate(() => globalThis.__frame());
  const d = await dieAt();
  const onCanvas = await page.evaluate(({ x, y }) => {
    const r = document.getElementById('scene').getBoundingClientRect();
    return x > r.left && x < r.right && y > r.top && y < r.bottom;
  }, d);
  check(onCanvas, `${label}: die on screen`);
  await page.evaluate(
    async ({ x, y }) => {
      globalThis.__fire('pointerdown', x, y);
      for (let i = 0; i < 4; i++) {
        await globalThis.__frame();
        globalThis.__fire('pointermove', x, y);
      }
      const until = performance.now() + 250;
      while (performance.now() < until) await globalThis.__frame();
    },
    { x: d.x + offPx.x, y: d.y + offPx.y },
  );
  const held = await state();
  check(held.holding, `${label}: picked up`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => globalThis.__fire('pointerup', 0, 0));
  await page.waitForTimeout(450);
  const frames = await page.evaluate(() => globalThis.diceLab.stopFrameLog());
  const rest = frames[0];
  const last = frames.at(-1);
  const moved = Math.hypot(
    last.die[0] - rest.die[0],
    last.die[1] - rest.die[1],
    last.die[2] - rest.die[2],
  );
  const turned = Math.max(...last.dieQuaternion.map((v, i) => Math.abs(v - rest.dieQuaternion[i])));
  const cupOff = Math.max(
    ...frames
      .filter((f) => f.cupVisible)
      .map((f) => Math.hypot(f.cup[0] - rest.die[0], f.cup[2] - rest.die[2])),
  );
  check(
    moved < 1e-7 && turned < 1e-9 && last.dieVisible,
    `${label}: Escape leaves the die exactly where and as it was (moved ${moved.toExponential(1)} m)`,
  );
  check(cupOff < 1e-6, `${label}: cup stays over the die (max ${(cupOff * 1000).toFixed(3)} mm)`);
  check(!(await state()).holding, `${label}: released`);
}

/** Pixel position `dx`, `dz` metres from the die on the felt (steep views only). */
const nearDie = async (dx, dz) => {
  const p = await page.evaluate(() => globalThis.diceLab.state().die);
  return trayAt(p[0] + dx, p[2] + dz);
};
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

// 1b. Stationary pickups at the default camera (PR 21 review, finding 2): picking the die up and
// putting it down without moving the mouse leaves it exactly as it was.
await stationaryPickup('default camera, centre click');
await stationaryPickup('default camera, off-centre click', { x: 7, y: -5 });

// 1c. Concealment and release continuity (finding 1), with and without frames between events.
await concealedRun('immediate click (down and up, no frame between)', 5, ({ d }) => {
  globalThis.__fire('pointerdown', d.x, d.y);
  globalThis.__fire('pointerup', d.x, d.y);
});
await concealedRun('release during pickup (one frame after down)', 6, async ({ d }) => {
  globalThis.__fire('pointerdown', d.x, d.y);
  await globalThis.__frame();
  globalThis.__fire('pointerup', d.x, d.y);
});
await concealedRun(
  'fast flick within one frame',
  7,
  ({ d, e }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 1; i <= 6; i++) {
      globalThis.__busy(8);
      globalThis.__fire('pointermove', d.x + ((e.x - d.x) * i) / 6, d.y + ((e.y - d.y) * i) / 6);
    }
    globalThis.__fire('pointerup', e.x, e.y);
  },
  { e: await nearDie(0.09, -0.04) },
);
await concealedRun(
  'fast flick across frames, released before the cup has covered',
  8,
  async ({ d, e }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 1; i <= 3; i++) {
      await globalThis.__frame();
      globalThis.__fire('pointermove', d.x + ((e.x - d.x) * i) / 3, d.y + ((e.y - d.y) * i) / 3);
    }
    globalThis.__fire('pointerup', e.x, e.y);
  },
  { e: await nearDie(-0.08, 0.05) },
);
await concealedRun(
  'release between animation frames',
  9,
  async ({ d, e }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 1; i <= 8; i++) {
      await globalThis.__frame();
      globalThis.__fire('pointermove', d.x + ((e.x - d.x) * i) / 8, d.y + ((e.y - d.y) * i) / 8);
    }
    await globalThis.__frame();
    await new Promise((resolve) => setTimeout(resolve, 6));
    globalThis.__fire('pointerup', e.x, e.y);
  },
  { e: await nearDie(0.06, 0.06) },
);
await concealedRun(
  'slow carry, still, then release',
  10,
  async ({ d, e }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 1; i <= 15; i++) {
      await globalThis.__frame();
      globalThis.__fire('pointermove', d.x + ((e.x - d.x) * i) / 15, d.y + ((e.y - d.y) * i) / 15);
    }
    for (let i = 0; i < 10; i++) await globalThis.__frame();
    globalThis.__fire('pointerup', e.x, e.y);
  },
  { e: await nearDie(-0.05, -0.06) },
);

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

// 10. Pickup, put-down and throws across the permitted camera range (finding 2): nearest zoom at
// 45 degrees (where pickup used to fail) and at the flattest angle, the farthest zoom, overhead.
const cameras = [
  [0.08, Math.PI / 4, 0],
  [0.08, Math.PI * 0.48, 0],
  [0.08, Math.PI * 0.48, 2.2],
  [1.5, 0, 0],
  [1.5, Math.PI * 0.48, -1],
  [0.5, Math.PI * 0.3, 1],
];
for (const [k, [distance, polar, azimuth]] of cameras.entries()) {
  const label = `camera ${distance} m, polar ${((polar * 180) / Math.PI).toFixed(0)}°, azimuth ${azimuth}`;
  await idle();
  await page.evaluate(
    ([a, b, c]) => globalThis.diceLab.setCamera(a, b, c),
    [distance, polar, azimuth],
  );
  await page.waitForTimeout(100);
  await stationaryPickup(label, { x: 3, y: 2 });
  await concealedRun(`${label}: throw`, 11 + k, async ({ d }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 1; i <= 5; i++) {
      await globalThis.__frame();
      globalThis.__fire('pointermove', d.x + 12 * i, d.y - 8 * i);
    }
    globalThis.__fire('pointerup', d.x + 60, d.y - 40);
  });
}

// 11. Follow camera still converging at a shallow angle (PR 21 review): aim 6 cm off the die,
// turn Follow on and grab at once. The target (part of the pointer mapping in flat views) must not
// move while the die is held, so a still pickup and put-down, and a still release, move nothing.
for (const [k, polar] of [Math.PI * 0.42, Math.PI * 0.48].entries()) {
  const label = `follow converging, polar ${((polar * 180) / Math.PI).toFixed(0)}°`;
  await idle();
  await page.evaluate((p) => {
    globalThis.diceLab.setCamera(0.25, p, 0.6, [0.06, -0.04]);
    globalThis.diceLab.setFollow(true);
  }, polar);
  await page.evaluate(() => globalThis.__frame());
  await stationaryPickup(`${label}: pickup and Escape`);
  await page.evaluate((p) => globalThis.diceLab.setCamera(0.25, p, 0.6, [0.06, -0.04]), polar);
  await page.evaluate(() => globalThis.__frame());
  const restBefore = (await state()).die;
  await concealedRun(`${label}: still release`, 3 + k, async ({ d }) => {
    globalThis.__fire('pointerdown', d.x, d.y);
    for (let i = 0; i < 6; i++) {
      await globalThis.__frame();
      globalThis.__fire('pointermove', d.x, d.y);
    }
    globalThis.__fire('pointerup', d.x, d.y);
  });
  const gesture = (await state()).lastGesture;
  const drift = Math.max(
    ...gesture.samples.map((g) => Math.hypot(g.x - restBefore[0], g.z - restBefore[2])),
  );
  check(
    drift < 1e-9,
    `${label}: still release keeps the die where it was (drift ${drift.toExponential(1)} m)`,
  );
  check(/gentle/.test((await state()).source), `${label}: still release is a gentle drop`);
}
await page.evaluate(() => globalThis.diceLab.setFollow(false));

// 12. The rest of the set (D3): every result of every other die, thrown with the cup, with the same
// frame-by-frame concealment checks. `shown` is read from the drawn mesh (for a d4, from the face it
// rests on, whose value is printed at the top point).
await idle();
await page.evaluate(() => globalThis.diceLab.setCamera(0.5, Math.PI * 0.3, 0));
for (const kind of ['d4', 'd6', 'd8', 'd10', 'd12', 'd%']) {
  await idle();
  check(await page.evaluate((k) => globalThis.diceLab.setDie(k), kind), `${kind}: die switched`);
  check((await state()).kind === kind, `${kind}: on the tray`);
  const values = await page.$$eval('#target option', (options) =>
    options.map((o) => o.value).filter((v) => v !== 'random'),
  );
  for (const [k, value] of values.entries()) {
    const angle = (k * 2 * Math.PI) / values.length;
    await concealedRun(
      `${kind} ${value}`,
      Number(value),
      async ({ d, dx, dy }) => {
        globalThis.__fire('pointerdown', d.x, d.y);
        for (let i = 1; i <= 5; i++) {
          await globalThis.__frame();
          globalThis.__fire('pointermove', d.x + dx * i, d.y + dy * i);
        }
        globalThis.__fire('pointerup', d.x + dx * 5, d.y + dy * 5);
      },
      { dx: 14 * Math.cos(angle), dy: 10 * Math.sin(angle) },
    );
  }
  // The Throw button too, and the die cannot be swapped mid-roll (PR 88 review).
  await page.selectOption('#target', values[0]);
  await page.selectOption('#speed', '0.25'); // a slow roll, so the checks land mid-roll
  await page.click('#throw');
  await page.waitForFunction(() => globalThis.diceLab.state().rolling);
  check(await page.$eval('#die', (e) => e.disabled), `${kind}: Die menu locked while rolling`);
  check(
    !(await page.evaluate(() => globalThis.diceLab.setDie('d6'))),
    `${kind}: setDie refused while rolling`,
  );
  await settled();
  const after = await state();
  check(
    after.kind === kind &&
      after.shown === Number(values[0]) &&
      after.requested === Number(values[0]),
    `${kind}: the interrupted roll still lands on the requested ${values[0]} (shown ${after.shown})`,
  );
  check(!(await page.$eval('#die', (e) => e.disabled)), `${kind}: Die menu unlocked after`);
  check(
    await page.evaluate((k) => globalThis.diceLab.setDie(k), kind),
    `${kind}: setDie works again after the roll settles`,
  );
  await page.selectOption('#speed', '1');
}
await idle();
await page.evaluate(() => globalThis.diceLab.setDie('d20'));

// A check started mid-roll keeps the controls locked after that roll settles (PR 88 review).
await page.selectOption('#speed', '0.25');
await page.click('#throw');
await page.waitForFunction(() => globalThis.diceLab.state().rolling);
await page.selectOption('#batch-count', '5000');
await page.click('#batch');
await page.waitForFunction(() => !globalThis.diceLab.state().rolling, null, { timeout: 30000 });
check((await state()).checking, 'check still running when the overlapping roll settles');
check(await page.$eval('#die', (e) => e.disabled), 'Die menu stays locked while the check runs');
check(
  !(await page.evaluate(() => globalThis.diceLab.setDie('d4'))),
  'setDie refused while the check runs',
);
await page.waitForFunction(() => !globalThis.diceLab.state().checking, null, { timeout: 300000 });
check(
  /matches: (\d+) \/ \1\b/.test(await page.$eval('#batch-out', (e) => e.textContent)) &&
    (await page.$eval('#batch-out', (e) => e.textContent)).startsWith('d20'),
  'the d20 check completes with every throw matching',
);
check(!(await page.$eval('#die', (e) => e.disabled)), 'Die menu unlocked after the check');
await page.selectOption('#speed', '1');
await page.selectOption('#batch-count', '1000');

// 13. Several dice at once (D3 part B): two d20s with Advantage and Disadvantage (ties included)
// and the percentile pair, thrown with the cup and with the Throw button. Picking up one die puts
// the other into the cup too: it fades out where it lies (never moving or turning) and is first
// seen again at its first recorded pose inside the cup.
async function groupRun(label, values, script, arg) {
  await idle();
  await page.selectOption('#target', String(values[0]));
  if (values.length > 1) await page.selectOption('#target2', String(values[1]));
  await page.evaluate(() => globalThis.diceLab.startFrameLog());
  await page.evaluate(() => globalThis.__frame().then(globalThis.__frame));
  const d = await dieAt();
  await page.evaluate(script, { d, ...arg });
  await settled();
  const frames = await page.evaluate(() => globalThis.diceLab.stopFrameLog());
  const first = frames.findIndex((f) => f.rolling);
  const bad = [];
  if (first < 1) bad.push('no playback frame after a resting frame');
  else {
    const rest = frames[0].others;
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 1e-9);
    for (let i = 0; i < first; i++)
      frames[i].others.forEach((o, k) => {
        if (o.visible && !(same(o.at, rest[k].at) && same(o.quaternion, rest[k].quaternion)))
          bad.push(`frame ${i}: a visible other die moved or turned before playback`);
      });
    if (frames[first - 1].others.some((o) => o.visible))
      bad.push('another die visible on the frame before playback');
    const f = frames[first];
    for (const o of f.others) {
      const r = Math.hypot(o.at[0] - f.cup[0], o.at[2] - f.cup[2]);
      if (!o.visible) bad.push('other die hidden on the first playback frame');
      if (r > CUP.mouthRadius)
        bad.push(`other die ${(r * 1000).toFixed(1)} mm from the cup's axis`);
      if (!(o.at[1] > f.cup[1] && o.at[1] < f.cup[1] + CUP.height))
        bad.push('other die outside the cup on the first playback frame');
    }
  }
  check(bad.length === 0, `${label}: every die concealed until playback, emerging inside the cup`);
  if (bad.length > 0) console.info(bad.slice(0, 6).join('\n'));
  return state();
}
const flickScript = async ({ d }) => {
  globalThis.__fire('pointerdown', d.x, d.y);
  for (let i = 1; i <= 5; i++) {
    await globalThis.__frame();
    globalThis.__fire('pointermove', d.x + 14 * i, d.y - 6 * i);
  }
  globalThis.__fire('pointerup', d.x + 70, d.y - 30);
};
for (const mode of ['advantage', 'disadvantage']) {
  await idle();
  check(await page.evaluate((m) => globalThis.diceLab.setRoll(m), mode), `${mode}: roll switched`);
  check((await state()).dice === 2, `${mode}: two dice on the tray`);
  const before = await state();
  const [otherX, , otherZ] = before.allDice[1 - before.focus];
  const start = await dieAt();
  const end = await trayAt(otherX, otherZ);
  await page.evaluate(
    async ({ start, end }) => {
      globalThis.__fire('pointerdown', start.x, start.y);
      await globalThis.__frame();
      globalThis.__fire('pointermove', end.x, end.y);
    },
    { start, end },
  );
  await page.waitForTimeout(650);
  check((await state()).holding, `${mode}: holding over the other die`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => globalThis.__fire('pointerup', 0, 0));
  // A fresh pickup is refused until the cancelled cup has finished lifting.
  await page.waitForFunction(() => !globalThis.diceLab.state().cupVisible);
  check(
    JSON.stringify((await state()).allDice) === JSON.stringify(before.allDice),
    `${mode}: cancellation restores both original positions`,
  );
  for (const [a, b] of [
    [17, 4],
    [3, 19],
    [12, 12],
    [20, 1],
    [1, 1],
  ]) {
    s = await groupRun(`${mode} ${a} and ${b}`, [a, b], flickScript);
    const keep = mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
    check(
      JSON.stringify(s.shownAll) === JSON.stringify([a, b]),
      `${mode} ${a} and ${b}: shows ${JSON.stringify(s.shownAll)}`,
    );
    check(s.outcome?.result === keep, `${mode} ${a} and ${b}: keeps ${s.outcome?.result}`);
    const markers = s.keptMarkers.length;
    check(markers === (a === b ? 2 : 1), `${mode} ${a} and ${b}: ${markers} kept marker(s)`);
    const kept = s.outcome.counted[0];
    const under = Math.hypot(
      s.keptMarkers[0][0] - s.allDice[kept][0],
      s.keptMarkers[0][1] - s.allDice[kept][2],
    );
    check(under < 1e-6, `${mode} ${a} and ${b}: marker under the die that counts`);
  }
  await page.selectOption('#target', '8');
  await page.selectOption('#target2', '15');
  await page.click('#throw');
  await settled();
  s = await state();
  check(
    JSON.stringify(s.shownAll) === JSON.stringify([8, 15]),
    `${mode}: Throw button shows 8 and 15`,
  );
}
await idle();
check(await page.evaluate(() => globalThis.diceLab.setRoll('percentile')), 'percentile: switched');
for (const result of [100, 1, 10, 47, 90, 99, 50, 5]) {
  s = await groupRun(`percentile ${result}`, [result], flickScript);
  check(
    s.outcome?.result === result,
    `percentile ${result}: reads ${s.outcome?.result} (${s.outcome?.summary})`,
  );
}
await page.selectOption('#target', '100');
await page.click('#throw');
await settled();
check((await state()).outcome?.result === 100, 'percentile: Throw button 00 and 0 reads 100');
// Run check in the browser for each group mode.
for (const mode of ['advantage', 'disadvantage', 'percentile']) {
  await idle();
  await page.evaluate((m) => globalThis.diceLab.setRoll(m), mode);
  const summary = await page.evaluate(() => globalThis.diceLab.runBatch(200, 'symmetry'));
  check(
    summary.mismatches === 0,
    `${mode}: Run check 200 rolls, ${summary.mismatches} mismatches, ${summary.ties} ties, pre-sim p95 ${summary.ms.p95.toFixed(1)} ms`,
  );
  check(
    summary.perTarget.length === (mode === 'percentile' ? 100 : 20) &&
      summary.perTarget.every((n) => n > 0) &&
      (mode === 'percentile' || summary.ties > 0),
    `${mode}: every result of the roll came up (fewest ${Math.min(...summary.perTarget)})`,
  );
}
await idle();
await page.evaluate(() => globalThis.diceLab.setRoll('single'));

s = await state();
const lat = [...s.latencies].sort((a, b) => a - b);
console.info(
  JSON.stringify({
    failures: failures.length,
    mouseThrows: lat.length,
    latencyMs: { p50: lat[Math.floor(lat.length / 2)], max: lat.at(-1) },
    firstFrameSeparationMm: Math.max(...separations) * 1000,
    userAgent: await page.evaluate(() => navigator.userAgent),
  }),
);
await browser.close();
if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
