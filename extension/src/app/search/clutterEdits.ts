// Editing the list of subjects, settings and forms on the developer page (dev-clutter.html): a draft
// the page edits, the checks it must pass before it is saved, how it differs from the shipped list, and
// the settings carried over to it. The edited list is kept in this browser only; "Copy changes" gives
// the edits as text, to make them permanent in clutterAxes.ts.

import { withWeight, type Scoring } from './clutter';
import { AXIS_LIST, tagOf, tagTitle, DEFAULT_TAG, kindOf, removedWithWords, STARTING_AXIS_TUNING, type Axis, type AxisCategory, type AxisList, type AxisSettings, type AxisTuning, type PairException, type Verdict } from './clutterAxes';
import { faceVoteLine } from './clutterFaces';
import { sharpnessCheckLine } from './clutterSharpness';

/** A description being edited: its words, and what they were in the list the draft started from (null when added here). */
export interface DraftDescription {
  text: string;
  was: string | null;
}

/** A category being edited. Its id stays as it was; a category added here gets one from its first name. Its kind follows its verdict. */
export interface DraftCategory {
  id: string;
  label: string;
  axis: Axis;
  verdict: Verdict;
  /** A form's tag ([AxisCategory.tag]); null for a subject or setting. Kept while it is moved to another axis and back. */
  tag: string | null;
  /** Whether it counts only with a face in the photo ([AxisCategory.needsFace]). */
  needsFace: boolean;
  descriptions: DraftDescription[];
}

export type Draft = DraftCategory[];

/** A draft of [list], to edit. */
export function draftOf(list: readonly AxisCategory[]): Draft {
  return list.map((c) => ({ id: c.id, label: c.label, axis: c.axis, verdict: c.verdict, tag: c.axis === 'form' ? tagOf(c) : null, needsFace: c.needsFace === true, descriptions: c.descriptions.map((text) => ({ text, was: text })) }));
}

/** The list a draft makes, and the descriptions reworded in it (the words before → after), so their weights carry over. */
export function listOf(draft: Draft): { list: AxisCategory[]; renames: Record<string, string> } {
  const renames: Record<string, string> = {};
  const list = draft.map((c) => ({
    id: c.id,
    label: c.label.trim(),
    kind: kindOf(c.verdict),
    axis: c.axis,
    verdict: c.verdict,
    ...(c.axis === 'form' ? { tag: (c.tag ?? DEFAULT_TAG).trim() } : {}),
    ...(c.needsFace ? { needsFace: true as const } : {}),
    descriptions: c.descriptions.map((d) => {
      const text = d.text.trim();
      if (d.was !== null && d.was !== text) renames[d.was] = text;
      return text;
    }),
  }));
  return { list, renames };
}

function categoryIn(draft: Draft, id: string): DraftCategory {
  const category = draft.find((c) => c.id === id);
  if (!category) throw new Error(`No category ${id} in the list being edited`);
  return category;
}

function changed(draft: Draft, id: string, change: (c: DraftCategory) => DraftCategory): Draft {
  categoryIn(draft, id);
  return draft.map((c) => (c.id === id ? change(c) : c));
}

function descriptionAt(category: DraftCategory, index: number): DraftDescription {
  const description = category.descriptions[index];
  if (!description) throw new Error(`No description ${index} in ${category.label}`);
  return description;
}

/**
 * A category's heading in the editor: "Screen photos · clutter". Collapsed, its descriptions follow it, so
 * they aren't counted; one with none yet says so.
 */
export function draftHeading(category: DraftCategory): string {
  const none = category.descriptions.length === 0 ? ' · no descriptions yet' : '';
  return `${category.label.trim() || 'No name yet'} · ${category.verdict}${none}`;
}

/** [draft] with [text] added to category [id]. Empty or repeated words are refused at Save ([draftProblems]). */
export function addDescription(draft: Draft, id: string, text: string): Draft {
  return changed(draft, id, (c) => ({ ...c, descriptions: [...c.descriptions, { text, was: null }] }));
}

