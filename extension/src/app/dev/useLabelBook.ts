// The label book in this browser (2026-11-28), for the clutter page and the tabs it opens: every change is made to
// the book as kept just then, so an answer given in another tab (a category's finds) is never written over, and
// each page hears of the others' changes.

import { useCallback, useEffect, useState } from 'react';
import { loadBook, saveBook, type LabelBook } from '../search/labelBook';

/** Where the book is kept. */
const BOOK_KEY = 'dev-clutter-label-book';
/** Where the labels were kept before the book (until 2026-11-28): read once, to make it; left as they were. */
const KEPT_LABELS_KEY = 'dev-clutter-labels';
const KEPT_AGENT_LABELS_KEY = 'dev-clutter-agent-labels';

const stored = (): LabelBook => loadBook(localStorage.getItem(BOOK_KEY), localStorage.getItem(KEPT_LABELS_KEY), localStorage.getItem(KEPT_AGENT_LABELS_KEY));

const unreadable = (error: unknown) => `The labels kept in this browser can’t be read, so labelling is off and they are left as they are (${String(error)}).`;

export interface LabelBookState {
  /** Null when the book kept can't be read: nothing is written over it then. */
  book: LabelBook | null;
  problem: string | null;
  /** Changes the book as kept now, and keeps it. */
  change: (fn: (book: LabelBook) => LabelBook) => void;
}

export function useLabelBook(): LabelBookState {
  const [state, setState] = useState<{ book: LabelBook | null; problem: string | null }>(() => {
    try {
      return { book: stored(), problem: null };
    } catch (error) {
      return { book: null, problem: unreadable(error) };
    }
  });
  const change = useCallback((fn: (book: LabelBook) => LabelBook) => {
    let now: LabelBook;
    try {
      now = stored();
    } catch (error) {
      setState({ book: null, problem: unreadable(error) });
      return;
    }
    const next = fn(now);
    try {
      localStorage.setItem(BOOK_KEY, saveBook(next));
    } catch (error) {
      setState({ book: now, problem: `The labels couldn’t be kept in this browser, so the last answer is lost (${String(error)}).` });
      return;
    }
    setState({ book: next, problem: null });
  }, []);
  // Another tab answered (or the data was erased, which clears every key).
  useEffect(() => {
    const heard = (e: StorageEvent) => {
      if (e.key !== null && e.key !== BOOK_KEY) return;
      try {
        setState({ book: stored(), problem: null });
      } catch (error) {
        setState({ book: null, problem: unreadable(error) });
      }
    };
    window.addEventListener('storage', heard);
    return () => {
      window.removeEventListener('storage', heard);
    };
  }, []);
  return { ...state, change };
}
