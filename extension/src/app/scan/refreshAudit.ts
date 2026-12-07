// Would a quick refresh (quickRefresh.ts) have been safe? When a full library read finishes, this compares
// it with the read before and works out what a quick refresh would have done: read album contents again
// only for albums whose item count or modified time changed. It also measures a shortcut not taken yet:
// reading the library only down to the first photo it already knew. The answer shows in Copy diagnostics.
// Numbers only: no keys, titles or dates. It began as the spike that showed the rule held (2026-12-07).
//
// The one number that must stay 0 is `albums.missedByQuickRefresh`: albums a quick refresh would
// have skipped although photos were added to them, photos that would then have been trashable
// while in an album.

import type { InventoryItem, InventorySnapshot } from './model';

export interface RefreshAudit {
  /** Time between the end of the previous full read and the end of this one. */
  sincePreviousMs: number;
  albums: {
    /** Listed now; listed now but not then (always read); listed then but not now. */
    now: number;
    added: number;
    removed: number;
    /** Listed both times, fully read both times: what the rest counts among. */
    compared: number;
    /** Of those, the ones with photos added to them, and with only photos removed. */
    photosAdded: number;
    onlyPhotosRemoved: number;
    /** Compared albums without a modified time in one of the reads (only the count can be judged). */
    noModifiedTime: number;
    /** Albums with photos added that a check of the count alone, or of the modified time alone, would have skipped. */
    addedButSameCount: number;
    addedButSameModifiedTime: number;
    /** The quick refresh's rule: same count and same modified time, so not read again. */
    wouldSkip: number;
    /** Must be 0: skipped by that rule although photos were added; and how many photos were added to them. */
    missedByQuickRefresh: number;
    photosMissed: number;
    /** Read again by the rule though nothing in them changed. */
    readForNothing: number;
    /** Album content pages this read took, and those of the albums the rule would have skipped. */
    pages: number;
    pagesSkipped: number;
  };
  library: {
    now: number;
    added: number;
    removed: number;
    /**
     * Added photos taken before the newest photo the previous read knew: a read of the library
     * (newest first) that stops at the first known photo would not reach them.
     */
    addedBeyondKnown: number;
    /** Library pages this read took, and about how many reach down to the first known photo, at this read's page size. */
    pages: number;
    pagesToFirstKnown: number;
    /** Photos known both times whose favourite or archive flag changed. */
    favouriteChanged: number;
    archiveChanged: number;
  };
  favourites: { added: number; removed: number };
  archive: { added: number; removed: number };
}

function membersByAlbum(snapshot: InventorySnapshot): Map<string, Set<string>> {
  const byAlbum = new Map<string, Set<string>>();
  for (const [dedupKey, albums] of Object.entries(snapshot.albumMembership)) {
    for (const album of albums) {
      let members = byAlbum.get(album);
      if (!members) byAlbum.set(album, (members = new Set()));
      members.add(dedupKey);
    }
  }
  return byAlbum;
}

const difference = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => !b.has(x)).length;

function fullyRead(snapshot: InventorySnapshot, albumKey: string): boolean {
  const status = snapshot.albums.find((a) => a.album.albumKey === albumKey);
  return status !== undefined && status.membersComplete && status.failureReason === null;
}

/** Compares [current], a finished full read, with [previous], the one before it of the same account. */
export function auditRefresh(previous: InventorySnapshot, current: InventorySnapshot): RefreshAudit {
  if (previous.run.finishedAtMs === null || current.run.finishedAtMs === null) throw new Error('Both library reads must have finished to be compared.');
  return {
    sincePreviousMs: current.run.finishedAtMs - previous.run.finishedAtMs,
    albums: albumAudit(previous, current),
    library: libraryAudit(previous, current),
    favourites: setChange(previous.favouriteDedupKeys, current.favouriteDedupKeys),
    archive: setChange(previous.archivedDedupKeys, current.archivedDedupKeys),
  };
}

function setChange(before: string[], now: string[]): { added: number; removed: number } {
  const a = new Set(before);
  const b = new Set(now);
  return { added: difference(b, a), removed: difference(a, b) };
}

