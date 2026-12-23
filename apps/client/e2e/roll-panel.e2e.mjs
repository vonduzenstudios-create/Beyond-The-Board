/* global document, requestAnimationFrame */
// Run with Playwright available via NODE_PATH. Serves a neutral UI fixture on loopback.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(new URL('e2e/roll-panel.html', server.resolvedUrls.local[0]).href);
  const roll = page.locator('.roll');
  const log = page.locator('.play__log');
  const atEnd = () =>
    log.evaluate(async (list) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.abs(list.scrollHeight - list.clientHeight - list.scrollTop) < 2;
    });
  const checkPrompt = async (label) => {
    await roll.waitFor({ timeout: 5000 });
    assert.match(await roll.locator('.roll__footer').innerText(), /Rolls itself in/);
    // Check actual clipping before Playwright can scroll a hidden button into view.
    const clipped = await roll.evaluate((panel) => {
      const bounds = panel.closest('.play').getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      return Math.max(0, bounds.top - box.top, box.bottom - bounds.bottom);
    });
    assert.equal(clipped, 0, label + ' must fit inside the play panel');
    assert(await atEnd(), label + ' must keep the latest outcome in view');
  };
  const end = page.getByRole('button', { name: 'End turn' });
  const attack = page.getByRole('button', { name: /Attack Courtyard guard/ });
  const entries = log.locator('.play__entry');
  for (const [width, height] of [
    [1280, 720],
    [1280, 600],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    if (height !== 720) await page.reload();
    await checkPrompt('Initiative');
    await page.getByRole('button', { name: 'Throw on glass' }).click();
    await end.waitFor();
    await attack.click();
    await checkPrompt('Two-die attack');
    await page.getByRole('radio', { name: 'Enter my own dice' }).click();
    const first = page.getByRole('spinbutton').first();
    await page.waitForFunction(() => document.activeElement?.matches('.roll input[type=number]'));
    assert(await first.evaluate((input) => input === document.activeElement));
    await checkPrompt('Manual input');
    await page.getByRole('spinbutton').last().fill('18');
    await first.fill('21');
    await page.locator('.roll__problem').getByText(/20/).waitFor();
    await checkPrompt('Invalid die');
    await first.fill('9');
    await checkPrompt('Ready to confirm');
    await page.getByRole('radio', { name: 'Roll for me' }).click();
    await checkPrompt('Virtual roll');
    await page.getByRole('radio', { name: 'Enter my own dice' }).click();
    await checkPrompt('Keyboard confirmation');
    await first.press('Enter');
    await end.waitFor();
    assert.equal(await entries.count(), 18);
    assert.match(await entries.last().innerText(), /9.*18.*own dice/);
    assert(await atEnd(), 'Submitted dice must keep the latest outcome in view');
    await end.click();
    await page.getByText('Round 2', { exact: true }).waitFor();
    await attack.click();
    await checkPrompt('Next turn');
    await page.getByRole('radio', { name: 'Roll for me' }).click();
    await checkPrompt('Next virtual roll');
    await page.locator('.roll__button').click();
    await end.waitFor();
    assert.equal(await entries.count(), 19);
    assert(await atEnd(), 'Virtual roll must follow the outcome');

    // Read back before a new turn, a new prompt and an outcome that removes it.
    await log.evaluate((list) => {
      list.scrollTop = 36;
    });
    const checkHistory = async () => {
      assert.equal(await atEnd(), false, 'Reading back should survive a combat update');
      assert.equal(await log.evaluate((list) => list.scrollTop), 36);
    };
    await checkHistory();
    await end.click();
    await page.getByText('Round 3', { exact: true }).waitFor();
    await attack.click();
    await roll.waitFor();
    await checkHistory();
    await page.locator('.roll__button').click();
    await end.waitFor();
    assert.equal(await entries.count(), 20);
    await checkHistory();
  }
  assert.deepEqual(errors, []);
  console.info('Combat turns, rolls and log passed at 1280×720, 1280×600 and 1440×900.');
} finally {
  await browser?.close();
  await server.close();
}
