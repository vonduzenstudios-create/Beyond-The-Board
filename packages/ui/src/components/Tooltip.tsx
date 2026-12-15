import type { UiState } from '../view-models/ui-state';

export function Tooltip({ ui }: { readonly ui: UiState }) {
  const tip = ui.tooltip.value;
  if (!tip) return null;
  return (
    <div class="tooltip" style={{ left: `${tip.x + 14}px`, top: `${tip.y + 14}px` }}>
      {tip.text}
    </div>
  );
}
