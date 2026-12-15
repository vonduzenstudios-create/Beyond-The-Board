import { closeSync, fsyncSync, openSync, writeSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { RuntimeIdSchema } from '@btb/core';
import {
  CommandLedgerSchema,
  IssuerSchema,
  RecordedEventSchema,
  SaveFileSchema,
  type CommittedBatch,
} from '@btb/session';
import { z } from 'zod';

/**
 * The commit journal of one hosted session (ADR 0017 section 1). One line per durable change:
 *
 *   <crc32 of the JSON, 8 hex digits> <JSON of a JournalEntry>\n
 *
 * An entry holds every batch one submission produced (the command's own batch and any queued
 * actions it released), so a submission is recovered whole or not at all. `journalPos` is the
 * recovery cursor: it rises by exactly one per entry, whether or not the entry carries events,
 * so ledger-only entries (rejections, id conflicts, queued commands reaching their outcome) are
 * replayed like any other.
 */
export const JOURNAL_FORMAT = 'beyond-the-board-journal';

/** Replay never crosses a save schema version (ADR 0003); a journal from another one is refused. */
const SAVE_SCHEMA_VERSION = SaveFileSchema.shape.schemaVersion.value;

const LedgerChangeSchema = z.object({
  issuer: IssuerSchema,
  entry: CommandLedgerSchema.shape.gm.element,
});

const CommittedBatchSchema = z.object({
  issuer: IssuerSchema,
  commandId: RuntimeIdSchema,
  at: z.number(),
  events: z.array(RecordedEventSchema),
  ledgerChanges: z.array(LedgerChangeSchema),
});

export const JournalEntrySchema = z.object({
  format: z.literal(JOURNAL_FORMAT),
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  sessionId: RuntimeIdSchema,
  journalPos: z.number().int().positive(),
  /** Host time of the submission; each batch also carries its own `at`. */
  hostTime: z.number(),
  batches: z.array(CommittedBatchSchema).min(1),
});
export type JournalEntry = z.infer<typeof JournalEntrySchema>;

export function journalEntry(
  sessionId: string,
  journalPos: number,
  hostTime: number,
  batches: readonly CommittedBatch[],
): JournalEntry {
  // Validated on write with the schema recovery reads with: an entry that could not be replayed
  // is never written, so the command fails before it is acknowledged.
  return JournalEntrySchema.parse({
    format: JOURNAL_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    sessionId,
    journalPos,
    hostTime,
    batches,
  });
}

export function encodeEntry(entry: JournalEntry): Buffer {
  const json = JSON.stringify(entry);
  return Buffer.from(`${checksum(json)} ${json}\n`, 'utf8');
}

function checksum(json: string): string {
  return crc32(json).toString(16).padStart(8, '0');
}

/**
 * `torn`: the line was never completely written (no checksum or a checksum that does not match).
 * Only such a line, at the end, may be discarded. A line whose checksum matches was written whole,
 * flushed and possibly acknowledged; if it does not parse or fails the schema, recovery stops.
 */
type DecodedLine =
  { ok: true; entry: JournalEntry } | { ok: false; torn: boolean; problem: string };

function decodeLine(line: string): DecodedLine {
  const space = line.indexOf(' ');
  if (space !== 8) return { ok: false, torn: true, problem: 'no checksum' };
  const json = line.slice(space + 1);
  if (checksum(json) !== line.slice(0, space)) {
    return { ok: false, torn: true, problem: 'checksum mismatch' };
  }
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, torn: false, problem: 'not JSON' };
  }
  const parsed = JournalEntrySchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      torn: false,
      problem: `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'invalid'}`,
    };
  }
  return { ok: true, entry: parsed.data };
}

export type ReadSegmentResult =
  | {
      readonly ok: true;
      readonly entries: readonly JournalEntry[];
      /** Bytes holding complete, valid entries. Anything after is a torn final entry. */
      readonly validBytes: number;
      /** Bytes of the discarded torn final entry (0 when the segment ended cleanly). */
      readonly tornBytes: number;
    }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Parses one journal segment that follows a snapshot taken at `afterPos` (ADR 0017 section 2).
 * The last entry may be torn by a crash mid-write: it was never acknowledged, because
 * acknowledgement follows the flush, so it is discarded. Anything wrong before it (a malformed
 * entry, a gap or repeat in `journalPos`, another session's entry) stops recovery.
 */
export function readSegment(
  bytes: Buffer,
  expected: { readonly sessionId: string; readonly afterPos: number },
): ReadSegmentResult {
  const entries: JournalEntry[] = [];
  let offset = 0;
  let expectedPos = expected.afterPos + 1;
  while (offset < bytes.length) {
    const newline = bytes.indexOf(0x0a, offset);
    const end = newline === -1 ? bytes.length : newline + 1;
    const isLast = end >= bytes.length || isPadding(bytes.subarray(end));
    const line = bytes.subarray(offset, newline === -1 ? bytes.length : newline).toString('utf8');
    const decoded: DecodedLine =
      newline === -1 ? { ok: false, torn: true, problem: 'no line end' } : decodeLine(line);
    if (!decoded.ok) {
      if (isLast && decoded.torn)
        return { ok: true, entries, validBytes: offset, tornBytes: bytes.length - offset };
      return {
        ok: false,
        problems: [`Journal entry at byte ${offset} is corrupt (${decoded.problem})`],
      };
    }
    const { entry } = decoded;
    if (entry.sessionId !== expected.sessionId) {
      return {
        ok: false,
        problems: [`Journal entry ${entry.journalPos} belongs to session "${entry.sessionId}"`],
      };
    }
    if (entry.journalPos !== expectedPos) {
      return {
        ok: false,
        problems: [
          `Journal position ${entry.journalPos} found where ${expectedPos} was expected (${
            entry.journalPos < expectedPos ? 'repeat' : 'gap'
          })`,
        ],
      };
    }
    entries.push(entry);
    expectedPos += 1;
    offset = end;
  }
  return { ok: true, entries, validBytes: offset, tornBytes: 0 };
}

/** A crash can leave zero-filled blocks after the last write on some file systems. */
function isPadding(rest: Buffer): boolean {
  return rest.every((byte) => byte === 0);
}

/** The append side of a journal segment. Tests substitute one that fails at chosen points. */
export interface AppendFile {
  /** Writes all of `bytes` at the end of the file. */
  append(bytes: Uint8Array): void;
  /** Returns once everything appended is on stable storage (`fsync`). */
  flush(): void;
  close(): void;
}

export function openAppendFile(path: string): AppendFile {
  const fd = openSync(path, 'a');
  return {
    append(bytes) {
      let written = 0;
      while (written < bytes.length) {
        written += writeSync(fd, bytes, written, bytes.length - written);
      }
    },
    flush() {
      fsyncSync(fd);
    },
    close() {
      closeSync(fd);
    },
  };
}