export function removeDescription(draft: Draft, id: string, index: number): Draft {
  return changed(draft, id, (c) => {
    descriptionAt(c, index);
    return { ...c, descriptions: c.descriptions.filter((_, i) => i !== index) };
  });
}

/** [draft] with description [index] of category [id] reworded to [text]; its weight follows it ([listOf]). */
export function rewordDescription(draft: Draft, id: string, index: number, text: string): Draft {
  return changed(draft, id, (c) => {
    descriptionAt(c, index);
    return { ...c, descriptions: c.descriptions.map((d, i) => (i === index ? { ...d, text } : d)) };
  });
}

/** [draft] with description [index] of category [id] moved to the end of category [to]; its weight goes with it. */
export function moveDescription(draft: Draft, id: string, index: number, to: string): Draft {
  if (id === to) return draft;
  const description = descriptionAt(categoryIn(draft, id), index);
  categoryIn(draft, to);
  return draft.map((c) => {
    if (c.id === id) return { ...c, descriptions: c.descriptions.filter((_, i) => i !== index) };
    if (c.id === to) return { ...c, descriptions: [...c.descriptions, description] };
    return c;
  });
}

export function removeCategory(draft: Draft, id: string): Draft {
  categoryIn(draft, id);
  return draft.filter((c) => c.id !== id);
}

export function renameCategory(draft: Draft, id: string, label: string): Draft {
  return changed(draft, id, (c) => ({ ...c, label }));
}

/** A draft's category made [axis]: what a photo is of, where it is, or what kind of image. A verdict the axis can't have is named at Save ([draftProblems]). */
export function setAxis(draft: Draft, id: string, axis: Axis): Draft {
  return changed(draft, id, (c) => ({ ...c, axis, tag: axis === 'form' && c.tag === null ? firstTag(draft) : c.tag }));
}

/** The tag a form joins when none is named: the list's first, or [DEFAULT_TAG]. */
function firstTag(draft: Draft): string {
  return draft.find((c) => c.axis === 'form' && c.tag !== null)?.tag ?? DEFAULT_TAG;
}

/** A draft's form put in the tag named [tag]: a new name starts a tag of its own. */
export function setTag(draft: Draft, id: string, tag: string): Draft {
  const category = categoryIn(draft, id);
  if (category.axis !== 'form') throw new Error(`${category.label} is a ${category.axis}: only forms are in a tag`);
  return changed(draft, id, (c) => ({ ...c, tag }));
}

/** The tags of [draft]'s forms, in the order their first form comes. */
export function draftTags(draft: Draft): string[] {
  return [...new Set(draft.filter((c) => c.axis === 'form').map((c) => c.tag ?? DEFAULT_TAG))];
}

/** The editor's parts: subjects, settings, each tag's forms. */
export function draftSections(draft: Draft, headings: Record<'subject' | 'setting', string>): { key: string; axis: Axis; title: string; categories: DraftCategory[] }[] {
  const of = (axis: Axis) => draft.filter((c) => c.axis === axis);
  const tags = draftTags(draft);
  return [
    { key: 'subject', axis: 'subject', title: headings.subject, categories: of('subject') },
    { key: 'setting', axis: 'setting', title: headings.setting, categories: of('setting') },
    ...(tags.length === 0 ? [{ key: 'form', axis: 'form' as const, title: 'Tags: none yet', categories: [] }] : tags.map((tag) => ({ key: `tag ${tag}`, axis: 'form' as const, title: tagTitle(tag), categories: of('form').filter((c) => (c.tag ?? DEFAULT_TAG) === tag) }))),
  ];
}

/**
 * The verdicts a category of [axis] may have. Forms are a system of their own, apart from subjects and
 * settings: a form offers a photo (clutter) or is a counterweight (neutral), and keep means nothing there
 * (2026-11-25).
 */
