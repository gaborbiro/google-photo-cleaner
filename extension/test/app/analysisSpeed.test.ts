// How each photo's work fits together, with every step given what it costs on a real computer, in
// simulated time: the analysis's speed as a test. A photo should take as long as its slowest step,
// not all of them added up. Face search, added on 2026-12-05 after the fingerprint on the background
// page's one thread, made each photo a third slower on a fast graphics card, and no test noticed.
//
// When the analysis gets a new step for each photo, give its fake here what it really costs (measure it:
// see "Speed" in AGENTS.md) and on what it runs, and keep these tests passing.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { runAnalysis, type AnalysisProgress, type Embedder, type FaceFinder } from '../../src/app/ai/analysis';
import { IndexedDbAnalysisStore } from '../../src/app/ai/analysisStore';
import type { Detail } from '../../src/app/ai/model';
import type { RgbaImage } from '../../src/app/ai/quality';
import { IndexedDbInventoryStore } from '../../src/app/scan/inventoryStore';
import { AnalysisStats } from '../../src/app/shared/runStats';
import { fakeItem, FakePhotos, scan } from './fakes';

/**
 * What each step costs, in milliseconds, on a Linux PC with an RTX 2070 (2026-12-06): the fingerprint as
 * its speed check measured it, the face model as npm run bench:faces does (two looks). A preview from
 * Google: not measured on its own yet; 600 ms is on the slow side of what its waits suggest.
 */
const COST = { fingerprint: 280, faces: 130, preview: 600, decode: 5 };

/**
 * Simulated time. Each step says what it runs on: the graphics card and the face worker each do one
 * thing at a time; network requests run side by side. Time moves on only when the analysis has nothing
 * left to do but wait, to the next step's end; it never waits for real time.
 */
class VirtualTime {
  now = 0;
  private readonly busyUntil = new Map<string, number>();
  private readonly waiting: { end: number; order: number; resolve: () => void }[] = [];
  private order = 0;

  /** [ms] of work on [on] (one thing at a time there), or with null alongside anything else. */
  work(on: 'graphics card' | 'face worker' | 'page' | null, ms: number): Promise<void> {
    const start = on === null ? this.now : Math.max(this.now, this.busyUntil.get(on) ?? 0);
    if (on !== null) this.busyUntil.set(on, start + ms);
    return new Promise((resolve) => this.waiting.push({ end: start + ms, order: this.order++, resolve }));
  }

  /** Runs [task] to its end. */
  async run<T>(task: Promise<T>): Promise<T> {
    let done = false;
    void task.then(() => { done = true; }, () => { done = true; });
    for (;;) {
      await settled();
      if (done) return task;
      if (this.waiting.length === 0) throw new Error('The analysis waits for something that never comes');
      this.waiting.sort((a, b) => a.end - b.end || a.order - b.order);
      const next = this.waiting.shift()!;
      this.now = Math.max(this.now, next.end);
      next.resolve();
    }
  }
}

// IndexedDB (fake-indexeddb) does its work in setImmediate callbacks: the analysis is only waiting on
// simulated work once none is pending.
let pendingImmediates = 0;
const realSetImmediate = globalThis.setImmediate;
beforeEach(() => {
  pendingImmediates = 0;
  globalThis.setImmediate = ((callback: (...args: unknown[]) => void, ...args: unknown[]) => {
    pendingImmediates++;
    return realSetImmediate(() => {
      pendingImmediates--;
      callback(...args);
    });
  }) as typeof setImmediate;
});
afterEach(() => {
  globalThis.setImmediate = realSetImmediate;
});

async function settled(): Promise<void> {
  do {
    await new Promise((resolve) => realSetImmediate(resolve));
  } while (pendingImmediates > 0);
}

/** A run of the analysis on [photos] photos, where every step takes its [COST] in simulated time. */
async function timedRun(photos: number, costs = COST) {
  const time = new VirtualTime();
  const factory = new IDBFactory();
  const inventory = new IndexedDbInventoryStore(factory);
  const store = new IndexedDbAnalysisStore(factory);
  const library = Array.from({ length: photos }, (_, i) => fakeItem(i));
  await scan(new FakePhotos(library), inventory);
  const source = new FakePhotos(library);
  // As Google's: a page of the library holds about 425 photos (49,733 in 117 pages).
  source.libraryPageSize = 425;
  const preview = source.preview.bind(source);
  source.preview = async (thumbUrl: string, sizePx: number) => {
    await time.work(null, costs.preview);
    return preview(thumbUrl, sizePx);
  };
  const embedder: Embedder = {
    load: async () => {},
    embed: async (image: RgbaImage, _detail: Detail) => {
      await time.work('graphics card', costs.fingerprint);
      const v = new Float32Array(32);
      v[image.data[0]! % 32] = 1;
      return v;
    },
  };
  const faces: FaceFinder = { find: async () => { await time.work('face worker', costs.faces); return []; } };
  const progress: AnalysisProgress[] = [];
  const stats = new AnalysisStats();
  const outcome = await time.run(runAnalysis({
    account: 'account-a', source, inventory, store, embedder, faces,
    decode: async (p) => { await time.work('page', costs.decode); return { data: Uint8ClampedArray.from([p.bytes[0]!, 100, 100, 255]), width: 1, height: 1 }; },
    now: () => time.now,
    sleep: async () => {},
    shouldStop: async () => false,
    pace: async (_last, show) => show(null),
    onProgress: async (p) => void progress.push(p),
    stats,
    // prefetch: as the background page runs it (the default).
  }));
  return { outcome, progress, stats: stats.stats };
}

describe('the analysis\'s speed, in simulated time', () => {
  it('a photo takes as long as its fingerprint: the faces and the previews come alongside it', async () => {
    const { outcome, stats } = await timedRun(40);
    expect(outcome).toEqual({ kind: 'completed' });
    // The speed check's photos are analysed before; the rest each wait for their fingerprint only.
    const perPhotoAi = stats.aiMs / stats.photosDone;
    expect(perPhotoAi).toBeCloseTo(COST.fingerprint, 0);
    expect(stats.fingerprintMs! / stats.photosDone).toBeCloseTo(COST.fingerprint, 0);
    expect(stats.facesMs! / stats.photosDone).toBeCloseTo(COST.faces, 0);
  });

  it('previews fetched ahead keep the graphics card busy: hardly a wait for one, once under way', async () => {
    // Long enough for the last minute to be well under way (the first photos wait for theirs).
    const { progress } = await timedRun(400);
    const last = progress.filter((p) => p.perPhotoMs !== null).at(-1)!;
    expect(last.perPhotoMs!.preview).toBeLessThan(COST.fingerprint / 10);
    expect(last.photosPerSecond).toBeGreaterThan(0.9 * (1000 / COST.fingerprint));
  });

  it('slow previews from Google (a second each) still keep up: a photo\'s two come at once', async () => {
    // One after the other, a photo waited for two answers: 2 s for every 4 photos fetched ahead, longer than they take.
    const { progress } = await timedRun(400, { ...COST, preview: 1_000 });
    const last = progress.filter((p) => p.perPhotoMs !== null).at(-1)!;
    expect(last.perPhotoMs!.preview).toBeLessThan(COST.fingerprint / 10);
  });

  it('when the faces cost more than the fingerprint (a weak processor), they set the pace instead', async () => {
    const { stats } = await timedRun(40, { ...COST, faces: 400 });
    expect(stats.aiMs / stats.photosDone).toBeCloseTo(400, 0);
  });
});
