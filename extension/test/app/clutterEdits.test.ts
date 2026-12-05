import { describe, expect, it } from 'vitest';
import { apart, AXIS_LIST, axisBreakdown, kindOf, PLAIN_AXIS_SETTINGS, STARTING_AXIS_TUNING, type AxisCategory, type Axis, type ScoredAxis, type Verdict } from '../../src/app/search/clutterAxes';
import {
  addAxisCategory,
  addDescription,
  draftHeading,
  draftOf,
  draftWeights,
  draftProblems,
  isShipped,
  withCardSettings,
  listChanges,
  readAxisList,
  listOf,
  moveDescription,
  removeCategory,
  removeDescription,
  renameCategory,
  rewordDescription,
  setVerdict,
  setNeedsFace,
  settingsForList,
  shippedDifferences,
  tuningEdits,
  weightEdits,
  weightLabel,
  weightReworded,
  type DraftWeights,
} from '../../src/app/search/clutterEdits';

const cat = (id: string, label: string, axis: Axis, verdict: Verdict, descriptions: string[]): AxisCategory => ({ id, label, kind: kindOf(verdict), axis, verdict, descriptions });
const screens = cat('screens', 'Screen photos', 'subject', 'clutter', ['a screenshot of an app', 'a photo of a TV screen']);
const memes = cat('memes', 'Memes', 'subject', 'clutter', ['a meme with text']);
const people = cat('people', 'People', 'subject', 'keep', ['a selfie', 'a portrait of a person']);
const shops = cat('shops', 'Shops', 'setting', 'neutral', ['inside a shop']);
const list: AxisCategory[] = [screens, memes, people, shops];
const at = (more: Partial<DraftWeights> = {}): DraftWeights => ({ categoryWeights: {}, descriptionWeights: {}, margins: {}, ...more });

