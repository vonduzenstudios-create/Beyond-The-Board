import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ServerMessage,
} from '@btb/protocol';
import { createSessionHost, GM_ISSUER, playerIssuer, type GameSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { durableSession, SessionHaltedError } from '../src/durable-session';
import {
  createStoredSession,
  openStoredSession,
  sessionHolder,
  type StoreOptions,
} from '../src/session-store';
import {
  FaultyFiles,
  fixtureContent,
  freshSession,
  move,
  selectGm,
  tempSessionDir,
} from './helpers';

const content = fixtureContent();
const host = playerIssuer('host');
const guest = playerIssuer('guest');

function create(dir: string, options: Partial<StoreOptions> = {}) {
  const opened = createStoredSession(dir, freshSession(content), { content, ...options });
  if (!opened.ok) throw new Error(opened.problems.join('\n'));
  return { durable: durableSession(opened.session, opened.store), store: opened.store };
}

function recover(dir: string, options: Partial<StoreOptions> = {}) {
  const opened = openStoredSession(dir, { content, ...options });
  if (!opened.ok) throw new Error(opened.problems.join('\n'));
  return opened;
}

function expectSameSession(actual: GameSession, expected: GameSession): void {
  expect(actual.getState()).toEqual(expected.getState());
  expect(actual.getCommandLedger()).toEqual(expected.getCommandLedger());
  expect(actual.getEventLog()).toEqual(expected.getEventLog());
}

function ledgerIds(session: GameSession): string[] {
  return (session.getCommandLedger().players['host'] ?? []).map((entry) => entry.commandId);
}

function segmentPath(dir: string): string {
  const name = readdirSync(dir).find((n) => n.startsWith('journal-'));
  return join(dir, name!);
}

function lines(dir: string): string[] {
  return readFileSync(segmentPath(dir), 'utf8').split('\n').filter(Boolean);
}

describe('journal recovery (ADR 0017 section 2)', () => {
  it.each(['snapshot', 'journal'])(
    'chooses free floor after all moves for a retired %s position',
    (origin) => {
      const dir = tempSessionDir();
      const { durable, store } = create(dir);
      // The old map allowed a stop on the newly furnished square. The other hero
      // later takes its closest available neighbour, which must remain theirs.
      if (origin === 'journal')
        expect(durable.submit(host, move('hero-1', 1, 3), 0).outcome).toBe('accepted');
      expect(durable.submit(guest, move('hero-2', 1, 2), 1).outcome).toBe('accepted');
      store.close();
      const updated = fixtureContent();
      const map = updated.adventures.get('test-dungeon')!.locations[0]!.map;
      const row = origin === 'snapshot' ? 1 : 3;
      map.layout[row] = '##AAA#CCCC#';
      map.formerFloor = { A: [[1, row]] };
      const { session, store: reopened } = recover(dir, { content: updated });
      try {
        const players = session.getState().creatures;
        expect(players['hero-2']!.position).toEqual(
          durable.getState().creatures['hero-2']!.position,
        );
        expect(players['hero-1']!.position).toMatchObject({ x: 1500, z: row * 600 + 300 });
        expect(session.getEventLog()).toEqual(durable.getEventLog());
        expect(session.getCommandLedger()).toEqual(durable.getCommandLedger());
      } finally {
        reopened.close();
      }
    },
  );
  it('recovers ledger-only entries between accepted ones, each at its own journal position', () => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir);
    const blocked1 = move('hero-1', 2, 1, 'blocked-1');
    const blocked2 = move('hero-1', 2, 1, 'blocked-2');
    durable.submit(host, move('hero-1', 3, 3), 0);
    expect(durable.submit(host, blocked1, 0)).toMatchObject({ outcome: 'rejected' });
    expect(durable.submit(host, blocked2, 0)).toMatchObject({ outcome: 'rejected' });
    expect(durable.submit(host, blocked1, 0)).toMatchObject({ outcome: 'duplicate' });
    durable.submit(host, move('hero-1', 5, 2), 0);
    const lastSeq = durable.getState().lastSeq;
    // Four entries: two accepted with events, two rejections with none. The duplicate wrote nothing.
    expect(store.journalPos).toBe(4);
    const entries = lines(dir).map((line) => JSON.parse(line.slice(9)) as { journalPos: number });
    expect(entries.map((e) => e.journalPos)).toEqual([1, 2, 3, 4]);
    store.close();

    const recovered = recover(dir);
    expect(recovered.recovered.entries).toBe(4);
    expectSameSession(recovered.session, durable);
    expect(recovered.session.getState().lastSeq).toBe(lastSeq);
    // A command refused before the crash is not accepted on a resend after it.
    expect(recovered.session.submit(host, blocked2, 0)).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'rejected', rejection: { code: 'occupied' } },
    });
    recovered.store.close();
  });

  it('journals every batch of one submission in one entry and recovers queued outcomes', () => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir);
    let clock = 1_000_000;
    const sessionHost = createSessionHost(durable, {
      onInternalError: (error) => {
        throw error;
      },
      now: () => clock,
    });
    // Both players stay connected, so only the deadlines below end the adjudication.
    sessionHost.connect('host', () => undefined);
    sessionHost.connect('guest', () => undefined);
    sessionHost.submitAs(host, selectGm('alpha'));
    const declared = durable.submit(
      host,
      {
        id: 'intent-1',
        type: 'DeclareIntent',
        payload: { actorId: 'hero-1', intentType: 'improvise', targetIds: [], text: 'I listen.' },
      },
      clock,
    );
    expect(declared.outcome).toBe('accepted');
    expect(
      durable.submit(
        guest,
        {
          id: 'queued-1',
          type: 'DeclareIntent',
          payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
        },
        clock,
      ).outcome,
    ).toBe('queued');
    // Let every deadline pass: the system ends the adjudication and the next intent runs.
    for (let i = 0; i < 5 && durable.getState().attention !== null; i += 1) {
      clock += 10 * 60_000;
      sessionHost.tick();
    }
    expect(durable.getState().attention).toBeNull();
    const queuedEntry = durable.getCommandLedger().players['guest']![0]!;
    expect(queuedEntry.outcome.status).not.toBe('queued');
    const multi = lines(dir)
      .map((line) => JSON.parse(line.slice(9)) as { batches: unknown[] })
      .find((entry) => entry.batches.length > 1);
    expect(multi).toBeDefined();
    store.close();

    const recovered = recover(dir);
    expectSameSession(recovered.session, durable);
    recovered.store.close();
  });

  it('continues across snapshots and removes superseded files', () => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir, { snapshotEvery: 3 });
    const cells: [number, number][] = [
      [3, 3],
      [5, 2],
      [3, 3],
      [5, 2],
      [3, 3],
      [5, 2],
      [3, 3],
    ];
    for (const [col, row] of cells) durable.submit(host, move('hero-1', col, row), 0);
    durable.submit(GM_ISSUER, move('hero-1', 2, 1, 'gm-rejected'), 0);
    expect(store.journalPos).toBe(8);
    expect(readdirSync(dir).sort()).toEqual([
      'journal-000000000006.jsonl',
      'lock',
      'snapshot-000000000006.json',
    ]);
    store.close();

    const recovered = recover(dir, { snapshotEvery: 3 });
    expect(recovered.recovered.entries).toBe(2);
    expectSameSession(recovered.session, durable);
    expect(recovered.store.journalPos).toBe(8);
    recovered.store.close();
  });

  it('discards a torn final entry, cuts it off, and appends cleanly after it', () => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir);
    durable.submit(host, move('hero-1', 3, 3), 0);
    store.close();
    const good = statSync(segmentPath(dir)).size;
    appendFileSync(segmentPath(dir), '0badc0de {"format":"beyond-the-board-jour');

    const first = recover(dir);
    expect(first.recovered).toEqual({ entries: 1, tornBytes: 41 });
    expect(statSync(segmentPath(dir)).size).toBe(good);
    const resumed = durableSession(first.session, first.store);
    resumed.submit(host, move('hero-1', 5, 2), 0);
    first.store.close();

    const second = recover(dir);
    expect(second.recovered).toEqual({ entries: 2, tornBytes: 0 });
    expectSameSession(second.session, resumed);
    second.store.close();
  });

  it('refuses to open a journal with a corrupt entry before the last one', () => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir);
    durable.submit(host, move('hero-1', 3, 3), 0);
    durable.submit(host, move('hero-1', 5, 2), 0);
    store.close();
    const text = readFileSync(segmentPath(dir), 'utf8');
    writeFileSync(segmentPath(dir), text.replace('"seq":1', '"seq":7'));
    const opened = openStoredSession(dir, { content });
    expect(opened).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/corrupt \(checksum mismatch\)/)],
    });
  });

  it('refuses snapshots that break invariants, listing every violation', () => {
    const dir = tempSessionDir();
    const { store } = create(dir);
    store.close();
    const path = join(dir, 'snapshot-000000000000.json');
    const snapshot = JSON.parse(readFileSync(path, 'utf8')) as {
      save: {
        state: Record<string, unknown> & { creatures: Record<string, Record<string, unknown>> };
      };
    };
    const { state } = snapshot.save;
    state.creatures['hero-2']!['position'] = state.creatures['hero-1']!['position'];
    state.creatures['hero-1']!['controlledBy'] = 'nobody';
    state['lastSeq'] = 5;
    writeFileSync(path, JSON.stringify(snapshot));

    const opened = openStoredSession(dir, { content });
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(opened.problems.length).toBeGreaterThanOrEqual(3);
    expect(opened.problems.join('\n')).toMatch(/nobody/);
    expect(opened.problems.join('\n')).toMatch(/event log ends at 0 but the state is at 5/);
  });

  it('takes over a lock left by a process that has stopped', () => {
    const dir = tempSessionDir();
    const { store } = create(dir);
    store.close();
    const stopped = spawnSync(process.execPath, ['-e', '']).pid;
    writeFileSync(join(dir, 'lock'), String(stopped));
    expect(sessionHolder(dir)).toBeUndefined();
    const opened = recover(dir);
    expect(readFileSync(join(dir, 'lock'), 'utf8')).toBe(String(process.pid));
    opened.store.close();
  });

  it('refuses a session another running process has open', () => {
    const dir = tempSessionDir();
    const { store } = create(dir);
    store.close();
    writeFileSync(join(dir, 'lock'), String(process.ppid));
    expect(sessionHolder(dir)).toBe(process.ppid);
    expect(openStoredSession(dir, { content })).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/is open in process/)],
    });
  });
});

