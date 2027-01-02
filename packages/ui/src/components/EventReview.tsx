import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { useHistoryPages, useJournalSearch } from './journal-focus';
import { recordedWeaponSets } from '@btb/rules';
import type { LogEntry } from '../view-models/play';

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
    hint: 'Name, method, d20 17, total 9 or modifier',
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
function rollRows(dice: Roll): [string, string][] {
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
  const rows: [string, string][] = [];
  if (sets) {
    rows.push(
      ['Set A' + (sets.winner === 'A' ? ' · kept' : ''), raw(dice.rawDice.slice(0, sets.n))],
      [
        'Set B' + (sets.winner === 'B' ? ' · kept' : ''),
        raw(dice.rawDice.slice(sets.n, 2 * sets.n)),
      ],
    );
    if (dice.rawDice.length > 2 * sets.n)
      rows.push(['Extra dice', raw(dice.rawDice.slice(2 * sets.n))]);
  } else rows.push(['Rolled', raw(dice.rawDice)]);
  rows.push(['Kept', kept.join(', ')]);
  if (dice.modifiers.length)
    rows.push(['Modifiers', dice.modifiers.map((m) => m.label + ' ' + signed(m.value)).join(', ')]);
  rows.push(['Modifier total', signed(dice.modifierTotal)], ['Roll total', String(dice.total)]);
  return rows;
}

/** Match the same rows the player can expand. A typed minus is
 * equivalent to the displayed minus, and middle dots are optional. */
function detailText(text: string) {
  return text
    .toLowerCase()
    .replaceAll('−', '-')
    .replace(/[\s·,]+/g, ' ')
    .trim();
}

function matchesRollDetails(dice: Roll, query: string) {
  if (!query) return false;
  if (dice.modifiers.some((m) => detailText(m.label).includes(query))) return true;
  const number = /^[+-]?\d+$/.test(query);
  return rollRows(dice).some(([label, value]) => {
    const row = detailText(label + ' ' + value);
    if (number) return row.split(/[\s()→]+/).some((part) => part === query || part === '+' + query);
    // Keep a face of 1 distinct from 10 through 19.
    if (/\d$/.test(query)) return (row + ' ').includes(query + ' ');
    return row.includes(query);
  });
}

function RollDetails({ dice }: { dice: Roll }) {
  return (
    <details class="roll-details">
      <summary>Roll details</summary>
      <dl>
        {rollRows(dice).map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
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
  const { field, query, setQuery, clearSearch } = useJournalSearch();
  const { list, limit, resetPages, showOlder } = useHistoryPages();
  const [category, setCategory] = useState('all');
  const needle = query.trim().toLowerCase();
  const detailQuery = mode === 'dice' ? detailText(needle) : '';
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
        (mode === 'dice' && e.dice && matchesRollDetails(e.dice, detailQuery))
      );
    })
    .reverse();
  return (
    <section class="event-review" aria-label={panel.name}>
      <h3>{panel.title}</h3>
      <small>{panel.note}</small>
      <div class="event-review__filters">
        <input
          ref={field}
          type="search"
          aria-label={panel.search}
          placeholder={panel.hint}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            resetPages();
          }}
        />
        <select
          aria-label={panel.filter}
          value={category}
          onChange={(event) => {
            setCategory(event.currentTarget.value);
            resetPages();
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
              clearSearch();
              setCategory('all');
              resetPages();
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
      <ol ref={list} class="event-review__entries">
        {matches.slice(0, limit).map((e) => (
          <li key={e.key} tabIndex={-1}>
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
        <button class="chip" type="button" onClick={showOlder}>
          {panel.older}
        </button>
      )}
    </section>
  );
}
