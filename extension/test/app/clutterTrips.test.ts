// Trips in clutter matching (search/clutterTrips.ts): found from the matches and the photos' dates, then
// holding back clutter categories on trip days, never adding any.

import { describe, expect, it } from 'vitest';
import { apart, axisOutcome, tagOutcomes, kindOf, matchAxes, PLAIN_AXIS_SETTINGS, type AxisCategory, type AxisSettings, type ScoredAxis } from '../../src/app/search/clutterAxes';
import { matchLibrary, tripPhotosOf, tripRuleRows, withTripRule, withTrips, type Dated } from '../../src/app/search/clutterTrips';
import { STARTING_TRIP_SETTINGS } from '../../src/app/search/trips';
import { mk } from './fakes';
import type { MediaKey } from '../../src/shared/ids';

const cat = (id: string, axis: 'subject' | 'setting' | 'form', verdict: 'clutter' | 'keep' | 'neutral', description: string): AxisCategory => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: kindOf(verdict), axis, verdict, descriptions: [description] });
const categories = [
  cat('products', 'subject', 'clutter', 'a product on a shelf'),
  cat('homeitems', 'subject', 'clutter', 'furniture in a room'),
  cat('receipts', 'subject', 'clutter', 'a receipt'),
  cat('views', 'subject', 'keep', 'a landscape'),
  cat('food', 'subject', 'neutral', 'a meal on a plate'),
  cat('streets', 'setting', 'neutral', 'a street'),
  cat('heritage', 'setting', 'keep', 'a museum room'),
  cat('transport', 'setting', 'neutral', 'an airport terminal'),
  cat('accidental', 'form', 'clutter', 'a dark photo with nothing visible'),
  cat('intended', 'form', 'neutral', 'a photo taken on purpose'),
];
const scored: ScoredAxis[] = categories.map((category, i) => ({ category, vectors: [Float32Array.from(categories.map((_, j) => (i === j ? 1 : 0)))] }));
const overlap = apart(categories.length);
/** A photo's scores: 0.2 for every description, except those given (by category id). */
const row = (scores: Record<string, number>) => Float32Array.from(categories.map((c) => scores[c.id] ?? 0.2));

const DAY = 24 * 3_600_000;
const settings: AxisSettings = {
  ...PLAIN_AXIS_SETTINGS.raw,
  trips: { ...STARTING_TRIP_SETTINGS, on: true },
  tripRules: { products: 0.05, homeitems: 'keep', accidental: 'keep' },
};

/** What each kind of photo scores. */
const KINDS = {
  /** A view in a museum: suggests being away. */
  away: { views: 0.7, heritage: 0.7, intended: 0.6 },
  /** A meal in a street: neither. */
  plain: { food: 0.7, streets: 0.7, intended: 0.6 },
  /** A product clearly first: a lead of 0.5, more than the trip's extra 0.05. */
  productClear: { products: 0.7, streets: 0.7, intended: 0.6 },
  /** A product just ahead of a meal: a lead of 0.04, enough at home (0.02), not on a trip (0.07). */
  productClose: { products: 0.62, food: 0.58, streets: 0.7, intended: 0.6 },
  homeitem: { homeitems: 0.7, streets: 0.7, intended: 0.6 },
  receipt: { receipts: 0.7, streets: 0.7, intended: 0.6 },
  dark: { food: 0.7, streets: 0.7, accidental: 0.7, intended: 0.3 },
  airport: { food: 0.7, transport: 0.7, intended: 0.6 },
} as const;

/** A library of 60 days of plain photos; on day 30 (a trip) and day 10 (at home) one photo of each kind to test, and on day 30 three away. */
function library() {
  const rows = new Map<MediaKey, Float32Array>();
  const photos = new Map<MediaKey, Dated>();
  const add = (key: string, day: number, kind: keyof typeof KINDS) => {
    rows.set(mk(key), row(KINDS[kind]));
    photos.set(mk(key), { takenAtMs: Date.UTC(2020, 0, 1, 12) + day * DAY + rows.size * 60_000, takenOffsetMs: 0 });
  };
  for (let day = 0; day < 60; day++) for (let i = 0; i < 4; i++) add(`plain-${day}-${i}`, day, 'plain');
  for (let i = 0; i < 3; i++) add(`away-${i}`, 30, 'away');
  for (const kind of ['productClear', 'productClose', 'homeitem', 'receipt', 'dark'] as const) {
    add(`trip-${kind}`, 30, kind);
    add(`home-${kind}`, 10, kind);
  }
  return { rows, photos };
}

const verdicts = (s: AxisSettings) => {
  const { rows, photos } = library();
  const { matches, trips } = matchLibrary(rows, scored, overlap, s, photos);
  const of = (key: string) => {
    const m = matches.find((x) => x.mediaKey === key)!;
    return [axisOutcome(m, categories, []).verdict, ...tagOutcomes(m, categories).map((o) => o.verdict)].join(' ');
  };
  return { of, trips };
};