export function verdictsFor(axis: Axis): Verdict[] {
  return axis === 'form' ? ['clutter', 'neutral'] : ['clutter', 'keep', 'neutral'];
}

/** The verdicts to pick from for a category of [axis] that has [current]: those it may have, and [current] too when it may not, so it shows until it is changed ([draftProblems] names it). */
export function verdictChoices(axis: Axis, current: Verdict): Verdict[] {
  const allowed = verdictsFor(axis);
  return allowed.includes(current) ? allowed : [...allowed, current];
}

/** A draft's category made to count only with a face in the photo, or not ([AxisCategory.needsFace]). */
export function setNeedsFace(draft: Draft, id: string, needsFace: boolean): Draft {
  return changed(draft, id, (c) => ({ ...c, needsFace }));
}

/** A draft's category given [verdict]: clutter, keep or neutral; its kind follows. */
export function setVerdict(draft: Draft, id: string, verdict: Verdict): Draft {
  return changed(draft, id, (c) => ({ ...c, verdict }));
}

/**
 * [draft] with a new category named [label] at the end of its axis, with an id of its own and no descriptions yet.
 * A form goes in [tag], or when none is given the list's first tag.
 */
export function addAxisCategory(draft: Draft, label: string, axis: Axis, verdict: Verdict, tag: string | null = null): Draft {
  const base = `custom-${label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category'}`;
  const ids = new Set(draft.map((c) => c.id));
  let id = base;
  for (let i = 2; ids.has(id); i++) id = `${base}-${i}`;
  const category: DraftCategory = { id, label, axis, verdict, tag: axis === 'form' ? tag?.trim() || firstTag(draft) : null, needsFace: false, descriptions: [] };
  const last = draft.map((c) => c.axis).lastIndexOf(axis);
  return last < 0 ? [...draft, category] : [...draft.slice(0, last + 1), category, ...draft.slice(last + 1)];
}

/**
 * What must be put right before [draft] can be saved, as the page says it; none when it can be. Nothing
 * is put right for the user: an empty or repeated description could only be guessed at.
 */
export function draftProblems(draft: Draft): string[] {
  const problems: string[] = [];
  const labels = new Map<string, number>();
  const seen = new Map<string, string>();
  for (const c of draft) {
    const label = c.label.trim();
    if (label === '') problems.push('A category has no name.');
    else labels.set(label.toLowerCase(), (labels.get(label.toLowerCase()) ?? 0) + 1);
    if (c.descriptions.length === 0) problems.push(`${label || 'A category'} has no descriptions.`);
    if (c.axis === 'form' && (c.tag ?? DEFAULT_TAG).trim() === '') problems.push(`${label || 'A form'} has no tag: name the tag it is in.`);
    if (c.axis === 'form' && !verdictsFor('form').includes(c.verdict)) problems.push(`${label || 'A form'} is a form, which offers a photo or holds others back, apart from subjects and settings: make it clutter or neutral.`);
    for (const d of c.descriptions) {
      const text = d.text.trim();
      if (text === '') {
        problems.push(`${label || 'A category'} has an empty description.`);
        continue;
      }
      const other = seen.get(text.toLowerCase());
      if (other !== undefined) problems.push(`“${text}” is in ${other === label ? `${label} twice` : `both ${other} and ${label}`}.`);
      else seen.set(text.toLowerCase(), label);
    }
  }
  for (const [label, count] of labels) if (count > 1) problems.push(`${count} categories are named “${draft.find((c) => c.label.trim().toLowerCase() === label)!.label.trim()}”.`);
  if (!draft.some((c) => c.axis === 'subject')) problems.push('The list needs at least one subject.');
  if (!draft.some((c) => c.axis === 'setting')) problems.push('The list needs at least one setting.');
  if (!draft.some((c) => c.verdict === 'clutter')) problems.push('The list needs at least one clutter category.');
  return problems;
}

