import { describe, expect, it } from 'vitest';
import { leadText, type ClutterPhoto } from '../../src/app/search/clutter';
import {
  AXIS_LIST,
  PLAIN_AXIS_SETTINGS,
  STARTING_AXIS_SETTINGS,
  STARTING_AXIS_TUNING,
  STARTING_TRIP_RULES,
  apart,
  descriptionOverlap,
  readAxisTuning,
  removedPart,
  removedWords,
  reviewText,
  type Overlap,
  axisBreakdown,
  axisComparison,
  categoryParts,
  axisBuffButton,
  axisBuffsFor,
  axisCaption,
  axisEffects,
  axisGroups,
  axisDescriptionCount,
  axisListSummary,
  axisOutcome,
  axisSections,
  axisStayRaise,
  axisSummary,
  clutterIn,
  countAxes,
  countKey,
  tagOutcome,
  tagOutcomes,
  tagsOf,
  DEFAULT_TAG,
  groupPairs,
  kindOf,
  matchAxes,
  offeringCategories,
  pairRows,
  withAxisBuff,
  type AxisCategory,
  type AxisSettings,
  type PairException,
  type ScoredAxis,
} from '../../src/app/search/clutterAxes';
import { STARTING_TRIP_SETTINGS } from '../../src/app/search/trips';
import { FACE_VOTE_OFF, faceVoteProblem } from '../../src/app/search/clutterFaces';
import { SHARPNESS_CHECK_OFF } from '../../src/app/search/clutterSharpness';
import { addAxisCategory, draftOf, draftProblems, exceptionChanges, exceptionProblems, listChanges, listOf, draftTags, draftSections, isShipped, readAxisList, saveAxisList, setAxis, setTag, setVerdict, verdictChoices, verdictsFor } from '../../src/app/search/clutterEdits';
import { mk } from './fakes';

const v = (...xs: number[]) => Float32Array.from(xs);
/** No overlap between any of [scored]'s descriptions: pooling as if each stood apart. */
const free = (scored: ScoredAxis[]): Overlap => apart(scored.reduce((n, c) => n + c.vectors.length, 0));
const cat = (id: string, axis: 'subject' | 'setting' | 'form', verdict: 'clutter' | 'keep' | 'neutral', descriptions: string[]): AxisCategory => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: kindOf(verdict), axis, verdict, descriptions });
// Subjects: products (clutter), people (keep), repairs (clutter), food (neutral, last). Settings: shops (neutral), museums (keep), carparks (clutter).
const products = cat('products', 'subject', 'clutter', ['a product on a shelf']);
const people = cat('people', 'subject', 'keep', ['a selfie']);
const repairs = cat('repairs', 'subject', 'clutter', ['a broken item']);
const shops = cat('shops', 'setting', 'neutral', ['a supermarket aisle']);
const museums = cat('museums', 'setting', 'keep', ['a museum room']);
const carparks = cat('carparks', 'setting', 'clutter', ['a car park']);
const food = cat('food', 'subject', 'neutral', ['a meal on a plate']);
const categories = [products, people, repairs, shops, museums, carparks, food];
// One direction per description, in the order of the categories.
const scored: ScoredAxis[] = categories.map((category, i) => ({ category, vectors: [v(...categories.map((_, j) => (i === j ? 1 : 0)))] }));
const settings: AxisSettings = PLAIN_AXIS_SETTINGS.raw;
const trashable: ClutterPhoto = { eligible: true, approved: false };
const outcome = (row: Float32Array, exceptions: PairException[] = [], s = settings) => axisOutcome(matchAxes(mk('p'), row, scored, free(scored), s), categories, exceptions);

