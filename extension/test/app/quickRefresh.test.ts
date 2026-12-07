// Quick refreshes (scan/quickRefresh.ts): a read within a week of the last full read reads again only the
// albums Google reports changed, carries the others over, and still protects what is in them. Through the
// real scan, with a pretend Google Photos.

import { describe, expect, it } from 'vitest';
import { canCarryAlbum, FULL_READ_EVERY_MS, refreshBasis } from '../../src/app/scan/quickRefresh';
import type { AlbumStatus, ScanRun } from '../../src/app/scan/model';
import { ScanStats } from '../../src/app/shared/runStats';
import { SourceError } from '../../src/app/scan/source';
import { classifyLatest, eligibleIndexes, fakeAlbum, newStore, NOW, scan, standardAccount } from './fakes';

const DAY = 86_400_000;

/** A first full read of the standard account (albums A = {2,3,4}, B = {4,5}; 1 and 2 favourites), then [change] and a read [later] ms on. */
async function readAgain(change: (photos: ReturnType<typeof standardAccount>) => void, later = DAY) {
  const photos = standardAccount();
  const store = newStore();
  await scan(photos, store);
  change(photos);
  photos.calls.length = 0;
  const stats = new ScanStats();
  const { outcome } = await scan(photos, store, { stats, nowMs: NOW + later });
  return { photos, store, stats: stats.stats, outcome, classification: await classifyLatest(store, NOW + later) };
}

const albumReads = (calls: string[]) => [...new Set(calls.filter((c) => c.startsWith('album:')))];

describe('a quick refresh', () => {
  it('within a week of the full read, reads everything but the contents of albums that did not change, and still protects them', async () => {
    const { photos, store, stats, outcome, classification } = await readAgain(() => {});
    expect(outcome).toEqual({ kind: 'completed' });
    expect(albumReads(photos.calls)).toEqual([]);
    expect(photos.calls).toEqual(expect.arrayContaining(['library', 'favourites', 'archive', 'albums']));
    expect(stats.read).toEqual({ kind: 'quick refresh', fullReadStartedAtMs: NOW, albumsCarried: 2 });
    expect(classification.report.coverage.isComplete).toBe(true);
    expect(classification.report.coverage.isStale).toBe(false);
    expect(eligibleIndexes(classification)).toEqual([0, 6, 7, 8, 9]);
    const run = (await store.latestRun('account-a'))!;
    expect(run).toMatchObject({ status: 'COMPLETED', fullReadStartedAtMs: NOW });
    expect((await store.cursors(run.id)).filter((c) => c.phase === 'ALBUM_MEMBERS').map((c) => [c.scope, c.completed, c.carriedFrom !== undefined])).toEqual([['A', true, true], ['B', true, true]]);
    // Only the new read is kept, with what it carried over.
    expect(await store.previousCompletedRun('account-a', run.id)).toBeNull();
    expect(await store.albumEntries(run.id, 'A')).toHaveLength(3);
  });

  it('reads an album again when its count changed, and protects the photo added to it', async () => {
    const { photos, classification } = await readAgain((p) => {
      p.albums[1] = fakeAlbum('B', [4, 5, 6], { shared: true });
    });
    expect(albumReads(photos.calls)).toEqual(['album:B']);
    expect(eligibleIndexes(classification)).toEqual([0, 7, 8, 9]);
  });

  it('reads an album again when only its modified time changed (a photo swapped for another), and protects the new one', async () => {
    const { photos, classification } = await readAgain((p) => {
      p.albums[0] = fakeAlbum('A', [2, 3, 7], { modifiedAt: 2_000 });
    });
    expect(albumReads(photos.calls)).toEqual(['album:A']);
    expect(eligibleIndexes(classification)).toEqual([0, 6, 8, 9]);
  });

  it('reads a new album, and an album Google sends no modified time for', async () => {
    const { photos, stats } = await readAgain((p) => {
      p.albums[1] = fakeAlbum('B', [4, 5], { shared: true, modifiedAt: null });
      p.albums.push(fakeAlbum('C', [8]));
    });
    expect(albumReads(photos.calls).sort()).toEqual(['album:B', 'album:C']);
    expect(stats.read?.albumsCarried).toBe(1);
  });

  it('reads an album again whose entries did not match its count in the read built on', async () => {
    const photos = standardAccount();
    photos.albums[0] = fakeAlbum('A', [2, 3, 4], { reportedCount: 4 });
    const store = newStore();
    await scan(photos, store);
    photos.calls.length = 0;
    await scan(photos, store, { nowMs: NOW + DAY });
    expect(albumReads(photos.calls)).toEqual(['album:A']);
  });

  it('resumes as a quick refresh after a pause, still carrying unchanged albums over', async () => {
    const photos = standardAccount();
    const store = newStore();
    await scan(photos, store);
    photos.failure = (op) => (op === 'albums' ? new SourceError('SESSION', 'signed out', 401) : null);
    expect((await scan(photos, store, { nowMs: NOW + DAY })).outcome.kind).toBe('paused');
    photos.failure = () => null;
    photos.calls.length = 0;
    const stats = new ScanStats();
    expect((await scan(photos, store, { stats, nowMs: NOW + DAY + 60_000 })).outcome).toEqual({ kind: 'completed' });
    expect(albumReads(photos.calls)).toEqual([]);
    expect(stats.stats.read).toMatchObject({ kind: 'quick refresh', albumsCarried: 2 });
    expect(eligibleIndexes(await classifyLatest(store, NOW + DAY + 60_000))).toEqual([0, 6, 7, 8, 9]);
  });
});