describe('trips in clutter matching', () => {
  it('on a trip, holds back the categories with a rule: kept, or with too small a lead; leaves the rest', () => {
    const { of, trips } = verdicts(settings);
    expect(trips.trips).toHaveLength(1);
    expect(trips.byPhoto.get('trip-receipt')).toBe('KEEPER_DAY');
    expect(of('trip-productClear')).toBe('clutter none');
    expect(of('trip-productClose')).toBe('none none');
    expect(of('trip-homeitem')).toBe('none none');
    expect(of('trip-receipt')).toBe('clutter none');
    expect(of('trip-dark')).toBe('none none');
    // The same photos at home: all clutter.
    for (const kind of ['productClear', 'productClose', 'homeitem', 'receipt']) expect(of(`home-${kind}`), kind).toBe('clutter none');
    expect(of('home-dark')).toBe('none clutter');
  });

  it('changes nothing with trips off, whatever the rules', () => {
    const off = verdicts({ ...settings, trips: STARTING_TRIP_SETTINGS });
    expect(off.trips.trips).toEqual([]);
    for (const kind of ['productClear', 'productClose', 'homeitem', 'receipt']) expect(off.of(`trip-${kind}`), kind).toBe('clutter none');
    expect(off.of('trip-dark')).toBe('none clutter');
  });

  it('never makes clutter of anything: a rule only takes a say away', () => {
    const { rows } = library();
    const plain = [...rows].map(([key, r]) => matchAxes(mk(key), r, scored, overlap, settings));
    const everyone = new Map(plain.map((m) => [m.mediaKey, 'TIME_ZONE' as const]));
    const held = withTrips(plain, categories, { ...settings, tripRules: { products: 'keep', homeitems: 0, receipts: 1, accidental: 0.3, views: 'keep', streets: 'keep' } }, everyone);
    held.forEach((m, i) => {
      for (const side of ['subject', 'setting'] as const) if (!plain[i]![side].counts) expect(m[side].counts).toBe(false);
      if (axisOutcome(m, categories, []).verdict === 'clutter') expect(axisOutcome(plain[i]!, categories, []).verdict).toBe('clutter');
    });
    // Keep and neutral categories are never held back, whatever their rule.
    expect(held.find((m) => m.mediaKey === 'away-0')!.subject.counts).toBe(true);
  });

  it('reads each photo for trips: away, travelling, and whether its date says where the user was', () => {
    const keys = ['away', 'plain', 'dark', 'airport'] as const;
    const matches = keys.map((k) => matchAxes(mk(k), row(KINDS[k]), scored, overlap, settings));
    const photos = new Map(keys.map((k) => [mk(k), { takenAtMs: 0, takenOffsetMs: 3_600_000 }]));
    expect(tripPhotosOf(matches, categories, photos).map(({ mediaKey, counted, away, travelling }) => ({ mediaKey, counted, away, travelling }))).toEqual([
      { mediaKey: 'away', counted: true, away: true, travelling: false },
      { mediaKey: 'plain', counted: true, away: false, travelling: false },
      { mediaKey: 'dark', counted: false, away: false, travelling: false },
      { mediaKey: 'airport', counted: true, away: false, travelling: true },
    ]);
    expect(() => tripPhotosOf(matches, categories, new Map())).toThrow('missing from the library');
  });

  it('lists each clutter category with its rule for the Settings card, and changes one at a time', () => {
    expect(tripRuleRows(categories, settings.tripRules)).toEqual([
      { id: 'products', label: 'Products', choice: 'lead', lead: 0.05 },
      { id: 'homeitems', label: 'Homeitems', choice: 'keep', lead: null },
      { id: 'receipts', label: 'Receipts', choice: 'unchanged', lead: null },
      { id: 'accidental', label: 'Accidental', choice: 'keep', lead: null },
    ]);
    const rules = settings.tripRules;
    expect(withTripRule(rules, 'products', 'unchanged', 0.02)).toEqual({ homeitems: 'keep', accidental: 'keep' });
    expect(withTripRule(rules, 'receipts', 'lead', 0.02)).toEqual({ ...rules, receipts: 0.02 });
    expect(withTripRule(rules, 'products', 'lead', 0.02, 0.1)).toEqual({ ...rules, products: 0.1 });
    expect(withTripRule(rules, 'products', 'keep', 0.02)).toEqual({ ...rules, products: 'keep' });
    expect(withTripRule(withTripRule(rules, 'products', 'keep', 0.02), 'products', 'lead', 0.02)).toEqual({ ...rules, products: 0.02 });
  });
});
