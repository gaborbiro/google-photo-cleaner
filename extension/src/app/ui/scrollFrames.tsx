// How the review tab scrolls (the user, 2026-12-05): every tab, and each page of the Categories tab, scrolls in a
// frame of its own that fills the window below the main tabs, so each keeps its place whatever the others and the
// header do. The page itself scrolls only as far as the header above the tabs: scrolling down over a frame first
// hides the header, then moves the frame; scrolling up moves the frame to its top first, then the header comes back,
// as one scroll without a stop between them (the wheel is handled here, not by the browser).
// A frame's pinned bar steps aside while the wheel moves the frame down, and comes back as soon as the frame moves up,
// however it was scrolled, or a key is pressed (the user, 2026-12-05: fewer rows over the photos; 2026-12-10: on every
// scroll up, and D's question must show).

import { type HTMLAttributes, type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { barStuck, roomBelowPx, viewPx } from './gridRows';

/** A frame's place, kept by whoever outlives the frame (a Categories page's frame is drawn anew each time it shows). */
export interface FramePlace {
  top: number;
}

/** The pixels a wheel turn of [deltaY] in [deltaMode] (WheelEvent's) asks to scroll, on a page [pagePx] tall. */
export function wheelPx(deltaY: number, deltaMode: number, pagePx: number): number {
  if (deltaMode === 1) return deltaY * 40; // lines
  if (deltaMode === 2) return deltaY * pagePx; // pages
  return deltaY;
}

/** What a scroll over a frame can still move, in pixels: the header still in view, how far the page is scrolled, and the frame's room above and below what it shows. */
export interface ScrollRoom {
  header: number;
  page: number;
  frameAbove: number;
  frameBelow: number;
}

/**
 * How [px] of scrolling over a frame (down: positive) splits between the page and the frame, as one scroll: down, the
 * header goes first and the rest moves the frame; up, the frame goes to its top first and the rest brings the header
 * back. Less than a pixel of room is none: with the screen scaled (125%, 150%) a scroll stops a fraction short of its
 * end, and that fraction would hold back the rest.
 */
export function splitScroll(px: number, room: ScrollRoom): { page: number; frame: number } {
  const left = (n: number) => Math.max(0, Math.floor(n));
  if (px >= 0) {
    const page = Math.min(px, left(room.header));
    return { page, frame: Math.min(px - page, left(room.frameBelow)) };
  }
  const frame = Math.max(px, -left(room.frameAbove));
  // (+ 0: none is 0, not -0.)
  return { page: Math.max(px - frame, -left(room.page)) + 0, frame: frame + 0 };
}

/**
 * Whether a frame's pinned bar is out of the way after the wheel moved the frame by [frameMove] pixels (down: positive),
 * [wasAway] before: away while the frame moves down with the bar [stuck] at its top, back when it moves up or the bar
 * is no longer stuck (scrolled back to where it sits in the page). [keyed]: a key was pressed since the wheel turned;
 * the bar stays, though what is left of that turn still glides down.
 */
export function barAway(frameMove: number, stuck: boolean, wasAway: boolean, keyed: boolean): boolean {
  if (!stuck || frameMove < 0 || keyed) return false;
  return frameMove > 0 ? true : wasAway;
}

/**
 * Whether a frame's pinned bar comes back after the frame scrolled by [frameMove] pixels (down: positive), however it
 * was scrolled: up, or with the bar no longer [stuck]. Not only the wheel this page handles moves a frame: the
 * scrollbar, and Chrome's own scrolling when a wheel's events go to a photo no longer on the page (a grid draws only
 * the rows near the screen, and Chrome sends a whole turn of the wheel to where it began).
 */
export function barBackAfterScroll(frameMove: number, stuck: boolean): boolean {
  return frameMove < 0 || !stuck;
}

/** Whether [frame]'s pinned bar is stuck at its top. */
function stuckIn(frame: HTMLElement): boolean {
  const bar = frame.querySelector('.pinned-bar');
  return bar !== null && barStuck(bar.getBoundingClientRect().top, frame.getBoundingClientRect().top);
}

/** Puts [frame]'s pinned bar out of the way, or back (`.scroll-frame[data-bar-away]` in app.css). */
function setBarAway(frame: HTMLElement, frameMove: number, keyed: boolean): void {
  frame.toggleAttribute('data-bar-away', barAway(frameMove, stuckIn(frame), frame.hasAttribute('data-bar-away'), keyed));
}

/** The share of what is left to scroll that each frame of the screen moves, so a wheel's turn glides as the browser's own does. */
export const GLIDE = 0.25;

/** The next screen frame's part of [pending] pixels still to scroll: all of it once under a pixel. */
export function glideStep(pending: number): number {
  return Math.abs(pending) < 1 ? pending : pending * GLIDE;
}
/** The frame around [element], which scrolls it. */
export function frameOf(element: Element): HTMLElement {
  const frame = element.closest<HTMLElement>('.scroll-frame');
  if (!frame) throw new Error('Not inside a .scroll-frame');
  return frame;
}

/** The height of [frame] in view: its bottom is the window's (app.css gives it the window's height below the main tabs). */
export function frameViewPx(frame: HTMLElement): number {
  return viewPx(window.innerHeight, frame.getBoundingClientRect().top);
}

/** Whether [target] is in something of its own that scrolls, inside [frame] (a list, a text box): that keeps the wheel. */
function scrollsOwn(target: Element, frame: Element): boolean {
  for (let el: Element | null = target; el && el !== frame; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) return true;
  }
  return false;
}

