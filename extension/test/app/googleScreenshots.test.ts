import { describe, expect, it } from 'vitest';
import { apart, kindOf, matchAxes, PLAIN_AXIS_SETTINGS, type AxisCategory, type ScoredAxis } from '../../src/app/search/clutterAxes';
import { compareScreenshots, otherDocumentAlbums, screenshotComparisonSummary, type ScannedItem } from '../../src/app/search/googleScreenshots';
import { mk } from './fakes';
import type { MediaKey } from '../../src/shared/ids';

const v = (...xs: number[]) => Float32Array.from(xs);
const cat = (id: string, axis: 'subject' | 'setting' | 'form', verdict: 'clutter' | 'keep' | 'neutral', label: string): AxisCategory => ({ id, label, kind: kindOf(verdict), axis, verdict, descriptions: [label] });
// People (keep) | Shops (neutral) | the Screenshots tag: Screenshots (clutter) against Not a screenshot (neutral).
const list: AxisCategory[] = [
  cat('people', 'subject', 'keep', 'People'),
  cat('shops', 'setting', 'neutral', 'Shops'),
  { ...cat('screenshots', 'form', 'clutter', 'Screenshots'), tag: 'Screenshots' },
  { ...cat('photos', 'form', 'neutral', 'Not a screenshot'), tag: 'Screenshots' },
];
const scored: ScoredAxis[] = list.map((category, i) => ({ category, vectors: [v(...list.map((_, j) => (i === j ? 1 : 0)))] }));
const match = (key: string, row: Float32Array) => matchAxes(mk(key), row, scored, apart(scored.length), PLAIN_AXIS_SETTINGS.raw);
/** A photo the tag offers, and one it holds back (Not a screenshot ahead). */
const shot = (key: string) => match(key, v(0.3, 0.3, 0.8, 0.5));
const notShot = (key: string) => match(key, v(0.3, 0.3, 0.5, 0.8));
const item = (key: string, year: number, mediaType: ScannedItem['mediaType'] = 'PHOTO', month = 5): ScannedItem => ({ mediaKey: mk(key), takenAtMs: new Date(year, month, 1, 12).getTime(), mediaType });

describe("Google's screenshots beside the Screenshots tag", () => {
  it('counts what the tag finds of Google’s, why it misses the rest, and what only the tag offers', () => {
    const items = [
      item('g1', 2026), item('g2', 2026), item('g3', 2026, 'PHOTO', 2), item('rec', 2026, 'VIDEO'), item('new', 2026),
      item('t1', 2026, 'PHOTO', 8), item('t2', 2026, 'PHOTO', 3), item('old', 2019), item('plain', 2026),
    ];
    for (let i = 0; i < 20; i++) items.push(item(`g-more-${i}`, 2026));
    const google = new Set(['g1', 'g2', 'g3', 'rec', 'new', 'gone', ...Array.from({ length: 20 }, (_, i) => `g-more-${i}`)].map(mk));
    const matches = [shot('g1'), shot('g2'), notShot('g3'), shot('t1'), shot('t2'), shot('old'), notShot('plain'), ...Array.from({ length: 20 }, (_, i) => shot(`g-more-${i}`))];
    const c = compareScreenshots(google, matches, list, 'Screenshots', items);

    expect(c).toMatchObject({ google: 26, googleVideos: 1, googleNotAnalysed: 1, googleNotInLibrary: 1, googleAnalysed: 23, tagOffers: 25 });
    expect(c.found).toHaveLength(22);
    expect(c.missed).toEqual([{ mediaKey: 'g3', reason: 'Not a screenshot' }]);
    expect(c.missedReasons).toEqual([{ reason: 'Not a screenshot', count: 1 }]);
    // Google's period starts where 95% of its screenshots are on or after: its one March screenshot of 25 sits before
    // it, as do the tag's March and 2019 ones.
    expect(c.periodStartMs).toBe(new Date(2026, 5, 1, 12).getTime());
    expect(c.tagOnlyInPeriod).toEqual(['t1']);
    expect(c.tagOnlyBefore).toBe(2);
    expect(c.byYear).toEqual([{ year: 2019, google: 0, tag: 1, both: 0 }, { year: 2026, google: 25, tag: 24, both: 22 }]);
  });

  it('counts a protected photo the tag offers: protection decides what may be trashed, not what is a screenshot', () => {
    // Nothing about protection reaches the comparison: every analysed photo the tag offers counts.
    const c = compareScreenshots(new Set([mk('a')]), [shot('a')], list, 'Screenshots', [item('a', 2026)]);
    expect(c.found).toEqual(['a']);
  });

  it('with no screenshots from Google, everything the tag offers is its own and Google’s period is unknown', () => {
    const c = compareScreenshots(new Set(), [shot('a')], list, 'Screenshots', [item('a', 2026)]);
    expect(c).toMatchObject({ google: 0, googleAnalysed: 0, periodStartMs: null, tagOnlyInPeriod: [], tagOnlyBefore: 1 });
    expect(screenshotComparisonSummary(c)).toMatchObject({ foundPercent: null, periodStart: null });
  });

  it('writes numbers only, never a photo key', () => {
    const c = compareScreenshots(new Set([mk('AF1QipKEY1')]), [shot('AF1QipKEY1'), shot('AF1QipKEY2')], list, 'Screenshots', [item('AF1QipKEY1', 2026), item('AF1QipKEY2', 2026, 'PHOTO', 9)]);
    const written = JSON.stringify(screenshotComparisonSummary(c));
    expect(written).not.toContain('AF1Qip');
    expect(screenshotComparisonSummary(c)).toMatchObject({ found: 1, foundPercent: 100, tagOnlyInPeriod: 1, periodStart: '2026-06-01' });
  });
});

describe("the tag's screenshots in Google's other Documents albums", () => {
  it('names the albums holding each photo, counts them per album, and those in none', () => {
    const albums = new Map<number, Set<MediaKey>>([
      [4, new Set(['menu1', 'menu2', 'both', 'elsewhere'].map(mk))],
      [11, new Set(['both'].map(mk))],
      [99, new Set(['x'].map(mk))],
    ]);
    const filed = otherDocumentAlbums([mk('menu1'), mk('menu2'), mk('both'), mk('none')], albums);
    expect(filed.albumsOf).toEqual(new Map([['menu1', ['Recipes and menus']], ['menu2', ['Recipes and menus']], ['both', ['Recipes and menus', 'Event information']], ['none', []]]));
    expect(filed.byAlbum).toEqual([
      { album: 'Recipes and menus', photos: 4, ofThese: 3 },
      { album: 'Event information', photos: 1, ofThese: 1 },
      // A kind Google added since: by its number.
      { album: 'Kind 99', photos: 1, ofThese: 0 },
    ]);
    expect(filed.inNone).toBe(1);
  });

  it('with no albums, every photo is in none', () => {
    expect(otherDocumentAlbums([mk('a'), mk('b')], new Map())).toEqual({ albumsOf: new Map([['a', []], ['b', []]]), byAlbum: [], inNone: 2 });
  });
});
