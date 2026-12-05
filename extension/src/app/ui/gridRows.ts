// The layout arithmetic of a virtualised grid of photos (ui/VirtualGrid.tsx): which rows are near the screen,
// and how far to scroll to bring one into view. Only those rows exist on the page, so a category of 50,000
// photos costs no more than one of 50.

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
