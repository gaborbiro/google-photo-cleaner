// What Search's results and a Clutter page share: marking for the trash (shared/marking.ts), the question in the bar
// (shared/confirm.ts) and which clicks clear the selection (shared/gridSelection.ts).

import { describe, expect, it } from 'vitest';
import { confirmLook } from '../../src/app/shared/confirm';
import { clickClearsSelection, markStateOf, type Clicked } from '../../src/app/shared/gridSelection';
import { markBoxLook, markedText, markOrUnmark, toggleMark } from '../../src/app/shared/marking';

describe('marking for the trash', () => {
  it('Space marks the photos, or unmarks them when all are marked; with some marked it marks the rest', () => {
    const marked = new Set<string>();
    markOrUnmark(marked, ['a', 'b']);
    expect([...marked].sort()).toEqual(['a', 'b']);
    markOrUnmark(marked, ['b', 'c']); // b marked, c not: marks c, b stays
    expect([...marked].sort()).toEqual(['a', 'b', 'c']);
    markOrUnmark(marked, ['a', 'c']); // both marked: both unmarked, b untouched
    expect([...marked]).toEqual(['b']);
    markOrUnmark(marked, []); // nothing to act on: nothing changes
    expect([...marked]).toEqual(['b']);
  });

  it('Space in the viewer flips the photo shown only', () => {
    const marked = new Set(['a']);
    toggleMark(marked, 'b');
    expect([...marked].sort()).toEqual(['a', 'b']);
    toggleMark(marked, 'a');
    expect([...marked]).toEqual(['b']);
  });

  it('the viewer says whether the photo shown is marked', () => {
    expect(markedText(true)).toBe('Marked for the trash');
    expect(markedText(false)).toBe('Not marked for the trash');
  });

  it("Space's checkbox: empty, half ticked, ticked; away (keeping its place) while nothing is selected", () => {
    const marked = new Set(['a']);
    expect(markBoxLook(markStateOf(['b'], marked))).toEqual({ checked: false, className: 'mark-box none' });
    expect(markBoxLook(markStateOf(['a', 'b'], marked))).toEqual({ checked: 'mixed', className: 'mark-box some' });
    expect(markBoxLook(markStateOf(['a'], marked))).toEqual({ checked: true, className: 'mark-box all' });
    expect(markBoxLook(null)).toEqual({ checked: false, className: 'mark-box away' });
  });
});

describe('the question in the bar', () => {
  it('is red when it trashes, calm when nothing is trashed', () => {
    expect(confirmLook(true)).toEqual({ className: 'confirm', buttonClassName: 'danger' });
    expect(confirmLook(false)).toEqual({ className: 'confirm confirm-hide', buttonClassName: 'primary' });
  });
});

describe('a click on blank space clears the selection', () => {
  /** An element inside the elements matching any of [inside]. */
  const at = (...inside: string[]): Clicked => ({ closest: (selectors) => (selectors.split(', ').some((s) => inside.includes(s)) ? {} : null) });

  it('but not a click on a photo, a button, a link, a field or the question', () => {
    expect(clickClearsSelection(at())).toBe(true);
    expect(clickClearsSelection(at('.category-page'))).toBe(true);
    for (const keeps of ['.search-tile-image', 'button', 'a', 'input', 'select', 'textarea', '.confirm']) {
      expect(clickClearsSelection(at(keeps))).toBe(false);
    }
  });

  it("on Search a click on the question's text clears it still", () => {
    expect(clickClearsSelection(at('.confirm'), false)).toBe(true);
    expect(clickClearsSelection(at('button', '.confirm'), false)).toBe(false);
    expect(clickClearsSelection(at('.search-tile-image'), false)).toBe(false);
  });
});
