import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadContent } from '@btb/content';
import { formatReport, LIFELIKE, MockGmProvider, runBenchmark, sleep } from '@btb/gm';
import { readContentFolder } from './content-files';

/**
 * Runs the phase 3 GM benchmark with the mock provider: every GM, execution paths A to C, the
 * playtest scenarios. No network and no API key; latency is simulated on a virtual clock.
 * A real-provider run happens on the server, and only after the owner authorizes spending.
 *
 *   pnpm bench:gm [report.json]
 */
const root = resolve(import.meta.dirname, '..', 'content');
const loaded = loadContent(readContentFolder(root));
if (!loaded.ok) {
  console.error(loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  process.exit(1);
}
const report = await runBenchmark({
  content: loaded.bundle,
  gameMasterIds: [...loaded.bundle.gameMasters.keys()],
  provider: (_gm, clock) =>
    new MockGmProvider({ latency: LIFELIKE, delay: (ms) => sleep(clock, ms) }),
});
console.info(formatReport(report));
const out = process.argv[2];
if (out) {
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.info(`\nFull results: ${out}`);
}
