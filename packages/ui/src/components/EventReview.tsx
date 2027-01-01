import { useState } from 'preact/hooks';
import type { LogEntry } from '../view-models/play';

const batch = 12;
const sections = {
  action: 'Actions',
  roll: 'Rolls and combat',
  notice: 'Updates',
  room: 'Places',
  narration: 'Narration',
} as const;
const kinds = ['Check', 'Initiative', 'Attack', 'Damage', 'Healing'] as const;
type Recorded = LogEntry & { kind: keyof typeof sections };

/** Only the current recipient's existing public, committed record. Never retain an older view. */
export function EventReview({
  log,
  diceOnly = false,
}: {
  log: readonly LogEntry[];
  diceOnly?: boolean;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [limit, setLimit] = useState(batch);
  const needle = query.trim().toLowerCase();
  const shared = log.filter(
    (e): e is Recorded =>
      !e.private && e.kind !== 'streaming' && (!diceOnly || (e.kind === 'roll' && !!e.dice)),
  );
  const matches = shared
    .filter(
      (e) =>
        (category === 'all' || category === (diceOnly ? e.dice?.kind : e.kind)) &&
        (!needle ||
          [
            e.title,
            e.text,
            diceOnly ? e.dice?.method : undefined,
            diceOnly ? e.dice?.kind : undefined,
          ].some((t) => t?.toLowerCase().includes(needle))),
    )
    .reverse();
  return (
    <section
      class="event-review"
      aria-label={diceOnly ? 'Recent shared dice' : 'Recent shared events'}
    >
      <h3>{diceOnly ? 'Dice history' : 'Shared events'}</h3>
      <small>
        {diceOnly
          ? 'Shared results, newest first. An area roll may appear once per target.'
          : 'Recent entries visible to you, newest first. Private exchanges stay out of this list.'}
      </small>
      <div class="event-review__filters">
        <input
          type="search"
          aria-label={diceOnly ? 'Search dice history' : 'Search shared events'}
          placeholder={diceOnly ? 'Name, result or roll method' : 'Find a name, place or result'}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(batch);
          }}
        />
        <select
          aria-label={diceOnly ? 'Roll type' : 'Event type'}
          value={category}
          onChange={(event) => {
            setCategory(event.currentTarget.value);
            setLimit(batch);
          }}
        >
          <option value="all">{diceOnly ? 'All rolls' : 'All events'}</option>
          {diceOnly
            ? kinds.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))
            : Object.entries(sections).map(([id, name]) => (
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
          ? diceOnly
            ? 'No shared rolls yet.'
            : 'No shared events yet.'
          : !matches.length
            ? diceOnly
              ? 'No matching rolls.'
              : 'No matching events.'
            : 'Showing ' + Math.min(limit, matches.length) + ' of ' + matches.length}
      </small>
      <ol class="event-review__entries">
        {matches.slice(0, limit).map((e) => (
          <li key={e.key}>
            <strong>
              {diceOnly && e.dice ? e.dice.kind + ' · ' + e.dice.method : sections[e.kind]}
              {e.title && ' · ' + e.title}
            </strong>
            <p>{e.text}</p>
          </li>
        ))}
      </ol>
      {matches.length > limit && (
        <button class="chip" type="button" onClick={() => setLimit((previous) => previous + batch)}>
          {diceOnly ? 'Show older results' : 'Show older events'}
        </button>
      )}
    </section>
  );
}
