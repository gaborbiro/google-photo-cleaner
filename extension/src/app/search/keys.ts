// Search's keys (what every tab's keyboard shares is in shared/keys.ts).

import { gridKeys, SIZE_KEYS } from '../shared/keys';

export type SearchAction = 'approve' | 'mark' | 'hide' | 'selectAll' | 'enter' | 'cancel' | 'more' | 'less' | 'undo' | 'left' | 'right' | 'up' | 'down' | 'smaller' | 'larger';

/**
 * As in Duplicates, plus M / L (more / less like the selected photos), Enter and Esc for the trash question. Space
 * marks the selected photos for the trash and D trashes the marked ones, as Space and D do in Duplicates (the user,
 * 2026-12-07); Space never scrolls the page.
 */
export const searchKey = gridKeys<SearchAction>({
  d: 'approve', ' ': 'mark', h: 'hide', a: 'selectAll', Enter: 'enter', Escape: 'cancel', m: 'more', l: 'less', z: 'undo', u: 'undo',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ...SIZE_KEYS,
});
