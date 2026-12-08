// The Clutter tab's keys, on the list and on a category's review page (what every tab's keyboard shares is in
// shared/keys.ts).

import { gridKeys, SIZE_KEYS } from '../shared/keys';

export type CategoryListAction = 'up' | 'down' | 'open' | 'close';

/**
 * The list: arrows move between folds, Enter or → opens one, ← closes it. Held arrows slide. No key opens Review:
 * several folds can be open at once, and a key would act on only one of them.
 */
export const categoryListKey = gridKeys<CategoryListAction>({ ArrowUp: 'up', ArrowDown: 'down', Enter: 'open', ArrowRight: 'open', ArrowLeft: 'close' });

export type CategoryReviewAction = 'approve' | 'mark' | 'keep' | 'selectAll' | 'enter' | 'escape' | 'first' | 'last' | 'left' | 'right' | 'up' | 'down' | 'smaller' | 'larger';

/**
 * A category's review page, selecting as Search does: Space marks the selected photos for the trash (or unmarks them),
 * D trashes the marked ones, K keeps the selected photos (or stops keeping them), A select all, the arrows move the selection (Shift
 * extends it), Enter views the photo large (or confirms), Esc cancels or closes (never the page: the Clutter tab goes
 * back to the list), Home and End select the first and last photo. Space never scrolls the page. No Z: every action is
 * a visible toggle or a confirmed trashing.
 */
export const categoryReviewKey = gridKeys<CategoryReviewAction>({
  d: 'approve', ' ': 'mark', k: 'keep', a: 'selectAll', Enter: 'enter', Escape: 'escape', Home: 'first', End: 'last',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ...SIZE_KEYS,
});
