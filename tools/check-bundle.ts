import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findLeaks, privateNeedles, unpublished } from './bundle-secrecy';
import { privateContentRoot, readContentFolder } from './content-files';

/**
 * CLI, after `pnpm build`: fails if the client build contains private content (ADR 0024 §6). It
 * looks for the private fixture's canary and texts, and for the texts of the private content
 * root when one is present (`--content-private <dir>`, or content-private/).
 */
const dist = fileURLToPath(new URL('../apps/client/dist', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/private-content', import.meta.url));
if (!existsSync(dist)) {
  console.error('No client build in apps/client/dist: run pnpm build first.');
  process.exit(1);
}
const flag = process.argv.indexOf('--content-private');
const root = privateContentRoot(flag >= 0 ? process.argv[flag + 1] : undefined);
const raw = root ? readContentFolder(root, 'private') : undefined;
const needles = [
  ...privateNeedles(readContentFolder(fixture, 'private')),
  ...(raw ? privateNeedles(flag >= 0 ? raw : unpublished(raw)) : []),
];
const leaks = findLeaks(dist, needles);
if (leaks.length > 0) {
  console.error('Private content reached the client build:');
  // The file, not the text: the text may be a secret.
  for (const leak of leaks)
    console.error(`  ${leak.file} (${leak.needle.length} characters matched)`);
  process.exit(1);
}
console.info(
  `Client build clean: ${needles.length} private strings checked${root ? ` (private root ${root})` : ''}.`,
);
