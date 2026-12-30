import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';
import {
  InteractionSchema,
  InteractiveObjectSchema,
  LocationSchema,
  PlacementSchema,
  RoomSchema,
  SecretSchema,
} from './adventure';
import { NonEmptyTextSchema } from './common';

/**
 * The adventure module layout and its loader (ADR 0024 §6, R7). One adventure is one folder:
 *
 *   adventures/<id>/adventure.json        metadata, primer, state, objectives, endings, encounters,
 *                                         start
 *   adventures/<id>/locations/<id>.json   a location (map, regions, edges) and its rooms
 *   adventures/<id>/locations/<id>.floors.json optional geometry-only split of an existing map
 *   adventures/<id>/cast.json             placements and NPC knowledge
 *   adventures/<id>/objects.json          objects, secrets and interactions
 *   adventures/<id>/handouts/<id>.md      player-facing handouts
 *
 * Every file but adventure.json is optional: a single adventure.json holding everything (the
 * Old Crypt) loads unchanged. Each key lives in exactly one file. The loader assembles the files
 * into one document and validates it with `AdventureSchema` like any other adventure.
 */

/**
 * A handout (ADR 0024, R7): player-facing text that the journal shows to whoever knows the secret
 * that reveals it. Text only in phase 3 (owner decision D4); images wait for a way to serve them.
 */
export const HandoutSchema = z.strictObject({
  id: ContentIdSchema,
  title: NonEmptyTextSchema.pipe(z.string().max(120)),
  /** The secret whose discovery puts the handout in the discoverer's journal. */
  revealedBy: ContentIdSchema,
  /** Plain text; blank lines separate paragraphs. */
  text: z.string().trim().min(1).max(4000),
});
export type Handout = z.infer<typeof HandoutSchema>;

/** `cast.json`: who is in the adventure. */
export const CastFileSchema = z.strictObject({ placements: z.array(PlacementSchema) });

/** `objects.json`: what is in the adventure and what can be done with it. */
export const ObjectsFileSchema = z.strictObject({
  objects: z.array(InteractiveObjectSchema).optional(),
  secrets: z.array(SecretSchema).optional(),
  interactions: z.array(InteractionSchema).optional(),
});

/** `locations/<id>.json`: one location and its rooms, which take the location's id. */
export const LocationFileSchema = z.strictObject({
  ...LocationSchema.shape,
  rooms: z
    .array(z.object({ ...RoomSchema.shape, locationId: ContentIdSchema.optional() }))
    .optional(),
});

/** One file of an adventure folder, by its place in the layout. */
type ModulePart =
  | { readonly kind: 'adventure' }
  | { readonly kind: 'cast' }
  | { readonly kind: 'objects' }
  | { readonly kind: 'location'; readonly name: string }
  | { readonly kind: 'handout'; readonly name: string };

const LAYOUT =
  /^(?<folder>(?:.*\/)?adventures\/[^/]+)\/(?:(?<adventure>adventure\.json)|(?<cast>cast\.json)|(?<objects>objects\.json)|locations\/(?<location>[^/]+)\.json|handouts\/(?<handout>[^/]+)\.md)$/;

/** Where a file sits in the module layout, or undefined for a path outside it. */
export function modulePart(
  path: string,
): { readonly folder: string; readonly part: ModulePart } | undefined {
  const groups = LAYOUT.exec(path.replace(/\\/g, '/'))?.groups;
  if (!groups?.folder) return undefined;
  const folder = groups.folder;
  if (groups.adventure) return { folder, part: { kind: 'adventure' } };
  if (groups.cast) return { folder, part: { kind: 'cast' } };
  if (groups.objects) return { folder, part: { kind: 'objects' } };
  if (groups.location) return { folder, part: { kind: 'location', name: groups.location } };
  if (groups.handout) return { folder, part: { kind: 'handout', name: groups.handout } };
  return undefined;
}

export interface ModuleFile {
  readonly path: string;
  readonly data: unknown;
  /** Which content root it came from: folders of the same name in two roots stay apart. */
  readonly origin?: 'public' | 'private';
}

export interface AssembledAdventure {
  /** The adventure.json path: problems in the assembled document are reported against it. */
  readonly path: string;
  readonly data: unknown;
  readonly origin?: 'public' | 'private';
  /** Raw handout sources, parsed once the adventure itself is valid. */
  readonly handouts: readonly ModuleFile[];
  readonly floorPlans?: readonly ModuleFile[];
}

