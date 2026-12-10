// Search & sweep's state machine and texts, with a fake library, model and trash queue.

import { describe, expect, it, vi } from 'vitest';
import { ACTION_FAILED } from '../../src/app/duplicates/reviewModel';
import type { StoredDecision } from '../../src/app/duplicates/reviewStore';
import { SearchModel, searchIntroText, type LibraryPhoto, type SearchDeps, type SearchLibrary } from '../../src/app/search/searchModel';
import { SourceError } from '../../src/app/scan/source';
import { memorySizeMemory } from '../../src/app/shared/photoSize';
import { ROTATED_TEXT } from '../../src/app/shared/viewRotation';
import { ALL_PROTECTED } from '../../src/app/shared/preferences';
import { mk, dk } from './fakes';
import type { MediaKey } from '../../src/shared/ids';

const at = (degrees: number) => Float32Array.from([Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]);

/** Photo [key] at [degrees] (the description "boxes" is at 0°), taken on day [day] of Oct 2026. */
function photo(key: string, degrees: number, day: number, opts: Partial<LibraryPhoto> = {}): LibraryPhoto {
  return { mediaKey: mk(key), dedupKey: dk(`d-${key}`), takenAtMs: new Date(2026, 9, day, 12).getTime(), takenOffsetMs: 3_600_000, locationField: 'EMPTY', thumbUrl: `thumb-${key}`, vector: at(degrees), quality: { sharpness: 100, brightness: 120, clippedDark: 0, clippedBright: 0, width: 512, height: 384 }, eligible: true, approved: false, ...opts };
}

class Fakes implements SearchDeps {
  library: SearchLibrary = {
    blocked: null,
    scanOutOfDate: false,
    photos: new Map([photo('box1', 0, 3), photo('box2', 5, 1), photo('fav', 2, 2, { eligible: false }), photo('tub', 30, 4), photo('cat', 80, 5)].map((p) => [p.mediaKey, p])),
    protection: ALL_PROTECTED,
  };
  swept: string[][] = [];
  undone: StoredDecision[] = [];
  sweepError: Error | null = null;
  /** Photos the sweep's re-check finds changed since the search (protected now, or queued elsewhere). */
  changedSince = new Set<string>();
  loads = 0;
  sizeMemory = memorySizeMemory();
  /** Every thumbnail asked for, with its size. */
  previews: string[] = [];

