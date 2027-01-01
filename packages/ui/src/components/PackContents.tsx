import type { ComponentChildren } from 'preact';
import type { CharacterDetails } from '../view-models/character';

/** Read-only stack contents. An optional button drafts a declaration
 * against the owner's current view. It never creates an item instance. */
export function PackContents({
  entry,
  action,
}: {
  entry: CharacterDetails['equipment'][number];
  action?: ((name: string) => ComponentChildren) | undefined;
}) {
  if (!entry.packed?.length) return null;
  return (
    <details class="pack-contents">
      <summary aria-label={'Look inside ' + entry.name}>Inside the pack</summary>
      <ul>
        {entry.packed.map(({ name, quantity }, i) => (
          <li key={i} class="adventure-row">
            <span>
              {name} × {quantity}
            </span>
            {quantity > 0 && action?.(name)}
          </li>
        ))}
      </ul>
    </details>
  );
}
