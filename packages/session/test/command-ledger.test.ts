import type { Command } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  createSaveFile,
  GM_ISSUER,
  LEDGER_ENTRIES_PER_ISSUER,
  playerIssuer,
  restoreSession,
  type GameSession,
} from '../src';
import { fixtureContent, fixtureSession, move, selectGm } from './helpers';

const host = playerIssuer('host');
const guest = playerIssuer('guest');

function saveAndRestore(session: GameSession): GameSession {
  const restored = restoreSession(
    JSON.parse(JSON.stringify(createSaveFile(session))),
    fixtureContent(),
  );
  if (!restored.ok) throw new Error(restored.problems.join('\n'));
  return restored.session;
}

const moveWithId = (id: string, characterId: string, col: number, row: number): Command => ({
  id,
  type: 'MoveCharacter',
  payload: { characterId, destination: { col, row } },
});

describe('command ledger: duplicates (F2)', () => {
  it('replays the original accepted outcome and applies nothing again', () => {
    const session = fixtureSession();
    const command = move('hero-1', 5, 2);
    const first = session.submit(host, command, 0);
    expect(first.outcome).toBe('accepted');
    const state = session.getState();
    const logLength = session.getEventLog().length;

    expect(session.submit(host, command, 0)).toEqual({
      outcome: 'duplicate',
      original: { status: 'accepted', afterSeq: 0, lastSeq: 2 },
      batches: [],
    });
    expect(session.getState()).toBe(state);
    expect(session.getEventLog()).toHaveLength(logLength);
  });

  it('replays the original rejection even after the state would now allow the command', () => {
    const session = fixtureSession();
    // hero-2 stands on (2,1), so hero-1 cannot stop there.
    const blocked = moveWithId('c-1', 'hero-1', 2, 1);
    expect(session.submit(host, blocked, 0)).toMatchObject({ rejection: { code: 'occupied' } });
    expect(session.submit(guest, move('hero-2', 3, 3), 0).outcome).toBe('accepted');

    expect(session.submit(host, blocked, 0)).toEqual({
      outcome: 'duplicate',
      original: {
        status: 'rejected',
        rejection: { code: 'occupied', message: 'Another creature is in that space.' },
      },
      batches: [],
    });
    // A new id for the same intent is a new command.
    expect(session.submit(host, moveWithId('c-2', 'hero-1', 2, 1), 0).outcome).toBe('accepted');
  });

  it('rejects reuse of a command id with a different payload and keeps the original record', () => {
    const session = fixtureSession();
    expect(session.submit(host, moveWithId('c-1', 'hero-1', 3, 3), 0).outcome).toBe('accepted');
    const seq = session.getState().lastSeq;

    expect(session.submit(host, moveWithId('c-1', 'hero-1', 4, 1), 0)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'command-id-conflict' },
    });
    expect(
      session.submit(
        host,
        {
          id: 'c-1',
          type: 'SelectGameMaster',
          payload: { gameMasterId: 'beta' },
        },
        0,
      ),
    ).toMatchObject({ rejection: { code: 'command-id-conflict' } });
    expect(session.getState().lastSeq).toBe(seq);
    expect(session.submit(host, moveWithId('c-1', 'hero-1', 3, 3), 0).outcome).toBe('duplicate');
  });

  it('treats the same payload with keys in another order as the same command', () => {
    const session = fixtureSession();
    session.submit(host, moveWithId('c-1', 'hero-1', 3, 3), 0);
    const reordered = {
      payload: { destination: { row: 3, col: 3 }, characterId: 'hero-1' },
      type: 'MoveCharacter',
      id: 'c-1',
    } as Command;
    expect(session.submit(host, reordered, 0).outcome).toBe('duplicate');
  });

  it('scopes command ids to their issuer', () => {
    const session = fixtureSession();
    expect(session.submit(host, moveWithId('same', 'hero-1', 3, 3), 0).outcome).toBe('accepted');
    expect(session.submit(guest, moveWithId('same', 'hero-2', 4, 1), 0).outcome).toBe('accepted');
    // The GM's ids are a separate space too.
    session.submit(host, selectGm('alpha'), 0);
    expect(session.submit(GM_ISSUER, moveWithId('same', 'hero-1', 5, 2), 0)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
    expect(session.submit(host, moveWithId('same', 'hero-1', 3, 3), 0).outcome).toBe('duplicate');
  });

  it('keeps a bounded number of entries per issuer without evicting other issuers', () => {
    const session = fixtureSession();
    const guestCommand = moveWithId('guest-1', 'hero-2', 3, 3);
    session.submit(guest, guestCommand, 0);
    // Rejected commands are recorded too, which makes it cheap to fill the host's ledger.
    for (let i = 0; i <= LEDGER_ENTRIES_PER_ISSUER; i += 1)
      session.submit(host, moveWithId(`h-${i}`, 'hero-1', 0, 0), 0);

    const ledger = session.getCommandLedger();
    expect(ledger.players['host']).toHaveLength(LEDGER_ENTRIES_PER_ISSUER);
    expect(ledger.players['host']?.[0]?.commandId).toBe('h-1');
    expect(session.submit(guest, guestCommand, 0).outcome).toBe('duplicate');
  });
});

