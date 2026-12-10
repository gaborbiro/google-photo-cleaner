// Connects Search to the saved data of one account: the latest library scan classified by the
// shared protection rules, the analysis's fingerprints, and the decisions (the trash queue).

import { IndexedDbAnalysisStore } from '../ai/analysisStore';
import { IndexedDbReviewStore } from '../duplicates/reviewStore';
import { IndexedDbChoicesStore } from '../categories/choices';
import { loadLatestScan } from '../duplicates/latestScan';
import { queueForTrash } from '../duplicates/queueForTrash';
import { wakeTrashQueue } from '../duplicates/session';
import { IndexedDbInventoryStore } from '../scan/inventoryStore';
import { IndexedDbPreferences } from '../shared/preferences';
import { browserSizeMemory } from '../shared/photoSize';
import { previewDataUrl } from '../shared/previews';
import { timedPreview } from '../shared/previewTiming';
import { type LibraryPhoto, type SearchDeps, type SearchLibrary, type SweepResult } from './searchModel';
import type { MediaKey } from '../../shared/ids';

/** The saved data Search reads and writes; tests pass their own. */
export interface SearchStores {
  inventory: IndexedDbInventoryStore;
  analysis: IndexedDbAnalysisStore;
  review: IndexedDbReviewStore;
  preferences: IndexedDbPreferences;
  /** Read for the kept photos (shared/kept.ts), which Search never shows. */
  choices: IndexedDbChoicesStore;
}

export function searchStores(factory: IDBFactory = indexedDB): SearchStores {
  return {
    inventory: new IndexedDbInventoryStore(factory),
    analysis: new IndexedDbAnalysisStore(factory),
    review: new IndexedDbReviewStore(factory),
    preferences: new IndexedDbPreferences(factory),
    choices: new IndexedDbChoicesStore(factory),
  };
}

let shared: SearchStores | null = null;

/** The search field's AI model, loaded on the first text search (a separate file: search-ai.js). */
type TextModel = { embedQuery(text: string, onProgress: (fraction: number) => void): Promise<Float32Array> };
let textModel: Promise<TextModel> | null = null;

async function loadLibrary(stores: SearchStores, account: string, nowMs: number): Promise<SearchLibrary> {
  const latest = await loadLatestScan(stores, account, nowMs);
  if (latest.blocked) return { blocked: latest.blocked, scanOutOfDate: false, photos: new Map(), protection: latest.protection };
  const { analysis } = stores;
  const settings = await analysis.settings(account);
  const analysed = new Map((settings ? await analysis.embeddings(settings.modelKey, account) : []).map((e) => [e.mediaKey, e]));
  const eligibility = new Map(latest.classification.items.map((i) => [i.mediaKey, i.eligibility]));
  const photos = new Map<MediaKey, LibraryPhoto>();
  for (const item of latest.snapshot.items) {
    const embedding = analysed.get(item.mediaKey);
    // Photos only, and only analysed ones: videos and photos not analysed yet can't be searched.
    if (item.mediaType !== 'PHOTO' || !embedding) continue;
    photos.set(item.mediaKey, {
      mediaKey: item.mediaKey,
      dedupKey: item.dedupKey,
      takenAtMs: item.takenAtMs,
      takenOffsetMs: item.takenOffsetMs,
      locationField: item.locationField,
      thumbUrl: item.thumbUrl,
      vector: embedding.vector,
      quality: embedding.quality,
      eligible: eligibility.get(item.mediaKey) === 'ELIGIBLE',
      approved: latest.approved.has(item.mediaKey),
    });
  }
  return { blocked: null, scanOutOfDate: latest.scanOutOfDate, photos, protection: latest.protection };
}

/**
 * Moves the photos to the trash queue, after checking each again against a fresh classification
 * (duplicates/queueForTrash.ts): one favourited, put in an album or queued elsewhere since the search is
 * left out, never trashed by it; the rest go. Nothing goes while the scan can't be trusted.
 */
async function sweep(stores: SearchStores, account: string, mediaKeys: MediaKey[], nowMs: number, wake: () => void): Promise<SweepResult> {
  // A sweep's id never matches a duplicate group's (24 hex characters).
  const { queued, leftOut } = await queueForTrash(stores, account, mediaKeys, `sweep:${nowMs}`, nowMs, wake, UNUSABLE_SCAN);
  return { queued, leftOut };
}

/** Search's refusal while the latest scan can't be used. */
const UNUSABLE_SCAN = 'The library scan is no longer usable; check for new photos on the Scan tab, then search again.';

export function searchDeps(account: string, stores: SearchStores = (shared ??= searchStores()), now: () => number = Date.now, wake: () => void = wakeTrashQueue): SearchDeps {
  return {
    loadLibrary: () => loadLibrary(stores, account, now()),
    embedQuery: async (text, onProgress) => {
      textModel ??= import(/* @vite-ignore */ chrome.runtime.getURL('search-ai.js')) as Promise<TextModel>;
      return (await textModel).embedQuery(text, onProgress);
    },
    sweep: (mediaKeys) => sweep(stores, account, mediaKeys, now(), wake),
    undo: async () => {
      const undone = await stores.review.undoLast(account, now());
      if (undone?.kind === 'APPROVED') wake();
      return undone;
    },
    preview: timedPreview('search', (thumbUrl, sizePx) => previewDataUrl(account, thumbUrl, sizePx)),
    sizeMemory: browserSizeMemory('photo-cleaner.search-photo-size'),
  };
}
