import type { UiState } from '../view-models/ui-state';

/** Short-lived messages such as rejected moves. Announced to screen readers. */
export function Notices({ ui }: { readonly ui: UiState }) {
  return (
    <div class="notices" role="status" aria-live="polite">
      {ui.notices.value.map((notice) => (
        <div key={notice.id} class={`notice notice--${notice.tone}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            class="notice__close"
            aria-label="Dismiss"
            onClick={() => ui.dismiss(notice.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
