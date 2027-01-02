/**
 * One browser page, only on a hosted Actions runner. Exercise static-client mechanics
 * in a disposable context. No server session, narration assertions or GM evaluation.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.ANTHROPIC_API_KEY, '');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const official = 'https://vonduzenstudios-create.github.io/Beyond-The-Board/';
const pages =
  process.env.GITHUB_EVENT_NAME === 'push' && process.env.GITHUB_REF === 'refs/heads/main';
const dist = new URL('../dist/', import.meta.url);
const entry = (html) => html.match(/src=["'](?:\.\/)?(assets\/index-[\w-]+\.js)["']/)?.[1];
const expected = entry(await readFile(new URL('index.html', dist), 'utf8'));
assert.ok(expected, 'Missing built entry script');

async function waitForRelease() {
  // Pages deploys in its own workflow. A previous release must never certify this build.
  const end = Date.now() + 240_000;
  while (Date.now() < end) {
    try {
      const response = await fetch(official, {
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok && entry(await response.text()) === expected) return;
    } catch (error) {
      console.warn('Waiting for Pages:', error.message);
    }
    await delay(8_000);
  }
  throw new Error('Pages did not serve ' + expected);
}

async function exercise(browser, base) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The only network requests allowed are reads inside the exact site being checked.
  await page.route('**/*', (route) => {
    const url = route.request().url();
    return (url.startsWith(base) && route.request().method() === 'GET') || /^(blob|data):/.test(url)
      ? route.continue()
      : route.abort();
  });
  await page.routeWebSocket('**/*', (socket) => socket.close());
  // Deliver only synthetic browser callbacks. Never ask for a microphone
  // or use the browser's network recognition service on a hosted runner.
  await page.addInitScript(() => {
    class TestRecognition {
      start() {
        globalThis.testDictation = {
          aborted: false,
          phrase: (transcript) => this.onresult({ results: [[{ transcript }]] }),
        };
        this.request = globalThis.testDictation;
      }
      abort() {
        this.request.aborted = true;
        this.onend();
      }
    }
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition'])
      Object.defineProperty(globalThis, key, { configurable: true, value: TestRecognition });
    // Inspect the brief welcome as soon as it appears, even on a slow
    // graphics runner. Check the controls only, never the spoken words.
    const welcome = new globalThis.MutationObserver(() => {
      const panel = globalThis.document.querySelector('.subtitles');
      if (!panel) return;
      welcome.disconnect();
      const text = panel.querySelector('[role="status"][aria-live="polite"]');
      const close = panel.querySelector('button[aria-label="Dismiss"]');
      globalThis.captionControls = !!(
        text &&
        close &&
        text.tabIndex === 0 &&
        panel.hasAttribute('data-scroll-panel') &&
        !text.contains(close) &&
        globalThis.getComputedStyle(text).overflowY === 'auto' &&
        globalThis.getComputedStyle(panel).overflowY !== 'auto'
      );
    });
    welcome.observe(globalThis.document, { childList: true, subtree: true });
  });
  const button = (name) => page.getByRole('button', { name }).first();
  async function startAs(name, play) {
    const main = page.waitForResponse(new URL(expected, base).href);
    const response = await page.goto(base, { waitUntil: 'domcontentloaded' });
    assert.ok(response?.ok(), 'Game index unavailable');
    const js = await main;
    assert.ok(
      js.ok() && (await js.body()).equals(await readFile(new URL(expected, dist))),
      'The browser loaded a different client',
    );
    await button(/Enter the hall/i).click({ timeout: 90_000 });
    await page.keyboard.press('Escape');
    await page.getByRole('option', { name: name }).first().click({ timeout: 90_000 });
    await button(play).click({ timeout: 90_000 });
    await button(/^Play with Aldric/i).click();
    await page.locator('.play').waitFor({ timeout: 100_000 });
    assert.equal(await page.evaluate(() => globalThis.captionControls), true);
    const skip = page.locator('.subtitles__close');
    if (await skip.isVisible()) await skip.click();
  }
  await startAs(/Nora Flintmantle/, /^Play as Nora/i);
  const summary = page
    .locator('.play__drawer > summary')
    .filter({ hasText: 'Character sheet' })
    .first();
  await summary.click();
  const senses = page
    .locator('.play__drawer .sheet__vitals > div')
    .filter({ has: page.getByText('Darkvision', { exact: true }) })
    .first();
  await senses.waitFor({ state: 'visible' });
  assert.equal((await senses.locator('dd').innerText()).trim(), '120 ft');
  const features = page
    .locator('.play__drawer .sheet__section')
    .filter({ has: page.getByText('Features and traits', { exact: true }) })
    .first();
  await features.locator('summary').click();
  const active = features
    .locator('li')
    .filter({ has: page.getByText(/^(Weapon Mastery|Spellcasting)$/) })
    .first();
  await active.waitFor({ state: 'visible' });
  assert.equal((await active.locator('.sheet__status').innerText()).trim(), 'In play');
  const resilience = features
    .locator('li')
    .filter({ has: page.getByText('Dwarven Resilience', { exact: true }) });
  await resilience.waitFor({ state: 'visible' });
  assert.equal((await resilience.locator('.sheet__status').innerText()).trim(), 'In play');
  assert.match(
    await resilience.innerText(),
    /Resistance to Poison damage\. Advantage on saves to avoid or end the Poisoned condition/,
  );
  const savage = features
    .locator('li')
    .filter({ has: page.getByText('Savage Attacker', { exact: true }) });
  await savage.waitFor({ state: 'visible' });
  assert.equal((await savage.locator('.sheet__status').innerText()).trim(), 'In play');
  assert.match(await savage.innerText(), /keep the higher set/);
  await features.locator('summary').click();
  const attacks = page
    .locator('.play__drawer .sheet__section')
    .filter({ has: page.getByText('Attacks', { exact: true }) })
    .first();
  await attacks.locator('summary').click();
  const sword = attacks
    .locator('li')
    .filter({ has: page.getByText('Greatsword', { exact: true }) })
    .first();
  await sword.waitFor({ state: 'visible' });
  assert.match(await sword.innerText(), /Choose Graze in Spellbook/);
  const javelin = attacks
    .locator('li')
    .filter({ has: page.getByText('Javelin', { exact: true }) })
    .first();
  assert.match(await javelin.innerText(), /Choose Slow in Spellbook/);
  await attacks.locator('summary').click();
  const equipment = page
    .locator('.play__drawer .sheet__section')
    .filter({ has: page.getByText('Equipment', { exact: true }) })
    .first();
  await equipment.locator(':scope > summary').click();
  const kit = equipment.locator('li').filter({ hasText: 'Healer’s Kit' });
  await kit.waitFor({ state: 'visible' });
  assert.match(await kit.innerText(), /10 kit uses remaining/);
  const pack = equipment.locator('details.pack-contents').first();
  await pack.locator('summary').click();
  await pack.getByText('Torch × 10', { exact: true }).waitFor({ state: 'visible' });
  await pack.getByText('Rations × 10', { exact: true }).waitFor({ state: 'visible' });
  await equipment.locator(':scope > summary').click();
  const tracker = page.locator('.play__drawer .tracker').first();
  const hp = tracker.locator('.tracker__value').first();
  const original = (await hp.innerText()).trim();
  const match = original.match(/^(\d+)\s*\/\s*(\d+)$/);
  assert.ok(match && Number(match[1]) > 2, 'Expected a healthy starting character');
  const [current, maximum] = match.slice(1).map(Number);
  const value = tracker.getByLabel('New temporary HP balance');
  await value.fill('5');
  await tracker.getByRole('button', { name: 'Set temp HP', exact: true }).click();
  await tracker.getByRole('button', { name: 'Replace', exact: true }).waitFor();
  assert.equal((await hp.innerText()).trim(), original);
  const amount = tracker.getByLabel('Hit Points amount');
  await amount.fill('7');
  await tracker.getByRole('button', { name: 'Damage', exact: true }).click();
  await tracker.getByRole('button', { name: 'Set temp HP', exact: true }).waitFor();
  assert.equal((await hp.innerText()).trim(), current - 2 + ' / ' + maximum);
  await amount.fill('2');
  await tracker.getByRole('button', { name: 'Heal', exact: true }).click();
  await tracker.getByText(original, { exact: true }).first().waitFor();
  assert.equal((await hp.innerText()).trim(), original);
  await summary.click();
  const partyToggle = page.getByRole('button', { name: 'Party', exact: true }).first();
  await partyToggle.click();
  const member = page
    .getByRole('region', { name: 'Party on this map' })
    .getByRole('listitem')
    .filter({ hasText: 'Nora Flintmantle' })
    .first();
  await member.waitFor({ state: 'visible' });
  assert.match(await member.innerText(), /Your position/);
  assert.doesNotMatch(await member.innerText(), /Current turn|roll pending/);
  assert.equal(await member.getAttribute('aria-current'), null);
  assert.doesNotMatch(await member.innerText(), /Armor Class/);
  assert.equal(await member.getByRole('button', { name: /Pin direction/ }).count(), 0);
  assert.ok((await member.innerText()).includes(current + '/' + maximum + ' HP'));
  await partyToggle.click();
  await summary.click();
  await amount.fill('2');
  await tracker.getByRole('button', { name: 'Damage', exact: true }).click();
  await tracker
    .getByText(current - 2 + ' / ' + maximum, { exact: true })
    .first()
    .waitFor();
  await summary.click();
  const restToggle = page.getByRole('button', { name: 'Rest', exact: true }).first();
  await restToggle.click();
  const rest = page.getByRole('region', { name: 'Rest', exact: true });
  await rest.getByRole('button', { name: 'Begin Short Rest' }).click();
  const restDraft = page.locator('#play-text');
  const restSummary = page.locator('.play__intent summary');
  await rest.getByRole('button', { name: /Finish Short Rest/ }).waitFor();
  await restDraft.fill('I take a Long Rest.');
  assert.match(await restSummary.innerText(), /Finish or cancel your Short Rest first/);
  assert.ok(await page.locator('.play__send button[type="submit"]').isDisabled());
  await restDraft.fill('');
  await rest.getByRole('button', { name: /Finish Short Rest/ }).click();
  const ownHitDie = rest.getByPlaceholder('Virtual');
  const hitDie = rest.getByRole('button', { name: /Spend 1d10/ });
  const healing = rest.locator('#hit-die-10');
  await ownHitDie.waitFor();
  assert.equal(await healing.innerText(), 'Virtual roll · Restore 2 HP');
  for (const invalid of ['-', '1e', '11']) {
    await ownHitDie.fill(invalid);
    assert.equal(await ownHitDie.inputValue(), invalid);
    assert.ok(await hitDie.isDisabled());
    assert.match(await healing.innerText(), /Enter a whole number from 1 to 10/);
  }
  await ownHitDie.fill('7');
  assert.equal(await healing.innerText(), 'Own roll 7 · Restore 2 HP');
  await hitDie.click();
  await rest.getByText('No healing needed.', { exact: true }).waitFor();
  assert.match(await rest.innerText(), /2\/3 d10/);
  await rest.getByRole('button', { name: /Done with Hit Dice/ }).click();
  await rest.getByRole('button', { name: 'Begin Short Rest' }).waitFor();
  const begin = rest.getByRole('button', { name: 'Begin Long Rest' });
  await restToggle.click();
  await summary.click();
  await value.fill('5');
  await tracker.getByRole('button', { name: 'Set temp HP', exact: true }).click();
  await tracker.getByRole('button', { name: 'Replace', exact: true }).waitFor();
  await summary.click();
  await restToggle.click();
  const expiry = '5 temporary HP expire · Restore 1 Hit Die';
  await rest.getByText('On completion · ' + expiry, { exact: true }).waitFor();
  await begin.click();
  await rest.locator('summary').filter({ hasText: 'Weapon Mastery' }).click();
  const third = rest.getByRole('combobox', { name: 'Mastery weapon 3' });
  assert.equal(await third.inputValue(), 'javelin');
  const practiceNote = rest.locator('#practice-note-2');
  assert.match(await third.locator('option:checked').innerText(), /Carried/);
  assert.match(await practiceNote.innerText(), /Choose Slow/);
  await third.selectOption('greataxe');
  assert.equal(await third.locator('option:checked').innerText(), 'Greataxe · cleave');
  assert.match(
    await practiceNote.innerText(),
    /Missing from your equipment[.].*Before a direct attack, choose a second foe/,
  );
  await rest.getByRole('button', { name: 'Keep current training' }).click();
  assert.equal(await third.inputValue(), 'javelin');
  await third.selectOption('quarterstaff');
  assert.match(await practiceNote.innerText(), /Missing from your equipment[.].*Choose Topple/);
  await rest.getByRole('button', { name: 'Keep current training' }).click();
  assert.equal(await third.inputValue(), 'javelin');
  await third.selectOption('quarterstaff');
  await restDraft.fill('I finish my Long Rest.');
  assert.ok(
    (await restSummary.innerText()).includes(
      'Confirm 8 hours and recover · ' + expiry + ' · Finish in Rest to apply weapon changes.',
    ),
  );
  assert.ok(await page.locator('.play__send button[type="submit"]').isEnabled());
  await restDraft.fill('');
  await rest.getByRole('button', { name: 'Finish Long Rest' }).click();
  await begin.waitFor();
  assert.match(await rest.innerText(), /3\/3 d10/);
  assert.doesNotMatch(await rest.innerText(), /On completion/);
  await restToggle.click();
  await summary.click();
  await tracker.getByRole('button', { name: 'Set temp HP', exact: true }).waitFor();
  await attacks.locator('summary').click();
  await javelin.waitFor({ state: 'visible' });
  assert.doesNotMatch(await javelin.innerText(), /Slow/);
  assert.match(await sword.innerText(), /Choose Graze in Spellbook/);
  await attacks.locator('summary').click();
  await summary.click();
  const help = page.getByRole('button', { name: 'Help', exact: true }).first();
  const perfToggle = page.getByRole('button', { name: 'Perf', exact: true }).first();
  const perf = page.locator('aside.perf');
  const drawLimit = perf.locator('dt:text-is("Draw limit") + dd');
  await perfToggle.click();
  await drawLimit.filter({ hasText: /^Display rate$/ }).waitFor();
  const gpuSample = perf.locator('dt:text-is("GPU sample") + dd');
  assert.equal(await perf.locator('dt:text-is("Dice bodies") + dd').innerText(), '0');
  assert.equal(await perf.locator('dt:text-is("Dice prep") + dd').innerText(), 'Idle');
  const gpuStates = new Set();
  // Compare the installed pack to same-page decoded GLB response
  // sizes. No extra request, paths or scene-specific information.
  const models = await page.evaluate(() => {
    const entries = globalThis.performance
      .getEntriesByType('resource')
      .filter((entry) => new globalThis.URL(entry.name).pathname.endsWith('.glb'));
    return {
      count: entries.length,
      bytes: entries.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    };
  });
  assert.equal(models.count, 3);
  assert.ok(models.bytes > 0);
  const modelSize =
    models.bytes >= 1048576
      ? (models.bytes / 1048576).toFixed(2) + ' MiB'
      : models.bytes >= 1024
        ? (models.bytes / 1024).toFixed(1) + ' KiB'
        : models.bytes + ' B';
  const modelReading = models.count + ' · ' + modelSize;
  async function checkDraw() {
    assert.equal(await perf.locator('dt:text-is("World models") + dd').innerText(), modelReading);
    const reading = await gpuSample.innerText();
    assert.match(reading, /^(Unavailable|Pending|\d+\.\d{2} ms)$/);
    gpuStates.add(reading.endsWith(' ms') ? 'available' : reading);
    for (const name of ['Draw calls', 'Triangles']) {
      const value = await perf.locator('dt:text-is("' + name + '") + dd').innerText();
      assert.match(value, /^[1-9][\d,.\s]*$/, 'Expected a populated scene for ' + name);
    }
  }
  await checkDraw();
  await help.click();
  await page
    .getByText('Click Throw on glass or drag the cup', { exact: false })
    .waitFor({ state: 'visible' });
  const controls = page.getByRole('complementary', { name: 'Controls', exact: true });
  assert.equal(await controls.getAttribute('data-scroll-panel'), '');
  await controls.getByText('A miss still spends these effects.', { exact: false }).waitFor();
  await controls
    .getByText('The board previews only the first 12 squares.', { exact: false })
    .waitFor();
  const jumps = controls.getByRole('navigation', { name: 'Jump to controls' });
  const closeHelp = controls.getByRole('button', { name: 'Close', exact: true });
  const topOfHelp = await closeHelp.boundingBox();
  assert.ok(topOfHelp);
  for (const label of ['Shortcuts', 'Walking', 'Dice', 'Display']) {
    const button = jumps.getByRole('button', { name: label, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
    const heading = controls.getByRole('heading', { name: label, exact: true });
    assert.ok(await heading.evaluate((el) => el === el.ownerDocument.activeElement));
    const box = await heading.boundingBox();
    assert.ok(
      box &&
        box.y > topOfHelp.y + topOfHelp.height &&
        box.y + box.height < page.viewportSize().height,
    );
    assert.equal((await closeHelp.boundingBox()).y, topOfHelp.y);
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Desktop frame limit');
  await controls
    .getByText('The glass holds up to eight dice', { exact: false })
    .waitFor({ state: 'visible' });
  const watch = page.getByRole('checkbox', { name: 'Watch public dice on glass' });
  assert.equal(await watch.isChecked(), false);
  assert.match(
    await page.locator('#watch-rolls-info').innerText(),
    /Hit Dice, Medicine and death saves they request/,
  );
  await watch.check();
  assert.ok(await watch.isChecked());
  await page.getByText('G · One combat step', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText('G · Move past a creature', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText(/G · Walk past appears/).waitFor({ state: 'visible' });
  const fps = page.getByRole('combobox', { name: 'Desktop frame limit' });
  assert.equal(await fps.inputValue(), '0');
  for (const rate of ['60', '30']) {
    await fps.selectOption(rate);
    assert.equal(await fps.inputValue(), rate);
    await drawLimit.filter({ hasText: new RegExp('^' + rate + ' FPS$') }).waitFor();
    await checkDraw();
  }
  const tableHeight = controls.getByRole('combobox', { name: 'Table height' });
  assert.equal(await tableHeight.inputValue(), '0');
  await tableHeight.selectOption('-1');
  assert.equal(await tableHeight.inputValue(), '-1');
  const reading = controls.getByRole('combobox', { name: 'Reading size' });
  assert.equal(await reading.inputValue(), '100');
  const fontSize = (locator) =>
    locator.evaluate((el) =>
      parseFloat(el.ownerDocument.defaultView.getComputedStyle(el).fontSize),
    );
  const logList = page.locator('.play__log');
  const normalText = await fontSize(logList),
    normalControl = await fontSize(closeHelp);
  for (const size of [125, 150, 100]) {
    await reading.selectOption(String(size));
    assert.ok(Math.abs((await fontSize(logList)) - (normalText * size) / 100) < 0.05);
    assert.equal(await fontSize(closeHelp), normalControl);
    assert.ok(await logList.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  const background = controls.getByRole('checkbox', { name: 'Limit background drawing to 15 FPS' });
  assert.equal(await background.isChecked(), false);
  await background.check();
  assert.equal(await fps.inputValue(), '30');
  await background.uncheck();
  assert.equal(await fps.inputValue(), '30');
  const resolution = page.getByRole('combobox', { name: 'Desktop 3D resolution' });
  assert.equal(await resolution.inputValue(), '100');
  const canvas = page.locator('canvas#scene');
  const viewport = await canvas.boundingBox();
  assert.ok(viewport && viewport.width > 0 && viewport.height > 0);
  const width = Number(await canvas.getAttribute('width'));
  const height = Number(await canvas.getAttribute('height'));
  assert.ok(width > 0 && height > 0);
  const pixels = perf.locator('dt:text-is("3D pixels") + dd');
  const objects = perf.locator('dt:text-is("Scene objects") + dd');
  await objects.filter({ hasText: /^[1-9]\d*$/ }).waitFor();
  const checkCanvas = async (percent) => {
    const w = Math.floor(width * (percent / 100)),
      h = Math.floor(height * (percent / 100));
    await page
      .locator('canvas#scene[width="' + w + '"][height="' + h + '"]')
      .waitFor({ state: 'visible' });
    assert.deepEqual(await canvas.boundingBox(), viewport);
    return { w, h };
  };
  // Leave a non-default choice in this disposable context. Each later
  // opening must recover it through the game's own preference handling.
  for (const percent of [75, 50, 100, 50]) {
    await resolution.selectOption(String(percent));
    assert.equal(await resolution.inputValue(), String(percent));
    const { w, h } = await checkCanvas(percent);
    await pixels.filter({ hasText: new RegExp('^' + w + ' × ' + h + '$') }).waitFor();
    await checkDraw();
  }
  const pace = page.getByRole('combobox', { name: 'First-person walking speed' });
  assert.equal(await pace.inputValue(), '100');
  const turning = page.getByRole('combobox', { name: 'First-person arrow keys' });
  assert.equal(await turning.inputValue(), 'smooth');
  const mouseMode = page.getByRole('combobox', { name: 'First-person mouse', exact: true });
  assert.equal(await mouseMode.inputValue(), 'continuous');
  await mouseMode.selectOption('drag');
  const fov = page.getByRole('combobox', { name: 'First-person field of view' });
  assert.equal(await fov.inputValue(), '71');
  const eyeHeight = page.getByRole('combobox', { name: 'First-person eye level' });
  assert.equal(await eyeHeight.inputValue(), 'scene');
  await eyeHeight.selectOption('character');
  await fov.selectOption('60');
  assert.equal(await fov.inputValue(), '60');
  await fov.selectOption('85');
  await turning.selectOption('snap');
  const sensitivity = page.getByRole('combobox', { name: 'First-person look sensitivity' });
  const invert = page.getByRole('checkbox', { name: 'Invert vertical look' });
  assert.equal(await sensitivity.inputValue(), '100');
  assert.equal(await invert.isChecked(), false);
  await sensitivity.selectOption('75');
  await invert.check();
  await pace.selectOption('50');
  await jumps.getByRole('button', { name: 'Shortcuts' }).click();
  await closeHelp.click();
  assert.ok(await help.evaluate((el) => el === el.ownerDocument.activeElement));
  await pace.waitFor({ state: 'hidden' });
  await checkDraw();
  await perfToggle.click();
  await perf.waitFor({ state: 'detached' });
  await help.click();
  assert.equal(await pace.inputValue(), '50');
  assert.equal(await tableHeight.inputValue(), '-1');
  await tableHeight.selectOption('1');
  await closeHelp.click();
  await tableHeight.waitFor({ state: 'hidden' });
  await help.click();
  assert.equal(await tableHeight.inputValue(), '1');
  await tableHeight.selectOption('0');
  assert.equal(await tableHeight.inputValue(), '0');
  assert.equal(await fps.inputValue(), '30');
  assert.equal(await turning.inputValue(), 'snap');
  assert.equal(await mouseMode.inputValue(), 'drag');
  assert.equal(await fov.inputValue(), '85');
  assert.equal(await eyeHeight.inputValue(), 'character');
  assert.equal(await sensitivity.inputValue(), '75');
  assert.equal(await invert.isChecked(), true);
  await sensitivity.selectOption('100');
  await invert.uncheck();
  assert.equal(await watch.isChecked(), true);
  await watch.uncheck();
  await pace.selectOption('75');
  await help.click();
  await pace.waitFor({ state: 'hidden' });
  await page.keyboard.press('f');
  const walking = page.locator('.walk-hint');
  await walking.waitFor({ state: 'visible' });
  await checkCanvas(50);
  assert.match(await walking.innerText(), /WASD to walk/);
  assert.match(await walking.innerText(), /Drag to look/);
  assert.ok(await walking.evaluate((el) => el.ownerDocument.pointerLockElement === null));
  await page.locator('.walk-sight').waitFor({ state: 'visible' });
  const directions = [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest',
  ];
  const bearing = (await walking.innerText()).match(/^Facing ([a-z]+) · /);
  assert.ok(bearing, 'Expected a map bearing in first person');
  await page.keyboard.down('ArrowRight');
  try {
    await walking.filter({ hasNotText: bearing[0] }).waitFor({ state: 'visible', timeout: 60000 });

    const start = directions.indexOf(bearing[1]);
    assert.ok(start >= 0);
    assert.ok(
      (await walking.innerText()).startsWith('Facing ' + directions[(start + 1) % 8] + ' · '),
    );
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  const bagPage = page
    .locator('.adventure-page')
    .getByRole('heading', { name: 'In your possession', exact: true });
  const gearPage = page
    .locator('.adventure-page')
    .getByRole('heading', { name: 'Equipment', exact: true });
  await page.keyboard.press('b');
  await bagPage.waitFor();
  const inventoryPanel = page.getByRole('group', { name: 'Inventory panel', exact: true });
  await inventoryPanel.locator('details.pack-contents summary').first().click();
  assert.ok(await inventoryPanel.evaluate((el) => el.scrollHeight > el.clientHeight));
  await inventoryPanel.focus();
  const inventoryNode = await inventoryPanel.elementHandle();
  await page.keyboard.press('Home');
  await page.waitForFunction((el) => el.scrollTop === 0, inventoryNode);
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction((el) => el.scrollTop > 0, inventoryNode);
  await page.keyboard.press('k');
  await gearPage.waitFor();
  await bagPage.waitFor({ state: 'hidden' });
  await page.keyboard.press('k');
  await gearPage.waitFor({ state: 'hidden' });
  const places = page.getByRole('heading', { name: 'Known places', exact: true });
  const reviews = page.getByRole('group', { name: 'Journal view' });
  await page.keyboard.press('m');
  await places.waitFor({ state: 'visible' });
  await page.keyboard.press('j');
  await reviews.waitFor({ state: 'visible' });
  await places.waitFor({ state: 'hidden' });
  const journalPanel = page.getByRole('group', { name: 'Journal panel', exact: true });
  assert.equal(await journalPanel.evaluate((el) => el === el.ownerDocument.activeElement), true);
  const panelBearing = (await walking.innerText()).split(' · ')[0];
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  assert.equal(
    await reviews
      .getByRole('button', { name: 'Discoveries', exact: true })
      .evaluate((el) => el === el.ownerDocument.activeElement),
    true,
  );
  await page.keyboard.press('ArrowRight');
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => resolve())),
      ),
  );
  assert.equal((await walking.innerText()).split(' · ')[0], panelBearing);
  await page.keyboard.press('j');
  await reviews.waitFor({ state: 'hidden' });
  assert.equal(
    await page
      .locator('.adventure-nav [aria-keyshortcuts="J"]')
      .evaluate((el) => el === el.ownerDocument.activeElement),
    true,
  );
  await walking.waitFor({ state: 'visible' });
  const nearby = page.getByRole('region', { name: 'Known surroundings' });
  await page.keyboard.press('i');
  await nearby.waitFor({ state: 'visible' });
  const hatch = nearby
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: /cellar hatch · closed/i }) });
  const turnHint = / · (Ahead|Behind|To your)/;
  const walkingHatch = await hatch.locator('.nearby__bearing').innerText();
  const directionIndex = walkingHatch.search(turnHint);
  assert.ok(directionIndex > 0);
  const hatchBearing = walkingHatch.slice(0, directionIndex);
  assert.match(hatchBearing, /\d+ ft (north|south|east|west)/);
  await hatch.locator('summary').click();
  await hatch.locator('p').waitFor({ state: 'visible' });
  await hatch.getByRole('button', { name: /^Pin direction to / }).click();
  const pin = page.getByRole('group', { name: 'Pinned direction' });
  await page.keyboard.press('i');
  await nearby.waitFor({ state: 'hidden' });
  assert.ok((await pin.innerText()).includes(walkingHatch.trim()));
  const relative = pin.locator('span').filter({ hasText: turnHint });
  const pinnedText = await relative.innerText();
  const previous = pinnedText.match(/ · ([A-Za-z ]+)$/);
  assert.ok(previous);
  await page.keyboard.press('ArrowRight');
  await relative
    .filter({ hasNotText: new RegExp(' · ' + previous[1] + '$') })
    .waitFor({ state: 'visible' });
  assert.notEqual(await relative.innerText(), pinnedText);
  const facePin = pin.getByRole('button', { name: 'P · Face pin' });
  const waypoint = hatchBearing.match(/\d+ ft ([a-z]+)/);
  assert.ok(waypoint);
  const onBearing = walking.filter({ hasText: 'Facing ' + waypoint[1] + ' · ' });
  await facePin.waitFor({ state: 'visible' });
  await page.keyboard.press('p');
  await onBearing.waitFor({ state: 'visible' });
  await relative.filter({ hasText: / · Ahead$/ }).waitFor({ state: 'visible' });
  await page.keyboard.press('ArrowLeft');
  await onBearing.waitFor({ state: 'hidden' });
  await facePin.click();
  await onBearing.waitFor({ state: 'visible' });
  assert.ok((await pin.innerText()).includes(hatchBearing.trim()));
  await page.keyboard.press('i');
  await hatch
    .locator('.nearby__bearing')
    .filter({ hasText: / · Ahead$/ })
    .waitFor();
  await page.keyboard.press('i');
  await nearby.waitFor({ state: 'hidden' });
  await page.keyboard.press('f');
  await relative.waitFor({ state: 'hidden' });
  await walking.waitFor({ state: 'hidden' });
  await page.locator('.walk-sight').waitFor({ state: 'hidden' });
  const inspect = page.getByRole('button', { name: 'Nearby', exact: true });
  await inspect.click();
  await hatch.locator('summary').waitFor({ state: 'visible' });
  assert.equal(await hatch.locator('.nearby__bearing').innerText(), hatchBearing);
  assert.ok((await pin.innerText()).includes(hatchBearing.trim()));
  assert.doesNotMatch(await pin.innerText(), turnHint);
  assert.equal(await facePin.count(), 0);
  await pin.getByRole('button', { name: 'Clear direction' }).click();
  await pin.waitFor({ state: 'hidden' });
  await inspect.click();
  await nearby.waitFor({ state: 'hidden' });
  // Check the ordinary hatch and Travel controls in this same disposable
  // context. No chat assertions, internal state, server or second page.
  const doors = page.locator('.play__doors');
  const travel = page.getByRole('button', { name: 'Travel', exact: true }).first();
  const terrain = page.locator('.adventure-page .travel__terrain');
  const location = page.locator('.hud__location').first();
  const upstairs = (await location.innerText()).trim();
  assert.ok(upstairs);
  await travel.click();
  await page.getByRole('heading', { name: 'Known places' }).waitFor();
  assert.equal(await terrain.count(), 0);
  await travel.click();
  await doors.getByRole('button', { name: /^Open cellar hatch$/i }).click();
  await doors.getByRole('button', { name: /^Close cellar hatch$/i }).waitFor();
  await doors.getByRole('button', { name: /^Descend stairs$/i }).click();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor({ timeout: 90000 });
  assert.notEqual((await location.innerText()).trim(), upstairs);
  await checkCanvas(50);
  await travel.click();
  const here = page.locator('.adventure-row').filter({ hasText: 'You are here' });
  await here.locator('.travel__terrain').waitFor();
  const groundMark = here.locator('.travel__terrain');
  const mapGround = (await groundMark.innerText()).trim();
  assert.match(
    mapGround,
    /^2 difficult squares · \+5 ft each in combat · Nearest · \d+ ft [a-z]+$/,
  );
  await travel.click();
  // Return by stepping on the tread. Use only the bearing shown on screen
  // and the snap-turn setting selected earlier. No session or camera hooks.
  await page.keyboard.press('f');
  const approach = walking.filter({ hasText: 'Stairs · step south' });
  const faceStairs = async () => {
    await approach.waitFor({ state: 'visible' });
    const facing = (await approach.innerText()).match(/^Facing ([a-z]+) · /);
    assert.ok(facing, 'Expected a bearing at the cellar landing');
    const from = directions.indexOf(facing[1]);
    assert.ok(from >= 0);
    const turns = (directions.indexOf('south') - from + directions.length) % directions.length;
    for (let i = 0; i < turns; i++) await page.keyboard.press('ArrowRight');
    await approach.filter({ hasText: /^Facing south · / }).waitFor({ state: 'visible' });
    await approach.filter({ hasText: 'G · Take stairs' }).waitFor();
  };
  await faceStairs();
  await page.keyboard.press('m');
  await groundMark.waitFor();
  const walkingGround = (await groundMark.innerText()).trim();
  assert.ok(walkingGround.startsWith(mapGround));
  assert.match(walkingGround, turnHint);
  await page.keyboard.press('m');
  await page.keyboard.down('w');
  try {
    await doors.getByRole('button', { name: /^Descend stairs$/i }).waitFor({ timeout: 90000 });
  } finally {
    await page.keyboard.up('w');
  }
  await walking.filter({ hasNotText: 'Stairs · step south' }).waitFor({ state: 'visible' });
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  assert.equal((await location.innerText()).trim(), upstairs);
  await travel.click();
  await page.getByRole('heading', { name: 'Known places' }).waitFor();
  assert.equal(await terrain.count(), 0);
  await travel.click();
  const pause = page.getByRole('button', { name: 'Pause game', exact: true });
  const entryField = page.locator('#play-text');
  const dictate = page.getByRole('button', { name: 'Dictate', exact: true });
  const listening = page.getByRole('button', { name: 'Stop listening', exact: true });
  const say = (phrase) => page.evaluate((line) => globalThis.testDictation.phrase(line), phrase);
  await entryField.fill('I wait');
  await dictate.click();
  await listening.waitFor();
  await say('a moment');
  await dictate.waitFor();
  await say('repeated result');
  assert.equal(await entryField.inputValue(), 'I wait a moment');
  await dictate.click();
  await listening.waitFor();
  await entryField.fill('My edited draft');
  await dictate.waitFor();
  assert.equal(await page.evaluate(() => globalThis.testDictation.aborted), true);
  await say('old words');
  assert.equal(await entryField.inputValue(), 'My edited draft');
  await dictate.click();
  await listening.waitFor();
  await pause.click();
  const paused = page.getByRole('status').filter({ hasText: 'Game paused' });
  await paused.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => globalThis.testDictation.aborted), true);
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Resume game', exact: true }).click();
  await paused.waitFor({ state: 'hidden' });
  await pause.waitFor({ state: 'visible' });
  await dictate.waitFor();
  await say('after resume');
  assert.equal(await entryField.inputValue(), 'My edited draft');
  await entryField.fill('');
  assert.equal((await location.innerText()).trim(), upstairs);
  const partyObjectives = await page
    .locator('.play__goals:not(.play__offers) > p.play__objective')
    .count();
  assert.ok(partyObjectives > 0);
  const journal = page.getByRole('button', { name: 'Journal', exact: true }).first();
  await journal.click();
  await page.getByRole('button', { name: 'Dice history', exact: true }).click();
  const types = page.getByRole('combobox', { name: 'Roll type', exact: true });
  await types.selectOption('Healing');
  const spentDie = page
    .getByRole('region', { name: 'Recent shared dice' })
    .locator('.event-review__entries > li')
    .filter({ hasText: 'Healing · Manual' });
  const recoveryLine = await spentDie.locator('p').innerText();
  assert.match(recoveryLine, /spends 1d10 · 7 \(own die\) · Constitution \+2 · restores 2 HP/);
  assert.doesNotMatch(recoveryLine, /healing roll/);
  const recoverySearch = page.getByRole('searchbox', { name: 'Search dice history' });
  for (const term of [
    'roll total 8',
    '9',
    'roll total 9',
    'd10 7',
    'kept 7',
    'Constitution +2',
    'modifier total +2',
  ]) {
    await recoverySearch.fill(term);
    if (term === 'roll total 8') await spentDie.waitFor({ state: 'hidden' });
    else await spentDie.waitFor();
  }
  assert.equal(await spentDie.locator('details[open]').count(), 0);
  await spentDie.getByText('Roll details', { exact: true }).click();
  assert.deepEqual(await spentDie.locator('dd').allInnerTexts(), [
    'd10 · 7',
    '7',
    'Constitution +2',
    '+2',
    '9',
  ]);
  await types.selectOption('Damage');
  assert.equal(await types.inputValue(), 'Damage');
  async function clearJournal(section, label, field) {
    const clear = section.getByRole('button', { name: label, exact: true });
    await clear.focus();
    await page.keyboard.press('Enter');
    await clear.waitFor({ state: 'detached' });
    assert.equal(await field.inputValue(), '');
    assert.ok(await field.evaluate((el) => el === el.ownerDocument.activeElement));
  }
  await clearJournal(page, 'Clear filters', recoverySearch);
  assert.equal(await types.inputValue(), 'all');
  await page.getByRole('button', { name: 'Combat log', exact: true }).click();
  const fights = page.getByRole('region', { name: 'Recent shared combat' });
  await fights.getByRole('searchbox', { name: 'Search combat log' }).waitFor();
  const combatType = fights.getByRole('combobox', { name: 'Combat entry type' });
  await combatType.selectOption('attack');
  assert.equal(await combatType.inputValue(), 'attack');
  await clearJournal(fights, 'Clear filters', fights.getByRole('searchbox'));
  assert.equal(await combatType.inputValue(), 'all');
  await page.getByRole('button', { name: 'Conversation history', exact: true }).click();
  const conversation = page.getByRole('region', { name: 'Shared conversations' });
  const phrase = conversation.getByRole('searchbox', { name: 'Search conversation history' });
  await phrase.fill('unmatched phrase');
  await clearJournal(conversation, 'Clear search', phrase);
  assert.equal(await phrase.inputValue(), '');
  await page.getByRole('button', { name: 'Only you', exact: true }).click();
  const personal = page.getByRole('region', { name: 'Personal journal' });
  const personalSearch = personal.getByRole('searchbox', { name: 'Search personal journal' });
  await personalSearch.fill('unmatched phrase');
  await personal.getByText('No matching entries.', { exact: true }).waitFor();
  await clearJournal(personal, 'Clear search', personalSearch);
  assert.equal(await personalSearch.inputValue(), '');
  await page.getByRole('button', { name: 'Discoveries', exact: true }).click();
  const discoveries = page.getByRole('searchbox', { name: 'Search journal' });
  await discoveries.fill('unmatched phrase');
  await clearJournal(page, 'Clear search', discoveries);
  await journal.click();

  // Cross again using the precise step. Verify arrival using the other
  // side's controls and location rather than a movement acknowledgement.
  await doors.getByRole('button', { name: /^Descend stairs$/i }).click();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor({ timeout: 90000 });
  await page.keyboard.press('f');
  await faceStairs();
  // Step west off the landing, then east again. The next stair bearing
  // comes from the character's confirmed position, independent of facing.
  const explorationStep = async (turns, bearing) => {
    for (let i = 0; i < turns; i++) await page.keyboard.press('ArrowRight');
    const offer = walking.filter({ hasText: 'G · Step ' + bearing });
    await offer.waitFor({ state: 'visible' });
    assert.doesNotMatch(await offer.innerText(), /\d+ ft/);
    await page.keyboard.press('g');
  };
  await explorationStep(2, 'west');
  await walking.filter({ hasText: 'G · Step west', hasNotText: 'Stairs · step south ·' }).waitFor();
  await explorationStep(4, 'east');
  await approach.filter({ hasText: 'Stairs · step south ·' }).waitFor();
  await approach.filter({ hasText: 'H · Face stairs' }).waitFor();
  await page.keyboard.press('h');
  await approach
    .filter({ hasText: /^Facing south · / })
    .filter({ hasText: 'G · Take stairs', hasNotText: 'H · Face stairs' })
    .waitFor();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor();
  await page.keyboard.press('g');
  await doors.getByRole('button', { name: /^Descend stairs$/i }).waitFor({ timeout: 90000 });
  await walking.filter({ hasNotText: 'Stairs · step south' }).waitFor({ state: 'visible' });
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  assert.equal((await location.innerText()).trim(), upstairs);

  // The round trip above verifies the notice. Check the actual step prices
  // in the same disposable game, using the visible controls and no GM text.
  await doors.getByRole('button', { name: /^Descend stairs$/i }).click();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: /^Start a fight/ }).click();
  const roll = page.locator('.roll');
  // Cancel the gesture without committing initiative. This runs only in
  // the one hosted browser and preserves the deterministic manual route.
  const throwButton = roll.getByRole('button', { name: 'Throw on glass', exact: true });
  await throwButton.scrollIntoViewIfNeeded();
  await throwButton.hover();
  const cup = roll.locator('.roll__cup');
  await page.mouse.down();
  try {
    await page.mouse.move(1, 1, { steps: 3 });
    await cup.waitFor({ state: 'visible' });
    const edge = await cup.boundingBox();
    assert.ok(
      edge && edge.x >= 0 && edge.y >= 0 && edge.x < 32 && edge.y < 32,
      'Expected a visible cup near the corner',
    );
    assert.equal(
      await cup.evaluate((node) => {
        const screen = node.ownerDocument.defaultView;
        return new screen.DOMMatrixReadOnly(screen.getComputedStyle(node).transform).b;
      }),
      0,
    );
    await page.keyboard.press('Escape');
    await cup.waitFor({ state: 'hidden' });
  } finally {
    await page.mouse.up();
  }
  await throwButton.waitFor({ state: 'visible' });
  // The landing depends on the direction the character is facing. The
  // instant roll must stay available either way. Do not roll by switching.
  await throwButton.focus();
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'visible' });
  const floorOption = roll.getByRole('button', { name: 'Throw on floor', exact: true });
  const floorHint = roll.locator('.roll__landing');
  await throwButton.waitFor({ state: 'hidden' });
  const surfaceText = await floorOption.or(floorHint).first().innerText();
  const floorOffered = surfaceText === 'Throw on floor';
  if (!floorOffered)
    assert.equal(surfaceText, 'Face clear floor to throw here, or press F to return to the table.');
  assert.ok(await roll.locator('.roll__button').isEnabled());
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  await throwButton.waitFor();
  assert.equal(await floorHint.count(), 0);
  const nextMethod = roll.getByRole('combobox', { name: 'Start new rolls with', exact: true });
  const manualMethod = roll.getByRole('radio', { name: 'Enter my own dice', exact: true });
  assert.equal(await nextMethod.inputValue(), 'virtual');
  await nextMethod.selectOption('manual');
  assert.equal(await nextMethod.inputValue(), 'manual');
  assert.ok(await throwButton.isVisible());
  assert.equal(await manualMethod.getAttribute('aria-checked'), 'false');
  await partyToggle.click();
  await member.getByText('Initiative roll pending', { exact: true }).waitFor();
  assert.equal(await member.getAttribute('aria-current'), null);
  await partyToggle.click();
  async function manualTwenty(switchMethod = false) {
    await roll.getByRole('radio', { name: 'Enter my own dice' }).click();
    const d20s = roll.locator('input[type="number"][max="20"]');
    await d20s.first().waitFor();
    const count = await d20s.count();
    assert.ok(count === 1 || count === 2);
    if (switchMethod) {
      await d20s.first().fill('12');
      await roll.getByRole('radio', { name: 'Roll for me' }).click();
      await roll.getByRole('radio', { name: 'Enter my own dice' }).click();
      assert.equal(await d20s.first().inputValue(), '12');
    }
    for (let i = 0; i < count; i++) await d20s.nth(i).fill('20');
    await roll.getByRole('button', { name: 'Confirm dice' }).click();
  }
  async function startTurn(switchMethod = false) {
    await manualTwenty(switchMethod);
    await allowance.waitFor();
  }
  const allowance = page.locator('.combat--active .combat__status strong').first();
  await startTurn(true);
  const initial = (await allowance.innerText()).match(/^(\d+) ft left$/);
  assert.ok(initial, 'Expected movement on the player turn');
  const startFeet = Number(initial[1]);
  assert.ok(startFeet >= 15);
  const activeHealth = page
    .locator('.combat__row--party[aria-current="true"] .combat__health')
    .first();
  const combatArmor = (await activeHealth.innerText()).match(/AC (\d+)/);
  assert.ok(combatArmor, 'Expected initiative to show Armor Class');
  assert.equal(await partyToggle.getAttribute('aria-keyshortcuts'), 'L');
  await page.keyboard.press('l');
  assert.equal(await partyToggle.getAttribute('aria-expanded'), 'true');
  await member.waitFor({ state: 'visible' });
  assert.ok((await member.innerText()).includes('Armor Class ' + combatArmor[1]));
  assert.equal(await member.getAttribute('aria-current'), 'true');
  assert.match(await member.innerText(), /Current turn/);
  assert.doesNotMatch(await member.innerText(), /roll pending/);
  await partyToggle.click();
  assert.equal((await allowance.innerText()).trim(), startFeet + ' ft left');
  await page.keyboard.press('f');
  await walking.filter({ hasText: startFeet + ' ft left' }).waitFor();
  assert.match(await walking.innerText(), /Finish combat before changing maps\./);
  const weaponBook = page.getByRole('region', { name: 'Weapon attacks' });
  await page.keyboard.press('o');
  await weaponBook.waitFor();
  await page.keyboard.press('l');
  await member.waitFor({ state: 'visible' });
  await weaponBook.waitFor({ state: 'hidden' });
  await page.keyboard.press('l');
  await member.waitFor({ state: 'hidden' });
  assert.equal((await allowance.innerText()).trim(), startFeet + ' ft left');
  const combatFacing = (await walking.innerText()).match(/^Facing ([a-z]+) · /);
  assert.ok(combatFacing);
  const combatFrom = directions.indexOf(combatFacing[1]);
  assert.ok(combatFrom >= 0);
  const west = (directions.indexOf('west') - combatFrom + directions.length) % directions.length;
  for (let i = 0; i < west; i++) await page.keyboard.press('ArrowRight');
  let left = startFeet;
  for (const cost of [5, 10]) {
    const quote = walking.filter({ hasText: 'G · Step west · ' + cost + ' ft' });
    await quote.waitFor({ state: 'visible' });
    assert.ok(
      (await quote.innerText()).includes(cost + ' ft · ' + (left - cost) + ' ft left after moving'),
    );
    if (cost === 10) {
      assert.match(await quote.innerText(), /Difficult ground .*10 ft to enter/);
      assert.equal((await quote.innerText()).split('+5 ft difficult ground').length, 2);
    } else assert.doesNotMatch(await quote.innerText(), /\+\d+ ft difficult ground/);
    assert.doesNotMatch(await quote.innerText(), /\+\d+ ft crawling or dragging/);
    await page.keyboard.press('g');
    left -= cost;
    await walking.filter({ hasText: new RegExp('^Facing west · ' + left + ' ft left') }).waitFor();
  }
  const faceFoe = page
    .locator('.combat__row--foes .combat__conditions button[aria-label^="Face "]')
    .first();
  await faceFoe.waitFor();
  const heading = (await faceFoe.innerText()).match(/^Face ([a-z]+) · /)?.[1];
  assert.ok(heading && directions.includes(heading));
  if (heading === 'west') {
    await page.keyboard.press('ArrowRight');
    await walking.filter({ hasNotText: /^Facing west · / }).waitFor();
  }
  await faceFoe.click();
  await walking
    .filter({ hasText: new RegExp('^Facing ' + heading + ' · ' + left + ' ft left') })
    .waitFor();
  assert.match(await faceFoe.innerText(), / · Ahead$/);
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  assert.equal((await allowance.innerText()).trim(), startFeet - 15 + ' ft left');
  await journal.click();
  await page.getByRole('button', { name: 'Dice history', exact: true }).click();
  const sharedDice = page.getByRole('region', { name: 'Recent shared dice' });
  await types.selectOption('Initiative');
  const diceSearch = sharedDice.getByRole('searchbox', { name: 'Search dice history' });
  await diceSearch.fill('d20');
  const manual = sharedDice
    .locator('.event-review__entries > li')
    .filter({ hasText: 'Initiative · Manual' })
    .first();
  const detail = manual.locator('details');
  await detail.getByText('Roll details', { exact: true }).click();
  await detail.getByText('Rolled', { exact: true }).waitFor();
  assert.doesNotMatch(await detail.innerText(), /Set [AB]/);
  assert.match(await detail.innerText(), /d20 · 20/);
  assert.equal(await detail.locator('dd').nth(1).innerText(), '20');
  const recorded = (await manual.locator('p').innerText()).match(/= (\d+)/);
  assert.ok(recorded, 'Expected an initiative total in the shared summary');
  assert.equal(await detail.locator('dd').last().innerText(), recorded[1]);
  await sharedDice.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('button', { name: 'Quests', exact: true }).click();
  const quests = page.getByRole('region', { name: 'Quest journal' });
  const questRows = quests.getByRole('list', { name: 'Party objectives' }).getByRole('listitem');
  assert.equal(await questRows.count(), partyObjectives);
  const status = quests.getByRole('combobox', { name: 'Objective status' });
  await status.selectOption('optional');
  const search = quests.getByRole('searchbox', { name: 'Search quest journal' });
  await search.fill('no-matching-entry-503');
  await quests.getByText('No matching quest entries.', { exact: true }).waitFor();
  await clearJournal(quests, 'Clear filters', search);
  assert.equal(await status.inputValue(), 'all');
  assert.equal(await search.inputValue(), '');
  assert.equal(await questRows.count(), partyObjectives);
  assert.equal((await allowance.innerText()).trim(), startFeet - 15 + ' ft left');
  await journal.click();
  // Correct a restraint after spending 15 ft. Removing it must not
  // refund those squares, end the turn, or consume an action.
  const rules = page.locator('.combat__footer');
  const rulesToggle = rules.getByText('Combat rules & host controls', { exact: true });
  await rulesToggle.click();
  await rules.getByText('Correct a condition', { exact: true }).click();
  const conditionTarget = rules.getByRole('combobox', { name: 'Condition target' });
  const nora = await conditionTarget
    .locator('option')
    .filter({ hasText: /^Nora/ })
    .first()
    .getAttribute('value');
  assert.ok(nora);
  await conditionTarget.selectOption(nora);
  await rules.getByRole('button', { name: 'Apply restrained', exact: true }).click();
  await allowance.filter({ hasText: /^0 ft left$/ }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Dash', exact: true }).isDisabled(), true);
  await rules.getByRole('button', { name: 'Remove restrained', exact: true }).click();
  await allowance.filter({ hasText: new RegExp('^' + left + ' ft left$') }).waitFor();
  await rulesToggle.click();
  // Nora can drop after moving and stand for half Speed, independent
  // of the 5 ft and 10 ft step charges already checked on this turn.
  const dropProne = page.getByRole('button', { name: 'Drop Prone', exact: true });
  await dropProne.click();
  const standLabel = 'Stand up · 15 ft · ' + (left - 15) + ' ft left';
  const stand = page.getByRole('button', { name: standLabel, exact: true });
  await stand.waitFor();
  const crawlPrice = 'Crawling · 10 ft per ordinary square';
  const proneAttacks = page.locator('.combat--active .combat__status').filter({
    hasText: 'You are Prone (Disadvantage)',
  });
  await proneAttacks.waitFor();
  await page.locator('.combat--active .combat__status').filter({ hasText: crawlPrice }).waitFor();
  const dashLabel = 'Dash · +30 ft · ' + (left + 30) + ' ft available';
  await page.getByRole('button', { name: dashLabel, exact: true }).waitFor();
  await page.keyboard.press('f');
  await walking.filter({ hasText: crawlPrice }).waitFor();
  assert.match(await walking.innerText(), /Difficult ground .*15 ft to enter/);
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  assert.equal((await allowance.innerText()).trim(), startFeet - 15 + ' ft left');
  const declaration = page.locator('#play-text');
  const actionSummary = page.locator('.play__intent summary');
  const submitAction = page.locator('.play__send button[type="submit"]');
  await declaration.fill('I use my Dash action.');
  assert.equal(await actionSummary.textContent(), 'Action · ' + dashLabel);
  assert.ok(await submitAction.isEnabled());
  const fullSize = page.viewportSize();
  assert.ok(fullSize);
  try {
    await page.setViewportSize({ ...fullSize, width: 780 });
    const row = page.locator('.play .combat__turn .combat__buttons');
    assert.deepEqual(await row.getByRole('button').allTextContents(), [dashLabel, 'End turn']);
    assert.ok(
      await row.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const panel = el.closest('.play').getBoundingClientRect();
        return (
          el.clientWidth > 0 &&
          el.scrollWidth <= el.clientWidth + 1 &&
          bounds.left >= panel.left - 1 &&
          bounds.right <= panel.right + 1 &&
          Array.from(el.querySelectorAll('button')).every((button) => {
            const rect = button.getBoundingClientRect();
            return (
              rect.left >= bounds.left - 1 &&
              rect.right <= bounds.right + 1 &&
              button.scrollWidth <= button.clientWidth + 1
            );
          })
        );
      }),
      'Movement actions should fit the narrow combat panel',
    );
  } finally {
    await page.setViewportSize(fullSize);
  }
  await declaration.fill('I stand up.');
  assert.equal(await actionSummary.textContent(), 'Action · ' + standLabel);
  assert.ok(await submitAction.isEnabled());
  assert.equal((await allowance.innerText()).trim(), left + ' ft left');
  await declaration.fill('');
  await stand.click();
  await dropProne.waitFor();
  await proneAttacks.waitFor({ state: 'detached' });
  assert.equal((await allowance.innerText()).trim(), startFeet - 30 + ' ft left');
  assert.equal(startFeet, 30);
  await page.keyboard.press('f');
  await walking
    .filter({ hasText: 'An ordinary step needs 5 ft · 0 ft left · Dash · +30 ft' })
    .waitFor();
  assert.doesNotMatch(await walking.innerText(), /G · (Step|Move)|Bonus Dash/);
  await page.keyboard.press('f');
  await walking.waitFor({ state: 'hidden' });
  assert.equal((await allowance.innerText()).trim(), '0 ft left');
  // Only click a visible floor quote. Camera framing can vary with the viewport.
  let floorQuote;
  for (const y of [0.5, 0.43, 0.57, 0.36, 0.64, 0.29, 0.71]) {
    for (const x of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65]) {
      const point = { x: Math.round(fullSize.width * x), y: Math.round(fullSize.height * y) };
      if (
        !(await canvas.evaluate(
          (node, p) => node.ownerDocument.elementFromPoint(p.x, p.y) === node,
          point,
        ))
      )
        continue;
      await page.mouse.move(point.x, point.y);
      const [tip] = await page.locator('.tooltip').allTextContents();
      floorQuote = tip?.match(
        /\b\d+ squares? · \d+ ft to move .+0 ft available · \d+ ft short · Dash · \+30 ft.*$/,
      )?.[0];
      if (floorQuote) break;
    }
    if (floorQuote) break;
  }
  assert.ok(floorQuote, 'Expected a visible combat floor price after standing');
  await page.mouse.down();
  await page.mouse.up();
  await page.locator('.notices').getByText(floorQuote, { exact: true }).waitFor();
  assert.equal((await allowance.innerText()).trim(), '0 ft left');
  assert.ok(await page.getByRole('button', { name: 'Dodge', exact: true }).isEnabled());
  // Match the actual Fighter's health without counting temporary HP.
  await declaration.fill('I use Steady Aim.');
  assert.match(await actionSummary.innerText(), /Steady Aim unavailable/);
  assert.ok(await submitAction.isDisabled());
  assert.equal(await page.getByRole('button', { name: 'Steady Aim', exact: true }).count(), 0);
  const noraHP = /(\d+)\/(\d+) HP/.exec(await activeHealth.innerText());
  assert.ok(noraHP);
  const missing = Number(noraHP[2]) - Number(noraHP[1]);
  const wind = page.getByRole('button', { name: /^Second Wind · \d+ left · Bonus Action/ });
  const windLabel = await wind.textContent();
  assert.ok(
    windLabel.endsWith(
      missing ? '1d10 + Fighter level · Missing ' + missing + ' HP' : 'Full HP · No healing',
    ),
  );
  await declaration.fill('I use Second Wind.');
  assert.equal(await actionSummary.textContent(), 'Action · ' + windLabel);
  assert.equal(await wind.isDisabled(), missing === 0);
  assert.equal(await submitAction.isDisabled(), missing === 0);
  await declaration.fill('Action Surge');
  assert.match(await actionSummary.innerText(), /Spend your action before Action Surge/);
  assert.ok(await submitAction.isDisabled());
  await declaration.fill('');
  const dodge = page.getByRole('button', { name: 'Dodge', exact: true });
  const disengage = page.getByRole('button', { name: 'Disengage', exact: true });
  await declaration.fill('I Disengage.');
  assert.equal(
    (await actionSummary.textContent()).trim(),
    'Action · ' + (await disengage.getAttribute('title')),
  );
  assert.match(await actionSummary.innerText(), /no Opportunity Attacks this turn · 0 ft left/);
  await declaration.fill('I Dodge.');
  assert.equal(
    (await actionSummary.textContent()).trim(),
    'Action · ' + (await dodge.getAttribute('title')),
  );
  assert.match(
    await actionSummary.innerText(),
    /Attackers you can see have Disadvantage · Advantage on Dexterity saves/,
  );
  assert.ok(await submitAction.isEnabled());
  await declaration.fill('');
  await dodge.click();
  const surge = page.getByRole('button', {
    name: 'Action Surge · 1 left · One extra action except Magic',
    exact: true,
  });
  await surge.waitFor();
  await declaration.fill('I use Action Surge.');
  assert.equal(await actionSummary.textContent(), 'Action · ' + (await surge.textContent()));
  await actionSummary.click();
  await page.getByRole('button', { name: 'Go there', exact: true }).click();
  assert.equal(await actionSummary.textContent(), 'Action · Move');
  const restore = page.getByRole('button', {
    name: 'Restore suggested action and targets',
    exact: true,
  });
  await restore.focus();
  await page.keyboard.press('Enter');
  await restore.waitFor({ state: 'detached' });
  assert.ok(await declaration.evaluate((el) => el === el.ownerDocument.activeElement));
  assert.equal(await declaration.inputValue(), 'I use Action Surge.');
  assert.equal(await actionSummary.textContent(), 'Action · ' + (await surge.textContent()));
  await actionSummary.click();
  await declaration.focus();
  await declaration.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(await declaration.inputValue(), 'I use Action Surge.');
  assert.ok(await surge.isVisible());
  await submitAction.click();
  await page
    .locator('.combat--active .combat__status')
    .filter({ hasText: 'Action ready' })
    .waitFor();
  await declaration.fill('Action Surge');
  assert.match(await actionSummary.innerText(), /Action Surge already used this turn/);
  assert.ok(await submitAction.isDisabled());
  await declaration.fill('I Dodge.');
  assert.equal(
    (await actionSummary.textContent()).trim(),
    'Action · ' + (await dodge.getAttribute('title')),
  );
  assert.match(await actionSummary.innerText(), /Already dodging. No extra benefit/);
  assert.ok(await submitAction.isEnabled());
  await declaration.fill('');
  // Read earlier entries while rolling. Only inspect scrolling and focus.
  await logList.focus();
  const listNode = await logList.elementHandle();
  assert.ok(listNode);
  assert.ok(await logList.evaluate((el) => el.scrollHeight > el.clientHeight));
  await page.keyboard.press('Home');
  const latest = page.getByRole('button', { name: 'Jump to latest', exact: true });
  await latest.waitFor();
  await page.waitForFunction((el) => el.scrollTop === 0, listNode);
  // A manual critical hit doubles each set. One matching face must not
  // make both sets look kept in the shared Journal.
  await page.keyboard.press('o');
  await weaponBook
    .getByRole('checkbox', { name: 'Use Savage Attacker with Shortbow', exact: true })
    .check();
  await weaponBook
    .locator('button[aria-label^="Shortbow attack against "]:enabled')
    .first()
    .click();
  await manualTwenty();
  await roll
    .getByRole('heading', { name: /Shortbow · Savage Attacker damage.*Critical Hit/ })
    .waitFor();
  await roll.getByRole('radio', { name: 'Enter my own dice' }).click();
  const firstB = roll.getByLabel('Set B, die 1, a d6', { exact: true });
  await firstB.fill('7');
  assert.equal(await firstB.getAttribute('aria-invalid'), 'true');
  assert.equal(
    await firstB.evaluate(
      (el) => el.ownerDocument.getElementById(el.getAttribute('aria-describedby'))?.textContent,
    ),
    'Set B, die 1, a d6 · Enter a whole number from 1 to 6.',
  );
  assert.ok(await roll.getByRole('button', { name: 'Confirm dice' }).isDisabled());
  for (const [set, one, two] of [
    ['A', 5, 1],
    ['B', 5, 4],
  ]) {
    await roll.getByLabel('Set ' + set + ', die 1, a d6', { exact: true }).fill(String(one));
    await roll.getByLabel('Set ' + set + ', die 2, a d6', { exact: true }).fill(String(two));
  }
  assert.equal(await firstB.getAttribute('aria-invalid'), null);
  assert.equal(await firstB.getAttribute('aria-describedby'), null);
  await roll.getByRole('button', { name: 'Confirm dice' }).click();
  await roll.waitFor({ state: 'hidden' });
  assert.equal(await logList.evaluate((el) => el.scrollTop), 0);
  await logList.focus();
  await page.keyboard.press('Tab');
  assert.equal(await latest.evaluate((el) => el === el.ownerDocument.activeElement), true);
  await page.keyboard.press('Enter');
  await latest.waitFor({ state: 'hidden' });
  assert.equal(await logList.evaluate((el) => el === el.ownerDocument.activeElement), true);
  await page.waitForFunction(
    (el) => el.scrollHeight - el.clientHeight - el.scrollTop < 2,
    listNode,
  );
  await journal.click();
  await page.getByRole('button', { name: 'Dice history', exact: true }).click();
  await types.selectOption('Damage');
  const damageRow = sharedDice
    .locator('.event-review__entries > li')
    .filter({ hasText: 'Savage Attacker' })
    .first();
  await damageRow.getByText('Roll details', { exact: true }).click();
  assert.deepEqual((await damageRow.locator('dl > *').allTextContents()).slice(0, 6), [
    'Set A',
    'd6 · 5, d6 · 1',
    'Set B · kept',
    'd6 · 5, d6 · 4',
    'Kept',
    '5, 4',
  ]);
  await journal.click();
  // Reuse the same hosted page. Navigation starts a fresh static game, so
  // only visible controls are needed to verify the Cleric's spell choices.
  await help.click();
  await tableHeight.selectOption('-1');
  await closeHelp.click();
  await startAs(/Ava Marsh/, /^Play as Ava/i);
  await checkCanvas(50);
  await help.click();
  assert.equal(await resolution.inputValue(), '50');
  assert.equal(await tableHeight.inputValue(), '-1');
  await tableHeight.selectOption('0');
  await closeHelp.click();

  const prayerToggle = page
    .getByRole('region', { name: 'Adventure tools' })
    .getByRole('button', { name: 'Spells', exact: true });
  await prayerToggle.click();
  const extended = page.getByRole('region', { name: 'Extended casting' });
  await extended.locator('summary').filter({ hasText: 'Prayer of Healing' }).click();
  const selfPrayer = extended.getByRole('checkbox', { name: /Ava Marsh .*Full HP/ });
  const startPrayer = extended.getByRole('button', { name: 'Begin Prayer of Healing' });
  assert.equal(await startPrayer.isDisabled(), true);
  await selfPrayer.check();
  await extended.getByText('1 of 5 selected · Level 2', { exact: true }).waitFor();
  assert.equal(await startPrayer.isEnabled(), true);
  await selfPrayer.uncheck();
  assert.equal(await startPrayer.isDisabled(), true);
  await prayerToggle.click();

  await restToggle.click();
  await begin.click();
  await rest.locator('summary').filter({ hasText: 'Prepare spells' }).click();
  const prepare = async (number, id) => {
    const select = rest.getByRole('combobox', { name: 'Prepared spell ' + number, exact: true });
    await select.selectOption(id);
    assert.equal(await select.inputValue(), id);
  };
  await prepare(1, 'shield-of-faith');
  await prepare(2, 'protection-from-poison');
  await prepare(3, 'bane');
  await prepare(4, 'guiding-bolt');
  await rest.getByRole('button', { name: 'Finish Long Rest' }).click();
  await begin.waitFor();
  await restToggle.click();
  await doors.getByRole('button', { name: /^Open cellar hatch$/i }).click();
  await doors.getByRole('button', { name: /^Descend stairs$/i }).click();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: /^Start a fight/ }).click();
  assert.equal(await nextMethod.inputValue(), 'manual');
  assert.equal(await manualMethod.getAttribute('aria-checked'), 'true');
  await nextMethod.selectOption('virtual');
  assert.equal(await manualMethod.getAttribute('aria-checked'), 'true');
  await startTurn();
  const baseAC = (await activeHealth.innerText()).match(/AC (\d+)/);
  assert.ok(baseAC, 'Ava should have visible Armor Class on her turn');
  const armor = Number(baseAC[1]);
  const preserve = page.locator('.combat__preserve').filter({ hasText: 'Preserve Life · 15 HP' });
  await preserve.locator('summary').click();
  assert.match(await preserve.innerText(), /Magic action · Channel Divinity × 2/);
  assert.match(
    await preserve.innerText(),
    /No party member below half HP within 30 ft|Each ally can reach half their maximum HP/,
  );
  assert.equal(
    await preserve.getByRole('button', { name: /^Spend 1 use/, disabled: false }).count(),
    0,
  );
  await preserve.locator('summary').click();
  async function applyToFoes(hero, condition) {
    await rulesToggle.click();
    if (!(await conditionTarget.isVisible()))
      await rules.getByText('Correct a condition', { exact: true }).click();
    const foes = await conditionTarget
      .locator('option')
      .evaluateAll(
        (options, name) =>
          options.filter((o) => o.value && !o.textContent.startsWith(name)).map((o) => o.value),
        hero,
      );
    assert.ok(foes.length);
    for (const id of foes) {
      await conditionTarget.selectOption(id);
      await rules.getByRole('button', { name: 'Apply ' + condition, exact: true }).click();
      await rules.getByRole('button', { name: 'Remove ' + condition, exact: true }).waitFor();
    }
    await rulesToggle.click();
  }
  await applyToFoes('Ava', 'restrained');
  await page.keyboard.press('o');
  const spells = page.getByRole('region', { name: 'Combat spells' });
  const flame = spells.getByRole('button', { name: 'Sacred Flame', exact: true });
  const spellInfo = async (name) =>
    spells
      .getByRole('button', { name, exact: true })
      .locator('..')
      .locator('..')
      .locator(':scope > small')
      .first()
      .innerText();
  assert.match(await spellInfo('Sacred Flame'), /Dexterity save DC 13/);
  assert.doesNotMatch(await spellInfo('Cure Wounds'), /save DC/);
  await flame.click();
  const flameTarget = spells
    .getByRole('button', { name: /^Cast Sacred Flame on .*Restrained \(Dex save Disadvantage\)$/ })
    .first();
  await flameTarget.waitFor();
  assert.equal(await flameTarget.isEnabled(), true);
  assert.doesNotMatch(await flameTarget.innerText(), /Cover|critical|Advantage/);
  await flame.click();
  await spells.getByRole('button', { name: 'Protection from Poison', exact: true }).waitFor();
  const cure = spells.getByRole('button', { name: 'Cure Wounds', exact: true });
  await cure.click();
  // A manual 20 doesn't guarantee acting first. Check the preview against
  // Ava's actual health after any earlier enemy attacks, ignoring temp HP.
  const hpAtTurn = (await activeHealth.innerText()).match(/(\d+)\/(\d+) HP/);
  assert.ok(hpAtTurn, 'Expected current and maximum HP in initiative');
  const missingAtTurn = Number(hpAtTurn[2]) - Number(hpAtTurn[1]);
  assert.ok(missingAtTurn >= 0 && Number(hpAtTurn[1]) > 0);
  const cureTarget = spells.getByRole('button', { name: /^Cast Cure Wounds on Ava/ });
  await cureTarget.waitFor();
  const expectedHint = missingAtTurn
    ? ' · Missing ' + missingAtTurn + ' HP'
    : ' · Full HP · No healing';
  const cureName = await cureTarget.getAttribute('aria-label');
  assert.ok(
    cureName?.endsWith(expectedHint),
    'Healing preview ' + cureName + ' for ' + hpAtTurn[0],
  );
  assert.equal(await cureTarget.isEnabled(), true);
  await cure.click();
  const bane = spells.getByRole('button', { name: 'Bane', exact: true });
  await bane.click();
  const banePicks = spells.getByRole('group', { name: 'Bane targets' });
  const castBane = banePicks.getByRole('button', { name: 'Cast Bane', exact: true });
  assert.equal(await castBane.isDisabled(), true);
  const foe = banePicks.locator('button[aria-label^="Select Bane on "]:enabled').first();
  const recipient = (await foe.getAttribute('aria-label'))
    .replace('Select Bane on ', '')
    .replace(/ · \d+ ft.*$/, '');
  assert.match(recipient, / · \d+$/);
  await foe.click();
  const selectedBane = banePicks.locator('small[aria-live="polite"]');
  assert.ok((await selectedBane.innerText()).includes('Bane · Level 1 · ' + recipient));
  assert.match(await selectedBane.innerText(), /Charisma save DC 13/);
  assert.equal(await castBane.isEnabled(), true);
  await banePicks.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.ok(!(await selectedBane.innerText()).includes(recipient));
  assert.equal(await castBane.isDisabled(), true);
  await foe.click();
  const baneLevel = spells.getByRole('combobox', { name: 'Bane slot' });
  await baneLevel.selectOption('2');
  assert.equal(await castBane.isDisabled(), true);
  assert.ok(!(await selectedBane.innerText()).includes(recipient));
  await foe.click();
  assert.ok((await selectedBane.innerText()).includes('Bane · Level 2 · ' + recipient));
  await baneLevel.selectOption('1');
  assert.equal(await castBane.isDisabled(), true);
  await bane.click();
  // Check the offered Aid gain without using the slot or the action.
  const aid = spells.getByRole('button', { name: 'Aid', exact: true });
  await aid.click();
  const pickAid = spells.getByRole('button', {
    name: /^Select Aid on Ava .*\+5 current and maximum HP$/,
  });
  const castAid = spells.getByRole('button', { name: 'Cast Aid', exact: true });
  await pickAid.click();
  assert.equal(await castAid.isEnabled(), true);
  assert.equal(await pickAid.isDisabled(), true);
  await spells.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await castAid.isDisabled(), true);
  await aid.click();
  const wardDraft = 'I cast Protection from Evil and Good on myself';
  const checkWard = async () => {
    await declaration.fill(wardDraft);
    assert.match(await actionSummary.innerText(), /Magic Initiate · no slot · Consumes Holy Water/);
    assert.equal(await page.locator('.play__send button[type="submit"]').isEnabled(), true);
  };
  await checkWard();
  await declaration.fill(wardDraft + ' at level 2');
  assert.match(await actionSummary.innerText(), /Uses a spell slot · Consumes Holy Water/);
  await declaration.fill('');
  await spells.getByRole('button', { name: 'Shield of Faith', exact: true }).click();
  await spells.getByRole('button', { name: /^Cast Shield of Faith on Ava/ }).click();
  const statusLine = page.locator('.combat--active .combat__status');
  const concentrating = statusLine.filter({
    hasText: 'Concentrating on Shield of Faith · up to 100 rounds left',
  });
  await concentrating.waitFor();
  assert.match(await statusLine.innerText(), /Bonus spent/);
  assert.match(await statusLine.innerText(), /Action ready/);
  const checkArmor = async (expectedAC) => {
    assert.ok((await activeHealth.innerText()).includes('AC ' + expectedAC));
    const defense = 'Shield of Faith · +2 AC · ends by round 101';
    const initiative = page.locator('.combat__row--party[aria-current="true"]').first();
    assert.equal((await initiative.innerText()).includes(defense), expectedAC !== armor);
    await partyToggle.click();
    const ava = page
      .getByRole('region', { name: 'Party on this map' })
      .getByRole('listitem')
      .filter({ hasText: 'Ava Marsh' })
      .first();
    await ava.waitFor({ state: 'visible' });
    assert.ok((await ava.innerText()).includes('Armor Class ' + expectedAC));
    assert.match(await ava.innerText(), /Current turn/);
    assert.equal((await ava.innerText()).includes(defense), expectedAC !== armor);
    assert.equal(
      (await ava.innerText()).includes('Concentrating on Shield of Faith · up to 100 rounds left'),
      expectedAC !== armor,
    );
    await partyToggle.click();
  };
  await checkArmor(armor + 2);
  await declaration.fill('I drop concentration.');
  assert.match(
    await actionSummary.innerText(),
    /End Concentration · Shield of Faith · up to 100 rounds left · No action cost/,
  );
  assert.ok(await page.locator('.play__send button[type="submit"]').isEnabled());
  await checkWard();
  assert.match(await actionSummary.innerText(), /Replaces Shield of Faith/);
  await declaration.fill(wardDraft + ' at level 2');
  assert.match(await actionSummary.innerText(), /One spell slot per turn/);
  assert.equal(await page.locator('.play__send button[type="submit"]').isDisabled(), true);
  await declaration.fill('I cast Guidance on myself for Perception.');
  assert.match(
    await actionSummary.innerText(),
    /Guidance · Perception → Ava Marsh · \d+.*Replaces Shield of Faith · up to 100 rounds left/,
  );
  assert.equal(await page.locator('.play__send button[type="submit"]').isEnabled(), true);
  await page.getByRole('button', { name: 'End Concentration', exact: true }).click();
  await concentrating.waitFor({ state: 'hidden' });
  assert.match(await actionSummary.innerText(), /Guidance · Perception → Ava Marsh · \d+/);
  assert.doesNotMatch(await actionSummary.innerText(), /Replaces/);
  await declaration.fill('');
  await checkArmor(armor);
  await declaration.fill('I end concentration.');
  assert.match(await actionSummary.innerText(), /You are not concentrating/);
  assert.ok(await page.locator('.play__send button[type="submit"]').isDisabled());
  await declaration.fill('I release the grapple.');
  assert.match(await actionSummary.innerText(), /You are not grappling a creature/);
  assert.ok(await page.locator('.play__send button[type="submit"]').isDisabled());
  await declaration.fill('');
  // Keep the same encounter and use only player controls. Wait for a
  // fresh turn before casting and another before comparing attack dice.
  await applyToFoes('Ava', 'paralyzed');
  const nextAvaTurn = async (round) => {
    await page.getByRole('button', { name: 'End turn', exact: true }).click();
    await page
      .locator('.combat__round')
      .filter({ hasText: 'Round ' + round })
      .waitFor();
    await statusLine.filter({ hasText: 'Action ready' }).waitFor();
  };
  await nextAvaTurn(2);
  await declaration.fill('I cast Bless on myself');
  assert.match(await actionSummary.innerText(), /Bless · Level 1 → Ava Marsh/);
  await page.locator('.play__send button[type="submit"]').click();
  await statusLine.filter({ hasText: 'Concentrating on Bless' }).waitFor();
  await nextAvaTurn(3);
  const blessDie = 'Bless (+1d4 to attack)';
  assert.ok((await statusLine.innerText()).includes(blessDie));
  if (!(await spells.isVisible()))
    await page.getByRole('button', { name: 'Spellbook', exact: true }).first().click();
  await bane.click();
  const baneSlot = / · (\d+) · \d+ ft/.exec(await foe.getAttribute('aria-label'))?.[1];
  assert.ok(baneSlot);
  await declaration.fill('I cast Bane on slot ' + baneSlot);
  assert.match(await actionSummary.innerText(), /Charisma save DC 13 · Replaces Bless/);
  assert.doesNotMatch(await actionSummary.innerText(), /1d4 to (attack|save)/);
  await declaration.fill('');
  await bane.click();
  const bolt = spells.getByRole('button', { name: 'Guiding Bolt', exact: true });
  await bolt.click();
  const blessed = spells
    .getByRole('button', { name: /^Cast Guiding Bolt on .*Bless \(\+1d4 to attack\)/ })
    .first();
  await blessed.waitFor();
  const targetSlot = / · (\d+) · \d+ ft/.exec(await blessed.getAttribute('aria-label'))?.[1];
  assert.ok(targetSlot);
  await declaration.fill('I cast Guiding Bolt on slot ' + targetSlot);
  assert.ok((await actionSummary.innerText()).includes(blessDie));
  await page.getByRole('button', { name: 'End Concentration', exact: true }).click();
  await blessed.waitFor({ state: 'hidden' });
  await actionSummary.filter({ hasNotText: blessDie }).waitFor();
  assert.match(await actionSummary.innerText(), /Guiding Bolt · Level 1 →/);
  await declaration.fill('');
  assert.ok(!(await statusLine.innerText()).includes(blessDie));
  await declaration.fill('I cast Bane on slot ' + baneSlot);
  await actionSummary.filter({ hasText: 'Charisma save DC 13' }).waitFor();
  await page.locator('.play__send button[type="submit"]').click();
  // Compare the actual screen summary and kept face. Accept any
  // committed result, including negative totals and a low die on Hide.
  async function checkAutomaticD20(kind, label, pattern) {
    await journal.click();
    await page.getByRole('button', { name: 'Dice history', exact: true }).click();
    await types.selectOption(kind);
    const row = sharedDice.locator('.event-review__entries > li').filter({ hasText: label });
    await row.filter({ hasText: kind + ' · Automatic' }).waitFor();
    const summary = pattern.exec(await row.locator('p').innerText());
    assert.ok(summary);
    await row.getByText('Roll details', { exact: true }).click();
    const [rolled, kept, modifier, total] = await row.locator('dd').allInnerTexts();
    assert.ok(Number(kept) >= 1 && Number(kept) <= 20);
    assert.ok(rolled.split(', ').includes('d20 · ' + kept));
    assert.equal(Number(kept) + Number(modifier.replace('−', '-')), Number(total));
    assert.equal(total, summary[1]);
    return Number(modifier.replace('−', '-'));
  }
  await checkAutomaticD20('Saving throw', 'Charisma save', /Charisma save (-?\d+) vs DC 13/);
  await journal.click();
  await nextAvaTurn(4);
  const moreActions = page.locator('.combat__extras > summary').filter({ hasText: 'More actions' });
  const readyCounter = page.getByRole('button', { name: /^Ready .+ after I’m attacked$/ });
  if (!(await readyCounter.isVisible())) await moreActions.click();
  const readyName = /^Ready (.+) after I’m attacked$/.exec(
    (await readyCounter.innerText()).trim(),
  )?.[1];
  assert.ok(readyName);
  await declaration.fill('I ready my ' + readyName + ' when a foe attacks me');
  const readiedLabel = 'Ready · ' + readyName + ' · after a foe attacks you';
  assert.ok(
    (await actionSummary.innerText()).includes(
      readiedLabel + ' · Action now · Reaction when triggered',
    ),
  );
  await page.locator('.play__send button[type="submit"]').click();
  const activeRow = page.locator('.combat__row--party[aria-current="true"]').first();
  await activeRow.filter({ hasText: readiedLabel }).waitFor();
  await partyToggle.click();
  const readiedMember = page
    .getByRole('region', { name: 'Party on this map' })
    .getByRole('listitem')
    .filter({ hasText: 'Ava Marsh' })
    .first();
  await readiedMember.filter({ hasText: readiedLabel }).waitFor();
  await partyToggle.click();
  await page.getByRole('button', { name: 'Cancel Ready', exact: true }).click();
  await activeRow.filter({ hasNotText: readiedLabel }).waitFor();
  assert.match(await statusLine.innerText(), /Action spent/);
  await declaration.fill('I ready my ' + readyName);
  assert.match(await actionSummary.innerText(), /Action spent/);
  assert.ok(await page.locator('.play__send button[type="submit"]').isDisabled());
  await declaration.fill('');
  // Use only the public controls, including the host's condition editor.
  // Compare the same targets before spending an action or a spell slot.
  // A controllable voice list in this disposable page. Never invoke
  // a real device or a network voice, or inspect spoken content.
  await page.addInitScript(() => {
    const engine = new globalThis.EventTarget();
    engine.list = [];
    engine.used = [];
    engine.getVoices = () => engine.list;
    engine.cancel = () => {};
    engine.resume = () => {};
    engine.speak = (utterance) => {
      engine.used.push(utterance.voice?.voiceURI);
      globalThis.queueMicrotask(() => utterance.onend?.());
    };
    Object.defineProperty(globalThis, 'speechSynthesis', { value: engine, configurable: true });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      value: class {},
      configurable: true,
    });
  });
  await startAs(/Eli Vale/, /^Play as Eli/i);
  await checkCanvas(50);
  await restToggle.click();
  await begin.click();
  await rest.locator('summary').filter({ hasText: 'Prepare spells' }).click();
  await prepare(1, 'burning-hands');
  await rest.getByRole('button', { name: 'Finish Long Rest' }).click();
  await begin.waitFor();
  await restToggle.click();
  await doors.getByRole('button', { name: /^Open cellar hatch$/i }).click();
  await doors.getByRole('button', { name: /^Descend stairs$/i }).click();
  await doors.getByRole('button', { name: /^Climb back up$/i }).waitFor({ timeout: 90000 });
  await page.getByRole('button', { name: /^Start a fight/ }).click();
  assert.equal(await nextMethod.inputValue(), 'virtual');
  assert.equal(await manualMethod.getAttribute('aria-checked'), 'false');
  await startTurn();
  await applyToFoes('Eli', 'paralyzed');
  await page.getByRole('button', { name: 'Spellbook', exact: true }).first().click();
  const misty = spells.getByRole('button', { name: 'Misty Step', exact: true });
  await misty.click();
  const destination = spells.getByRole('combobox', { name: 'Misty Step destination' });
  const teleport = spells.getByRole('button', { name: 'Teleport', exact: true });
  assert.equal(await teleport.isDisabled(), true);
  const [square] = await destination.selectOption({ index: 1 });
  assert.match(square, /^-?\d+,-?\d+$/);
  assert.equal(await destination.inputValue(), square);
  const landing = await destination.locator('option:checked').innerText();
  assert.match(
    landing,
    /^-?\d+, -?\d+ · \d+ ft · (north|south|east|west|northeast|northwest|southeast|southwest)( · Difficult terrain)?$/,
  );
  await spells
    .getByText('Misty Step landing · ' + landing + ' · Level 2', { exact: true })
    .waitFor();
  assert.equal(await teleport.isEnabled(), true);
  assert.equal(await destination.inputValue(), square);
  await destination.selectOption('');
  assert.equal(await destination.inputValue(), '');
  assert.equal(await teleport.isDisabled(), true);
  await misty.click();
  const ray = spells.getByRole('button', { name: 'Scorching Ray', exact: true });
  await ray.click();
  const rays = spells.getByRole('group', { name: 'Scorching Ray targets' });
  await rays.getByRole('button', { name: 'Split rays', exact: true }).click();
  const rayTarget = rays.locator('button[aria-label^="Select Scorching Ray on "]:enabled').first();
  const castRays = rays.getByRole('button', { name: 'Cast Scorching Ray', exact: true });
  for (let i = 1; i <= 3; i++) {
    assert.equal(await castRays.isDisabled(), true);
    await rayTarget.click();
    assert.ok((await rays.innerText()).includes('Ray ' + i + ' → '));
  }
  const assigned = rays.locator('small[aria-live="polite"]');
  assert.equal((await assigned.innerText()).match(/Paralyzed target/g)?.length, 3);
  assert.equal(await castRays.isEnabled(), true);
  await rays.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.doesNotMatch(await assigned.innerText(), /Ray 3 →/);
  assert.equal(await castRays.isDisabled(), true);
  await ray.click();
  await spells.getByRole('button', { name: 'Burning Hands', exact: true }).click();
  const cone = spells.getByRole('group', { name: 'Burning Hands targets' });
  assert.match(await spellInfo('Burning Hands'), /Dexterity save DC 13/);
  assert.match(await spellInfo('Thunderwave'), /Constitution save DC 13/);
  const risk = cone.getByRole('button', { name: /Paralyzed · Automatic Dex save failure/ }).first();
  await risk.click();
  assert.doesNotMatch(await risk.innerText(), /Cover/);
  await cone.getByRole('button', { name: /^Cast Burning Hands / }).waitFor();
  const [direction, ...targets] = (await risk.innerText()).split(' · ');
  const coneTargets = targets.join(' · ');
  assert.match(coneTargets, / · \d+ · Paralyzed · Automatic Dex save failure/);
  await declaration.fill('I cast Burning Hands ' + direction + ' at level 2.');
  assert.match(await actionSummary.innerText(), /Dexterity save DC 13/);
  assert.ok(
    (await actionSummary.innerText()).includes(
      'Burning Hands ' + direction + ' · Level 2 → ' + coneTargets,
    ),
  );
  assert.equal(await page.locator('.play__send button[type="submit"]').isEnabled(), true);
  await declaration.fill('');
  await spells.getByRole('button', { name: 'Thunderwave', exact: true }).click();
  const cube = spells.getByRole('group', { name: 'Thunderwave targets' });
  await cube.waitFor();
  assert.doesNotMatch(await cube.innerText(), /Dex save/);
  const shieldOff = spells.getByRole('button', { name: 'Shield · Off', exact: true });
  await shieldOff.waitFor();
  const shieldInfo = await shieldOff.locator('..').locator('small').innerText();
  assert.match(shieldInfo, /lowest slot and Reaction when \+5 AC blocks a hit/);
  assert.match(shieldInfo, /Lowest slot now · Level 1/);
  await declaration.fill('Enable Shield');
  assert.ok((await actionSummary.innerText()).includes(shieldInfo));
  await declaration.fill('');
  await shieldOff.click();
  const automatic = spells.getByRole('button', { name: 'Shield · Automatic', exact: true });
  await automatic.waitFor();
  assert.equal(await automatic.getAttribute('aria-pressed'), 'true');
  await declaration.fill('I ready an attack.');
  assert.match(await actionSummary.innerText(), /Ready and automatic Shield share one Reaction/);
  assert.ok(await submitAction.isEnabled());
  await declaration.fill('Disable Shield');
  assert.match(await actionSummary.innerText(), /Disable automatic Shield/);
  await page.locator('.play__send button[type="submit"]').click();
  await shieldOff.waitFor();
  assert.equal(await shieldOff.getAttribute('aria-pressed'), 'false');
  assert.equal(await shieldOff.locator('..').locator('small').innerText(), shieldInfo);
  await declaration.fill('I ready an attack.');
  assert.match(await actionSummary.innerText(), /Ready · .+ · when a foe enters visible reach/);
  assert.doesNotMatch(await actionSummary.innerText(), /share one Reaction/);
  await declaration.fill('Enable Uncanny Dodge');
  assert.match(await actionSummary.innerText(), /Uncanny Dodge unavailable/);
  assert.ok(await submitAction.isDisabled());
  await declaration.fill('I punch the foe');
  const fists = page.locator('.combat__order button[aria-label*=" with Unarmed Strike"]');
  await fists.first().waitFor();
  assert.match(await page.locator('.combat--active .combat__status').innerText(), /Unarmed Strike/);
  const punches = page.getByRole('group', { name: 'Choose attack target' }).getByRole('button');
  const foeCount = await fists.count();
  assert.ok(foeCount > 0);
  if (foeCount === 1) {
    const submit = page.locator('.play__send button[type="submit"]');
    assert.equal(await fists.first().isDisabled(), await submit.isDisabled());
    assert.match(await actionSummary.innerText(), /Unarmed Strike/);
  } else assert.equal(await punches.count(), foeCount);
  for (let i = 0; i < (await punches.count()); i++) {
    const tracker = fists.nth(i);
    const option = punches.nth(i);
    const label = await tracker.getAttribute('aria-label');
    const slot = / in slot (\d+) with Unarmed Strike/.exec(label)?.[1];
    assert.ok(slot && (await option.innerText()).includes(' · ' + slot + ' · '));
    assert.equal(await tracker.isDisabled(), await option.isDisabled());
    if (await tracker.isDisabled()) {
      assert.equal(await tracker.getAttribute('title'), await option.getAttribute('title'));
      assert.ok((await option.innerText()).endsWith(await tracker.innerText()));
    }
  }
  await declaration.fill('');
  assert.equal(await fists.count(), 0);
  const voice = page.getByRole('complementary', { name: 'Voice', exact: true });
  assert.equal(await voice.getAttribute('data-scroll-panel'), '');
  await voice.locator('summary').click();
  const localOnly = voice.getByRole('checkbox', { name: 'Only voices stored on this device' });
  const previewVoice = voice.getByRole('button', { name: 'Preview', exact: true });
  const listVoices = (includeLocal) =>
    page.evaluate((include) => {
      const synth = globalThis.speechSynthesis;
      synth.list = [
        { name: 'Online test', voiceURI: 'online', lang: 'en-US', localService: false },
      ];
      if (include)
        synth.list.push({
          name: 'Stored test',
          voiceURI: 'stored',
          lang: 'en-US',
          localService: true,
        });
      synth.dispatchEvent(new globalThis.Event('voiceschanged'));
    }, includeLocal);
  assert.equal(await previewVoice.isDisabled(), true);
  await listVoices(false);
  const firstVoice = voice.getByRole('combobox').first();
  await firstVoice.waitFor();
  assert.match(await firstVoice.textContent(), /Online test/);
  await localOnly.check();
  await firstVoice.waitFor({ state: 'hidden' });
  assert.equal(await previewVoice.isDisabled(), true);
  assert.match(
    await voice.innerText(),
    /Preview needs an available English voice stored on this device/,
  );
  await listVoices(true);
  await firstVoice.waitFor();
  assert.match(await firstVoice.textContent(), /Stored test/);
  assert.doesNotMatch(await firstVoice.textContent(), /Online test/);
  await previewVoice.click();
  await page.waitForFunction(() => globalThis.speechSynthesis.used.at(-1) === 'stored');
  assert.equal(await voice.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
  await localOnly.uncheck();
  await firstVoice.locator('option[value="online"]').waitFor({ state: 'attached' });
  await voice.locator('summary').click();
  await applyToFoes('Eli', 'blinded');
  await page.locator('.combat__extras > summary').filter({ hasText: 'More actions' }).click();
  const hide = page.getByRole('button', { name: /^Hide behind cover/ });
  const preview = /Stealth DC 15 · (?:1d20|2d20 \(keep (?:highest|lowest) 1\)) ([+−]\d+)/.exec(
    await hide.textContent(),
  );
  assert.ok(preview);
  assert.match(await hide.textContent(), /Stay out of enemy sight/);
  const hideSummary = await hide.textContent();
  const actButton = page.locator('.play__send button[type="submit"]');
  await declaration.fill('I hide with Primal Knowledge.');
  assert.match(
    await actionSummary.innerText(),
    /Primal Knowledge requires the feature and an active Rage/,
  );
  assert.ok(await actButton.isDisabled());
  await declaration.fill('Bonus Hide');
  assert.match(await actionSummary.innerText(), /Bonus Hide requires Cunning Action/);
  assert.ok(await actButton.isDisabled());
  await declaration.fill('I escape the grapple with Athletics');
  assert.match(await actionSummary.innerText(), /No grapple to escape/);
  assert.ok(await actButton.isDisabled());
  await declaration.fill('I hide.');
  assert.equal((await actionSummary.textContent()).trim(), 'Action · ' + hideSummary.trim());
  assert.ok(await actButton.isEnabled());
  await actButton.click();
  await statusLine.filter({ hasText: 'Action spent' }).waitFor();
  await declaration.fill('I hide.');
  await actionSummary.filter({ hasText: 'Action spent.' }).waitFor();
  assert.ok(await actButton.isDisabled());
  await declaration.fill('');
  const hideModifier = await checkAutomaticD20(
    'Check',
    'tries to Hide',
    /Stealth (-?\d+) vs DC 15/,
  );
  assert.equal(hideModifier, Number(preview[1].replace('−', '-')));
  // Use a fresh character after the combat journeys so this roll cannot
  // affect their initiative. Accept any face, including a natural 20.
  await startAs(/Nora Flintmantle/, /^Play as Nora/i);
  await checkCanvas(50);
  await summary.click();
  assert.equal((await hp.innerText()).trim(), original);
  await amount.fill(String(current));
  await tracker.getByRole('button', { name: 'Damage', exact: true }).click();
  const firstAid = page.getByRole('region', { name: 'First aid' });
  const nextSave = firstAid.getByRole('button', { name: /Roll next death save/ });
  assert.equal((await nextSave.innerText()).trim(), 'Roll next death save · DC 10 · 1d20 +0');
  assert.match(
    await firstAid.innerText(),
    /Natural 1 counts as two failures\. Natural 20 restores 1 HP\./,
  );
  await nextSave.click();
  await journal.click();
  await page.getByRole('button', { name: 'Dice history', exact: true }).click();
  await types.selectOption('Death save');
  const death = sharedDice
    .locator('.event-review__entries > li')
    .filter({ hasText: 'Death save · Virtual' });
  const deathLine = (await death.locator('p').innerText()).match(
    /Death save · d20 (\d+) · (\d+) vs DC 10/,
  );
  assert.ok(deathLine);
  const face = Number(deathLine[1]);
  assert.ok(face >= 1 && face <= 20);
  assert.equal(deathLine[1], deathLine[2]);
  await death.getByText('Roll details', { exact: true }).click();
  assert.deepEqual(await death.locator('dd').allInnerTexts(), [
    'd20 · ' + face,
    String(face),
    '0',
    String(face),
  ]);
  assert.deepEqual(errors, []);
  console.info(
    'Desktop controls verified',
    pages ? 'Pages' : 'candidate',
    expected,
    'Idle dice body count and planning time,',
    'Desktop GPU sample ' + [...gpuStates].join('/') + ', scene calls and triangles,',
    'Prayer of Healing recipients and level,',
    'Table height after reentry,',
    'Inventory arrow scrolling and Journal keyboard focus and return,',
    'Party and combat Spellbook keyboard shortcuts,',
    'Active turn in Party,',
    'Ava’s Preserve Life pool, use count and eligibility message,',
    'Ava’s concentration timer in Party before and after releasing Shield of Faith,',
    'Invalid Set B die identified before Set A and corrected before submitting,',
    'Manual initiative dice and Savage Attacker critical hit with set B kept,',
    'Seated table height choices and default restoration,',
    'Pending initiative in first person with ' +
      (floorOffered ? 'floor throw available' : 'clear floor guidance') +
      ' and back to glass,',
    'Partial initiative entry survives a roll method switch on the same request,',
    'Dice preference persists across openings and changes only the next request,',
    'Dash and End turn fit the 780 px desktop,',
    'Dash and Stand button and typed balances, actual movement after standing,',
    'Help explains when Steady Aim, Sap and Guiding Bolt are spent,',
    'Help explains limited Opportunity Attack previews on long routes,',
    'First-person Dash option after spending the last movement to stand,',
    'Mouse floor click matched the over-budget tooltip and left Dodge available,',
    'Combat step costs on ordinary and difficult ground,',
    'Scene objects and actual 3D pixels, 50% resolution and display bounds through walking, travel and three new openings,',
    'Loaded world models match Chrome resources ' + modelReading + ',',
    'Perf display rate and desktop caps,',
    'Prone attacker warning and removal,',
    'Guidance Perception draft before and after ending concentration,',
    'Magic Initiate and flask costs before and after a spent slot,',
    'Bane recipient, undo and slot change,',
    'Cleave training and missing equipment,',
    'Misty Step direction, slot and preview clearing,',
    'ordered split rays and undo,',
    'Sacred Flame restrained save preview,',
    'Burning Hands level 2 draft matches cone slots and save warnings, Thunderwave comparison,',
    'Automatic Shield slot, toggle, Ready conflict and typed disable. Uncanny Dodge unavailable for Eli,',
    'Unarmed Strike reach and target matching in initiative,',
    'Dictation callback isolation on edit and host pause without microphone access,',
    'Stored-only voice selection, unavailable preview and a changing synthetic voice list,',
    'Live log Home, readback across rolls and keyboard jump to latest,',
    'Opening subtitles with a separate Dismiss control and keyboard scrolling,',
    'Short Rest invalid entries, capped manual healing and remaining Hit Dice,',
    'Dice history shows a manual Hit Die of 7, Constitution +2, roll total 9 and 2 HP restored,',
    'Search by total, d10 face, kept value and modifier before opening Roll details,',
    'Journal keyboard focus after clearing searches and filters,',
    'First aid death save matches its d20 and total in Dice history,',
    'Steady Aim unavailable for Nora after moving,',
    'Restore suggestions preserves the draft and editing focus, composing Enter leaves Action Surge available,',
    'Dodge at zero movement, Disengage preview and active Dodge after Action Surge,',
    'Second Wind matches Nora’s missing HP, Action Surge grants an action after Dodge,',
    'Bane Charisma save in Dice history matches d20, modifier and DC 13 summary,',
    'Ready weapon and counter trigger in initiative and Party. Cancelling leaves the action spent,',
    'Shield of Faith release preview and unavailable concentration and grapple shortcuts,',
    'Eli cannot substitute Primal Knowledge for ordinary Hide,',
    'Typed Hide matches the button, recorded Stealth modifier and DC 15. Spent or unavailable choices stay disabled,',
    'Public dice playback starts off and explains shared recovery rolls,',
    'Death save DC, die, modifier and natural outcomes before rolling,',
    'Long Rest conflict, typed training warning, expiring temporary HP and recovered die,',
    'Cleric and Wizard spell save DC in Spellbook, group and typed area previews,',
    'Ava replacing Bless with a Bane draft without carrying her bonus onto a foe,',
    'Nearest difficult terrain in Travel on the table and in first person,',
    'Relative hatch direction in Nearby before and after facing a pin, compass only on table,',
    'Bless die in initiative, Spellbook and typed Guiding Bolt before and after ending concentration,',
    '5 temporary HP, 7 damage, 2 healed, first person and back, active class feature, Darkvision 120 ft, Graze, keyboard turn, Savage Attacker, walking speed, snap turn, dice instructions, public dice toggle, passage help, cellar terrain round trip, dice history, exploration passage, kit uses, pack contents, keyboard climb, look settings, desktop resolution, nearby inspection, combat log, conversation history, party health, host pause, personal journal, desktop frame limit, walking lens, controls navigation, cellar combat 5 ft then 10 ft, mastery practice, quest journal, precision stair hint, nearby compass, training guidance, direction pin, character eye level, drag only, combat stairs, cup cancellation, pin turning, larger dice help, precise exploration, reading size, Dwarven Resilience, party directions, background cap, party defenses, face pin, Ava concentration, walking panels, prone and stand, crawl price, Aid gain preview, first-person balance, face combatant, restraint correction, Bane preview, ward expiry, inventory keys, healing preview, face stairs',
  );
}

let server;
let browser;
try {
  if (pages) await waitForRelease();
  else
    server = await preview({
      root: fileURLToPath(new URL('..', import.meta.url)),
      configFile: false,
      preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    });
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
  });
  await exercise(browser, pages ? official : 'http://127.0.0.1:4173/');
} finally {
  try {
    await browser?.close();
  } finally {
    server?.httpServer.close();
  }
}
