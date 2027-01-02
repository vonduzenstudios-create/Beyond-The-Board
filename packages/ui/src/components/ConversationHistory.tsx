import { useHistoryPages, useJournalSearch } from './journal-focus';
import type { LogEntry } from '../view-models/play';

interface Exchange {
  id: number;
  action?: string;
  narration?: string;
}

// The two records have independent retention windows. Use the latest
// committed part for ordering and never pair entries by proximity.
function conversations(log: readonly LogEntry[]) {
  const entries = new Map<number, Exchange>();
  for (const entry of log) {
    if (
      entry.private ||
      entry.exchangeId === undefined ||
      (entry.kind !== 'action' && entry.kind !== 'narration')
    )
      continue;
    const id = entry.exchangeId;
    const row: Exchange = entries.get(id) ?? { id };
    row[entry.kind] = entry.text;
    entries.delete(id);
    entries.set(id, row);
  }
  return Array.from(entries.values()).reverse();
}

export function ConversationHistory({ log }: { log: readonly LogEntry[] }) {
  const { field, query, setQuery, clearSearch } = useJournalSearch();
  const { list, limit, resetPages, showOlder } = useHistoryPages();
  const needle = query.trim().toLowerCase();
  const entries = conversations(log);
  const matches = needle
    ? entries.filter(
        ({ action, narration }) =>
          action?.toLowerCase().includes(needle) || narration?.toLowerCase().includes(needle),
      )
    : entries;
  const clear = () => {
    clearSearch();
    resetPages();
  };
  return (
    <section class="event-review" aria-label="Shared conversations">
      <h3>Conversation history</h3>
      <small>
        Latest public exchanges first. Only the parts still in your history appear here.
      </small>
      <div class="event-review__filters">
        <input
          ref={field}
          type="search"
          aria-label="Search conversation history"
          placeholder="Find a name or phrase"
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            resetPages();
          }}
        />
        {query && (
          <button class="chip" type="button" onClick={clear}>
            Clear search
          </button>
        )}
      </div>
      <small role="status">
        {!entries.length
          ? 'No shared conversations yet.'
          : !matches.length
            ? 'No matching conversations.'
            : 'Showing ' + Math.min(limit, matches.length) + ' of ' + matches.length}
      </small>
      <ol ref={list} class="event-review__entries">
        {matches.slice(0, limit).map(({ id, action, narration }) => (
          <li key={id} tabIndex={-1}>
            {action !== undefined && (
              <>
                <strong>Declaration</strong>
                <p>{action}</p>
              </>
            )}
            {narration !== undefined && (
              <>
                <strong>Narration</strong>
                <p>{narration}</p>
              </>
            )}
          </li>
        ))}
      </ol>
      {matches.length > limit && (
        <button class="chip" type="button" onClick={showOlder}>
          Show older conversations
        </button>
      )}
    </section>
  );
}
