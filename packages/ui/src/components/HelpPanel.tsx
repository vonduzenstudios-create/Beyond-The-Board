import { Fragment } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { UiState } from '../view-models/ui-state';

export interface KeyBinding {
  readonly keys: string;
  readonly action: string;
}

export function HelpPanel({
  bindings,
  renderPercent,
  frameLimit,
  limitBackground,
  readingPercent,
  tableHeight,
  walkPercent,
  snapTurn,
  dragLookOnly,
  walkFov,
  characterEyeLevel,
  lookPercent,
  invertLook,
  watchRolls,
  onClose,
}: {
  readonly bindings: readonly KeyBinding[];
  readonly renderPercent: UiState['renderPercent'];
  readonly frameLimit: UiState['frameLimit'];
  readonly limitBackground: UiState['limitBackground'];
  readonly readingPercent: UiState['readingPercent'];
  readonly tableHeight: UiState['tableHeight'];
  readonly walkPercent: UiState['walkPercent'];
  readonly snapTurn: UiState['snapTurn'];
  readonly dragLookOnly: UiState['dragLookOnly'];
  readonly walkFov: UiState['walkFov'];
  readonly characterEyeLevel: UiState['characterEyeLevel'];
  readonly lookPercent: UiState['lookPercent'];
  readonly invertLook: UiState['invertLook'];
  readonly watchRolls: UiState['watchRolls'];
  readonly onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    title.current?.focus({ preventScroll: true });
  }, []);
  function close() {
    onClose();
    if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
  }
  return (
    <aside class="help" aria-label="Controls" data-scroll-panel="">
      <div class="help__top">
        <h2 ref={title} tabIndex={-1}>
          Controls
        </h2>
        <button type="button" class="button button--small" onClick={close}>
          Close
        </button>
      </div>
      <nav class="help__links" aria-label="Jump to controls">
        {['Display', 'Walking', 'Dice', 'Shortcuts'].map((label) => {
          const id = 'controls-' + label.toLowerCase();
          return (
            <button
              key={id}
              type="button"
              class="button button--small"
              aria-controls={id}
              onClick={() => {
                const section = document.getElementById(id);
                section?.focus({ preventScroll: true });
                section?.scrollIntoView({ block: 'start' });
              }}
            >
              {label}
            </button>
          );
        })}
      </nav>
      <div class="help__body">
        <h3 id="controls-display" tabIndex={-1}>
          Display
        </h3>
        <label class="help__pace">
          Desktop frame limit
          <select
            class="hud__select"
            aria-label="Desktop frame limit"
            aria-describedby="frame-limit-info"
            value={String(frameLimit.value)}
            onChange={(e) => {
              const limit = Number(e.currentTarget.value);
              if (limit === 0 || limit === 30 || limit === 60) frameLimit.value = limit;
            }}
          >
            <option value="0">Display rate · Default</option>
            <option value="60">60 FPS</option>
            <option value="30">30 FPS</option>
          </select>
        </label>
        <p id="frame-limit-info">
          Draw fewer frames to reduce graphics work. Movement keeps its pace. Visible dice throws
          use the display rate.
        </p>
        <label class="help__pace">
          <input
            type="checkbox"
            checked={limitBackground.value}
            aria-describedby="background-limit-info"
            onChange={(e) => {
              limitBackground.value = e.currentTarget.checked;
            }}
          />
          Limit background drawing to 15 FPS
        </label>
        <p id="background-limit-info">
          Draw fewer frames while you work in another window. Returning here restores your desktop
          frame limit. Dice throws keep their usual speed.
        </p>
        <label class="help__pace">
          Desktop 3D resolution
          <select
            class="hud__select"
            aria-label="Desktop 3D resolution"
            aria-describedby="render-scale-info"
            value={String(renderPercent.value)}
            onChange={(event) => {
              const percent = Number(event.currentTarget.value);
              if (percent === 100 || percent === 75 || percent === 50)
                renderPercent.value = percent;
            }}
          >
            <option value="100">100% · Default</option>
            <option value="75">75%</option>
            <option value="50">50%</option>
          </select>
        </label>
        <p id="render-scale-info">
          Lower settings draw fewer pixels and soften the 3D scene. Menus and text keep their size.
        </p>
        <label class="help__pace">
          Reading size
          <select
            class="hud__select"
            aria-label="Reading size"
            aria-describedby="reading-size-info"
            value={String(readingPercent.value)}
            onChange={(e) => {
              const percent = Number(e.currentTarget.value);
              if (percent === 100 || percent === 125 || percent === 150)
                readingPercent.value = percent;
            }}
          >
            <option value="100">100% · Default</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
          </select>
        </label>
        <p id="reading-size-info">
          Enlarge the play log, journal entries, party list and subtitles. Controls keep their size.
        </p>
        <label class="help__pace">
          Table height
          <select
            class="hud__select"
            aria-label="Table height"
            aria-describedby="table-height-info"
            value={String(tableHeight.value)}
            onChange={(event) => {
              const height = Number(event.currentTarget.value);
              if (height === -1 || height === 0 || height === 1) tableHeight.value = height;
            }}
          >
            <option value="-1">Lower</option>
            <option value="0">Default</option>
            <option value="1">Higher</option>
          </select>
        </label>
        <p id="table-height-info">
          Lower the table for a steeper view or raise it for a shallower view. Close Help to see the
          change from your seat. Overhead and first person stay the same.
        </p>
        <h3 id="controls-walking" tabIndex={-1}>
          Walking
        </h3>
        <label class="help__pace">
          First-person field of view
          <select
            class="hud__select"
            aria-label="First-person field of view"
            aria-describedby="walk-fov-info"
            value={String(walkFov.value)}
            onChange={(e) => {
              const fov = Number(e.currentTarget.value);
              if (fov === 60 || fov === 71 || fov === 85) walkFov.value = fov;
            }}
          >
            <option value="60">60° · Narrow</option>
            <option value="71">71° · Default</option>
            <option value="85">85° · Wide</option>
          </select>
        </label>
        <p id="walk-fov-info">
          A wider view shows more of your surroundings. This angle is measured vertically.
        </p>
        <label class="help__pace">
          First-person eye level
          <select
            class="hud__select"
            aria-label="First-person eye level"
            aria-describedby="walk-height-info"
            value={characterEyeLevel.value ? 'character' : 'scene'}
            onChange={(e) => {
              characterEyeLevel.value = e.currentTarget.value === 'character';
            }}
          >
            <option value="scene">Scene · Default</option>
            <option value="character">Character</option>
          </select>
        </label>
        <p id="walk-height-info">
          Character lowers the view to your miniature’s eyes when they sit below the scene’s usual
          eye level. This has no effect on reach or cover.
        </p>
        <label class="help__pace">
          First-person mouse
          <select
            class="hud__select"
            aria-label="First-person mouse"
            aria-describedby="walk-mouse-info"
            value={dragLookOnly.value ? 'drag' : 'continuous'}
            onChange={(e) => {
              dragLookOnly.value = e.currentTarget.value === 'drag';
            }}
          >
            <option value="continuous">Continuous · Default</option>
            <option value="drag">Drag only</option>
          </select>
        </label>
        <p id="walk-mouse-info">
          Drag only keeps the cursor free. Drag the scene or use the arrow keys to look around. In
          continuous mode, click the scene to resume mouse look after closing Help.
        </p>
        <label class="help__pace">
          First-person arrow keys
          <select
            aria-label="First-person arrow keys"
            class="hud__select"
            aria-describedby="walk-turn-info"
            value={snapTurn.value ? 'snap' : 'smooth'}
            onChange={(e) => {
              snapTurn.value = e.currentTarget.value === 'snap';
            }}
          >
            <option value="smooth">Smooth · Default</option>
            <option value="snap">Snap · 45°</option>
          </select>
        </label>
        <p id="walk-turn-info">
          In Snap mode, each press of Left or Right turns the camera 45°. Mouse look and vertical
          arrows stay smooth.
        </p>
        <label class="help__pace">
          First-person look sensitivity
          <select
            aria-label="First-person look sensitivity"
            aria-describedby="walk-look-info"
            class="hud__select"
            value={String(lookPercent.value)}
            onChange={(event) => {
              const percent = Number(event.currentTarget.value);
              if (
                percent === 50 ||
                percent === 75 ||
                percent === 100 ||
                percent === 125 ||
                percent === 150
              )
                lookPercent.value = percent;
            }}
          >
            <option value="50">50%</option>
            <option value="75">75%</option>
            <option value="100">100% · Default</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
          </select>
        </label>
        <label class="help__pace">
          <input
            type="checkbox"
            checked={invertLook.value}
            onChange={(event) => {
              invertLook.value = event.currentTarget.checked;
            }}
          />
          Invert vertical look
        </label>
        <p id="walk-look-info">
          Applies to mouse look and dragging in first person. Invert to look up when you move down.
        </p>
        <label class="help__pace">
          First-person walking speed
          <select
            class="hud__select"
            aria-label="First-person walking speed"
            aria-describedby="walk-pace-info"
            value={String(walkPercent.value)}
            onChange={(event) => {
              const percent = Number(event.currentTarget.value);
              if (percent === 100 || percent === 75 || percent === 50) walkPercent.value = percent;
            }}
          >
            <option value="100">100% · Default</option>
            <option value="75">75% · Slower</option>
            <option value="50">50% · Half speed</option>
          </select>
        </label>
        <p id="walk-pace-info">
          Adjust walking and hurrying in this browser. Combat movement costs stay the same.
        </p>
        <h3 id="controls-dice" tabIndex={-1}>
          Dice
        </h3>
        <label class="help__pace">
          <input
            type="checkbox"
            checked={watchRolls.value}
            onChange={(e) => {
              watchRolls.value = e.currentTarget.checked;
            }}
            aria-describedby="watch-rolls-info"
          />
          Watch public dice on glass
        </label>
        <p id="watch-rolls-info">
          Watch another player’s public virtual rolls here, including Hit Dice, Medicine and death
          saves they request. Manual and automatic rolls stay off the glass. Escape skips the throw.
          Your own rolls take priority.
        </p>
        <h3 id="controls-shortcuts" tabIndex={-1}>
          Shortcuts
        </h3>
        <dl>
          <dt>F · Walk or return to the table</dt>
          <dd>
            Move with WASD and hold Shift to hurry. Look with the mouse, drag or arrow keys. Click
            with the crosshair to select a target while the cursor is captured. Escape releases it.
            With the cursor free, Shift-click picks. Combat uses the grid.
          </dd>
          <dt>G · One exploration step</dt>
          <dd>
            Release WASD and face an open square. Press G once to step in the direction shown. Wait
            for your character to arrive before stepping again.
          </dd>
          <dt>G · One combat step</dt>
          <dd>
            Release WASD. Face a clear square on your turn. Check the cost and how much movement you
            would have left beside G · Step. Press G once to move there. Use ordinary walking for
            stairs in combat.
          </dd>
          <dt>H · Face stairs</dt>
          <dd>
            When the compass points to nearby stairs, stop and press H to turn toward them. Wait for
            G · Take stairs or walk ahead to cross.
          </dd>
          <dt>G · Take stairs</dt>
          <dd>
            Outside combat, face the next open stair and release WASD. Press G when offered to take
            the stairs. The far landing must be clear.
          </dd>
          <dt>G · Move past a creature</dt>
          <dd>
            Face a companion and release the walking keys. G · Walk past appears when there is a
            clear route to a free square beyond them. In combat, check the cost beside G · Move.
            Opportunity Attacks still apply. The board previews only the first 12 squares. A later
            step can still provoke an attack. If offered, choose Disengage or Bonus Disengage before
            moving to prevent it.
          </dd>
          <dt>L · Party / O · Combat Spellbook</dt>
          <dd>
            Check the party list with L. In combat, use O to review weapon attacks and spells. Press
            the same key to close or choose another panel shortcut to switch.
          </dd>
          <dt>B · Inventory / K · Equipment</dt>
          <dd>Check keys and adventure items with B, or review gear and ammunition with K.</dd>
          <dt>M · Travel / J · Journal</dt>
          <dd>
            Open known places or review your journal. Panel shortcuts stop walking, free the mouse
            and focus the panel. Press Tab to reach its controls. Use the arrow keys or Page Down to
            scroll. Press the shortcut again to return to the panel button. Click the scene to
            resume continuous mouse look.
          </dd>
          <dt>I · Inspect surroundings</dt>
          <dd>
            Open Nearby to review known people, objects and exits. Choose Pin direction to keep one
            bearing in view. In first person it also shows which way to turn. Press I again to
            close.
          </dd>
          <dt>P · Face pin</dt>
          <dd>
            Release the walking and arrow keys, then turn once toward a pinned direction in first
            person. You stay in place.
          </dd>
          <dt>E · Doors and hatches</dt>
          <dd>
            Face a door to open or close it. Step onto open stairs or a hatch to change floors. You
            can also choose a destination in Travel.
          </dd>
          <dt>T · Talk while walking</dt>
          <dd>Face someone to talk. Type or dictate, then press Enter.</dd>
          <dt>Attack</dt>
          <dd>
            Roll initiative first. On your turn, open Spellbook and click a foe under a weapon, or
            type or dictate “I attack the nearest foe” and press Enter. If asked, pick a target.
            Roll the attack, then damage on a hit. Choose End turn when finished.
          </dd>
          <dt>Cast in combat</dt>
          <dd>
            Open Spellbook, choose a spell and slot level, then click a target. Or type or dictate
            “I cast Fire Bolt at the nearest foe” and press Enter. Casting spends the listed action
            and slot. Cantrips cost no slot.
          </dd>
          <dt>Next attack only</dt>
          <dd>
            Steady Aim gives Advantage and Sap gives Disadvantage on your next attack roll. Guiding
            Bolt gives Advantage on the next attack against the affected target. A miss still spends
            these effects.
          </dd>
          <dt>Defend or assist</dt>
          <dd>
            Dodge gives attackers you can see Disadvantage and gives you Advantage on Dexterity
            saves. It needs positive Speed, even if you have spent all your movement. Disengage
            prevents Opportunity Attacks from your movement this turn. Help distracts a foe within 5
            ft for an ally’s attack.
          </dd>
          <dt>Throw dice</dt>
          <dd>
            Click Throw on glass or drag the cup from the button. Pause and release for a gentle
            drop, or flick to throw. Escape cancels before release. While walking, face a clear
            stretch of floor to throw there. After rolling, Escape skips the animation and keeps the
            result. The glass holds up to eight dice and the floor holds up to four. Percentile dice
            count as two. Instant rolls and manual entry are always available.
          </dd>
          <dt>Click a miniature</dt>
          <dd>
            On your turn, clicking a foe attacks with the selected weapon. Otherwise, inspect what
            your character knows or open your own sheet.
          </dd>
          <dt>Drag your miniature</dt>
          <dd>
            Preview its path and release on a clear square. Escape cancels the move. The pale mark
            on the base points forward.
          </dd>
          <dt>Click a square</dt>
          <dd>Move the selected character there</dd>
          <dt>Drag empty ground / wheel</dt>
          <dd>
            Pan / zoom the world inside the portal. On a plain board, orbit / zoom the camera.
          </dd>
          {bindings.map((binding) => (
            <Fragment key={binding.keys}>
              <dt>{binding.keys}</dt>
              <dd>{binding.action}</dd>
            </Fragment>
          ))}
        </dl>
      </div>
    </aside>
  );
}