describe('clutter by subject and setting', () => {
  it('picks the best subject and the best setting, each against its own axis only', () => {
    // A selfie in a supermarket: the shop scores higher than the selfie, but they don't compete.
    const m = matchAxes(mk('selfie'), v(0.6, 0.63, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), settings);
    expect(m.subject).toMatchObject({ best: 1, score: expect.closeTo(0.63, 5), lead: expect.closeTo(0.03, 5), counts: true });
    expect(m.setting).toMatchObject({ best: 3, score: expect.closeTo(0.7, 5), lead: expect.closeTo(0.3, 5), counts: true });
    // A close call on one axis: no say.
    expect(matchAxes(mk('p'), v(0.6, 0.59, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), settings).subject.counts).toBe(false);
    // A category's own minimum lead, and an axis's minimum score.
    expect(matchAxes(mk('p'), v(0.6, 0.63, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), { ...settings, margins: { people: 0.05 } }).subject.counts).toBe(false);
    expect(matchAxes(mk('p'), v(0.6, 0.63, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), { ...settings, setting: { minScore: 0.8, margin: 0.02 } }).setting.counts).toBe(false);
  });

  it('decides by the pair: a keeper near the top keeps, clutter must be clearly ahead of all that is not clutter', () => {
    // Selfie in a shop: People keeps.
    expect(outcome(v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0))).toEqual({ verdict: 'keep', category: 1, reason: 'People keeps' });
    // A product on a shelf in a shop: Products is clutter.
    expect(outcome(v(0.7, 0.4, 0.3, 0.7, 0.4, 0.3, 0))).toEqual({ verdict: 'clutter', category: 0, reason: 'Products is clutter' });
    // A broken chair in a museum: the museum keeps it.
    expect(outcome(v(0.3, 0.4, 0.7, 0.4, 0.7, 0.3, 0))).toEqual({ verdict: 'keep', category: 4, reason: 'Museums keeps' });
    // A selfie in a car park: keep wins over clutter.
    expect(outcome(v(0.3, 0.7, 0.4, 0.3, 0.4, 0.7, 0)).verdict).toBe('keep');
    // The party (2026-11-20): Food 0.686 just ahead of People 0.684, in a "car park" that counts. People is
    // within the minimum lead of the top, so it is heard, and keep wins.
    expect(outcome(v(0.3, 0.684, 0.3, 0.3, 0.4, 0.641, 0.686))).toEqual({ verdict: 'keep', category: 1, reason: 'People keeps (close to the top)' });
    // A keeper further behind than the minimum lead isn't heard: Products 0.6, People 0.55.
    expect(outcome(v(0.6, 0.55, 0.3, 0.7, 0.4, 0.3, 0))).toEqual({ verdict: 'clutter', category: 0, reason: 'Products is clutter' });
    // Two kinds of clutter close together don't make each other too close: Products 0.6, Repairs 0.59.
    expect(outcome(v(0.6, 0.3, 0.59, 0.7, 0.4, 0.3, 0))).toEqual({ verdict: 'clutter', category: 0, reason: 'Products is clutter' });
    // Clutter too close to something that isn't clutter (Food 0.6 just behind), in a car park: the setting decides.
    expect(outcome(v(0.59, 0.3, 0.3, 0.3, 0.4, 0.7, 0.6))).toEqual({ verdict: 'clutter', category: 5, reason: 'Carparks is clutter' });
    // The same in a shop (neutral): neither.
    expect(outcome(v(0.59, 0.3, 0.3, 0.7, 0.4, 0.3, 0.6))).toEqual({ verdict: 'none', category: null, reason: 'nothing that counts says clutter' });
  });

  it('leaves out a category that needs a face when the photo has none, and only then (2026-11-29)', () => {
    // People needs a face. Hands round a cake: People 0.65 leads Food 0.6, in a shop.
    const faced = [products, { ...people, needsFace: true as const }, repairs, shops, museums, carparks, food];
    const fs: ScoredAxis[] = faced.map((category, i) => ({ category, vectors: [v(...faced.map((_, j) => (i === j ? 1 : 0)))] }));
    const cake = v(0.3, 0.65, 0.3, 0.7, 0.4, 0.3, 0.6);
    const at = (f: boolean | null) => axisOutcome(matchAxes(mk('p'), cake, fs, free(fs), settings, f), faced, []);
    // A face, or not looked at yet: People keeps, as always.
    expect(at(true)).toEqual({ verdict: 'keep', category: 1, reason: 'People keeps' });
    expect(at(null)).toEqual({ verdict: 'keep', category: 1, reason: 'People keeps' });
    // No face: People is out, as if not in the list, and Food leads (neutral): nothing offers it.
    const none = matchAxes(mk('p'), cake, fs, free(fs), settings, false);
    expect(none.faced).toBe(false);
    expect(none.subject.best).toBe(6);
    expect(at(false).verdict).toBe('none');
    // Out of the pools too: Products 0.62 against Food 0.6 alone, not People's 0.65, so it counts.
    expect(axisOutcome(matchAxes(mk('p'), v(0.66, 0.65, 0.3, 0.7, 0.4, 0.3, 0.6), fs, free(fs), settings, false), faced, []).verdict).toBe('clutter');
    // The hover card says what was left out; with faces given, it works out whether one counts with the face vote's checks.
    const card = axisBreakdown(cake, fs, free(fs), settings, [], 3, []);
    expect(card.sides[0]!.detail).toMatch(/· without a face \(no face found\), People left out$/);
    // Too small a face: the card says so.
    const small = axisBreakdown(cake, fs, free(fs), settings, [], 3, [{ x: 0.4, y: 0.2, w: 0.07, h: 0.1, score: 0.95, cut: 0, marks: [0.42, 0.24, 0.46, 0.24, 0.44, 0.27, 0.425, 0.29, 0.455, 0.29] }]);
    expect(small.sides[0]!.detail).toMatch(/without a face \(a face that doesn’t count: 0\.7% of the photo, 0\.95 sure, .*smaller than 1%\), People left out$/);
    expect(card.sides[0]!.rows.map((r) => r.label)).not.toContain('People');
    expect(axisBreakdown(cake, fs, free(fs), settings, [], 3, null).sides[0]!.detail).not.toMatch(/without a face/);
    // A category that doesn't need one is never left out.
    expect(axisOutcome(matchAxes(mk('p'), cake, scored, free(scored), settings, false), categories, []).verdict).toBe('keep');
  });

  it('lets an exception for the exact pair decide, when both count', () => {
    const exceptions: PairException[] = [{ subject: 'repairs', setting: 'museums', verdict: 'clutter' }, { subject: 'products', setting: 'shops', verdict: 'keep' }];
    expect(outcome(v(0.3, 0.4, 0.7, 0.4, 0.7, 0.3, 0), exceptions)).toEqual({ verdict: 'clutter', category: 2, reason: 'Exception: Repairs in Museums' });
    expect(outcome(v(0.7, 0.4, 0.3, 0.7, 0.4, 0.3, 0), exceptions)).toEqual({ verdict: 'keep', category: 0, reason: 'Exception: Products in Shops' });
    // Not when the setting is too close (Museums 0.7, Shops 0.69): the rule as usual, and Museums, first
    // on its side, is heard and keeps.
    expect(outcome(v(0.3, 0.4, 0.7, 0.69, 0.7, 0.3, 0), exceptions)).toEqual({ verdict: 'keep', category: 4, reason: 'Museums keeps' });
  });

  it('counts each photo once, for the category that decided it, and what just missed', () => {
    const rows: [string, Float32Array, ClutterPhoto | undefined][] = [
      ['product', v(0.7, 0.4, 0.3, 0.7, 0.4, 0.3, 0), trashable],
      ['selfie', v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0), trashable],
      ['chair in a museum', v(0.3, 0.4, 0.7, 0.4, 0.7, 0.3, 0), trashable],
      // Products only just ahead of Food (neutral), in a shop: a close call that would be clutter if it counted.
      ['close', v(0.61, 0.3, 0.3, 0.7, 0.4, 0.3, 0.6), trashable],
      ['protected product', v(0.7, 0.4, 0.3, 0.7, 0.4, 0.3, 0), { eligible: false, approved: false }],
    ];
    const matches = rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), settings));
    const photos = new Map(rows.filter(([, , p]) => p).map(([k, , p]) => [k, p!]));
    const counts = countAxes(matches, categories, [], photos, settings);
    const productsCount = counts.clutter.find((c) => c.category.id === 'products')!;
    expect(productsCount.trashable.map((p) => p.mediaKey)).toEqual(['product']);
    expect(productsCount.protectedOrUnknown).toBe(1);
    expect(productsCount.closeCalls).toBe(1);
    expect(productsCount.justMissed.map((p) => p.mediaKey)).toEqual(['close']);
    expect(counts.keepers.find((c) => c.category.id === 'people')!.trashable.map((p) => p.mediaKey)).toEqual(['selfie']);
    expect(counts.keepers.find((c) => c.category.id === 'museums')!.trashable.map((p) => p.mediaKey)).toEqual(['chair in a museum']);
    // Neither clutter nor kept: in a neutral category that counts (the close call's shop), or hard to say.
    expect(counts.totals).toBe('Clutter 2 (40%) · kept 2 (40%) · neutral 1 (20%) · hard to say 0 (0%)');
    const unclear = matchAxes(mk('unclear'), v(0.5, 0.3, 0.3, 0.5, 0.4, 0.49, 0.49), scored, free(scored), settings);
    expect(countAxes([unclear], categories, [], photos, settings).totals).toBe('Clutter 0 (0%) · kept 0 (0%) · neutral 0 (0%) · hard to say 1 (100%)');
    // Pairs of the subject and setting that count, most photos first.
    expect(pairRows(matches, categories, []).map((r) => [r.subject, r.setting, r.verdict, r.count])).toEqual([
      ['Products', 'Shops', 'clutter', 2],
      ['People', 'Shops', 'keep', 1],
      ['Repairs', 'Museums', 'keep', 1],
      ['subject too close', 'Shops', 'none', 1],
    ]);
  });

  it('shows the photos that come to neither under the neutral side that decided them, the subject first (2026-12-03)', () => {
    const rows: [string, Float32Array, ClutterPhoto][] = [
      // A meal (Food, neutral, counts) in a shop (Shops, neutral, counts): under Food, the subject.
      ['meal', v(0.3, 0.3, 0.3, 0.7, 0.4, 0.3, 0.7), trashable],
      // Products only just ahead of Food, in a shop: the subject doesn't count, so under Shops.
      ['close', v(0.61, 0.3, 0.3, 0.7, 0.4, 0.3, 0.6), trashable],
      // Both sides too close (Products against Food, Shops against Car parks): under none.
      ['undecided', v(0.61, 0.3, 0.3, 0.5, 0.3, 0.49, 0.6), trashable],
      ['protected meal', v(0.3, 0.3, 0.3, 0.7, 0.4, 0.3, 0.7), { eligible: false, approved: false }],
    ];
    const matches = rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), settings));
    const counts = countAxes(matches, categories, [], new Map(rows.map(([k, , p]) => [k, p])), settings);
    expect(counts.neither.map((c) => [c.category.id, c.trashable.map((p) => p.mediaKey), c.protectedOrUnknown])).toEqual([['shops', ['close'], 0], ['food', ['meal'], 1]]);
    expect(counts.undecided).toBe('1 photo with neither a subject nor a setting that counts');
    // Shown too (2026-12-04), as its best subject scored it.
    expect(counts.undecidedPhotos).toEqual([{ mediaKey: 'undecided', description: 'a product on a shelf', score: expect.closeTo(0.61, 3), lead: expect.closeTo(0.01, 3) }]);
    expect(counts.totals).toBe('Clutter 0 (0%) · kept 0 (0%) · neutral 3 (75%) · hard to say 1 (25%)');
    // Only neutral subjects and settings: the others are in clutter, forms and keepers.
    expect(counts.neither.every((c) => (c.category as AxisCategory).verdict === 'neutral')).toBe(true);
    expect(countAxes([], categories, [], new Map(), settings).undecided).toBeNull();
  });

  it('counts the photos a clutter exception makes clutter under a side that isn’t clutter as clutter, apart from that side’s own (2026-12-04)', () => {
    // People (keep) in Shops and Food (neutral) in Shops made clutter: offered as People and as Food.
    const exceptions: PairException[] = [{ subject: 'people', setting: 'shops', verdict: 'clutter' }, { subject: 'food', setting: 'shops', verdict: 'clutter' }];
    const rows: [string, Float32Array][] = [
      ['selfie in a shop', v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0)],
      ['selfie in a museum', v(0.3, 0.7, 0.3, 0.4, 0.7, 0.3, 0)],
      ['meal in a shop', v(0.3, 0.3, 0.3, 0.7, 0.4, 0.3, 0.7)],
      ['product', v(0.7, 0.4, 0.3, 0.7, 0.4, 0.3, 0)],
    ];
    const matches = rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), settings));
    const counts = countAxes(matches, categories, exceptions, new Map(rows.map(([k]) => [k, trashable])), settings);
    const ids = (cs: typeof counts.clutter) => cs.filter((c) => c.trashable.length > 0).map((c) => [c.category.id, c.category.label, (c.category as AxisCategory).verdict, c.trashable.map((p) => p.mediaKey)]);
    // A suggestion of its own, named for the exception, a clutter one: its stamps and Open all treat it as clutter.
    expect(ids(counts.clutter)).toEqual([
      ['products', 'Products', 'clutter', ['product']],
      ['people', 'People (by an exception)', 'clutter', ['selfie in a shop']],
      ['food', 'Food (by an exception)', 'clutter', ['meal in a shop']],
    ]);
    // People keeps only what it keeps; Food's own card has nothing left.
    expect(ids(counts.keepers)).toEqual([['people', 'People', 'keep', ['selfie in a museum']]]);
    expect(ids(counts.neither)).toEqual([]);
    expect(counts.totals).toBe('Clutter 3 (75%) · kept 1 (25%) · neutral 0 (0%) · hard to say 0 (0%)');
    // Two cards for People, told apart.
    const people = [...counts.clutter, ...counts.keepers].filter((c) => c.category.id === 'people').map(countKey);
    expect(new Set(people).size).toBe(2);
    // Without the exceptions, no such suggestion.
    expect(countAxes(matches, categories, [], new Map(rows.map(([k]) => [k, trashable])), settings).clutter.map((c) => c.category.id)).toEqual(['products', 'repairs', 'carparks']);
  });

  it('groups the pairs by subject or by setting, the groups with most photos first', () => {
    const row = (subject: string, setting: string, count: number) => ({ subject, setting, verdict: 'none' as const, count, mediaKeys: [] });
    const rows = [row('Products', 'Shops', 30), row('People', 'Shops', 12), row('Products', 'Home', 8), row('People', 'Nature', 20)];
    expect(groupPairs(rows, 'subject').map((g) => [g.name, g.count, g.rows.map((r) => r.setting)])).toEqual([
      ['Products', 38, ['Shops', 'Home']],
      ['People', 32, ['Nature', 'Shops']],
    ]);
    expect(groupPairs(rows, 'setting').map((g) => [g.name, g.count, g.rows.map((r) => r.subject)])).toEqual([
      ['Shops', 42, ['Products', 'People']],
      ['Nature', 20, ['People']],
      ['Home', 8, ['Products']],
    ]);
    expect(groupPairs([], 'subject')).toEqual([]);
  });

  it('breaks a photo down by subject and setting, with its outcome', () => {
    const breakdown = axisBreakdown(v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), { ...settings, descriptionWeights: { 'a selfie': 0.01 } }, [], 2);
    expect(breakdown.outcome).toBe('Kept: People keeps');
    // The lead is against the best of another verdict: People (keep) against Products, Shops (neutral) against Museums.
    expect(breakdown.sides.map((s) => s.title)).toEqual(['Subject: People, 0.0600 ahead of Products (needs 0.02) · counts', 'Setting: Shops, 0.3000 ahead of Museums (needs 0.02) · counts']);
    expect(axisBreakdown(v(0.6, 0.61, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), settings, [], 2).sides[0]!.title).toBe('Subject: People, 0.0100 ahead of Products (needs 0.02) · too close, no say');
    // A keeper heard close behind the top is named.
    const party = axisBreakdown(v(0.3, 0.684, 0.3, 0.3, 0.4, 0.641, 0.686), scored, free(scored), settings, [], 2);
    expect(party.outcome).toBe('Kept: People keeps (close to the top)');
    expect(party.sides[0]!.title).toBe('Subject: Food, 0.0020 ahead of People (needs 0.02) · too close, no say · People close behind, keeps');
    expect(breakdown.sides[0]!.rows.map((r) => [r.label, r.kind, r.score, r.weight])).toEqual([['People', 'counterweight', '0.660', '+0.010'], ['Products', 'clutter', '0.600', null]]);
    expect(breakdown.sides[1]!.rows[0]).toMatchObject({ label: 'Shops', kind: 'neutral' });
  });

  it('buffs a keep category, subject or setting, just enough for the photo to be kept', () => {
    // A selfie in a shop that Products wins narrowly: People 0.6, Products 0.63.
    const row = v(0.63, 0.6, 0.3, 0.7, 0.4, 0.3, 0);
    expect(outcome(row).verdict).toBe('clutter');
    const buffs = axisBuffsFor(row, scored, free(scored), settings, [], 'content', 0.2);
    expect(buffs.map((b) => [b.label, b.axis, b.description])).toEqual([['People', 'subject', 'a selfie'], ['Museums', 'setting', 'a museum room']]);
    const people0 = buffs[0]!;
    // People must come within the minimum lead of the top (0.63 − 0.02): from 0.6 to 0.61 is enough, and
    // then it is heard and keeps the photo.
    expect(people0.by).toBeCloseTo(0.01, 3);
    expect(outcome(row, [], withAxisBuff(settings, 'a selfie', people0.by!)).verdict).toBe('keep');
    expect(outcome(row, [], withAxisBuff(settings, 'a selfie', people0.by! - 0.0002)).verdict).toBe('clutter');
    // More, and People wins: kept.
    expect(outcome(row, [], withAxisBuff(settings, 'a selfie', 0.06)).verdict).toBe('keep');
    expect(axisBuffButton(people0)).toBe(`Buff People (subject) “a selfie” +${people0.by!.toFixed(4)}`);
    // A label that already names its side isn't named twice; too far behind, the button says the largest buff of the scoring.
    expect(axisBuffButton({ ...people0, label: 'Celebrations (subject)' })).toBe(`Buff Celebrations (subject) “a selfie” +${people0.by!.toFixed(4)}`);
    expect(axisBuffButton({ ...people0, by: null, max: 3 })).toBe('People (subject) “a selfie”: more than +3 needed');
    expect(() => axisBuffsFor(v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), settings, [], 'content', 0.2)).toThrow('Only a photo that is clutter');
  });

  it('offers buffs as large as the scoring needs: evened-out leads of 0.7 are out of reach of the raw cap', () => {
    // Products 2.1 against People 1.4: People needs about 0.7 to come within the minimum lead.
    const row = v(2.1, 1.4, 0.3, 0.7, 0.4, 0.3, 0);
    expect(axisBuffsFor(row, scored, free(scored), settings, [], 'content', 0.2).map((b) => b.by)).toEqual([null, null]);
    const evened = axisBuffsFor(row, scored, free(scored), settings, [], 'content', 3);
    // People needs 2.1 − 0.02 − 1.4; Museums, 0.3 behind Shops on its side, less.
    expect(evened.map((b) => [b.label, b.by])).toEqual([['Museums', expect.closeTo(0.28, 3)], ['People', expect.closeTo(0.68, 3)]]);
  });

  it('writes a category’s photos as text to review away from the page, numbered as on the contact sheet', () => {
    const breakdown = axisBreakdown(v(0.6, 0.65, 0.3, 0.7, 0.4, 0.3, 0), scored, free(scored), settings, [], 2);
    expect(reviewText('Products · 1', 'raw scores', [{ number: 3, sample: 'Riskiest', caption: '0.650 · lead 0.0500 · “a selfie”', breakdown }]).split('\n')).toEqual([
      'Products · 1',
      'raw scores',
      '',
      '#3 (Riskiest) 0.650 · lead 0.0500 · “a selfie”',
      '  Kept: People keeps',
      '  Subject: People, 0.0500 ahead of Products (needs 0.02) · counts',
      '    0.650 People · a selfie [keep]',
      '    0.600 Products · a product on a shelf [clutter]',
      '  Setting: Shops, 0.3000 ahead of Museums (needs 0.02) · counts',
      '    0.700 Shops · a supermarket aisle [neutral]',
      '    0.400 Museums · a museum room [keep]',
      '',
    ]);
  });

  it('lists every description of every side for a photo opened large, best first', () => {
    // Products (2 descriptions) and People (2) as subjects, Shops as the setting; one direction per description.
    const twoProducts = { ...products, descriptions: ['a product on a shelf', 'a price tag'] };
    const twoPeople = { ...people, descriptions: ['a selfie', 'a family photo'] };
    const s5: ScoredAxis[] = [
      { category: twoProducts, vectors: [v(1, 0, 0, 0, 0), v(0, 1, 0, 0, 0)] },
      { category: twoPeople, vectors: [v(0, 0, 1, 0, 0), v(0, 0, 0, 1, 0)] },
      { category: shops, vectors: [v(0, 0, 0, 0, 1)] },
    ];
    const row = v(0.5, 0.6, 0.4, 0.3, 0.2);
    expect(axisBreakdown(row, s5, apart(5), settings, [], 'large').sides[0]!.rows.map((r) => [r.label, r.description, r.score])).toEqual([
      ['Products', 'a price tag', '0.600'],
      ['Products', 'a product on a shelf', '0.500'],
      ['People', 'a selfie', '0.400'],
      ['People', 'a family photo', '0.300'],
    ]);
    // Per category, as in a hover card: each as its best description.
    expect(axisBreakdown(row, s5, apart(5), settings, [], 7).sides[0]!.rows.map((r) => r.description)).toEqual(['a price tag', 'a selfie']);
  });

  it('keeps a photo opened large to the best tenth of each side, at least 10, and says how many more', () => {
    // 150 subject descriptions: the best 15 (a tenth), 135 more; a side of 4 lists all 4.
    const many = { ...products, descriptions: Array.from({ length: 150 }, (_, i) => `thing ${i}`) };
    const scoredMany: ScoredAxis[] = [{ category: many, vectors: many.descriptions.map(() => v(1, 0)) }, { category: shops, vectors: [v(0, 1)] }];
    const scores = v(...many.descriptions.map((_, i) => 0.9 - i * 0.001), 0.5);
    const side = axisBreakdown(scores, scoredMany, apart(151), settings, [], 'large').sides[0]!;
    expect([side.rows.length, side.rows[0]!.description, side.rows.at(-1)!.description, side.more]).toEqual([15, 'thing 0', 'thing 14', 135]);
    expect(axisBreakdown(scores, scoredMany, apart(151), settings, [], 'large').sides[1]!.more).toBe(0);
  });

  it('works out the smallest raise that makes a photo clutter in its category again (Stay)', () => {
    // Products 0.63, People 0.62: a close call; raising "a product on a shelf" makes Products count.
    const row = v(0.63, 0.62, 0.3, 0.7, 0.4, 0.3, 0);
    expect(clutterIn(row, scored, free(scored), settings, [], 0)).toBe(false);
    const raise = axisStayRaise(row, scored, free(scored), settings, [], 0, 'a product on a shelf', 0.2)!;
    expect(raise).toBeCloseTo(0.01, 3);
    expect(clutterIn(row, scored, free(scored), withAxisBuff(settings, 'a product on a shelf', raise), [], 0)).toBe(true);
    // In a museum, the setting keeps it however strong the subject: no raise does it.
    expect(axisStayRaise(v(0.7, 0.3, 0.3, 0.3, 0.7, 0.3, 0), scored, free(scored), settings, [], 0, 'a product on a shelf', 0.2)).toBeNull();
    expect(() => axisStayRaise(row, scored, free(scored), settings, [], 0, 'a selfie', 0.2)).toThrow("isn't a description of the category");
  });

  it('shows what a change does: photos that leave, join and move, with captions and a summary', () => {
    const rows: [string, Float32Array][] = [
      // Products, in a shop: a buff of "a selfie" makes People win; leaves.
      ['selfie-ish', v(0.63, 0.6, 0.3, 0.7, 0.4, 0.3, 0)],
      // Products (just ahead of Repairs, also clutter), in a car park: clutter (Products); a selfie buff changes nothing.
      ['car park', v(0.5, 0.2, 0.49, 0.3, 0.4, 0.7, 0)],
    ];
    const photos = new Map(rows.map(([k]) => [k, trashable]));
    const before = rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), settings));
    const buffed = withAxisBuff(settings, 'a selfie', 0.06);
    const after = rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), buffed));
    const lists = { before: categories, after: categories, exceptions: { before: [], after: [] } };
    const effects = axisEffects(before, after, lists, photos);
    expect(effects.leaves.map((c) => [c.mediaKey, c.fromDescription])).toEqual([['selfie-ish', 'a product on a shelf']]);
    expect(effects.joins).toEqual([]);
    expect(axisCaption(effects.leaves[0]!, lists).map((p) => p.text).join('')).toBe('Products → kept (People)');
    expect(axisGroups(effects.leaves, categories, (c) => c.before.category!).map((g) => [g.key, g.title])).toEqual([['products', 'Products · 1']]);
    expect(axisSummary('+0.0600 to “a selfie”', effects, lists)).toEqual({ what: '+0.0600 to “a selfie”', leave: '1 photo leaves the suggestions', leaveFrom: 'Products 1', join: null, joinTo: null, move: null });
    // Undone, it joins; with Products made a setting-less clutter elsewhere, a move.
    const undone = axisEffects(after, before, lists, photos);
    expect(undone.joins.map((c) => c.mediaKey)).toEqual(['selfie-ish']);
    expect(axisCaption(undone.joins[0]!, lists).map((p) => p.text).join('')).toBe('kept (People) → Products');
    expect(axisSummary('−0.0600 to “a selfie”', undone, lists)).toEqual({ what: '−0.0600 to “a selfie”', leave: '0 photos leave the suggestions', leaveFrom: null, join: '1 photo joins the suggestions', joinTo: 'Products 1', move: null });
    const moved = axisEffects(before, rows.map(([k, r]) => matchAxes(mk(k), r, scored, free(scored), withAxisBuff(settings, 'a broken item', 0.4))), lists, photos);
    // Both from Products to Repairs, the higher score first.
    expect(moved.moves.map((c) => [c.mediaKey, categories[c.before.category!]!.id, categories[c.after.category!]!.id])).toEqual([['car park', 'products', 'repairs'], ['selfie-ish', 'products', 'repairs']]);
  });

  it('ships a list of subjects and settings that can be saved', () => {
    const draft = draftOf(AXIS_LIST.categories);
    expect(draftProblems(draft)).toEqual([]);
    expect(exceptionProblems(draft, AXIS_LIST.exceptions)).toEqual([]);
    const descriptions = AXIS_LIST.categories.flatMap((c) => c.descriptions);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    expect(AXIS_LIST.categories.every((c) => c.kind === kindOf(c.verdict))).toBe(true);
    // 2026-11-23: Everyday objects folded into Things to buy; Close-up, no clear place added; paper clutter in keep settings.
    // 2026-11-26: Accidental shots a form in a Quality tag against Intended photos; Architecture and interiors added.
    // 2026-11-27: Documents in a museum no longer an exception (a cuneiform tablet is an exhibit).
    // A tag's categories counted by their tag, not as "forms" (2026-11-30).
    expect(axisListSummary(AXIS_LIST)).toBe('35 subjects, 14 settings and 2 tags (4 categories), 39 exceptions');
    // Each exception names a clutter subject and a keep setting of the list.
    const byId = new Map(AXIS_LIST.categories.map((c) => [c.id, c]));
    expect(AXIS_LIST.exceptions.every((e) => byId.get(e.subject)?.axis === 'subject' && byId.get(e.setting)?.axis === 'setting' && byId.get(e.setting)?.verdict === 'keep')).toBe(true);
    expect(axisDescriptionCount(AXIS_LIST)).toBe(descriptions.length);
    // A phrase in two categories (as an edit can leave it) counts once.
    const twice = { categories: [{ ...AXIS_LIST.categories[0]!, descriptions: ['a', 'b'] }, { ...AXIS_LIST.categories[1]!, descriptions: ['b', 'c'] }], exceptions: [] };
    expect(axisDescriptionCount(twice)).toBe(3);
    // The forms in one section per tag: Screenshots, then Quality.
    expect(axisSections(AXIS_LIST.categories).map((s) => [s.axis, s.categories.length])).toEqual([['subject', 35], ['setting', 14], ['form', 2], ['form', 2]]);
    const named = (id: string) => AXIS_LIST.categories.find((c) => c.id === id)!;
    // Screenshots are a form, against Not a screenshot: as a setting they won wherever no place fitted.
    expect([named('screenshots').axis, named('screenshots').verdict, named('photos').label]).toEqual(['form', 'clutter', 'Not a screenshot']);
    // Photos of screens are in the tag since 2026-12-02 (lab ss2), not a subject of their own.
    expect(AXIS_LIST.categories.some((c) => c.id === 'screens')).toBe(false);
    // Flat viewings and moving was in My stuff from 2026-12-03 (lab fv8), gone from the settings too; since 2026-12-05
    // (the developer page's list, lab ship01) its rooms and boxes are Rooms and moving, out of My stuff again.
    expect(AXIS_LIST.categories.some((c) => c.id === 'viewings')).toBe(false);
    const moving = ['furniture in a room', 'an empty room in a flat to rent', 'cardboard boxes packed for moving house'];
    expect(named('rooms').descriptions).toEqual(expect.arrayContaining(moving));
    expect(named('homeitems').descriptions.filter((d) => moving.includes(d))).toEqual([]);
    expect(JSON.stringify(STARTING_AXIS_SETTINGS)).not.toContain('viewings');
    // Only the smartwatch's stayed: computer and TV screens are photos of screens, labelled by what they show.
    expect(named('screenshots').descriptions).toContain('a photo of a smartwatch screen');
    expect(named('screenshots').descriptions).not.toEqual(expect.arrayContaining(['a photo of a computer screen']));
    expect(named('screenshots').descriptions).not.toEqual(expect.arrayContaining(['a photo of a TV screen']));
    // Magnets taken out (2026-11-21): beds went to Labels on a bedding care label, front doors to Parcels.
    expect(descriptions).not.toContain('a care label on bedding');
    expect(descriptions).not.toContain('a parcel on a doorstep');
    // Keep wins, so places where clutter is usually photographed are neutral, never keep: an airport
    // would keep boarding passes, a café menus, a car warning lights, an office whiteboards.
    expect(['transport', 'eating', 'work', 'shops', 'home', 'streets'].map((id) => named(id).verdict)).toEqual(['neutral', 'neutral', 'neutral', 'neutral', 'neutral', 'neutral']);
    const verdictOf = (d: string) => AXIS_LIST.categories.find((c) => c.descriptions.includes(d))!.verdict;
    expect(['an airport terminal', 'a cafe', 'inside a car', 'an office with desks'].map(verdictOf)).toEqual(['neutral', 'neutral', 'neutral', 'neutral']);
    // Greeting images with flowers are memes: no keep description names flowers.
    expect(AXIS_LIST.categories.filter((c) => c.verdict === 'keep').flatMap((c) => c.descriptions).filter((d) => /flower/i.test(d))).toEqual([]);
    // Old stone walls are kept as historic places, not taken as walls to fix; the vague "tools" is gone.
    expect(verdictOf('an ancient building, ruin or stone wall')).toBe('keep');
    expect(descriptions).not.toContain('tools');
    // The selfie and the supermarket aisle are on different axes.
    const axisOf = (d: string) => AXIS_LIST.categories.find((c) => c.descriptions.includes(d))!.axis;
    expect(axisOf('a selfie')).toBe('subject');
    expect(axisOf('a supermarket aisle')).toBe('setting');
  });
});