describe('editing the list of subjects and settings', () => {
  it('makes no change by drafting and reading back', () => {
    expect(listOf(draftOf(list))).toEqual({ list, renames: {} });
    expect(isShipped(listOf(draftOf(list)).list, list)).toBe(true);
    expect(listChanges(list, list)).toEqual([]);
  });

  it('adds, rewords, moves and removes descriptions; a reworded one is named so its weight follows', () => {
    let draft = draftOf(list);
    draft = addDescription(draft, 'memes', '  a funny picture  ');
    draft = rewordDescription(draft, 'screens', 0, 'a screenshot of a phone app');
    draft = moveDescription(draft, 'screens', 1, 'people');
    draft = removeDescription(draft, 'people', 1);
    const { list: edited, renames } = listOf(draft);
    expect(edited.map((c) => c.descriptions)).toEqual([['a screenshot of a phone app'], ['a meme with text', 'a funny picture'], ['a selfie', 'a photo of a TV screen'], ['inside a shop']]);
    expect(renames).toEqual({ 'a screenshot of an app': 'a screenshot of a phone app' });
    expect(listChanges(list, edited)).toEqual([
      'Added “a screenshot of a phone app” to Screen photos',
      'Added “a funny picture” to Memes',
      'Moved “a photo of a TV screen” from Screen photos to People',
      'Removed “a screenshot of an app” from Screen photos',
      'Removed “a portrait of a person” from People',
    ]);
    // Moving to its own category changes nothing.
    expect(moveDescription(draft, 'people', 0, 'people')).toBe(draft);
  });

  it('adds, renames, gives a verdict to and removes categories; a new one goes at the end of its axis with an id of its own', () => {
    let draft = draftOf(list);
    draft = addAxisCategory(draft, 'Faces', 'subject', 'keep');
    draft = addAxisCategory(draft, 'Faces', 'setting', 'clutter');
    expect(draft.map((c) => c.id)).toEqual(['screens', 'memes', 'people', 'custom-faces', 'shops', 'custom-faces-2']);
    draft = addDescription(draft, 'custom-faces', 'a face');
    draft = removeCategory(draft, 'custom-faces-2');
    draft = renameCategory(draft, 'memes', 'Memes and forwarded images');
    draft = setVerdict(draft, 'memes', 'neutral');
    draft = removeCategory(draft, 'screens');
    const edited = listOf(draft).list;
    expect(edited.map((c) => [c.id, c.label, c.verdict, c.kind])).toEqual([
      ['memes', 'Memes and forwarded images', 'neutral', 'counterweight'],
      ['people', 'People', 'keep', 'counterweight'],
      ['custom-faces', 'Faces', 'keep', 'counterweight'],
      ['shops', 'Shops', 'neutral', 'counterweight'],
    ]);
    expect(listChanges(list, edited)).toEqual([
      'Renamed Memes to Memes and forwarded images',
      'Memes and forwarded images is now neutral',
      'Added subject Faces (keep)',
      'Removed category Screen photos',
      'Added “a face” to Faces',
    ]);
    expect(() => removeCategory(draft, 'gone')).toThrow('No category gone');
    expect(() => removeDescription(draft, 'people', 9)).toThrow('No description 9 in People');
  });

  it('makes a category need a face, says so, keeps it through saving, and refuses anything else for it (2026-11-29)', () => {
    let draft = draftOf(list);
    expect(draft.every((c) => c.needsFace === false)).toBe(true);
    draft = setNeedsFace(draft, 'people', true);
    const saved = listOf(draft).list;
    expect(saved.find((c) => c.id === 'people')!.needsFace).toBe(true);
    expect(saved.find((c) => c.id === 'memes')!).not.toHaveProperty('needsFace');
    expect(listChanges(list, saved)).toEqual(['People now needs a face']);
    expect(listChanges(saved, list)).toEqual(['People no longer needs a face']);
    expect(isShipped(saved, list)).toBe(false);
    expect(draftOf(saved).find((c) => c.id === 'people')!.needsFace).toBe(true);
    const shipped = { categories: list, exceptions: [] };
    expect(readAxisList(JSON.stringify({ categories: saved, exceptions: [] }), shipped).list.categories).toEqual(saved);
    const bad = saved.map((c) => (c.id === 'people' ? { ...c, needsFace: 'yes' } : c));
    expect(readAxisList(JSON.stringify({ categories: bad, exceptions: [] }), shipped).notes[0]).toContain('isn’t a list of subjects and settings');
  });

  it('names what must be put right before saving, and puts nothing right itself', () => {
    let draft = draftOf(list);
    expect(draftProblems(draft)).toEqual([]);
    draft = addDescription(draft, 'memes', 'A selfie');
    draft = addDescription(draft, 'memes', '   ');
    draft = addAxisCategory(draft, 'People', 'subject', 'keep');
    draft = renameCategory(draft, 'screens', ' ');
    expect(draftProblems(draft)).toEqual([
      'A category has no name.',
      'Memes has an empty description.',
      '“a selfie” is in both Memes and People.',
      'People has no descriptions.',
      '2 categories are named “People”.',
    ]);
    expect(draftProblems(draftOf([screens, people]))).toEqual(['The list needs at least one setting.']);
    expect(draftProblems(draftOf([people, shops]))).toEqual(['The list needs at least one clutter category.']);
  });

  it('carries weights over to reworded descriptions and drops what is no longer in the list', () => {
    const settings = at({ categoryWeights: { screens: 0.01, people: 0.02 }, margins: { screens: 0.04 }, descriptionWeights: { 'a screenshot of an app': -0.01, 'a selfie': 0.03 } });
    let draft = rewordDescription(draftOf(list), 'screens', 0, 'a screenshot of a phone app');
    draft = removeCategory(draft, 'people');
    draft = addAxisCategory(draft, 'Faces', 'subject', 'keep');
    draft = addDescription(draft, 'custom-faces', 'a face');
    const { list: edited, renames } = listOf(draft);
    expect(settingsForList(settings, edited, renames)).toEqual(at({ categoryWeights: { screens: 0.01 }, margins: { screens: 0.04 }, descriptionWeights: { 'a screenshot of a phone app': -0.01 } }));
  });

  it('heads a category with its name and verdict, and says when it has no descriptions yet', () => {
    const draft = draftOf(list);
    expect(draftHeading(draft[0]!)).toBe('Screen photos · clutter');
    expect(draftHeading(draft[1]!)).toBe('Memes · clutter');
    const added = addAxisCategory(draft, '  ', 'setting', 'keep');
    expect(draftHeading(added.find((c) => c.descriptions.length === 0)!)).toBe('No name yet · keep · no descriptions yet');
  });

  it('edits weights with the list: a reworded description takes its weight along', () => {
    const weights = draftWeights({ ...at({ categoryWeights: { people: 0.02 }, margins: { screens: 0.04 }, descriptionWeights: { 'a selfie': 0.03 } }) });
    expect(weights).toEqual({ categoryWeights: { people: 0.02 }, margins: { screens: 0.04 }, descriptionWeights: { 'a selfie': 0.03 } });
    expect(weightReworded(weights, 'a selfie', 'a selfie with a phone').descriptionWeights).toEqual({ 'a selfie with a phone': 0.03 });
    // No weight to take along, or the same words: nothing changes.
    expect(weightReworded(weights, 'a portrait of a person', 'a portrait')).toBe(weights);
    expect(weightReworded(weights, 'a selfie', 'a selfie')).toBe(weights);
    expect(weightLabel(0.03)).toBe('+0.030');
    expect(weightLabel(-0.01)).toBe('−0.010');
    expect(weightLabel(0)).toBeNull();
    expect(weightLabel(undefined)).toBeNull();
  });

  it('says how the weights and minimum leads change, for the summary of what the edits do', () => {
    const before = at({ categoryWeights: { people: 0.02 }, margins: { screens: 0.04 }, descriptionWeights: { 'a selfie': 0.03 } });
    const after = at({ categoryWeights: { people: -0.01 }, margins: { memes: 0.03 }, descriptionWeights: { 'a selfie': 0.03, 'a meme with text': 0.01 } });
    const axisLead = (c: AxisCategory) => (c.axis === 'subject' ? 0.02 : 0.03);
    expect(weightEdits(before, after, list, axisLead)).toEqual([
      "Screen photos minimum lead its axis's 0.02 (was 0.04)",
      "Memes minimum lead 0.03 (was its axis's 0.02)",
      'People weight −0.0100 (was +0.0200)',
      '“a meme with text” +0.0100 (was 0)',
    ]);
    expect(weightEdits(before, before, list, axisLead)).toEqual([]);
  });
});

