// The layout arithmetic of a virtualised grid of photos (ui/VirtualGrid.tsx) and of the frame it scrolls in
// (ui/scrollFrames.tsx): the grid's rows and height, which rows and photos are near the screen, and how far to
// scroll to bring one into view. Only those rows exist on the page, so a category of 50,000 photos costs no more
// than one of 50. The components measure the page, call this and draw.

/** The space between tiles, as `.virtual-grid` in app.css lays them out (var(--space-4)). */
export const GRID_GAP_PX = 16;
/** The height of a tile's caption under its photo, as app.css draws it. */
export const CAPTION_PX = 28;

/** Rows drawn beyond the screen's edges, so a quick scroll doesn't show blank rows. */
export const OVERSCAN_ROWS = 3;

/** How many photos fit in a row of [widthPx], [tilePx] wide with [gapPx] between them; at least one. */
export function columnsFor(widthPx: number, tilePx: number, gapPx: number): number {
  return Math.max(1, Math.floor((widthPx + gapPx) / (tilePx + gapPx)));
}

/** The rows [count] photos take in [columns]. */
export function rowsFor(count: number, columns: number): number {
  return Math.ceil(count / Math.max(1, columns));
}

/** A grid of [count] photos [tilePx] wide in [widthPx]. */
export interface GridLayout {
  count: number;
  columns: number;
  rows: number;
  /** A tile with its caption, without the gap below it. */
  itemPx: number;
  /** A row's height with the gap below it. */
  rowPx: number;
  /** Every row's height; no gap below the last. */
  heightPx: number;
}

export function gridLayout(widthPx: number, tilePx: number, count: number): GridLayout {
  const columns = columnsFor(widthPx, tilePx, GRID_GAP_PX);
  const rows = rowsFor(count, columns);
  const itemPx = tilePx + CAPTION_PX;
  const rowPx = itemPx + GRID_GAP_PX;
  return { count, columns, rows, itemPx, rowPx, heightPx: Math.max(0, rows * rowPx - GRID_GAP_PX) };
}

/** How far below the grid's top [row] starts. */
export function rowOffsetPx(row: number, rowPx: number): number {
  return row * rowPx;
}

/** The photos in [rows], [first] to [last] inclusive (none: last < first); the last row may be part full. */
export function itemsIn(rows: { first: number; last: number }, grid: GridLayout): { first: number; last: number } {
  return { first: rows.first * grid.columns, last: Math.min(grid.count - 1, (rows.last + 1) * grid.columns - 1) };
}

/** Every index from [first] to [last] inclusive; none if last < first. */
export function indicesBetween(first: number, last: number): number[] {
  return last < first ? [] : Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** An element's top relative to its frame's, from both tops relative to the window. */
export function topWithin(elementTopPx: number, frameTopPx: number): number {
  return elementTopPx - frameTopPx;
}

/** The height of a frame in view, whose bottom is the window's. */
export function viewPx(windowPx: number, frameTopPx: number): number {
  return windowPx - frameTopPx;
}

/** How far a frame can still scroll down. */
export function roomBelowPx(scrollHeightPx: number, clientHeightPx: number, scrollTopPx: number): number {
  return scrollHeightPx - clientHeightPx - scrollTopPx;
}

/** Whether a pinned bar is stuck at its frame's top (to within a pixel), from both tops relative to the window. */
export function barStuck(barTopPx: number, frameTopPx: number): boolean {
  return barTopPx <= frameTopPx + 1;
}

/** The height of the bars pinned at a frame's top, from their CSS values ('48px'); one not set counts as none. */
export function pinnedHeightPx(values: readonly string[]): number {
  return values.reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
}

/**
 * The rows to draw, [first] to [last] inclusive (none: last < first): those within the screen, [OVERSCAN_ROWS] more
 * each side. [gridTopPx]: the grid's top relative to the top of its frame (negative once scrolled past);
 * [rowPx]: a row's height with the gap below it.
 */
export function visibleRows(gridTopPx: number, viewportPx: number, rowPx: number, rows: number): { first: number; last: number } {
  if (rows === 0 || rowPx <= 0) return { first: 0, last: -1 };
  const first = Math.floor(-gridTopPx / rowPx) - OVERSCAN_ROWS;
  const last = Math.ceil((viewportPx - gridTopPx) / rowPx) + OVERSCAN_ROWS;
  return { first: Math.max(0, Math.min(rows - 1, first)), last: Math.max(-1, Math.min(rows - 1, last)) };
}

/**
 * Where to scroll the frame so a row is wholly in view, below the bars pinned at the top ([pinnedPx]); null when it
 * already is. [rowTopPx]: the row's top relative to the top of the frame; [tilePx]: the row's height without its gap.
 */
export function scrollToShow(rowTopPx: number, tilePx: number, scrollY: number, viewportPx: number, pinnedPx: number): number | null {
  if (rowTopPx < pinnedPx) return scrollY + rowTopPx - pinnedPx;
  if (rowTopPx + tilePx > viewportPx) return scrollY + rowTopPx + tilePx - viewportPx;
  return null;
}

/**
 * Where to scroll the frame so the photo at [index] is wholly in view below the pinned bars ([scrollToShow]); null
 * when it already is, or there is no such photo. [frame]: the grid's top relative to the frame's, how far the frame
 * is scrolled, its height in view and the height pinned at its top.
 */
export function scrollToItem(index: number, grid: GridLayout, frame: { gridTopPx: number; scrollTopPx: number; viewPx: number; pinnedPx: number }): number | null {
  if (index >= grid.count) return null;
  const rowTopPx = frame.gridTopPx + rowOffsetPx(Math.floor(index / grid.columns), grid.rowPx);
  return scrollToShow(rowTopPx, grid.itemPx, frame.scrollTopPx, frame.viewPx, frame.pinnedPx);
}
