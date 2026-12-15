import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import type { ContentBundle } from '@btb/content';
import {
  checkInvariants,
  createSaveFile,
  restoreSession,
  type CommittedBatch,
  type GameSession,
} from '@btb/session';
import { z } from 'zod';
import { encodeEntry, journalEntry, openAppendFile, readSegment, type AppendFile } from './journal';

/**
 * Durable storage of one hosted session in its own directory (ADR 0017 sections 1 and 2):
 *
 *   snapshot-<pos>.json   the session in the save format, including every entry up to <pos>
 *   journal-<pos>.jsonl   the entries after <pos>, appended and flushed before acknowledgement
 *   lock                  the id of the process that has the session open
 *
 * A new session starts with snapshot-0. Every `snapshotEvery` entries a new snapshot is written
 * and a new segment started; older files are then deleted.
 */
export const SNAPSHOT_FORMAT = 'beyond-the-board-snapshot';
export const DEFAULT_SNAPSHOT_EVERY = 500;

const SnapshotSchema = z.object({
  format: z.literal(SNAPSHOT_FORMAT),
  sessionId: z.string(),
  journalPos: z.number().int().nonnegative(),
  /** A save file; `restoreSession` validates it, so it is only required to be present here. */
  save: z.unknown(),
});

export interface StoreOptions {
  readonly content: ContentBundle;
  /** Entries between snapshots. */
  readonly snapshotEvery?: number;
  /** Opens a journal segment for appending. Tests pass one that fails at chosen points. */
  readonly openFile?: (path: string) => AppendFile;
}

/** Appends to the session's journal. Every method either completes durably or throws. */
export interface SessionStore {
  readonly sessionId: string;
  /** Position of the last durable entry. */
  readonly journalPos: number;
  /** Writes one entry for the batches of one submission and flushes it. */
  append(hostTime: number, batches: readonly CommittedBatch[]): void;
  /** Whether enough entries have been written since the last snapshot. */
  snapshotDue(): boolean;
  /**
   * Writes a snapshot of `session` at the current position and starts a new segment. A failure
   * before the snapshot is put in place leaves the current segment in use (`{ ok: false }`). A
   * failure while putting it in place throws: the store can no longer tell which segment recovery
   * will read, so the session must stop.
   */
  snapshot(session: GameSession): { ok: true } | { ok: false; error: unknown };
  close(): void;
}

export type OpenResult =
  | {
      readonly ok: true;
      readonly session: GameSession;
      readonly store: SessionStore;
      /** Entries replayed from the journal, and bytes of a torn final entry discarded. */
      readonly recovered: { readonly entries: number; readonly tornBytes: number };
    }
  | { readonly ok: false; readonly problems: readonly string[] };

const snapshotName = (pos: number): string => `snapshot-${pad(pos)}.json`;
const segmentName = (pos: number): string => `journal-${pad(pos)}.jsonl`;
const pad = (pos: number): string => String(pos).padStart(12, '0');

export function sessionExists(dir: string): boolean {
  return existsSync(dir) && listPositions(dir, 'snapshot').length > 0;
}

/** Creates the directory of a new session and writes its first snapshot. */
export function createStoredSession(
  dir: string,
  session: GameSession,
  options: StoreOptions,
): OpenResult {
  if (sessionExists(dir)) return { ok: false, problems: [`A session already exists in ${dir}`] };
  mkdirSync(dir, { recursive: true });
  const lock = acquireLock(dir);
  if (!lock.ok) return lock;
  try {
    const sessionId = session.getState().sessionId;
    writeEmptySegment(dir, 0);
    writeSnapshot(dir, sessionId, 0, session);
    return {
      ok: true,
      session,
      store: openStore(dir, sessionId, 0, 0, options),
      recovered: { entries: 0, tornBytes: 0 },
    };
  } catch (error) {
    releaseLock(dir);
    throw error;
  }
}

/**
 * Recovery (ADR 0017 section 2): the latest snapshot, validated with the save checks and the
 * invariant check; then every journal entry after it, in order, through `replay` (reducers and
 * ledger, never handlers); then the invariant check again. Any problem refuses to open the session.
 */