/**
 * What must be put right in the exceptions before saving: each must name a subject and a setting that
 * are in [draft], and each pair once.
 */
export function exceptionProblems(draft: Draft, exceptions: readonly PairException[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of exceptions) {
    const [subject, setting] = [draft.find((c) => c.id === e.subject), draft.find((c) => c.id === e.setting)];
    if (!subject || subject.axis !== 'subject' || !setting || setting.axis !== 'setting') {
      problems.push(`An exception names ${!subject || subject.axis !== 'subject' ? 'a subject' : 'a setting'} no longer in the list (${subject?.label ?? e.subject} in ${setting?.label ?? e.setting}).`);
      continue;
    }
    const key = `${e.subject}\u0000${e.setting}`;
    if (seen.has(key)) problems.push(`${subject.label} in ${setting.label} has two exceptions.`);
    seen.add(key);
  }
  return problems;
}

/** Whether [list] is the same as [shipped]: the same categories, names, axes, verdicts and descriptions, in the same order. */
export function isShipped(list: readonly AxisCategory[], shipped: readonly AxisCategory[]): boolean {
  const form = (l: readonly AxisCategory[]) => JSON.stringify(l.map((c) => [c.id, c.label, c.axis, c.verdict, c.axis === 'form' ? tagOf(c) : null, c.needsFace === true, c.descriptions]));
  return form(list) === form(shipped);
}

/**
 * How [list] differs from [from], one line per change, for the panel and "Copy changes": categories added,
 * removed, renamed, of another axis or verdict, and descriptions added, removed or moved. A reworded
 * description shows as removed and added, which is what it is to the code.
 */
export function listChanges(from: readonly AxisCategory[], list: readonly AxisCategory[]): string[] {
  const lines: string[] = [];
  const before = new Map(from.map((c) => [c.id, c]));
  const after = new Map(list.map((c) => [c.id, c]));
  const homeBefore = new Map(from.flatMap((c) => c.descriptions.map((d) => [d, c] as const)));
  const homeAfter = new Map(list.flatMap((c) => c.descriptions.map((d) => [d, c] as const)));
  for (const c of list) {
    const was = before.get(c.id);
    const tag = c.axis === 'form' ? tagOf(c) : null;
    // A tag's categories are named by their tag, not as "forms" (2026-11-30: one concept fewer).
    if (!was) lines.push(tag === null ? `Added ${c.axis} ${c.label} (${c.verdict})` : `Added ${c.label} (${c.verdict}) in the ${tag} tag`);
    else {
      if (was.label !== c.label) lines.push(`Renamed ${was.label} to ${c.label}`);
      if (was.axis !== c.axis) lines.push(tag === null ? `${c.label} is now a ${c.axis}` : `${c.label} is now in the ${tag} tag`);
      else if (tag !== null && tagOf(was) !== tag) lines.push(`${c.label} is now in the ${tag} tag`);
      if (was.verdict !== c.verdict) lines.push(`${c.label} is now ${c.verdict}`);
      if ((was.needsFace === true) !== (c.needsFace === true)) lines.push(`${c.label} ${c.needsFace ? 'now needs a face' : 'no longer needs a face'}`);
    }
  }
  for (const c of from) if (!after.has(c.id)) lines.push(`Removed category ${c.label}`);
  for (const c of list) {
    for (const d of c.descriptions) {
      const was = homeBefore.get(d);
      if (!was) lines.push(`Added “${d}” to ${c.label}`);
      else if (was.id !== c.id) lines.push(`Moved “${d}” from ${was.label} to ${c.label}`);
    }
  }
  for (const c of from) {
    for (const d of c.descriptions) {
      // Gone with its category: said once, above.
      if (!homeAfter.has(d) && after.has(c.id)) lines.push(`Removed “${d}” from ${c.label}`);
    }
  }
  return lines;
}

