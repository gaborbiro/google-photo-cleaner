// The label book (2026-11-28): every labeller's answers in one place, the user's and the agent's alike, kept in
// this browser for the developer page. One answer per photo per labeller, the latest from whichever screen gave
// it (the idea of clutter changes over time, and the latest answer is the one that holds); with when and where it
// was given, to find it again. Which photos were drawn at random is kept apart from the answers: it is how a
// photo was chosen, not what was said about it, so a later answer from another screen leaves it a random photo.
// A labeller's answers never touch another's: they are compared (bothLabels), never merged.

import { readLabels, type KeptLabel, type LabelVerdict, type Labels, type PhotoLabel } from './clutterLabels';

/** The user, who labels on the developer page. */
export const YOU = 'you';
/** The coding agent, whose answers come through the lab folder (agentLabel). */
export const AGENT = 'agent';

/**
 * Where an answer was given: Label edges and misses ('edge'), Label random photos ('random'), Review labels
 * ('review'), a photo opened large in Results ('results'), by number through the lab folder ('lab'), or a photo
 * opened large from what a change does, before Apply ('changes', 2026-11-29).
 */
export type LabelSource = 'edge' | 'random' | 'review' | 'results' | 'lab' | 'changes';
export const LABEL_SOURCES: readonly LabelSource[] = ['edge', 'random', 'review', 'results', 'lab', 'changes'];

/** One labeller's latest answer for a photo. */
export interface Answer {
  verdict: LabelVerdict;
  /** As [PhotoLabel.kind]: a kind for keep or clutter, or null; never one for unsure or taste. */
  kind: string | null;
  /** When it was given (ms since 1970); null for answers from before 2026-11-28, when no date was kept. */
  at: number | null;
  via: LabelSource;
}

export interface Labeller {
  /** By photo key. */
  answers: Record<string, Answer>;
  /** The photos drawn at random for this labeller, answered or not: their answers measure the library. */
  drawn: string[];
}

export interface LabelBook {
  version: 1;
  /** By labeller: [YOU], [AGENT], and any other added later. */
  labellers: Record<string, Labeller>;
}

export const emptyBook = (): LabelBook => ({ version: 1, labellers: {} });

const none: Labeller = { answers: {}, drawn: [] };

export function labellerOf(book: LabelBook, who: string): Labeller {
  return book.labellers[who] ?? none;
}

export function answerOf(book: LabelBook, who: string, key: string): Answer | undefined {
  return labellerOf(book, who).answers[key];
}

const withLabeller = (book: LabelBook, who: string, labeller: Labeller): LabelBook => ({ ...book, labellers: { ...book.labellers, [who]: labeller } });

/** [book] with [who]'s answer for [key] replaced by this one: the latest answer is the one that holds. */
export function answered(book: LabelBook, who: string, key: string, answer: { verdict: LabelVerdict; kind: string | null }, via: LabelSource, at: number): LabelBook {
  if ((answer.verdict === 'unsure' || answer.verdict === 'taste') && answer.kind !== null) throw new Error(`An answer of ${answer.verdict} can’t have a kind`);
  const l = labellerOf(book, who);
  return withLabeller(book, who, { ...l, answers: { ...l.answers, [key]: { verdict: answer.verdict, kind: answer.kind, at, via } } });
}

/** Where a photo opened large saves your answer from its category box: Results, Review labels and a change's photos. */
export const VIEWER_SOURCES: readonly LabelSource[] = ['results', 'review', 'changes'];

/** One of your answers given in a photo opened large ([viewerAnswerRows]), by number, no key. */
export interface ViewerAnswerRow {
  number: number;
  /** When (ms since 1970), and the seconds since the answer before it in the list (null for the first). */
  at: number;
  gap: number | null;
  via: LabelSource;
  verdict: LabelVerdict;
  kind: string | null;
  /** The categories that offer the photo now. */
  offered: string[];
}

/**
 * [who]'s answers given in a photo opened large ([VIEWER_SOURCES]) since [since], oldest first, numbered, with the
 * seconds between each and the one before (2026-12-04: ← and → in the large photo also stepped a focused category box
 * and saved it; answers saved a second or two apart, photo after photo, are those to check). [keys] in the rows' order,
 * to keep as a draw. [offeredOf]: the categories that offer a photo now.
 */
export function viewerAnswerRows(book: LabelBook, who: string, since: number, offeredOf: (key: string) => string[]): { keys: string[]; rows: ViewerAnswerRow[] } {
  const listed = Object.entries(labellerOf(book, who).answers)
    .filter((e): e is [string, Answer & { at: number }] => e[1].at !== null && e[1].at >= since && VIEWER_SOURCES.includes(e[1].via))
    .sort((a, b) => a[1].at - b[1].at);
  const rows = listed.map(([key, a], i): ViewerAnswerRow => ({
    number: i + 1,
    at: a.at,
    gap: i === 0 ? null : +((a.at - listed[i - 1]![1].at) / 1000).toFixed(1),
    via: a.via,
    verdict: a.verdict,
    kind: a.kind,
    offered: offeredOf(key),
  }));
  return { keys: listed.map(([key]) => key), rows };
}

/**
 * [book] with every labeller's answers of kind [from] given kind [to] instead, their verdict, date and source kept: a
 * category merged into another (2026-12-02: Screen photos into Screenshots), not a new answer. [moved]: how many, by
 * labeller.
 */
