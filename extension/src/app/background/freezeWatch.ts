// The service worker's side of the heartbeat (shared/pageWatch.ts): each visible page of the extension beats about
// once a second over a port. When a page's beats stop for FROZEN_AFTER_MS while it is visible, it is frozen; when
// they come back, the freeze is over and its length known; when the port closes while it is frozen, the page went
// away frozen (Exit page in Chrome's "Page Unresponsive" dialog, or closed). A page that freezes for good never says
// so itself: only this side can see it.
// Hidden pages are not watched (the browser slows their timers down), nor beats missed while the computer slept
// (this side's own ticks stop then too). While a page is frozen the service worker keeps itself running
// (main.ts), up to GIVE_UP_AFTER_MS.

import { FREEZE_SURFACES, type FreezeSurface } from '../shared/usage';
import type { Beat } from '../shared/pageWatch';

/** Without a beat for this long, a visible page is frozen. */
export const FROZEN_AFTER_MS = 5_000;
/** How often the service worker checks. */
export const TICK_MS = 1_000;
/** A tick this late means the computer (or the whole browser) was asleep: beats missed meanwhile don't count. */
export const ASLEEP_AFTER_MS = 4_000;
/** A page frozen this long is reported as still frozen, and no longer waited for. */
export const GIVE_UP_AFTER_MS = 10 * 60_000;

/** A freeze the heartbeat saw end. */
export interface HeartbeatFreeze {
  surface: FreezeSurface;
  durationMs: number;
  ending: 'recovered' | 'closed frozen' | 'still frozen';
}

interface Watched {
  surface: FreezeSurface;
  visible: boolean;
  lastBeatMs: number;
  /** When the last beat before the freeze came; null while it beats. */
  frozenSinceMs: number | null;
}

/** A beat as it came over the port, checked: only our own fixed codes. */
export function checkedBeat(message: unknown): Beat | null {
  if (typeof message !== 'object' || message === null) return null;
  const { kind, surface, visible } = message as Record<string, unknown>;
  if (kind !== 'beat' || typeof visible !== 'boolean' || !(FREEZE_SURFACES as readonly unknown[]).includes(surface)) return null;
  return { kind, surface: surface as FreezeSurface, visible };
}

export class FreezeWatch {
  private readonly pages = new Map<number, Watched>();
  private lastTickMs: number | null = null;

  constructor(private readonly now: () => number, private readonly ended: (freeze: HeartbeatFreeze) => void) {}

  /** Whether any page is connected: the ticks are needed. */
  get watching(): boolean {
    return this.pages.size > 0;
  }

  /** Whether a page is frozen now: the service worker keeps itself running. */
  get anyFrozen(): boolean {
    return [...this.pages.values()].some((p) => p.frozenSinceMs !== null);
  }

  beat(page: number, beat: Beat): void {
    const now = this.now();
    const watched = this.pages.get(page);
    if (watched?.frozenSinceMs != null) this.end(watched, now, 'recovered');
    this.pages.set(page, { surface: beat.surface, visible: beat.visible, lastBeatMs: now, frozenSinceMs: null });
  }

  /** The page's port closed: it was closed or reloaded, or went away frozen. */
  disconnected(page: number): void {
    const watched = this.pages.get(page);
    this.pages.delete(page);
    if (watched?.frozenSinceMs != null) this.end(watched, this.now(), 'closed frozen');
  }

  /** Every [TICK_MS] while [watching]. */
  tick(): void {
    const now = this.now();
    const asleep = this.lastTickMs !== null && now - this.lastTickMs > ASLEEP_AFTER_MS;
    this.lastTickMs = now;
    for (const [page, p] of this.pages) {
      if (asleep) {
        // What was missed while asleep says nothing about the page: it starts again from now.
        p.lastBeatMs = now;
        p.frozenSinceMs = null;
        continue;
      }
      if (!p.visible) continue;
      if (p.frozenSinceMs === null && now - p.lastBeatMs >= FROZEN_AFTER_MS) p.frozenSinceMs = p.lastBeatMs;
      if (p.frozenSinceMs !== null && now - p.frozenSinceMs >= GIVE_UP_AFTER_MS) {
        this.end(p, now, 'still frozen');
        this.pages.delete(page);
      }
    }
    if (this.pages.size === 0) this.lastTickMs = null;
  }

  private end(p: Watched, now: number, ending: HeartbeatFreeze['ending']): void {
    const since = p.frozenSinceMs!;
    p.frozenSinceMs = null;
    this.ended({ surface: p.surface, durationMs: now - since, ending });
  }
}
