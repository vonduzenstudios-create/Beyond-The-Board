import { describe, expect, it } from 'vitest';
import { createInitialState, createWorld, playerIssuer, SessionStateSchema } from '../src';
import { applyEvent } from '../src/reducers';
import { fixtureContent, fixtureSession, move, selectGm } from './helpers';

describe('initial state', () => {
  it('starts with the party knowing its own room and what it can see through doorways', () => {
    const session = fixtureSession();
    expect(session.getState().knowledge.party?.revealedRegions).toEqual({ cave: ['arch', 'hall'] });
    expect(SessionStateSchema.safeParse(session.getState()).success).toBe(true);
  });

  it('refuses invalid player setups', () => {
    const world = createWorld(fixtureContent(), 'test-dungeon');
    const base = { sessionId: 's', seed: 1 };
    expect(() => createInitialState(world, { ...base, players: [] })).toThrow();
    expect(() =>
      createInitialState(world, {
        ...base,
        players: [{ playerId: 'p', displayName: 'P', characterIds: [] }],
      }),
    ).toThrow(/host/);
    expect(() =>
      createInitialState(world, {
        ...base,
        players: [{ playerId: 'p', displayName: 'P', isHost: true, characterIds: ['goblin'] }],
      }),
    ).toThrow(/party/);
  });
});

describe('projection', () => {
  it('shows only revealed regions and visible creatures', () => {
    const view = fixtureSession().projectFor('host');
    expect(view.location.map.rows).toEqual([
      '###########',
      '#AAAA######',
      '#AAAAB#####',
      '#AAAA######',
      '###########',
      '###########',
    ]);
    expect(view.creatures.map((c) => c.entityId)).toEqual(['guard', 'hero-1', 'hero-2']);
  });

  it('never includes the RNG state, secret regions or unseen creatures', () => {
    const session = fixtureSession(987654);
    const serialized = JSON.stringify(session.projectFor('host'));
    for (const secret of [
      'vault',
      'lurker',
      'goblin',
      'rng',
      ...session.getState().rng.map(String),
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });
});

describe('SelectGameMaster', () => {
  it('lets the host choose and applies that GM’s default settings', () => {
    const session = fixtureSession();
    const result = session.submit(playerIssuer('host'), selectGm('beta'), 0);
    expect(result.outcome).toBe('accepted');
    const view = session.projectFor('guest');
    expect(view.gameMasterId).toBe('beta');
    expect(view.campaignSettings.effective.difficulty).toBe('hard');
  });

  it('rejects non-hosts, unknown GMs and no-op changes', () => {
    const session = fixtureSession();
    expect(session.submit(playerIssuer('guest'), selectGm('beta'), 0)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
    expect(session.submit(playerIssuer('host'), selectGm('zeta'), 0)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'unknown-target' },
    });
    session.submit(playerIssuer('host'), selectGm('alpha'), 0);
    expect(session.submit(playerIssuer('host'), selectGm('alpha'), 0)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'no-change' },
    });
  });

  it('keeps host overrides when the GM changes', () => {
    const session = fixtureSession();
    session.submit(
      playerIssuer('host'),
      {
        id: 'settings-1',
        type: 'ChangeCampaignSettings',
        payload: { overrides: { difficulty: 'story' } },
      },
      0,
    );
    session.submit(playerIssuer('host'), selectGm('beta'), 0);
    const settings = session.projectFor('host').campaignSettings;
    expect(settings.effective.difficulty).toBe('story');
    expect(settings.effective.narrativeTone).toBe('dark');
  });
});

