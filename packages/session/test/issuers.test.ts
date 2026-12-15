import { describe, expect, it } from 'vitest';
import { authorizeIssuer, GM_ISSUER, playerIssuer, type IssuerPolicy } from '../src';
import { fixtureSession, move, selectGm } from './helpers';

const host = playerIssuer('host');
const guest = playerIssuer('guest');

describe('issuer policies (F3)', () => {
  const gmOnly: IssuerPolicy = { gm: true };
  const hostOnly: IssuerPolicy = { player: 'host' };
  const anyone: IssuerPolicy = { player: 'any', gm: true };

  it('keeps GM authority separate from being the host', () => {
    const session = fixtureSession();
    session.submit(host, selectGm('alpha'), 0);
    const state = session.getState();
    expect(authorizeIssuer(gmOnly, host, state)).toEqual({ ok: false, reason: 'not-permitted' });
    expect(authorizeIssuer(gmOnly, guest, state)).toEqual({ ok: false, reason: 'not-permitted' });
    expect(authorizeIssuer(gmOnly, GM_ISSUER, state)).toEqual({ ok: true });
    expect(authorizeIssuer(hostOnly, GM_ISSUER, state)).toEqual({
      ok: false,
      reason: 'not-permitted',
    });
    expect(authorizeIssuer(hostOnly, host, state)).toEqual({ ok: true });
    expect(authorizeIssuer(hostOnly, guest, state)).toEqual({ ok: false, reason: 'not-permitted' });
    expect(authorizeIssuer(anyone, guest, state)).toEqual({ ok: true });
  });

  it('accepts the GM issuer only while a GM is selected', () => {
    const state = fixtureSession().getState();
    expect(authorizeIssuer(gmOnly, GM_ISSUER, state)).toEqual({ ok: false, reason: 'no-gm' });
  });

  it('rejects unknown players before anything else', () => {
    const state = fixtureSession().getState();
    expect(authorizeIssuer(anyone, playerIssuer('stranger'), state)).toEqual({
      ok: false,
      reason: 'unknown-player',
    });
  });

  it('does not let the GM issue player commands', () => {
    const session = fixtureSession();
    session.submit(host, selectGm('alpha'), 0);
    const seq = session.getState().lastSeq;
    for (const command of [move('hero-1', 3, 3), selectGm('beta')]) {
      expect(session.submit(GM_ISSUER, command, 0)).toMatchObject({
        outcome: 'rejected',
        rejection: { code: 'not-authorized' },
      });
    }
    expect(session.getState().lastSeq).toBe(seq);
  });

  it('records who issued each event', () => {
    const session = fixtureSession();
    session.submit(guest, move('hero-2', 3, 3), 0);
    expect(session.getEventLog().map((recorded) => recorded.issuer)).toEqual([guest]);
  });
});
