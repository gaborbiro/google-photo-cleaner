import { describe, expect, it } from 'vitest';
import { apart, kindOf, matchAxes, PLAIN_AXIS_SETTINGS, type AxisCategory, type ScoredAxis } from '../../src/app/search/clutterAxes';
import { labelParts, OTHER_KIND, saveLabels, scoreLabels, withDuplicates, type KeptLabel } from '../../src/app/search/clutterLabels';
import { AGENT, answered, answerOf, bookFromKept, buttonAnswer, cleared, drawnAtRandom, emptyBook, labelsOf, loadBook, readBook, saveBook, YOU, type LabelBook } from '../../src/app/search/labelBook';
import { answerCaption, anyFilter, copiedGroups, copyCaption, dayOf, dayOptions, kindNamer, kindOptions, readRun, reviewKeys, reviewLine, runButtons, saveRun, stillToReview, topOptions, whoOptions, zoomLabel } from '../../src/app/search/labelReview';

const v = (...xs: number[]) => Float32Array.from(xs);
const cat = (id: string, axis: 'subject' | 'setting' | 'form', verdict: 'clutter' | 'keep' | 'neutral', descriptions: string[]): AxisCategory => ({ id, label: id[0]!.toUpperCase() + id.slice(1), kind: kindOf(verdict), axis, verdict, descriptions });
// Subjects: Products, Receipts (clutter), People (keep). Setting: Shops (neutral). Form: Screenshots (clutter), Photos (neutral).
const list = [cat('products', 'subject', 'clutter', ['a price tag']), cat('receipts', 'subject', 'clutter', ['a receipt']), cat('people', 'subject', 'keep', ['a selfie']), cat('shops', 'setting', 'neutral', ['inside a shop']), cat('screenshots', 'form', 'clutter', ['a phone screenshot']), cat('photos', 'form', 'neutral', ['a photo'])];
const scored: ScoredAxis[] = list.map((category, i) => ({ category, vectors: [v(...list.map((_, j) => (i === j ? 1 : 0)))] }));
const match = (key: string, row: Float32Array) => matchAxes(key, row, scored, apart(6), PLAIN_AXIS_SETTINGS.raw);
const rows: [string, Float32Array][] = [
  ['tag', v(0.7, 0.3, 0.3, 0.6, 0.3, 0.6)], // offered: Products
  ['till', v(0.3, 0.7, 0.3, 0.6, 0.3, 0.6)], // offered: Receipts
  ['selfie', v(0.3, 0.3, 0.7, 0.6, 0.3, 0.6)], // kept by People
  ['shot', v(0.3, 0.3, 0.3, 0.6, 0.7, 0.4)], // offered: Screenshots, by form
  ['vague', v(0.5, 0.49, 0.3, 0.6, 0.3, 0.6)], // offered: Products
  ['blur', v(0.4, 0.3, 0.39, 0.6, 0.3, 0.6)], // not offered: Products too close to People
];
const matches = rows.map(([k, r]) => match(k, r));
const photos = new Map(rows.map(([k]) => [k, { eligible: true, approved: false }]));

// Times in this computer's time zone (the tests run in California's): 27 and 28 Nov 2026.
const nov27 = new Date(2026, 10, 27, 9, 5).getTime();
const nov28 = new Date(2026, 10, 28, 14, 30).getTime();

