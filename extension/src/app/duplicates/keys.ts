// The Duplicates keys: the left hand rests on A S D F with Z below; arrows,
// Space and Enter work the grid; - and + make the photos smaller or larger (Ctrl with them still zooms the page). Shortcuts work wherever the focus is, except while typing or with
// Ctrl/Alt/Cmd held. A held arrow keeps moving, as in a file manager (at our own pace); any other
// held key counts once, so holding D or Space never decides or toggles more than intended.

export type GridAction = 'approve' | 'keep' | 'defer' | 'focusAll' | 'undo' | 'left' | 'right' | 'up' | 'down' | 'open' | 'toggle' | 'smaller' | 'larger';
export type ViewerAction = 'close' | 'previous' | 'next' | 'toggle' | 'rotate';

export interface KeyPress {
  key: string;
  repeat: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  /** Typing in a text field. */
  inTextField: boolean;
}

/** What a key press does; `ignore` lets the browser have it, `swallow` stops it doing anything. */
export type KeyResult<A> = { kind: 'act'; action: A } | { kind: 'swallow' } | { kind: 'ignore' };

/** - and + (= is + without Shift); the number pad's too. */
const SIZE_KEYS = { '-': 'smaller', '+': 'larger', '=': 'larger' } as const;

const GRID_KEYS: Record<string, GridAction> = {
  d: 'approve', f: 'keep', k: 'keep', s: 'defer', a: 'focusAll', z: 'undo', u: 'undo',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'open', ' ': 'toggle', ...SIZE_KEYS,
};

/** R turns the photo a quarter clockwise, for viewing only. */
const VIEWER_KEYS: Record<string, ViewerAction> = { Escape: 'close', ArrowLeft: 'previous', ArrowRight: 'next', ' ': 'toggle', r: 'rotate', R: 'rotate' };

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/** Whether holding [key] keeps it going (the arrows); any other key acts once however long it's held. */
export function repeatsWhenHeld(key: string): boolean {
  return ARROWS.has(key);
}

/** How long an arrow must be held before it starts repeating: shorter than the keyboard's own (about half a second). */
export const HOLD_DELAY_MS = 300;
/** Then one step this often: slower than the keyboard's repeats, easy to follow. */
export const HELD_STEP_MS = 180;

/** Runs [run] after [ms]; returns how to cancel it. */
export type Schedule = (ms: number, run: () => void) => () => void;

/**
 * Repeats a held arrow at its own pace, ignoring the keyboard's repeats (whose delay belongs to the
 * computer's settings): the first repeat after HOLD_DELAY_MS, then every HELD_STEP_MS, until released.
 */
export class HeldArrow {
  private cancel: (() => void) | null = null;
  private key: string | null = null;

  constructor(private readonly schedule: Schedule) {}

  /** The arrow [key] went down and has acted once; [step] repeats it while it stays down. */
  hold(key: string, step: () => void): void {
    this.release();
    this.key = key;
    const next = (ms: number) => {
      this.cancel = this.schedule(ms, () => {
        step();
        next(HELD_STEP_MS);
      });
    };
    next(HOLD_DELAY_MS);
  }

  /** Another key was pressed, or the window lost focus. */
  release(): void {
    this.cancel?.();
    this.cancel = null;
    this.key = null;
  }

  /**
   * [key] went up: stops the slide only if it is the held arrow. Letting go of the previous key a
   * moment after pressing the next one (quick typing) must not stop the new slide.
   */
  released(key: string): void {
    if (key === this.key) this.release();
  }
}

function usable(press: KeyPress): boolean {
  return !press.inTextField && !press.ctrlKey && !press.altKey && !press.metaKey;
}

export function gridKey(press: KeyPress): KeyResult<GridAction> {
  if (!usable(press)) return { kind: 'ignore' };
  const action = GRID_KEYS[press.key.length === 1 ? press.key.toLowerCase() : press.key];
  if (!action) return { kind: 'ignore' };
  // Space never scrolls the page or presses a button. The keyboard's own repeats act on nothing:
  // a held arrow is repeated by HeldArrow instead.
  if (press.repeat) return { kind: 'swallow' };
  return { kind: 'act', action };
}

