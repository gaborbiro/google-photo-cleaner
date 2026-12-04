// Review labels (2026-11-28): every labeller's answers, found again by who gave them, how the photo was drawn, where
// and on which day it was answered, the answer and kind, what the list does with it now, and what the AI sees in
// it; then looked at in a grid or answered again one at a time. Replaces Review my random labels, Label again:
// unsure or missing a kind, and Label these again, which were each one such filter. Also what a photo opened large
// says about its labels, with buttons to answer it there.

import { kindChoices, offeredIn, OTHER_KIND, type LabelVerdict, type Labels, type PhotoLabel } from './clutterLabels';
import { AXIS_LIST, GONE_CATEGORIES, type AxisCategory, type AxisMatch, type Outcome, type PairException, type Verdict } from './clutterAxes';
import type { ClutterPhoto } from './clutter';
import { AGENT, answered, answerOf, labellerOf, LABEL_SOURCES, YOU, type Answer, type LabelBook, type LabelSource } from './labelBook';

export interface ReviewFilter {
  /** Whose answers: [YOU], [AGENT]… */
  who: string;
  /** Photos drawn at random for that labeller, the others, or both. */
  drawn: 'any' | 'random' | 'other';
  /** Where the latest answer was given. */
  via: 'any' | LabelSource;
  /** The day it was given ([dayOf]), or 'undated' for answers from before dates were kept. */
  day: 'any' | 'undated' | string;
  answer: 'any' | LabelVerdict;
  /** A kind's id, OTHER_KIND, or 'none' for no kind given. */
  kind: 'any' | 'none' | string;
  /** Whether the list as it is now offers the photo for the trash. */
  offered: 'any' | 'offered' | 'not-offered';
  /** A subject's or setting's id: the photos whose best subject or setting, the AI's view, is that one. */
  top: 'any' | string;
}

export const anyFilter = (who: string = YOU): ReviewFilter => ({ who, drawn: 'any', via: 'any', day: 'any', answer: 'any', kind: 'any', offered: 'any', top: 'any' });

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The day [at] falls on in this computer's time zone, as 2026-11-28. */
export function dayOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * [filter.who]'s labelled photos that pass [filter], in library order ([matches]), only photos that may be trashed
 * (the others count for nothing). [categories] and [exceptions]: the list as it is now, for [ReviewFilter.offered] and
 * [ReviewFilter.top]; a top subject or setting the list no longer has finds nothing.
 */
export function reviewKeys(book: LabelBook, filter: ReviewFilter, matches: readonly AxisMatch[], categories: readonly AxisCategory[], exceptions: readonly PairException[], photos: Map<string, ClutterPhoto>): string[] {
  const l = labellerOf(book, filter.who);
  const drawn = new Set(l.drawn);
  const top = filter.top === 'any' ? -1 : categories.findIndex((c) => c.id === filter.top && (c.axis === 'subject' || c.axis === 'setting'));
  if (filter.top !== 'any' && top < 0) return [];
  const passes = (m: AxisMatch, a: Answer) =>
    (filter.drawn === 'any' || drawn.has(m.mediaKey) === (filter.drawn === 'random')) &&
    (filter.via === 'any' || a.via === filter.via) &&
    (filter.day === 'any' || (filter.day === 'undated' ? a.at === null : a.at !== null && dayOf(a.at) === filter.day)) &&
    (filter.answer === 'any' || a.verdict === filter.answer) &&
    (filter.kind === 'any' || (filter.kind === 'none' ? a.kind === null : a.kind === filter.kind)) &&
    (top < 0 || m.subject.best === top || m.setting.best === top) &&
    (filter.offered === 'any' || offeredIn(m, categories, exceptions).length > 0 === (filter.offered === 'offered'));
  return matches
    .filter((m) => {
      const a = l.answers[m.mediaKey];
      const p = photos.get(m.mediaKey);
      return a !== undefined && p !== undefined && p.eligible && !p.approved && passes(m, a);
    })
    .map((m) => m.mediaKey);
}

/** One choice of a filter's list: its value, and what it says. */
export interface FilterOption {
  value: string;
  label: string;
}

const LABELLER_NAMES: Record<string, string> = { [YOU]: 'Yours', [AGENT]: 'The agent’s' };

