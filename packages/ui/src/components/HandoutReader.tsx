import { useEffect, useRef } from 'preact/hooks';
import { paragraphs, type HandoutReader } from '../view-models/adventure';

/**
 * A handout's text in view (task #87): opened when this viewer first learns of it, or from the
 * Handouts list. It is a non-modal panel, so play goes on behind it. It takes the keyboard focus
 * only if nobody is typing, and Escape puts it away.
 */
export function HandoutReaderPanel({ reader }: { readonly reader: HandoutReader }) {
  const handout = reader.current.value;
  const waiting = reader.waiting.value;
  const panel = useRef<HTMLElement>(null);
  const id = handout?.id;
  useEffect(() => {
    if (id === undefined) return;
    const active = document.activeElement;
    const typing =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement;
    if (!typing) panel.current?.focus();
  }, [id]);
  if (!handout) return null;
  return (
    <section
      ref={panel}
      class="handout-reader"
      role="dialog"
      aria-modal="false"
      aria-labelledby="handout-reader-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        reader.next();
      }}
    >
      <header class="handout-reader__header">
        <span class="play__label">Handout</span>
        {handout.private && <span class="badge">Only you</span>}
        <h2 id="handout-reader-title" class="handout-reader__title">
          {handout.title}
        </h2>
      </header>
      <div class="handout-reader__text">
        {paragraphs(handout.text).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      <footer class="handout-reader__actions">
        <button type="button" class="button button--small" onClick={() => reader.next()}>
          {waiting > 0 ? `Next handout (${waiting} more)` : 'Close'}
        </button>
        {waiting > 0 && (
          <button
            type="button"
            class="button button--small button--ghost"
            onClick={() => reader.close()}
          >
            Close all
          </button>
        )}
      </footer>
    </section>
  );
}
