import { parseArgs } from 'node:util';
import { loadContent } from '@btb/content';
import { privateContentRoot, PUBLIC_CONTENT_ROOT, readAllContent } from './content-files';

/**
 * CLI: validates every file under content/ and its cross-references, with the private content
 * root merged in when there is one (ADR 0024 §6). Exits non-zero on problems.
 *
 *   --content-private <dir>   the private content root (default: content-private/ if present)
 *   --public-only             ignore any private content root
 */
const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    'content-private': { type: 'string' },
    'public-only': { type: 'boolean', default: false },
  },
});
const privateRoot = privateContentRoot(values['public-only'] ? false : values['content-private']);
const result = loadContent(readAllContent(PUBLIC_CONTENT_ROOT, privateRoot));
if (!result.ok) {
  console.error(`Content validation failed with ${result.problems.length} problem(s):`);
  for (const problem of result.problems) console.error(`  ${problem.path}: ${problem.message}`);
  process.exit(1);
}
const { bundle } = result;
const handouts = [...(bundle.handouts?.values() ?? [])].reduce((sum, list) => sum + list.length, 0);
console.info(
  `Content OK: ${bundle.gameMasters.size} GMs, ${bundle.comparisonScenarios.size} comparison scenarios, ` +
    `${bundle.creatures.size} creatures, ${bundle.items.size} items, ${bundle.backgrounds.size} backgrounds, ` +
    `${bundle.feats.size} feats, ${bundle.species.size} species, ${bundle.classes.size} classes, ` +
    `${bundle.subclasses.size} subclasses, ${bundle.spells.size} spells, ${bundle.adventures.size} adventures ` +
    `(${bundle.privateAdventures?.size ?? 0} private), ${handouts} handouts.`,
);
if (privateRoot) console.info(`Private content root: ${privateRoot}`);