/** Whose labels can be reviewed: yours first, then every other labeller with answers. */
export function whoOptions(book: LabelBook): FilterOption[] {
  const others = Object.keys(book.labellers).filter((who) => who !== YOU && Object.keys(book.labellers[who]!.answers).length > 0);
  return [YOU, ...others].map((who) => ({ value: who, label: LABELLER_NAMES[who] ?? who }));
}

export const DRAWN_OPTIONS: readonly FilterOption[] = [
  { value: 'any', label: 'Drawn any way' },
  { value: 'random', label: 'Drawn at random' },
  { value: 'other', label: 'Not drawn at random' },
];

const SOURCE_NAMES: Record<LabelSource, string> = {
  edge: 'Label edges and misses',
  random: 'Label random photos',
  review: 'Review labels',
  results: 'Results',
  lab: 'the lab folder',
  changes: 'what a change does',
};

export const VIA_OPTIONS: readonly FilterOption[] = [{ value: 'any', label: 'Answered anywhere' }, ...LABEL_SOURCES.map((s) => ({ value: s, label: `Answered in ${SOURCE_NAMES[s]}` }))];

const VERDICT_NAMES: Record<LabelVerdict, string> = { keep: 'Keep', clutter: 'Clutter', unsure: 'Either', taste: 'Taste' };

export const ANSWER_OPTIONS: readonly FilterOption[] = [{ value: 'any', label: 'Any answer' }, ...(['keep', 'clutter', 'unsure', 'taste'] as const).map((v) => ({ value: v, label: VERDICT_NAMES[v] }))];

export const OFFERED_OPTIONS: readonly FilterOption[] = [
  { value: 'any', label: 'Offered or not' },
  { value: 'offered', label: 'Offered for the trash now' },
  { value: 'not-offered', label: 'Not offered now' },
];