/** A client of the session host that records what it receives. */
class Client {
  readonly inbox: ServerMessage[] = [];
  receive = (raw: string): void => {
    const decoded = decodeServerMessage(raw);
    if (!decoded.success) throw new Error(`Invalid message: ${raw}`);
    this.inbox.push(decoded.data);
  };
  results() {
    return this.inbox.filter((m) => m.type === 'command-result');
  }
}

describe('kill-and-recover at each commit point (ADR 0017 section 1)', () => {
  function hostedRun() {
    const dir = tempSessionDir();
    const files = new FaultyFiles();
    const { durable, store } = create(dir, { openFile: files.open });
    const errors: unknown[] = [];
    const sessionHost = createSessionHost(durable, {
      onInternalError: (error) => errors.push(error),
      now: () => 0,
    });
    const client = new Client();
    const connection = sessionHost.connect('host', client.receive);
    const send = (command: Command): void =>
      connection.receive(encodeMessage({ type: 'command', command }));
    const acknowledged = new Set<string>();
    // Everything acknowledged before the crash.
    const ack = (): void => {
      for (const result of client.results()) acknowledged.add(result.commandId);
    };
    return { dir, files, durable, store, errors, client, send, ack, acknowledged };
  }

  it('a failure before the append: not acknowledged, not applied, not recovered', () => {
    const run = hostedRun();
    run.send(move('hero-1', 3, 3, 'm-1'));
    run.files.failAt = 'append';
    run.send(move('hero-1', 5, 2, 'm-2'));
    run.ack();
    expect(run.client.results().at(-1)).toMatchObject({
      commandId: 'm-2',
      outcome: 'rejected',
      rejection: { code: 'internal-error' },
    });
    const recovered = recover(run.dir);
    expectSameSession(recovered.session, run.durable);
    expect(ledgerIds(recovered.session)).toEqual(['m-1']);
    // The session refuses everything after a storage failure.
    expect(run.durable.haltedBy).not.toBeNull();
    expect(() => run.durable.submit(host, move('hero-1', 4, 4), 0)).toThrow(SessionHaltedError);
  });

  it('written but not flushed, lost by a power cut: absent after recovery', () => {
    const run = hostedRun();
    run.send(move('hero-1', 3, 3, 'm-1'));
    const before = statSync(segmentPath(run.dir)).size;
    run.files.failAt = 'flush';
    run.send(move('hero-1', 5, 2, 'm-2'));
    run.ack();
    expect(run.client.results().at(-1)).toMatchObject({ commandId: 'm-2', outcome: 'rejected' });
    run.store.close();
    truncateSync(segmentPath(run.dir), before);

    const recovered = recover(run.dir);
    expect(recovered.recovered.entries).toBe(1);
    expect(ledgerIds(recovered.session)).toEqual(['m-1']);
    recovered.store.close();
  });

  it('written but not flushed, kept by the OS: present, and a resend gets its outcome once', () => {
    const run = hostedRun();
    run.send(move('hero-1', 3, 3, 'm-1'));
    run.files.failAt = 'flush';
    const m2 = move('hero-1', 5, 2, 'm-2');
    run.send(m2);
    run.store.close();

    const recovered = recover(run.dir);
    const session = durableSession(recovered.session, recovered.store);
    const seq = session.getState().lastSeq;
    expect(ledgerIds(session)).toEqual(['m-1', 'm-2']);
    const resent = session.submit(host, m2, 0);
    expect(resent).toMatchObject({ outcome: 'duplicate', original: { status: 'accepted' } });
    expect(session.getState().lastSeq).toBe(seq);
    recovered.store.close();
  });

  it('flushed but the process died before acknowledging: present, resend is answered from the ledger', () => {
    const run = hostedRun();
    run.send(move('hero-1', 3, 3, 'm-1'));
    // The durable commit happens, then the process dies before the host sends anything.
    const m2 = move('hero-1', 5, 2, 'm-2');
    run.durable.submit(host, m2, 0);
    run.ack();
    expect(run.acknowledged.has('m-2')).toBe(false);
    run.store.close();

    const recovered = recover(run.dir);
    expectSameSession(recovered.session, run.durable);
    const client = new Client();
    const connection = createSessionHost(durableSession(recovered.session, recovered.store), {
      onInternalError: (error) => {
        throw error;
      },
    }).connect('host', client.receive);
    connection.receive(encodeMessage({ type: 'command', command: m2 }));
    expect(client.results()).toEqual([
      { type: 'command-result', commandId: 'm-2', outcome: 'accepted', replayed: true },
    ]);
    recovered.store.close();
  });

  it('every acknowledged command is present after a crash at any later point', () => {
    for (const failAt of ['append', 'flush'] as const) {
      const run = hostedRun();
      run.send(selectGm('alpha', 'gm-1'));
      run.send(move('hero-1', 2, 1, 'blocked'));
      run.send(move('hero-1', 3, 3, 'm-1'));
      run.ack();
      run.files.failAt = failAt;
      run.send(move('hero-1', 5, 2, 'm-2'));
      run.store.close();

      const recovered = recover(run.dir);
      const ids = ledgerIds(recovered.session);
      for (const id of run.acknowledged) expect(ids).toContain(id);
      // The unacknowledged command: absent if it never reached the file, present once if the
      // OS kept bytes that were written but not flushed.
      expect(ids.filter((id) => id === 'm-2')).toHaveLength(failAt === 'append' ? 0 : 1);
      recovered.store.close();
    }
  });
});

it.each([false, true])(
  'checkpoints a split before any new street moves, with old journal %s',
  (journal) => {
    const dir = tempSessionDir();
    const { durable, store } = create(dir);
    if (journal) expect(durable.submit(host, move('hero-1', 1, 2), 1).outcome).toBe('accepted');
    store.close();
    const updated = fixtureContent();
    const levels = updated.adventures.get('test-dungeon')!.locations;
    const source = levels[0]!.id;
    levels.push({
      id: 'downstairs',
      name: 'Downstairs',
      splitFrom: source,
      map: {
        layout: ['###', '###', '###', '#B#'],
        regions: { B: { id: 'below', name: 'Below', secret: false } },
        edges: [],
      },
    });
    const first = recover(dir, { content: updated });
    const next = durableSession(first.session, first.store);
    try {
      expect(next.getState().separatedMaps).toEqual(['downstairs']);
      expect(next.submit(host, move('hero-1', 1, 3), 2).outcome).toBe('accepted');
    } finally {
      first.store.close();
    }
    const second = recover(dir, { content: updated });
    try {
      expectSameSession(second.session, next);
      expect(second.session.getState().creatures['hero-1']?.locationId).toBe(source);
    } finally {
      second.store.close();
    }
  },
);