/** The weights and minimum leads an edit makes, edited with the list: the ones of the scoring shown. */
export interface DraftWeights {
  categoryWeights: Record<string, number>;
  descriptionWeights: Record<string, number>;
  margins: Record<string, number>;
}

/** A weight as the list shows it outside the editor: "+0.030", "−0.010", or null for none. */
export function weightLabel(weight: number | undefined): string | null {
  return weight === undefined || weight === 0 ? null : `${weight > 0 ? '+' : '−'}${Math.abs(weight).toFixed(3)}`;
}

/** The weights and minimum leads of [settings], to edit. */
export function draftWeights(settings: DraftWeights): DraftWeights {
  return { categoryWeights: settings.categoryWeights, descriptionWeights: settings.descriptionWeights, margins: settings.margins };
}

/** [weights] with description [from] reworded to [to]: its weight follows it. */
export function weightReworded(weights: DraftWeights, from: string, to: string): DraftWeights {
  if (from === to || weights.descriptionWeights[from] === undefined) return weights;
  const weight = weights.descriptionWeights[from];
  return { ...weights, descriptionWeights: withWeight(withWeight(weights.descriptionWeights, from, undefined), to, weight) };
}

/**
 * How the weights and minimum leads of [after] differ from [before], one line each, for the summary of
 * what the edits do: "“a selfie” +0.0300 (was 0)", "People weight −0.0100 (was +0.0200)", "Signs minimum
 * lead 0.04 (was its axis's 0.02)". Categories and descriptions named as they are in [list]; [axisLead]
 * is the minimum lead a category without its own has.
 */
