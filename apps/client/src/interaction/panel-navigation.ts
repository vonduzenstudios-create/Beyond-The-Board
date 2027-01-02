/** Let a focused scroll container or one of its controls handle navigation.
 * Do not prevent native scrolling, button activation or text selection. */
export function panelNavigationKey(event: KeyboardEvent): boolean {
  const key = event.key;
  if (!key.startsWith('Arrow') && key !== 'PageUp' && key !== 'PageDown' && key !== 'Home')
    return false;
  const target = event.target as HTMLElement | null;
  return (
    !!target?.closest?.('[data-adventure-panel]') || !!target?.closest?.('[data-scroll-panel]')
  );
}
