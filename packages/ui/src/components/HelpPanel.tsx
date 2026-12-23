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
        <dt>F / WASD</dt>
        <dd>Switch between table and first person. Walk with WASD, turn with mouse or arrows.</dd>
        <dt>E</dt>
        <dd>
          Open or close a nearby door. Walk through it. Open a hatch and choose the stair action to
          change floors.
        </dd>
        <dt>T</dt>
        <dd>Face someone to talk. Type or dictate, then press Enter. Esc frees the mouse.</dd>
        <dt>Attack</dt>
        <dd>
          Roll initiative first. On your turn, open Spellbook and click a foe under a weapon, or
          type or dictate “I attack the nearest foe” and press Enter. If asked, pick a target. Roll
          the attack, then damage on a hit. Choose End turn when finished.
        </dd>
        <dt>Click a miniature</dt>
        <dd>
          On your turn, clicking a foe attacks with the selected weapon. Otherwise, select a
          miniature.
        </dd>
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
