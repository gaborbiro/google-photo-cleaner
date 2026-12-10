// The sharpness check (search/clutterSharpness.ts, 2026-12-08): the scan's sharpness of a photo checks the AI model on
// Accidental shots: a sharp photo is no failed shot, a smeared or black one is, on any lead.

import { describe, expect, it } from 'vitest';
import { apart, kindOf, matchAxes, PLAIN_AXIS_SETTINGS, readAxisTuning, STARTING_AXIS_TUNING, tagOutcomes, type AxisCategory, type AxisSettings, type ScoredAxis } from '../../src/app/search/clutterAxes';
import { tuningEdits } from '../../src/app/search/clutterEdits';
import { SHARPNESS_CHECK_OFF, sharpnessCheckLine, sharpnessCheckProblem, sharpnessPart, withSharpness, type SharpnessCheck } from '../../src/app/search/clutterSharpness';
import { matchLibrary, withTrips } from '../../src/app/search/clutterTrips';
import { mk } from './fakes';

const cat = (id: string, axis: 'subject' | 'setting' | 'form', verdict: 'clutter' | 'keep' | 'neutral', description: string, tag?: string): AxisCategory => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: kindOf(verdict), axis, verdict, descriptions: [description], ...(tag ? { tag } : {}) });
const categories = [
  cat('repairs', 'subject', 'clutter', 'a crack in a wall'),
  cat('people', 'subject', 'keep', 'a selfie'),
  cat('streets', 'setting', 'neutral', 'a street'),
  cat('accidental', 'form', 'clutter', 'a blurry photo taken by accident', 'Quality'),
  cat('intended', 'form', 'neutral', 'a sharp, well-lit photo', 'Quality'),
  cat('screenshots', 'form', 'clutter', 'a phone screenshot', 'Screenshots'),
  cat('photos', 'form', 'neutral', 'a photo taken with a camera', 'Screenshots'),
];
const scored: ScoredAxis[] = categories.map((category, i) => ({ category, vectors: [Float32Array.from(categories.map((_, j) => (i === j ? 1 : 0)))] }));
const overlap = apart(categories.length);
/** A photo's scores: 0.2 for every description, except those given (by category id). */
const row = (scores: Record<string, number>) => Float32Array.from(categories.map((c) => scores[c.id] ?? 0.2));
const ON: SharpnessCheck = { forms: ['accidental'], sharpAbove: 300, blurBelow: 10 };
const settings = (check: SharpnessCheck): AxisSettings => ({ ...PLAIN_AXIS_SETTINGS.raw, margins: { accidental: 0.03 }, sharpness: check });
const quality = (sharpness: number) => ({ sharpness, brightness: 120, clippedDark: 0, clippedBright: 0, width: 512, height: 384 });

/** What each photo scores, and how sharp it is. */
const PHOTOS = {
  /** Accidental clearly ahead (0.1), and smeared: an accidental shot either way. */
  smearClear: { scores: { accidental: 0.6, intended: 0.5, streets: 0.6 }, sharpness: 4 },
  /** Accidental clearly ahead, but sharp: a crack in a wall the AI took for an accident. */
  wallSharp: { scores: { repairs: 0.6, accidental: 0.6, intended: 0.5, streets: 0.6 }, sharpness: 900 },
  /** Accidental ahead by a hair (0.01, below its 0.03), and black: missed by the AI alone. */
  blackClose: { scores: { accidental: 0.51, intended: 0.5, streets: 0.6 }, sharpness: 0.5 },
  /** Accidental ahead by a hair, a little soft: neither rule touches it, too close. */
  softClose: { scores: { accidental: 0.51, intended: 0.5, streets: 0.6 }, sharpness: 120 },
  /** Intended ahead, and black: the check never makes a form lead. */
  blackBehind: { scores: { accidental: 0.49, intended: 0.5, streets: 0.6 }, sharpness: 0.5 },
  /** A sharp screenshot: a form the check isn't for. */
  screenshot: { scores: { screenshots: 0.7, photos: 0.4, streets: 0.6 }, sharpness: 5000 },
} as const;
type Name = keyof typeof PHOTOS;
const NAMES = Object.keys(PHOTOS) as Name[];

function library() {
  const rows = new Map(NAMES.map((n) => [mk(n), row(PHOTOS[n].scores)]));
  const photos = new Map(NAMES.map((n, i) => [mk(n), { takenAtMs: new Date(2020, 0, 1 + i, 12).getTime(), takenOffsetMs: null, quality: quality(PHOTOS[n].sharpness) }]));
  return { rows, photos };
}

/** Each photo's verdict in each tag ("Quality Screenshots"), with [check]. */
function verdicts(check: SharpnessCheck): Record<Name, string> {
  const { rows, photos } = library();
  const { matches } = matchLibrary(rows, scored, overlap, settings(check), photos);
  return Object.fromEntries(matches.map((m) => [m.mediaKey, tagOutcomes(m, categories).map((o) => o.verdict).join(' ')])) as Record<Name, string>;
}

