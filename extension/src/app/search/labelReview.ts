// Review labels (2026-11-28): every labeller's answers, found again by who gave them, how the photo was drawn, where
// and on which day it was answered, the answer and kind, what the list does with it now, and what the AI sees in
// it; then looked at in a grid or answered again one at a time. Replaces Review my random labels, Label again:
// unsure or missing a kind, and Label these again, which were each one such filter. Also what a photo opened large
// says about its labels, with buttons to answer it there.

import { offeredIn, OTHER_KIND, type LabelVerdict, type Labels, type PhotoLabel } from './clutterLabels';
import type { AxisCategory, AxisMatch, PairException } from './clutterAxes';
import type { ClutterPhoto } from './clutter';
import { AGENT, answerOf, labellerOf, LABEL_SOURCES, YOU, type Answer, type LabelBook, type LabelSource } from './labelBook';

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

const VERDICT_NAMES: Record<LabelVerdict, string> = { keep: 'Keep', clutter: 'Clutter', unsure: 'Unsure', taste: 'Taste' };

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

/** A kind's name for [categories]: Other, the category's label, or the id of a kind the list no longer has. */
export function kindNamer(categories: readonly AxisCategory[]): (id: string) => string {
  const names = new Map(categories.map((c) => [c.id, c.label]));
  return (id) => (id === OTHER_KIND ? 'Other' : names.get(id) ?? id);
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

export function zoomLabel(book: LabelBook, key: string, copied: PhotoLabel | undefined, kindName: (id: string) => string): ZoomLabel {
  const mine = answerOf(book, YOU, key);
  const its = answerOf(book, AGENT, key);
  const yours = mine ? `Your label: ${answerCaption(mine, kindName)}` : copied ? `Not labelled by you. Takes a near-duplicate’s label: ${answerWords(copied, kindName)}` : 'Not labelled by you.';
  return { yours, agent: its ? `The agent: ${answerCaption(its, kindName)}` : null, chosen: mine?.verdict ?? null };
}