describe('the full read behind quick refreshes', () => {
  it('comes back once the last full read is a week old, through a chain of quick refreshes', async () => {
    const photos = standardAccount();
    const store = newStore();
    await scan(photos, store);
    for (const day of [1, 6]) {
      const stats = new ScanStats();
      await scan(photos, store, { stats, nowMs: NOW + day * DAY });
      expect(stats.stats.read).toMatchObject({ kind: 'quick refresh', fullReadStartedAtMs: NOW });
    }
    photos.calls.length = 0;
    const full = new ScanStats();
    await scan(photos, store, { stats: full, nowMs: NOW + 7 * DAY });
    expect(full.stats.read).toEqual({ kind: 'full read', fullReadStartedAtMs: NOW + 7 * DAY, albumsCarried: 0 });
    expect(albumReads(photos.calls).sort()).toEqual(['album:A', 'album:B']);
  });

  it('finds what a quick refresh missed when Google changed an album without changing its count or time, and says so', async () => {
    // What the weekly full read is for: Google's modified time didn't move although a photo went in.
    const { photos, store, classification } = await readAgain((p) => {
      p.albums[0] = fakeAlbum('A', [2, 3, 7]);
    });
    expect(albumReads(photos.calls)).toEqual([]);
    expect(eligibleIndexes(classification)).toContain(7);
    const full = new ScanStats();
    await scan(photos, store, { stats: full, nowMs: NOW + 7 * DAY });
    expect(eligibleIndexes(await classifyLatest(store, NOW + 7 * DAY))).not.toContain(7);
    expect(full.stats.refreshAudit).toMatchObject({ kind: 'compared', audit: { albums: { missedByQuickRefresh: 1, photosMissed: 1 } } });
  });

  it('is the first read, and any read when the clock moved back', async () => {
    const photos = standardAccount();
    const store = newStore();
    const first = new ScanStats();
    await scan(photos, store, { stats: first });
    expect(first.stats.read?.kind).toBe('full read');
    const back = new ScanStats();
    await scan(photos, store, { stats: back, nowMs: NOW - DAY });
    expect(back.stats.read?.kind).toBe('full read');
  });
});

describe('the rules of a quick refresh', () => {
  const run = (over: Partial<ScanRun> = {}): ScanRun => ({ id: 7, accountFingerprint: 'a', startedAtMs: NOW, finishedAtMs: NOW + 1, status: 'COMPLETED', statusReason: null, ...over });

  it('builds only on a completed read whose full read is less than a week old', () => {
    expect(refreshBasis(null, NOW)).toBeNull();
    expect(refreshBasis(run(), NOW + DAY)).toEqual({ runId: 7, fullReadStartedAtMs: NOW });
    expect(refreshBasis(run({ fullReadStartedAtMs: NOW - 3 * DAY }), NOW + DAY)).toEqual({ runId: 7, fullReadStartedAtMs: NOW - 3 * DAY });
    expect(refreshBasis(run(), NOW + FULL_READ_EVERY_MS)).toBeNull();
    expect(refreshBasis(run({ status: 'PAUSED' }), NOW + DAY)).toBeNull();
    expect(refreshBasis(run(), NOW - 1)).toBeNull();
  });

  it('carries an album over only when it was read completely, matched its count, and its count and modified time are the same', () => {
    const then = (over: Partial<AlbumStatus> = {}, album = {}): AlbumStatus => ({
      album: { ...fakeAlbum('A', [1, 2]).album, ...album }, membersSeen: 2, membersComplete: true, failureReason: null, reread: null, ...over,
    });
    const now = (album = {}) => ({ ...fakeAlbum('A', [1, 2]).album, ...album });
    expect(canCarryAlbum(then(), now())).toBe(true);
    expect(canCarryAlbum(undefined, now())).toBe(false);
    expect(canCarryAlbum(then({ membersComplete: false }), now())).toBe(false);
    expect(canCarryAlbum(then({ failureReason: 'refused' }), now())).toBe(false);
    expect(canCarryAlbum(then({ membersSeen: 1 }), now())).toBe(false);
    expect(canCarryAlbum(then({}, { reportedItemCount: null }), now({ reportedItemCount: null }))).toBe(false);
    expect(canCarryAlbum(then(), now({ reportedItemCount: 3 }))).toBe(false);
    expect(canCarryAlbum(then(), now({ modifiedAt: 2_000 }))).toBe(false);
    expect(canCarryAlbum(then(), now({ modifiedAt: null }))).toBe(false);
    expect(canCarryAlbum(then({}, { modifiedAt: undefined }), now())).toBe(false);
  });
});