describe('form: screenshots, decided on their own', () => {
  // People (keep), Products (clutter) | Shops (neutral) | Screenshots (clutter form), Not a screenshot (neutral form).
  const fPeople = cat('people', 'subject', 'keep', ['a selfie']);
  const fProducts = cat('products', 'subject', 'clutter', ['a product on a shelf']);
  const fShops = cat('shops', 'setting', 'neutral', ['a supermarket aisle']);
  const shots = { ...cat('screenshots', 'form', 'clutter', ['a screenshot of a chat']), tag: 'Screenshots' };
  const notShots = { ...cat('photos', 'form', 'neutral', ['a person holding a phone']), label: 'Not a screenshot', tag: 'Screenshots' };
  const list = [fPeople, fProducts, fShops, shots, notShots];
  const formScored: ScoredAxis[] = list.map((category, i) => ({ category, vectors: [v(...list.map((_, j) => (i === j ? 1 : 0)))] }));
  const match = (row: Float32Array, s = settings) => matchAxes(mk('p'), row, formScored, free(formScored), s);

  it('says screenshot only when Screenshots is clearly ahead of Not a screenshot, whatever the subject and setting come to', () => {
    // A real screenshot of a chat: 0.7 against 0.58. A screenshot, and its content (a product, in a shop) is clutter too.
    const chat = match(v(0.3, 0.7, 0.6, 0.7, 0.58));
    expect(tagOutcome(chat, list, 'Screenshots')).toEqual({ verdict: 'clutter', category: 3, reason: 'Screenshots is clutter' });
    expect(axisOutcome(chat, list, []).verdict).toBe('clutter');
    // A friend holding a phone: Screenshots 0.647, Not a screenshot 0.68: not a screenshot, named as such.
    const friend = match(v(0.7, 0.3, 0.6, 0.647, 0.68));
    expect(tagOutcome(friend, list, 'Screenshots')).toEqual({ verdict: 'none', category: 4, reason: 'Not a screenshot' });
    // Keepers don't stop it: a screenshot of a selfie is kept by People, and still a screenshot.
    const selfieShot = match(v(0.7, 0.3, 0.6, 0.7, 0.58));
    expect(axisOutcome(selfieShot, list, []).verdict).toBe('keep');
    expect(tagOutcome(selfieShot, list, 'Screenshots').verdict).toBe('clutter');
    // Its outcome says what happens to it: offered, by its tag, not "Kept".
    const breakdownOf = (row: Float32Array, s = settings) => axisBreakdown(row, formScored, free(formScored), s, [], 2).outcome;
    expect(breakdownOf(v(0.7, 0.3, 0.6, 0.7, 0.58))).toBe('Offered by its tag: Screenshots · subject and setting: People keeps');
    expect(breakdownOf(v(0.3, 0.7, 0.6, 0.7, 0.58))).toBe('Offered by its tag: Screenshots · subject and setting: Products is clutter');
    // Neither: no subject reaches the minimum score, so no keeper is heard and no clutter counts.
    expect(breakdownOf(v(0.3, 0.45, 0.6, 0.7, 0.58), { ...settings, subject: { minScore: 0.5, margin: 0.02 } })).toBe('Offered by its tag: Screenshots · subject and setting: nothing that counts says clutter');
    // Not offered by its tag: the outcome, then what each tag came to on a line of its own, without the tags' names (2026-12-04).
    const kept = axisBreakdown(v(0.7, 0.3, 0.6, 0.647, 0.68), formScored, free(formScored), settings, [], 2);
    expect([kept.outcome, kept.tagsLine]).toEqual(['Kept: People keeps', 'Not a screenshot']);
    expect(axisBreakdown(v(0.7, 0.3, 0.6, 0.7, 0.58), formScored, free(formScored), settings, [], 2).tagsLine).toBeNull();
    // With no tag in the list, no line.
    expect(axisBreakdown(v(0.3, 0.7, 0.6), formScored.slice(0, 3), free(formScored.slice(0, 3)), settings, [], 2).tagsLine).toBeNull();
    // Too close: neither, named with its best.
    expect(tagOutcome(match(v(0.3, 0.7, 0.6, 0.6, 0.59)), list, 'Screenshots')).toEqual({ verdict: 'none', category: 3, reason: 'Screenshots, too close' });
    // With no form in the list, there are no tags; a tag not in the list comes to nothing.
    expect(matchAxes(mk('p'), v(0.3, 0.7, 0.6), formScored.slice(0, 3), free(formScored.slice(0, 3)), settings).tags).toEqual([]);
    expect(tagOutcome(chat, list, 'Poor quality')).toEqual({ verdict: 'none', category: null, reason: 'no Poor quality tag in the list' });
  });

  it('lets the keepers and the face named for a tag stop it, and nothing else', () => {
    const selfieShot = v(0.7, 0.3, 0.6, 0.7, 0.58);
    const stops = (keepers: string[], face: boolean) => ({ ...settings, tagStoppers: { Screenshots: { keepers, face } } });
    // People named: the screenshot of a selfie, kept by People, isn't offered by the tag, which says why.
    expect(tagOutcome(match(selfieShot, stops(['people'], false)), list, 'Screenshots')).toEqual({ verdict: 'none', category: 3, reason: 'Screenshots, stopped by People' });
    // Not named, or another tag named: it still offers.
    expect(tagOutcome(match(selfieShot, stops([], false)), list, 'Screenshots').verdict).toBe('clutter');
    expect(tagOutcome(match(selfieShot, { ...settings, tagStoppers: { Quality: { keepers: ['people'], face: false } } }), list, 'Screenshots').verdict).toBe('clutter');
    // A face stops it only when one counts, and not when the best subject is one the face vote doesn't count against.
    const chatRow = v(0.3, 0.7, 0.6, 0.7, 0.58);
    const faced = (s: AxisSettings, has: boolean | null) => matchAxes(mk('p'), chatRow, formScored, free(formScored), s, has);
    expect(tagOutcome(faced(stops([], true), true), list, 'Screenshots')).toEqual({ verdict: 'none', category: 3, reason: 'Screenshots, stopped by a face' });
    expect(tagOutcome(faced(stops([], true), false), list, 'Screenshots').verdict).toBe('clutter');
    expect(tagOutcome(faced(stops([], true), null), list, 'Screenshots').verdict).toBe('clutter');
    expect(tagOutcome(faced({ ...stops([], true), faces: { ...settings.faces, notAgainst: ['products'] } }, true), list, 'Screenshots').verdict).toBe('clutter');
    // A tag that isn't clutter anyway stays as it was.
    expect(tagOutcome(match(v(0.7, 0.3, 0.6, 0.647, 0.68), stops(['people'], true)), list, 'Screenshots').reason).toBe('Not a screenshot');
    // Saved and read back; a tag or keeper no longer in the list is dropped, and said.
    const tuning = (tagStoppers: unknown) => JSON.stringify({ scoring: 'raw', settings: { raw: { ...settings, tagStoppers } } });
    expect(readAxisTuning(tuning({ Screenshots: { keepers: ['people'], face: true } }), list).tuning.settings.raw.tagStoppers).toEqual({ Screenshots: { keepers: ['people'], face: true } });
    const gone = readAxisTuning(tuning({ Screenshots: { keepers: ['people', 'products'], face: false }, Quality: { keepers: [], face: true } }), list);
    expect(gone.tuning.settings.raw.tagStoppers).toEqual({ Screenshots: { keepers: ['people'], face: false } });
    expect(gone.notes).toEqual(['Dropped “products” from what stops the raw tag Screenshots: not a keep category in the list.', 'Dropped what stops the raw tag Quality, no longer in the list.']);
    expect(() => readAxisTuning(tuning({ Screenshots: { keepers: 'people', face: true } }), list)).toThrow('need keepers (ids) and face');
    const { tagStoppers: _, ...before } = settings;
    expect(readAxisTuning(JSON.stringify({ scoring: 'raw', settings: { raw: before } }), list).tuning.settings.raw.tagStoppers).toEqual({});
    // Saved while tags were called checks (until 2026-12-03): read from checkStoppers.
    expect(readAxisTuning(JSON.stringify({ scoring: 'raw', settings: { raw: { ...before, checkStoppers: { Screenshots: { keepers: ['people'], face: true } } } } }), list).tuning.settings.raw.tagStoppers).toEqual({ Screenshots: { keepers: ['people'], face: true } });
  });

  it('splits a line into category names, in their verdict’s kind, and descriptions, the same way everywhere', () => {
    const parts = (text: string) => categoryParts(text, list).map((p) => [p.text, p.kind, p.term]);
    expect(parts('Products is clutter')).toEqual([['Products', 'clutter', false], [' is clutter', null, false]]);
    // A tag's name isn't its category's; a description is set apart; a keeper green, a neutral grey.
    expect(parts('Screenshots tag: Not a screenshot · “a screenshot of a chat” · People keeps · Shops')).toEqual([
      ['Screenshots tag: ', null, false],
      ['Not a screenshot', 'neutral', false],
      [' · “', null, false],
      ['a screenshot of a chat', null, true],
      ['” · ', null, false],
      ['People', 'counterweight', false],
      [' keeps · ', null, false],
      ['Shops', 'neutral', false],
    ]);
    // Whole words only: no name inside another word.
    expect(parts('Peoples')).toEqual([['Peoples', null, false]]);
  });

  it('compares a photo under two settings or lists, saying once what didn’t change', () => {
    const row = v(0.7, 0.3, 0.6, 0.7, 0.69);
    const input = (s = settings, sc = formScored) => ({ row, scored: sc, overlap: free(sc), settings: s, exceptions: [] });
    const buffed = { ...settings, descriptionWeights: { 'a screenshot of a chat': 0.02 } };
    const c = axisComparison(input(), input(buffed), ['Now', 'With the buff'], 3);
    expect(c.summary).toEqual({ before: ['People keeps', 'Screenshots tag: Screenshots, too close'], after: ['People keeps', 'Screenshots tag: Screenshots is clutter'] });
    expect(c.changed).toEqual([
      {
        // No heading of what changed (2026-11-27): the two lines say it, under the side's name on a line of its own.
        name: 'Screenshots tag',
        before: 'Screenshots, 0.0100 ahead of Not a screenshot (needs 0.02) · too close, no say',
        after: 'Screenshots, 0.0300 ahead of Not a screenshot (needs 0.02) · counts',
        // The side's whole scoring, before and after: not only what moved (2026-11-25).
        beforeRows: [expect.objectContaining({ label: 'Screenshots', score: '0.700', weight: null }), expect.objectContaining({ label: 'Not a screenshot', score: '0.690' })],
        rows: [expect.objectContaining({ label: 'Screenshots', score: '0.720', weight: '+0.020' }), expect.objectContaining({ label: 'Not a screenshot', score: '0.690' })],
      },
    ]);
    expect(c.unchangedLine).toBe('Unchanged: subject People (counts, keeps) · setting Shops (counts)');
    expect(c.unchanged.map((x) => x.name)).toEqual(['Subject', 'Setting']);
    // Nothing changed: one breakdown, no fold.
    const same = axisComparison(input(), input(), ['Now', 'With the buff'], 3);
    expect(same.summary).toEqual({ before: ['People keeps', 'Screenshots tag: Screenshots, too close'], after: null });
    expect([same.changed, same.unchangedLine, same.unchanged.length]).toEqual([[], null, 3]);
    // A description replaced: the side changed though its outcome didn't, and both its scorings are shown.
    const reworded = formScored.map((x) => (x.category.id === 'photos' ? { ...x, category: { ...x.category, descriptions: ['a photo of a room'] } } : x));
    const r = axisComparison(input(), input(settings, reworded), ['Now', 'With the edits'], 3);
    expect(r.changed.map((x) => [x.name, x.beforeRows.map((y) => y.description), x.rows.map((y) => y.description)])).toEqual([
      ['Screenshots tag', ['a screenshot of a chat', 'a person holding a phone'], ['a screenshot of a chat', 'a photo of a room']],
    ]);
  });

  it('counts screenshots as a suggestion of their own, a photo also in one by subject and setting', () => {
    const rows: [string, Float32Array][] = [
      ['chat', v(0.3, 0.7, 0.6, 0.7, 0.58)],
      ['selfie shot', v(0.7, 0.3, 0.6, 0.7, 0.58)],
      ['friend', v(0.7, 0.3, 0.6, 0.647, 0.68)],
    ];
    const counts = countAxes(rows.map(([k, r]) => matchAxes(mk(k), r, formScored, free(formScored), settings)), list, [], new Map(rows.map(([k]) => [k, trashable])), settings);
    expect(counts.forms.map((c) => [c.category.id, c.trashable.map((p) => p.mediaKey)])).toEqual([['screenshots', ['chat', 'selfie shot']]]);
    expect(counts.clutter.find((c) => c.category.id === 'products')!.trashable.map((p) => p.mediaKey)).toEqual(['chat']);
    expect(counts.clutter.map((c) => c.category.id)).not.toContain('screenshots');
    expect(counts.totals).toBe('Clutter 1 (33%) · kept 2 (67%) · neutral 0 (0%) · hard to say 0 (0%) · and clutter in a tag 2 (67%)');
  });

  it('buffs Not a screenshot to leave a photo out of Screenshots, and Stay brings it back; effects say which side', () => {
    const row = v(0.3, 0.7, 0.6, 0.65, 0.62);
    const buffs = axisBuffsFor(row, formScored, free(formScored), settings, [], { tag: 'Screenshots' }, 0.2);
    expect(buffs.map((b) => [b.label, b.axis, b.description])).toEqual([['Not a screenshot', 'form', 'a person holding a phone']]);
    expect(buffs[0]!.by).toBeCloseTo(0.0101, 3);
    const after = withAxisBuff(settings, 'a person holding a phone', buffs[0]!.by!);
    expect(clutterIn(row, formScored, free(formScored), after, [], 3)).toBe(false);
    const lists = { before: list, after: list, exceptions: { before: [], after: [] } };
    const effects = axisEffects([match(row)], [match(row, after)], lists, new Map([['p', trashable]]));
    expect(effects.leaves.map((c) => [c.side, c.fromDescription])).toEqual([[{ tag: 'Screenshots' }, 'a screenshot of a chat']]);
    // Products still offers it: the caption names every category that does, the tag's own outcome in brackets (2026-11-25).
    expect(axisCaption(effects.leaves[0]!, lists).map((part) => part.text).join('')).toBe('Products, Screenshots → Products (Screenshots, too close)');
    // The buff left it just under the minimum lead: Stay needs only the smallest step to bring it back.
    expect(axisStayRaise(row, formScored, free(formScored), after, [], 3, 'a screenshot of a chat', 0.2)).toBe(0.0001);
    // Products, the content, is clutter all along: no change on that side.
    expect(effects.leaves.filter((c) => c.side === 'content')).toEqual([]);
  });
});

