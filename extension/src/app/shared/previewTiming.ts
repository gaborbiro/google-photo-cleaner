// How fast previews come in the review tab's Duplicates, Clutter and Search, so slow previews in a big library show
// in usage statistics and Copy diagnostics. Each preview is timed from asking Google Photos for it (through the
// service worker and a Photos tab) to having it, with how many were being fetched at once in the whole review tab.
// Not timed: a preview's wait in its tab's own queue before it is asked for (Search and Clutter ask six at a time).
// Reported per batch of [PREVIEW_BATCH] previews of a tab, and for what is left when the review tab is hidden or
// closed: never per photo, never anything about the photo.

import { libraryPhotosFrom } from './pageWatch';
import { recordPreviews } from './problemLog';
import { IndexedDbJobStore } from './store';
import { librarySizeBucket, previewsAtOnceBucket, previewSpeedBucket, type PreviewSurface } from './usage';
import { emitUsage } from './usageClient';

/** Previews per report. */
export const PREVIEW_BATCH = 50;

interface Batch {
  durations: number[];
  failed: number;
  mostAtOnce: number;
}

export interface PreviewTimingDeps {
  /** A clock for durations (performance.now()). */
  clock(): number;
  /** The time a summary is kept at. */
  now(): number;
  libraryPhotos(): Promise<number | null>;
}

/** The [fraction] quantile of [sorted] (at least one value), as the nearest value at or above it. */
export function quantile(sorted: number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))]!;
}

export class PreviewTiming {
  private inFlight = 0;
  private readonly batches = new Map<PreviewSurface, Batch>();

  constructor(private readonly deps: PreviewTimingDeps) {}

  /** Fetches a preview for [surface] with [fetch], timing it. */
  async timed<T>(surface: PreviewSurface, fetch: () => Promise<T>): Promise<T> {
    const startedAt = this.deps.clock();
    this.inFlight++;
    const batch = this.batch(surface);
    batch.mostAtOnce = Math.max(batch.mostAtOnce, this.inFlight);
    let failed = false;
    try {
      return await fetch();
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      this.inFlight--;
      // The batch may have been reported meanwhile (the tab was hidden): this preview counts in the next one.
      const now = this.batch(surface);
      now.durations.push(this.deps.clock() - startedAt);
      if (failed) now.failed++;
      if (now.durations.length >= PREVIEW_BATCH) void this.flush(surface);
    }
  }

  /** Reports what each tab has timed so far (the review tab is hidden or closed). */
  async flushAll(): Promise<void> {
    await Promise.all([...this.batches.keys()].map((surface) => this.flush(surface)));
  }

  private batch(surface: PreviewSurface): Batch {
    let batch = this.batches.get(surface);
    if (batch === undefined) {
      batch = { durations: [], failed: 0, mostAtOnce: this.inFlight };
      this.batches.set(surface, batch);
    }
    return batch;
  }

  private async flush(surface: PreviewSurface): Promise<void> {
    const batch = this.batches.get(surface);
    this.batches.delete(surface);
    if (batch === undefined || batch.durations.length === 0) return;
    const sorted = [...batch.durations].sort((a, b) => a - b);
    const typicalMs = Math.round(quantile(sorted, 0.5));
    const slowMs = Math.round(quantile(sorted, 0.9));
    const count = sorted.length;
    const mostAtOnce = Math.max(1, batch.mostAtOnce);
    const libraryPhotos = await this.deps.libraryPhotos().catch((error: unknown) => {
      console.warn('Photo Cleaner: could not read the library size for preview timings', error);
      return null;
    });
    emitUsage({
      name: 'preview_speed',
      params: {
        surface,
        typical_bucket: previewSpeedBucket(typicalMs),
        slow_bucket: previewSpeedBucket(slowMs),
        at_once_bucket: previewsAtOnceBucket(mostAtOnce),
        failed: batch.failed === 0 ? 'none' : batch.failed * 2 > count ? 'most' : 'some',
        library_size: librarySizeBucket(libraryPhotos),
      },
    });
    recordPreviews({ atMs: this.deps.now(), surface, count, failed: batch.failed, typicalMs, slowMs, slowestMs: Math.round(sorted[count - 1]!), mostAtOnce });
  }
}

let shared: PreviewTiming | null = null;

/** The review tab's one timing, for all its tabs (they share the Photos tab that fetches the previews). */
export function previewTiming(): PreviewTiming {
  shared ??= new PreviewTiming({
    clock: () => performance.now(),
    now: Date.now,
    libraryPhotos: libraryPhotosFrom(new IndexedDbJobStore()),
  });
  return shared;
}

/** [fetch] for one of [surface]'s previews, timed by the review tab's [previewTiming]. */
export function timedPreview(surface: PreviewSurface, fetch: (thumbUrl: string, sizePx: number) => Promise<string>): (thumbUrl: string, sizePx: number) => Promise<string> {
  return (thumbUrl, sizePx) => previewTiming().timed(surface, () => fetch(thumbUrl, sizePx));
}