export type SearchAction = 'approve' | 'mark' | 'hide' | 'selectAll' | 'enter' | 'cancel' | 'more' | 'less' | 'undo' | 'left' | 'right' | 'up' | 'down' | 'smaller' | 'larger';

const SEARCH_KEYS: Record<string, SearchAction> = {
  d: 'approve', ' ': 'mark', h: 'hide', a: 'selectAll', Enter: 'enter', Escape: 'cancel', m: 'more', l: 'less', z: 'undo', u: 'undo',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ...SIZE_KEYS,
};

/**
 * Search's keys: as in Duplicates, plus M / L (more / less like the selected photos), Enter and Esc for the trash
 * question. Space marks the selected photos for the trash and D trashes the marked ones, as Space and D do in
 * Duplicates (the user, 2026-12-07); Space never scrolls the page.
 */
export function searchKey(press: KeyPress): KeyResult<SearchAction> {
  if (!usable(press)) return { kind: 'ignore' };
  const action = SEARCH_KEYS[press.key.length === 1 ? press.key.toLowerCase() : press.key];
  if (!action) return { kind: 'ignore' };
  if (press.repeat) return { kind: 'swallow' };
  return { kind: 'act', action };
}

export type CategoryListAction = 'up' | 'down' | 'open' | 'close';

const CATEGORY_LIST_KEYS: Record<string, CategoryListAction> = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'open', ArrowRight: 'open', ArrowLeft: 'close' };

/**
 * The Categories list: arrows move between folds, Enter or → opens one, ← closes it. Held arrows slide. No key opens
 * Review: several folds can be open at once, and a key would act on only one of them.
 */
export function categoryListKey(press: KeyPress): KeyResult<CategoryListAction> {
  if (!usable(press)) return { kind: 'ignore' };
  const action = CATEGORY_LIST_KEYS[press.key.length === 1 ? press.key.toLowerCase() : press.key];
  if (!action) return { kind: 'ignore' };
  if (press.repeat) return { kind: 'swallow' };
  return { kind: 'act', action };
}

export type CategoryReviewAction = 'approve' | 'mark' | 'setAside' | 'selectAll' | 'enter' | 'escape' | 'first' | 'last' | 'left' | 'right' | 'up' | 'down' | 'smaller' | 'larger';

const CATEGORY_REVIEW_KEYS: Record<string, CategoryReviewAction> = {
  d: 'approve', ' ': 'mark', h: 'setAside', a: 'selectAll', Enter: 'enter', Escape: 'escape', Home: 'first', End: 'last',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ...SIZE_KEYS,
};

/**
 * A category's review page, selecting as Search does: Space marks the selected photos for the trash (or unmarks them),
 * D trashes the marked ones, H sets aside the selected photos, A select all, the
 * arrows move the selection (Shift extends it), Enter views the photo large (or confirms), Esc cancels or closes (never
 * the page: the Clutter tab goes back to the list), Home and End select the first and last photo. Space never
 * scrolls the page. No Z: every action is a visible toggle or a confirmed trashing.
 */
export function categoryReviewKey(press: KeyPress): KeyResult<CategoryReviewAction> {
  if (!usable(press)) return { kind: 'ignore' };
  const action = CATEGORY_REVIEW_KEYS[press.key.length === 1 ? press.key.toLowerCase() : press.key];
  if (!action) return { kind: 'ignore' };
  if (press.repeat) return { kind: 'swallow' };
  return { kind: 'act', action };
}

/** The viewer takes every key while open, so nothing behind it acts. */
export function viewerKey(press: KeyPress): KeyResult<ViewerAction> {
  if (!usable(press)) return { kind: 'ignore' };
  const action = VIEWER_KEYS[press.key];
  if (!action || press.repeat) return { kind: 'swallow' };
  return { kind: 'act', action };
}

/** Search also lets H hide the selection while viewing a photo. Duplicates keeps its own keys. */
export function searchViewerKey(press: KeyPress): KeyResult<ViewerAction | 'hide'> {
  if (press.key.toLowerCase() === 'h') {
    if (!usable(press)) return { kind: 'ignore' };
    return press.repeat ? { kind: 'swallow' } : { kind: 'act', action: 'hide' };
  }
  return viewerKey(press);
}
