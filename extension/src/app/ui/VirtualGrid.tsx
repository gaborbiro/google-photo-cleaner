// A grid of photos where only the rows near the screen exist on the page (the arithmetic is in gridRows.ts):
// the scrollbar spans every photo, thumbnails are asked for as rows come near ([onRange]), and the photo the
// keys act on is scrolled into view, drawn or not. It scrolls with the frame around it (scrollFrames.tsx).

import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { columnsFor, rowsFor, scrollToShow, visibleRows } from './gridRows';
import { frameOf, frameViewPx } from './scrollFrames';

/** The space between tiles, as `.virtual-grid` in app.css lays them out (var(--space-4)). */
export const GRID_GAP_PX = 16;
/** The height of a tile's caption under its photo, as app.css draws it. */
export const CAPTION_PX = 28;

/** The pinned bars' height ([vars], set by usePinnedHeight), which a photo scrolled into view must clear. */
function pinnedPx(vars: readonly string[]): number {
  const style = getComputedStyle(document.documentElement);
  return vars.reduce((sum, name) => sum + (parseFloat(style.getPropertyValue(name)) || 0), 0);
}

/** Pinned at the top of the grid's frame: the page's bar. */
const BAR = ['--bar-h'];

export function VirtualGrid({ count, tilePx, focusIndex, focusPulse, active, renderTile, onRange, onColumns, gridRef, pinnedVars = BAR }: {
  count: number;
  tilePx: number;
  /** The photo the keys act on, brought into view whenever [focusPulse] changes; null for none. */
  focusIndex: number | null;
  focusPulse: number;
  /** Only a shown grid measures itself (a hidden one is 0 wide). */
  active: boolean;
  renderTile: (index: number) => ReactNode;
  /** The photos drawn now, first to last (none: last < first). */
  onRange: (first: number, last: number) => void;
  onColumns: (columns: number) => void;
  gridRef?: RefObject<HTMLDivElement | null>;
  /** The CSS variables holding the heights pinned at the top of the grid's frame: the page's bar unless given. */
  pinnedVars?: readonly string[];
}) {
  const own = useRef<HTMLDivElement>(null);
  const ref = gridRef ?? own;
  const [width, setWidth] = useState(0);
  const [rows, setRows] = useState({ first: 0, last: -1 });
  const columns = columnsFor(width, tilePx, GRID_GAP_PX);
  const rowPx = tilePx + CAPTION_PX + GRID_GAP_PX;
  const rowCount = rowsFor(count, columns);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width > 0) setWidth(entry!.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, active]);

  useEffect(() => {
    if (width > 0) onColumns(columns);
  }, [columns, width, onColumns]);

  // The rows near the screen, again on every scroll and resize (once a frame at most).
  useLayoutEffect(() => {
    if (!active) return;
    let pending: number | null = null;
    const measure = () => {
      pending = null;
      const el = ref.current;
      if (!el) return;
      const box = frameOf(el);
      const next = visibleRows(el.getBoundingClientRect().top - box.getBoundingClientRect().top, frameViewPx(box), rowPx, rowCount);
      setRows((was) => (was.first === next.first && was.last === next.last ? was : next));
    };
    const later = () => {
      pending ??= requestAnimationFrame(measure);
    };
    measure();
    // The page's own scroll moves the frame's top (the header rising away), so it counts too.
    const scroller = frameOf(ref.current!);
    scroller.addEventListener('scroll', later, { passive: true });
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      if (pending !== null) cancelAnimationFrame(pending);
      scroller.removeEventListener('scroll', later);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [active, ref, rowPx, rowCount]);

  const first = rows.first * columns;
  const last = Math.min(count - 1, (rows.last + 1) * columns - 1);
  useEffect(() => {
    if (active) onRange(first, last);
  }, [active, first, last, onRange]);

  // The photo the keys act on comes into view, below the pinned bars, when it moves: not when the grid is drawn anew
  // (a tab shown again), whose frame has just gone back where it was left (scrollFrames.tsx).
  const pulseSeen = useRef(focusPulse);
  useEffect(() => {
    if (pulseSeen.current === focusPulse) return;
    pulseSeen.current = focusPulse;
    const el = ref.current;
    if (!active || !el || focusIndex === null || focusIndex >= count) return;
    const frame = frameOf(el);
    const rowTop = el.getBoundingClientRect().top - frame.getBoundingClientRect().top + Math.floor(focusIndex / columns) * rowPx;
    const to = scrollToShow(rowTop, tilePx + CAPTION_PX, frame.scrollTop, frameViewPx(frame), pinnedPx(pinnedVars));
    if (to !== null) frame.scrollTo({ top: to });
  }, [focusPulse]);

  const indices = last < first ? [] : Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return (
    <div ref={ref} className="virtual-grid" style={{ height: Math.max(0, rowCount * rowPx - GRID_GAP_PX) }}>
      <div className="virtual-grid-rows" style={{ top: rows.first * rowPx, gridTemplateColumns: `repeat(${columns}, var(--tile-px))` }}>
        {indices.map((i) => renderTile(i))}
      </div>
    </div>
  );
}
