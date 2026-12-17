/* global btbDev, document, HTMLTextAreaElement, requestAnimationFrame -- used inside page.evaluate, which runs in the browser */
/**
 * Browser check for the door preview (task #90) in headless Chromium: the real game on the neutral
 * fixture with the offline mock Game Master.
 *
 *   pnpm build && pnpm preview          (serves http://localhost:4173)
 *   node apps/client/e2e/door-preview.e2e.mjs [base-url] [screenshot-folder]
 *
 * Needs the `playwright` package and a Chromium it can launch (present in the cloud development
 * environment; not a repository dependency, and not part of `pnpm check`). Exits non-zero on any
 * failure. Screenshots go to the folder when one is given.
 *
 * Covers: one clear door (point, click to target, "I open the door": the miniature walks up first,
 * then the door swings), two matching doors (the words alone change nothing; a click picks one),
 * a door behind fallen rubble (refused, nothing moves or opens), a hidden door (a plain wall until
 * found, then a door), and picking after the board is rotated.
 */
import { createRequire } from 'node:module';

// CommonJS resolution, so a globally installed Playwright (NODE_PATH) is found too.
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:4173';
const shots = process.argv[3];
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
const shot = async (name) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};

await page.goto(`${base}/door-preview.html`);
await page.getByText('Magnus The Grand').click();
await page.getByText('Play with Magnus').click();
await page.waitForFunction(() => globalThis.btbDev?.door('oak-door') !== undefined, null, {
  timeout: 30000,
});
await page.waitForTimeout(500);

const door = (id) => page.evaluate((objectId) => btbDev.door(objectId), id);
const walls = () => page.evaluate(() => btbDev.walls());
const screenOf = (id) => page.evaluate((objectId) => btbDev.screenOfObject(objectId), id);
const chip = (name) => page.getByRole('group', { name: 'Aimed at' }).getByRole('button', { name });
const status = () => page.locator('.play').innerText();
const clickObject = async (id) => {
  const point = await screenOf(id);
  await page.mouse.click(point.x, point.y);
  await page.mouse.move(5, 400);
  await page.waitForTimeout(200);
};
const clickCell = async (col, row) => {
  const point = await page.evaluate(([c, r]) => btbDev.screenOfCell(c, r), [col, row]);
  await page.mouse.click(point.x, point.y);
};
/** Sends the words and logs, every animation frame, the door's swing and the hero's screen spot. */
const act = async (words, watched) => {
  // Wait out narration or a pending question: the Act button is back once the table is free.
  await page.waitForFunction(
    () => {
      const labels = [...document.querySelectorAll('button')].map((b) => b.textContent.trim());
      return labels.includes('Act') && !labels.includes('Skip narration');
    },
    null,
    { timeout: 20000 },
  );
  return page.evaluate(
    async ([text, id]) => {
      const box = document.querySelector('textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Act').click();
      const frames = [];
      const start = performance.now();
      while (performance.now() - start < 3500) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const shown = id ? btbDev.door(id) : undefined;
        frames.push({
          angle: shown?.angle ?? 0,
          hero: btbDev.screenOfCreature('hero'),
          walking: btbDev.walking('hero'),
        });
      }
      return frames;
    },
    [words, watched],
  );
};
const settle = () => page.waitForTimeout(1500);

// 1. One clear door, and a hidden door that is only a wall.
await shot('1-start');
check((await door('oak-door'))?.state === 'closed', 'the oak door is drawn, shut');
check((await door('closet-panel')) === undefined, 'the hidden panel is not drawn');
check((await walls()).includes('2,3:s'), 'the hidden panel is a plain wall');
check(!(await walls()).includes('5,6:e'), 'no wall is drawn through the oak doorway');

const oak = await screenOf('oak-door');
await page.mouse.move(oak.x, oak.y);
await page.waitForTimeout(300);
check((await page.locator('.tooltip').innerText()).includes('Oak door'), 'pointing names it');
await shot('2-hover');
await clickObject('oak-door');
check((await chip('Oak door').getAttribute('aria-pressed')) === 'true', 'a click targets it');
await clickObject('oak-door');
check((await chip('Oak door').getAttribute('aria-pressed')) !== 'true', 'a second click lets go');

