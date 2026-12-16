import type { CharacterSheet } from '../view-models/character';
import { CharacterSheetBody } from './CharacterSheetView';

/**
 * Every built character's read-only sheet side by side (C5a+, development page only). The
 * characters' names, looks and stories are provisional until the owner approves them.
 */
export function CharacterGallery({ sheets }: { readonly sheets: readonly CharacterSheet[] }) {
  return (
    <main class="gallery">
      <header class="gallery__header">
        <h1>Character gallery</h1>
        <p class="play__small">
          Development page (C5a+), not part of the game. Every public character built from SRD 5.2.1
          options, read through the same sheet as the play panel. Names, looks and stories are
          provisional. Hover a number to see its parts.
        </p>
      </header>
      <div class="gallery__grid">
        {sheets.map((sheet) => (
          <section key={sheet.entityId} class="gallery__card" aria-label={sheet.name}>
            <h2>{sheet.name}</h2>
            <CharacterSheetBody sheet={sheet} />
          </section>
        ))}
      </div>
    </main>
  );
}
