// The library as a scan records it: the same shapes as the shared rules' inventory
// (repositories/inventory/domain), so a snapshot can be classified by the shared Kotlin rules.

import type { DedupKey, MediaKey } from '../../shared/ids';
export type RunStatus = 'RUNNING' | 'PAUSED' | 'CANCELLED' | 'COMPLETED' | 'FAILED';
/** SCREENSHOTS: Google's own "Screenshots and recordings" album, for Clutter; protection doesn't depend on it. */
export type ScanPhase = 'LIBRARY' | 'FAVOURITES' | 'ARCHIVE' | 'SCREENSHOTS' | 'ALBUM_LIST' | 'ALBUM_MEMBERS';
export type StoredMediaType = 'PHOTO' | 'VIDEO';
/** What a photo's location field held, without its values (page/normalize.ts): coordinates, numbers elsewhere in it, or none. */
export type LocationField = 'COORDINATES' | 'ELSEWHERE' | 'EMPTY';

export interface ScanRun {
  id: number;
  accountFingerprint: string;
  startedAtMs: number;
  finishedAtMs: number | null;
  status: RunStatus;
  statusReason: string | null;
  /**
   * A quick refresh (quickRefresh.ts): the completed read it carries unchanged albums over from; null for a
   * full read. Absent in runs from before quick refreshes, which were all full reads. The shared rules don't read it.
   */
  basisRunId?: number | null;
  /**
   * When the full read behind this run's album contents started: its own start for a full read; absent as above.
   * The shared rules read it: nothing is trashed once it is more than a day old.
   */
  fullReadStartedAtMs?: number;
}

/** Resume point of one phase; [scope] is the album key for album members, empty otherwise. */
export interface PhaseCursor {
  phase: ScanPhase;
  scope: string;
  nextPageToken: string | null;
  pagesDone: number;
  entriesSeen: number;
  duplicateEntries: number;
  completed: boolean;
  /** An album's contents carried over from this earlier run by a quick refresh, not read (absent when read). */
  carriedFrom?: number;
}

export interface InventoryItem {
  mediaKey: MediaKey;
  dedupKey: DedupKey;
  takenAtMs: number;
  /**
   * The time zone the photo was taken in, as an offset from UTC in milliseconds; null when unknown,
   * and for items saved before it was read. Only trip detection reads it (search/trips.ts); the
   * shared rules don't, so it isn't in their inventory. A number about a photo, like its date: never logged.
   */
  takenOffsetMs: number | null;
  /**
   * Whether Google sent a location with the photo, and where in the field ([LocationField]); null when
   * unknown, and for items saved before it was read. Never the location itself: nothing stored says
   * where a photo was taken. Read to see how many photos have one, before trips might use them.
   */
  locationField: LocationField | null;
  mediaType: StoredMediaType | null;
  isFavourite: boolean | null;
  isArchived: boolean | null;
  isOwned: boolean | null;
  width: number | null;
  height: number | null;
  thumbUrl: string | null;
  /**
   * When it was uploaded (null: Google didn't say); absent for items saved before it was kept (before
   * 0.6.14.8, 7 Dec 2026). The analysis saves it with its fingerprint, for choosing which duplicate to keep.
   */
  uploadedAtMs?: number | null;
}

/** A favourite, archived or album entry: only which item it is. */
export interface EntryRef {
  mediaKey: MediaKey;
  dedupKey: DedupKey;
}

export interface AlbumRecord {
  albumKey: string;
  title: string | null;
  ownerActorId: string | null;
  isShared: boolean | null;
  kindCode: number | null;
  reportedItemCount: number | null;
  /**
   * When Google says the album last changed (page/normalize.ts AlbumDto); null when it sent none, absent in
   * albums saved before it was read. The shared rules don't read it: only the quick-refresh check does
   * (refreshAudit.ts).
   */
  modifiedAt?: number | null;
  authKey: string | null;
}

/** How a second read of an album's entries compared with the first. */
export type AlbumReread = 'SAME_ENTRIES' | 'DIFFERENT_ENTRIES';

export interface AlbumStatus {
  album: AlbumRecord;
  membersSeen: number;
  membersComplete: boolean;
  failureReason: string | null;
  /** The outcome of reading the album again after its entries didn't add up to Google's count; null if it wasn't. */
  reread: AlbumReread | null;
}

/** Everything recorded in one run: the input of the protection rules. */
export interface InventorySnapshot {
  run: ScanRun;
  cursors: PhaseCursor[];
  items: InventoryItem[];
  favouriteDedupKeys: DedupKey[];
  archivedDedupKeys: DedupKey[];
  /**
   * The photos in Google's own screenshot album ("Screenshots and recordings": Google knows a phone screenshot
   * by how it was made). Complete only when the SCREENSHOTS phase's cursor is; empty in runs from before it existed.
   */
  googleScreenshotMediaKeys: MediaKey[];
  albums: AlbumStatus[];
  /** dedupKey -> keys of the albums it appears in. */
  albumMembership: Record<string, string[]>;
}