export function openStoredSession(dir: string, options: StoreOptions): OpenResult {
  if (!sessionExists(dir)) return { ok: false, problems: [`No session in ${dir}`] };
  const lock = acquireLock(dir);
  if (!lock.ok) return lock;
  const result = recover(dir, options);
  if (!result.ok) releaseLock(dir);
  return result;
}

function recover(dir: string, options: StoreOptions): OpenResult {
  const snapshots = listPositions(dir, 'snapshot');
  const snapshotPos = snapshots.at(-1)!;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(dir, snapshotName(snapshotPos)), 'utf8'));
  } catch (error) {
    return { ok: false, problems: [`Snapshot ${snapshotPos} cannot be read: ${String(error)}`] };
  }
  const snapshot = SnapshotSchema.safeParse(raw);
  if (!snapshot.success || snapshot.data.journalPos !== snapshotPos) {
    return { ok: false, problems: [`Snapshot ${snapshotPos} is not a valid snapshot`] };
  }
  const restored = restoreSession(snapshot.data.save, options.content);
  if (!restored.ok) {
    return {
      ok: false,
      problems: restored.problems.map((problem) => `Snapshot ${snapshotPos}: ${problem}`),
    };
  }
  const { session } = restored;
  const sessionId = session.getState().sessionId;
  if (sessionId !== snapshot.data.sessionId) {
    return { ok: false, problems: [`Snapshot ${snapshotPos} names another session`] };
  }

  // A segment newer than the snapshot can only be the empty one made just before a snapshot
  // that never landed; anything in it would be entries recovery cannot place.
  for (const pos of listPositions(dir, 'journal')) {
    if (pos <= snapshotPos) continue;
    if (readFileSync(join(dir, segmentName(pos))).length > 0) {
      return { ok: false, problems: [`Journal segment ${pos} is newer than the latest snapshot`] };
    }
  }

  const segmentPath = join(dir, segmentName(snapshotPos));
  if (!existsSync(segmentPath)) writeEmptySegment(dir, snapshotPos);
  const read = readSegment(readFileSync(segmentPath), { sessionId, afterPos: snapshotPos });
  if (!read.ok) return read;

  for (const entry of read.entries) {
    for (const batch of entry.batches) {
      try {
        session.replay(batch);
      } catch (error) {
        return {
          ok: false,
          problems: [
            `Journal entry ${entry.journalPos} cannot be replayed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          ],
        };
      }
    }
  }
  const problems = checkInvariants(session.world, session.getState(), session.getCommandLedger());
  if (problems.length > 0) {
    return {
      ok: false,
      problems: problems.map((problem) => `After replaying the journal: ${problem}`),
    };
  }

  // The torn entry was never acknowledged. Cut it off so new entries follow the last good one.
  if (read.tornBytes > 0) {
    truncateSync(segmentPath, read.validBytes);
    syncFile(segmentPath);
  }
  removeSuperseded(dir, snapshotPos);
  const journalPos = snapshotPos + read.entries.length;
  return {
    ok: true,
    session,
    store: openStore(dir, sessionId, snapshotPos, journalPos, options),
    recovered: { entries: read.entries.length, tornBytes: read.tornBytes },
  };
}

function openStore(
  dir: string,
  sessionId: string,
  snapshotPos: number,
  startPos: number,
  options: StoreOptions,
): SessionStore {
  const open = options.openFile ?? openAppendFile;
  const every = options.snapshotEvery ?? DEFAULT_SNAPSHOT_EVERY;
  let file = open(join(dir, segmentName(snapshotPos)));
  let lastSnapshot = snapshotPos;
  let pos = startPos;
  let closed = false;

  return {
    sessionId,
    get journalPos() {
      return pos;
    },
    append(hostTime, batches) {
      if (closed) throw new Error('The session store is closed');
      file.append(encodeEntry(journalEntry(sessionId, pos + 1, hostTime, batches)));
      file.flush();
      pos += 1;
    },
    snapshotDue: () => pos - lastSnapshot >= every,
    snapshot(session) {
      if (closed) throw new Error('The session store is closed');
      let next: AppendFile | undefined;
      let staged: string;
      try {
        // The new segment exists before the snapshot that points recovery at it.
        writeEmptySegment(dir, pos);
        next = open(join(dir, segmentName(pos)));
        staged = stageSnapshot(dir, sessionId, pos, session);
      } catch (error) {
        next?.close();
        return { ok: false, error };
      }
      // Once the snapshot is in place recovery reads the new segment, so the old one must never
      // be appended to again. If publishing fails part way, the caller stops the session.
      publishSnapshot(dir, staged, pos);
      file.close();
      file = next;
      lastSnapshot = pos;
      removeSuperseded(dir, pos);
      return { ok: true };
    },
    close() {
      if (closed) return;
      closed = true;
      file.close();
      releaseLock(dir);
    },
  };
}

function writeSnapshot(dir: string, sessionId: string, pos: number, session: GameSession): void {
  publishSnapshot(dir, stageSnapshot(dir, sessionId, pos, session), pos);
}

/** Writes the snapshot under a temporary name and flushes it. Returns that name. */
function stageSnapshot(dir: string, sessionId: string, pos: number, session: GameSession): string {
  const snapshot = {
    format: SNAPSHOT_FORMAT,
    sessionId,
    journalPos: pos,
    save: createSaveFile(session),
  };
  const tmpPath = join(dir, `${snapshotName(pos)}.tmp`);
  writeFileSync(tmpPath, JSON.stringify(snapshot));
  syncFile(tmpPath);
  return tmpPath;
}

/** Renames a staged snapshot into place, atomically, and makes the rename durable. */
function publishSnapshot(dir: string, tmpPath: string, pos: number): void {
  renameSync(tmpPath, join(dir, snapshotName(pos)));
  syncDir(dir);
}

function writeEmptySegment(dir: string, pos: number): void {
  const path = join(dir, segmentName(pos));
  closeSync(openSync(path, 'a'));
  syncDir(dir);
}

/** Older snapshots and segments are covered by the snapshot at `pos`. */
function removeSuperseded(dir: string, pos: number): void {
  for (const name of readdirSync(dir)) {
    const match = /^(snapshot|journal)-(\d+)\.(json|jsonl)(\.tmp)?$/.exec(name);
    if (!match) continue;
    const isTmp = match[4] !== undefined;
    if (isTmp || Number(match[2]) < pos) rmSync(join(dir, name), { force: true });
  }
}

function listPositions(dir: string, kind: 'snapshot' | 'journal'): number[] {
  const pattern = kind === 'snapshot' ? /^snapshot-(\d+)\.json$/ : /^journal-(\d+)\.jsonl$/;
  return readdirSync(dir)
    .map((name) => pattern.exec(name)?.[1])
    .filter((pos): pos is string => pos !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

function syncFile(path: string): void {
  const fd = openSync(path, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Makes a rename or a new file in `dir` durable. Windows cannot open a directory to sync it. */
function syncDir(dir: string): void {
  if (process.platform === 'win32') return;
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** The id of another running process that has the session in `dir` open, if any. */
export function sessionHolder(dir: string): number | undefined {
  let holder: number;
  try {
    holder = Number(readFileSync(join(dir, 'lock'), 'utf8'));
  } catch {
    return undefined;
  }
  return Number.isInteger(holder) && holder !== process.pid && isRunning(holder)
    ? holder
    : undefined;
}

/**
 * One process per session directory: two writers would interleave entries. The lock file is
 * created exclusively; a lock left by a process that no longer runs (a crash) is removed and the
 * exclusive create tried once more, so of two processes taking it over only one succeeds.
 */
function acquireLock(dir: string): { ok: true } | { ok: false; problems: string[] } {
  const path = join(dir, 'lock');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, 'wx');
      try {
        writeSync(fd, String(process.pid));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      return { ok: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const holder = sessionHolder(dir);
    if (holder !== undefined) {
      return { ok: false, problems: [`Session ${dir} is open in process ${holder}`] };
    }
    // Left by a process that has stopped, or by this one (a test reopening after a simulated crash).
    rmSync(path, { force: true });
  }
  return { ok: false, problems: [`Session ${dir} is being opened by another process`] };
}

function releaseLock(dir: string): void {
  const path = join(dir, 'lock');
  try {
    if (Number(readFileSync(path, 'utf8')) === process.pid) unlinkSync(path);
  } catch {
    // Already gone.
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
