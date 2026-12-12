// A page's freezes, as the page itself sees them once it runs again (its long frames), and its heartbeat to the
// service worker, which sees the ones it never recovers from (background/freezeWatch.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BEAT_EVERY_MS, FreezeEpisodes, FreezeReporter, frameScript, Heartbeat, largestLibrary, longFrame, MAX_SCRIPTS, QUIET_MS, scriptFile,
  startPageWatch, watchedTypes, type LongFrame, type PageFreeze, type Timers,
} from '../../src/app/shared/pageWatch';
import { keepPerformance, type FreezeEntry, type FrameScript } from '../../src/app/shared/problemLog';
import { checkedUsage, MAX_FREEZES_SENT, type UsageEvent } from '../../src/app/shared/usage';
import { bindUsageEmitter } from '../../src/app/shared/usageClient';
import { endJob, NO_PROGRESS, reportProgress, startAnalysisJob, startScanJob } from '../../src/app/shared/job';
import { NO_ANALYSIS } from '../../src/app/ai/analysis';
import { NOW } from './fakes';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

/** Timers that run only when the test says time has passed. */
function fakeTimers() {
  let now = 0;
  let next = 0;
  const pending = new Map<number, { at: number; every: number | null; run: () => void }>();
  const timers: Timers = {
    after: (ms, run) => { pending.set(++next, { at: now + ms, every: null, run }); return next; },
    clear: (handle) => void pending.delete(handle as number),
    every: (ms, run) => { pending.set(++next, { at: now + ms, every: ms, run }); return next; },
    stop: (handle) => void pending.delete(handle as number),
  };
  const pass = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      const [id, t] = due;
      now = t.at;
      if (t.every === null) pending.delete(id);
      else t.at += t.every;
      t.run();
    }
    now = until;
  };
  return { timers, pass, pending };
}

const script = (fn: string, durationMs: number, file = 'review.js'): FrameScript => ({ file, fn, at: 10, invoker: 'TimerHandler:setTimeout', durationMs, layoutMs: 0 });
const frame = (startMs: number, durationMs: number, scripts: FrameScript[] = [], kind: LongFrame['kind'] = 'frame'): LongFrame => ({ kind, startMs, durationMs, scripts });

let events: UsageEvent[];
let saved: FreezeEntry[];

beforeEach(() => {
  events = [];
  saved = [];
  bindUsageEmitter((event) => {
    // Only what the allowlist accepts may leave: every event here must pass it unchanged.
    expect(checkedUsage(event)).toEqual(event);
    events.push(event);
  });
  keepPerformance({ addFreeze: async (entry) => void saved.push(entry), addPreviews: async () => {} }, '1.2.3');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a long frame's scripts", () => {
  it('keep only the file within the extension, the function and where, scrubbed', () => {
    expect(scriptFile(`${ORIGIN}/review.js?v=1#x`, ORIGIN)).toBe('review.js');
    expect(scriptFile('https://photos.google.com/lr/photo/AF1QipN12345678901234567890', ORIGIN)).toBe('elsewhere');
    expect(scriptFile('', ORIGIN)).toBe('');
    expect(scriptFile(undefined, ORIGIN)).toBe('');
    expect(frameScript({
      sourceURL: `${ORIGIN}/engine.js`, sourceFunctionName: 'load AF1QipN12345678901234567890xyz', sourceCharPosition: 4321,
      invoker: 'Response.json.then https://lh3.googleusercontent.com/pw/AP1GczN', duration: 1234.6, forcedStyleAndLayoutDuration: 20.2,
    }, ORIGIN)).toEqual({ file: 'engine.js', fn: 'load …', at: 4321, invoker: 'Response.json.then …', durationMs: 1235, layoutMs: 20 });
    expect(frameScript({ sourceCharPosition: -1, duration: 'long' }, ORIGIN)).toEqual({ file: '', fn: '', at: null, invoker: '', durationMs: 0, layoutMs: 0 });
  });

  it('a long animation frame brings its scripts; a long task has none', () => {
    const loaf = { entryType: 'long-animation-frame', startTime: 100, duration: 1500, scripts: [{ sourceURL: `${ORIGIN}/review.js`, sourceFunctionName: 'a', duration: 1400 }] } as unknown as PerformanceEntry;
    expect(longFrame(loaf, ORIGIN)).toEqual({ kind: 'frame', startMs: 100, durationMs: 1500, scripts: [expect.objectContaining({ file: 'review.js', fn: 'a', durationMs: 1400 })] });
    expect(longFrame({ entryType: 'longtask', startTime: 5, duration: 60 } as PerformanceEntry, ORIGIN)).toEqual({ kind: 'task', startMs: 5, durationMs: 60, scripts: [] });
  });

  it('are watched as the browser has them: long animation frames, long tasks, or nothing', () => {
    expect(watchedTypes({ supportedEntryTypes: ['longtask', 'long-animation-frame', 'mark'] } as unknown as typeof PerformanceObserver)).toEqual(['long-animation-frame', 'longtask']);
    expect(watchedTypes({ supportedEntryTypes: ['mark'] } as unknown as typeof PerformanceObserver)).toEqual([]);
    expect(watchedTypes(undefined)).toEqual([]);
  });
});

