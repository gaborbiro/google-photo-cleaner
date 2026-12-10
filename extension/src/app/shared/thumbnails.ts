// Thumbnails fetched through Google Photos for a workbench's photos, as Search fetches them: a few at a time, the
// newest few hundred kept, a sharper one fetched once the photos are shown larger. Used by the Categories tab.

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
    if (thumbUrl === null || (this.thumbs.get(mediaKey)?.px ?? 0) >= px || this.loading.has(mediaKey)) return;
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
  }

  private pump(): void {
    while (this.fetching < FETCH_CONCURRENCY && this.waiting.length > 0) {
      const { mediaKey, thumbUrl, px } = this.waiting.shift()!;
      this.fetching++;
      void this.preview(thumbUrl, px).then(
        (url) => {
          this.errors.delete(mediaKey);
          this.thumbs.delete(mediaKey);
          this.thumbs.set(mediaKey, { url, px });
          while (this.thumbs.size > THUMB_CACHE) this.thumbs.delete(this.thumbs.keys().next().value!);
        },
        (error: unknown) => void this.errors.set(mediaKey, previewProblem(this.where, error)),
      ).finally(() => {
        this.fetching--;
        this.loading.delete(mediaKey);
        this.changed();
        this.pump();
      });
    }
  }
}
