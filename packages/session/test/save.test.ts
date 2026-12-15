import { describe, expect, it } from 'vitest';
import { createSaveFile, playerIssuer, restoreSession } from '../src';
import { fixtureContent, fixtureSession, move, selectGm } from './helpers';

describe('save and load', () => {
  it('round-trips state, event history and RNG through JSON', () => {
    const session = fixtureSession(77);
    session.submit(playerIssuer('host'), selectGm('beta'), 0);
    session.submit(playerIssuer('host'), move('hero-1', 5, 2), 0);
    const json = JSON.stringify(createSaveFile(session));

    const restored = restoreSession(JSON.parse(json), fixtureContent());
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getState()).toEqual(session.getState());
    expect(restored.session.getEventLog()).toEqual(session.getEventLog());
    expect(restored.session.projectFor('guest')).toEqual(session.projectFor('guest'));
    // Play continues with correct sequence numbers.
    const next = restored.session.submit(playerIssuer('guest'), move('hero-2', 3, 3), 0);
    expect(next.outcome === 'accepted' && next.events[0]?.event.seq).toBe(4);
  });

  it('rejects corrupted saves with readable problems', () => {
    const save = createSaveFile(fixtureSession());
    const broken = { ...save, state: { ...save.state, lastSeq: -1 } };
    const result = restoreSession(broken, fixtureContent());
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems.join()).toContain('lastSeq');
  });

  it('rejects saves that reference content that is not installed', () => {
    const save = createSaveFile(fixtureSession());
    const result = restoreSession(
      { ...save, state: { ...save.state, adventureId: 'missing' } },
      fixtureContent(),
    );
    expect(!result.ok && result.problems[0]).toContain('missing');
  });

  it('rejects saves from a newer, unknown format version', () => {
    const save = createSaveFile(fixtureSession());
    expect(restoreSession({ ...save, schemaVersion: 4 }, fixtureContent()).ok).toBe(false);
  });
});