describe('a verdict changed in the editor, as Save shows it', () => {
  it('scores the photo against the new verdict under "With the edits"', () => {
    // Food made clutter: the scores Save shows hover over a photo come from the saved list, so Food reads as clutter there.
    const food = cat('food', 'Food and drink', 'subject', 'neutral', ['a meal on a plate']);
    const people = cat('people', 'People', 'subject', 'keep', ['a selfie']);
    const home = cat('home', 'Home', 'setting', 'neutral', ['a kitchen']);
    const { list } = listOf(setVerdict(draftOf([food, people, home]), 'food', 'clutter'));
    const scored: ScoredAxis[] = list.map((category) => ({ category, vectors: [Float32Array.from([1])] }));
    const rows = axisBreakdown(Float32Array.from([0.8, 0.5, 0.7]), scored, apart(3), PLAIN_AXIS_SETTINGS.raw, [], 3).sides[0]!.rows;
    expect(rows.map((r) => [r.label, r.kind])).toEqual([['Food and drink', 'clutter'], ['People', 'counterweight']]);
  });
});

describe('the Settings card, saved before it counts', () => {
  const raw = PLAIN_AXIS_SETTINGS.raw;
  const tuning = (scoring: 'raw' | 'evened', rawSettings = raw) => ({ scoring, settings: { ...STARTING_AXIS_TUNING.settings, raw: rawSettings } });

  it('says what the card changes, one line each, and nothing when it is as applied', () => {
    expect(tuningEdits(STARTING_AXIS_TUNING, STARTING_AXIS_TUNING)).toEqual([]);
    const after = tuning('evened', { ...raw, subject: { ...raw.subject, margin: raw.subject.margin + 0.01 }, pooling: 0 });
    expect(tuningEdits(tuning('raw'), after)).toEqual([
      'Scoring: evened out (was raw scores)',
      `Raw scores: subject minimum lead ${raw.subject.margin + 0.01} (was ${raw.subject.margin})`,
      ...(raw.pooling === 0 ? [] : [`Raw scores: pooling off (was ${raw.pooling})`]),
    ]);
  });

  it('says when the votes a pool counts change, and applies them', () => {
    const after = tuning('raw', { ...raw, pooledVotes: 5 });
    expect(tuningEdits(tuning('raw'), after)).toEqual([`Raw scores: most votes per pool 5 (was ${raw.pooledVotes})`]);
    expect(withCardSettings(tuning('raw'), after).settings.raw.pooledVotes).toBe(5);
    const runs = tuning('raw', { ...raw, pooledRuns: true });
    expect(tuningEdits(tuning('raw'), runs)).toEqual(['Raw scores: pooling stops at another verdict on (was off)']);
    expect(withCardSettings(tuning('raw'), runs).settings.raw.pooledRuns).toBe(true);
    const apartOn = tuning('raw', { ...raw, poolApart: true });
    expect(tuningEdits(tuning('raw'), apartOn)).toEqual(['Raw scores: each other verdict pooled apart on (was off)']);
    expect(withCardSettings(tuning('raw'), apartOn).settings.raw.poolApart).toBe(true);
    const keepers = tuning('raw', { ...raw, poolKeepers: false });
    expect(tuningEdits(tuning('raw'), keepers)).toEqual(['Raw scores: pooling keepers close behind off (was on)']);
    expect(withCardSettings(tuning('raw'), keepers).settings.raw.poolKeepers).toBe(false);
    const votes = tuning('raw', { ...raw, keepersCloseBehind: false });
    expect(tuningEdits(tuning('raw'), votes)).toEqual(['Raw scores: keepers close behind keep it off (was on)']);
    expect(withCardSettings(tuning('raw'), votes).settings.raw).toMatchObject({ keepersCloseBehind: false });
  });

  it('says what is taken out of every fingerprint, and the card keeps it as applied (only the lab sets it)', () => {
    const writing = { label: 'Writing', toward: ['a photo with writing on it'], away: ['a photo'], strength: 1 };
    const after = tuning('raw', { ...raw, removed: [writing] });
    expect(tuningEdits(tuning('raw'), after)).toEqual(['Raw scores: taken out of every fingerprint Writing (1): “a photo with writing on it” from “a photo” (was nothing)']);
    // Reworded at the same strength is a change too.
    const reworded = tuning('raw', { ...raw, removed: [{ ...writing, toward: ['a photo with text in it', 'a sign'] }] });
    expect(tuningEdits(after, reworded)).toEqual(['Raw scores: taken out of every fingerprint Writing (1): “a photo with text in it” + “a sign” from “a photo” (was Writing (1): “a photo with writing on it” from “a photo”)']);
    // The card has no field for it: a card draft saved after the lab took writing out leaves it out still.
    expect(withCardSettings(after, tuning('raw', { ...raw, pooling: 0.05 })).settings.raw.removed).toEqual([writing]);
  });

  it('says what stops a check, and the card keeps it as applied (only the lab sets it)', () => {
    const after = tuning('raw', { ...raw, checkStoppers: { Screenshots: { keepers: ['people', 'occasions'], face: true } } });
    expect(tuningEdits(tuning('raw'), after, (id) => (id === 'people' ? 'People' : 'Occasions'))).toEqual(['Raw scores: what stops Screenshots People, Occasions, a face (was nothing)']);
    expect(tuningEdits(after, tuning('raw', { ...raw, checkStoppers: { Screenshots: { keepers: [], face: false } } }))).toEqual(['Raw scores: what stops Screenshots nothing (was people, occasions, a face)']);
    expect(withCardSettings(after, tuning('raw', { ...raw, pooling: 0.05 })).settings.raw.checkStoppers).toEqual(after.settings.raw.checkStoppers);
  });

  it('says what the card changes about the face vote, and applies it', () => {
    const after = tuning('raw', { ...raw, faces: { ...raw.faces, weight: 1.5, fullAt: 0.08 } });
    expect(tuningEdits(tuning('raw'), after)).toEqual(['Raw scores: face vote weight 1.5, whole at 8%, at least 0.85 sure, 1% of the photo, 30% cut off (was off)']);
    expect(withCardSettings(tuning('raw'), after).settings.raw.faces).toEqual(after.settings.raw.faces);
  });

  it('says what the card changes about trips, naming categories, and applies them', () => {
    const after = tuning('raw', { ...raw, trips: { ...raw.trips, on: true, awayPhotos: 4, timeZones: false }, tripRules: { ...raw.tripRules, products: 'keep', signs: 0.03 } });
    const labels: Record<string, string> = { products: 'Products', signs: 'Signs and timetables' };
    expect(tuningEdits(tuning('raw'), after, (id) => labels[id] ?? id)).toEqual([
      'Raw scores: trips on (was off)',
      `Raw scores: trips: photos away a keeper day needs 4 (was ${raw.trips.awayPhotos})`,
      'Raw scores: trips: time zones off (was on)',
      'Raw scores: on a trip, Products kept (was unchanged)',
      'Raw scores: on a trip, Signs and timetables lead +0.03 (was unchanged)',
    ]);
    expect(withCardSettings(tuning('raw'), after).settings.raw).toMatchObject({ trips: after.settings.raw.trips, tripRules: after.settings.raw.tripRules });
  });

  it('applies only the card, keeping weights a buff or the lab applied meanwhile', () => {
    const draft = tuning('raw', { ...raw, pooling: 0.05, margins: {}, descriptionWeights: {} });
    const meanwhile = tuning('raw', { ...raw, margins: { products: 0.005 }, descriptionWeights: { 'a price tag': 0.01 } });
    const applied = withCardSettings(meanwhile, draft);
    expect(applied.settings.raw).toEqual({ ...raw, pooling: 0.05, margins: { products: 0.005 }, descriptionWeights: { 'a price tag': 0.01 } });
    expect(tuningEdits(meanwhile, applied)).toEqual([`Raw scores: pooling 0.05 (was ${raw.pooling === 0 ? 'off' : raw.pooling})`]);
  });
});