describe('MoveCharacter', () => {
  it('moves along a valid path and reveals what the character can now see', () => {
    const session = fixtureSession();
    const result = session.submit(playerIssuer('host'), move('hero-1', 5, 2), 0);
    expect(result.outcome).toBe('accepted');
    if (result.outcome !== 'accepted') return;
    expect(result.events.map((e) => e.event.type)).toEqual(['CreatureMoved', 'RegionsRevealed']);
    const moved = result.events[0]?.event;
    expect(moved?.type === 'CreatureMoved' && moved.payload.to).toEqual({ x: 3300, y: 0, z: 1500 });
    const view = session.projectFor('host');
    expect(view.creatures.map((c) => c.entityId)).toEqual(['goblin', 'guard', 'hero-1', 'hero-2']);
    expect(JSON.stringify(view)).not.toContain('lurker');
  });

  it('rejects moving a character you do not control', () => {
    const session = fixtureSession();
    expect(session.submit(playerIssuer('guest'), move('hero-1', 3, 3), 0)).toMatchObject({
      rejection: { code: 'not-authorized' },
    });
    expect(session.submit(playerIssuer('host'), move('goblin', 7, 2), 0)).toMatchObject({
      rejection: { code: 'not-authorized' },
    });
    expect(session.submit(playerIssuer('host'), move('nobody', 1, 1), 0)).toMatchObject({
      rejection: { code: 'unknown-target' },
    });
  });

  it('rejects unexplored or solid destinations, including the secret vault', () => {
    const session = fixtureSession();
    expect(session.submit(playerIssuer('host'), move('hero-1', 7, 2), 0)).toMatchObject({
      rejection: { code: 'not-visible' },
    });
    expect(session.submit(playerIssuer('host'), move('hero-1', 0, 0), 0)).toMatchObject({
      rejection: { code: 'not-visible' },
    });
    session.submit(playerIssuer('host'), move('hero-1', 6, 3), 0);
    expect(session.submit(playerIssuer('host'), move('hero-1', 6, 4), 0)).toMatchObject({
      rejection: { code: 'not-visible' },
    });
  });

  it('applies SRD occupancy: pass through allies, never stop on them, never pass hostiles', () => {
    const session = fixtureSession();
    expect(session.submit(playerIssuer('host'), move('hero-1', 2, 1), 0)).toMatchObject({
      rejection: { code: 'occupied' },
    });
    // hero-1 at (1,1) can pass through hero-2 at (2,1) to reach (3,1).
    expect(session.submit(playerIssuer('host'), move('hero-1', 3, 1), 0).outcome).toBe('accepted');
    session.submit(playerIssuer('host'), move('hero-1', 5, 2), 0);
    expect(session.submit(playerIssuer('host'), move('hero-1', 8, 2), 0)).toMatchObject({
      rejection: { code: 'occupied' },
    });
  });

  it('rejects a move to where the character already stands', () => {
    expect(fixtureSession().submit(playerIssuer('host'), move('hero-1', 1, 1), 0)).toMatchObject({
      rejection: { code: 'no-change' },
    });
  });
});

describe('command pipeline', () => {
  it('numbers events in order and records their cause', () => {
    const session = fixtureSession();
    session.submit(playerIssuer('host'), selectGm('alpha'), 0);
    session.submit(playerIssuer('host'), move('hero-1', 5, 2), 0);
    const log = session.getEventLog();
    expect(log.map((r) => r.event.seq)).toEqual([1, 2, 3]);
    expect(
      log.every(
        (r) => r.issuer.kind === 'player' && r.issuer.playerId === 'host' && r.event.causedBy,
      ),
    ).toBe(true);
  });

  it('rebuilds the same state by replaying the event log from the initial state', () => {
    const session = fixtureSession(5);
    const initial = session.getState();
    session.submit(playerIssuer('host'), selectGm('beta'), 0);
    session.submit(playerIssuer('host'), move('hero-1', 5, 2), 0);
    session.submit(playerIssuer('guest'), move('hero-2', 4, 3), 0);
    const replayed = session
      .getEventLog()
      .reduce((state, recorded) => applyEvent(state, recorded.event), initial);
    expect(replayed).toEqual(session.getState());
  });

  it('rejects commands from unknown players', () => {
    expect(
      fixtureSession().submit(playerIssuer('stranger'), move('hero-1', 3, 3), 0),
    ).toMatchObject({
      rejection: { code: 'not-authorized' },
    });
  });
});