  async loadLibrary() {
    this.loads++;
    return this.library;
  }
  async embedQuery(_text: string, onProgress: (f: number) => void): Promise<Float32Array> {
    onProgress(0.5);
    onProgress(1);
    return at(0);
  }
  async sweep(keys: MediaKey[]) {
    if (this.sweepError) throw this.sweepError;
    const queued = keys.filter((k) => !this.changedSince.has(k));
    if (queued.length > 0) this.swept.push(queued);
    return { queued, leftOut: keys.filter((k) => this.changedSince.has(k)) };
  }
  undoError: Error | null = null;
  async undo() {
    if (this.undoError) throw this.undoError;
    return this.undone.shift() ?? null;
  }
  /** Thumbnails that fail, and how. */
  failingPreviews = new Map<string, SourceError>();
  async preview(thumbUrl: string, sizePx: number) {
    this.previews.push(`${thumbUrl}@${sizePx}`);
    const failure = this.failingPreviews.get(thumbUrl);
    if (failure) throw failure;
    return `data:${thumbUrl}`;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function searched(text = 'boxes', fakes = new Fakes()) {
  const model = new SearchModel(fakes);
  model.columnsMeasured(3);
  model.setQueryText(text);
  model.searchText();
  await settle();
  return { model, fakes, view: () => model.getView() };
}

/** Every result's tile, as the grid would draw it scrolled through end to end. */
const tilesOf = (model: SearchModel) => Array.from({ length: model.getView().count }, (_, i) => model.tileAt(i));
const keys = (model: SearchModel) => tilesOf(model).map((t) => t.mediaKey);

describe('Search & sweep', () => {
  it('hiding multiple selected results asks first, cancels, then hides without a trash decision', async () => {
    const { model, view, fakes } = await searched();
    const changed = vi.fn();
    model.onDecisionsChanged(changed);
    model.tileClicked(0, false);
    model.tileClicked(1, true);
    model.hideSelected();
    expect(keys(model)).toHaveLength(4);
    expect(view()).toMatchObject({ confirm: expect.objectContaining({ kind: 'hide', lines: [expect.stringContaining('Hide 2 selected photos')] }) });
    model.cancel();
    expect(view().confirm).toBeNull();
    expect(keys(model)).toHaveLength(4);
    model.hideSelected();
    model.enter();
    expect(keys(model)).toEqual(['tub', 'cat']);
    expect(view()).toMatchObject({ resultText: '2 best matches', trashButtonText: 'Trash marked (0)', confirm: null });
    expect(fakes.swept).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('hiding one result is immediate, preserves other selections, and never returns on sort or refinement', async () => {
    const { model, view, fakes } = await searched();
    model.tileClicked(2, false);
    model.hideResult(mk('box1'));
    expect(view().confirm).toBeNull();
    expect(tilesOf(model).filter((t) => t.selected).map((t) => t.mediaKey)).toEqual(['tub']);
    expect(tilesOf(model).find((t) => t.current)?.mediaKey).toBe('tub');
    model.setSort('oldest');
    model.addExamples('more');
    await settle();
    expect(keys(model)).not.toContain('box1');
    model.hideSelected();
    expect(keys(model)).not.toContain('tub');
    expect(view().confirm).toBeNull();
    expect(fakes.swept).toEqual([]);
    model.searchText();
    await settle();
    expect(keys(model)).toContain('box1');
    expect(keys(model)).toContain('tub');
  });

  it('hiding keeps Show more available and never brings hidden results back', async () => {
    const fakes = new Fakes();
    fakes.library.photos = new Map(Array.from({ length: 305 }, (_, i) => {
      const p = photo(`p${i}`, 0, 1);
      return [p.mediaKey, p];
    }));
    const { model, view } = await searched('boxes', fakes);
    model.hideResult(mk('p0'));
    expect(view().showMoreVisible).toBe(true);
    model.showMore();
    expect(keys(model)).toHaveLength(304);
    expect(keys(model)).not.toContain('p0');
    model.startOver();
    model.setQueryText('boxes');
    model.searchText();
    await settle();
    expect(keys(model)).toContain('p0');
  });

  it('hiding every selected result cancels a pending trash confirmation and leaves safe empty results', async () => {
    const { model, view, fakes } = await searched();
    model.selectAll();
    model.markSelected();
    model.approve();
    model.hideSelected();
    expect(view().confirm?.kind).toBe('hide');
    model.enter();
    expect(keys(model)).toEqual([]);
    expect(view()).toMatchObject({ viewer: null, confirm: null, resultText: '0 best matches', trashButtonText: 'Trash marked (0)' });
    model.enter();
    expect(fakes.swept).toEqual([]);
  });

  it('shows the best matches, none selected; protected photos never appear, only counted', async () => {
    const { model, view } = await searched();
    expect(keys(model)).toEqual(['box1', 'box2', 'tub', 'cat']);
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (0)', hiddenText: '1 protected or unknown photo hidden', searching: false, progressText: null, showMoreVisible: false });
    expect(tilesOf(model)[0]).toMatchObject({ selected: false, current: true, caption: '3 Oct 2026 · match #1', link: 'https://photos.google.com/photo/box1' });
  });

  it('says the first search gets the AI model ready', async () => {
    let release!: (v: Float32Array) => void;
    const fakes = new Fakes();
    fakes.embedQuery = () => new Promise<Float32Array>((resolve) => (release = resolve));
    const model = new SearchModel(fakes);
    model.setQueryText('boxes');
    model.searchText();
    await settle();
    expect(model.getView().progressText).toBe('Searching… the first search also gets the AI model ready on the graphics card (about 10–20 s).');
    release(at(0));
    await settle();
    expect(model.getView().progressText).toBeNull();
  });

  it('sorts the same matches by date', async () => {
    const { model } = await searched();
    model.setSort('newest');
    expect(keys(model)).toEqual(['cat', 'tub', 'box1', 'box2']);
    model.setSort('oldest');
    expect(keys(model)).toEqual(['box2', 'box1', 'tub', 'cat']);
  });

  it('more like the selected photos; less like others: they show as examples and steer the results', async () => {
    const { model, view } = await searched();
    model.tileClicked(3, false); // cat
    model.addExamples('more');
    await settle();
    expect(view().more.map((e) => e.mediaKey)).toEqual(['cat']);
    // Photos to find more of are usually ones to trash too: they stay selected.
    expect(tilesOf(model).filter((t) => t.selected).map((t) => t.mediaKey)).toEqual(['cat']);
    expect(tilesOf(model).filter((t) => t.selected)).toHaveLength(1);
    model.tileClicked(keys(model).indexOf(mk('cat')), false, true); // Ctrl-click removes cat from the selection
    const tub = keys(model).indexOf(mk('tub'));
    model.tileClicked(tub, false);
    model.addExamples('less');
    await settle();
    expect(view().less.map((e) => e.mediaKey)).toEqual(['tub']);
    expect(keys(model)).not.toContain('tub');
    expect(tilesOf(model).filter((t) => t.selected)).toEqual([]); // they were only examples
    expect(view().hiddenText).toContain('more like the unwanted examples hidden');
    model.removeExample(mk('tub'));
    await settle();
    expect(keys(model)).toContain('tub');
  });

  it('more like the selected: the selection stays, except photos no longer among the results, which the user is told of', async () => {
    const { model, view, fakes } = await searched();
    model.tileClicked(keys(model).indexOf(mk('box2')), false);
    model.tileClicked(keys(model).indexOf(mk('tub')), false, true);
    // Meanwhile tub became a favourite: the next search reads the library again and leaves it out.
    fakes.library.photos.get(mk('tub'))!.eligible = false;
    model.libraryChanged();
    model.addExamples('more');
    await settle();
    expect(view().more.map((e) => e.mediaKey)).toEqual(['box2', 'tub']);
    expect(keys(model)).not.toContain('tub');
    expect(tilesOf(model).filter((t) => t.selected).map((t) => t.mediaKey)).toEqual(['box2']);
    expect(view().notice).toMatchObject({ text: '1 selected photo is no longer among the best matches, so it is not selected now.', tone: 'caution' });
    // What the trash question counts and the sweep moves is what is shown as selected.
    model.markSelected();
    model.approve();
    expect(view().confirm!.lines[0]).toContain('Move 1 photo to the trash?');
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([['box2']]);
  });

  it('a new description starts a new selection', async () => {
    const { model, view } = await searched();
    model.tileClicked(0, false);
    model.searchText();
    await settle();
    expect(tilesOf(model).filter((t) => t.selected)).toEqual([]);
  });

  it('- and + make the results smaller and larger: the rows follow, sharper thumbnails come for what is drawn, the size is remembered', async () => {
    const { model, view, fakes } = await searched();
    expect(view()).toMatchObject({ tilePx: 160, canShrink: true, canGrow: true });
    model.rangeShown(0, 0);
    await settle();
    expect(tilesOf(model)[0]).toMatchObject({ imageUrl: 'data:thumb-box1' });
    expect(fakes.previews).toEqual(['thumb-box1@200']);
    model.columnsMeasured(4); // all four results in one row at this size
    model.focusMove(0, 1); // one row: nowhere to go
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(0);

    const pulse = view().focusPulse;
    model.resize(1);
    expect(view()).toMatchObject({ tilePx: 220, focusPulse: pulse + 1 });
    model.columnsMeasured(3); // the grid measures three of the next size a row
    model.focusMove(0, 1);
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(3); // three a row now
    // The drawn photo's sharper thumbnail is asked for at once; the smaller one stays until it comes.
    expect(fakes.previews).toEqual(['thumb-box1@200', 'thumb-box1@300']);
    expect(tilesOf(model)[0]).toMatchObject({ imageUrl: 'data:thumb-box1' });
    await settle();
    expect(fakes.sizeMemory.load()).toBe(2);

    model.resize(-1);
    expect(fakes.previews).toHaveLength(2); // sharp enough already
    model.resize(-1);
    model.resize(-1);
    expect(view()).toMatchObject({ tilePx: 120, canShrink: false, notice: { text: 'The photos are at their smallest.', tone: 'caution' } });
    expect(new SearchModel(fakes).getView().tilePx).toBe(120); // remembered for the next review tab
  });

  it('Start over clears the description, the examples and the results', async () => {
    const { model, view } = await searched();
    expect(view().canStartOver).toBe(true);
    model.tileClicked(3, false);
    model.addExamples('more');
    await settle();
    model.startOver();
    expect(view()).toMatchObject({ query: '', more: [], less: [], count: 0, focusIndex: null, resultText: null, hiddenText: null, canStartOver: false });
  });

  it('M or L with nothing selected says what to do', async () => {
    const { model, view } = await searched();
    model.addExamples('more');
    expect(view().notice!.text).toBe('Select a few example photos first.');
  });

  it('D asks first; Enter moves exactly the selection to the trash queue and out of the results', async () => {
    const { model, fakes, view } = await searched();
    model.approve();
    expect(view().notice!.text).toBe('Mark photos for the trash first: select them and press Space.');
    model.tileClicked(0, false);
    model.tileClicked(2, true); // shift: box1 to tub
    // Selected only: nothing is marked for the trash until Space (the user, 2026-12-07).
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (0)' });
    expect(tilesOf(model).filter((t) => t.trash)).toEqual([]);
    model.markSelected();
    expect(view()).toMatchObject({ trashButtonText: 'Trash marked (3)', markState: 'all' });
    model.tileClicked(3, true, true); // cat, added to the selection: half ticked
    expect(view().markState).toBe('some');
    model.tileClicked(3, false, true); // and taken out again
    expect(tilesOf(model).filter((t) => t.trash).map((t) => [t.mediaKey, t.note])).toEqual([['box1', 'Trash'], ['box2', 'Trash'], ['tub', 'Trash']]);
    model.clearSelection(); // a click on blank space: the marks stay
    expect(view().markState).toBeNull(); // nothing selected: Space's checkbox isn't shown
    model.approve();
    expect(view().confirm!.lines[0]).toBe("Move 3 photos to the trash? They go to Google Photos' trash, where they stay for 30 days.");
    model.cancel();
    expect(view().confirm).toBeNull();
    model.approve();
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([['box1', 'box2', 'tub']]);
    expect(keys(model)).toEqual(['cat']);
    expect(view().notice).toMatchObject({ text: 'Moved 3 photos to the trash queue. Z undoes it.', tone: 'positive' });
    expect(view().hiddenText).toContain('3 already in the trash queue hidden');
  });

  it('after a sweep the outline goes to the first photo after the trashed ones, not to whichever slid into its place, and is brought into view', async () => {
    const current = (model: SearchModel) => tilesOf(model).find((t) => t.current)?.mediaKey;
    const trash = async (model: SearchModel) => {
      model.markSelected();
      model.approve();
      model.enter();
      await settle();
    };
    const forwards = await searched();
    forwards.model.tileClicked(0, false);
    forwards.model.tileClicked(1, true); // box1 to box2, ending on box2
    const pulse = forwards.view().focusPulse;
    await trash(forwards.model);
    expect(keys(forwards.model)).toEqual(['tub', 'cat']);
    expect(current(forwards.model)).toBe('tub'); // not cat, now where box2 was
    expect(forwards.view().focusPulse).toBe(pulse + 1);

    const backwards = await searched();
    backwards.model.tileClicked(1, false);
    backwards.model.tileClicked(0, true); // box2 to box1, ending on box1
    await trash(backwards.model);
    expect(current(backwards.model)).toBe('tub');

    const stays = await searched();
    stays.model.tileClicked(0, false);
    stays.model.tileClicked(2, false, true);
    stays.model.tileClicked(2, false, true); // tub outlined but not selected: only box1 goes
    await trash(stays.model);
    expect(keys(stays.model)).toEqual(['box2', 'tub', 'cat']);
    expect(current(stays.model)).toBe('tub');

    const last = await searched();
    last.model.tileClicked(2, false);
    last.model.tileClicked(3, true); // tub and cat: nothing stays after them
    await trash(last.model);
    expect(current(last.model)).toBe('box2');
  });

  it('hiding a selection moves the outline as a sweep does', async () => {
    const { model, view } = await searched();
    model.tileClicked(0, false);
    model.tileClicked(1, true);
    model.hideSelected();
    model.enter();
    expect(keys(model)).toEqual(['tub', 'cat']);
    expect(tilesOf(model).find((t) => t.current)?.mediaKey).toBe('tub');
  });

  it('tells Duplicates after a sweep and an undo, not after a refused sweep or nothing to undo', async () => {
    const { model, fakes } = await searched();
    const heard = vi.fn();
    model.onDecisionsChanged(heard);
    model.tileClicked(0, false);
    fakes.sweepError = new Error('refused');
    model.markSelected();
    model.approve();
    model.enter();
    await settle();
    expect(heard).not.toHaveBeenCalled();
    fakes.sweepError = null;
    model.approve();
    model.enter();
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
    fakes.undone = [{ id: 1, account: 'a', groupId: 'sweep:1', kind: 'APPROVED', items: [], members: [], createdAtMs: 0, undoneAtMs: null }];
    model.undo();
    await settle();
    await settle();
    expect(heard).toHaveBeenCalledTimes(2);
    model.undo();
    await settle();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('a photo changed since the search is left out; the rest go, and it leaves the results', async () => {
    const fakes = new Fakes();
    fakes.changedSince.add('box2');
    const { model, view } = await searched('boxes', fakes);
    model.tileClicked(0, false);
    model.tileClicked(2, true); // box1, box2, tub
    model.markSelected();
    model.approve();
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([['box1', 'tub']]);
    expect(keys(model)).toEqual(['cat']);
    expect(view().notice).toMatchObject({ tone: 'caution', text: 'Moved 2 photos to the trash queue. Z undoes it. 1 photo was left out: it is protected now, gone from the library or already in the trash queue.' });
    expect(view()).toMatchObject({ resultText: '1 best match', trashButtonText: 'Trash marked (0)' });
    expect(view().hiddenText).toContain('2 already in the trash queue hidden');
  });

  it('when every selected photo changed since the search, nothing is moved and Duplicates is not told', async () => {
    const fakes = new Fakes();
    fakes.changedSince = new Set(['box1', 'box2']);
    const { model, view } = await searched('boxes', fakes);
    const heard = vi.fn();
    model.onDecisionsChanged(heard);
    model.tileClicked(0, false);
    model.tileClicked(1, true);
    model.markSelected();
    model.approve();
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
    expect(keys(model)).toEqual(['tub', 'cat']);
    expect(view().notice).toMatchObject({ tone: 'caution', text: 'Nothing was moved to the trash: the 2 selected photos changed since the search; they are protected now, gone from the library or already in the trash queue.' });
  });

  it('a refused sweep says why and keeps the selection', async () => {
    const fakes = new Fakes();
    fakes.sweepError = new Error('1 selected photo is no longer eligible or already in the trash queue; search again');
    const { model, view } = await searched('boxes', fakes);
    model.tileClicked(0, false);
    model.markSelected();
    model.approve();
    model.enter();
    await settle();
    expect(view().notice).toMatchObject({ tone: 'negative', text: '1 selected photo is no longer eligible or already in the trash queue; search again' });
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (1)' }); // still marked, to try again
  });

  it("the grid's measured columns set how far up and down move", async () => {
    // The columns themselves follow the grid's width and the photo size (gridLayout, tested in gridRows.test.ts).
    const { model, view } = await searched();
    model.tileClicked(0, false); // with nothing selected, the first arrow would only select
    model.columnsMeasured(2);
    model.focusMove(0, 1, false);
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(2);
    expect(view().focusIndex).toBe(2);
    model.focusMove(0, -1, false);
    model.columnsMeasured(3);
    model.focusMove(0, 1, false);
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(3);
  });

  it('a failed undo says so', async () => {
    const { model, view, fakes } = await searched();
    fakes.undoError = new Error('database closed');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    model.undo();
    await settle();
    expect(view().notice).toMatchObject({ text: ACTION_FAILED, tone: 'negative' });
    errors.mockRestore();
  });

  it('Z undoes and searches again so the photos come back', async () => {
    const { model, fakes, view } = await searched();
    model.tileClicked(0, false);
    model.markSelected();
    model.approve();
    model.enter();
    await settle();
    fakes.library.photos.get(mk('box1'))!.approved = false; // what undoing does to the saved data
    fakes.undone = [{ id: 1, account: 'a', groupId: 'sweep:1', kind: 'APPROVED', items: [], members: [], createdAtMs: 0, undoneAtMs: null }];
    const loads = fakes.loads;
    model.undo();
    await settle();
    await settle();
    expect(fakes.loads).toBe(loads + 1); // the saved data is read again
    expect(keys(model)).toContain('box1');
    expect(view().notice!.text).toBe('Undid the trashing: photos not yet sent are cancelled and any already trashed are restored');
  });

  it('Shift-click selects the range from the photo last clicked; the arrows move one selected photo', async () => {
    const { model, view } = await searched();
    const selected = () => tilesOf(model).flatMap((t, i) => (t.selected ? [i] : []));
    model.tileClicked(2, true); // nothing clicked yet: from the first result
    expect(selected()).toEqual([0, 1, 2]);
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(2);
    model.tileClicked(1, false); // a plain click: one photo again
    expect(selected()).toEqual([1]);
    model.focusMove(1, 0); // the selection itself moves
    expect(selected()).toEqual([2]);
    model.tileClicked(3, true); // from the photo the arrows moved to
    expect(selected()).toEqual([2, 3]);
    model.tileClicked(0, true); // the range keeps its start
    expect(selected()).toEqual([0, 1, 2]);
    model.focusMove(1, 0); // arrows go back to one photo, next to the one last clicked
    expect(selected()).toEqual([1]);
  });

  it('a blank-grid click clears the selection; Shift+Arrow extends and shrinks a range', async () => {
    const { model, view } = await searched();
    const selected = () => tilesOf(model).flatMap((t, i) => (t.selected ? [i] : []));
    model.focusMove(1, 0, false, true);
    expect(selected()).toEqual([0, 1]);
    model.focusMove(1, 0, false, true);
    expect(selected()).toEqual([0, 1, 2]);
    model.focusMove(-1, 0, false, true);
    expect(selected()).toEqual([0, 1]);

    model.clearSelection();
    expect(selected()).toEqual([]);
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (0)' });
    model.focusMove(1, 0, false, true);
    expect(selected()).toEqual([1, 2]);
    model.focusMove(1, 0); // at the row edge, an unshifted arrow returns to one selection in place
    expect(selected()).toEqual([2]);
  });

  it('with nothing selected, the first arrow selects the photo last clicked without moving', async () => {
    const { model, view } = await searched();
    const selected = () => tilesOf(model).flatMap((t, i) => (t.selected ? [i] : []));
    model.focusMove(1, 0);
    expect(selected()).toEqual([0]);
    model.tileClicked(2, false, true);
    model.tileClicked(2, false, true); // Ctrl-click on and off again
    model.tileClicked(0, false, true); // and the first off: nothing selected, the last click was on it
    expect(selected()).toEqual([]);
    model.focusMove(0, 1);
    expect(selected()).toEqual([0]);
  });

  it('A selects every result; A again clears the selection', async () => {
    const { model, view } = await searched();
    model.selectAll();
    expect(tilesOf(model).every((t) => t.selected)).toBe(true);
    model.tileClicked(1, false, true); // Ctrl-click takes one off
    expect(tilesOf(model).filter((t) => t.selected)).toHaveLength(3);
    model.selectAll(); // not all selected: A selects them all
    expect(tilesOf(model).filter((t) => t.selected)).toHaveLength(4);
    model.selectAll();
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (0)' });
  });

  it('plain clicks select one; Ctrl/Cmd-click toggles without changing the other selections', async () => {
    const { model, view, fakes } = await searched();
    const selected = () => tilesOf(model).filter((t) => t.selected).map((t) => t.mediaKey);
    model.tileClicked(0, false);
    model.tileClicked(0, false);
    expect(selected()).toEqual(['box1']);
    model.tileClicked(2, false, true);
    expect(selected()).toEqual(['box1', 'tub']);
    model.tileClicked(0, false, true); // Ctrl-click on a selected photo unselects it
    expect(selected()).toEqual(['tub']);
    expect(tilesOf(model)[0]).toMatchObject({ selected: false, current: true });
    model.tileClicked(1, false);
    expect(selected()).toEqual(['box2']);
    model.tileClicked(3, true, true);
    expect(selected()).toEqual(['box2', 'tub', 'cat']);
    expect(view().confirm).toBeNull();
    expect(fakes.swept).toEqual([]);
  });

  it('arrows stay within rows and columns; a tap at the edge bounces, a slide into it just stops', async () => {
    const { model, view } = await searched();
    const pulse = view().focusPulse;
    model.focusMove(-1, 0); // tap at the left edge
    expect(view().focusPulse).toBe(pulse + 1);
    model.focusMove(-1, 0, true); // held against it
    expect(view().focusPulse).toBe(pulse + 1);
    model.focusMove(1, 0);
    model.focusMove(1, 0);
    model.focusMove(1, 0); // end of the row of three: stays
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(2);
    model.focusMove(0, 1); // nothing below tub's column on the short last row
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(2);
  });

  it('a blocked library says why and shows nothing', async () => {
    const fakes = new Fakes();
    fakes.library = { blocked: 'SCAN_UNFINISHED', scanOutOfDate: false, photos: new Map(), protection: ALL_PROTECTED };
    const { view } = await searched('boxes', fakes);
    expect(view()).toMatchObject({ blockedText: 'The library scan is unfinished, so no photo can be trashed. Finish it on the Scan tab.', count: 0, resultText: null });
  });

  // Changed on 2026-12-08 at the owner's wish: D used to refuse. The trash queue checks for new photos first (trash.ts).
  // Changed on 2026-12-09 at the owner's wish: no warning here; the review tab's banner says so while photos wait (queueProblems.ts).
  it('a scan more than a day old is searched and swept, without a warning', async () => {
    const fakes = new Fakes();
    fakes.library = { ...fakes.library, scanOutOfDate: true };
    const { model, view } = await searched('boxes', fakes);
    expect(keys(model)).toEqual(['box1', 'box2', 'tub', 'cat']);
    expect(view().blockedText).toBeNull();
    model.tileClicked(0, false);
    model.markSelected();
    model.approve();
    expect(view().confirm).not.toBeNull();
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([['box1']]);
  });

  it('after a new scan may have come in, D asks again and the sweep checks the scan', async () => {
    const fakes = new Fakes();
    fakes.library = { ...fakes.library, scanOutOfDate: true };
    const { model, view } = await searched('boxes', fakes);
    model.libraryChanged();
    model.tileClicked(0, false);
    model.markSelected();
    model.approve();
    expect(view().confirm).not.toBeNull();
    model.enter();
    await settle();
    expect(fakes.swept).toEqual([['box1']]);
  });

  it('"Search more like these" from Duplicates searches by those photos', async () => {
    const model = new SearchModel(new Fakes());
    model.searchLike([mk('cat')]);
    await settle();
    expect(model.getView().more.map((e) => e.mediaKey)).toEqual(['cat']);
    expect(keys(model)[0]).toBe('cat');
    expect(model.getView().notice!.text).toBe('Searching for photos like the 1 photo from the duplicate group.');
  });

  it('the viewer shows a result large and toggles it', async () => {
    const { model, view } = await searched();
    model.enter();
    await settle();
    expect(view().viewer).toMatchObject({ infoText: '1 of 4 · 3 Oct 2026 · match #1', selectionText: 'Not marked for the trash', toggleText: 'Toggle trash', imageUrl: 'data:thumb-box1' });
    model.viewerToggle(); // Space: marked for the trash, as Space on the grid
    expect(view().viewer).toMatchObject({ selectionText: 'Marked for the trash', tone: 'negative' });
    expect(tilesOf(model)[0]).toMatchObject({ trash: true, selected: false });
    model.viewerStep(2);
    model.viewerClose();
    expect(tilesOf(model).findIndex((t) => t.current)).toBe(2);
  });

  it('the viewer turns a result for viewing only; it keeps its turn, and nothing is selected or swept', async () => {
    const { model, view, fakes } = await searched();
    model.enter();
    model.viewerRotate(1);
    expect(view().viewer).toMatchObject({ rotationDeg: 90, sideways: true, rotationText: ROTATED_TEXT });
    model.viewerStep(1);
    expect(view().viewer).toMatchObject({ rotationDeg: 0, rotationText: null });
    model.viewerStep(-1);
    model.viewerRotate(-1);
    model.viewerRotate(-1);
    expect(view().viewer).toMatchObject({ rotationDeg: 270, sideways: true });
    model.viewerClose();
    model.enter();
    expect(view().viewer!.rotationDeg).toBe(270);
    expect(view()).toMatchObject({ resultText: '4 best matches', trashButtonText: 'Trash marked (0)' });
    expect(fakes.swept).toEqual([]);
  });

  it('fetches a sharper thumbnail when photos grow while the smaller request is pending', async () => {
    const fakes = new Fakes();
    let finishSmall!: (url: string) => void;
    let finishLarge!: (url: string) => void;
    const preview = vi.spyOn(fakes, 'preview')
      .mockImplementationOnce(() => new Promise<string>((resolve) => { finishSmall = resolve; }))
      .mockImplementationOnce(() => new Promise<string>((resolve) => { finishLarge = resolve; }));
    const { model, view } = await searched('boxes', fakes);
    model.rangeShown(0, 0);
    model.resize(1);
    expect(preview.mock.calls).toEqual([['thumb-box1', 200]]);
    finishSmall('data:small');
    await settle();
    expect(preview.mock.calls).toEqual([['thumb-box1', 200], ['thumb-box1', 300]]);
    expect(tilesOf(model).find((t) => t.mediaKey === 'box1')).toMatchObject({ imageUrl: 'data:small' });
    finishLarge('data:large');
    await settle();
    expect(tilesOf(model).find((t) => t.mediaKey === 'box1')).toMatchObject({ imageUrl: 'data:large' });
    expect(preview).toHaveBeenCalledTimes(2);
  });

  it.each(['failed', 'hidden'] as const)('does not automatically replace a %s thumbnail after resizing', async (outcome) => {
    const fakes = new Fakes();
    let finish!: (url: string) => void;
    let fail!: (error: Error) => void;
    const preview = vi.spyOn(fakes, 'preview').mockImplementationOnce(() => new Promise<string>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }));
    const { model } = await searched('boxes', fakes);
    model.rangeShown(0, 0);
    model.resize(1);
    if (outcome === 'hidden') {
      model.hideResult(mk('box1'));
      finish('data:small');
    } else {
      fail(new SourceError('TRANSIENT', 'Offline'));
    }
    await settle();
    // Only the photo now drawn in its place is asked for (when hidden); box1 never at the larger size.
    expect(preview.mock.calls.filter(([url]) => url === 'thumb-box1')).toEqual([['thumb-box1', 200]]);
  });

  it('fetches thumbnails only for the results drawn: those scrolled past no longer wait, those on their way still arrive', async () => {
    const fakes = new Fakes();
    fakes.library.photos = new Map(Array.from({ length: 20 }, (_, i) => photo(`p${i}`, i, 1 + i)).map((p) => [p.mediaKey, p]));
    const finish = new Map<string, (url: string) => void>();
    const preview = vi.spyOn(fakes, 'preview').mockImplementation((thumbUrl) => new Promise<string>((resolve) => void finish.set(thumbUrl, resolve)));
    const { model } = await searched('boxes', fakes);
    expect(keys(model).slice(0, 3)).toEqual(['p0', 'p1', 'p2']);
    model.rangeShown(0, 9);
    expect(preview.mock.calls.map(([url]) => url)).toEqual(['thumb-p0', 'thumb-p1', 'thumb-p2', 'thumb-p3', 'thumb-p4', 'thumb-p5']); // six at a time
    model.rangeShown(15, 19); // scrolled on: p6 to p9 no longer wait
    finish.get('thumb-p0')!('data:p0');
    await settle();
    expect(preview.mock.calls.map(([url]) => url).slice(6)).toEqual(['thumb-p15']);
    expect(tilesOf(model)[0]!.imageUrl).toBe('data:p0'); // what was on its way arrived
    for (const key of ['thumb-p1', 'thumb-p2', 'thumb-p3', 'thumb-p4', 'thumb-p5']) finish.get(key)!(`data:${key}`);
    await settle();
    expect(preview.mock.calls.map(([url]) => url).slice(6)).toEqual(['thumb-p15', 'thumb-p16', 'thumb-p17', 'thumb-p18', 'thumb-p19']);
  });

  it('a new order or new results fetch the thumbnails now drawn, without waiting for the grid to report', async () => {
    const { model, fakes } = await searched();
    model.rangeShown(0, 1);
    await settle();
    expect(fakes.previews).toEqual(['thumb-box1@200', 'thumb-box2@200']);
    model.setSort('newest'); // cat (day 5) and tub (day 4) first now, in the same places
    await settle();
    expect(fakes.previews.slice(2).sort()).toEqual(['thumb-cat@200', 'thumb-tub@200']);
  });

  it('thumbnails are fetched as tiles come into view', async () => {
    const { model, view } = await searched();
    model.rangeShown(0, 0);
    await settle();
    await settle();
    expect(tilesOf(model)[0]!.imageUrl).toBe('data:thumb-box1');
  });

  it('a thumbnail that fails says why, and is tried again when it comes back into view', async () => {
    const { model, view, fakes } = await searched();
    fakes.failingPreviews.set('thumb-box1', new SourceError('BAD_REQUEST', 'Preview host not allowed'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    model.rangeShown(0, 0);
    await settle();
    await settle();
    expect(tilesOf(model)[0]).toMatchObject({ imageUrl: null, error: 'Preview unavailable: Photo Cleaner needs an update' });
    expect(warn).toHaveBeenCalledWith('Photo Cleaner: unexpected answer from Google Photos (Search: preview)', expect.objectContaining({ kind: 'BAD_REQUEST' }));
    warn.mockRestore();

    fakes.failingPreviews.clear();
    model.rangeShown(0, 0);
    await settle();
    await settle();
    expect(tilesOf(model)[0]).toMatchObject({ imageUrl: 'data:thumb-box1', error: null });
  });

  it('thumbnails that failed without Google Photos come once a Google Photos tab answers, though their tiles stayed in view', async () => {
    const { model, view, fakes } = await searched();
    const noTab = new SourceError('NO_PHOTOS_TAB', 'no Photos tab');
    fakes.failingPreviews.set('thumb-box1', noTab);
    fakes.failingPreviews.set('thumb-box2', noTab);
    model.rangeShown(0, 2);
    await settle();
    await settle();
    expect(tilesOf(model).slice(0, 2).map((t) => t.error)).toEqual(['Preview unavailable: open Google Photos', 'Preview unavailable: open Google Photos']);
    fakes.failingPreviews.clear();
    fakes.previews.length = 0;
    model.photosReachable();
    await settle();
    await settle();
    expect(tilesOf(model).slice(0, 2)).toMatchObject([{ imageUrl: 'data:thumb-box1', error: null }, { imageUrl: 'data:thumb-box2', error: null }]);
    // Only the failed ones were asked for again.
    expect(fakes.previews.sort()).toEqual(['thumb-box1@200', 'thumb-box2@200']);
  });
});

describe('what Search says never appears', () => {
  it('follows the protection choices', () => {
    expect(searchIntroText(ALL_PROTECTED)).toContain('; favourites, photos in albums, archived photos, photos you kept and photos of unknown status never appear.');
    expect(searchIntroText({ favourites: false, albums: true, archived: false })).toContain('; photos in albums, photos you kept and photos of unknown status never appear.');
    expect(searchIntroText({ favourites: false, albums: false, archived: false })).toContain('; photos you kept and photos of unknown status never appear.');
    expect(searchIntroText(null)).toContain('; protected photos and photos of unknown status never appear.');
  });
});
