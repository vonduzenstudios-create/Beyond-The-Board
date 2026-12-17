import { loadContent } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import type { PlayerView } from '@btb/protocol';
import { signal } from '@preact/signals-core';
import { describe, expect, it } from 'vitest';
import { createGmSelectionModel } from '../src/view-models/gm-selection';

function setup(isHost: boolean, onlyProfile?: string) {
  const loaded = loadContent(rawContent());
  if (!loaded.ok) throw new Error('fixture content must load');
  const { bundle } = loaded;
  // Only the fields the model reads; the rest of the view is irrelevant here.
  const view = signal<PlayerView | undefined>({
    gameMasterId: null,
    you: { playerId: 'p1', isHost },
  } as unknown as PlayerView);
  const selected: string[] = [];
  const model = createGmSelectionModel({
    profiles: [...bundle.gameMasters.values()],
    ...(onlyProfile ? { onlyProfile } : {}),
    scenarios: [...bundle.comparisonScenarios.values()],
    view,
    selectGameMaster: (id) => selected.push(id),
  });
  return { model, view, selected };
}

describe('GM selection view model', () => {
  it('keeps the playtest host focused and refuses a locked alternative', () => {
    const { model, selected } = setup(true, 'beta');
    const other = model.profiles.find((p) => p.id !== 'beta')!;
    expect(model.profiles[0]?.id).toBe('beta');
    model.focus(other.id);
    expect(model.focused.value?.id).toBe('beta');
    model.confirm();
    expect(selected).toEqual(['beta']);
  });

  it('opens with the default GM focused until one is chosen', () => {
    const { model } = setup(true);
    expect(model.open.value).toBe(true);
    expect(model.focused.value?.isDefault).toBe(true);
    expect(model.profiles[0]?.isDefault).toBe(true);
  });

  it('sends a selection only when the choice changes', () => {
    const { model, view, selected } = setup(true);
    model.focus('beta');
    model.confirm();
    expect(selected).toEqual(['beta']);
    view.value = { ...view.value, gameMasterId: 'beta' } as PlayerView;
    expect(model.open.value).toBe(false);
    model.reopen();
    expect(model.open.value).toBe(true);
    expect(model.focused.value?.id).toBe('beta');
    model.confirm();
    expect(selected).toEqual(['beta']);
    expect(model.open.value).toBe(false);
  });

  it('lets only the host choose', () => {
    expect(setup(false).model.canChoose.value).toBe(false);
    expect(setup(true).model.canChoose.value).toBe(true);
  });
});
