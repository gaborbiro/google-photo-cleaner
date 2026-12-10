// How fast previews come in the review tab: per batch of a tab's previews, never per photo.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_BATCH, PreviewTiming, quantile } from '../../src/app/shared/previewTiming';
import { keepPerformance, type PreviewEntry } from '../../src/app/shared/problemLog';
import { checkedUsage, type UsageEvent } from '../../src/app/shared/usage';
import { bindUsageEmitter } from '../../src/app/shared/usageClient';
import { NOW } from './fakes';

let events: UsageEvent[];
let saved: PreviewEntry[];
let clock: number;

beforeEach(() => {
  events = [];
  saved = [];
  clock = 0;
  bindUsageEmitter((event) => {
    expect(checkedUsage(event)).toEqual(event);
    events.push(event);
  });
  keepPerformance({ addFreeze: async () => {}, addPreviews: async (entry) => void saved.push(entry) }, '1.2.3');
});

const timing = () => new PreviewTiming({ clock: () => clock, now: () => NOW, libraryPhotos: async () => 52_000 });

/** A preview the test answers when it likes. */
function pending() {
  let answer!: (ok: boolean) => void;
  const fetch = () => new Promise<string>((resolve, reject) => { answer = (ok) => (ok ? resolve('data:') : reject(new Error('no preview'))); });
  return { fetch, answer: (ok: boolean) => answer(ok) };
}

describe('preview timing', () => {
  it(`reports every ${PREVIEW_BATCH} previews of a tab: the typical and slowest tenth's time, the most at once, and failures`, async () => {
    const t = timing();
    // Ten at once, then the rest one at a time; durations 10 ms, 20 ms… 500 ms; the last five fail.
    const first = Array.from({ length: 10 }, () => pending());
    const started = first.map((p) => t.timed('search', p.fetch).catch(() => 'failed'));
    for (const [i, p] of first.entries()) {
      clock += 10;
      p.answer(true);
      await started[i];
    }
    for (let i = 10; i < PREVIEW_BATCH; i++) {
      const p = pending();
      const done = t.timed('search', p.fetch).catch(() => 'failed');
      clock += (i + 1) * 10;
      p.answer(i < PREVIEW_BATCH - 5);
      await done;
    }
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(events).toEqual([{ name: 'preview_speed', params: { surface: 'search', typical_bucket: '250ms_1s', slow_bucket: '250ms_1s', at_once_bucket: '7_20', failed: 'some', library_size: '50k_100k' } }]);
    expect(saved[0]).toMatchObject({ type: 'previews', version: '1.2.3', atMs: NOW, surface: 'search', count: 50, failed: 5, mostAtOnce: 10, slowestMs: 500 });
  });

  it('keeps each tab apart, and reports what is left when the review tab is hidden', async () => {
    const t = timing();
    for (const [surface, ms] of [['duplicates', 100], ['clutter', 4_000], ['clutter', 12_000]] as const) {
      const p = pending();
      const done = t.timed(surface, p.fetch);
      clock += ms;
      p.answer(true);
      await done;
    }
    expect(events).toEqual([]);
    await t.flushAll();
    expect(events).toEqual([
      { name: 'preview_speed', params: { surface: 'duplicates', typical_bucket: 'under_250ms', slow_bucket: 'under_250ms', at_once_bucket: '1', failed: 'none', library_size: '50k_100k' } },
      { name: 'preview_speed', params: { surface: 'clutter', typical_bucket: '3s_10s', slow_bucket: '10s_plus', at_once_bucket: '1', failed: 'none', library_size: '50k_100k' } },
    ]);
    await t.flushAll();
    expect(events).toHaveLength(2);
  });

  it('a preview that fails still throws to its tab, and counts: most failed', async () => {
    const t = timing();
    const p = pending();
    const done = t.timed('duplicates', p.fetch);
    p.answer(false);
    await expect(done).rejects.toThrow('no preview');
    await t.flushAll();
    expect(events).toMatchObject([{ params: { failed: 'most' } }]);
  });

  it('a quantile is the nearest value at or above it', () => {
    expect(quantile([5], 0.5)).toBe(5);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2);
    expect(quantile(Array.from({ length: 10 }, (_, i) => i + 1), 0.9)).toBe(9);
    expect(quantile([1, 2], 0)).toBe(1);
  });
});
