import { useLayoutEffect, useRef } from 'preact/hooks';
import type { CupMotion } from '../view-models/play';

interface Hold {
  readonly id: number;
  readonly startX: number;
  readonly startY: number;
  readonly samples: CupMotion[number][];
  dragged: boolean;
}

/** The button doubles as a covered dice cup. Only the eventual throw can
 * expose faces, after the session commits. Keep taps and keyboard activation. */
export function ThrowButton({
  floor,
  submit,
}: {
  readonly floor: boolean;
  readonly submit: (motion?: CupMotion) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const cup = useRef<HTMLSpanElement>(null);
  // A browser can send a click after pointerup, even if a different prompt is
  // now mounted on the same button. Only a new press may arm another click.
  const suppress = useRef(false);
  useLayoutEffect(() => {
    const target = button.current!;
    const ghost = cup.current!;
    let hold: Hold | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    function upright() {
      ghost.style.removeProperty('--cup-lean');
    }
    function record(h: Hold, e: PointerEvent) {
      const t = e.timeStamp / 1000;
      if ((h.samples.at(-1)?.t ?? -Infinity) > t) return;
      const dx = e.clientX - h.startX;
      const dy = e.clientY - h.startY;
      h.samples.push({ t, x: dx / 1000, z: dy / 1000 });
      if (h.samples.length > 32) h.samples.shift();
      if (!h.dragged && Math.hypot(dx, dy) >= 5) h.dragged = true;
    }
    function down(e: PointerEvent) {
      if (hold || !e.isPrimary || e.button !== 0) return;
      suppress.current = false;
      if (floor || e.pointerType === 'touch') return;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        return;
      }
      hold = { id: e.pointerId, startX: e.clientX, startY: e.clientY, samples: [], dragged: false };
      record(hold, e);
    }
    function move(e: PointerEvent) {
      if (!hold || hold.id !== e.pointerId) return;
      const previous = hold.samples.at(-1);
      for (const sample of e.getCoalescedEvents?.() ?? []) record(hold, sample);
      record(hold, e);
      if (!hold.dragged) return;
      // The rim stays on screen. The throw planner still receives the hand's
      // real path, including a flick that goes past the edge of the window.
      ghost.style.setProperty('--cup-x', e.clientX + 'px');
      ghost.style.setProperty('--cup-y', e.clientY + 'px');
      const last = hold.samples.at(-1)!;
      const velocity = previous ? (last.x - previous.x) / Math.max(0.016, last.t - previous.t) : 0;
      ghost.style.setProperty('--cup-lean', Math.max(-12, Math.min(12, velocity * 9)) + 'deg');
      clearTimeout(settle);
      settle = setTimeout(upright, 90);
      ghost.hidden = false;
    }
    function clear() {
      if (!hold) return;
      const { id } = hold;
      hold = undefined;
      ghost.hidden = true;
      clearTimeout(settle);
      upright();
      suppress.current = true;
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    }
    function up(e: PointerEvent) {
      if (!hold || hold.id !== e.pointerId) return;
      const current = hold;
      record(current, e);
      clear();
      if (e.button !== 0) return;
      if (current.dragged) submit(current.samples);
      else suppress.current = false;
    }
    function cancel(e: PointerEvent) {
      if (hold?.id === e.pointerId) clear();
    }
    function key(e: KeyboardEvent) {
      if (hold && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        clear();
      }
    }
    function click(e: MouseEvent) {
      if (hold || (suppress.current && e.detail > 0)) {
        e.preventDefault();
        return;
      }
      submit();
    }
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('lostpointercapture', cancel);
    target.addEventListener('pointercancel', cancel);
    target.addEventListener('click', click);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    return () => {
      clear();
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('lostpointercapture', cancel);
      target.removeEventListener('pointercancel', cancel);
      target.removeEventListener('click', click);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [floor, submit]);

  return (
    <>
      <button
        ref={button}
        type="button"
        class={floor ? 'button' : 'button roll__throw'}
        title={
          floor
            ? 'Watch the dice land. Press Escape to skip.'
            : 'Click to throw or drag the cup and release. Escape cancels a drag.'
        }
      >
        {floor ? 'Throw on floor' : 'Throw on glass'}
      </button>
      {!floor && <span class="roll__help roll__gesture">Drag to aim · Esc cancels</span>}
      <span hidden ref={cup} aria-hidden="true" class="roll__cup" />
    </>
  );
}