describe('freezes, from long frames', () => {
  function watch() {
    const { timers, pass } = fakeTimers();
    const ended: PageFreeze[] = [];
    return { episodes: new FreezeEpisodes((f) => ended.push(f), timers), ended, pass };
  }

  it('frames of a second or more less than a second apart are one freeze, over once none came for a while', () => {
    const { episodes, ended, pass } = watch();
    episodes.seen(frame(1_000, 1_200, [script('a', 900)]));
    episodes.seen(frame(2_700, 2_000, [script('b', 1_900)]));
    pass(QUIET_MS - 1);
    expect(ended).toEqual([]);
    pass(1);
    expect(ended).toEqual([{ startMs: 1_000, durationMs: 3_700, frames: 2, measuredBy: 'long animation frames', script: 'ours', scripts: [script('b', 1_900), script('a', 900)] }]);
  });

  it('shorter frames are no freeze, and do not keep one going', () => {
    const { episodes, ended, pass } = watch();
    episodes.seen(frame(0, 999));
    pass(QUIET_MS);
    expect(ended).toEqual([]);
    episodes.seen(frame(0, 1_000));
    episodes.seen(frame(1_100, 400));
    pass(QUIET_MS);
    expect(ended).toMatchObject([{ durationMs: 1_000, frames: 1 }]);
  });

  it('frames further apart are freezes of their own', () => {
    const { episodes, ended } = watch();
    episodes.seen(frame(0, 1_000));
    episodes.seen(frame(2_001, 1_000));
    episodes.end();
    expect(ended.map((f) => f.startMs)).toEqual([0, 2_001]);
  });

  it('a long task beside the same long frame merges into it; long tasks alone cannot say which scripts ran', () => {
    const { episodes, ended } = watch();
    episodes.seen(frame(0, 1_500, [script('a', 1_400)]));
    episodes.seen(frame(10, 1_450, [], 'task'));
    episodes.end();
    episodes.seen(frame(10_000, 6_000, [], 'task'));
    episodes.end();
    expect(ended).toMatchObject([
      { durationMs: 1_500, frames: 1, measuredBy: 'long animation frames', script: 'ours' },
      { durationMs: 6_000, frames: 1, measuredBy: 'long tasks', script: 'unknown', scripts: [] },
    ]);
  });

  it('a frame without any of our scripts says so: something else held the page (layout, another page in its process)', () => {
    const { episodes, ended } = watch();
    episodes.seen(frame(0, 8_000));
    episodes.end();
    episodes.seen(frame(20_000, 1_000, [script('x', 900, 'elsewhere')]));
    episodes.end();
    expect(ended.map((f) => f.script)).toEqual(['none', 'none']);
  });

  it('keeps only the longest scripts', () => {
    const { episodes, ended } = watch();
    episodes.seen(frame(0, 1_000, Array.from({ length: 9 }, (_, i) => script(`f${i}`, 100 + i))));
    episodes.end();
    expect(ended[0]!.scripts.map((s) => s.fn)).toEqual(['f8', 'f7', 'f6', 'f5', 'f4']);
    expect(ended[0]!.scripts).toHaveLength(MAX_SCRIPTS);
  });
});