describe('the sharpness check on Accidental shots', () => {
  it('off, the AI model alone decides', () => {
    expect(verdicts(SHARPNESS_CHECK_OFF)).toEqual({ smearClear: 'clutter none', wallSharp: 'clutter none', blackClose: 'none none', softClose: 'none none', blackBehind: 'none none', screenshot: 'none clutter' });
  });

  it('on: a sharp photo is no accidental shot, a black or smeared one is on any lead; other forms as they were', () => {
    expect(verdicts(ON)).toEqual({ smearClear: 'clutter none', wallSharp: 'none none', blackClose: 'clutter none', softClose: 'none none', blackBehind: 'none none', screenshot: 'none clutter' });
  });

  it('counts at the limits themselves as named: not sharper than, and at or below', () => {
    const { rows } = library();
    const match = (sharpness: number) => {
      const s = settings(ON);
      const m = matchAxes(mk('p'), rows.get(mk('blackClose'))!, scored, overlap, s);
      return withSharpness([m], categories, s, new Map([[mk('p'), { quality: quality(sharpness) }]]))[0]!.tags[0]!.counts;
    };
    expect([match(10), match(10.01)]).toEqual([true, false]);
    const clear = (sharpness: number) => {
      const s = settings(ON);
      const m = matchAxes(mk('p'), rows.get(mk('smearClear'))!, scored, overlap, s);
      return withSharpness([m], categories, s, new Map([[mk('p'), { quality: quality(sharpness) }]]))[0]!.tags[0]!.counts;
    };
    expect([clear(300), clear(300.01)]).toEqual([true, false]);
  });

  it('on a trip, the trip rule still holds back what it lets count, as for any form', () => {
    const { rows, photos } = library();
    const s: AxisSettings = { ...settings(ON), tripRules: { accidental: 0.05 } };
    const checked = withSharpness([matchAxes(mk('blackClose'), rows.get(mk('blackClose'))!, scored, overlap, s)], categories, s, photos);
    expect(checked[0]!.tags[0]!.counts).toBe(true);
    // Its lead of 0.01 is short of the trip's 0.03 + 0.05.
    const onTrip = withTrips(checked, categories, s, new Map([['blackClose', 'KEEPER_DAY' as const]]));
    expect(tagOutcomes(onTrip[0]!, categories)[0]!.verdict).toBe('none');
  });

  it('needs the quality of every photo when on, and none when off', () => {
    const { rows } = library();
    const undated = new Map(NAMES.map((n) => [mk(n), { takenAtMs: 0, takenOffsetMs: null }]));
    expect(() => matchLibrary(rows, scored, overlap, settings(ON), undated)).toThrow('needs the quality the scan measured');
    expect(matchLibrary(rows, scored, overlap, settings(SHARPNESS_CHECK_OFF), undated).matches).toHaveLength(NAMES.length);
  });

  it('refuses settings it can’t use, and says what it does', () => {
    expect(sharpnessCheckProblem(ON)).toBeNull();
    expect(sharpnessCheckProblem(SHARPNESS_CHECK_OFF)).toBeNull();
    expect(sharpnessCheckProblem({ forms: 'accidental', sharpAbove: 300, blurBelow: 10 })).toBe('the forms the sharpness check is for must be a list of ids');
    expect(sharpnessCheckProblem({ forms: [], sharpAbove: -1, blurBelow: 0 })).toBe('the sharpness above which a form doesn’t count must be 0 or more');
    expect(sharpnessCheckProblem({ forms: [], sharpAbove: 300, blurBelow: 300 })).toBe('the sharpness for any lead must be below the one above which a form doesn’t count');
    expect(sharpnessCheckLine(ON, (id) => (id === 'accidental' ? 'Accidental shots' : id))).toBe('Accidental shots: not sharper than 300, on any lead at 10 or less');
    expect(sharpnessCheckLine(SHARPNESS_CHECK_OFF, (id) => id)).toBe('off');
    expect(sharpnessPart(ON, categories)).toBe(', sharpness: Accidental: not sharper than 300, on any lead at 10 or less');
    expect(sharpnessPart(SHARPNESS_CHECK_OFF, categories)).toBe('');
  });

  it('is read back from saved settings: off when saved before it came, forms no longer in the list dropped', () => {
    const saved = (sharpness: unknown) => JSON.stringify({ ...STARTING_AXIS_TUNING, settings: { ...STARTING_AXIS_TUNING.settings, raw: { ...STARTING_AXIS_TUNING.settings.raw, sharpness } } });
    expect(readAxisTuning(saved(ON), categories).tuning.settings.raw.sharpness).toEqual(ON);
    const { sharpness: _, ...before } = STARTING_AXIS_TUNING.settings.raw;
    expect(readAxisTuning(JSON.stringify({ ...STARTING_AXIS_TUNING, settings: { ...STARTING_AXIS_TUNING.settings, raw: before } }), categories).tuning.settings.raw.sharpness).toEqual(SHARPNESS_CHECK_OFF);
    const read = readAxisTuning(saved({ ...ON, forms: ['accidental', 'repairs', 'blurs'] }), categories);
    expect(read.tuning.settings.raw.sharpness.forms).toEqual(['accidental']);
    expect(read.notes).toContain('Dropped “repairs” from what the raw sharpness check is for: not a form in the list.');
    expect(() => readAxisTuning(saved({ forms: [], sharpAbove: 5, blurBelow: 9 }), categories)).toThrow('sharpness check can\'t be used');
  });

  it('a change of it is named among the differences from what ships', () => {
    // Shipped on for Accidental shots (2026-12-09, labs sh04 and sh05); switched off on the page, the difference is named.
    const was = STARTING_AXIS_TUNING;
    expect(was.settings.raw.sharpness).toEqual(ON);
    const now = { ...was, settings: { ...was.settings, raw: { ...was.settings.raw, sharpness: SHARPNESS_CHECK_OFF } } };
    expect(tuningEdits(was, now, (id) => (id === 'accidental' ? 'Accidental shots' : id)).some((l) => l.includes('sharpness check') && l.includes('Accidental shots: not sharper than 300') && l.includes('off'))).toBe(true);
  });
});
