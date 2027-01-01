import { expect, it } from 'vitest';
import type { Command } from '@btb/protocol';
import { createSaveFile, playerIssuer, restoreSession } from '../src';
import { fixtureSession, move, selectGm } from './helpers';
import { Table } from './table';

it('saves and replays a host pause, refusing stale or queued work (#465)', () => {
  const session = fixtureSession(),
    replay = fixtureSession();
  const host = playerIssuer('host');
  const pause = (id: string, paused: boolean): Command => ({
    id,
    type: 'SetSessionPaused',
    payload: { paused, revision: session.getState().pauseRevision ?? 0 },
  });
  const submit = (request: Command) => {
    const result = session.submit(host, request, 1);
    for (const batch of result.batches) replay.replay(batch);
    return result;
  };
  expect(submit(pause('premature', true)).outcome).toBe('rejected');
  expect(submit(selectGm('alpha')).outcome).toBe('accepted');
  const request = pause('break', true),
    stale = pause('old', false);
  expect(submit(request).outcome).toBe('accepted');
  expect(submit(request).outcome).toBe('duplicate');
  expect(submit(pause('again', true))).toMatchObject({
    outcome: 'rejected',
    rejection: { code: 'no-change' },
  });
  expect(submit(stale)).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
  const action = move('hero-1', 5, 2);
  expect(submit(action)).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
  expect(replay.getState()).toEqual(session.getState());
  expect(replay.getCommandLedger()).toEqual(session.getCommandLedger());
  const saved: unknown = JSON.parse(JSON.stringify(createSaveFile(session)));
  const restored = restoreSession(saved, session.world.content);
  if (!restored.ok) throw Error(restored.problems.join(', '));
  const game = restored.session;
  expect(game.projectFor('guest').pausedByHost).toBe(true);
  expect(game.submit(host, move('hero-1', 5, 2), 3).outcome).toBe('rejected');
  const resume = pause('resume', false);
  expect(game.submit(host, resume, 4).outcome).toBe('accepted');
  expect(game.submit(host, action, 5)).toMatchObject({
    outcome: 'duplicate',
    original: { status: 'rejected' },
  });
  expect(game.getState().actionQueue).toEqual([]);
  expect(submit(resume).outcome).toBe('accepted');
  expect(game.getState()).toEqual(replay.getState());
  expect(game.submit(host, move('hero-1', 5, 2), 6).outcome).toBe('accepted');
});

it.each([true, false])(
  'keeps a late narration after a skip during the break, private %s (#465)',
  (personal) => {
    const t = new Table();
    const id = t.declare('guest', 'hero-2', 'improvise', [])!;
    const ref = t.start(id, 'adjudication');
    t.ok(t.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences: [] } }));
    t.ok(t.player('host', { type: 'SkipPresentation', payload: {} }));
    const change = (paused: boolean, revision = t.session.projectFor('host').pauseRevision ?? 0) =>
      t.player('host', { type: 'SetSessionPaused', payload: { revision, paused } });
    t.ok(change(true));
    const firstBreak = t.session.projectFor('host').pauseRevision!;
    expect(firstBreak).toBeGreaterThan(0);
    const later = {
      type: 'DeliverNarration' as const,
      id: 'late-text',
      payload: { adjudicationId: id, text: 'Final record.', private: personal },
    };
    t.rejected(t.player('host', later), 'not-authorized');
    t.ok(t.gm(later));
    expect(t.state.pausedByHost).toBe(true);
    expect(t.state.attention).toBeNull();
    expect(t.session.projectFor('guest').chronicle).toMatchObject([
      { adjudicationId: id, private: personal, text: 'Final record.' },
    ]);
    expect(t.session.projectFor('host').chronicle).toHaveLength(personal ? 0 : 1);
    expect(t.gm(later).outcome).toBe('duplicate');
    t.rejected(
      t.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 3 } },
      }),
      'not-now',
    );
    t.ok(change(false, firstBreak));
    t.ok(change(true));
    t.rejected(change(false, firstBreak), 'not-now');
    t.ok(change(false));
    expect(t.session.projectFor('guest').chronicle).toHaveLength(1);
  },
);
it('leaves an active ruling in progress without queuing a break (#465)', () => {
  const t = new Table();
  t.declare('host', 'hero-1', 'search', []);
  const before = t.state;
  expect(before.attention).toBeTruthy();
  expect(
    t.player('host', {
      type: 'SetSessionPaused',
      payload: { paused: true, revision: before.pauseRevision ?? 0 },
    }),
  ).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
  expect(t.state).toEqual(before);
});

it('retains host check settings through initial selection, save, replay and restoration of defaults', () => {
  const session = fixtureSession(),
    replay = fixtureSession();
  const host = playerIssuer('host');
  const overrides = {
    difficulty: 'hard',
    dcVisibility: 'always-hidden',
    rollTimeoutSeconds: 0,
    verbosity: 'concise',
  } as const;
  const command: Command = {
    id: 'campaign-preferences',
    type: 'ChangeCampaignSettings',
    payload: { overrides },
  };
  const guest = session.submit(playerIssuer('guest'), command, 1);
  expect(guest).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-authorized' } });
  for (const batch of guest.batches) replay.replay(batch);
  expect(session.projectFor('host').campaignSettings.overrides).toEqual({});
  const choice = selectGm('alpha');
  for (const request of [command, choice]) {
    const result = session.submit(host, request, 2);
    expect(result.outcome).toBe('accepted');
    for (const batch of result.batches) replay.replay(batch);
  }
  expect(replay.getState()).toEqual(session.getState());
  expect(replay.getCommandLedger()).toEqual(session.getCommandLedger());
  const saved: unknown = JSON.parse(JSON.stringify(createSaveFile(session)));
  const restored = restoreSession(saved, session.world.content);
  if (!restored.ok) throw Error(restored.problems.join(', '));
  const game = restored.session;
  for (const player of ['host', 'guest']) {
    expect(game.projectFor(player).campaignSettings.effective).toMatchObject(overrides);
  }
  expect(game.submit(host, command, 3).outcome).toBe('duplicate');
  expect(
    game.submit(
      host,
      {
        id: 'defaults',
        type: 'ChangeCampaignSettings',
        payload: { overrides: { verbosity: 'concise' } },
      },
      4,
    ).outcome,
  ).toBe('accepted');
  const profile = game.world.content.gameMasters.get('alpha')!;
  expect(game.projectFor('guest').campaignSettings.effective).toEqual({
    ...profile.defaultCampaignSettings,
    verbosity: 'concise',
  });
});
