import { useJournalSearch } from './journal-focus';
import type { PlayerView } from '@btb/protocol';
import type { HandoutReader } from '../view-models/adventure';

/** The projection is the authority on recipients. Never infer that a reply
 * is private just because one player kept a fact from the exchange. */
export function JournalNotes({
  view,
  handouts,
  personal,
}: {
  view: PlayerView;
  handouts: HandoutReader;
  personal: boolean;
}) {
  const { field, query, setQuery, clearSearch } = useJournalSearch();
  const needle = query.trim().toLowerCase();
  const matches = (title: string, text: string) =>
    (title + ' ' + text).toLowerCase().includes(needle);
  const entries = view.journal.filter((e) => e.private === personal && matches(e.title, e.text));
  const documents = view.handouts.filter((h) => h.private === personal && matches(h.title, h.text));
  const narrations = personal
    ? view.chronicle.filter((line) => line.private && matches('Narration', line.text)).reverse()
    : [];
  const total = entries.length + documents.length + narrations.length;
  return (
    <section aria-label={personal ? 'Personal journal' : 'Shared journal'}>
      <h3>
        {personal ? 'Only you' : 'Discoveries'} · {total}
      </h3>
      {personal && <small>Notes, handouts and recent narration sent to you.</small>}
      <div class="event-review__filters">
        <input
          ref={field}
          type="search"
          value={query}
          autoComplete="off"
          aria-label={personal ? 'Search personal journal' : 'Search journal'}
          placeholder={personal ? 'Find a name or phrase' : 'Search discoveries'}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        {query && (
          <button type="button" class="chip" onClick={clearSearch}>
            Clear search
          </button>
        )}
      </div>
      {!total && (
        <p role="status">
          {needle
            ? 'No matching entries.'
            : personal
              ? 'No personal entries yet.'
              : 'Nothing learned yet.'}
        </p>
      )}
      {!!narrations.length && (
        <>
          <h4>Private narration</h4>
          <ul class="play__journal">
            {narrations.map((line) => (
              <li key={line.adjudicationId}>
                <p>{line.text}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {!!entries.length && (
        <>
          {personal && <h4>Notes and whispers</h4>}
          <ul class="play__journal">
            {entries.map((entry, i) => (
              <li key={i}>
                <strong>{entry.title}</strong>
                <p>{entry.text}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {!!documents.length && <h4>Handouts</h4>}
      {documents.map((h) => (
        <div class="adventure-row" key={h.id}>
          {h.title}
          <button
            type="button"
            class="chip"
            aria-label={'Read ' + h.title}
            onClick={() => handouts.show(h.id)}
          >
            Read
          </button>
        </div>
      ))}
    </section>
  );
}
