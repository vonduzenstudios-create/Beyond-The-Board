import { useState } from 'preact/hooks';
import { useJournalSearch } from './journal-focus';
import type { PlayerView } from '@btb/protocol';

/** The current reader's projection supplies the full list. Do not look
 * up definitions, infer goals from the transcript or read personal notes. */
export function QuestJournal({
  view,
}: {
  view: Pick<PlayerView, 'objectives' | 'adventureState' | 'ending'>;
}) {
  const { field, query, setQuery, clearSearch } = useJournalSearch();
  const [filter, choose] = useState('all');
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const objectives = view.objectives.filter(
    (goal) =>
      matches(goal.text) &&
      (filter === 'all' ||
        (filter === 'optional'
          ? goal.optional
          : filter === 'complete'
            ? goal.complete
            : !goal.complete)),
  );
  const progress =
    filter === 'all'
      ? view.adventureState.filter((entry) => matches(entry.label + ' ' + entry.value))
      : [];
  const ending = filter === 'all' && view.ending && matches(view.ending.text) ? view.ending : null;
  const done = view.objectives.filter((o) => o.complete).length;
  const filtered = filter !== 'all' || !!needle;
  return (
    <section aria-label="Quest journal">
      <h3>
        Party objectives · {done} of {view.objectives.length} complete
      </h3>
      <div class="event-review__filters">
        <input
          ref={field}
          type="search"
          autoComplete="off"
          aria-label="Search quest journal"
          placeholder="Find an objective or update"
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <select
          aria-label="Objective status"
          value={filter}
          onChange={(e) => choose(e.currentTarget.value)}
        >
          <option value="all">All progress</option>
          <option value="open">Open objectives</option>
          <option value="optional">Optional objectives</option>
          <option value="complete">Completed objectives</option>
        </select>
        {(filter !== 'all' || query) && (
          <button
            type="button"
            class="chip"
            onClick={() => {
              clearSearch();
              choose('all');
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      {!objectives.length && !progress.length && !ending && (
        <p role="status">
          {filtered ? 'No matching quest entries.' : 'No party objectives or updates yet.'}
        </p>
      )}
      {!!objectives.length && (
        <ul class="event-review__entries" aria-label="Party objectives">
          {objectives.map((goal) => (
            <li key={goal.id}>
              <strong>
                {goal.complete ? 'Done' : 'Open'}
                {goal.optional ? ' · Optional' : ''}
              </strong>
              <p>{goal.text}</p>
            </li>
          ))}
        </ul>
      )}
      {!!progress.length && (
        <>
          <h4>Current situation</h4>
          <ul class="play__state" aria-label="Quest progress">
            {progress.map((entry) => (
              <li key={entry.id}>
                <span class="play__label">{entry.label}</span> {entry.value}
              </li>
            ))}
          </ul>
        </>
      )}
      {ending && (
        <>
          <h4>Outcome</h4>
          <p class="play__objective play__objective--done">{ending.text}</p>
        </>
      )}
    </section>
  );
}
