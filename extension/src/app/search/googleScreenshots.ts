// Google's own screenshots beside the AI's Screenshots tag (2026-12-07), for the developer page's lab: how many of
// Google's the tag finds, why it misses the rest, and what it finds that Google doesn't call a screenshot. Google
// knows a phone screenshot by how it was made; its album covers recent ones only, so what the tag finds outside
// Google's period is counted apart. Counts and photo keys for numbering; the page writes no keys.

import { tagOutcome, type AxisCategory, type AxisMatch } from './clutterAxes';
import type { MediaKey } from '../../shared/ids';

export interface ScannedItem {
  mediaKey: MediaKey;
  takenAtMs: number;
  mediaType: 'PHOTO' | 'VIDEO' | null;
}

export interface ScreenshotComparison {
  /** Photos and videos in Google's screenshot album. */
  google: number;
  /** Of those: screen recordings and other videos, which the AI doesn't look at. */
  googleVideos: number;
  /** Of those: photos the AI hasn't analysed (yet). */
  googleNotAnalysed: number;
  /** Of those: not among the scan's library photos at all. */
  googleNotInLibrary: number;
  /** Google's analysed photos: what the tag is measured on. */
  googleAnalysed: number;
  /** Google's analysed photos the tag offers. */
  found: MediaKey[];
  /** Google's analysed photos the tag doesn't offer, each with what the tag came to ("Not a screenshot, too close"). */
  missed: { mediaKey: MediaKey; reason: string }[];
  /** [missed] by reason, most first. */
  missedReasons: { reason: string; count: number }[];
  /**
   * Where Google's album starts in earnest: the date 95% of its screenshots were taken on or after (a few older ones
   * sit in it too); null when it has none.
   */
  periodStartMs: number | null;
  /** Photos the tag offers that aren't in Google's album, taken from [periodStartMs] on, newest first. */
  tagOnlyInPeriod: MediaKey[];
  /** As [tagOnlyInPeriod], taken before it: Google's album says nothing about those. */
  tagOnlyBefore: number;
  /** Every analysed photo the tag offers. */
  tagOffers: number;
  /** Per year of taking (local time): in Google's album, offered by the tag, both. Oldest first. */
  byYear: { year: number; google: number; tag: number; both: number }[];
}

/** The share of Google's screenshots its period holds ([ScreenshotComparison.periodStartMs]). */
const PERIOD_SHARE = 0.95;

/**
 * Compares Google's screenshot album ([google], media keys) with what [tag] (the Screenshots tag) offers among the
 * analysed photos ([matches]), using the scan's [items] for dates and kinds. A photo counts as offered when the
 * tag's own outcome is clutter, protected or not: protection decides what may be trashed, not what is a screenshot.
 */
export function compareScreenshots(google: ReadonlySet<MediaKey>, matches: readonly AxisMatch[], categories: readonly AxisCategory[], tag: string, items: readonly ScannedItem[]): ScreenshotComparison {
  const itemByKey = new Map(items.map((i) => [i.mediaKey, i]));
  const outcomes = new Map(matches.map((m) => [m.mediaKey, tagOutcome(m, categories, tag)]));
  const offered = (key: MediaKey) => outcomes.get(key)?.verdict === 'clutter';

  let googleVideos = 0;
  let googleNotAnalysed = 0;
  let googleNotInLibrary = 0;
  const found: MediaKey[] = [];
  const missed: { mediaKey: MediaKey; reason: string }[] = [];
  for (const key of google) {
    const item = itemByKey.get(key);
    const outcome = outcomes.get(key);
    if (item === undefined) googleNotInLibrary++;
    else if (item.mediaType === 'VIDEO') googleVideos++;
    else if (outcome === undefined) googleNotAnalysed++;
    else if (outcome.verdict === 'clutter') found.push(key);
    else missed.push({ mediaKey: key, reason: outcome.reason });
  }

  const reasons = new Map<string, number>();
  for (const m of missed) reasons.set(m.reason, (reasons.get(m.reason) ?? 0) + 1);

  const googleDates = [...google].flatMap((k) => { const i = itemByKey.get(k); return i ? [i.takenAtMs] : []; }).sort((a, b) => a - b);
  const periodStartMs = googleDates.length === 0 ? null : googleDates[Math.floor(googleDates.length * (1 - PERIOD_SHARE))]!;

  const tagOnly = matches.filter((m) => offered(m.mediaKey) && !google.has(m.mediaKey)).map((m) => itemByKey.get(m.mediaKey)).flatMap((i) => (i ? [i] : []));
  const inPeriod = tagOnly.filter((i) => periodStartMs !== null && i.takenAtMs >= periodStartMs).sort((a, b) => b.takenAtMs - a.takenAtMs);

  const years = new Map<number, { google: number; tag: number; both: number }>();
  const year = (key: MediaKey) => { const i = itemByKey.get(key); return i ? new Date(i.takenAtMs).getFullYear() : null; };
  const add = (key: MediaKey, field: 'google' | 'tag' | 'both') => {
    const y = year(key);
    if (y === null) return;
    const row = years.get(y) ?? { google: 0, tag: 0, both: 0 };
    row[field]++;
    years.set(y, row);
  };
  for (const key of google) add(key, 'google');
  for (const m of matches) if (offered(m.mediaKey)) add(m.mediaKey, 'tag');
  for (const key of found) add(key, 'both');

  return {
    google: google.size,
    googleVideos,
    googleNotAnalysed,
    googleNotInLibrary,
    googleAnalysed: found.length + missed.length,
    found,
    missed,
    missedReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    periodStartMs,
    tagOnlyInPeriod: inPeriod.map((i) => i.mediaKey),
    tagOnlyBefore: tagOnly.length - inPeriod.length,
    tagOffers: matches.filter((m) => offered(m.mediaKey)).length,
    byYear: [...years].sort(([a], [b]) => a - b).map(([y, row]) => ({ year: y, ...row })),
  };
}

