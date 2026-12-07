import { describe, expect, it } from 'vitest';
import {
  barStuck,
  CAPTION_PX,
  GRID_GAP_PX,
  gridLayout,
  indicesBetween,
  itemsIn,
  pinnedHeightPx,
  roomBelowPx,
  rowOffsetPx,
  scrollToItem,
  topWithin,
  viewPx,
  visibleRows,
} from '../../src/app/ui/gridRows';

// Photos 160 px wide: 5 fit in 1,000 px, and a row with its caption and gap is 160 + 28 + 16 = 204 px.
const grid = gridLayout(1_000, 160, 23); // 4 full rows and one of 3

describe("the grid's layout", () => {
  it('rows and height from the width and the tile size, with no gap below the last row', () => {
    expect(grid).toEqual({ count: 23, columns: 5, rows: 5, itemPx: 160 + CAPTION_PX, rowPx: 160 + CAPTION_PX + GRID_GAP_PX, heightPx: 5 * 204 - 16 });
    expect(rowOffsetPx(0, grid.rowPx)).toBe(0);
    expect(rowOffsetPx(4, grid.rowPx)).toBe(816);
  });

  it('no photos: no rows, no height, nothing drawn', () => {
    const empty = gridLayout(1_000, 160, 0);
    expect(empty).toMatchObject({ rows: 0, heightPx: 0 });
    const rows = visibleRows(0, 800, empty.rowPx, empty.rows);
    const items = itemsIn(rows, empty);
    expect(items).toEqual({ first: 0, last: -1 });
    expect(indicesBetween(items.first, items.last)).toEqual([]);
  });

  it('a width smaller than one tile, or not yet measured, still takes one photo a row', () => {
    for (const width of [0, 100]) expect(gridLayout(width, 160, 3)).toMatchObject({ columns: 1, rows: 3, heightPx: 3 * 204 - 16 });
  });
});

describe('the photos drawn', () => {
  it('the last row, part full, ends at the last photo', () => {
    expect(itemsIn({ first: 3, last: 4 }, grid)).toEqual({ first: 15, last: 22 });
    expect(indicesBetween(20, 22)).toEqual([20, 21, 22]);
  });

  it('rows not yet measured draw nothing', () => {
    expect(itemsIn({ first: 0, last: -1 }, grid)).toEqual({ first: 0, last: -1 });
  });

  it('rows left over from a longer list draw nothing until measured again', () => {
    const items = itemsIn({ first: 10, last: 20 }, grid);
    expect(indicesBetween(items.first, items.last)).toEqual([]);
  });

  it('a grid scrolled far past draws its last row and no further', () => {
    const rows = visibleRows(-100_000, 800, grid.rowPx, grid.rows);
    expect(rows).toEqual({ first: grid.rows - 1, last: grid.rows - 1 });
    expect(itemsIn(rows, grid)).toEqual({ first: 20, last: 22 });
  });
});

describe('scrolling a photo into view', () => {
  // 1,000 photos in 5 columns, in a frame 800 px in view with 120 px of bars pinned at its top.
  const long = gridLayout(1_000, 160, 1_000);
  const frame = { gridTopPx: 0, scrollTopPx: 0, viewPx: 800, pinnedPx: 120 };

  it('the first photo, from far down the grid: up to just below the pinned bars', () => {
    // Scrolled 5,000 with the grid's top 300 px down the page: it is 4,700 px above the frame's top.
    expect(scrollToItem(0, long, { ...frame, gridTopPx: -4_700, scrollTopPx: 5_000 })).toBe(5_000 - 4_700 - 120);
  });

  it('the last photo, from the top: down until the bottom of its row shows', () => {
    const rowTop = 199 * long.rowPx;
    expect(scrollToItem(999, long, { ...frame, gridTopPx: 300 })).toBe(300 + rowTop + long.itemPx - 800);
  });

  it('a photo in the last, part full row goes where that row is', () => {
    expect(scrollToItem(22, grid, { ...frame, viewPx: 500 })).toBe(4 * 204 + 188 - 500);
    expect(scrollToItem(20, grid, { ...frame, viewPx: 500 })).toBe(scrollToItem(22, grid, { ...frame, viewPx: 500 }));
  });

  it("stays put for a photo already in view, one past the end, and an empty grid", () => {
    expect(scrollToItem(0, grid, { ...frame, gridTopPx: 200 })).toBeNull();
    expect(scrollToItem(23, grid, { ...frame, viewPx: 100 })).toBeNull();
    expect(scrollToItem(0, gridLayout(1_000, 160, 0), frame)).toBeNull();
  });
});

describe("measurements of the grid's frame", () => {
  it("a top within the frame, the frame's height in view, and its room below", () => {
    expect(topWithin(40, 100)).toBe(-60);
    expect(viewPx(900, 100)).toBe(800);
    expect(roomBelowPx(5_000, 800, 1_000)).toBe(3_200);
    expect(roomBelowPx(800, 800, 0)).toBe(0);
  });

  it('a bar is stuck at the top to within a pixel', () => {
    expect(barStuck(100, 100)).toBe(true);
    expect(barStuck(101, 100)).toBe(true);
    expect(barStuck(101.5, 100)).toBe(false);
  });

  it('the pinned bars add up, one not set counting as none', () => {
    expect(pinnedHeightPx([' 48px', '72.5px'])).toBe(120.5);
    expect(pinnedHeightPx(['48px', ''])).toBe(48);
    expect(pinnedHeightPx([])).toBe(0);
  });
});
