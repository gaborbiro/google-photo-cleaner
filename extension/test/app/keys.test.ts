import { describe, expect, it } from 'vitest';
import { categoryListKey, categoryReviewKey } from '../../src/app/categories/keys';
import { gridKey } from '../../src/app/duplicates/keys';
import { searchKey } from '../../src/app/search/keys';
import { HELD_STEP_MS, HeldArrow, HOLD_DELAY_MS, repeatsWhenHeld, viewerKey, viewerKeyWithHide, viewerKeyWithKeep, type KeyPress } from '../../src/app/shared/keys';

const press = (key: string, opts: Partial<KeyPress> = {}): KeyPress => ({ key, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, inTextField: false, ...opts });

describe('Duplicates keys', () => {
  it('the left hand decides: D trash, K keep, S skip, A all, Z (or U) undo; F no longer keeps (the user, 2026-12-08)', () => {
    expect(['d', 'k', 's', 'a', 'z', 'u', 'D', 'K'].map((k) => gridKey(press(k)))).toEqual(
      ['approve', 'keep', 'defer', 'focusAll', 'undo', 'undo', 'approve', 'keep'].map((action) => ({ kind: 'act', action })),
    );
    expect(gridKey(press('f'))).toEqual({ kind: 'ignore' });
  });

  it('- and + (or =, + without Shift) make the photos smaller and larger, in Duplicates and Search; Ctrl with them still zooms the page', () => {
    for (const keyMap of [gridKey, searchKey]) {
      expect(['-', '+', '='].map((k) => keyMap(press(k)))).toEqual(['smaller', 'larger', 'larger'].map((action) => ({ kind: 'act', action })));
      expect(keyMap(press('+', { ctrlKey: true }))).toEqual({ kind: 'ignore' });
      expect(keyMap(press('-', { inTextField: true }))).toEqual({ kind: 'ignore' });
    }
  });

  it('arrows, Enter and Space work the grid', () => {
    expect(gridKey(press('ArrowUp'))).toEqual({ kind: 'act', action: 'up' });
    expect(gridKey(press('ArrowRight', { shiftKey: true }))).toEqual({ kind: 'act', action: 'right' });
    expect(searchKey(press('ArrowRight', { shiftKey: true }))).toEqual({ kind: 'act', action: 'right' });
    expect(gridKey(press('Enter'))).toEqual({ kind: 'act', action: 'open' });
    expect(gridKey(press(' '))).toEqual({ kind: 'act', action: 'toggle' });
  });

  it("the keyboard's own repeats act on nothing: only the arrows keep going when held, at our pace", () => {
    expect(gridKey(press('ArrowRight', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(viewerKey(press('ArrowLeft', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(gridKey(press(' ', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].every(repeatsWhenHeld)).toBe(true);
    expect([' ', 'd', 'f', 'Enter', 'Escape'].some(repeatsWhenHeld)).toBe(false);
  });

  it('a held arrow repeats first after 300 ms, then every HELD_STEP_MS, until released', () => {
    // A fake clock: a scheduled step runs when its time comes.
    let now = 0;
    let pending: { at: number; run: () => void } | null = null;
    const held = new HeldArrow((ms, run) => {
      const entry = { at: now + ms, run };
      pending = entry;
      return () => {
        if (pending === entry) pending = null;
      };
    });
    const advanceTo = (t: number) => {
      for (let due = pending; due !== null && due.at <= t; due = pending) {
        now = due.at;
        pending = null;
        due.run();
      }
      now = t;
    };
    let steps = 0;
    held.hold('ArrowLeft', () => steps++);
    advanceTo(HOLD_DELAY_MS - 1);
    expect(steps).toBe(0);
    advanceTo(HOLD_DELAY_MS);
    expect(steps).toBe(1);
    advanceTo(HOLD_DELAY_MS + 3 * HELD_STEP_MS);
    expect(steps).toBe(4);
    // Letting go of another key (the previous one, a moment late) doesn't stop the slide.
    held.released('ArrowRight');
    advanceTo(HOLD_DELAY_MS + 4 * HELD_STEP_MS);
    expect(steps).toBe(5);
    held.released('ArrowLeft');
    advanceTo(10_000);
    expect(steps).toBe(5);
    expect(HOLD_DELAY_MS).toBe(300);
  });

  it('typing and shortcuts with Ctrl, Alt or Cmd are left alone', () => {
    expect(gridKey(press('d', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(gridKey(press('d', { inTextField: true }))).toEqual({ kind: 'ignore' });
    expect(gridKey(press('z', { ctrlKey: true }))).toEqual({ kind: 'ignore' });
    expect(gridKey(press('q'))).toEqual({ kind: 'ignore' });
  });

  it('Search: D trash, Space mark, A all, M / L more or less like the selection, Enter / Esc for the question, Z undo', () => {
    expect(['d', ' ', 'a', 'm', 'l', 'Enter', 'Escape', 'z', 'ArrowDown'].map((k) => searchKey(press(k)))).toEqual(
      ['approve', 'mark', 'selectAll', 'more', 'less', 'enter', 'cancel', 'undo', 'down'].map((action) => ({ kind: 'act', action })),
    );
    expect(searchKey(press(' ', { repeat: true }))).toEqual({ kind: 'swallow' }); // held, it marks once and never scrolls the page
    expect(searchKey(press(' ', { inTextField: true }))).toEqual({ kind: 'ignore' }); // a space in the description
    expect(searchKey(press('m', { inTextField: true }))).toEqual({ kind: 'ignore' }); // typing a description
    expect(searchKey(press('d', { repeat: true }))).toEqual({ kind: 'swallow' });
  });

  it('the viewer takes every key while open', () => {
    expect(viewerKey(press('Escape'))).toEqual({ kind: 'act', action: 'close' });
    expect(viewerKey(press('ArrowRight'))).toEqual({ kind: 'act', action: 'next' });
    expect(viewerKey(press(' '))).toEqual({ kind: 'act', action: 'toggle' });
    expect(viewerKey(press('r'))).toEqual({ kind: 'act', action: 'rotate' });
    expect(viewerKey(press('R'))).toEqual({ kind: 'act', action: 'rotate' });
    expect(viewerKey(press('r', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(viewerKey(press('d'))).toEqual({ kind: 'swallow' });
    expect(viewerKey(press('Enter'))).toEqual({ kind: 'swallow' });
  });

  it('H hides Search results once, except while typing or using a browser shortcut; Delete does nothing', () => {
    for (const map of [searchKey, viewerKeyWithHide]) {
      expect(map(press('h'))).toEqual({ kind: 'act', action: 'hide' });
      expect(map(press('H'))).toEqual({ kind: 'act', action: 'hide' });
      expect(map(press('h', { repeat: true }))).toEqual({ kind: 'swallow' });
      for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'inTextField'] as const) {
        expect(map(press('h', { [modifier]: true }))).toEqual({ kind: 'ignore' });
      }
    }
    expect(searchKey(press('Delete'))).toEqual({ kind: 'ignore' });
    expect(searchKey(press('Backspace'))).toEqual({ kind: 'ignore' });
    expect(gridKey(press('h'))).toEqual({ kind: 'ignore' });
    expect(viewerKey(press('h'))).toEqual({ kind: 'swallow' });
  });

  it('K keeps the photo shown in Clutter’s large view, once; H does nothing there', () => {
    expect(viewerKeyWithKeep(press('k'))).toEqual({ kind: 'act', action: 'keep' });
    expect(viewerKeyWithKeep(press('K'))).toEqual({ kind: 'act', action: 'keep' });
    expect(viewerKeyWithKeep(press('k', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(viewerKeyWithKeep(press('k', { ctrlKey: true }))).toEqual({ kind: 'ignore' });
    expect(viewerKeyWithKeep(press('h'))).toEqual({ kind: 'swallow' });
  });
});

describe('Categories keys', () => {
  it('the list: ↑ ↓ between folds, Enter or → opens one, ← closes it; no key reviews (several folds can be open)', () => {
    expect(['ArrowUp', 'ArrowDown', 'Enter', 'ArrowRight', 'ArrowLeft'].map((k) => categoryListKey(press(k)))).toEqual(
      ['up', 'down', 'open', 'open', 'close'].map((action) => ({ kind: 'act', action })),
    );
    expect(categoryListKey(press('r'))).toEqual({ kind: 'ignore' });
    expect(categoryListKey(press('R'))).toEqual({ kind: 'ignore' });
    expect(categoryListKey(press('d'))).toEqual({ kind: 'ignore' });
    expect(categoryListKey(press('ArrowDown', { repeat: true }))).toEqual({ kind: 'swallow' }); // held arrows slide at our pace
    expect(categoryListKey(press('r', { ctrlKey: true }))).toEqual({ kind: 'ignore' }); // reloading the page
  });

  it('a review page: D trash, Space mark, K keep, A all, Enter, Esc, Home, End, arrows (Shift too), − and +; no Z, as in Search', () => {
    const keys = ['d', ' ', 'k', 'a', 'Enter', 'Escape', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '-', '+'];
    expect(keys.map((k) => categoryReviewKey(press(k)))).toEqual(
      ['approve', 'mark', 'keep', 'selectAll', 'enter', 'escape', 'first', 'last', 'left', 'right', 'up', 'down', 'smaller', 'larger'].map((action) => ({ kind: 'act', action })),
    );
    expect(categoryReviewKey(press('ArrowRight', { shiftKey: true }))).toEqual({ kind: 'act', action: 'right' });
    // Space held marks once (and never scrolls the page).
    expect(categoryReviewKey(press(' ', { repeat: true }))).toEqual({ kind: 'swallow' });
    expect(categoryReviewKey(press('z'))).toEqual({ kind: 'ignore' });
    expect(categoryReviewKey(press('h'))).toEqual({ kind: 'ignore' }); // H was Doesn't belong, which Keep replaced
    expect(categoryReviewKey(press('d', { repeat: true }))).toEqual({ kind: 'swallow' });
    // Typing in the Like box: the letters are the description's.
    for (const k of ['d', 'k', 'a', ' ']) expect(categoryReviewKey(press(k, { inTextField: true }))).toEqual({ kind: 'ignore' });
  });
});