describe('tags: each a competition of its own', () => {
  // People (keep) | Shops (neutral) | Screenshots tag: Screenshots (clutter), Not a screenshot (neutral) |
  // Poor quality tag: Accidental shots (clutter), Night lights (neutral).
  const people = cat('people', 'subject', 'keep', ['a selfie']);
  const shops = cat('shops', 'setting', 'neutral', ['a supermarket aisle']);
  const shots = { ...cat('screenshots', 'form', 'clutter', ['a phone screenshot']), tag: 'Screenshots' };
  const notShots = { ...cat('photos', 'form', 'neutral', ['a photo of a room']), label: 'Not a screenshot', tag: 'Screenshots' };
  const accidental = { ...cat('accidental', 'form', 'clutter', ['a blurry photo']), label: 'Accidental shots', tag: 'Poor quality' };
  const night = { ...cat('night', 'form', 'neutral', ['city lights at night']), label: 'Night lights', tag: 'Poor quality' };
  const list = [people, shops, shots, notShots, accidental, night];
  const scored: ScoredAxis[] = list.map((category, i) => ({ category, vectors: [v(...list.map((_, j) => (i === j ? 1 : 0)))] }));
  const match = (row: Float32Array) => matchAxes(mk('p'), row, scored, free(scored), settings);

  it('decides each tag apart: a photo can be in two, and a counterweight holds back its own tag only', () => {
    expect(tagsOf(list)).toEqual(['Screenshots', 'Poor quality']);
    // A blurry screenshot: both tags offer it.
    const both = match(v(0.3, 0.3, 0.7, 0.6, 0.7, 0.6));
    expect(tagOutcomes(both, list).map((o) => o.reason)).toEqual(['Screenshots is clutter', 'Accidental shots is clutter']);
    expect(axisBreakdown(v(0.7, 0.3, 0.7, 0.6, 0.7, 0.6), scored, free(scored), settings, [], 2).outcome).toBe('Offered by its tags: Screenshots, Accidental shots · subject and setting: People keeps');
    // Not a screenshot high: it holds back Screenshots, not Accidental shots; before tags, the higher of the two forms took the photo.
    const room = match(v(0.3, 0.3, 0.6, 0.75, 0.7, 0.6));
    expect(tagOutcomes(room, list).map((o) => o.reason)).toEqual(['Not a screenshot', 'Accidental shots is clutter']);
    // Night lights high: it holds back Accidental shots only.
    expect(tagOutcomes(match(v(0.3, 0.3, 0.7, 0.6, 0.6, 0.65)), list).map((o) => o.reason)).toEqual(['Screenshots is clutter', 'Night lights']);
    // Neither tag offers it: both tags' results on one line under the outcome, apart by dots.
    expect(axisBreakdown(v(0.7, 0.3, 0.6, 0.75, 0.6, 0.65), scored, free(scored), settings, [], 2).tagsLine).toBe('Not a screenshot · Night lights');
    // Counted in each, offered once in the totals.
    const counts = countAxes([both], list, [], new Map([['p', trashable]]), settings);
    expect(counts.forms.map((c) => [c.category.id, c.trashable.length])).toEqual([['screenshots', 1], ['accidental', 1]]);
    expect(counts.totals).toBe('Clutter 0 (0%) · kept 1 (100%) · neutral 0 (0%) · hard to say 0 (0%) · and clutter in a tag 1 (100%)');
    // Its outcome lines: the tags' results apart by dots, since a result has commas of its own ("…, too close").
    expect(axisBreakdown(v(0.3, 0.3, 0.7, 0.6, 0.7, 0.6), scored, free(scored), settings, [], 2).lines).toEqual(['People keeps', 'Screenshots tag: Screenshots is clutter · Poor quality tag: Accidental shots is clutter']);
    // The breakdown has a side per tag.
    expect(axisBreakdown(v(0.3, 0.3, 0.7, 0.6, 0.7, 0.6), scored, free(scored), settings, [], 2).sides.map((s) => s.name)).toEqual(['Subject', 'Setting', 'Screenshots tag', 'Poor quality tag']);
  });

  it('buffs only its own tag\u2019s counterweights, and a change tells each tag apart', () => {
    const row = v(0.3, 0.3, 0.7, 0.6, 0.7, 0.6);
    expect(axisBuffsFor(row, scored, free(scored), settings, [], { tag: 'Poor quality' }, 0.2).map((b) => b.label)).toEqual(['Night lights']);
    expect(axisBuffsFor(row, scored, free(scored), settings, [], { tag: 'Screenshots' }, 0.2).map((b) => b.label)).toEqual(['Not a screenshot']);
    // Accidental shots moved out of Poor quality into Screenshots: there it competes with Screenshots, which is higher.
    const moved = list.map((c) => (c.id === 'accidental' ? { ...c, tag: 'Screenshots' } : c));
    const movedScored: ScoredAxis[] = moved.map((category, i) => ({ category, vectors: scored[i]!.vectors }));
    const after = matchAxes(mk('p'), v(0.3, 0.3, 0.72, 0.6, 0.7, 0.6), movedScored, free(movedScored), settings);
    const before = matchAxes(mk('p'), v(0.3, 0.3, 0.72, 0.6, 0.7, 0.6), scored, free(scored), settings);
    const effects = axisEffects([before], [after], { before: list, after: moved, exceptions: { before: [], after: [] } }, new Map([['p', trashable]]));
    expect(effects.leaves.map((c) => c.side)).toEqual([{ tag: 'Poor quality' }]);
    expect(effects.joins).toEqual([]);
  });

  it('follows a form into a tag of another name: still offered is no change, and the comparison pairs the tags', () => {
    // Before tags had names: all four forms in one, "Form", where the higher of Screenshots and Accidental shots took the photo.
    const one = list.map((c) => (c.axis === 'form' ? { ...c, tag: 'Form' } : c));
    const oneScored: ScoredAxis[] = one.map((category, i) => ({ category, vectors: scored[i]!.vectors }));
    const row = v(0.3, 0.3, 0.75, 0.6, 0.7, 0.6);
    const [before, after] = [matchAxes(mk('p'), row, oneScored, free(oneScored), settings), match(row)];
    const effects = axisEffects([before], [after], { before: one, after: list, exceptions: { before: [], after: [] } }, new Map([['p', trashable]]));
    // Screenshots offers it in both: no change. Accidental shots, apart now, offers it too: it joins.
    expect(effects.leaves).toEqual([]);
    expect(effects.moves).toEqual([]);
    expect(effects.joins.map((c) => [c.side, c.before.verdict, c.after.reason])).toEqual([[{ tag: 'Poor quality' }, 'none', 'Accidental shots is clutter']]);
    // Screenshots offered it all along: its caption says so, not "not suggested".
    const lists = { before: one, after: list, exceptions: { before: [], after: [] } };
    expect(axisCaption(effects.joins[0]!, lists).map((p) => p.text).join('')).toBe('Screenshots → Screenshots, Accidental shots');
    // The comparison: the Form tag pairs with both tags it was split into, named before and after.
    const input = (sc: ScoredAxis[], r = row) => ({ row: r, scored: sc, overlap: free(sc), settings, exceptions: [] });
    const c = axisComparison(input(oneScored), input(scored), ['Now', 'With the edits'], 3);
    // Its line before is another tag's, so it says which, under the side's name.
    expect(c.changed.map((x) => [x.name, x.before.split(':')[0]])).toEqual([['Screenshots tag', 'before in the Form tag'], ['Poor quality tag', 'before in the Form tag']]);
    // Each shows its tag's whole scoring with the edits, and the Form tag's before.
    expect(c.changed.map((x) => x.rows.map((r) => r.label))).toEqual([['Screenshots', 'Not a screenshot'], ['Accidental shots', 'Night lights']]);
    expect(c.changed[0]!.beforeRows.map((r) => r.label)).toEqual(['Screenshots', 'Accidental shots', 'Not a screenshot']);
    // A tag gone altogether is named, not left out.
    const noTags = list.filter((x) => x.axis !== 'form');
    const noScored: ScoredAxis[] = noTags.map((category, i) => ({ category, vectors: [v(...noTags.map((_, j) => (i === j ? 1 : 0)))] }));
    const g = axisComparison(input(oneScored), input(noScored, v(0.3, 0.3)), ['Now', 'With the edits'], 3);
    expect(g.changed.map((x) => [x.name, x.after])).toEqual([['Form tag', 'none']]);
  });
});

