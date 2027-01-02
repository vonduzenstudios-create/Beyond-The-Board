import { useLayoutEffect, useRef } from 'preact/hooks';
import type { UiState } from '../view-models/ui-state';

/**
 * What the table or the GM is saying outside the chronicle (the greeting, the portal
 * introduction), captioned at the bottom of the view. Announced to screen readers.
 */
export function Subtitles({ ui }: { readonly ui: UiState }) {
  const subtitle = ui.subtitle.value;
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [subtitle]);
  if (!subtitle) return null;
  return (
    <div
      class="subtitles"
      data-scroll-panel=""
      style={{ '--reading-scale': String(ui.readingPercent.value / 100) }}
    >
      <div
        ref={body}
        class="subtitles__text"
        role="status"
        aria-label="Subtitles"
        aria-live="polite"
        tabIndex={0}
      >
        <div class="subtitles__speaker">{subtitle.speaker}</div>
        {subtitle.text
          .split(/\n\s*\n/)
          .filter((paragraph) => paragraph.trim().length > 0)
          .map((paragraph, index) => (
            <p key={index}>{paragraph.trim()}</p>
          ))}
      </div>
      <button
        type="button"
        class="subtitles__close"
        aria-label="Dismiss"
        onClick={() => {
          if (ui.subtitle.peek() === subtitle) ui.subtitle.value = null;
        }}
      >
        ×
      </button>
    </div>
  );
}
