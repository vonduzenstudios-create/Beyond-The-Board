// @vitest-environment happy-dom
import { loadContent } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import type { PlayerView } from '@btb/protocol';
import { DEFAULT_CAMPAIGN_SETTINGS, type CampaignSettingOverrides } from '@btb/rules';
import '@preact/signals';
import { signal } from '@preact/signals-core';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { GmSelectionScreen } from '../src/components/GmSelectionScreen';
import { createGmSelectionModel } from '../src/view-models/gm-selection';
import { campaignChanges, campaignDraft } from '../src/view-models/campaign';

const root = document.createElement('div');
afterEach(() => {
  render(null, root);
  root.remove();
});
const allButtons = () => Array.from(root.querySelectorAll('button'));
const button = (name: string) => allButtons().find((el) => el.textContent?.trim() === name)!;

function setup(isHost = true) {
  const data = loadContent(rawContent());
  if (!data.ok) throw Error('Missing public fixture');
  const profile = {
    ...[...data.bundle.gameMasters.values()][0]!,
    id: 'aldric',
    name: 'Aldric',
    defaultCampaignSettings: { ...DEFAULT_CAMPAIGN_SETTINGS, rollTimeoutSeconds: 85 },
  };
  const overrides: CampaignSettingOverrides = { difficulty: 'hard', verbosity: 'concise' };
  const view = signal<PlayerView>({
    sessionId: 'one',
    gameMasterId: null,
    you: { playerId: 'p', isHost },
    locations: [{}],
    attention: null,
    campaignSettings: {
      effective: { ...profile.defaultCampaignSettings, ...overrides },
      overrides,
    },
  } as unknown as PlayerView);
  const apply = vi.fn();
  const select = vi.fn();
  const model = createGmSelectionModel({
    profiles: [profile],
    scenarios: [],
    view,
    onlyProfile: profile.id,
    selectGameMaster: select,
    changeCampaignSettings: apply,
  });
  return { view, apply, select, model };
}

async function mount(isHost = true) {
  const ctx = setup(isHost);
  document.body.append(root);
  await act(() => render(h(GmSelectionScreen, { model: ctx.model }), root));
  return ctx;
}

it('shows no settings action to a guest', async () => {
  const { select, model } = await mount(false);
  expect(model.campaign.value).toBeUndefined();
  expect(button('Campaign settings')).toBeUndefined();
  expect(select).not.toHaveBeenCalled();
});

it('edits only the three existing host overrides and sends nothing until Apply', async () => {
  const { apply, select } = await mount();
  expect(button('Play with Aldric').disabled).toBe(false);
  await act(() => button('Campaign settings').click());
  expect(button('Apply settings').disabled).toBe(true);
  const [difficulty, dc, timer] = Array.from(root.querySelectorAll('select'));
  expect(difficulty!.value).toBe('hard');
  expect(timer!.textContent).toContain('85 seconds');
  await act(() => {
    difficulty!.value = 'story';
    difficulty!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => {
    dc!.value = 'always-hidden';
    dc!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => {
    timer!.value = 'custom';
    timer!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const input = root.querySelector('input')!;
  for (const value of ['901', '35']) {
    await act(() => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button('Apply settings').disabled).toBe(value === '901');
  }
  expect(apply).not.toHaveBeenCalled();
  await act(() => button('Apply settings').click());
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith({
    difficulty: 'story',
    verbosity: 'concise',
    dcVisibility: 'always-hidden',
    rollTimeoutSeconds: 35,
  });
  expect(select).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button('Campaign settings'));
});

it('discards a cancelled draft, then resets only the displayed settings', async () => {
  const { apply, select } = await mount();
  await act(() => button('Campaign settings').click());
  await act(() => button('Restore these defaults').click());
  await act(() => button('Cancel').click());
  expect(apply).not.toHaveBeenCalled();
  await act(() => button('Campaign settings').click());
  expect(root.querySelector('select')!.value).toBe('hard');
  await act(() => button('Restore these defaults').click());
  await act(() => button('Apply settings').click());
  expect(apply).toHaveBeenCalledWith({ verbosity: 'concise' });
  await act(() => button('Play with Aldric').click());
  expect(select).toHaveBeenCalledWith('aldric');
});

it('rejects stale drafts, lost authority, combat and GM attention even through a retained callback', () => {
  const { apply, model, view } = setup();
  const base = view.value;
  const editor = model.campaign.value!;
  const draft = campaignDraft({ rollTimeoutSeconds: 0 });
  for (const change of [
    { sessionId: 'two' },
    { campaignSettings: { ...base.campaignSettings, overrides: { verbosity: 'normal' } } },
    { you: { ...base.you, isHost: false } },
    { locations: [{ encounter: {} }] },
    { attention: { phase: 'presenting' } },
  ]) {
    view.value = { ...base, ...change } as unknown as PlayerView;
    expect(editor.apply(draft)).toBe(false);
  }
  expect(apply).not.toHaveBeenCalled();
  view.value = base;
  expect(editor.apply(draft)).toBe(true);
  expect(apply).toHaveBeenCalledWith({ verbosity: 'concise', rollTimeoutSeconds: 0 });
});

it('checks timer bounds and closed choices before sending a command', () => {
  const draft = campaignDraft({});
  for (const seconds of ['', '1.5', '0', '-1', '901', '1e2'])
    expect(campaignChanges({}, { ...draft, seconds })).toBeUndefined();
  for (const seconds of ['1', '900'])
    expect(campaignChanges({}, { ...draft, seconds })?.changed).toBe(true);
  expect(campaignChanges({}, { ...draft, difficulty: 'unknown' })).toBeUndefined();
  expect(campaignChanges({}, { ...draft, dcVisibility: 'invalid' })).toBeUndefined();
});