describe('pooling, where descriptions that overlap share a vote', () => {
  // Subjects: Tools (clutter); Views (keep: a city view, a landscape); Sights (keep: a famous landmark). Setting: Streets (neutral).
  const tools = cat('tools', 'subject', 'clutter', ['tools']);
  const views = cat('views', 'subject', 'keep', ['a city view', 'a landscape']);
  const sights = cat('sights', 'subject', 'keep', ['a famous landmark']);
  const streets = cat('streets', 'setting', 'neutral', ['a street']);
  const list = [tools, views, sights, streets];
  const width = 5;
  const poolScored: ScoredAxis[] = [
    { category: tools, vectors: [v(1, 0, 0, 0, 0)] },
    { category: views, vectors: [v(0, 1, 0, 0, 0), v(0, 0, 1, 0, 0)] },
    { category: sights, vectors: [v(0, 0, 0, 1, 0)] },
    { category: streets, vectors: [v(0, 0, 0, 0, 1)] },
  ];
  // "A city view" and "a landscape" rise and fall together (0.9); "a famous landmark" stands apart.
  const alike: Overlap = apart(width);
  alike.values[1 * width + 2] = 0.9;
  alike.values[2 * width + 1] = 0.9;
  const pooling = { ...settings, pooling: 0.02 };
  const verdict = (row: Float32Array, overlap: Overlap, s: AxisSettings) => axisOutcome(matchAxes(mk('skyline'), row, poolScored, overlap, s), list, []).verdict;
  // A skyline: "tools" 0.66 just ahead; a city view and a landscape 0.63, a landmark 0.625.
  const skyline = v(0.66, 0.63, 0.63, 0.625, 0.5);
  // The same with no landmark in it.
  const noLandmark = v(0.66, 0.63, 0.63, 0.3, 0.5);

  it('with no pooling, only the best counts: Tools is 0.03 ahead and the keepers, 0.03 behind, are not heard', () => {
    expect(verdict(skyline, alike, settings)).toBe('clutter');
    const m = matchAxes(mk('skyline'), skyline, poolScored, alike, settings);
    expect(m.subject).toMatchObject({ best: 0, lead: expect.closeTo(0.03, 5), ownScore: expect.closeTo(0.66, 5), rivalScore: expect.closeTo(0.63, 5), keeper: null });
    expect(m.subject.votes.size).toBe(0);
  });

  it('two descriptions that overlap count about once; one that stands apart adds a vote of its own', () => {
    // Views 1, the landscape 1 × (1 − 0.9) = 0.1, the landmark exp(−0.25) = 0.78: keep pools to 0.6426, within 0.02 of Tools, heard.
    const m = matchAxes(mk('skyline'), skyline, poolScored, alike, pooling);
    expect(m.subject.keeper).toMatchObject({ index: 1 });
    expect(verdict(skyline, alike, pooling)).toBe('keep');
    expect(m.subject.votes.get(1)).toBeCloseTo(1, 5);
    expect(m.subject.votes.get(2)).toBeCloseTo(0.1, 5);
    expect(m.subject.votes.get(3)).toBeCloseTo(Math.exp(-0.25), 5);
    // Without the landmark, the city view and the landscape alone: 0.63 + 0.02 × ln 1.1, not heard.
    expect(verdict(noLandmark, alike, pooling)).toBe('clutter');
    // Were they apart, two level would add 0.02 × ln 2 and be heard: the overlap is what stops them counting twice.
    expect(verdict(noLandmark, apart(width), pooling)).toBe('keep');
    // Without pooling keepers (2026-11-28): Views' best alone, 0.63, is 0.03 behind Tools' pool, not heard. Tools is still
    // too close to count against the pooled rest, so the skyline is offered by nothing either way.
    // No keepers close behind at all: only a keeper that leads keeps, so Views isn't heard however it's pooled.
    expect(matchAxes(mk('skyline'), skyline, poolScored, alike, { ...pooling, keepersCloseBehind: false }).subject.keeper).toBeNull();
    const unpooled = matchAxes(mk('skyline'), skyline, poolScored, alike, { ...pooling, poolKeepers: false });
    expect(unpooled.subject.keeper).toBeNull();
    expect(unpooled.subject.counts).toBe(false);
    expect(verdict(skyline, alike, { ...pooling, poolKeepers: false })).not.toBe('clutter');
  });

  it('the lead is between pools: clutter pooled against everything that is not clutter pooled', () => {
    const m = matchAxes(mk('skyline'), skyline, poolScored, alike, pooling);
    // Tools alone: its pool is its score.
    expect(m.subject.ownScore).toBeCloseTo(0.66, 5);
    expect(m.subject.rivalScore).toBeCloseTo(0.63 + 0.02 * Math.log(1 + 0.1 + Math.exp(-0.25)), 4);
    expect(m.subject.lead).toBeCloseTo(m.subject.ownScore - m.subject.rivalScore!, 6);
  });

  it('pools each other verdict apart when asked: the lead is over the strongest of them, not all of them together', () => {
    // Tools (clutter) 0.66; Views (keep) 0.645; Streets, here a neutral subject, 0.645. Together keep and neutral pool to
    // 0.645 + 0.02 x ln 2, within 0.02 of Tools; apart, each is 0.645 alone, 0.015 behind.
    const streetsSubject = cat('streets', 'subject', 'neutral', ['a street']);
    const place = cat('place', 'setting', 'neutral', ['p']);
    const tri: ScoredAxis[] = [tools, views, streetsSubject, place].map((category, k) => ({ category, vectors: category.descriptions.map((_, i) => v(...Array.from({ length: 5 }, (_, j) => (j === [0, 1, 3, 4][k]! + (k === 1 ? i : 0) ? 1 : 0)))) }));
    const row = v(0.66, 0.645, 0.2, 0.645, 0.3);
    const strict = { ...pooling, keepersCloseBehind: false };
    const together = matchAxes(mk('p'), row, tri, apart(5), strict);
    expect(together.subject.rivalScore).toBeCloseTo(0.645 + 0.02 * Math.log(2), 6);
    expect(together.subject.counts).toBe(false);
    const separate = matchAxes(mk('p'), row, tri, apart(5), { ...strict, poolApart: true });
    expect(separate.subject.rivalScore).toBeCloseTo(0.645, 6);
    expect(separate.subject.lead).toBeCloseTo(0.015, 6);
    // On a tie, the verdict met first: Views, the keeper.
    expect(separate.subject.rival).toBe(1);
    // Needing 0.01, Tools counts apart but not together.
    const less = { ...strict, margins: { tools: 0.01 } };
    expect(matchAxes(mk('p'), row, tri, apart(5), less).subject.counts).toBe(false);
    expect(matchAxes(mk('p'), row, tri, apart(5), { ...less, poolApart: true }).subject.counts).toBe(true);
    // The card names the rival pool's verdict.
    const two = v(0.66, 0.645, 0.645, 0.2, 0.3);
    expect(axisBreakdown(two, tri, apart(5), { ...strict, poolApart: true }, [], 3).sides[0]!.detail).toMatch(/ahead of the top 2 keeper votes/);
    expect(axisBreakdown(two, tri, apart(5), strict, [], 3).sides[0]!.detail).toMatch(/ahead of the top 2 non-clutter votes/);
  });

  it('counts only the three largest votes, so a photo nothing describes well gains little for their number', () => {
    const many = cat('many', 'subject', 'keep', ['a', 'b', 'c', 'd', 'e']);
    const lone = cat('lone', 'subject', 'clutter', ['x']);
    const place = cat('place', 'setting', 'neutral', ['p']);
    const s: ScoredAxis[] = [lone, many, place].map((category, k) => ({ category, vectors: category.descriptions.map((_, i) => v(...Array.from({ length: 7 }, (_, j) => (j === [0, 1, 6][k]! + (k === 1 ? i : 0) ? 1 : 0)))) }));
    const m = matchAxes(mk('p'), v(0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.3), s, apart(7), pooling);
    // Five level keepers: 0.6 + 0.02 × ln 3, not ln 5.
    expect(m.subject.ownScore).toBeCloseTo(0.6 + 0.02 * Math.log(3), 6);
    // Three of the five keepers' descriptions (places 1 to 5) vote; the votes also hold the clutter pool's one.
    expect([...m.subject.votes.keys()].filter((at) => at >= 1 && at <= 5)).toHaveLength(3);
    // As many as the setting says (2026-11-27): all five, or the best alone.
    const five = matchAxes(mk('p'), v(0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.3), s, apart(7), { ...pooling, pooledVotes: 5 });
    expect(five.subject.ownScore).toBeCloseTo(0.6 + 0.02 * Math.log(5), 6);
    expect([...five.subject.votes.keys()].filter((at) => at >= 1 && at <= 5)).toHaveLength(5);
    expect(matchAxes(mk('p'), v(0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.3), s, apart(7), { ...pooling, pooledVotes: 1 }).subject.ownScore).toBeCloseTo(0.6, 6);
    for (const bad of [0, 2.5, 21]) {
      expect(() => matchAxes(mk('p'), v(0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.3), s, apart(7), { ...pooling, pooledVotes: bad })).toThrow(`The votes a pool counts must be a whole number from 1 to 20 (${bad})`);
    }
  });

  it('counts only a pool’s run with Runs only: its descriptions down to the first of another verdict', () => {
    // Five clutter descriptions and one keeper; the scores, best first: clutter, clutter, keeper, clutter, clutter.
    const junk = cat('junk', 'subject', 'clutter', ['a', 'b', 'c', 'd']);
    const tag = cat('tag', 'subject', 'clutter', ['e']);
    const kid = cat('kid', 'subject', 'keep', ['k']);
    const place = cat('place', 'setting', 'neutral', ['p']);
    const list4 = [junk, tag, kid, place];
    const width = 7;
    const s: ScoredAxis[] = list4.map((category, k) => ({ category, vectors: category.descriptions.map((_, i) => v(...Array.from({ length: width }, (_, j) => (j === [0, 4, 5, 6][k]! + (k === 0 ? i : 0) ? 1 : 0)))) }));
    // a 0.70, b 0.70 (the run), k 0.69, then c 0.68, d 0.68, e 0.68 below the keeper.
    const row = v(0.7, 0.7, 0.68, 0.68, 0.68, 0.69, 0.3);
    const all = { ...pooling, pooledVotes: 4 };
    const counted = (m: ReturnType<typeof matchAxes>) => [...m.subject.votes.keys()].filter((at) => at <= 4).length;
    // Off: four clutter votes (a, b and two of those below the keeper).
    const off = matchAxes(mk('p'), row, s, apart(width), all);
    expect(counted(off)).toBe(4);
    // On: two, the run before the keeper; the keeper's own pool is the keeper alone.
    const on = matchAxes(mk('p'), row, s, apart(width), { ...all, pooledRuns: true });
    expect(counted(on)).toBe(2);
    expect(on.subject.ownScore).toBeCloseTo(0.7 + 0.02 * Math.log(2), 6);
    expect(on.subject.rivalScore).toBeCloseTo(0.69, 6);
    expect(on.subject.lead).toBeLessThan(off.subject.lead);
    // Said by verdict: four clutter votes against the keeper alone, then two.
    expect(axisBreakdown(row, s, apart(width), all, [], 3).sides[0]!.detail).toMatch(/^Top 4 clutter votes, .* ahead of Kid /);
    expect(axisBreakdown(row, s, apart(width), { ...all, pooledRuns: true }, [], 3).sides[0]!.detail).toMatch(/^Top 2 clutter votes, .* ahead of Kid /);
  });

  it('shows each description’s vote and the pools in the hover card', () => {
    const b = axisBreakdown(skyline, poolScored, alike, pooling, [], 3);
    expect(b.outcome).toBe('Kept: Views keeps (close to the top)');
    // Pooled, Tools leads by only 0.0173: too close to count, and Views is heard.
    expect(b.sides[0]!.title).toBe(`Subject: Tools, ${leadText(0.66 - (0.63 + 0.02 * Math.log(1 + 0.1 + Math.exp(-0.25))))} ahead of the top 3 non-clutter votes (pooled; needs 0.02) · too close, no say · Views close behind, keeps`);
    // Three votes against Tools: said as such (2026-11-27), not as Views alone, which read as if Views led by itself;
    // by what they are, non-clutter, since the pool on the other side would also be "top N votes".
    // Views scores as its best description, a city view, which votes 1; Sights' landmark 0.78. The landscape, Views'
    // second, votes 0.10: shown too (2026-11-27), though the card lists each category once, so all three votes show.
    expect(b.sides[0]!.rows.map((r) => [r.label, r.description, r.vote])).toEqual([['Tools', 'tools', '1.00'], ['Views', 'a city view', '1.00'], ['Views', 'a landscape', '0.10'], ['Sights', 'a famous landmark', '0.78']]);
    // No pooling, no votes.
    expect(axisBreakdown(skyline, poolScored, alike, settings, [], 3).sides[0]!.rows.map((r) => r.vote)).toEqual([null, null, null]);
  });

  it('refuses overlaps that do not fit the descriptions, and pooling below 0', () => {
    expect(() => matchAxes(mk('p'), skyline, poolScored, apart(4), settings)).toThrow("The overlaps (4) don't fit the descriptions (5)");
    expect(() => matchAxes(mk('p'), skyline, poolScored, alike, { ...settings, pooling: -0.01 })).toThrow('Pooling must be 0 or more');
  });
});

