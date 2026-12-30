import type { CharacterChoiceModel } from '../view-models/character-choice';

const portraits = new Map([
  ['test-rogue', 'tamsin'],
  ['demo-fighter', 'nora'],
  ['demo-rogue', 'finn'],
  ['demo-cleric', 'ava'],
  ['demo-wizard', 'eli'],
  ['demo-fighter-3', 'nora'],
  ['demo-rogue-3', 'finn'],
  ['demo-cleric-3', 'ava'],
  ['demo-wizard-3', 'eli'],
]);

export function characterPortrait(templateId: string) {
  return portraits.get(templateId);
}

/** Choosing who you play (slice S3): one card per eligible character, before the GM is chosen. */
export function CharacterChoiceScreen({ model }: { readonly model: CharacterChoiceModel }) {
  const slots = model.slots.value;
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="character-choice-title">
      <div class="gm-select character-choice">
        <header class="gm-select__header">
          <h1 id="character-choice-title">
            {slots.length === 1 ? 'Choose your character' : 'Choose your characters'}
          </h1>
          <p>
            {slots.length === 1
              ? 'Choose a hero for this adventure. You can change your choice until play begins.'
              : 'Choose one hero per slot. You can change your choices until play begins.'}
          </p>
        </header>
        <div class="character-choice__slots">
          {slots.map((slot, index) => (
            <div key={slot.characterId}>
              {slots.length > 1 && <h2>Character {index + 1}</h2>}
              <ul
                class="gm-list character-choice__list"
                role="listbox"
                aria-label={slots.length === 1 ? 'Characters' : 'Character ' + (index + 1)}
              >
                {slot.options.map((option) => {
                  const portrait = characterPortrait(option.templateId);
                  const selected = option.templateId === slot.chosen;
                  return (
                    <li key={option.templateId}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        class={`gm-card ${selected ? 'gm-card--focused' : ''}`}
                        onClick={() => model.choose(slot.characterId, option.templateId)}
                      >
                        {portrait && (
                          <span aria-hidden="true" class={`party-art party-art--${portrait}`} />
                        )}
                        <span class="gm-card__text">
                          <strong>{option.name}</strong>
                          {option.line && <span class="gm-card__summary">{option.line}</span>}
                          {option.hitPoints !== undefined && option.armorClass !== undefined && (
                            <span class="gm-card__summary">
                              <abbr title="Hit points">HP</abbr> {option.hitPoints} ·{' '}
                              <abbr title="Armor class">AC</abbr> {option.armorClass}
                            </span>
                          )}
                          {selected && <span class="badge badge--current">Chosen</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <footer class="gm-select__footer">
          <button type="button" class="button" onClick={() => model.confirm()}>
            Play as {chosenName(model) ?? 'this character'}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function chosenName(model: CharacterChoiceModel): string | undefined {
  const names = model.slots.value.map(
    (slot) => slot.options.find((option) => option.templateId === slot.chosen)?.name,
  );
  return names.length && names.every(Boolean) ? names.join(' & ') : undefined;
}