// Rotate the board; the door is still where the pointer finds it.
for (let i = 0; i < 3; i += 1) await page.keyboard.press('q');
await page.waitForTimeout(300);
await clickObject('oak-door');
check(
  (await chip('Oak door').getAttribute('aria-pressed')) === 'true',
  'a click targets it with the board rotated',
);
await shot('3-targeted-rotated');

const frames = await act('I open the door', 'oak-door');
const swung = frames.findIndex((f) => f.angle !== 0);
const stopped = frames.findLastIndex((f) => f.walking);
check(stopped >= 0, 'the miniature walks up to the door');
check(swung > stopped, 'the door swings only after the miniature has arrived');
check((await door('oak-door'))?.state === 'open', 'the oak door is open');
check(Math.abs(Math.abs(frames.at(-1).angle) - Math.PI / 2) < 0.01, 'the panel stands open');
await settle();
await shot('4-oak-open');

// 2. Two matching doors: the words alone pick neither; a click picks one.
await page.keyboard.press('Escape');
const hero = await page.evaluate(() => btbDev.screenOfCreature('hero'));
await page.mouse.click(hero.x, hero.y);
await clickCell(10, 5);
await page.waitForTimeout(2500);
await page.keyboard.press('Escape');
check((await door('store-door-west'))?.state === 'closed', 'the west store door is drawn, shut');
check((await door('store-door-east'))?.state === 'locked', 'the east store door is drawn, shut');
await act('I open the door');
await settle();
check(
  (await door('store-door-west'))?.state === 'closed' &&
    (await door('store-door-east'))?.state === 'locked',
  'an ambiguous "open the door" opens nothing',
);
await shot('5-two-doors-asked');
const asked = await status();
check(/which|Which/.test(asked), 'the Game Master asks which door');
// Answer by clicking: the matching doors share a name, so only the clicked door tells them apart.
await clickObject('store-door-west');
await page.locator('textarea').fill('this one');
await page.getByRole('button', { name: 'Answer' }).click();
await page.waitForTimeout(3500);
check((await door('store-door-west'))?.state === 'open', 'the clicked door opens');
check((await door('store-door-east'))?.state === 'locked', 'the other stays shut');
await shot('6-west-open');

// 3. A door behind fallen rubble: refused, nothing opens.
check((await door('far-door'))?.state === 'closed', 'the far door is drawn beyond the rubble');
// Reset board frames every revealed room again, at the current rotation.
await page.getByRole('button', { name: 'Reset board' }).click();
await page.waitForTimeout(500);
await shot('7a-reset-board');
await clickObject('far-door');
check(
  (await chip('Far door').getAttribute('aria-pressed')) === 'true',
  'a click targets the far door',
);
const before = await page.evaluate(() => btbDev.screenOfCreature('hero'));
await act('I open the door', 'far-door');
await settle();
const after = await page.evaluate(() => btbDev.screenOfCreature('hero'));
check((await door('far-door'))?.state === 'closed', 'the blocked door stays shut');
check(Math.hypot(after.x - before.x, after.y - before.y) < 1, 'nobody walks through the rubble');
check(
  !(await page.getByRole('button', { name: 'Answer' }).isVisible()),
  'the blocked door is refused, not asked about',
);
await shot('7-blocked');

// 4. The hidden door: found by searching the hall, then drawn as a door.
await page.keyboard.press('Escape');
const back = await page.evaluate(() => btbDev.screenOfCreature('hero'));
await page.mouse.click(back.x, back.y);
await clickCell(2, 4);
await page.waitForTimeout(3500);
await page.keyboard.press('Escape');
await act('I inspect the scuff marks by the north wall');
await settle();
const found = await door('closet-panel');
check(found?.state === 'closed', 'once found, the hidden panel is drawn as a shut door');
check(!(await walls()).includes('2,3:s'), 'and no wall is drawn through it');
await shot('8-hidden-found');

await browser.close();
console.info(JSON.stringify({ failures: failures.length }));
if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