describe('how descriptions overlap over the library', () => {
  it('measures descriptions that rise and fall together as close to 1, and ones that don’t as 0', () => {
    // a and b go up and down together across the photos; c goes its own way; d is flat but for one photo.
    const rows = [v(1, 1.1, 0.2, 0), v(2, 2.1, -0.5, 0.1), v(-1, -0.9, 0.4, 0), v(0.5, 0.6, -0.1, -0.1), v(-2, -2.2, 0.1, 0)];
    const o = descriptionOverlap(rows);
    const at = (a: number, b: number) => o.values[a * o.width + b]!;
    expect(o.width).toBe(4);
    expect([0, 1, 2, 3].map((i) => at(i, i))).toEqual([1, 1, 1, 1]);
    expect(at(0, 1)).toBeGreaterThan(0.9);
    expect(at(0, 1)).toBe(at(1, 0));
    expect(at(0, 2)).toBeLessThan(0.3);
    expect([...o.values].every((x) => x >= 0 && x <= 1)).toBe(true);
  });

  it('takes off each photo’s own average first: a photo high on everything doesn’t make all descriptions alike', () => {
    // Every description moves only with the photo's overall level: once that is taken off, nothing is left in common.
    const rows = [v(1, 1, 1), v(2, 2, 2), v(-1, -1, -1), v(0.5, 0.5, 0.5)];
    const o = descriptionOverlap(rows);
    expect(o.values[0 * 3 + 1]).toBe(0);
    expect(o.values[1 * 3 + 2]).toBe(0);
  });

  it('refuses too few photos and rows of different widths', () => {
    expect(() => descriptionOverlap([v(1, 2)])).toThrow('at least two photos');
    expect(() => descriptionOverlap([v(1, 2), v(1, 2, 3)])).toThrow('different descriptions');
  });
});