export function movedKind(book: LabelBook, from: string, to: string): { book: LabelBook; moved: Record<string, number> } {
  if (from === to) throw new Error(`Labels can't be moved from ${from} to itself`);
  const moved: Record<string, number> = {};
  const labellers: Record<string, Labeller> = {};
  for (const [who, l] of Object.entries(book.labellers)) {
    let n = 0;
    const answers = Object.fromEntries(Object.entries(l.answers).map(([key, a]) => (a.kind === from ? (n++, [key, { ...a, kind: to }]) : [key, a])));
    labellers[who] = n === 0 ? l : { ...l, answers };
    if (n > 0) moved[who] = n;
  }
  return { book: { ...book, labellers }, moved };
}

/** [book] with [who]'s answer for [key] taken away, as if never given; a photo drawn at random stays drawn. */
export function cleared(book: LabelBook, who: string, key: string): LabelBook {
  const l = labellerOf(book, who);
  if (l.answers[key] === undefined) return book;
  const { [key]: _, ...rest } = l.answers;
  return withLabeller(book, who, { ...l, answers: rest });
}

/** [book] with [keys] among [who]'s photos drawn at random (each once). */
export function drawnAtRandom(book: LabelBook, who: string, keys: readonly string[]): LabelBook {
  const l = labellerOf(book, who);
  const had = new Set(l.drawn);
  const added = keys.filter((k) => !had.has(k) && (had.add(k), true));
  return added.length === 0 ? book : withLabeller(book, who, { ...l, drawn: [...l.drawn, ...added] });
}

/**
 * The answer a photo opened large gets from a button (Results, Review labels): the verdict alone, with the kind
 * given before kept when the verdict is the same (it doesn't contradict it), none otherwise.
 */
export function buttonAnswer(earlier: Answer | undefined, verdict: 'keep' | 'clutter' | 'unsure'): { verdict: LabelVerdict; kind: string | null } {
  return { verdict, kind: earlier !== undefined && earlier.verdict === verdict ? earlier.kind : null };
}

/** [who]'s labels as the scores read them ([Labels]): each answered photo, marked random when it was drawn so. */
export function labelsOf(book: LabelBook, who: string): Labels {
  const l = labellerOf(book, who);
  const drawn = new Set(l.drawn);
  return Object.fromEntries(Object.entries(l.answers).map(([key, a]): [string, PhotoLabel] => [key, drawn.has(key) ? { verdict: a.verdict, kind: a.kind, random: true } : { verdict: a.verdict, kind: a.kind }]));
}

/**
 * The book made from the labels kept before it (until 2026-11-28): the user's ([user], `dev-clutter-labels`) and the
 * agent's ([agent], `dev-clutter-agent-labels`). Every answer and every random photo carried over; no dates, as none
 * were kept. Where an answer was given is told by its marks: answered again in "Review my random labels" → review,
 * otherwise random → random, the rest → edge (Label again… and Label these again… can't be told apart); the
 * agent's → lab.
 */
export function bookFromKept(user: string | null, agent: string | null): LabelBook {
  const labeller = (kept: Record<string, KeptLabel>, via: (l: KeptLabel) => LabelSource): Labeller => ({
    answers: Object.fromEntries(Object.entries(kept).map(([key, l]) => [key, { verdict: l.verdict, kind: l.kind, at: null, via: via(l) }])),
    drawn: Object.entries(kept).filter(([, l]) => l.random === true).map(([key]) => key),
  });
  const book = emptyBook();
  const mine = readLabels(user);
  const its = readLabels(agent);
  if (Object.keys(mine).length > 0) book.labellers[YOU] = labeller(mine, (l) => (l.reviewed ? 'review' : l.random ? 'random' : 'edge'));
  if (Object.keys(its).length > 0) book.labellers[AGENT] = labeller(its, () => 'lab');
  return book;
}

export function saveBook(book: LabelBook): string {
  return JSON.stringify(book);
}

const VERDICTS: readonly LabelVerdict[] = ['keep', 'clutter', 'unsure', 'taste'];

/** The book as kept ([saveBook]); refused with the reason when it can't be read, so no answer is lost silently. */
export function readBook(text: string): LabelBook {
  const raw: unknown = JSON.parse(text);
  const fail = (why: string): never => {
    throw new Error(`The label book kept in this browser can’t be read: ${why}`);
  };
  if (typeof raw !== 'object' || raw === null || (raw as LabelBook).version !== 1) fail('not a label book of version 1');
  const labellers = (raw as LabelBook).labellers;
  if (typeof labellers !== 'object' || labellers === null || Array.isArray(labellers)) fail('no labellers');
  for (const [who, l] of Object.entries(labellers)) {
    if (typeof l !== 'object' || l === null || typeof l.answers !== 'object' || l.answers === null || !Array.isArray(l.drawn) || !l.drawn.every((k) => typeof k === 'string')) fail(`${who}'s labels`);
    for (const [key, a] of Object.entries(l.answers)) {
      const ok = typeof a === 'object' && a !== null && VERDICTS.includes(a.verdict) && (a.kind === null || typeof a.kind === 'string') && (a.at === null || typeof a.at === 'number') && LABEL_SOURCES.includes(a.via);
      if (!ok) fail(`${who}'s answer for ${key.slice(0, 6)}…`);
      if ((a.verdict === 'unsure' || a.verdict === 'taste') && a.kind !== null) fail(`${who}'s answer for ${key.slice(0, 6)}… gives a kind to ${a.verdict}`);
    }
  }
  return raw as LabelBook;
}

/** The book kept in this browser ([text]), or, before there was one, the one made from the labels kept before it. */
export function loadBook(text: string | null, user: string | null, agent: string | null): LabelBook {
  return text === null ? bookFromKept(user, agent) : readBook(text);
}
