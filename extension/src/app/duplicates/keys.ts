// The Duplicates keys: the left hand rests on A S D with Z below; K keeps, as in Clutter (F did until 2026-12-08, when
// Keep became one key in both tabs); arrows, Space and Enter work the grid; - and + make the photos smaller or larger.
// What every tab's keyboard shares is in shared/keys.ts.

import { gridKeys, SIZE_KEYS } from '../shared/keys';

export type GridAction = 'approve' | 'keep' | 'defer' | 'focusAll' | 'undo' | 'left' | 'right' | 'up' | 'down' | 'open' | 'toggle' | 'smaller' | 'larger';

export const gridKey = gridKeys<GridAction>({
  d: 'approve', k: 'keep', s: 'defer', a: 'focusAll', z: 'undo', u: 'undo',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'open', ' ': 'toggle', ...SIZE_KEYS,
});