describe('reporting a freeze', () => {
  const freeze = (durationMs: number): PageFreeze => ({ startMs: 0, durationMs, frames: 1, measuredBy: 'long animation frames', script: 'ours', scripts: [script('a', durationMs)] });

  it('usage gets fixed codes only; the problem log gets its scripts', async () => {
    const reporter = new FreezeReporter({ now: () => NOW, libraryPhotos: async () => 48_000 });
    await reporter.report('search', freeze(12_000));
    await reporter.report('engine', freeze(1_000));
    await reporter.report('popup', freeze(45_000));
    expect(events).toEqual([
      { name: 'page_froze', params: { surface: 'search', duration_bucket: '5s_30s', seen_by: 'page', script: 'ours' } },
      { name: 'page_froze', params: { surface: 'engine', duration_bucket: '1s_5s', seen_by: 'page', script: 'ours' } },
      { name: 'page_froze', params: { surface: 'popup', duration_bucket: '30s_plus', seen_by: 'page', script: 'ours' } },
    ]);
    await vi.waitFor(() => expect(saved).toHaveLength(3));
    expect(saved[0]).toEqual({
      type: 'freeze', version: '1.2.3', atMs: NOW, surface: 'search', seenBy: 'page', durationMs: 12_000, ending: 'recovered', measuredBy: 'long animation frames',
      frames: 1, scripts: [script('a', 12_000)], libraryPhotos: 48_000,
    });
  });

  it(`a page stuttering all day sends ${MAX_FREEZES_SENT} freezes, and keeps every one in the problem log`, async () => {
    const reporter = new FreezeReporter({ now: () => NOW, libraryPhotos: async () => null });
    for (let i = 0; i < MAX_FREEZES_SENT + 5; i++) await reporter.report('duplicates', freeze(2_000));
    expect(events).toHaveLength(MAX_FREEZES_SENT);
    await vi.waitFor(() => expect(saved).toHaveLength(MAX_FREEZES_SENT + 5));
    expect(saved[0]).toMatchObject({ libraryPhotos: null });
  });

  it("a library size that can't be read is kept as unknown in the problem log, said once in the console; the freeze is still sent", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await new FreezeReporter({ now: () => NOW, libraryPhotos: async () => { throw new Error('closed'); } }).report('panel', freeze(3_000));
    expect(events).toMatchObject([{ name: 'page_froze', params: { surface: 'panel' } }]);
    await vi.waitFor(() => expect(saved).toMatchObject([{ libraryPhotos: null }]));
    expect(warn).toHaveBeenCalledOnce();
  });

  it('the largest library read counts, before any none', () => {
    const scanned = (account: string, entries: number) => endJob(reportProgress(startScanJob(account, NOW), { ...NO_PROGRESS, libraryEntries: entries }, NOW), 'completed', null, NOW);
    expect(largestLibrary([])).toBeNull();
    expect(largestLibrary([startScanJob('a', NOW), startAnalysisJob('a', NOW, null, NO_ANALYSIS)])).toBeNull();
    expect(largestLibrary([scanned('a', 900), scanned('b', 61_000)])).toBe(61_000);
  });
});

