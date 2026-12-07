// The quick-refresh check (scan/refreshAudit.ts): when a full library read finishes, what a quick refresh would
// have skipped and missed, compared with the read before. It runs through the real scan. A full read comes once
// the last one is a week old (quick refreshes in between aren't checked), so the second read here is a week on.

import { describe, expect, it } from 'vitest';
import { FULL_READ_EVERY_MS } from '../../src/app/scan/quickRefresh';
import { ScanStats } from '../../src/app/shared/runStats';
import { fakeAlbum, fakeItem, FakePhotos, newStore, NOW, scan } from './fakes';

/** When the next full read comes. */
const WEEK = FULL_READ_EVERY_MS;

/** 10 photos, newest first; albums A = {2,3,4}, B = {4,5}, D = {8}. */
function account(): FakePhotos {
  return new FakePhotos(
    Array.from({ length: 10 }, (_, i) => fakeItem(i)),
    [fakeAlbum('A', [2, 3, 4]), fakeAlbum('B', [4, 5]), fakeAlbum('D', [8])],
  );
}

async function twoReads(change: (photos: FakePhotos) => void) {
  const photos = account();
  const store = newStore();
  const first = new ScanStats();
  await scan(photos, store, { stats: first });
  change(photos);
  const second = new ScanStats();
  const { outcome } = await scan(photos, store, { stats: second, nowMs: NOW + WEEK });
  return { first: first.stats.refreshAudit, second: second.stats.refreshAudit, outcome, store };
}

describe('the quick-refresh check', () => {
  it('has nothing to compare the first full read with', async () => {
    const { first } = await twoReads(() => {});
    expect(first).toEqual({ kind: 'no earlier read' });
  });

  it('counts the albums a quick refresh would skip, and those it would miss though photos were added', async () => {
    const { second, outcome, store } = await twoReads((photos) => {
      // A: a photo swapped for another, so its count and (here) modified time stay the same: missed.
      photos.albums[0] = fakeAlbum('A', [2, 4, 6]);
      // B: nothing in it changed, but its modified time did: read again for nothing.
      photos.albums[1] = fakeAlbum('B', [4, 5], { modifiedAt: 2_000 });
      // D: a photo added and the count went up: read again, as it must be.
      photos.albums[2] = fakeAlbum('D', [8, 9]);
      photos.albums.push(fakeAlbum('C', [7]));
      // One new photo newer than all, one taken long ago (as a scanned print would be).
      photos.library = [{ ...fakeItem(10), takenAtMs: 20_000_000 }, ...photos.library, fakeItem(11)];
      photos.library[4] = { ...photos.library[4], isFavourite: true };
      photos.favourites = [photos.library[4]];
    });
    expect(outcome).toEqual({ kind: 'completed' });
    expect(second).toEqual({
      kind: 'compared',
      audit: {
        sincePreviousMs: WEEK,
        albums: {
          now: 4, added: 1, removed: 0, compared: 3, photosAdded: 2, onlyPhotosRemoved: 0, noModifiedTime: 0,
          addedButSameCount: 1, addedButSameModifiedTime: 2, wouldSkip: 1, missedByQuickRefresh: 1, photosMissed: 1, readForNothing: 1,
          pages: 5, pagesSkipped: 2,
        },
        library: { now: 12, added: 2, removed: 0, addedBeyondKnown: 1, pages: 4, pagesToFirstKnown: 1, favouriteChanged: 1, archiveChanged: 0 },
        favourites: { added: 1, removed: 0 },
        archive: { added: 0, removed: 0 },
      },
    });
    // It changes nothing: the read before is still dropped once the new one is complete.
    expect((await store.previousCompletedRun('account-a', (await store.latestRun('account-a'))!.id))).toBeNull();
  });

  it('never skips an album without a modified time in both reads', async () => {
    const photos = new FakePhotos(Array.from({ length: 4 }, (_, i) => fakeItem(i)), [fakeAlbum('A', [1, 2], { modifiedAt: null })]);
    const store = newStore();
    await scan(photos, store);
    const stats = new ScanStats();
    await scan(photos, store, { stats, nowMs: NOW + WEEK });
    expect(stats.stats.refreshAudit).toMatchObject({ kind: 'compared', audit: { albums: { compared: 1, noModifiedTime: 1, wouldSkip: 0, readForNothing: 1, missedByQuickRefresh: 0 } } });
  });

  it('a removed album and photos only taken out of one are no danger', async () => {
    const { second } = await twoReads((photos) => {
      photos.albums = [fakeAlbum('A', [2, 3], { modifiedAt: 1_000 }), photos.albums[2]];
      photos.library = photos.library.filter((i) => i.mediaKey !== 'lib-9');
    });
    expect(second).toMatchObject({
      kind: 'compared',
      audit: {
        albums: { now: 2, removed: 1, compared: 2, photosAdded: 0, onlyPhotosRemoved: 1, wouldSkip: 1, missedByQuickRefresh: 0 },
        library: { added: 0, removed: 1, addedBeyondKnown: 0 },
      },
    });
  });

  it('a failed check keeps its reason without addresses or IDs, since Copy diagnostics shows it', async () => {
    const photos = account();
    const store = newStore();
    await scan(photos, store);
    // Only the check's reading of the earlier read fails; the scan reads the rest as usual.
    const earlier = (await store.latestRun('account-a'))!.id;
    const snapshot = store.snapshot.bind(store);
    store.snapshot = async (runId) => {
      if (runId === earlier) throw new Error('Could not read https://photos.google.com/photo/AF1QipMadeUpPhotoKey0123456789 for someone@example.com');
      return snapshot(runId);
    };
    const stats = new ScanStats();
    const { outcome } = await scan(photos, store, { stats, nowMs: NOW + WEEK });
    expect(outcome).toEqual({ kind: 'completed' });
    expect(stats.stats.refreshAudit).toEqual({ kind: 'failed', reason: 'Could not read … for …' });
  });
});
