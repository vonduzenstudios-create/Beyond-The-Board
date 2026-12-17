import type { ResourceRef } from '@btb/protocol';
import { useState } from 'preact/hooks';
import { expendedFor, type ResourceTracker, type TrackedResource } from '../view-models/resources';

/**
 * Your character's current Hit Points, spell slots and limited uses (C5b, ADR 0032). Honor
 * system, like manual dice: you record what you spend and correct a misplay; the session only
 * checks the limits, and every change shows in the table's log. Plain controls in the drawer
 * style; the final layout belongs to the UI track.
 */
export function ResourceTrackerView({
  tracker,
  correct,
  slotsOnly = false,
}: {
  readonly slotsOnly?: boolean;
  readonly tracker: ResourceTracker;
  readonly correct: (resource: ResourceRef, expended: number) => void;
}) {
  const set = (tracked: TrackedResource, remaining: number) => {
    const expended = expendedFor(tracked, remaining);
    if (expended !== undefined) correct(tracked.resource, expended);
  };
  return (
    <section class="tracker" aria-label="Hit Points, spell slots and uses">
      {!slotsOnly && <HitPoints tracked={tracker.hitPoints} set={set} />}
      {[...tracker.spellSlots, ...(slotsOnly ? [] : tracker.uses)].map((tracked) => (
        <Counter key={resourceKey(tracked)} tracked={tracked} set={set} />
      ))}
      <p class="play__small">
        Honor system: record what you spend and fix mistakes here. The table sees every change.
      </p>
    </section>
  );
}

/** A stable key: the spell level or the resource id, never the display label. */
function resourceKey({ resource }: TrackedResource): string {
  return resource.kind === 'spell-slot'
    ? `slot-${resource.level}`
    : resource.kind === 'uses'
      ? `uses-${resource.resourceId}`
      : 'hit-points';
}

type Setter = (tracked: TrackedResource, remaining: number) => void;

function HitPoints({ tracked, set }: { readonly tracked: TrackedResource; readonly set: Setter }) {
  const [amount, setAmount] = useState('');
  const value = Number(amount.trim() || NaN);
  const valid = Number.isInteger(value) && value >= 0;
  const apply = (remaining: number) => {
    set(tracked, remaining);
    setAmount('');
  };
  return (
    <div class="tracker__row">
      <span class="tracker__label">Hit Points</span>
      <strong class="tracker__value">
        {tracked.remaining} / {tracked.maximum}
      </strong>
      <input
        class="tracker__amount"
        type="number"
        min={0}
        max={999}
        inputMode="numeric"
        aria-label="Hit Points amount"
        value={amount}
        onInput={(e) => setAmount(e.currentTarget.value)}
      />
      <button
        type="button"
        class="button button--small"
        disabled={!valid || value === 0 || tracked.remaining === 0}
        onClick={() => apply(tracked.remaining - value)}
      >
        Damage
      </button>
      <button
        type="button"
        class="button button--small"
        disabled={!valid || value === 0 || tracked.remaining === tracked.maximum}
        onClick={() => apply(tracked.remaining + value)}
      >
        Heal
      </button>
      <button
        type="button"
        class="button button--small button--ghost"
        disabled={!valid || value === tracked.remaining}
        onClick={() => apply(value)}
      >
        Set
      </button>
    </div>
  );
}

function Counter({ tracked, set }: { readonly tracked: TrackedResource; readonly set: Setter }) {
  return (
    <div class="tracker__row">
      <span class="tracker__label">{tracked.label}</span>
      <strong class="tracker__value">
        {tracked.remaining} of {tracked.maximum} left
      </strong>
      <button
        type="button"
        class="button button--small"
        aria-label={`Spend one: ${tracked.label}`}
        disabled={tracked.remaining === 0}
        onClick={() => set(tracked, tracked.remaining - 1)}
      >
        Spend
      </button>
      <button
        type="button"
        class="button button--small button--ghost"
        aria-label={`Restore one: ${tracked.label}`}
        disabled={tracked.remaining === tracked.maximum}
        onClick={() => set(tracked, tracked.remaining + 1)}
      >
        Restore
      </button>
    </div>
  );
}