describe('how the page differs from what ships (before an export ships it)', () => {
  const shipped = AXIS_LIST;
  const tuning = STARTING_AXIS_TUNING;
  const raw = tuning.settings.raw;

  it('nothing when the page has what ships', () => {
    expect(shippedDifferences(shipped, tuning)).toEqual([]);
  });

  it('the list: a check renamed, a description reworded, a category added, the order changed', () => {
    const categories = shipped.categories.map((c) =>
      c.id === 'screenshots' ? { ...c, check: 'Form' } : c.id === 'people' ? { ...c, descriptions: c.descriptions.map((d) => (d === 'a selfie' ? 'a selfie at arm’s length' : d)) } : c);
    const added: AxisCategory = { id: 'tools', label: 'Tools', kind: 'clutter', axis: 'subject', verdict: 'clutter', descriptions: ['a spanner'] };
    const lines = shippedDifferences({ ...shipped, categories: [categories[1]!, categories[0]!, ...categories.slice(2), added] }, tuning);
    expect(lines).toEqual(expect.arrayContaining([
      'Screenshots is now in the Form check',
      'Added “a selfie at arm’s length” to People',
      'Removed “a selfie” from People',
      'Added subject Tools (clutter)',
      'Added “a spanner” to Tools',
      'The categories are in another order',
    ]));
  });

  it('the settings: the face vote, pooling, a weight and a lead, in the scoring they are in', () => {
    const lines = shippedDifferences(shipped, {
      ...tuning,
      settings: {
        ...tuning.settings,
        raw: { ...raw, faces: { ...raw.faces, weight: 0 }, poolKeepers: !raw.poolKeepers, categoryWeights: { ...raw.categoryWeights, rooms: 0.03 }, margins: { ...raw.margins, rooms: 0.05 } },
        evened: { ...tuning.settings.evened, pooling: 0 },
      },
    });
    expect(lines.some((l) => l.startsWith('Raw scores: face vote '))).toBe(true);
    expect(lines.some((l) => l.startsWith('Raw scores: pooling keepers close behind '))).toBe(true);
    expect(lines).toContain('Evened out: pooling off (was 0.3)');
    expect(lines).toContain('Raw scores: Rooms and moving weight +0.0300 (was +0.0180)');
    expect(lines).toContain('Raw scores: Rooms and moving minimum lead 0.05 (was 0.04)');
    expect(lines).toHaveLength(5);
  });
});