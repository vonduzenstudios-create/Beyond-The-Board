/* global document, getComputedStyle, requestAnimationFrame -- browser assertions in page.evaluate */
/**
 * Run against pnpm preview or the Pages URL, using a fresh offline mock session.
 * node apps/client/e2e/portal-controls.e2e.mjs [base-url] [skip|full|reduced]
 * Like the other desktop checks, this uses a separately installed Playwright.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4173/';
const mode = process.argv[3] ?? 'skip';
assert.ok(['skip', 'full', 'reduced'].includes(mode));
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1300, height: 800 },
    reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name) => page.getByRole('button', { name }).first();
  // Keep the hall pending long enough to catch an exposed fallback board.
  let resume;
  const ready = new Promise((resolve) => {
    resume = resolve;
  });
  await page.route('**/*.glb', async (route) => {
    await ready;
    await route.continue();
  });
  const firstAsset = page.waitForRequest('**/*.glb');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await firstAsset;
  try {
    assert.ok(await page.locator('#entrance button').isDisabled());
    assert.equal(await page.locator('#entrance h1').textContent(), 'Beyond the Board');
    assert.equal(await page.locator('#entrance p').textContent(), 'The Ratcatcher');
    assert.equal(
      await page.locator('#ui').isVisible(),
      false,
      'fallback HUD visible during loading',
    );
    const background = await page
      .locator('#entrance')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.ok(
      background.includes('gradient') && !background.includes('rgba('),
      'loading screen shows the old board',
    );
  } finally {
    resume();
  }
  await button(/Enter the hall/i).click({ timeout: 45000 });
  if (mode === 'skip') await page.keyboard.press('Escape');
  await button(/^Play as/i).waitFor({ timeout: 45000 });
  assert.equal(await page.locator('.party-art').count(), 5);
  await button(/^Play as/i).click();
  await button(/^Play with Aldric/i).waitFor();
  assert.equal(await page.locator('.gm-select__body [role=option]:enabled').count(), 1);
  assert.ok((await page.locator('.gm-select__body [role=option]:disabled').count()) > 0);
  const face = await page.locator('.gm-detail .portrait--aldric').boundingBox();
  assert.ok(face && face.width > 60 && face.height > 60);
  await button(/^Play with Aldric/i).click();
  if (mode === 'skip') {
    await page.locator('.subtitles').waitFor();
    await page.keyboard.press('Escape');
  }
  await page.locator('.play').waitFor({ timeout: 85000 });
  if (await page.locator('.subtitles__close').isVisible())
    await page.locator('.subtitles__close').click();

  // Compare small rendered regions within this run. No golden images, dev globals
  // or access to game state. Keep both samples clear of UI, mist and animated props.
  const hall = () => page.screenshot({ clip: { x: 347, y: 180, width: 78, height: 111 } });
  const town = () => page.screenshot({ clip: { x: 425, y: 422, width: 245, height: 146 } });
  const drag = async (button) => {
    await page.mouse.move(490, 458);
    await page.mouse.down({ button });
    await page.mouse.move(609, 458, { steps: 5 });
    await page.mouse.up({ button });
  };
  const fixed = await hall();
  const home = await town();
  let last = home;
  for (const [gesture, act] of [
    ['pan', () => drag('left')],
    ['turn', () => drag('right')],
    ['zoom', () => page.mouse.wheel(0, 210)],
  ]) {
    await act();
    assert.ok(fixed.equals(await hall()), gesture + ' moved the tavern');
    const next = await town();
    assert.ok(!last.equals(next), gesture + ' left the map still');
    last = next;
  }
  await page.keyboard.down('Shift');
  await page.mouse.move(490, 458);
  await page.mouse.down();
  await page.mouse.move(490, 540, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  assert.ok(fixed.equals(await hall()), 'Shift tilt moved the tavern');
  const tilted = await town();
  assert.ok(!last.equals(tilted), 'Shift tilt left the map still');
  await page.keyboard.press('t');
  const painted = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  await painted();
  // Once overhead the old hall sample contains moving props. The left rail
  // lies outside the animated opening and remains fixed through a round trip.
  const rail = () => page.screenshot({ clip: { x: 24, y: 315, width: 28, height: 145 } });
  const overhead = await rail();
  assert.ok(!fixed.equals(await hall()), 'T did not change the view');
  await page.keyboard.press('f');
  await page.locator('.walk-hint').waitFor();
  await page.waitForFunction(
    () => document.pointerLockElement === document.querySelector('#scene'),
    null,
    { timeout: 4500 },
  );
  await painted();
  const facing = await town();
  await page.mouse.move(620, 465, { steps: 4 });
  await painted();
  assert.ok(!facing.equals(await town()), 'moving the mouse after F did not look around');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.pointerLockElement);
  assert.ok(
    await page.locator('.walk-hint').isVisible(),
    'releasing the mouse also closed first person',
  );
  const released = await town();
  await drag('left');
  assert.ok(!released.equals(await town()), 'first-person drag did not look around after Esc');
  await page.keyboard.press('f');
  await page.locator('.walk-hint').waitFor({ state: 'hidden' });
  await painted();
  assert.ok(overhead.equals(await rail()), 'F lost the overhead framing');
  await page.keyboard.press('t');
  assert.ok(fixed.equals(await hall()), 'T did not restore the seat');
  assert.ok(tilted.equals(await town()), 'returning lost the tilt');
  await page.keyboard.press('Home');
  assert.ok(last.equals(await town()), 'Home did not level the map');
  await button(/^Reset board$/i).click();
  assert.ok(home.equals(await town()), 'Reset did not recenter the map');
  assert.deepEqual(errors, []);
  console.info(
    'PASS ' + mode + ': Aldric, pan, turn, zoom, tilt, overhead, click-free look, return, reset',
  );
} finally {
  await browser.close();
}