/** "2026-01-31", in this computer's time zone. */
function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The comparison as the lab writes it (google-screenshots.json): numbers only, no keys. */
export function screenshotComparisonSummary(c: ScreenshotComparison): object {
  const pct = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);
  return {
    google: c.google,
    googleVideos: c.googleVideos,
    googleNotAnalysed: c.googleNotAnalysed,
    googleNotInLibrary: c.googleNotInLibrary,
    googleAnalysed: c.googleAnalysed,
    found: c.found.length,
    foundPercent: pct(c.found.length, c.googleAnalysed),
    missed: c.missed.length,
    missedReasons: c.missedReasons,
    periodStart: c.periodStartMs === null ? null : localDay(c.periodStartMs),
    tagOffers: c.tagOffers,
    tagOnlyInPeriod: c.tagOnlyInPeriod.length,
    tagOnlyBefore: c.tagOnlyBefore,
    byYear: c.byYear,
  };
}

/**
 * Google's names for the kinds of its automatic Documents albums (the number at the end of each album's row in
 * `yQelMe`), the same in every language. Read on 2026-12-07; a kind not here is shown by its number.
 */
const DOCUMENT_KIND_NAMES: ReadonlyMap<number, string> = new Map([
  [14, 'Screenshots'], [5, 'Receipts'], [7, 'Identity'], [4, 'Recipes and menus'], [3, 'Notes'],
  [11, 'Event information'], [10, 'Social'], [6, 'Payment methods'], [9, 'Books and magazines'],
]);

export function documentKindName(kind: number): string {
  return DOCUMENT_KIND_NAMES.get(kind) ?? `Kind ${kind}`;
}

export interface OtherDocumentAlbums {
  /** Each of the photos asked about, with the names of the albums that hold it (none: empty). */
  albumsOf: Map<MediaKey, string[]>;
  /** Each album: its photos, and how many of the photos asked about it holds. Most of those first. */
  byAlbum: { album: string; photos: number; ofThese: number }[];
  /** The photos asked about that no album holds. */
  inNone: number;
}

/**
 * Where Google filed [keys] among its Documents albums ([albums]: kind → its photos), for the photos the tag calls
 * screenshots and Google's screenshot album doesn't: Google may have sorted them into another album instead.
 */
export function otherDocumentAlbums(keys: readonly MediaKey[], albums: ReadonlyMap<number, ReadonlySet<MediaKey>>): OtherDocumentAlbums {
  const kinds = [...albums.keys()].sort((a, b) => a - b);
  const albumsOf = new Map(keys.map((key) => [key, kinds.filter((k) => albums.get(k)!.has(key)).map(documentKindName)]));
  const byAlbum = kinds
    .map((k) => ({ album: documentKindName(k), photos: albums.get(k)!.size, ofThese: keys.filter((key) => albums.get(k)!.has(key)).length }))
    .sort((a, b) => b.ofThese - a.ofThese || a.album.localeCompare(b.album));
  return { albumsOf, byAlbum, inNone: [...albumsOf.values()].filter((names) => names.length === 0).length };
}