describe('the label book: every labeller’s latest answers, and the random draw apart', () => {
  it('keeps the latest answer for a photo, with where and when it was given, whichever screen gave it', () => {
    let book = answered(emptyBook(), YOU, 'tag', { verdict: 'clutter', kind: 'products' }, 'random', nov27);
    book = drawnAtRandom(book, YOU, ['tag']);
    // Answered again later in Results: that answer holds, and the photo stays a random one.
    book = answered(book, YOU, 'tag', { verdict: 'keep', kind: null }, 'results', nov28);
    expect(answerOf(book, YOU, 'tag')).toEqual({ verdict: 'keep', kind: null, at: nov28, via: 'results' });
    expect(labelsOf(book, YOU)).toEqual({ tag: { verdict: 'keep', kind: null, random: true } });
    // Unsure and taste never have a kind.
    expect(() => answered(book, YOU, 'tag', { verdict: 'unsure', kind: 'products' }, 'review', nov28)).toThrow('can’t have a kind');
  });

  it('keeps each labeller’s answers to itself: the agent’s never replace yours', () => {
    let book = answered(emptyBook(), YOU, 'tag', { verdict: 'keep', kind: null }, 'edge', nov27);
    book = answered(book, AGENT, 'tag', { verdict: 'clutter', kind: 'products' }, 'lab', nov28);
    book = drawnAtRandom(book, AGENT, ['tag']);
    expect(labelsOf(book, YOU)).toEqual({ tag: { verdict: 'keep', kind: null } });
    expect(labelsOf(book, AGENT)).toEqual({ tag: { verdict: 'clutter', kind: 'products', random: true } });
    expect(labelsOf(book, 'friend')).toEqual({});
  });

  it('clears an answer, leaving the photo in the random draw; draws each photo once', () => {
    let book = drawnAtRandom(answered(emptyBook(), YOU, 'tag', { verdict: 'keep', kind: null }, 'random', nov27), YOU, ['tag', 'till']);
    book = cleared(book, YOU, 'tag');
    expect(labelsOf(book, YOU)).toEqual({});
    expect(book.labellers[YOU]!.drawn).toEqual(['tag', 'till']);
    expect(cleared(book, YOU, 'tag')).toBe(book);
    // Drawn again: no change; answered again: random again.
    expect(drawnAtRandom(book, YOU, ['till', 'tag'])).toBe(book);
    expect(labelsOf(answered(book, YOU, 'tag', { verdict: 'clutter', kind: null }, 'results', nov28), YOU)).toEqual({ tag: { verdict: 'clutter', kind: null, random: true } });
  });

  it('answers from a button with the verdict alone, keeping the kind given before when the verdict is the same', () => {
    const earlier = { verdict: 'keep' as const, kind: 'people', at: nov27, via: 'edge' as const };
    expect(buttonAnswer(earlier, 'keep')).toEqual({ verdict: 'keep', kind: 'people' });
    expect(buttonAnswer(earlier, 'clutter')).toEqual({ verdict: 'clutter', kind: null });
    expect(buttonAnswer(earlier, 'unsure')).toEqual({ verdict: 'unsure', kind: null });
    expect(buttonAnswer(undefined, 'keep')).toEqual({ verdict: 'keep', kind: null });
  });

  it('carries every label kept before it over: answers, random photos, and where they were answered as far as can be told', () => {
    const user: Record<string, KeptLabel> = {
      tag: { verdict: 'clutter', kind: 'products', random: true, reviewed: true }, // answered again in Review my random labels
      till: { verdict: 'keep', kind: null, random: true },
      selfie: { verdict: 'keep', kind: 'people' },
      shot: { verdict: 'taste', kind: null },
    };
    const agent: Record<string, KeptLabel> = { tag: { verdict: 'keep', kind: 'people', random: true }, blur: { verdict: 'clutter', kind: OTHER_KIND } };
    const book = bookFromKept(saveLabels(user), saveLabels(agent));
    expect(book.labellers[YOU]).toEqual({
      answers: {
        tag: { verdict: 'clutter', kind: 'products', at: null, via: 'review' },
        till: { verdict: 'keep', kind: null, at: null, via: 'random' },
        selfie: { verdict: 'keep', kind: 'people', at: null, via: 'edge' },
        shot: { verdict: 'taste', kind: null, at: null, via: 'edge' },
      },
      drawn: ['tag', 'till'],
    });
    expect(book.labellers[AGENT]).toEqual({ answers: { tag: { verdict: 'keep', kind: 'people', at: null, via: 'lab' }, blur: { verdict: 'clutter', kind: OTHER_KIND, at: null, via: 'lab' } }, drawn: ['tag'] });
    // The labels as the scores read them are the same as before.
    const { reviewed: _, ...tag } = user.tag!;
    expect(labelsOf(book, YOU)).toEqual({ ...user, tag });
    expect(labelsOf(book, AGENT)).toEqual(agent);
    // Nothing kept: an empty book.
    expect(bookFromKept(null, null)).toEqual(emptyBook());
    // Kept labels that can't be read are refused, not dropped.
    expect(() => bookFromKept('{"x":{"verdict":"maybe","kind":null}}', null)).toThrow('can’t be read');
  });

  it('keeps the book and reads it back, refusing what it can’t read; made from the old labels only when there is none', () => {
    const book = drawnAtRandom(answered(answered(emptyBook(), YOU, 'tag', { verdict: 'keep', kind: null }, 'results', nov28), AGENT, 'till', { verdict: 'unsure', kind: null }, 'lab', nov27), YOU, ['tag']);
    expect(readBook(saveBook(book))).toEqual(book);
    expect(loadBook(saveBook(book), saveLabels({ selfie: { verdict: 'keep', kind: null } }), null)).toEqual(book);
    expect(loadBook(null, saveLabels({ selfie: { verdict: 'keep', kind: null } }), null).labellers[YOU]!.answers.selfie).toEqual({ verdict: 'keep', kind: null, at: null, via: 'edge' });
    const broken = (b: unknown) => () => readBook(JSON.stringify(b));
    expect(broken({ labellers: {} })).toThrow('not a label book of version 1');
    expect(broken({ version: 1 })).toThrow('no labellers');
    expect(broken({ version: 1, labellers: { you: { answers: {}, drawn: [1] } } })).toThrow('you\'s labels');
    expect(broken({ version: 1, labellers: { you: { answers: { tag: { verdict: 'keep', kind: null, at: 'today', via: 'edge' } }, drawn: [] } } })).toThrow('you\'s answer for tag');
    expect(broken({ version: 1, labellers: { you: { answers: { tag: { verdict: 'keep', kind: null, at: null, via: 'somewhere' } }, drawn: [] } } })).toThrow('you\'s answer for tag');
    expect(broken({ version: 1, labellers: { you: { answers: { tag: { verdict: 'unsure', kind: 'products', at: null, via: 'edge' } }, drawn: [] } } })).toThrow('gives a kind to unsure');
  });

  it('counts a label given in Results in the scores, and in the random ones when the photo was drawn at random', () => {
    // tag (offered) drawn at random and answered clutter; selfie (kept) answered keep while browsing.
    let book = drawnAtRandom(answered(emptyBook(), YOU, 'tag', { verdict: 'clutter', kind: 'products' }, 'random', nov27), YOU, ['tag']);
    book = answered(book, YOU, 'vague', { verdict: 'clutter', kind: 'products' }, 'edge', nov27);
    const before = labelsOf(book, YOU);
    expect(scoreLabels(matches, list, [], photos, before)).toMatchObject({ offered: 2, wrong: 0 });
    // A keeper found offered in Results: all labels' precision worsens; the random ones' doesn't (vague wasn't drawn).
    const browsed = labelsOf(answered(book, YOU, 'vague', buttonAnswer(answerOf(book, YOU, 'vague'), 'keep'), 'results', nov28), YOU);
    expect(scoreLabels(matches, list, [], photos, browsed)).toMatchObject({ offered: 2, wrong: 1 });
    expect(scoreLabels(matches, list, [], photos, labelParts(browsed).random)).toMatchObject({ offered: 1, wrong: 0 });
    // The random photo answered again in Results: its newer answer counts in the random ones too.
    const again = labelsOf(answered(book, YOU, 'tag', { verdict: 'keep', kind: null }, 'results', nov28), YOU);
    expect(scoreLabels(matches, list, [], photos, labelParts(again).random)).toMatchObject({ offered: 1, wrong: 1 });
  });
});

