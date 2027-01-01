import type { UiState } from '../view-models/ui-state';

export function Tooltip({ ui }: { readonly ui: UiState }) {
  const tip = ui.tooltip.value;
  if (!tip) return null;
  // Prefer the larger half in each dimension. Long route prices wrap
  // within that half and the pointer stays clear of the text.
  const width = window.innerWidth,
    height = window.innerHeight;
  const horizontal =
    tip.x > width / 2 ? { right: width - tip.x + 14 + 'px' } : { left: tip.x + 14 + 'px' };
  const vertical =
    tip.y > height / 2 ? { bottom: height - tip.y + 14 + 'px' } : { top: tip.y + 14 + 'px' };
  return (
    <div class="tooltip" style={{ ...horizontal, ...vertical }}>
      {tip.text}
    </div>
  );
}
