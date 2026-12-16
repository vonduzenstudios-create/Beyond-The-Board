/* global document, window -- used inside page.evaluate, which runs in the browser */
/**
 * Browser check for the handout reader (task #87) in headless Chromium, on the neutral
 * demonstration page `handouts.html` (made-up views, no adventure content):
 * first reveal, no repeat on a reconnect, a change of scope or a reload, focus kept while typing,
 * keyboard dismissal and reopening with focus given back, several queued handouts, and the narrow
 * layout.
 *
 *   pnpm build && pnpm preview          (serves http://localhost:4173)
 *   node apps/client/e2e/handouts.e2e.mjs [base-url]
 *
 * Needs the `playwright` package and a Chromium it can launch (present in the cloud development
 * environment; not a repository dependency, and not part of `pnpm check`). Exits non-zero on any
 * failure.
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

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => failures.push(`page error: ${e.message}`));
const open = async (query = '') => {
  await page.goto(`${base}/handouts.html${query}`);
  await page.waitForSelector('.play');
};
const demo = (call) => page.evaluate(call);
const reader = page.locator('.handout-reader');
const title = () => reader.locator('h2').textContent();
/** Whether the focus is (or within a second comes to be) inside the panel: it moves after render. */
const focusInReader = () =>
  page
    .waitForFunction(() => Boolean(document.activeElement?.closest('.handout-reader')), null, {
      timeout: 1000,
    })
    .then(
      () => true,
      () => false,
    );
const field = page.locator('.play textarea');

// A first view opens nothing, and nor does coming back to a game whose handout is known.
await open();
check((await reader.count()) === 0, 'first view: no handout opens');
await open('?known');
check((await reader.count()) === 0, 'reload with a known handout: it does not open again');
check(
  (await page.locator('.play__drawer summary', { hasText: 'Handouts (1)' }).count()) === 1,
  'reload: the known handout is still listed',
);

// First reveal while typing: the text comes into view, the typing keeps the focus.
await open();
await field.click();
await page.keyboard.type('I look at');
await demo(() => window.handoutDemo.reveal('demo-map'));
await reader.waitFor();
check((await title()) === 'A rough map', 'first reveal: the handout text is in view');
check((await reader.textContent()).includes('Three rooms in a row'), 'first reveal: its text');
check(
  (await page.evaluate(() => document.activeElement?.tagName)) === 'TEXTAREA',
  'first reveal: the focus stays in the field being typed in',
);
await page.keyboard.type(' the map');
check(
  (await field.inputValue()) === 'I look at the map',
  'first reveal: typing goes on uninterrupted',
);
check(
  ((await page.locator('[role="status"].visually-hidden').textContent()) ?? '').includes(
    'New handout: A rough map.',
  ),
  'first reveal: announced politely to screen readers',
);
await page.keyboard.press('Escape');
check((await reader.count()) === 1, 'Escape while typing does not put the handout away');

// The same view again (a reconnect or a refresh) does not open anything new.
await demo(() => window.handoutDemo.reconnect());
check((await title()) === 'A rough map', 'reconnect: nothing new is queued');

// Keyboard dismissal: Escape inside the panel puts it away and gives the focus back.
await page.focus('.handout-reader button');
await page.keyboard.press('Escape');
check((await reader.count()) === 0, 'Escape in the panel puts the handout away');
check(
  (await page.evaluate(() => document.activeElement?.tagName)) === 'TEXTAREA',
  'after Escape the focus is back where it was',
);
await demo(() => window.handoutDemo.reconnect());
check((await reader.count()) === 0, 'reconnect after closing: it does not open again');

// A private note opens once; becoming the party's (a change of scope) does not reopen it.
await demo(() => window.handoutDemo.reveal('demo-note'));
check((await title()) === 'A folded note', 'a private note opens on its first reveal');
check((await reader.locator('.badge').textContent()) === 'Only you', 'marked as only yours');
await reader.locator('button', { hasText: 'Close' }).click();
await demo(() => window.handoutDemo.shareNote());
check((await reader.count()) === 0, 'change of scope: the note does not open again');

// Reopening from Handouts with the keyboard: the panel takes the focus and gives it back.
await page.focus('.play__drawer:has(summary:text("Handouts")) summary');
await page.keyboard.press('Enter');
await page.focus('button[aria-label="Read A rough map"]');
await page.keyboard.press('Enter');
await reader.waitFor();
check((await title()) === 'A rough map', 'Read reopens a known handout');
check(await focusInReader(), 'a handout opened with Read takes the focus');
await page.keyboard.press('Escape');
check((await reader.count()) === 0, 'Escape puts the reopened handout away');
check(
  (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) ===
    'Read A rough map',
  'the focus goes back to its Read button',
);

// Several at once: one at a time, Next, then Close all.
await demo(() => window.handoutDemo.newGame());
await demo(() => window.handoutDemo.reveal('demo-note', 'demo-map', 'demo-letter'));
await reader.waitFor();
check(
  (await reader.locator('button').first().textContent()) === 'Next handout (2 more)',
  'several: the first shows, two more wait',
);
await reader.locator('button', { hasText: 'Next handout' }).click();
check((await title()) === 'A rough map', 'several: Next shows the second');
await reader.locator('button', { hasText: 'Close all' }).click();
check((await reader.count()) === 0, 'several: Close all puts them all away');
check(
  (await page.locator('.play__drawer summary', { hasText: 'Handouts (3)' }).count()) === 1,
  'several: all three stay in Handouts',
);

// Narrow screen: the panel fits above the play panel, inside the viewport.
await page.setViewportSize({ width: 420, height: 820 });
await open();
await demo(() => window.handoutDemo.reveal('demo-map'));
await reader.waitFor();
const box = await reader.boundingBox();
const play = await page.locator('.play').boundingBox();
check(box.x >= 0 && box.x + box.width <= 420, 'narrow: the panel fits the width');
check(box.y + box.height <= play.y, 'narrow: the panel stays above the play panel');

await browser.close();
console.info(failures.length === 0 ? 'All checks passed.' : `${failures.length} failed.`);
process.exit(failures.length === 0 ? 0 : 1);
