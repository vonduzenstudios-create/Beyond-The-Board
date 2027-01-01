import type { UiState } from '../view-models/ui-state';

/**
 * What the table or the GM is saying outside the chronicle (the greeting, the portal
 * introduction), captioned at the bottom of the view. Announced to screen readers.
 */
export function Subtitles({ ui }: { readonly ui: UiState }) {
  const subtitle = ui.subtitle.value;
  if (!subtitle) return null;
  return (
    <div
      class="subtitles"
      role="status"
      aria-live="polite"
      style={{ '--reading-scale': String(ui.readingPercent.value / 100) }}
    >
      <div class="subtitles__speaker">{subtitle.speaker}</div>
      {subtitle.text
        .split(/\n\s*\n/)
        .filter((paragraph) => paragraph.trim().length > 0)
        .map((paragraph, index) => (
          <p key={index}>{paragraph.trim()}</p>
        ))}
      <button
        type="button"
        class="subtitles__close"
        aria-label="Dismiss"
        onClick={() => (ui.subtitle.value = null)}
      >
        ×
      </button>
    </div>
  );
}