/**
 * The wheel over any frame scrolls the page and the frame as one ([splitScroll]: [header] goes first down, last up),
 * gliding from one to the other without a stop. Once, on the review tab's page.
 */
export function useOneScroll(header: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let pending = 0;
    let frame: HTMLElement | null = null;
    let tick: number | null = null;
    // A key was pressed since the wheel last turned: the bars stay until it turns again.
    let keyed = false;
    // Where each frame was at its last scroll, to tell which way it moved.
    const tops = new WeakMap<HTMLElement, number>();
    const glide = () => {
      tick = null;
      if (!frame || !frame.isConnected) {
        pending = 0;
        return;
      }
      const step = glideStep(pending);
      const { page, frame: inFrame } = splitScroll(step, {
        header: header.current!.getBoundingClientRect().bottom,
        page: window.scrollY,
        frameAbove: frame.scrollTop,
        frameBelow: roomBelowPx(frame.scrollHeight, frame.clientHeight, frame.scrollTop),
      });
      if (page !== 0) window.scrollBy({ top: page, behavior: 'instant' });
      if (inFrame !== 0) frame.scrollBy({ top: inFrame, behavior: 'instant' });
      setBarAway(frame, inFrame, keyed);
      // Both at their ends: what is left goes nowhere.
      pending = page === 0 && inFrame === 0 ? 0 : pending - step;
      if (pending !== 0) tick = requestAnimationFrame(glide);
    };
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaY === 0 || !(e.target instanceof Element)) return;
      const over = e.target.closest<HTMLElement>('.scroll-frame');
      // Not over the photo viewer, which covers the page while open, nor in something that scrolls on its own.
      if (over === null || e.target.closest('[aria-modal="true"]') !== null || scrollsOwn(e.target, over)) return;
      e.preventDefault();
      keyed = false;
      const px = wheelPx(e.deltaY, e.deltaMode, window.innerHeight);
      // A turn the other way, or over another frame, starts afresh.
      pending = over === frame && Math.sign(px) === Math.sign(pending) ? pending + px : px;
      frame = over;
      tick ??= requestAnimationFrame(glide);
    };
    // Any key brings the bars back, and keeps them while the last turn of the wheel glides on: what the keys do is on
    // them (D's question, the selection).
    const key = () => {
      keyed = true;
      for (const away of document.querySelectorAll('.scroll-frame[data-bar-away]')) away.removeAttribute('data-bar-away');
    };
    // A frame scrolled up, by whatever means, brings its bar back (barBackAfterScroll).
    const scrolled = (e: Event) => {
      const moved = e.target;
      if (!(moved instanceof HTMLElement) || !moved.classList.contains('scroll-frame')) return;
      const was = tops.get(moved) ?? moved.scrollTop;
      tops.set(moved, moved.scrollTop);
      if (moved.hasAttribute('data-bar-away') && barBackAfterScroll(moved.scrollTop - was, stuckIn(moved))) moved.removeAttribute('data-bar-away');
    };
    window.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key, true);
    // (Scrolling doesn't bubble: caught on its way down.)
    document.addEventListener('scroll', scrolled, { capture: true, passive: true });
    return () => {
      window.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scrolled, true);
      if (tick !== null) cancelAnimationFrame(tick);
    };
  }, [header]);
}
/**
 * A tab's frame (`.scroll-frame` in app.css): it keeps its place in [place] while [active] and comes back there when
 * shown again. [frameRef]: for a movement played on the frame.
 */
export function ScrollFrame({ active, place, frameRef, className, children, ...rest }: HTMLAttributes<HTMLDivElement> & {
  active: boolean;
  /** Where it was left; its own if not given (a frame that stays on the page while hidden). */
  place?: FramePlace;
  frameRef?: RefObject<HTMLDivElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null);
  const ref = frameRef ?? own;
  const ownPlace = useRef<FramePlace>({ top: 0 });
  const kept = place ?? ownPlace.current;
  // (Runs after the frame's contents laid themselves out, so the place is there to scroll to.)
  useLayoutEffect(() => {
    if (active) ref.current!.scrollTop = kept.top;
  }, [active, kept]);
  return (
    <div
      {...rest}
      ref={ref}
      className={className ? `scroll-frame ${className}` : 'scroll-frame'}
      hidden={!active}
      onScroll={(e) => {
        if (active) kept.top = e.currentTarget.scrollTop;
      }}
    >
      {children}
    </div>
  );
}