// The floor, where clutter had to score clearly above "a photo", is gone (2026-11-28): it only took screenshots away.
describe('the floor, removed', () => {
  it('leaves a saved floor out of the settings and says so; a list kept with its baseline is used without it', () => {
    const saved = { scoring: 'raw', settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, baseline: 0.02 }, evened: { ...STARTING_AXIS_SETTINGS.evened, baseline: null } } };
    const { tuning, notes } = readAxisTuning(JSON.stringify(saved), AXIS_LIST.categories);
    expect(tuning).toEqual(STARTING_AXIS_TUNING);
    expect(notes).toEqual(['The raw floor is gone (2026-11-28): it only took screenshots away.']);
    // The shipped list has no baseline, and a photo's match no side for one.
    expect(AXIS_LIST.categories.some((c) => (c.axis as string) === 'baseline')).toBe(false);
    const any = { id: 'baseline', label: 'Any photo', kind: 'counterweight', axis: 'baseline', verdict: 'neutral', descriptions: ['a photo'] };
    const kept = readAxisList(JSON.stringify({ categories: [...AXIS_LIST.categories, any], exceptions: AXIS_LIST.exceptions }), AXIS_LIST);
    expect(kept.list).toEqual(AXIS_LIST);
    expect(kept.notes).toEqual(["Left out “Any photo”: it was the floor's baseline, and the floor is gone."]);
  });
});

describe("the page's saved settings, one set per scoring", () => {
  const list = AXIS_LIST.categories;

  it('starts from the starting tuning when nothing is saved, and reads back what it saved', () => {
    expect(readAxisTuning(null, list)).toEqual({ tuning: STARTING_AXIS_TUNING, notes: [] });
    // The shipped tuning names only what is in the shipped list: read back whole, nothing dropped.
    expect(readAxisTuning(JSON.stringify(STARTING_AXIS_TUNING), list)).toEqual({ tuning: STARTING_AXIS_TUNING, notes: [] });
    expect(STARTING_AXIS_TUNING.settings.raw.pooling).toBe(0.02);
    const tuning = { scoring: 'evened' as const, settings: { raw: { ...PLAIN_AXIS_SETTINGS.raw, pooling: 0.02 }, evened: { ...PLAIN_AXIS_SETTINGS.evened, descriptionWeights: { 'a selfie': 0.2 } } } };
    expect(readAxisTuning(JSON.stringify(tuning), list)).toEqual({ tuning, notes: [] });
  });

  it('reads settings saved before evening out as the raw ones, with no pooling or floor, and says so', () => {
    const old = { subject: { minScore: 0, margin: 0.04 }, setting: { minScore: 0, margin: 0.02 }, form: { minScore: 0, margin: 0.02 }, margins: { repairs: 0.04 }, categoryWeights: {}, descriptionWeights: { 'a selfie': 0.01 } };
    const { tuning, notes } = readAxisTuning(JSON.stringify(old), list);
    // The evened-out ones start as shipped (plain until 2026-11-26, when the page's were shipped).
    // Trips came later (2026-11-26): off, with the rules to start with. The votes a pool counts (2026-11-27): the 3 it always was.
    // Directions taken out (2026-11-28): none. What stops a tag (2026-12-01): nothing. The sharpness check (2026-12-08): off.
    expect(tuning).toEqual({ scoring: 'raw', settings: { raw: { ...old, pooling: 0, pooledVotes: 3, pooledRuns: false, poolApart: false, poolKeepers: true, keepersCloseBehind: true, trips: STARTING_TRIP_SETTINGS, tripRules: STARTING_TRIP_RULES.raw, removed: [], faces: FACE_VOTE_OFF, tagStoppers: {}, sharpness: SHARPNESS_CHECK_OFF }, evened: STARTING_AXIS_SETTINGS.evened } });
    expect(notes).toEqual(['The settings were saved before evening out came to subject and setting: they are the raw settings now, and the evened-out ones start afresh.']);
    // Saved with the tags not offering alone, a switch removed 2026-11-30: they offer on their own again, and it says so.
    const off = { scoring: 'raw', settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, checksAlone: false }, evened: STARTING_AXIS_SETTINGS.evened } };
    const read = readAxisTuning(JSON.stringify(off), AXIS_LIST.categories);
    expect(read.tuning.settings.raw).not.toHaveProperty('checksAlone');
    expect(read.notes).toContain('The raw tags offer on their own again: the switch is gone (2026-11-30), as off it gutted Screenshots.');
    // Saved with a number of votes: kept; one that can't be: refused.
    const saved = { scoring: 'raw', settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, pooledVotes: 5 }, evened: STARTING_AXIS_SETTINGS.evened } };
    expect(readAxisTuning(JSON.stringify(saved), AXIS_LIST.categories).tuning.settings.raw.pooledVotes).toBe(5);
    // Runs only (2026-11-27): off when saved before it came, kept when saved, refused when not true or false.
    expect(readAxisTuning(JSON.stringify(saved), AXIS_LIST.categories).tuning.settings.raw.pooledRuns).toBe(false);
    const runs = { ...saved, settings: { ...saved.settings, raw: { ...saved.settings.raw, pooledRuns: true } } };
    expect(readAxisTuning(JSON.stringify(runs), AXIS_LIST.categories).tuning.settings.raw.pooledRuns).toBe(true);
    expect(() => readAxisTuning(JSON.stringify({ ...saved, settings: { ...saved.settings, raw: { ...saved.settings.raw, pooledRuns: 'yes' } } }), AXIS_LIST.categories)).toThrow('The saved settings have no true or false for runs only, in pooling');
    expect(() => readAxisTuning(JSON.stringify({ ...saved, settings: { ...saved.settings, raw: { ...saved.settings.raw, pooledVotes: 0 } } }), AXIS_LIST.categories)).toThrow('The saved settings have no whole number from 1 to 20 for the votes a pool counts');
  });

  it('reads the directions taken out of every fingerprint, nothing when saved before they came, and refuses ones it cannot use', () => {
    const writing = { label: 'Writing', toward: ['a photo with writing on it'], away: ['a photo'], strength: 0.5 };
    const saved = (raw: unknown, evened: unknown = []) => JSON.stringify({ scoring: 'raw', settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, removed: raw }, evened: { ...STARTING_AXIS_SETTINGS.evened, removed: evened } } });
    expect(readAxisTuning(saved([writing]), list).tuning.settings.raw.removed).toEqual([writing]);
    expect(STARTING_AXIS_SETTINGS.raw.removed).toEqual([]);
    expect(() => readAxisTuning(saved([{ ...writing, away: [] }]), list)).toThrow('Writing needs descriptions in "toward" and in "away"');
    expect(() => readAxisTuning(saved([{ ...writing, strength: 1.5 }]), list)).toThrow('The strength of Writing must be from 0 to 1');
    expect(() => readAxisTuning(saved([writing, writing]), list)).toThrow('Two directions taken out share a label');
    expect(() => readAxisTuning(saved('writing'), list)).toThrow('"removed" must be a list');
    // Evened-out scores are worked out over the library before anything could be taken out.
    expect(() => readAxisTuning(saved([], [writing]), list)).toThrow('Directions can only be taken out of raw scores');
    expect(removedWords([writing, { ...writing, label: 'Screens', toward: ['a phone screen'] }])).toEqual(['a photo with writing on it', 'a photo', 'a phone screen']);
    expect(removedPart([])).toBe('');
    expect(removedPart([writing])).toBe(', taken out: Writing (0.5)');
  });

  it('reads the face vote, off when saved before it came, and refuses one it cannot use', () => {
    const vote = { weight: 1.5, fullAt: 0.06, minCertainty: 0.9, minSize: 0.02, maxCut: 0.2, minFacing: 0.4, notAgainst: ['repairs'] };
    const saved = (raw: unknown, evened: unknown = FACE_VOTE_OFF) => JSON.stringify({ scoring: 'raw', settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, faces: raw }, evened: { ...STARTING_AXIS_SETTINGS.evened, faces: evened } } });
    expect(readAxisTuning(saved(vote), list).tuning.settings.raw.faces).toEqual(vote);
    // Shipped on since 2026-12-05 (the developer page's, lab ship01): the Categories tab sorts with the faces the analysis finds.
    expect(STARTING_AXIS_SETTINGS.raw.faces.weight).toBeGreaterThan(0);
    expect(faceVoteProblem(STARTING_AXIS_SETTINGS.raw.faces)).toBeNull();
    expect(FACE_VOTE_OFF.weight).toBe(0);
    const before = JSON.parse(saved(vote)) as { settings: { raw: Record<string, unknown> } };
    delete before.settings.raw.faces;
    expect(readAxisTuning(JSON.stringify(before), list).tuning.settings.raw.faces).toEqual(FACE_VOTE_OFF);
    expect(() => readAxisTuning(saved({ ...vote, minCertainty: 2 }), list)).toThrow('The saved raw face vote can\'t be used: the face vote’s minimum certainty must be from 0 to 1');
    expect(() => readAxisTuning(saved({ ...vote, fullAt: 0.01 }), list)).toThrow('size for the whole vote must be from its minimum size to 1');
    // A vote saved before the minimum facing came counts faces turned any way.
    const { minFacing: _, ...older } = vote;
    expect(readAxisTuning(saved(older), list).tuning.settings.raw.faces).toEqual({ ...vote, minFacing: 0 });
    // Saved before what it doesn't count against came (2026-11-29): it counts against everything; an id no longer in the list is dropped, and said.
    const { notAgainst: __, ...unlisted } = vote;
    expect(readAxisTuning(saved(unlisted), list).tuning.settings.raw.faces).toEqual({ ...vote, notAgainst: [] });
    const gone = readAxisTuning(saved({ ...vote, notAgainst: ['repairs', 'nothing'] }), list);
    expect(gone.tuning.settings.raw.faces.notAgainst).toEqual(['repairs']);
    expect(gone.notes).toContain("Dropped “nothing” from what the raw face vote doesn't count against, no longer in the list.");
    expect(() => readAxisTuning(saved({ ...vote, notAgainst: 'repairs' }), list)).toThrow('must be a list of ids');
    expect(() => readAxisTuning(saved({ ...vote, minFacing: 1.5 }), list)).toThrow('minimum facing must be from 0 to 1');
    expect(() => readAxisTuning(saved({ ...vote, weight: -1 }), list)).toThrow('weight must be from 0 to 5');
    expect(() => readAxisTuning(saved(FACE_VOTE_OFF, vote), list)).toThrow('The face vote works on raw scores only');
  });

  it('drops weights for what is no longer in the list, naming each', () => {
    const saved = { scoring: 'raw', settings: { raw: { ...PLAIN_AXIS_SETTINGS.raw, descriptionWeights: { tools: 0.01 } }, evened: PLAIN_AXIS_SETTINGS.evened } };
    const { tuning, notes } = readAxisTuning(JSON.stringify(saved), list);
    expect(tuning.settings.raw).toEqual(PLAIN_AXIS_SETTINGS.raw);
    expect(notes).toEqual(['Dropped the raw weight for “tools”, no longer in the list.']);
    expect(() => readAxisTuning(JSON.stringify({ scoring: 'raw', settings: { raw: { ...PLAIN_AXIS_SETTINGS.raw, pooling: 'x' } } }), list)).toThrow('no number for pooling');
  });

  it('reads back trips and their rules; drops rules for what is no longer in the list, and refuses settings out of range', () => {
    const trips = { ...STARTING_TRIP_SETTINGS, on: true, awayPhotos: 5, timeZones: false };
    const tuning = { scoring: 'raw' as const, settings: { raw: { ...STARTING_AXIS_SETTINGS.raw, trips, tripRules: { products: 'keep' as const, signs: 0.04 } }, evened: STARTING_AXIS_SETTINGS.evened } };
    expect(readAxisTuning(JSON.stringify(tuning), list)).toEqual({ tuning, notes: [] });
    const gone = { ...tuning, settings: { ...tuning.settings, raw: { ...tuning.settings.raw, tripRules: { tools: 'keep', signs: 0.04 } } } };
    const read = readAxisTuning(JSON.stringify(gone), list);
    expect(read.tuning.settings.raw.tripRules).toEqual({ signs: 0.04 });
    expect(read.notes).toEqual(['Dropped the trip rule for “tools”, no longer in the list.']);
    const saved = (raw: object) => JSON.stringify({ scoring: 'raw', settings: { raw: { ...tuning.settings.raw, ...raw } } });
    expect(() => readAxisTuning(saved({ trips: { ...trips, awayShare: 2 } }), list)).toThrow("The saved raw trip settings can't be used");
    expect(() => readAxisTuning(saved({ trips: { ...trips, on: 'yes' } }), list)).toThrow('no true or false for trips');
    expect(() => readAxisTuning(saved({ tripRules: { signs: -0.01 } }), list)).toThrow('trip lead of signs is below 0');
    expect(() => readAxisTuning(saved({ tripRules: { signs: 'always' } }), list)).toThrow('no number for the trip lead of signs');
  });

  it('starts trips off, with rules only for clutter categories of the shipped list', () => {
    for (const scoring of ['raw', 'evened'] as const) {
      expect(STARTING_AXIS_SETTINGS[scoring].trips.on).toBe(false);
      for (const id of Object.keys(STARTING_TRIP_RULES[scoring])) expect(list.find((c) => c.id === id)?.verdict, id).toBe('clutter');
    }
  });
});