describe('command ledger: save, load and recovery (F1)', () => {
  it('recognizes a command resent after a restore and does not apply it twice', () => {
    const session = fixtureSession();
    const command = move('hero-1', 5, 2);
    session.submit(host, command, 0);
    const restored = saveAndRestore(session);
    const state = restored.getState();

    expect(restored.submit(host, command, 0)).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'accepted' },
    });
    expect(restored.getState()).toBe(state);
    expect(restored.getEventLog()).toEqual(session.getEventLog());
  });

  it('keeps recorded rejections and GM entries through a restore', () => {
    const session = fixtureSession();
    const blocked = moveWithId('c-1', 'hero-1', 2, 1);
    session.submit(host, blocked, 0);
    session.submit(host, selectGm('alpha'), 0);
    const gmCommand = moveWithId('gm-adjudication-1', 'hero-1', 3, 3);
    session.submit(GM_ISSUER, gmCommand, 0);

    const restored = saveAndRestore(session);
    expect(restored.getCommandLedger()).toEqual(session.getCommandLedger());
    expect(restored.submit(host, blocked, 0)).toMatchObject({
      original: { status: 'rejected', rejection: { code: 'occupied' } },
    });
    expect(restored.submit(GM_ISSUER, gmCommand, 0)).toMatchObject({ outcome: 'duplicate' });
  });

  it('refuses a save whose ledger contradicts its state', () => {
    const session = fixtureSession();
    session.submit(host, move('hero-1', 3, 3), 0);
    const save = createSaveFile(session);
    const entry = save.commandLedger.players['host']?.[0];
    if (!entry) throw new Error('expected a ledger entry');

    const futureSeq = {
      ...save,
      commandLedger: {
        ...save.commandLedger,
        players: {
          host: [{ ...entry, outcome: { status: 'accepted', afterSeq: 0, lastSeq: 99 } }],
        },
      },
    };
    const unknownPlayer = {
      ...save,
      commandLedger: { ...save.commandLedger, players: { stranger: [entry] } },
    };
    const repeated = {
      ...save,
      commandLedger: { ...save.commandLedger, players: { host: [entry, entry] } },
    };
    for (const broken of [futureSeq, unknownPlayer, repeated])
      expect(restoreSession(broken, fixtureContent()).ok).toBe(false);
  });

  it('loads a version 1 save, converting issuers and starting with an empty ledger', () => {
    const session = fixtureSession();
    session.submit(host, move('hero-1', 3, 3), 0);
    const current = createSaveFile(session);
    const { commandLedger: _ledger, ...rest } = current;
    const v1 = {
      ...rest,
      schemaVersion: 1,
      events: current.events.map((recorded) => ({ ...recorded, issuer: 'host' })),
    };

    const restored = restoreSession(v1, fixtureContent());
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getEventLog()).toEqual(session.getEventLog());
    expect(restored.session.getCommandLedger()).toEqual({ players: {}, gm: [], system: [] });
  });
});
