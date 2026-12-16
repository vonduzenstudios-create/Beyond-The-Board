import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  NO_USAGE,
  SpendEntrySchema,
  type RecordedResponse,
  type ResponseStore,
  type SpendEntry,
  type SpendStore,
  type GmDiagnostic,
} from '@btb/gm';
import { z } from 'zod';
import type { AppendFile } from '../journal';
import { acquireLockFile, releaseLockFile } from '../lock';
import { openDurableLog } from './durable-log';

/**
 * Durable GM stores on the server (ADR 0017 sections 5 and 6).
 *
 * The spend ledger is server-wide, outside every session directory, so it survives new games,
 * `--reset` and restarts, and limits span sessions. One process at a time may hold it.
 *
 * Recorded responses belong to a session (their keys are adjudication ids), so they live in the
 * session's directory and move aside with it on a reset.
 */

export interface DurableSpendStore extends SpendStore {
  /** Bytes of a torn final entry discarded on open. */
  readonly tornBytes: number;
  close(): void;
}

export type OpenSpendResult =
  | { readonly ok: true; readonly store: DurableSpendStore }
  | { readonly ok: false; readonly problems: readonly string[] };

export function spendLedgerPath(dataDir: string): string {
  return join(dataDir, 'spend', 'ledger.jsonl');
}

export function openSpendStore(
  dataDir: string,
  openFile?: (path: string) => AppendFile,
): OpenSpendResult {
  const path = spendLedgerPath(dataDir);
  const lockPath = join(dataDir, 'spend', 'ledger.lock');
  // Lock first: opening may truncate a torn final entry, which only the holder may do.
  mkdirSync(dirname(path), { recursive: true });
  const lock = acquireLockFile(lockPath, `The spend ledger ${path}`);
  if (!lock.ok) return lock;
  const opened = openDurableLog(path, SpendEntrySchema, openFile);
  if (!opened.ok) {
    releaseLockFile(lockPath);
    return opened;
  }
  const { log } = opened;
  return {
    ok: true,
    store: {
      tornBytes: opened.tornBytes,
      entries: () => log.entries,
      append: (entry: SpendEntry) => log.append(entry),
      close() {
        log.close();
        releaseLockFile(lockPath);
      },
    },
  };
}

const UsageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  cacheWriteTokens: z.number().int().nonnegative(),
});

const RecordedResponseSchema = z.object({
  requestKey: z.string().min(1),
  // Absent when the model's answer could not be read (it was still billed): JSON drops an
  // undefined field, so a recorded unreadable answer must load back as one, or the session cannot
  // restart (live regression, 2026-12-16).
  output: z.unknown().optional(),
  usage: UsageSchema,
});

export interface DurableResponseStore extends ResponseStore {
  close(): void;
}

/**
 * Responses recorded before any GM command built from them is submitted (S21). The output is
 * stored as received (untrusted); the orchestrator validates it again before using it.
 */
export function openResponseStore(
  sessionDir: string,
  openFile?: (path: string) => AppendFile,
): { ok: true; store: DurableResponseStore } | { ok: false; problems: readonly string[] } {
  const opened = openDurableLog(
    join(sessionDir, 'gm-responses.jsonl'),
    RecordedResponseSchema,
    openFile,
  );
  if (!opened.ok) return opened;
  const { log } = opened;
  const byKey = new Map<string, RecordedResponse>();
  for (const entry of log.entries) {
    byKey.set(entry.requestKey, {
      requestKey: entry.requestKey,
      output: entry.output,
      usage: { ...NO_USAGE, ...entry.usage },
    });
  }
  return {
    ok: true,
    store: {
      get: (key) => byKey.get(key),
      put(response) {
        log.append({
          requestKey: response.requestKey,
          output: response.output,
          usage: response.usage,
        });
        byKey.set(response.requestKey, response);
      },
      close: () => log.close(),
    },
  };
}

/**
 * GM diagnostics for one session (ADR 0024, R4b): every context a model call received, each
 * narration with its authoritative outcomes, and authoring gaps. Server-only, beside the session's
 * journal, so it moves aside with the session. No credentials ever enter a context. Best effort:
 * a failed write is reported and never stops play.
 */
export function diagnosticsLogPath(sessionDir: string): string {
  return join(sessionDir, 'gm-diagnostics.jsonl');
}

export function diagnosticsWriter(
  sessionDir: string,
  now: () => number = Date.now,
  onError: (error: unknown) => void = (error) => console.error('[gm] diagnostics', error),
): (entry: GmDiagnostic, profile: string) => void {
  const path = diagnosticsLogPath(sessionDir);
  return (entry, profile) => {
    try {
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(
        path,
        `${JSON.stringify({ at: new Date(now()).toISOString(), profile, ...entry })}\n`,
      );
    } catch (error) {
      onError(error);
    }
  };
}
