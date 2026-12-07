// Marking photos for the trash, apart from the selection (shared/gridSelection.ts). Search's results and each Clutter
// page's photos mark the same way (the user, 2026-12-07): Space marks the selected photos, or unmarks them when they
// all are marked already, Space in the viewer flips the photo shown, and D trashes what is marked. Both models keep
// their marks in a Set and change it only through these functions.

import type { MarkState } from './gridSelection';

/**
 * Space on the grid: marks [keys] for the trash, or unmarks them when every one is marked already (as Space toggles
 * the trash in Duplicates). [keys] are only those that may be marked: the caller leaves out what can't be trashed.
 */
export function markOrUnmark(marked: Set<string>, keys: readonly string[]): void {
  const unmark = keys.every((key) => marked.has(key));
  for (const key of keys) {
    if (unmark) marked.delete(key);
    else marked.add(key);
  }
}

/** Space in the viewer: the photo shown is marked for the trash, or unmarked. */
export function toggleMark(marked: Set<string>, key: string): void {
  if (marked.has(key)) marked.delete(key);
  else marked.add(key);
}

/** What the viewer says of the photo shown, marked or not. */
export function markedText(marked: boolean): string {
  return marked ? 'Marked for the trash' : 'Not marked for the trash';
}

/** How Space's checkbox is drawn (`ui/Workbench.tsx`'s MarkBox): its `aria-checked` and its class. */
export interface MarkBoxLook {
  checked: boolean | 'mixed';
  className: string;
}

/**
 * Space's checkbox for [state] (the user, 2026-12-07): ticked when every photo Space acts on is marked, half ticked
 * when some are, empty when none are. With nothing selected (null) it isn't shown (`away`), but keeps its place, so
 * the buttons beside it never move.
 */
export function markBoxLook(state: MarkState | null): MarkBoxLook {
  if (state === null) return { checked: false, className: 'mark-box away' };
  return { checked: state === 'all' ? true : state === 'some' ? 'mixed' : false, className: `mark-box ${state}` };
}