/** "Sat 28 Nov 2026" for a day ([dayOf]). */
function dayName(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** The days [who] answered on, newest first, each with how many answers it holds now; then the answers with no date. */
export function dayOptions(book: LabelBook, who: string): FilterOption[] {
  const count = new Map<string, number>();
  for (const a of Object.values(labellerOf(book, who).answers)) {
    const day = a.at === null ? 'undated' : dayOf(a.at);
    count.set(day, (count.get(day) ?? 0) + 1);
  }
  const days = [...count.keys()].filter((d) => d !== 'undated').sort().reverse();
  const undated = count.get('undated');
  return [
    { value: 'any', label: 'Any day' },
    ...days.map((d) => ({ value: d, label: `${dayName(d)} (${count.get(d)!.toLocaleString()})` })),
    ...(undated === undefined ? [] : [{ value: 'undated', label: `No date: answered before dates were kept (${undated.toLocaleString()})` }]),
  ];
}

/** The kinds to filter by: any, none given, each of [kinds] A to Z, and Other. */
export function kindOptions(kinds: readonly { id: string; label: string }[]): FilterOption[] {
  return [
    { value: 'any', label: 'Any kind' },
    { value: 'none', label: 'No kind given' },
    ...[...kinds].sort((a, b) => a.label.localeCompare(b.label, 'en')).map((k) => ({ value: k.id, label: k.label })),
    { value: OTHER_KIND, label: 'Other: kind missing' },
  ];
}

/** The subjects, then the settings, A to Z, for the photos whose best one (the AI's view) it is. */
export function topOptions(categories: readonly AxisCategory[]): FilterOption[] {
  const of = (axis: 'subject' | 'setting') => categories.filter((c) => c.axis === axis).sort((a, b) => a.label.localeCompare(b.label, 'en')).map((c) => ({ value: c.id, label: `Top ${axis} · ${c.label}` }));
  return [{ value: 'any', label: 'Any top subject or setting' }, ...of('subject'), ...of('setting')];
}

/**
 * A kind's name for [categories]: Other, the category's label; for a category the list no longer has, its label in the
 * shipped list or among those taken out of it ([GONE_CATEGORIES]), marked gone ("Screen photos (gone from the list)", 2026-12-02: the bare id "screens" showed); else its id.
 */
export function kindNamer(categories: readonly AxisCategory[]): (id: string) => string {
  const names = new Map(categories.map((c) => [c.id, c.label]));
  const shipped = new Map([...Object.entries(GONE_CATEGORIES), ...AXIS_LIST.categories.map((c) => [c.id, c.label] as const)]);
  return (id) => {
    if (id === OTHER_KIND) return 'Other';
    const name = names.get(id);
    if (name !== undefined) return name;
    const gone = shipped.get(id);
    return gone === undefined ? id : `${gone} (gone from the list)`;
  };
}

/** "28 Nov 14:05" for [at], in this computer's time zone. */
function when(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const answerWords = (a: { verdict: LabelVerdict; kind: string | null }, kindName: (id: string) => string) => `${VERDICT_NAMES[a.verdict]}${a.kind === null ? '' : ` · ${kindName(a.kind)}`}`;

/** An answer in a line, under a photo or beside it opened large: "Keep · People · in Results · 28 Nov 14:05". */
export function answerCaption(a: Answer, kindName: (id: string) => string): string {
  return `${answerWords(a, kindName)} · in ${SOURCE_NAMES[a.via]} · ${a.at === null ? 'no date' : when(a.at)}`;
}

/** The badge's signs: kept (pinned in the library) and trashed; the agent's answers start with a robot. */
export const BADGE_SIGNS = { keep: '📌', clutter: '🗑️', agent: '🤖' } as const;

/** One row of a [labelBadge]: an answer, and whether its verdict is wrong for the category (big) or only its category (slight). */
export interface BadgeRow {
  text: string;
  wrongVerdict: boolean;
}

/** Which photos the stamp filter shows: all, only those labelled with the other verdict, or any stamped. */
export type OtherwiseFilter = 'all' | 'verdict' | 'any';

/**
 * A stamp for a photo shown in [category]'s photos when a label says otherwise (2026-12-02), a row per labeller, yours
 * first: "📌 People" in a clutter category, "🤖 🗑️ Screenshots" (the agent's) in Products; a sign alone for an answer
 * with no category. Two strengths, as the mistakes differ: the other verdict (Keep in a clutter category, Clutter in a
 * keep one) is wrong; the same verdict with a category that isn't doing the work is slight: Clutter of a kind that
 * doesn't offer the photo ([offered], the clutter categories that do), Keep of another keep kind (one keeper is
 * credited with a photo). No row for an answer that fits, Clutter of a kind that offers it too (a smartwatch photo
 * in Screenshots, labelled Outfits, which also offers it), or one with no category to differ (Either, taste, the same
 * verdict with no kind, or a kind no longer in the list, [kinds]). Null with no row.
 */
export function labelBadge(book: LabelBook, key: string, category: StampTarget, kinds: ReadonlySet<string>, offered: readonly string[], kindName: (id: string) => string): BadgeRow[] | null {
  const rows = ([[YOU, ''], [AGENT, `${BADGE_SIGNS.agent} `]] as const).flatMap(([who, sign]): BadgeRow[] => {
    const a = answerOf(book, who, key);
    if (!a || (a.verdict !== 'keep' && a.verdict !== 'clutter')) return [];
    const kind = a.kind !== null && (a.kind === OTHER_KIND || kinds.has(a.kind)) ? a.kind : null;
    const text = `${sign}${BADGE_SIGNS[a.verdict]}${kind === null ? '' : ` ${kindName(kind)}`}`;
    if (a.verdict !== category.verdict) return [{ text, wrongVerdict: true }];
    if (category.id === null || kind === null || kind === category.id || (a.verdict === 'clutter' && offered.includes(kind))) return [];
    return [{ text, wrongVerdict: false }];
  });
  return rows.length === 0 ? null : rows;
}

/**
 * What a photo's labels are stamped against ([labelBadge]): a category, or with no [id], neither offered nor kept by one
 * (where a change leaves a photo: any Keep fits it, Clutter is the other verdict).
 */
export interface StampTarget {
  id: string | null;
  verdict: Verdict;
}

/** Where a change leaves a photo ([after], an outcome over [categories]), to stamp its labels against: its category, or none. */
export function stampTarget(after: Outcome, categories: readonly AxisCategory[]): StampTarget {
  if (after.verdict === 'none' || after.category === null) return NEITHER_STAMP;
  const c = categories[after.category];
  if (!c) throw new Error('A change leaves a photo in a category that isn’t in the list');
  return stampOf(c);
}

/** Neither offered nor kept: any Keep fits, Clutter is the other verdict. */
export const NEITHER_STAMP: StampTarget = { id: null, verdict: 'keep' };

/**
 * What the labels of a photo in Results' [category] are stamped against: the category, or for a neutral one, whose
 * photos are neither offered nor kept (2026-12-03), what fits that.
 */
export function stampOf(category: AxisCategory): StampTarget {
  return category.verdict === 'neutral' ? NEITHER_STAMP : { id: category.id, verdict: category.verdict };
}

/** Whether a photo's stamp ([labelBadge]) passes [filter]. */
export function passesOtherwise(rows: readonly BadgeRow[] | null, filter: OtherwiseFilter): boolean {
  if (filter === 'all') return true;
  return rows !== null && (filter === 'any' || rows.some((r) => r.wrongVerdict));
}

/** Of [keys], shown in [category]'s photos, those whose stamp passes [filter] ([passesOtherwise]). */
export function labelledOtherwise(book: LabelBook, keys: readonly string[], category: StampTarget,kinds: ReadonlySet<string>, offeredOf: (key: string) => readonly string[], filter: OtherwiseFilter): string[] {
  return keys.filter((k) => passesOtherwise(labelBadge(book, k, category, kinds, offeredOf(k), (id) => id), filter));
}

/** "3 of 120 with the other verdict", or "… labelled otherwise": the filter's line. */
export function otherwiseLine(found: number, of: number, filter: Exclude<OtherwiseFilter, 'all'>): string {
  return `${found.toLocaleString()} of ${of.toLocaleString()} ${filter === 'verdict' ? 'with the other verdict' : 'labelled otherwise'}`;
}

/** The filter's choices. */
export const OTHERWISE_OPTIONS: readonly { value: OtherwiseFilter; label: string }[] = [
  { value: 'all', label: 'All photos' },
  { value: 'verdict', label: 'Wrong verdict' },
  { value: 'any', label: 'Any mismatch' },
];

/** The photos [labels] gives [kind], in a fixed order (by key), for a sheet to relabel by number (2026-12-02). */
export function agentLabelledAs(labels: Labels, kind: string): string[] {
  return Object.keys(labels).filter((k) => labels[k]!.kind === kind).sort();
}

/** A near-duplicate's label a photo takes ([withDuplicates]), in a line: "Copy: Keep · People". */
export function copyCaption(label: PhotoLabel, kindName: (id: string) => string): string {
  return `Copy: ${answerWords(label, kindName)}`;
}

/**
 * The moments ([withDuplicates]) where labels were copied, among the photos [keys] (own labels that passed the
 * filter): the labelled photos the label came from, and the photos that take it. [seen]: [own] with the copies in.
 */
export function copiedGroups(keys: readonly string[], own: Labels, seen: Labels, moments: readonly (readonly string[])[]): { from: string[]; copies: string[] }[] {
  const wanted = new Set(keys);
  return moments
    .filter((m) => m.some((k) => wanted.has(k)))
    .map((m) => ({ from: m.filter((k) => own[k] !== undefined), copies: m.filter((k) => seen[k]?.copied === true) }))
    .filter((g) => g.copies.length > 0);
}

/**
 * Review labels' grid once a label changes while the filters stay: the photos it showed ([shown]) keep their places,
 * even those the new answer no longer fits, so a photo relabelled while open stays open with its new answer
 * (2026-12-01: labelling an Unsure photo Keep closed it). Photos [found] that now fit come after them. Only photos
 * [who] still has an answer for stay.
 */
export function heldReview(book: LabelBook, who: string, shown: readonly string[], found: readonly string[]): string[] {
  const kept = shown.filter((k) => answerOf(book, who, k) !== undefined);
  const known = new Set(kept);
  return [...kept, ...found.filter((k) => !known.has(k))];
}

/** How many photos a review found, and how many of them the grid shows. */
export function reviewLine(found: number, shown: number, copies: boolean): string {
  const n = (x: number) => x.toLocaleString();
  const what = copies ? 'photos in moments with copied labels' : `${found === 1 ? 'photo' : 'photos'}`;
  if (found === 0) return copies ? 'No copied labels among these.' : 'No labelled photos like that.';
  return shown < found ? `${n(found)} ${what}, the first ${n(shown)} shown.` : `${n(found)} ${what}.`;
}

/** A go-through of a review, one photo at a time, remembered so it can carry on after the page closes. */
export interface ReviewRun {
  filter: ReviewFilter;
  /** When it started: the photos you answered since are done. */
  startedAt: number;
}

/**
 * The photos of a go-through ([keys], found with its filter now) still to answer: those you haven't answered since it
 * started. Your answers, whoever's labels are reviewed: going through the agent's, you give your own.
 */
export function stillToReview(book: LabelBook, keys: readonly string[], startedAt: number): string[] {
  return keys.filter((k) => {
    const a = answerOf(book, YOU, k);
    return a === undefined || a.at === null || a.at < startedAt;
  });
}

/** The buttons of a review: going through what it found, and carrying on the go-through kept ([left] of it to answer). */
export function runButtons(found: number, run: { left: number; startedAt: number } | null): { start: string; carryOn: string | null } {
  const n = (x: number) => x.toLocaleString();
  return {
    start: `Go through these ${n(found)} one at a time…`,
    carryOn: run === null ? null : run.left === 0 ? `The go-through started ${when(run.startedAt)} is done` : `Carry on the go-through started ${when(run.startedAt)} (${n(run.left)} left)…`,
  };
}

export function saveRun(run: ReviewRun): string {
  return JSON.stringify(run);
}

/** A go-through as kept ([saveRun]), null when none is; refused when it can't be read. */
export function readRun(text: string | null): ReviewRun | null {
  if (text === null) return null;
  const raw = JSON.parse(text) as Partial<ReviewRun> | null;
  const f = raw?.filter as Partial<ReviewFilter> | undefined;
  const fields: (keyof ReviewFilter)[] = ['who', 'drawn', 'via', 'day', 'answer', 'kind', 'offered', 'top'];
  if (!raw || typeof raw.startedAt !== 'number' || !f || !fields.every((k) => typeof f[k] === 'string')) throw new Error('The review kept in this browser can’t be read');
  return raw as ReviewRun;
}

/** What a photo opened large says about its labels, and which of the buttons is your answer. */
export interface ZoomLabel {
  /** Your answer, or that you haven't given one (with a near-duplicate's label when it takes one). */
  yours: string;
  /** The agent's answer, when it gave one. */
  agent: string | null;
  chosen: LabelVerdict | null;
}

/**
 * Which category your Keep or Clutter for a photo opened large is about (2026-11-30: reviewing Results, a photo can
 * be clutter but offered by the wrong category): the question, that side's kinds to choose from, which is shown, and
 * whether it is saved. For clutter, the categories that offer the photo come first, marked, so a right one is saved
 * with one press; otherwise the AI's best guess of that side ([kindChoices]). A kind saved before that is no longer
 * among them (a category since taken out) is still shown. With no answer yet it asks too, so a category is given in
 * one step: for a photo offered, which clutter category should have offered it, otherwise which keeper should have
 * kept it; nothing is shown as chosen, and choosing one gives that answer ([withKind]). Null for Unsure or taste: an
 * answer of its own, with no category (2026-11-30: the clutter categories under a photo just labelled Unsure misled).
 */
export interface KindPicker {
  question: string;
  choices: { kind: string; label: string }[];
  /** The kind shown as chosen: the one saved, or else the first choice; '' with no Keep or Clutter given. */
  shown: string;
  shownLabel: string;
  saved: boolean;
}

/** The side a category is given for: your Keep or Clutter, or else Clutter for a photo offered, Keep for one not. */
function kindSide(answer: Answer | undefined, offered: readonly string[]): { verdict: 'keep' | 'clutter'; answered: boolean } {
  if (answer !== undefined && (answer.verdict === 'keep' || answer.verdict === 'clutter')) return { verdict: answer.verdict, answered: true };
  return { verdict: offered.length > 0 ? 'clutter' : 'keep', answered: false };
}

export function kindPicker(answer: Answer | undefined, guesses: readonly string[], kinds: readonly { id: string; label: string; verdict: Verdict }[], offered: readonly string[], kindName: (id: string) => string): KindPicker | null {
  if (answer !== undefined && (answer.verdict === 'unsure' || answer.verdict === 'taste')) return null;
  const { verdict, answered } = kindSide(answer, offered);
  const side = kindChoices(verdict, guesses, kinds);
  const offering = verdict === 'clutter' ? offered.filter((id) => side.some((c) => c.kind === id)) : [];
  const choices = [
    ...offering.map((id) => ({ kind: id, label: `${kindName(id)} (offered it)` })),
    ...side.filter((c) => !offering.includes(c.kind)).map((c) => ({ kind: c.kind, label: c.label })),
  ];
  const kind = answered ? answer!.kind : null;
  if (kind !== null && !choices.some((c) => c.kind === kind)) choices.unshift({ kind, label: kindName(kind) });
  const shown = answered ? choices.find((c) => c.kind === (kind ?? choices[0]!.kind))! : { kind: '', label: '' };
  const question = verdict === 'keep' ? 'What should have kept it?' : 'What should have offered it?';
  return {
    question: answered ? question : `${verdict === 'keep' ? 'Keep' : 'Clutter'}: ${question.toLowerCase()} Choosing one labels it ${verdict === 'keep' ? 'Keep' : 'Clutter'}.`,
    choices,
    shown: shown.kind,
    shownLabel: shown.label,
    saved: kind !== null,
  };
}

/** Your answer with [kind] given for it, from a photo opened large: your Keep or Clutter, or the one [kindPicker] asked about. */
export function withKind(answer: Answer | undefined, offered: readonly string[], kind: string): { verdict: LabelVerdict; kind: string } {
  return { verdict: kindSide(answer, offered).verdict, kind };
}

/**
 * Confirming a clutter category's finds once every photo in it was looked at and the wrong ones relabelled
 * (2026-11-30): the rest are right, so each photo neither you nor the agent answered becomes Clutter with that
 * category, and a Clutter of yours with no category gets it. Your Keep, Unsure, taste and a Clutter with a category
 * are left as they are: they are the corrections; so is a photo only the agent answered, which you left because you
 * agreed with it. Null when there is nothing left to label.
 */
export interface ConfirmCategory {
  keys: string[];
  button: string;
  question: string;
  done: string;
}

function toConfirm(book: LabelBook, key: string): boolean {
  const answer = answerOf(book, YOU, key);
  if (answer === undefined) return answerOf(book, AGENT, key) === undefined;
  return answer.verdict === 'clutter' && answer.kind === null;
}

export function confirmCategory(book: LabelBook, keys: readonly string[], kind: string, kindName: (id: string) => string): ConfirmCategory | null {
  const left = keys.filter((k) => toConfirm(book, k));
  if (left.length === 0) return null;
  const photos = `${left.length.toLocaleString()} ${left.length === 1 ? 'photo' : 'photos'}`;
  const label = `Clutter · ${kindName(kind)}`;
  return {
    keys: left,
    button: `Confirm the rest as ${kindName(kind)}…`,
    question: `Label ${left.length.toLocaleString()} of the ${keys.length.toLocaleString()} photos here ${label}: those neither you nor the agent labelled, and your Clutter with no category? The other labels stay as they are.`,
    done: `Labelled ${photos} ${label}.`,
  };
}

/** [book] with [keys] confirmed as Clutter with [kind] ([confirmCategory]), skipping any answered since in the meantime. */
export function confirmedCategory(book: LabelBook, keys: readonly string[], kind: string, at: number): LabelBook {
  return keys.reduce((b, k) => (toConfirm(b, k) ? answered(b, YOU, k, { verdict: 'clutter', kind }, 'results', at) : b), book);
}

export function zoomLabel(book: LabelBook, key: string, copied: PhotoLabel | undefined, kindName: (id: string) => string): ZoomLabel {
  const mine = answerOf(book, YOU, key);
  const its = answerOf(book, AGENT, key);
  const yours = mine ? `Your label: ${answerCaption(mine, kindName)}` : copied ? `Not labelled by you. Takes a near-duplicate’s label: ${answerWords(copied, kindName)}` : 'Not labelled by you.';
  return { yours, agent: its ? `The agent: ${answerCaption(its, kindName)}` : null, chosen: mine?.verdict ?? null };
}