describe('the heartbeat', () => {
  function port() {
    const disconnects: (() => void)[] = [];
    return {
      posted: [] as unknown[],
      onDisconnect: { addListener: (l: () => void) => void disconnects.push(l) },
      postMessage(message: unknown) { this.posted.push(message); },
      disconnect: vi.fn(),
      drop: () => { for (const l of disconnects) l(); },
    };
  }

  it('beats about every second while the page is visible, says once that it is hidden, and reconnects after the service worker restarted', () => {
    const { timers, pass } = fakeTimers();
    let visible = true;
    const ports = [port(), port()];
    const connect = vi.fn(() => ports[connect.mock.calls.length - 1] as unknown as chrome.runtime.Port);
    const heartbeat = new Heartbeat('scan', { connect, visible: () => visible, timers });
    heartbeat.start();
    pass(BEAT_EVERY_MS * 2);
    expect(ports[0]!.posted).toEqual([1, 2, 3].map(() => ({ kind: 'beat', surface: 'scan', visible: true })));
    visible = false;
    heartbeat.visibilityChanged();
    pass(BEAT_EVERY_MS * 10);
    expect(ports[0]!.posted.at(-1)).toEqual({ kind: 'beat', surface: 'scan', visible: false });
    expect(ports[0]!.posted).toHaveLength(4);
    visible = true;
    heartbeat.setSurface('search');
    ports[0]!.drop();
    pass(BEAT_EVERY_MS);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(ports[1]!.posted).toEqual([{ kind: 'beat', surface: 'search', visible: true }]);
    heartbeat.stop();
    expect(ports[1]!.disconnect).toHaveBeenCalledOnce();
    pass(BEAT_EVERY_MS * 5);
    expect(ports[1]!.posted).toHaveLength(1);
  });

  it('stops trying, saying so once, when the extension was reloaded under the page', () => {
    const { timers, pass } = fakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const connect = vi.fn(() => { throw new Error('Extension context invalidated.'); });
    new Heartbeat('popup', { connect, visible: () => true, timers }).start();
    pass(BEAT_EVERY_MS * 5);
    expect(connect).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('the whole watch in a page', () => {
  it('reports what the browser observes, as the tab now shown, and lets go of everything when stopped', async () => {
    const { timers, pass } = fakeTimers();
    const observers: { callback: PerformanceObserverCallback; type?: string; disconnected: boolean }[] = [];
    class FakeObserver {
      static supportedEntryTypes = ['long-animation-frame', 'longtask'];
      private readonly me: (typeof observers)[number];
      constructor(callback: PerformanceObserverCallback) { this.me = { callback, disconnected: false }; observers.push(this.me); }
      observe(options: { type: string }) { this.me.type = options.type; }
      disconnect() { this.me.disconnected = true; }
    }
    const visibility: (() => void)[] = [];
    const watch = startPageWatch('scan', {
      now: () => NOW, libraryPhotos: async () => 500, heartbeat: null, observer: FakeObserver as unknown as typeof PerformanceObserver, origin: ORIGIN,
      onVisibilityChange: (l) => { visibility.push(l); return () => visibility.splice(visibility.indexOf(l), 1); }, timers,
    });
    expect(observers.map((o) => o.type)).toEqual(['long-animation-frame', 'longtask']);
    watch.setSurface('clutter');
    const entries = (list: object[]) => ({ getEntries: () => list }) as unknown as PerformanceObserverEntryList;
    observers[0]!.callback(entries([{ entryType: 'long-animation-frame', startTime: 0, duration: 2_500, scripts: [{ sourceURL: `${ORIGIN}/review.js`, sourceFunctionName: 'sort', duration: 2_400 }] }]), {} as PerformanceObserver);
    pass(QUIET_MS);
    await vi.waitFor(() => expect(events).toEqual([{ name: 'page_froze', params: { surface: 'clutter', duration_bucket: '1s_5s', seen_by: 'page', script: 'ours' } }]));
    watch.stop();
    expect(observers.every((o) => o.disconnected)).toBe(true);
    expect(visibility).toEqual([]);
  });
});
