import { useEffect, useRef } from 'preact/hooks';
import { paragraphs, type HandoutReader } from '../view-models/adventure';

/**
 * A handout's text in view (task #87): opened when this viewer first learns of it, or from the
 * Handouts list. It is a non-modal panel, so play goes on behind it. One that opens by itself is
 * announced but never takes the keyboard focus (nobody typing or reading older events is
 * interrupted); one opened with Read takes it. Escape puts away one handout at a time, and when
 * the last is put away the focus goes back to whatever had it before the panel.
 */
export function HandoutReaderPanel({ reader }: { readonly reader: HandoutReader }) {
  const handout = reader.current.value;
  const waiting = reader.waiting.value;
  const requested = reader.requested.value;
  const panel = useRef<HTMLElement>(null);
  /** What had the focus before the panel: given back when the last handout is put away. */
  const opener = useRef<HTMLElement | null>(null);
  const id = handout?.id;
  useEffect(() => {
    if (id === undefined || !requested) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !panel.current?.contains(active)) opener.current = active;
    panel.current?.focus();
  }, [id, requested]);

  const putAway = (all: boolean): void => {
    const hadFocus = panel.current?.contains(document.activeElement) ?? false;
    const last = all || waiting === 0;
    const back = opener.current;
    if (all) reader.close();
    else reader.next();
    if (!last) return;
    opener.current = null;
    if (hadFocus && back?.isConnected) back.focus();
  };

  return (
    <>
      {/* Announced politely, so a screen reader hears of it without the focus moving. */}
      <p class="visually-hidden" role="status" aria-live="polite">
        {handout && !requested ? `New handout: ${handout.title}.` : ''}
      </p>
      {handout && (
        <section
          ref={panel}
          class="handout-reader"
          role="dialog"
          aria-modal="false"
          aria-labelledby="handout-reader-title"
          tabIndex={-1}
          onFocusIn={(event) => {
            const from = event.relatedTarget;
            if (from instanceof HTMLElement && !panel.current?.contains(from)) {
              opener.current = from;
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            putAway(false);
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
            <button type="button" class="button button--small" onClick={() => putAway(false)}>
              {waiting > 0 ? `Next handout (${waiting} more)` : 'Close'}
            </button>
            {waiting > 0 && (
              <button
                type="button"
                class="button button--small button--ghost"
                onClick={() => putAway(true)}
              >
                Close all
              </button>
            )}
          </footer>
        </section>
      )}
    </>
  );
}
