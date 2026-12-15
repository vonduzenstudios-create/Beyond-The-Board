import { RuntimeIdSchema } from '@btb/core';
import { RejectionSchema, type Command } from '@btb/protocol';
import { z } from 'zod';
import type { Issuer } from './issuer';

/**
 * The command ledger: every command the session has handled, per issuer, with the outcome it got.
 * It makes submission idempotent across retries, save and load, and recovery: the same issuer
 * resending the same command id gets the original outcome replayed and nothing is applied again.
 *
 * It is session bookkeeping, not game state: reducers never read or write it, and replaying the
 * event log reproduces `SessionState` only. It is committed together with state and log and is
 * saved beside them.
 */

/** Records kept per issuer. Older ones fall out first; a resend that old is handled again. */
export const LEDGER_ENTRIES_PER_ISSUER = 256;

export const LedgerOutcomeSchema = z.discriminatedUnion('status', [
  /** Its events are the ones with afterSeq < seq <= lastSeq (none when equal). */
  z.object({
    status: z.literal('accepted'),
    afterSeq: z.number().int().nonnegative(),
    lastSeq: z.number().int().nonnegative(),
  }),
  z.object({ status: z.literal('rejected'), rejection: RejectionSchema }),
  /** Waiting in the shared action queue; moves to its final outcome exactly once (ADR 0016). */
  z.object({ status: z.literal('queued'), queueId: z.number().int().positive() }),
  /** A queued command that was cancelled before it ran. */
  z.object({ status: z.literal('cancelled') }),
]);
export type LedgerOutcome = z.infer<typeof LedgerOutcomeSchema>;

export const LedgerEntrySchema = z.object({
  commandId: RuntimeIdSchema,
  /** Canonical JSON of the command's type and payload, to tell a resend from a reused id. */
  fingerprint: z.string(),
  outcome: LedgerOutcomeSchema,
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

const Entries = z.array(LedgerEntrySchema).max(LEDGER_ENTRIES_PER_ISSUER);

export const CommandLedgerSchema = z.object({
  players: z.record(RuntimeIdSchema, Entries),
  gm: Entries,
  system: Entries.default([]),
});
export type CommandLedger = z.infer<typeof CommandLedgerSchema>;

export function emptyLedger(): CommandLedger {
  return { players: {}, gm: [], system: [] };
}

function entriesOf(ledger: CommandLedger, issuer: Issuer): readonly LedgerEntry[] {
  switch (issuer.kind) {
    case 'player':
      return ledger.players[issuer.playerId] ?? [];
    case 'gm':
      return ledger.gm;
    case 'system':
      return ledger.system;
  }
}

function withEntries(ledger: CommandLedger, issuer: Issuer, entries: LedgerEntry[]): CommandLedger {
  switch (issuer.kind) {
    case 'player':
      return { ...ledger, players: { ...ledger.players, [issuer.playerId]: entries } };
    case 'gm':
      return { ...ledger, gm: entries };
    case 'system':
      return { ...ledger, system: entries };
  }
}

export function findEntry(
  ledger: CommandLedger,
  issuer: Issuer,
  commandId: string,
): LedgerEntry | undefined {
  return entriesOf(ledger, issuer).find((entry) => entry.commandId === commandId);
}

/** Returns a new ledger with the entry appended for the issuer, dropping the oldest past the cap. */
export function recordEntry(
  ledger: CommandLedger,
  issuer: Issuer,
  entry: LedgerEntry,
): CommandLedger {
  const entries = [...entriesOf(ledger, issuer), entry].slice(-LEDGER_ENTRIES_PER_ISSUER);
  return withEntries(ledger, issuer, entries);
}

/**
 * Moves an entry to a new outcome (a queued command reaching its final outcome). If the entry has
 * already fallen out of the window it is appended again, so a resend still finds it.
 */
export function settleEntry(
  ledger: CommandLedger,
  issuer: Issuer,
  entry: LedgerEntry,
): CommandLedger {
  const entries = entriesOf(ledger, issuer);
  const index = entries.findIndex((existing) => existing.commandId === entry.commandId);
  if (index === -1) return recordEntry(ledger, issuer, entry);
  const next = [...entries];
  next[index] = entry;
  return withEntries(ledger, issuer, next);
}

/**
 * Applies one journaled ledger change: replaces the issuer's entry with the same id or appends
 * it. Recovery uses this to replay ledger-only journal entries (ADR 0017).
 */
export function applyLedgerChange(
  ledger: CommandLedger,
  change: { readonly issuer: Issuer; readonly entry: LedgerEntry },
): CommandLedger {
  return settleEntry(ledger, change.issuer, change.entry);
}

export function commandFingerprint(command: Command): string {
  return canonicalJson({ type: command.type, payload: command.payload });
}

/** JSON with object keys sorted at every level, so equal values give equal strings. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : inner,
  );
}

/** Problems that make a restored ledger inconsistent with the state it was saved with. */
export function ledgerProblems(
  ledger: CommandLedger,
  playerIds: ReadonlySet<string>,
  lastSeq: number,
): string[] {
  const problems: string[] = [];
  const check = (owner: string, entries: readonly LedgerEntry[]): void => {
    const seen = new Set<string>();
    for (const entry of entries) {
      if (seen.has(entry.commandId))
        problems.push(`Command ledger for ${owner} repeats command ${entry.commandId}`);
      seen.add(entry.commandId);
      const { outcome } = entry;
      if (
        outcome.status === 'accepted' &&
        (outcome.afterSeq > outcome.lastSeq || outcome.lastSeq > lastSeq)
      ) {
        problems.push(`Command ledger for ${owner} has impossible events for ${entry.commandId}`);
      }
    }
  };
  for (const [playerId, entries] of Object.entries(ledger.players)) {
    if (!playerIds.has(playerId)) problems.push(`Command ledger names unknown player ${playerId}`);
    check(`player ${playerId}`, entries);
  }
  check('the GM', ledger.gm);
  check('the system', ledger.system);
  return problems;
}
