import { useState } from 'preact/hooks';
import { recordedWeaponSets } from '@btb/rules';
import type { LogEntry } from '../view-models/play';

const batch = 12;
const sections = {
  action: 'Actions',
  roll: 'Rolls and combat',
  notice: 'Updates',
  room: 'Places',
  narration: 'Narration',
} as const;
const combatLabels = {
  encounter: 'Encounter',
  initiative: 'Initiative',
  attack: 'Attack',
  damage: 'Damage',
  'combat-action': 'Action',
  fled: 'Retreat',
} satisfies Record<NonNullable<LogEntry['combat']>['kind'], string>;
const kinds = [
  'Check',
  'Initiative',
  'Attack',
  'Damage',
  'Healing',
  'Saving throw',
  'Death save',
] as const;
const panels = {
  events: {
    name: 'Recent shared events',
    title: 'Shared events',
    note: 'Recent entries visible to you, newest first. Private exchanges stay out of this list.',
    search: 'Search shared events',
    hint: 'Find a name, place or result',
    filter: 'Event type',
    all: 'All events',
    options: Object.entries(sections),
    empty: 'No shared events yet.',
    missing: 'No matching events.',
    older: 'Show older events',
  },
  dice: {
    name: 'Recent shared dice',
    title: 'Dice history',
    note: 'Shared results, newest first. An area roll may appear once per target.',
    search: 'Search dice history',
    hint: 'Name, result, method, die or modifier',
    filter: 'Roll type',
    all: 'All rolls',
    options: kinds.map((name) => [name, name] as const),
    empty: 'No shared rolls yet.',
    missing: 'No matching rolls.',
    older: 'Show older results',
  },
  combat: {
    name: 'Recent shared combat',
    title: 'Combat log',
    note: 'Shared combat entries, newest first. Older fights may be incomplete.',
    search: 'Search combat log',
    hint: 'Fight, combatant or result',
    filter: 'Combat entry type',
    all: 'All combat entries',
    options: Object.entries(combatLabels),
    empty: 'No shared combat entries yet.',
    missing: 'No matching combat entries.',
    older: 'Show older combat entries',
  },
};

type Recorded = LogEntry & { kind: keyof typeof sections };

type Roll = NonNullable<LogEntry['dice']>;

/** Preserve face order and the recorded result. Flat bonuses already
 * include any Tactical Mind die, while Bane is a separate kept face. */
function RollDetails({ dice }: { dice: Roll }) {
  const sets = recordedWeaponSets(dice);
  const raw = (faces: Roll['rawDice']) =>
    faces.map((die) => 'd' + die.sides + ' · ' + die.value).join(', ');
  const signed = (n: number) => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');
  const kept = dice.kept.map((value, index) =>
    dice.bane && index === dice.kept.length - 1
      ? '−' + value + ' (Bane)'
      : dice.greatWeaponFighting && value < 3
        ? value + '→3'
        : String(value),
  );
  return (
    <details class="roll-details">
      <summary>Roll details</summary>
      <dl>
        {sets ? (
          <>
            <dt>Set A{sets.winner === 'A' && ' · kept'}</dt>
            <dd>{raw(dice.rawDice.slice(0, sets.n))}</dd>
            <dt>Set B{sets.winner === 'B' && ' · kept'}</dt>
            <dd>{raw(dice.rawDice.slice(sets.n, 2 * sets.n))}</dd>
            {dice.rawDice.length > 2 * sets.n && (
              <>
                <dt>Extra dice</dt>
                <dd>{raw(dice.rawDice.slice(2 * sets.n))}</dd>
              </>
            )}
          </>
        ) : (
          <>
            <dt>Rolled</dt>
            <dd>{raw(dice.rawDice)}</dd>
          </>
        )}
        <dt>Kept</dt>
        <dd>{kept.join(', ')}</dd>
        {dice.modifiers.length > 0 && (
          <>
            <dt>Modifiers</dt>
            <dd>{dice.modifiers.map((mod) => mod.label + ' ' + signed(mod.value)).join(', ')}</dd>
          </>
        )}
        <dt>Modifier total</dt>
        <dd>{signed(dice.modifierTotal)}</dd>
        <dt>Roll total</dt>
        <dd>{dice.total}</dd>
      </dl>
    </details>
  );
}

/** Only the current recipient's existing public, committed record. Never retain an older view. */
export function EventReview({
  log,
  mode = 'events',
}: {
  log: readonly LogEntry[];
  mode?: keyof typeof panels;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [limit, setLimit] = useState(batch);
  const needle = query.trim().toLowerCase();
  const panel = panels[mode];
  const shared = log.filter((e): e is Recorded => {
    if (e.private || e.kind === 'streaming') return false;
    if (mode === 'dice') return e.kind === 'roll' && !!e.dice;
    return mode === 'events' || !!e.combat;
  });
  function heading(e: Recorded) {
    if (mode === 'dice' && e.dice) return e.dice.kind + ' · ' + e.dice.method;
    if (mode === 'combat' && e.combat) return combatLabels[e.combat.kind] + ' · ' + e.combat.name;
    return sections[e.kind];
  }
  const matches = shared
    .filter((e) => {
      const kind = mode === 'dice' ? e.dice?.kind : mode === 'combat' ? e.combat?.kind : e.kind;
      if (category !== 'all' && category !== kind) return false;
      return (
        !needle ||
        [e.title, e.text, mode === 'events' ? undefined : heading(e)].some((t) =>
          t?.toLowerCase().includes(needle),
        ) ||
        (mode === 'dice' &&
          e.dice &&
          (e.dice.rawDice.some((die) => 'd' + die.sides === needle) ||
            e.dice.modifiers.some((mod) => mod.label.toLowerCase().includes(needle))))
      );
    })
    .reverse();
  return (
    <section class="event-review" aria-label={panel.name}>
      <h3>{panel.title}</h3>
      <small>{panel.note}</small>
      <div class="event-review__filters">
        <input
          type="search"
          aria-label={panel.search}
          placeholder={panel.hint}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(batch);
          }}
        />
        <select
          aria-label={panel.filter}
          value={category}
          onChange={(event) => {
            setCategory(event.currentTarget.value);
            setLimit(batch);
          }}
        >
          <option value="all">{panel.all}</option>
          {panel.options.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {(query || category !== 'all') && (
          <button
            type="button"
            class="chip"
            onClick={() => {
              setQuery('');
              setCategory('all');
              setLimit(batch);
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <small role="status">
        {!shared.length
          ? panel.empty
          : !matches.length
            ? panel.missing
            : 'Showing ' + Math.min(limit, matches.length) + ' of ' + matches.length}
      </small>
      <ol class="event-review__entries">
        {matches.slice(0, limit).map((e) => (
          <li key={e.key}>
            <strong>
              {heading(e)}
              {e.title && ' · ' + e.title}
            </strong>
            <p>{e.text}</p>
            {mode === 'dice' && e.dice && <RollDetails dice={e.dice} />}
          </li>
        ))}
      </ol>
      {matches.length > limit && (
        <button class="chip" type="button" onClick={() => setLimit((previous) => previous + batch)}>
          {panel.older}
        </button>
      )}
    </section>
  );
}
