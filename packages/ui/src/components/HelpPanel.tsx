import { Fragment } from 'preact';

export interface KeyBinding {
  readonly keys: string;
  readonly action: string;
}

export function HelpPanel({
  bindings,
  onClose,
}: {
  readonly bindings: readonly KeyBinding[];
  readonly onClose: () => void;
}) {
  return (
    <aside class="help" aria-label="Controls">
      <h2>Controls</h2>
      <dl>
        <dt>Click a miniature</dt>
        <dd>Select it (your own characters only can move)</dd>
        <dt>Click a square</dt>
        <dd>Move the selected character there</dd>
        <dt>Left drag / wheel</dt>
        <dd>Pan / zoom the world inside the portal. On a plain board, orbit / zoom the camera.</dd>
        {bindings.map((binding) => (
          <Fragment key={binding.keys}>
            <dt>{binding.keys}</dt>
            <dd>{binding.action}</dd>
          </Fragment>
        ))}
      </dl>
      <button type="button" class="button button--small" onClick={onClose}>
        Close
      </button>
    </aside>
  );
}
