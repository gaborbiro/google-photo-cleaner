// A grid's selection, as in a file manager. Search's results and each Clutter page's photos answer clicks, arrows
// and A the same way (the user, 2026-12-07: a category's photos are no longer pre-selected; they work as Search's
// results do), so both models keep their selection in a GridSelection and change it only through these functions.

export interface GridSelection {
  readonly selected: Set<string>;
  /** The photo last clicked or moved to with the arrows: where a Shift range starts and what Enter opens. Not drawn: only the selection is. */
  focus: number;
  /** After Shift-click or Shift+Arrow: where the selected range starts; it ends at [focus]. */
  rangeStart: number | null;
}

/**
 * How a click selects, said on hover over each photo the grid can select: not as a line at the top of the page (the
 * user, 2026-12-07: too much going on there; the keys are on their buttons).
 */
export const SELECT_HELP = 'Click to select, Ctrl/Cmd-click to add or remove a photo, Shift-click to select a range';

/**
 * Whether the photos Space acts on are marked for the trash, drawn as Space's checkbox (the user, 2026-12-07): none
 * (empty: Space marks them), some (half ticked: Space marks the rest), or all (ticked: Space unmarks them).
 */
export type MarkState = 'none' | 'some' | 'all';

/** The [MarkState] of [keys], the photos Space would act on, given which are [marked]. */
export function markStateOf(keys: readonly string[], marked: ReadonlySet<string>): MarkState {
  const count = keys.filter((key) => marked.has(key)).length;
  return count === 0 ? 'none' : count === keys.length ? 'all' : 'some';
}

export function newSelection(): GridSelection {
  return { selected: new Set(), focus: 0, rangeStart: null };
}

/** What an arrow did: nothing (a held arrow at the edge), only a bounce at the edge, or a change of the selection. */
export type Moved = 'held' | 'bounced' | 'changed';

/**
 * A click on the photo at [index] of [keys] selects just this photo. Ctrl/Cmd-click ([additive]) adds or removes it
 * without changing the others. Shift selects the range from the photo last clicked; Ctrl/Cmd with Shift adds the
 * range. Returns whether the focus moved, for the focus feedback.
 */
export function clickAt(grid: GridSelection, keys: readonly string[], index: number, shift: boolean, additive: boolean): boolean {
  const moved = index !== grid.focus || grid.rangeStart !== null || shift;
  if (shift) {
    const start = grid.rangeStart ?? grid.focus;
    if (!additive) grid.selected.clear();
    for (const i of rangeIndices(start, index)) grid.selected.add(keys[i]!);
    grid.rangeStart = start;
  } else {
    if (additive) toggleKey(grid, keys[index]!);
    else selectOnly(grid, keys, index);
    grid.rangeStart = null;
  }
  grid.focus = index;
  return moved;
}

/**
 * Arrows: the selection moves to the next photo within the row and the column, one photo at a time, as in a file
 * manager. With nothing selected, the first unshifted press selects the photo last clicked (at first, the first one).
 * Shift+Arrow ([extend]) extends or shrinks a range from that photo. A tap at the edge bounces, a slide into it
 * ([held]) just stops.
 */
export function moveBy(grid: GridSelection, keys: readonly string[], columns: number, dx: number, dy: number, held: boolean, extend: boolean): Moved {
  if (grid.selected.size > 0 || extend) {
    const column = grid.focus % columns;
    const target = grid.focus + dx + dy * columns;
    if (column + dx < 0 || column + dx >= columns || target < 0 || target >= keys.length) {
      if (held) return 'held';
      if (extend) return 'bounced';
      selectOnly(grid, keys, grid.focus);
      return 'changed';
    }
    const start = extend ? grid.rangeStart ?? grid.focus : null;
    grid.focus = target;
    if (start !== null) {
      grid.selected.clear();
      for (const i of rangeIndices(start, target)) grid.selected.add(keys[i]!);
      grid.rangeStart = start;
      return 'changed';
    }
  }
  grid.rangeStart = null;
  selectOnly(grid, keys, grid.focus);
  return 'changed';
}

/** Selects just the photo at [index] (Home and End, the viewer closing on a photo…). */
export function selectOnly(grid: GridSelection, keys: readonly string[], index: number): void {
  grid.selected.clear();
  grid.selected.add(keys[index]!);
  grid.focus = index;
  grid.rangeStart = null;
}

/** A: selects every one of [candidates]; when they all are already, clears the selection. */
export function selectAllOf(grid: GridSelection, candidates: readonly string[]): void {
  const all = candidates.length > 0 && candidates.every((key) => grid.selected.has(key));
  grid.selected.clear();
  if (!all) for (const key of candidates) grid.selected.add(key);
  grid.rangeStart = null;
}

/** What the clicked element can tell about where it is: `Element.closest`. */
export interface Clicked {
  closest(selectors: string): unknown;
}

/** What a click may land on and still keep the selection: a photo, anything that acts, a field, and the question in the bar. */
const KEEPS_SELECTION = '.search-tile-image, button, a, input, select, textarea, .confirm';
/** Search's results until it is decided whether a click on its question's text keeps the selection too. */
const KEEPS_SELECTION_SEARCH = '.search-tile-image, button, a, input, select, textarea';

/**
 * Whether a click on [target] is on blank space of the page, which clears the selection, as in a file manager.
 * [questionKeeps]: a click on the question in the bar keeps it (a Clutter page); Search's question goes with the
 * selection today.
 */
export function clickClearsSelection(target: Clicked, questionKeeps = true): boolean {
  return !target.closest(questionKeeps ? KEEPS_SELECTION : KEEPS_SELECTION_SEARCH);
}

/** A click on blank space: nothing selected. */
export function clearSelection(grid: GridSelection): void {
  grid.selected.clear();
  grid.rangeStart = null;
}

/** Space in the viewer, or Ctrl/Cmd-click: adds or removes [key]. */
export function toggleKey(grid: GridSelection, key: string): void {
  if (grid.selected.has(key)) grid.selected.delete(key);
  else grid.selected.add(key);
}

function rangeIndices(from: number, to: number): number[] {
  const low = Math.min(from, to);
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => low + i);
}
