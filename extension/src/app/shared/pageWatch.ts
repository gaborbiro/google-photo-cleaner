// Watching a page of the extension for freezes, so the developer can see where and how often pages hang (a big
// library's user saw "Page Unresponsive — Photo Cleaner"). Two ways, as they catch different freezes:
// - the page's own long frames, read once it can run again (the browser's Long Animation Frames, or long tasks where
//   it has none): a freeze is one or more frames of a second or more, less than a second apart. Usage gets fixed
//   codes; the problem log (Copy diagnostics) gets which of our scripts ran, scrubbed;
// - a heartbeat to the service worker while the page is visible (background/freezeWatch.ts), which sees a freeze
//   the page never recovers from: Exit page, or the page closed while frozen.
// Never anything about photos: a script's file (within the extension), its function's name and position.

import { scrubbed } from '../../shared/scrub';
import type { Job, ScanJob } from './job';
import { recordFreeze, type FrameScript } from './problemLog';
import { IndexedDbJobStore } from './store';
import { freezeBucket, librarySizeBucket, MAX_FREEZES_SENT, type FreezeScript, type FreezeSurface } from './usage';
import { emitUsage } from './usageClient';

/** A frame (or task) this long or longer is a freeze, or part of one. */
export const FREEZE_MS = 1_000;
/** Long frames less than this apart are one freeze. */
export const MERGE_GAP_MS = 1_000;
/** A freeze is over when no long frame came for this long after its last one arrived. */
export const QUIET_MS = 2_000;
/** The scripts kept per freeze, the longest. */
export const MAX_SCRIPTS = 5;
const MAX_TEXT = 80;

/** One long frame or task, as the watch reads it. */
export interface LongFrame {
  kind: 'frame' | 'task';
  startMs: number;
  durationMs: number;
  scripts: FrameScript[];
}

/** A freeze the page saw: its long frames merged. */
export interface PageFreeze {
  startMs: number;
  durationMs: number;
  frames: number;
  measuredBy: 'long animation frames' | 'long tasks';
  script: FreezeScript;
  scripts: FrameScript[];
}

