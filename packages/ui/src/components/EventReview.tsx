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
type Recorded = LogEntry & { kind: keyof typeof sections };

/** Only the current recipient's existing public, committed record. Never retain an older view. */
export function EventReview({ log }: { log: readonly LogEntry[] }) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [limit, setLimit] = useState(batch);
  const needle = query.trim().toLowerCase();
  const shared = log.filter((e): e is Recorded => !e.private && e.kind !== 'streaming');
  const matches = shared
    .filter(
      (e) =>
        (category === 'all' || category === e.kind) &&
        (!needle || [e.title, e.text].some((t) => t?.toLowerCase().includes(needle))),
    )
    .reverse();
  return (
    <section class="event-review" aria-label="Recent shared events">
      <h3>Shared events</h3>
      <small>
        Recent entries visible to you, newest first. Private exchanges stay out of this list.
      </small>
      <div class="event-review__filters">
        <input
          type="search"
          aria-label="Search shared events"
          placeholder="Find a name, place or result"
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(batch);
          }}
        />
        <select
          aria-label="Event type"
          value={category}
          onChange={(event) => {
            setCategory(event.currentTarget.value);
            setLimit(batch);
          }}
        >
          <option value="all">All events</option>
          {Object.entries(sections).map(([id, name]) => (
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
          ? 'No shared events yet.'
          : !matches.length
            ? 'No matching events.'
            : 'Showing ' + Math.min(limit, matches.length) + ' of ' + matches.length}
      </small>
      <ol class="event-review__entries">
        {matches.slice(0, limit).map((e) => (
          <li key={e.key}>
            <strong>
              {sections[e.kind]}
              {e.title && ' · ' + e.title}
            </strong>
            <p>{e.text}</p>
          </li>
        ))}
      </ol>
      {matches.length > limit && (
        <button class="chip" type="button" onClick={() => setLimit((previous) => previous + batch)}>
          Show older events
        </button>
      )}
    </section>
  );
}
