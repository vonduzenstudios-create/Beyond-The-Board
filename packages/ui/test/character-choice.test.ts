import type { PlayerView } from '@btb/protocol';
import { signal } from '@preact/signals-core';
import { describe, expect, it } from 'vitest';
import { createCharacterChoiceModel } from '../src/view-models/character-choice';

function setup(choices: PlayerView['characterChoices']) {
  // Only the fields the model reads.
  const view = signal<PlayerView | undefined>({ characterChoices: choices } as PlayerView);
  const sent: [string, string][] = [];
  const model = createCharacterChoiceModel({
    view,
    describe: (templateId) =>
      templateId === 'unknown'
        ? undefined
        : { templateId, name: `Name of ${templateId}`, line: 'x' },
    chooseCharacter: (characterId, templateId) => sent.push([characterId, templateId]),
  });
  return { model, view, sent };
}

describe('character choice view model (slice S3)', () => {
  const choice = { characterId: 'hero', templateId: 'a', options: ['a', 'b', 'unknown'] };

  it('is closed when the adventure offers no choice', () => {
    expect(setup([]).model.open.value).toBe(false);
  });

  it('lists the options in words, falling back to the id', () => {
    const { model } = setup([choice]);
    expect(model.open.value).toBe(true);
    expect(model.slots.value[0]?.options.map((o) => o.name)).toEqual([
      'Name of a',
      'Name of b',
      'unknown',
    ]);
  });

  it('sends a choice only when it changes to an offered option, and closes on confirm', () => {
    const { model, sent } = setup([choice]);
    model.choose('hero', 'a');
    model.choose('hero', 'z');
    model.choose('other', 'b');
    model.choose('hero', 'b');
    expect(sent).toEqual([['hero', 'b']]);
    model.confirm();
    expect(model.open.value).toBe(false);
  });

  it('closes once play begins (the view stops offering a choice)', () => {
    const { model, view } = setup([choice]);
    view.value = { characterChoices: [] } as unknown as PlayerView;
    expect(model.open.value).toBe(false);
  });
});