function albumAudit(previous: InventorySnapshot, current: InventorySnapshot): RefreshAudit['albums'] {
  const before = new Map(previous.albums.map((a) => [a.album.albumKey, a.album]));
  const nowKeys = new Set(current.albums.map((a) => a.album.albumKey));
  const membersBefore = membersByAlbum(previous);
  const membersNow = membersByAlbum(current);
  const pagesOf = (albumKey: string) => {
    const cursor = current.cursors.find((c) => c.phase === 'ALBUM_MEMBERS' && c.scope === albumKey);
    if (cursor) return cursor.pagesDone;
    // An album Google refused to list has no resume point: none of its pages were read. Any other album
    // of a finished full read was read, or carried over, and has one.
    const status = current.albums.find((a) => a.album.albumKey === albumKey);
    if (status?.failureReason != null) return 0;
    throw new Error(`Album ${albumKey} of a finished full read has no resume point.`);
  };
  const audit: RefreshAudit['albums'] = {
    now: current.albums.length,
    added: current.albums.filter((a) => !before.has(a.album.albumKey)).length,
    removed: [...before.keys()].filter((k) => !nowKeys.has(k)).length,
    compared: 0, photosAdded: 0, onlyPhotosRemoved: 0, noModifiedTime: 0, addedButSameCount: 0, addedButSameModifiedTime: 0,
    wouldSkip: 0, missedByQuickRefresh: 0, photosMissed: 0, readForNothing: 0,
    pages: current.albums.reduce((sum, a) => sum + pagesOf(a.album.albumKey), 0),
    pagesSkipped: 0,
  };
  for (const { album } of current.albums) {
    const then = before.get(album.albumKey);
    if (!then || !fullyRead(previous, album.albumKey) || !fullyRead(current, album.albumKey)) continue;
    audit.compared++;
    const a = membersBefore.get(album.albumKey) ?? new Set<string>();
    const b = membersNow.get(album.albumKey) ?? new Set<string>();
    const added = difference(b, a);
    const removed = difference(a, b);
    if (added > 0) audit.photosAdded++;
    else if (removed > 0) audit.onlyPhotosRemoved++;
    const sameCount = album.reportedItemCount !== null && album.reportedItemCount === then.reportedItemCount;
    const timeKnown = album.modifiedAt != null && then.modifiedAt != null;
    if (!timeKnown) audit.noModifiedTime++;
    const sameTime = timeKnown && album.modifiedAt === then.modifiedAt;
    if (added > 0 && sameCount) audit.addedButSameCount++;
    if (added > 0 && sameTime) audit.addedButSameModifiedTime++;
    if (sameCount && sameTime) {
      audit.wouldSkip++;
      audit.pagesSkipped += pagesOf(album.albumKey);
      if (added > 0) {
        audit.missedByQuickRefresh++;
        audit.photosMissed += added;
      }
    } else if (added === 0 && removed === 0) {
      audit.readForNothing++;
    }
  }
  return audit;
}

function libraryAudit(previous: InventorySnapshot, current: InventorySnapshot): RefreshAudit['library'] {
  const before = new Map(previous.items.map((i) => [i.mediaKey, i]));
  const nowKeys = new Set(current.items.map((i) => i.mediaKey));
  const newestKnownMs = previous.items.reduce((newest, i) => Math.max(newest, i.takenAtMs), Number.NEGATIVE_INFINITY);
  // The listing comes newest first: the photos before the first known one are all a quick read would get.
  const newestFirst = [...current.items].sort((x, y) => y.takenAtMs - x.takenAtMs);
  const firstKnown = newestFirst.findIndex((i) => before.has(i.mediaKey));
  const libraryCursor = current.cursors.find((c) => c.phase === 'LIBRARY' && c.scope === '');
  // A finished full read saved at least one library page (an empty library is one empty page).
  if (!libraryCursor) throw new Error('A finished full read has no resume point for the library.');
  const pages = libraryCursor.pagesDone;
  // At this read's own page size: photos read down to the first known one (all, if none was known).
  const photosPerPage = Math.max(1, current.items.length / pages);
  const photosToRead = firstKnown < 0 ? newestFirst.length : firstKnown + 1;
  const added: InventoryItem[] = current.items.filter((i) => !before.has(i.mediaKey));
  const changed = (flag: 'isFavourite' | 'isArchived') =>
    current.items.filter((i) => {
      const then = before.get(i.mediaKey);
      return then !== undefined && then[flag] !== i[flag];
    }).length;
  return {
    now: current.items.length,
    added: added.length,
    removed: [...before.keys()].filter((k) => !nowKeys.has(k)).length,
    addedBeyondKnown: added.filter((i) => i.takenAtMs < newestKnownMs).length,
    pages,
    pagesToFirstKnown: Math.min(pages, Math.ceil(photosToRead / photosPerPage)),
    favouriteChanged: changed('isFavourite'),
    archiveChanged: changed('isArchived'),
  };
}