describe('editing subjects and settings', () => {
  it('switches axis and verdict, its kind following the verdict, and adds at the end of its axis', () => {
    let draft = draftOf(categories);
    draft = setVerdict(draft, 'shops', 'clutter');
    draft = setAxis(draft, 'repairs', 'setting');
    draft = addAxisCategory(draft, 'Faces', 'subject', 'keep');
    const { list } = listOf(draft);
    expect(list.map((c) => [c.id, (c as AxisCategory).axis, (c as AxisCategory).verdict, c.kind])).toEqual([
      ['products', 'subject', 'clutter', 'clutter'],
      ['people', 'subject', 'keep', 'counterweight'],
      ['repairs', 'setting', 'clutter', 'clutter'],
      ['shops', 'setting', 'clutter', 'clutter'],
      ['museums', 'setting', 'keep', 'counterweight'],
      ['carparks', 'setting', 'clutter', 'clutter'],
      ['food', 'subject', 'neutral', 'counterweight'],
      // At the end of the subjects as they are: after Food, the last subject.
      ['custom-faces', 'subject', 'keep', 'counterweight'],
    ]);
    expect(listChanges(categories, list)).toEqual(['Repairs is now a setting', 'Shops is now clutter', 'Added subject Faces (keep)']);
  });

  it('gives a form clutter or neutral only: forms are a system apart, where keep means nothing', () => {
    expect(verdictsFor('subject')).toEqual(['clutter', 'keep', 'neutral']);
    expect(verdictsFor('setting')).toEqual(['clutter', 'keep', 'neutral']);
    expect(verdictsFor('form')).toEqual(['clutter', 'neutral']);
    // The picker offers what the axis allows, and a verdict it doesn't allow while it is still there.
    expect(verdictChoices('form', 'neutral')).toEqual(['clutter', 'neutral']);
    expect(verdictChoices('form', 'keep')).toEqual(['clutter', 'neutral', 'keep']);
    // A keeper made a form is named at Save, not put right silently; and a kept list with a keep form is refused.
    const draft = setAxis(draftOf(categories), 'people', 'form');
    expect(draftProblems(draft)).toContain('People is a form, which offers a photo or holds others back, apart from subjects and settings: make it clutter or neutral.');
    expect(readAxisList(JSON.stringify({ categories: listOf(draft).list, exceptions: [] }), { categories, exceptions: [] }).notes[0]).toContain('People is a form');
  });

  it('puts each form in a tag, keeps it through saving, and says what moved between tags', () => {
    const shots = { ...cat('screenshots', 'form', 'clutter', ['a phone screenshot']), tag: 'Screenshots' };
    const notShots = { ...cat('photos', 'form', 'neutral', ['a photo of a room']), tag: 'Screenshots' };
    const withForms = [...categories, shots, notShots];
    let draft = draftOf(withForms);
    expect(draftTags(draft)).toEqual(['Screenshots']);
    // A subject made a form joins the list's first tag; a new name starts a tag of its own; a new form joins the list's first.
    draft = setAxis(draft, 'repairs', 'form');
    draft = setTag(draft, 'repairs', 'Poor quality');
    draft = addAxisCategory(draft, 'Night', 'form', 'neutral');
    expect(draft.filter((c) => c.axis === 'form').map((c) => [c.id, c.tag])).toEqual([['repairs', 'Poor quality'], ['screenshots', 'Screenshots'], ['photos', 'Screenshots'], ['custom-night', 'Poor quality']]);
    // A tag named when adding: the new form goes there; a new name starts a tag.
    const named = addAxisCategory(draft, 'Sharp', 'form', 'neutral', ' Screenshots ');
    expect(named.find((c) => c.id === 'custom-sharp')!.tag).toBe('Screenshots');
    expect(addAxisCategory(draft, 'Memes', 'form', 'clutter', 'Forwarded').find((c) => c.id === 'custom-memes')!.tag).toBe('Forwarded');
    expect(draftTags(addAxisCategory(draft, 'Memes', 'form', 'clutter', 'Forwarded'))).toContain('Forwarded');
    expect(draftSections(draft, { subject: 'S', setting: 'T' }).map((x) => [x.key, x.categories.map((c) => c.id)])).toEqual([
      ['subject', ['products', 'people', 'food']],
      ['setting', ['shops', 'museums', 'carparks']],
      ['tag Poor quality', ['repairs', 'custom-night']],
      ['tag Screenshots', ['screenshots', 'photos']],
    ]);
    const { list } = listOf(draft);
    expect(list.find((c) => c.id === 'repairs')).toMatchObject({ axis: 'form', tag: 'Poor quality' });
    // Only forms carry a tag.
    expect(list.find((c) => c.id === 'products')).not.toHaveProperty('tag');
    expect(listChanges(withForms, list)).toEqual(['Repairs is now in the Poor quality tag', 'Added Night (neutral) in the Poor quality tag']);
    expect(listChanges(withForms, listOf(setTag(draftOf(withForms), 'photos', 'Other')).list)).toEqual(['Photos is now in the Other tag']);
    expect(isShipped(listOf(setTag(draftOf(withForms), 'photos', 'Other')).list, withForms)).toBe(false);
    // A tag with no name is named at Save; only a form can be put in a tag.
    expect(draftProblems(setTag(draftOf(withForms), 'photos', ' '))).toContain('Photos has no tag: name the tag it is in.');
    expect(() => setTag(draftOf(withForms), 'products', 'X')).toThrow('only forms are in a tag');
    // A list kept before tags: its forms are in one tag, as they competed before; a tag on a subject is refused.
    const legacy = readAxisList(JSON.stringify({ categories: [...categories, cat('screenshots', 'form', 'clutter', ['a phone screenshot']), cat('photos', 'form', 'neutral', ['a photo of a room'])], exceptions: [] }), { categories, exceptions: [] });
    expect([legacy.notes, tagsOf(legacy.list.categories)]).toEqual([[], [DEFAULT_TAG]]);
    const odd = readAxisList(JSON.stringify({ categories: categories.map((c) => (c.id === 'products' ? { ...c, tag: 'X' } : c)), exceptions: [] }), { categories, exceptions: [] });
    expect(odd.notes[0]).toContain('isn’t a list of subjects and settings');
    // A list kept while tags were called checks (until 2026-12-03): each form's check is its tag, and nothing is said.
    const asChecks = readAxisList(JSON.stringify({ categories: [...categories, { ...cat('screenshots', 'form', 'clutter', ['a phone screenshot']), check: 'Screenshots' }, { ...cat('accidental', 'form', 'clutter', ['a blurry photo']), check: 'Quality' }], exceptions: [] }), { categories, exceptions: [] });
    expect([asChecks.notes, tagsOf(asChecks.list.categories)]).toEqual([[], ['Screenshots', 'Quality']]);
    expect(asChecks.list.categories.find((c) => c.id === 'screenshots')).not.toHaveProperty('check');
    // A check on a subject is refused, as a tag is.
    expect(readAxisList(JSON.stringify({ categories: categories.map((c) => (c.id === 'products' ? { ...c, check: 'X' } : c)), exceptions: [] }), { categories, exceptions: [] }).notes[0]).toContain('isn’t a list of subjects and settings');
  });

  it('names what must be put right: both axes, some clutter, and exceptions that name what is there', () => {
    expect(draftProblems(draftOf([products, people]))).toEqual(['The list needs at least one setting.']);
    expect(draftProblems(draftOf([people, museums]))).toEqual(['The list needs at least one clutter category.']);
    const draft = draftOf(categories);
    expect(exceptionProblems(draft, [{ subject: 'repairs', setting: 'museums', verdict: 'clutter' }])).toEqual([]);
    expect(exceptionProblems(draft, [{ subject: 'gone', setting: 'museums', verdict: 'clutter' }])).toEqual(['An exception names a subject no longer in the list (gone in Museums).']);
    expect(exceptionProblems(draft, [{ subject: 'repairs', setting: 'people', verdict: 'keep' }])).toEqual(['An exception names a setting no longer in the list (Repairs in People).']);
    expect(exceptionProblems(draft, [{ subject: 'repairs', setting: 'museums', verdict: 'clutter' }, { subject: 'repairs', setting: 'museums', verdict: 'keep' }])).toEqual(['Repairs in Museums has two exceptions.']);
  });

  it('says how the exceptions change', () => {
    const from: PairException[] = [{ subject: 'repairs', setting: 'museums', verdict: 'clutter' }, { subject: 'products', setting: 'shops', verdict: 'keep' }];
    const to: PairException[] = [{ subject: 'repairs', setting: 'museums', verdict: 'keep' }, { subject: 'people', setting: 'carparks', verdict: 'clutter' }];
    expect(exceptionChanges(from, to, categories)).toEqual(['Exception Repairs in Museums is now keep', 'Added exception: People in Carparks → clutter', 'Removed exception: Products in Shops']);
  });

  it('names every category that can offer a photo: the clutter ones, and a side only a clutter exception makes offer', () => {
    const clutter = ['products', 'repairs', 'carparks'];
    expect(offeringCategories(categories, []).map((c) => c.id)).toEqual(clutter);
    // People (keep) in Shops (neutral): offered as People, the subject, in the list's order.
    expect(offeringCategories(categories, [{ subject: 'people', setting: 'shops', verdict: 'clutter' }]).map((c) => c.id)).toEqual(['products', 'people', 'repairs', 'carparks']);
    // People in Carparks: offered as Carparks, already clutter; a keep exception, or one naming what isn't there, offers nothing.
    expect(offeringCategories(categories, [{ subject: 'people', setting: 'carparks', verdict: 'clutter' }]).map((c) => c.id)).toEqual(clutter);
    expect(offeringCategories(categories, [{ subject: 'people', setting: 'shops', verdict: 'keep' }, { subject: 'gone', setting: 'shops', verdict: 'clutter' }]).map((c) => c.id)).toEqual(clutter);
  });

  it('keeps the edited list in this browser, or nothing when it is the shipped one, and refuses one it can’t use', () => {
    expect(saveAxisList(AXIS_LIST, AXIS_LIST)).toBeNull();
    const edited = { categories: AXIS_LIST.categories, exceptions: [{ subject: 'repairs', setting: 'heritage', verdict: 'clutter' as const }] };
    expect(readAxisList(saveAxisList(edited, AXIS_LIST), AXIS_LIST)).toEqual({ list: edited, notes: [] });
    expect(readAxisList(null, AXIS_LIST)).toEqual({ list: AXIS_LIST, notes: [] });
    expect(readAxisList('[1]', AXIS_LIST).notes[0]).toContain('it isn’t a list of subjects and settings');
    expect(readAxisList(JSON.stringify({ categories: [people], exceptions: [] }), AXIS_LIST).notes[0]).toContain('The list needs at least one setting.');
    const badException = { categories: AXIS_LIST.categories, exceptions: [{ subject: 'gone', setting: 'heritage', verdict: 'keep' }] };
    expect(readAxisList(JSON.stringify(badException), AXIS_LIST).notes[0]).toContain('An exception names a subject no longer in the list');
  });
});