export function weightEdits(before: DraftWeights, after: DraftWeights, list: readonly AxisCategory[], axisLead: (c: AxisCategory) => number): string[] {
  const signed = (x: number | undefined) => (x === undefined || x === 0 ? '0' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(4)}`);
  const lines: string[] = [];
  for (const c of list) {
    const [was, now] = [before.categoryWeights[c.id], after.categoryWeights[c.id]];
    if ((was ?? 0) !== (now ?? 0)) lines.push(`${c.label} weight ${signed(now)} (was ${signed(was)})`);
    const [leadWas, leadNow] = [before.margins[c.id], after.margins[c.id]];
    if (leadWas !== leadNow) lines.push(`${c.label} minimum lead ${leadNow ?? `its axis's ${axisLead(c)}`} (was ${leadWas ?? `its axis's ${axisLead(c)}`})`);
  }
  for (const d of list.flatMap((c) => c.descriptions)) {
    const [was, now] = [before.descriptionWeights[d], after.descriptionWeights[d]];
    if ((was ?? 0) !== (now ?? 0)) lines.push(`“${d}” ${signed(now)} (was ${signed(was)})`);
  }
  return lines;
}

/**
 * How the Settings card's fields differ between [before] and [after], one line each, as Save shows them:
 * "Scoring: evened out (was raw scores)", "Raw scores: subject minimum lead 0.03 (was 0.02)", "Raw
 * scores: pooling off (was 0.02)". Weights and categories' own minimum leads are edited elsewhere
 * ([weightEdits]) and left out. None: nothing to save.
 */
export function tuningEdits(before: AxisTuning, after: AxisTuning, labelOf: (id: string) => string = (id) => id): string[] {
  const name = (s: Scoring) => (s === 'raw' ? 'raw scores' : 'evened out');
  const lines: string[] = [];
  if (before.scoring !== after.scoring) lines.push(`Scoring: ${name(after.scoring)} (was ${name(before.scoring)})`);
  for (const scoring of ['raw', 'evened'] as const) {
    const [was, now] = [before.settings[scoring], after.settings[scoring]];
    const line = (what: string, a: number | string | null, b: number | string | null, off: string) => {
      if (a !== b) lines.push(`${name(scoring)[0]!.toUpperCase()}${name(scoring).slice(1)}: ${what} ${b ?? off} (was ${a ?? off})`);
    };
    for (const axis of ['subject', 'setting', 'form'] as const) {
      line(`${axis} minimum score`, was[axis].minScore, now[axis].minScore, '');
      line(`${axis} minimum lead`, was[axis].margin, now[axis].margin, '');
    }
    line('pooling', was.pooling === 0 ? null : was.pooling, now.pooling === 0 ? null : now.pooling, 'off');
    line('most votes per pool', was.pooledVotes, now.pooledVotes, '');
    line('pooling stops at another verdict', was.pooledRuns ? 'on' : 'off', now.pooledRuns ? 'on' : 'off', '');
    line('each other verdict pooled apart', was.poolApart ? 'on' : 'off', now.poolApart ? 'on' : 'off', '');
    line('keepers close behind keep it', was.keepersCloseBehind ? 'on' : 'off', now.keepersCloseBehind ? 'on' : 'off', '');
    line('pooling keepers close behind', was.poolKeepers ? 'on' : 'off', now.poolKeepers ? 'on' : 'off', '');
    const onOff = (x: boolean) => (x ? 'on' : 'off');
    const [t, u] = [was.trips, now.trips];
    line('trips', onOff(t.on), onOff(u.on), '');
    line('trips: the day starts at', t.dayStartHour, u.dayStartHour, '');
    line('trips: photos away a keeper day needs', t.awayPhotos, u.awayPhotos, '');
    line('trips: share away a keeper day needs', t.awayShare, u.awayShare, '');
    line('trips: times the usual share', t.usualFactor, u.usualFactor, '');
    line('trips: days either side for “usual”', t.usualWindowDays, u.usualWindowDays, '');
    line('trips: days between trip days that join them', t.bridgeDays, u.bridgeDays, '');
    line('trips: time zones', onOff(t.timeZones), onOff(u.timeZones), '');
    line('trips: share of days a home time zone needs', t.homeZoneShare, u.homeZoneShare, '');
    const rule = (r: AxisSettings['tripRules'][string] | undefined) => (r === undefined ? null : r === 'keep' ? 'kept' : `lead +${r}`);
    for (const id of [...new Set([...Object.keys(was.tripRules), ...Object.keys(now.tripRules)])].sort()) {
      line(`on a trip, ${labelOf(id)}`, rule(was.tripRules[id]), rule(now.tripRules[id]), 'unchanged');
    }
    // With their words: a direction reworded at the same strength is a change too.
    line('taken out of every fingerprint', removedWithWords(was.removed), removedWithWords(now.removed), '');
    line('face vote', faceVoteLine(was.faces), faceVoteLine(now.faces), '');
    line('sharpness check', sharpnessCheckLine(was.sharpness, labelOf), sharpnessCheckLine(now.sharpness, labelOf), '');
    const stops = (x: AxisSettings['tagStoppers'][string] | undefined) => (x === undefined ? null : [...x.keepers.map(labelOf), ...(x.face ? ['a face'] : [])].join(', ') || 'nothing');
    for (const tag of [...new Set([...Object.keys(was.tagStoppers), ...Object.keys(now.tagStoppers)])].sort()) {
      line(`what stops ${tag}`, stops(was.tagStoppers[tag]), stops(now.tagStoppers[tag]), 'nothing');
    }
  }
  return lines;
}

/**
 * How the page's [list] and [tuning] differ from what ships ([shipped], [shippedTuning]), one line each: the
 * categories, their descriptions and order, the exceptions, the Settings card's fields (the face vote, trips, pooling…)
 * and each scoring's weights and leads. None: the page has exactly what ships. It is what exporting the page's list
 * would change for every user (docs/clutter-lab.md, exportList), so it is read before anything ships.
 */
export function shippedDifferences(list: AxisList, tuning: AxisTuning, shipped: AxisList = AXIS_LIST, shippedTuning: AxisTuning = STARTING_AXIS_TUNING): string[] {
  const labelOf = (id: string) => list.categories.find((c) => c.id === id)?.label ?? shipped.categories.find((c) => c.id === id)?.label ?? id;
  const both = (from: readonly AxisCategory[], other: readonly AxisCategory[]) => from.map((c) => c.id).filter((id) => other.some((c) => c.id === id));
  const order = both(list.categories, shipped.categories).join('\n') === both(shipped.categories, list.categories).join('\n') ? [] : ['The categories are in another order'];
  const weights = (['raw', 'evened'] as const).flatMap((scoring) => {
    const [was, now] = [shippedTuning.settings[scoring], tuning.settings[scoring]];
    const prefix = scoring === 'raw' ? 'Raw scores: ' : 'Evened out: ';
    return weightEdits(was, now, list.categories, (c) => now[c.axis].margin).map((line) => prefix + line);
  });
  return [
    ...listChanges(shipped.categories, list.categories),
    ...order,
    ...exceptionChanges(shipped.exceptions, list.exceptions, list.categories),
    ...tuningEdits(shippedTuning, tuning, labelOf),
    ...weights,
  ];
}
/**
 * [current] with the Settings card's fields of [draft]: its scoring, and per scoring the axes' minimum
 * scores and leads, pooling and its votes, trips and their rules, the face vote. Weights and categories' own minimum leads
 * stay as [current] has them, so a buff or the lab applied while the card was being edited is kept.
 */
export function withCardSettings(current: AxisTuning, draft: AxisTuning): AxisTuning {
  const card = (now: AxisSettings, from: AxisSettings): AxisSettings => ({
    ...now, subject: from.subject, setting: from.setting, form: from.form, pooling: from.pooling, pooledVotes: from.pooledVotes, pooledRuns: from.pooledRuns, poolApart: from.poolApart, poolKeepers: from.poolKeepers, keepersCloseBehind: from.keepersCloseBehind, trips: from.trips, tripRules: from.tripRules, faces: from.faces,
  });
  return { scoring: draft.scoring, settings: { raw: card(current.settings.raw, draft.settings.raw), evened: card(current.settings.evened, draft.settings.evened) } };
}

/** How a list's exceptions differ from [from]'s, one line each, named as in [list]. */
export function exceptionChanges(from: readonly PairException[], to: readonly PairException[], list: readonly AxisCategory[]): string[] {
  const label = (id: string) => list.find((c) => c.id === id)?.label ?? id;
  const key = (e: PairException) => `${e.subject}\u0000${e.setting}`;
  const before = new Map(from.map((e) => [key(e), e]));
  const after = new Map(to.map((e) => [key(e), e]));
  const lines: string[] = [];
  for (const e of to) {
    const was = before.get(key(e));
    if (!was) lines.push(`Added exception: ${label(e.subject)} in ${label(e.setting)} → ${e.verdict}`);
    else if (was.verdict !== e.verdict) lines.push(`Exception ${label(e.subject)} in ${label(e.setting)} is now ${e.verdict}`);
  }
  for (const e of from) if (!after.has(key(e))) lines.push(`Removed exception: ${label(e.subject)} in ${label(e.setting)}`);
  return lines;
}

/** A list as the page keeps it in this browser; null (nothing kept) when it is the shipped one. */
export function saveAxisList(list: AxisList, shipped: AxisList): string | null {
  return isShipped(list.categories, shipped.categories) && JSON.stringify(list.exceptions) === JSON.stringify(shipped.exceptions) ? null : JSON.stringify(list);
}

const AXES: readonly Axis[] = ['subject', 'setting', 'form'];

/**
 * The list the page works with: the one kept in this browser ([text], as [saveAxisList] wrote it), or
 * the shipped one when none is kept or the kept one can't be used, which [notes] then says.
 */
export function readAxisList(text: string | null, shipped: AxisList): { list: AxisList; notes: string[] } {
  if (text === null) return { list: shipped, notes: [] };
  const refuse = (why: string) => ({ list: shipped, notes: [`The edited subjects and settings kept in this browser can't be used (${why}); the shipped list is used instead.`] });
  let saved: Partial<AxisList>;
  try {
    saved = JSON.parse(text) as Partial<AxisList>;
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
  // A baseline ("Any photo") was for the floor, removed 2026-11-28: left out of a list kept from before, and said.
  const notes: string[] = [];
  if (Array.isArray(saved.categories)) {
    const all: AxisCategory[] = saved.categories;
    const baselines = all.filter((c) => (c as { axis?: unknown } | null)?.axis === 'baseline');
    if (baselines.length > 0) notes.push(`Left out ${baselines.map((c) => `“${c.label}”`).join(', ')}: it was the floor's baseline, and the floor is gone.`);
    // Tags were called checks until 2026-12-03: a form kept from then has its tag under check.
    const categories = all
      .filter((c) => !baselines.includes(c))
      .map((c) => {
        const x = c as (AxisCategory & { check?: unknown }) | null;
        if (typeof x !== 'object' || x === null || x.check === undefined) return c;
        const { check, ...rest } = x;
        return (rest.tag === undefined ? { ...rest, tag: check } : rest) as AxisCategory;
      });
    saved = { ...saved, categories };
  }
  const isCategory = (c: unknown): c is AxisCategory => {
    const x = c as Partial<AxisCategory> | null;
    return typeof x === 'object' && x !== null && typeof x.id === 'string' && typeof x.label === 'string' && AXES.includes(x.axis as Axis) && (x.verdict === 'clutter' || x.verdict === 'keep' || x.verdict === 'neutral') && x.kind === kindOf(x.verdict) && Array.isArray(x.descriptions) && x.descriptions.every((d) => typeof d === 'string') && (x.tag === undefined || (x.axis === 'form' && typeof x.tag === 'string')) && (x.needsFace === undefined || x.needsFace === true);
  };
  const isException = (e: unknown): e is PairException => {
    const x = e as Partial<PairException> | null;
    return typeof x === 'object' && x !== null && typeof x.subject === 'string' && typeof x.setting === 'string' && (x.verdict === 'clutter' || x.verdict === 'keep');
  };
  if (!Array.isArray(saved.categories) || !saved.categories.every(isCategory) || !Array.isArray(saved.exceptions) || !saved.exceptions.every(isException)) return refuse('it isn’t a list of subjects and settings');
  const ids = saved.categories.map((c) => c.id);
  if (new Set(ids).size !== ids.length) return refuse('two categories share an id');
  const draft = draftOf(saved.categories);
  const problems = [...draftProblems(draft), ...exceptionProblems(draft, saved.exceptions)];
  if (problems.length > 0) return refuse(problems.join(' '));
  return { list: { categories: saved.categories, exceptions: saved.exceptions }, notes };
}

/**
 * [settings] for [list]: weights of reworded descriptions carried to their new words ([renames]), and
 * weights and minimum leads of what is no longer in the list dropped.
 */
export function settingsForList<T extends DraftWeights>(settings: T, list: readonly AxisCategory[], renames: Record<string, string>): T {
  const ids = new Set(list.map((c) => c.id));
  const descriptions = new Set(list.flatMap((c) => c.descriptions));
  const keep = (record: Record<string, number>, known: Set<string>) => Object.fromEntries(Object.entries(record).filter(([k]) => known.has(k)));
  let descriptionWeights: Record<string, number> = {};
  for (const [text, weight] of Object.entries(settings.descriptionWeights)) descriptionWeights = withWeight(descriptionWeights, renames[text] ?? text, weight);
  return {
    ...settings,
    categoryWeights: keep(settings.categoryWeights, ids),
    margins: keep(settings.margins, ids),
    descriptionWeights: keep(descriptionWeights, descriptions),
  };
}
