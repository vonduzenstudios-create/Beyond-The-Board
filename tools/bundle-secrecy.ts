import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { RawContent } from '@btb/content';

/**
 * Guards ADR 0024 §6: no private adventure content in a client build. The committed private
 * fixture carries a canary in every text; a real private content root contributes its own texts.
 */
export const PRIVATE_CANARY = 'PRIVATE-CANARY-7Q4Z';

/** Strings this long are distinctive enough that finding one in a chunk means it leaked. */
const MIN_NEEDLE = 32;

/**
 * What must never appear in a client chunk: the canary, and every long text, title and adventure
 * id in the private files.
 */
export function privateNeedles(raw: RawContent): string[] {
  const needles = new Set<string>([PRIVATE_CANARY]);
  const visit = (value: unknown, key?: string): void => {
    if (typeof value === 'string') {
      if (value.length >= MIN_NEEDLE || key === 'title') needles.add(value);
      // A handout's Markdown: each of its lines on its own, since a bundler may re-encode breaks.
      for (const line of value.split(/\r?\n/))
        if (line.trim().length >= MIN_NEEDLE) needles.add(line.trim());
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (typeof value === 'object' && value !== null) {
      for (const [k, v] of Object.entries(value)) visit(v, k);
    }
  };
  for (const files of Object.values(raw)) {
    for (const file of (files ?? []) as RawContent['adventures']) {
      if (file.origin !== 'private') continue;
      visit(file.data);
      const id = (file.data as { id?: unknown } | null)?.id;
      if (file.path.endsWith('adventure.json') && typeof id === 'string') needles.add(id);
    }
  }
  return [...needles];
}

/** Only for the repository's conventional root. Custom roots and fixtures stay fully guarded. */
export function unpublished(raw: RawContent): RawContent {
  const cast = new Set(
    [
      'bernard',
      'edmund-pike',
      'giant-cellar-rat',
      'hilda-pike',
      'mabel-hops',
      'oswald-crumb',
      'young-mimic',
    ].map((id) => '[private]/creatures/' + id + '.json'),
  );
  return {
    ...raw,
    adventures: raw.adventures.filter(
      (file) => !file.path.startsWith('[private]/adventures/ratcatcher/'),
    ),
    creatures: raw.creatures.filter((file) => !cast.has(file.path)),
  };
}

/** Every file under `dir` that contains one of the needles, with the needle found. */
export function findLeaks(
  dir: string,
  needles: readonly string[],
): { readonly file: string; readonly needle: string }[] {
  const leaks: { file: string; needle: string }[] = [];
  const walk = (path: string): void => {
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      const text = readFileSync(full, 'utf8');
      // JSON in a chunk escapes quotes and line breaks; look for both spellings.
      const needle = needles.find(
        (candidate) =>
          text.includes(candidate) || text.includes(JSON.stringify(candidate).slice(1, -1)),
      );
      if (needle !== undefined) leaks.push({ file: relative(dir, full), needle });
    }
  };
  walk(dir);
  return leaks;
}