describe('Review labels: answers found again by who, how, where, when and what', () => {
  let book: LabelBook = emptyBook();
  book = answered(book, YOU, 'tag', { verdict: 'clutter', kind: null }, 'edge', nov27); // no kind, offered
  book = answered(book, YOU, 'till', { verdict: 'unsure', kind: null }, 'random', nov28);
  book = answered(book, YOU, 'selfie', { verdict: 'clutter', kind: null }, 'results', nov28); // no kind, missed
  book = answered(book, YOU, 'shot', { verdict: 'taste', kind: null }, 'review', nov27);
  book = answered(book, YOU, 'vague', { verdict: 'keep', kind: 'products' }, 'edge', nov28);
  book = drawnAtRandom(book, YOU, ['till', 'vague']);
  // An answer from before dates were kept.
  book = { ...book, labellers: { ...book.labellers, [YOU]: { ...book.labellers[YOU]!, answers: { ...book.labellers[YOU]!.answers, blur: { verdict: 'clutter', kind: 'products', at: null, via: 'edge' } } } } };
  book = answered(book, AGENT, 'selfie', { verdict: 'keep', kind: 'people' }, 'lab', nov28);
  const find = (filter: Partial<ReturnType<typeof anyFilter>>, p = photos) => reviewKeys(book, { ...anyFilter(), ...filter }, matches, list, [], p);

  it('finds every labelled photo in library order, only those that may be trashed', () => {
    expect(find({})).toEqual(['tag', 'till', 'selfie', 'shot', 'vague', 'blur']);
    expect(find({}, new Map([...photos, ['till', { eligible: false, approved: false }], ['shot', { eligible: true, approved: true }]]))).toEqual(['tag', 'selfie', 'vague', 'blur']);
    expect(find({ who: AGENT })).toEqual(['selfie']);
  });

  it('by the day answered, in this computer’s time zone, and those with no date', () => {
    expect(dayOf(nov28)).toBe('2026-11-28');
    expect(dayOf(new Date(2026, 10, 28, 23, 59).getTime())).toBe('2026-11-28');
    expect(find({ day: '2026-11-28' })).toEqual(['till', 'selfie', 'vague']);
    expect(find({ day: '2026-11-27' })).toEqual(['tag', 'shot']);
    expect(find({ day: 'undated' })).toEqual(['blur']);
    // Newest first, with how many answers each holds; no date last.
    expect(dayOptions(book, YOU)).toEqual([
      { value: 'any', label: 'Any day' },
      { value: '2026-11-28', label: 'Sat 28 Nov 2026 (3)' },
      { value: '2026-11-27', label: 'Fri 27 Nov 2026 (2)' },
      { value: 'undated', label: 'No date: answered before dates were kept (1)' },
    ]);
    expect(dayOptions(book, AGENT).map((o) => o.value)).toEqual(['any', '2026-11-28']);
  });

  it('by how the photo was drawn and where it was answered', () => {
    expect(find({ drawn: 'random' })).toEqual(['till', 'vague']);
    expect(find({ drawn: 'other' })).toEqual(['tag', 'selfie', 'shot', 'blur']);
    expect(find({ via: 'results' })).toEqual(['selfie']);
    expect(find({ via: 'edge', drawn: 'random' })).toEqual(['vague']);
  });

  it('by answer and kind, what the list does now, and the AI’s top subject or setting: the old Label again… lists among them', () => {
    // Label again: unsure or taste, and clutter with no kind that nothing offers.
    expect([...find({ answer: 'unsure' }), ...find({ answer: 'taste' })]).toEqual(['till', 'shot']);
    expect(find({ answer: 'clutter', kind: 'none', offered: 'not-offered' })).toEqual(['selfie']);
    // Label these again: a kind and verdict.
    expect(find({ answer: 'keep', kind: 'products' })).toEqual(['vague']);
    expect(find({ kind: 'products' })).toEqual(['vague', 'blur']);
    // Keepers offered: the photos the list gets wrong now.
    expect(find({ answer: 'keep', offered: 'offered' })).toEqual(['vague']);
    // By the AI's best subject (whatever the answer), or setting.
    expect(find({ top: 'people' })).toEqual(['selfie']);
    expect(find({ top: 'shops' })).toEqual(['tag', 'till', 'selfie', 'shot', 'vague', 'blur']);
    // A subject the list no longer has, or a form (no "top" form): nothing.
    expect(find({ top: 'gone' })).toEqual([]);
    expect(find({ top: 'screenshots' })).toEqual([]);
  });

  it('offers the filters’ choices: labellers with answers, kinds A to Z, subjects then settings', () => {
    expect(whoOptions(book)).toEqual([{ value: YOU, label: 'Yours' }, { value: AGENT, label: 'The agent’s' }]);
    expect(whoOptions(emptyBook())).toEqual([{ value: YOU, label: 'Yours' }]);
    expect(kindOptions([{ id: 'receipts', label: 'Receipts' }, { id: 'people', label: 'People' }]).map((o) => o.value)).toEqual(['any', 'none', 'people', 'receipts', OTHER_KIND]);
    expect(topOptions(list).map((o) => o.label)).toEqual(['Any top subject or setting', 'Top subject · People', 'Top subject · Products', 'Top subject · Receipts', 'Top setting · Shops']);
  });

  it('says each answer under its photo, and a near-duplicate’s copies with the label they take', () => {
    const name = kindNamer(list);
    expect(answerCaption(answerOf(book, YOU, 'vague')!, name)).toBe('Keep · Products · in Label edges and misses · 28 Nov 14:30');
    expect(answerCaption(answerOf(book, YOU, 'blur')!, name)).toBe('Clutter · Products · in Label edges and misses · no date');
    expect(answerCaption({ verdict: 'clutter', kind: OTHER_KIND, at: nov27, via: 'results' }, name)).toBe('Clutter · Other · in Results · 27 Nov 09:05');
    expect(name('gone')).toBe('gone');
    // Moments: vague with a copy (copy1); tag with a copy (copy2) but not among those found; selfie alone.
    const own = labelsOf(book, YOU);
    const moments = [['vague', 'copy1'], ['tag', 'copy2'], ['selfie']];
    const seen = withDuplicates(own, moments);
    expect(copiedGroups(['vague', 'selfie'], own, seen, moments)).toEqual([{ from: ['vague'], copies: ['copy1'] }]);
    expect(copyCaption(seen.copy1!, name)).toBe('Copy: Keep · Products');
    expect(reviewLine(0, 0, false)).toBe('No labelled photos like that.');
    expect(reviewLine(1, 1, false)).toBe('1 photo.');
    expect(reviewLine(1234, 200, false)).toBe('1,234 photos, the first 200 shown.');
    expect(reviewLine(3, 3, true)).toBe('3 photos in moments with copied labels.');
  });

  it('carries a go-through on where it stopped: the photos you haven’t answered since it started', () => {
    const run = { filter: { ...anyFilter(), answer: 'clutter' as const }, startedAt: nov28 };
    expect(readRun(saveRun(run))).toEqual(run);
    expect(readRun(null)).toBeNull();
    expect(() => readRun('{"startedAt":1}')).toThrow('can’t be read');
    const keys = find(run.filter);
    expect(keys).toEqual(['tag', 'selfie', 'blur']);
    // selfie was answered on 28 Nov at 14:30, as the go-through started: done; then tag is answered.
    expect(stillToReview(book, keys, nov28)).toEqual(['tag', 'blur']);
    const later = answered(book, YOU, 'tag', { verdict: 'keep', kind: null }, 'review', nov28 + 60_000);
    expect(stillToReview(later, keys, nov28)).toEqual(['blur']);
    // Going through the agent's labels, your own answers count: not the agent's.
    expect(stillToReview(book, find({ who: AGENT }), nov28 - 1)).toEqual([]);
    expect(stillToReview(emptyBook(), ['selfie'], nov27)).toEqual(['selfie']);
    expect(runButtons(3, { left: 2, startedAt: nov28 })).toEqual({ start: 'Go through these 3 one at a time…', carryOn: 'Carry on the go-through started 28 Nov 14:30 (2 left)…' });
    expect(runButtons(3, { left: 0, startedAt: nov28 }).carryOn).toBe('The go-through started 28 Nov 14:30 is done');
    expect(runButtons(0, null).carryOn).toBeNull();
  });

  it('says a photo opened large’s labels: yours (or the copy it takes), the agent’s, and which button is yours', () => {
    const name = kindNamer(list);
    expect(zoomLabel(book, 'selfie', undefined, name)).toEqual({ yours: 'Your label: Clutter · in Results · 28 Nov 14:30', agent: 'The agent: Keep · People · in the lab folder · 28 Nov 14:30', chosen: 'clutter' });
    expect(zoomLabel(book, 'copy1', { verdict: 'keep', kind: 'products', copied: true }, name)).toEqual({ yours: 'Not labelled by you. Takes a near-duplicate’s label: Keep · Products', agent: null, chosen: null });
    expect(zoomLabel(book, 'nothing', undefined, name)).toEqual({ yours: 'Not labelled by you.', agent: null, chosen: null });
  });
});
