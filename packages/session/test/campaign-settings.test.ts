import { expect, it } from 'vitest';
import type { Command } from '@btb/protocol';
import { createSaveFile, playerIssuer, restoreSession } from '../src';
import { fixtureSession, selectGm } from './helpers';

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
