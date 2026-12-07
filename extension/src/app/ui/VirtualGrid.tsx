// A grid of photos where only the rows near the screen exist on the page (the arithmetic is in gridRows.ts):
// the scrollbar spans every photo, thumbnails are asked for as rows come near ([onRange]), and the photo the
// keys act on is scrolled into view, drawn or not. It scrolls with the frame around it (scrollFrames.tsx).

import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gridLayout, indicesBetween, itemsIn, pinnedHeightPx, rowOffsetPx, scrollToItem, topWithin, visibleRows } from './gridRows';
import { frameOf, frameViewPx } from './scrollFrames';

/** The pinned bars' height ([vars], set by usePinnedHeight), which a photo scrolled into view must clear. */
function pinnedPx(vars: readonly string[]): number {
  const style = getComputedStyle(document.documentElement);
  return pinnedHeightPx(vars.map((name) => style.getPropertyValue(name)));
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
  const grid = gridLayout(width, tilePx, count);
  const { columns, rowPx, rows: rowCount } = grid;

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
      const next = visibleRows(topWithin(el.getBoundingClientRect().top, box.getBoundingClientRect().top), frameViewPx(box), rowPx, rowCount);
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

  const { first, last } = itemsIn(rows, grid);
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
    if (!active || !el || focusIndex === null) return;
    const frame = frameOf(el);
    const to = scrollToItem(focusIndex, grid, {
      gridTopPx: topWithin(el.getBoundingClientRect().top, frame.getBoundingClientRect().top),
      scrollTopPx: frame.scrollTop,
      viewPx: frameViewPx(frame),
      pinnedPx: pinnedPx(pinnedVars),
    });
    if (to !== null) frame.scrollTo({ top: to });
  }, [focusPulse]);

  return (
    <div ref={ref} className="virtual-grid" style={{ height: grid.heightPx }}>
      <div className="virtual-grid-rows" style={{ top: rowOffsetPx(rows.first, rowPx), gridTemplateColumns: `repeat(${columns}, var(--tile-px))` }}>
        {indicesBetween(first, last).map((i) => renderTile(i))}
      </div>
    </div>
  );
}
