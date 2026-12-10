// Thumbnails fetched through Google Photos for a workbench's photos: a few at a time, only for the photos the grid
// draws now (what scrolled away is dropped from the queue), the newest few hundred kept, a sharper one fetched once
// the photos are shown larger. Used by the Categories and Search tabs.

import { previewProblem, type PreviewPlace } from './googleProblems';
import type { MediaKey } from '../../shared/ids';

/** The most thumbnails kept: beyond them, the least recently fetched are dropped (and fetched again if needed). */
export const THUMB_CACHE = 900;
/** The most fetched at once. */
export const FETCH_CONCURRENCY = 6;

export class Thumbnails {
  private readonly thumbs = new Map<string, { url: string; px: number }>();
  private readonly errors = new Map<string, string>();
  private readonly loading = new Set<string>();
  private readonly waiting: { mediaKey: MediaKey; thumbUrl: string; px: number }[] = [];
  /** A sharper size asked for while a smaller one was on its way: fetched once that arrives. */
  private readonly sharper = new Map<string, { thumbUrl: string; px: number }>();
  private fetching = 0;

  /** [where] names the workbench in a failure's log line; [changed] hears when a thumbnail arrives or fails. */
  constructor(private readonly preview: (thumbUrl: string, sizePx: number) => Promise<string>, private readonly where: PreviewPlace, private readonly changed: () => void) {}

  url(mediaKey: MediaKey): string | null {
    return this.thumbs.get(mediaKey)?.url ?? null;
  }

  error(mediaKey: MediaKey): string | null {
    return this.errors.get(mediaKey) ?? null;
  }

  /** Asks for [mediaKey]'s thumbnail at [px], unless one that sharp is kept or on its way. */
  want(mediaKey: MediaKey, thumbUrl: string | null, px: number): void {
    if (thumbUrl === null || (this.thumbs.get(mediaKey)?.px ?? 0) >= px) return;
    if (this.loading.has(mediaKey)) {
      if (px > (this.sharper.get(mediaKey)?.px ?? 0)) this.sharper.set(mediaKey, { thumbUrl, px });
      return;
    }
    this.loading.add(mediaKey);
    this.waiting.push({ mediaKey, thumbUrl, px });
    this.pump();
  }

  /** Forgets the thumbnails that failed, so they are fetched when wanted again; whether there were any. */
  forgetErrors(): boolean {
    const any = this.errors.size > 0;
    this.errors.clear();
    return any;
  }

  /** Forgets what is waiting (the photos it was for are no longer shown); what is on its way still arrives. */
  dropWaiting(): void {
    for (const w of this.waiting.splice(0)) this.loading.delete(w.mediaKey);
    this.sharper.clear();
  }

  private pump(): void {
    while (this.fetching < FETCH_CONCURRENCY && this.waiting.length > 0) {
      const { mediaKey, thumbUrl, px } = this.waiting.shift()!;
      this.fetching++;
      let arrived = false;
      void this.preview(thumbUrl, px).then(
        (url) => {
          arrived = true;
          this.errors.delete(mediaKey);
          this.thumbs.delete(mediaKey);
          this.thumbs.set(mediaKey, { url, px });
          while (this.thumbs.size > THUMB_CACHE) this.thumbs.delete(this.thumbs.keys().next().value!);
        },
        (error: unknown) => void this.errors.set(mediaKey, previewProblem(this.where, error)),
      ).finally(() => {
        this.fetching--;
        this.loading.delete(mediaKey);
        // A failed one is not tried again here: only when it is wanted again (shown again, or Google Photos answers).
        const next = this.sharper.get(mediaKey);
        this.sharper.delete(mediaKey);
        this.changed();
        if (arrived && next) this.want(mediaKey, next.thumbUrl, next.px);
        this.pump();
      });
    }
  }
}