/** What the browser gives for a Long Animation Frame's script (PerformanceScriptTiming); every field may be missing. */
interface ScriptTiming {
  sourceURL?: unknown;
  sourceFunctionName?: unknown;
  sourceCharPosition?: unknown;
  invoker?: unknown;
  duration?: unknown;
  forcedStyleAndLayoutDuration?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' ? scrubbed(value).slice(0, MAX_TEXT) : '');
const ms = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** [url] as a file within the extension at [origin] ("review.js"); "" when there is none, "elsewhere" for any other address. */
export function scriptFile(url: unknown, origin: string): string {
  if (typeof url !== 'string' || url === '') return '';
  if (!url.startsWith(`${origin}/`)) return 'elsewhere';
  return text(url.slice(origin.length + 1).split(/[?#]/)[0]);
}

/** One script of a Long Animation Frame, with nothing but our file's name, the function's name and where. */
export function frameScript(timing: ScriptTiming, origin: string): FrameScript {
  const at = timing.sourceCharPosition;
  return {
    file: scriptFile(timing.sourceURL, origin),
    fn: text(timing.sourceFunctionName),
    at: typeof at === 'number' && Number.isInteger(at) && at >= 0 ? at : null,
    invoker: text(timing.invoker),
    durationMs: ms(timing.duration),
    layoutMs: ms(timing.forcedStyleAndLayoutDuration),
  };
}

/** A PerformanceEntry of type long-animation-frame or longtask, as the watch reads it. */
export function longFrame(entry: PerformanceEntry, origin: string): LongFrame {
  const scripts = (entry as PerformanceEntry & { scripts?: unknown }).scripts;
  return {
    kind: entry.entryType === 'long-animation-frame' ? 'frame' : 'task',
    startMs: entry.startTime,
    durationMs: entry.duration,
    scripts: Array.isArray(scripts) ? scripts.map((s: ScriptTiming) => frameScript(s, origin)) : [],
  };
}

/**
 * Merges a page's long frames into freezes and says when each is over ([ended]). The browser hands the watch both
 * long animation frames and long tasks where it has both: they overlap, and merge into the same freeze.
 */
export class FreezeEpisodes {
  private open: { startMs: number; endMs: number; frames: number; tasks: number; scripts: FrameScript[] } | null = null;
  private timer: unknown = null;

  constructor(private readonly ended: (freeze: PageFreeze) => void, private readonly timers: Timers = realTimers) {}

  /** A long frame or task the browser reported (it arrives once it has ended). */
  seen(frame: LongFrame): void {
    if (frame.durationMs < FREEZE_MS) return;
    const endMs = frame.startMs + frame.durationMs;
    if (this.open !== null && frame.startMs > this.open.endMs + MERGE_GAP_MS) this.end();
    this.open ??= { startMs: frame.startMs, endMs, frames: 0, tasks: 0, scripts: [] };
    const o = this.open;
    o.startMs = Math.min(o.startMs, frame.startMs);
    o.endMs = Math.max(o.endMs, endMs);
    if (frame.kind === 'frame') o.frames++;
    else o.tasks++;
    o.scripts.push(...frame.scripts);
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.after(QUIET_MS, () => this.end());
  }

  /** Ends the freeze being merged now (the page is going away, or no long frame came for a while). */
  end(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    const o = this.open;
    if (o === null) return;
    this.open = null;
    const frames = o.frames > 0;
    this.ended({
      startMs: o.startMs,
      durationMs: Math.round(o.endMs - o.startMs),
      frames: frames ? o.frames : o.tasks,
      measuredBy: frames ? 'long animation frames' : 'long tasks',
      script: !frames ? 'unknown' : o.scripts.some((s) => s.file !== '' && s.file !== 'elsewhere') ? 'ours' : 'none',
      scripts: [...o.scripts].sort((a, b) => b.durationMs - a.durationMs).slice(0, MAX_SCRIPTS),
    });
  }
}

export interface Timers {
  after(ms: number, run: () => void): unknown;
  clear(handle: unknown): void;
  every(ms: number, run: () => void): unknown;
  stop(handle: unknown): void;
}

export const realTimers: Timers = {
  after: (ms, run) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  every: (ms, run) => setInterval(run, ms),
  stop: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** What reporting a freeze needs: the time, and the size of the largest library read (null before any). */
export interface FreezeReportDeps {
  now(): number;
  libraryPhotos(): Promise<number | null>;
}

/**
 * Reports the freezes one page sees: each to usage (at most [MAX_FREEZES_SENT] per page, so a page stuttering
 * all day doesn't send thousands) and each to the problem log, with its scripts.
 */
export class FreezeReporter {
  private sent = 0;

  constructor(private readonly deps: FreezeReportDeps) {}

  async report(surface: FreezeSurface, freeze: PageFreeze): Promise<void> {
    const libraryPhotos = await this.deps.libraryPhotos().catch((error: unknown) => {
      console.warn('Photo Cleaner: could not read the library size for a freeze', error);
      return null;
    });
    if (this.sent < MAX_FREEZES_SENT) {
      this.sent++;
      emitUsage({ name: 'page_froze', params: { surface, duration_bucket: freezeBucket(freeze.durationMs), library_size: librarySizeBucket(libraryPhotos), seen_by: 'page', script: freeze.script } });
    }
    recordFreeze({
      atMs: this.deps.now(), surface, seenBy: 'page', durationMs: freeze.durationMs, ending: 'recovered', measuredBy: freeze.measuredBy,
      frames: freeze.frames, scripts: freeze.scripts, libraryPhotos,
    });
  }
}

// --- the heartbeat (see background/freezeWatch.ts) ---

/** The port's name. */
export const HEARTBEAT_PORT = 'photo-cleaner-heartbeat';
/** How often a visible page beats. */
export const BEAT_EVERY_MS = 1_000;

/** A beat: which page, and whether it is visible (a hidden page's timers are slowed down, so it isn't watched). */
export interface Beat {
  kind: 'beat';
  surface: FreezeSurface;
  visible: boolean;
}

export interface HeartbeatDeps {
  connect(): chrome.runtime.Port;
  visible(): boolean;
  timers: Timers;
}

/** Beats to the service worker while the page is visible; says once when it is hidden. Reconnects after the service worker restarts. */
export class Heartbeat {
  private port: chrome.runtime.Port | null = null;
  private interval: unknown = null;
  private broken = false;

  constructor(private surface: FreezeSurface, private readonly deps: HeartbeatDeps) {}

  start(): void {
    this.beat();
    this.interval = this.deps.timers.every(BEAT_EVERY_MS, () => { if (this.deps.visible()) this.beat(); });
  }

  /** The page shows another tab: it beats as that one. */
  setSurface(surface: FreezeSurface): void {
    this.surface = surface;
  }

  /** The page was shown or hidden: says so at once. */
  visibilityChanged(): void {
    this.beat();
  }

  stop(): void {
    if (this.interval !== null) this.deps.timers.stop(this.interval);
    this.interval = null;
    const port = this.port;
    this.port = null;
    port?.disconnect();
  }

  private beat(): void {
    if (this.broken) return;
    try {
      if (this.port === null) {
        const port = this.deps.connect();
        port.onDisconnect.addListener(() => {
          // Read, so Chrome doesn't log it as unchecked: the service worker stopped, or the extension was reloaded.
          void (globalThis as { chrome?: typeof chrome }).chrome?.runtime?.lastError;
          if (this.port === port) this.port = null;
        });
        this.port = port;
      }
      this.port.postMessage({ kind: 'beat', surface: this.surface, visible: this.deps.visible() } satisfies Beat);
    } catch (error) {
      // The extension was updated or reloaded under this page: nothing to beat to until it is reloaded.
      this.broken = true;
      this.port = null;
      console.warn('Photo Cleaner: the page could not reach the service worker; freezes of this page are not watched', error);
    }
  }
}

// --- the whole watch, in a page ---

export interface PageWatch {
  /** The page shows another tab (the review tab). */
  setSurface(surface: FreezeSurface): void;
  stop(): void;
}

export interface PageWatchDeps extends FreezeReportDeps {
  /** Null where the page doesn't beat (the background page, which is never visible). */
  heartbeat: HeartbeatDeps | null;
  /** The browser's PerformanceObserver, if it has one. */
  observer: typeof PerformanceObserver | undefined;
  /** The page's origin, to tell our scripts from others. */
  origin: string;
  /** Adds a listener for the page being shown or hidden; returns how to remove it. */
  onVisibilityChange(listener: () => void): () => void;
  timers: Timers;
}

/** The entry types the watch asks for, of those the browser has. */
export function watchedTypes(observer: typeof PerformanceObserver | undefined): string[] {
  const supported = observer?.supportedEntryTypes ?? [];
  return ['long-animation-frame', 'longtask'].filter((type) => supported.includes(type));
}

/** Starts watching this page as [surface]. */
export function startPageWatch(surface: FreezeSurface, deps: PageWatchDeps): PageWatch {
  let current = surface;
  const reporter = new FreezeReporter(deps);
  const episodes = new FreezeEpisodes((freeze) => void reporter.report(current, freeze), deps.timers);
  const observers: PerformanceObserver[] = [];
  for (const type of watchedTypes(deps.observer)) {
    try {
      const observer = new deps.observer!((list) => { for (const entry of list.getEntries()) episodes.seen(longFrame(entry, deps.origin)); });
      observer.observe({ type, buffered: true });
      observers.push(observer);
    } catch (error) {
      console.warn(`Photo Cleaner: could not watch this page's ${type} entries`, error);
    }
  }
  const heartbeat = deps.heartbeat === null ? null : new Heartbeat(surface, deps.heartbeat);
  heartbeat?.start();
  const stopListening = deps.onVisibilityChange(() => heartbeat?.visibilityChanged());
  return {
    setSurface(next) {
      // A freeze being merged belongs to the tab it began in.
      episodes.end();
      current = next;
      heartbeat?.setSurface(next);
    },
    stop() {
      stopListening();
      for (const observer of observers) observer.disconnect();
      episodes.end();
      heartbeat?.stop();
    },
  };
}

// --- in the browser ---

/** The largest library read so far on this computer, in photos (all accounts); null before any. */
export function largestLibrary(jobs: Job[]): number | null {
  const sizes = jobs.filter((j): j is ScanJob => j.kind === 'library-scan').map((j) => j.progress.libraryEntries).filter((n) => n > 0);
  return sizes.length === 0 ? null : Math.max(...sizes);
}

/** Reads the largest library from the job store. */
export function libraryPhotosFrom(store: Pick<IndexedDbJobStore, 'all'>): () => Promise<number | null> {
  return async () => largestLibrary(await store.all());
}

/** Watches this page of the extension as [surface]; [beat] for a page people see (not the background page). */
export function watchThisPage(surface: FreezeSurface, beat: boolean): PageWatch {
  return startPageWatch(surface, {
    now: Date.now,
    libraryPhotos: libraryPhotosFrom(new IndexedDbJobStore()),
    heartbeat: beat ? { connect: () => chrome.runtime.connect({ name: HEARTBEAT_PORT }), visible: () => document.visibilityState === 'visible', timers: realTimers } : null,
    observer: typeof PerformanceObserver === 'undefined' ? undefined : PerformanceObserver,
    origin: typeof location === 'undefined' ? '' : location.origin,
    onVisibilityChange: (listener) => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    timers: realTimers,
  });
}