export interface ModuleProblem {
  readonly path: string;
  readonly message: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function zodProblems(path: string, error: z.ZodError, problems: ModuleProblem[]): void {
  for (const issue of error.issues) {
    problems.push({ path, message: `${issue.path.join('.') || '(root)'}: ${issue.message}` });
  }
}

/**
 * Groups adventure files by folder and assembles each folder into one adventure document. A file
 * outside the layout (a test fixture's own path) is taken as a complete adventure on its own.
 */
export function assembleAdventures(
  files: readonly ModuleFile[],
  problems: ModuleProblem[],
): AssembledAdventure[] {
  const folders = new Map<string, { file: ModuleFile; part: ModulePart }[]>();
  const assembled: AssembledAdventure[] = [];
  for (const file of files) {
    const placed = modulePart(file.path);
    if (!placed) {
      assembled.push({ ...file, handouts: [] });
      continue;
    }
    const key = `${file.origin ?? 'public'}:${placed.folder}`;
    const entries = folders.get(key) ?? [];
    if (entries.some((entry) => entry.file.path === file.path)) {
      problems.push({ path: file.path, message: 'this file is given twice' });
      continue;
    }
    entries.push({ file, part: placed.part });
    folders.set(key, entries);
  }
  for (const [key, entries] of folders) {
    const folder = key.slice(key.indexOf(':') + 1);
    const result = assembleFolder(folder, entries, problems);
    if (result) assembled.push(result);
  }
  return assembled;
}

function assembleFolder(
  folder: string,
  entries: readonly { file: ModuleFile; part: ModulePart }[],
  problems: ModuleProblem[],
): AssembledAdventure | undefined {
  const main = entries.find((entry) => entry.part.kind === 'adventure');
  if (!main) {
    problems.push({ path: folder, message: 'an adventure folder needs an adventure.json' });
    return undefined;
  }
  if (!isRecord(main.file.data)) {
    problems.push({ path: main.file.path, message: '(root): expected an object' });
    return undefined;
  }
  const own = main.file.data;
  const document: Record<string, unknown> = { ...own };
  const before = problems.length;
  const claim = (key: string, owner: string, value: unknown): void => {
    if (key in own) {
      problems.push({
        path: main.file.path,
        message: `"${key}" is in ${owner}; keep each key in one file`,
      });
      return;
    }
    document[key] = value;
  };

  const sorted = [...entries].sort((a, b) => a.file.path.localeCompare(b.file.path));
  const floorPlans: ModuleFile[] = [];
  const locations: unknown[] = [];
  const rooms: unknown[] = [];
  let locationFiles = 0;
  for (const { file, part } of sorted) {
    if (part.kind === 'cast') {
      const parsed = CastFileSchema.safeParse(file.data);
      if (!parsed.success) zodProblems(file.path, parsed.error, problems);
      else claim('placements', 'cast.json', (file.data as Record<string, unknown>).placements);
    } else if (part.kind === 'objects') {
      const parsed = ObjectsFileSchema.safeParse(file.data);
      if (!parsed.success) zodProblems(file.path, parsed.error, problems);
      else {
        for (const [key, value] of Object.entries(file.data as Record<string, unknown>)) {
          claim(key, 'objects.json', value);
        }
      }
    } else if (part.kind === 'location') {
      if (part.name.endsWith('.floors')) {
        floorPlans.push(file);
        continue;
      }
      locationFiles += 1;
      const parsed = LocationFileSchema.safeParse(file.data);
      if (!parsed.success) {
        zodProblems(file.path, parsed.error, problems);
        continue;
      }
      if (parsed.data.id !== part.name) {
        problems.push({
          path: file.path,
          message: `location "${parsed.data.id}" must be in locations/${parsed.data.id}.json`,
        });
        continue;
      }
      const { rooms: authored = [], ...location } = file.data as Record<string, unknown> & {
        rooms?: unknown[];
      };
      locations.push(location);
      parsed.data.rooms?.forEach((room, index) => {
        if (room.locationId !== undefined && room.locationId !== parsed.data.id) {
          problems.push({
            path: file.path,
            message: `rooms.${index}: a room in this file is in location "${parsed.data.id}", not "${room.locationId}"`,
          });
          return;
        }
        rooms.push({ ...(authored[index] as Record<string, unknown>), locationId: parsed.data.id });
      });
    }
  }
  if (locationFiles > 0) {
    claim('locations', 'locations/', locations);
    claim('rooms', 'locations/', rooms);
  }
  if (problems.length > before) return undefined;
  return {
    path: main.file.path,
    data: document,
    ...(main.file.origin ? { origin: main.file.origin } : {}),
    ...(floorPlans.length ? { floorPlans } : {}),
    handouts: sorted.filter((entry) => entry.part.kind === 'handout').map((entry) => entry.file),
  };
}

/**
 * Reads a handout file: front matter (`id`, `title`, `revealedBy`, one `key: value` per line)
 * between `---` lines, then the player-facing text. The id must match the file name.
 */
export function parseHandout(file: ModuleFile, problems: ModuleProblem[]): Handout | undefined {
  const problem = (message: string): undefined => {
    problems.push({ path: file.path, message });
    return undefined;
  };
  if (typeof file.data !== 'string') return problem('a handout is a Markdown text file');
  const lines = file.data
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  if (lines[0]?.trim() !== '---') return problem('a handout starts with front matter ("---")');
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end < 0) return problem('the front matter has no closing "---"');
  const fields: Record<string, string> = {};
  for (const [offset, line] of lines.slice(1, end).entries()) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z][A-Za-z0-9]*)\s*:\s*(.*)$/.exec(line);
    if (!match) return problem(`front matter line ${offset + 2}: expected "key: value"`);
    const [, key = '', raw = ''] = match;
    if (key in fields) return problem(`front matter repeats "${key}"`);
    const value = raw.trim();
    fields[key] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  const parsed = HandoutSchema.safeParse({ ...fields, text: lines.slice(end + 1).join('\n') });
  if (!parsed.success) {
    zodProblems(file.path, parsed.error, problems);
    return undefined;
  }
  const placed = modulePart(file.path);
  if (placed?.part.kind === 'handout' && placed.part.name !== parsed.data.id) {
    return problem(`handout "${parsed.data.id}" must be in handouts/${parsed.data.id}.md`);
  }
  return parsed.data;
}
