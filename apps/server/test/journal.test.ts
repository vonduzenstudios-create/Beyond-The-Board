import type { CommittedBatch } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { encodeEntry, journalEntry, readSegment } from '../src/journal';

const batch = (commandId: string): CommittedBatch => ({
  issuer: { kind: 'player', playerId: 'host' },
  commandId,
  at: 0,
  events: [],
  ledgerChanges: [
    {
      issuer: { kind: 'player', playerId: 'host' },
      entry: {
        commandId,
        fingerprint: '{}',
        outcome: { status: 'rejected', rejection: { code: 'occupied', message: 'Occupied.' } },
      },
    },
  ],
});

const entry = (pos: number, sessionId = 'session-1'): Buffer =>
  encodeEntry(journalEntry(sessionId, pos, 0, [batch(`c-${pos}`)]));

const expected = { sessionId: 'session-1', afterPos: 0 };

describe('journal segments', () => {
  it('reads ledger-only entries in journal position order', () => {
    const read = readSegment(Buffer.concat([entry(1), entry(2), entry(3)]), expected);
    expect(read).toMatchObject({ ok: true, tornBytes: 0 });
    if (!read.ok) return;
    expect(read.entries.map((e) => e.journalPos)).toEqual([1, 2, 3]);
    expect(read.entries[1]!.batches[0]!.events).toEqual([]);
  });

  it('starts after the snapshot position', () => {
    const read = readSegment(Buffer.concat([entry(8), entry(9)]), { ...expected, afterPos: 7 });
    expect(read.ok && read.entries.length).toBe(2);
  });

  it('discards a torn final entry and reports where the good entries end', () => {
    const good = Buffer.concat([entry(1), entry(2)]);
    const torn = entry(3).subarray(0, 40);
    const read = readSegment(Buffer.concat([good, torn]), expected);
    expect(read).toMatchObject({ ok: true, validBytes: good.length, tornBytes: torn.length });
    expect(read.ok && read.entries.length).toBe(2);
  });

  it('treats a damaged last line, or zero padding after a crash, as torn', () => {
    const good = entry(1);
    const damaged = Buffer.from(entry(2));
    damaged[20] = damaged[20]! ^ 0xff;
    expect(readSegment(Buffer.concat([good, damaged]), expected)).toMatchObject({
      ok: true,
      validBytes: good.length,
    });
    expect(readSegment(Buffer.concat([good, Buffer.alloc(64)]), expected)).toMatchObject({
      ok: true,
      validBytes: good.length,
    });
  });

  it('stops on a corrupt entry before the last one', () => {
    const damaged = Buffer.from(entry(2));
    damaged[20] = damaged[20]! ^ 0xff;
    const read = readSegment(Buffer.concat([entry(1), damaged, entry(3)]), expected);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.problems[0]).toMatch(/corrupt \(checksum mismatch\)/);
  });

  it('stops on a gap, a repeat or another session', () => {
    expect(readSegment(Buffer.concat([entry(1), entry(3)]), expected)).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/position 3 found where 2 was expected \(gap\)/)],
    });
    expect(readSegment(Buffer.concat([entry(1), entry(1)]), expected)).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/\(repeat\)/)],
    });
    expect(readSegment(entry(1, 'other'), expected)).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/belongs to session "other"/)],
    });
  });
});
