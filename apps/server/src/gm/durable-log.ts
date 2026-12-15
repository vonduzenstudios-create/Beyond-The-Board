import { existsSync, mkdirSync, readFileSync, truncateSync } from 'node:fs';
import { dirname } from 'node:path';
import { crc32 } from 'node:zlib';
import type { z } from 'zod';
import { openAppendFile, type AppendFile } from '../journal';

/**
 * A small append-only log of validated entries, one per line as `<crc32> <json>\n`, flushed
 * before `append` returns (the format of the session journal, ADR 0017). Used for the spend
 * ledger and for recorded provider responses.
 *
 * Opening reads every entry. A last line that was never completely written (no line end, or a
 * checksum that does not match) is discarded and cut off: it was never acted on, because acting
 * follows the flush. Anything wrong before it stops the open: entries the server may have relied
 * on are never skipped.
 */
export interface DurableLog<T> {
  readonly entries: readonly T[];
  append(entry: T): void;
  close(): void;
}

export type OpenLogResult<T> =
  | { readonly ok: true; readonly log: DurableLog<T>; readonly tornBytes: number }
  | { readonly ok: false; readonly problems: readonly string[] };

function checksum(json: string): string {
  return crc32(json).toString(16).padStart(8, '0');
}

export function openDurableLog<T>(
  path: string,
  schema: z.ZodType<T>,
  openFile: (path: string) => AppendFile = openAppendFile,
): OpenLogResult<T> {
  mkdirSync(dirname(path), { recursive: true });
  const entries: T[] = [];
  let tornBytes = 0;
  if (existsSync(path)) {
    const bytes = readFileSync(path);
    let offset = 0;
    while (offset < bytes.length) {
      const newline = bytes.indexOf(0x0a, offset);
      const line = bytes.subarray(offset, newline === -1 ? bytes.length : newline).toString('utf8');
      const isLast = newline === -1 || bytes.subarray(newline + 1).every((byte) => byte === 0);
      const space = line.indexOf(' ');
      const json = line.slice(space + 1);
      const whole = newline !== -1 && space === 8 && checksum(json) === line.slice(0, 8);
      if (!whole) {
        if (isLast) {
          tornBytes = bytes.length - offset;
          truncateSync(path, offset);
          break;
        }
        return { ok: false, problems: [`${path}: entry at byte ${offset} is corrupt`] };
      }
      let data: unknown;
      try {
        data = JSON.parse(json) as unknown;
      } catch {
        return { ok: false, problems: [`${path}: entry at byte ${offset} is not JSON`] };
      }
      const parsed = schema.safeParse(data);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return {
          ok: false,
          problems: [
            `${path}: entry at byte ${offset} is invalid (${issue?.path.join('.') ?? ''}: ${
              issue?.message ?? 'invalid'
            })`,
          ],
        };
      }
      entries.push(parsed.data);
      offset = newline + 1;
      if (isLast) break;
    }
  }
  const file = openFile(path);
  return {
    ok: true,
    tornBytes,
    log: {
      entries,
      append(entry) {
        // Validated on write with the schema used on read: an entry that could not be read back
        // is never written.
        const valid = schema.parse(entry);
        const json = JSON.stringify(valid);
        file.append(Buffer.from(`${checksum(json)} ${json}\n`, 'utf8'));
        file.flush();
        entries.push(valid);
      },
      close() {
        file.close();
      },
    },
  };
}
