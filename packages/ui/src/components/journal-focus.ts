import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Only an explicit Clear moves focus. Switching readers or views
 * unmounts this local state without touching the next reader's focus. */
export function useJournalSearch() {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  function clearSearch() {
    setQuery('');
    field.current?.focus();
  }
  return { field, query, setQuery, clearSearch };
}

const batch = 12;

export function useHistoryPages() {
  const list = useRef<HTMLOListElement>(null);
  const [limit, setLimit] = useState(batch);
  const firstNew = useRef<number | null>(null);
  function resetPages() {
    firstNew.current = null;
    setLimit(batch);
  }
  function showOlder() {
    firstNew.current = limit;
    setLimit(limit + batch);
  }
  // A final batch also removes the button. Move once, after the
  // new rows exist. Subsequent log updates leave the reader alone.
  useLayoutEffect(() => {
    const index = firstNew.current;
    firstNew.current = null;
    if (index === null) return;
    const row = list.current?.children.item(index);
    if (row instanceof HTMLElement) row.focus();
  }, [limit]);
  return { list, limit, resetPages, showOlder };
}
