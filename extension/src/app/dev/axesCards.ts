// The developer clutter page's hover cards and tiles: a photo's scores set out for its card, and the grids of a change.

import { photoCaption, type CaptionPart, type CategoryPhoto } from '../search/clutter';
import { axisBreakdown, axisComparison, categoryParts, axisGroups, type AxisChange, type AxisLists, type AxisSettings, type Overlap, type PairException, type ScoredAxis, type BreakdownInput, type BreakdownSide } from '../search/clutterAxes';
import type { BadgeRow } from '../search/labelReview';
import type { Face } from '../ai/faces';
import type { Tile, TitledBreakdown } from './clutterUi';
import { SIDE_ROWS, type AxisWorked, type Scores, facesOf } from './axesWork';

/** A caption from [text], its category names and descriptions set apart as in the hover cards ([categoryParts]). */
export function captionOf(text: string, scored: ScoredAxis[]): CaptionPart[] {
  return categoryParts(text, scored.map((s) => s.category)).map((p) => ({ text: p.text, kind: p.kind, term: p.term }));
}

/** [cards] with their category names set apart, those of [scored] lists ([categoryParts]). */
function named(cards: TitledBreakdown[], ...scored: ScoredAxis[][]): TitledBreakdown[] {
  const labels = scored.flatMap((list) => list.map((s) => s.category));
  return cards.map((c) => ({
    ...c,
    titleParts: c.title === null ? undefined : categoryParts(c.title, labels),
    fold: c.fold ? { ...c.fold, summaryParts: categoryParts(c.fold.summary, labels), parts: named(c.fold.parts, ...scored) } : undefined,
  }));
}

/**
 * A side's scoring under its name, which has a line of its own (2026-11-27): the lines below it then start at the
 * same place, before and after a change alike. One title of two lines, so no more space between them than any two.
 */
function sideCards(s: BreakdownSide): TitledBreakdown[] {
  return [{ title: `${s.name}:\n${s.detail}`, side: true, breakdown: { heading: '', rows: s.rows, more: s.more > 0 ? `and ${s.more.toLocaleString()} more, lower` : null } }];
}

/** A photo's hover card: its outcome, then its best subjects and best settings, under [title] when there are two. */
export function axisCards(row: Float32Array, scored: ScoredAxis[], overlap: Overlap, settings: AxisSettings, exceptions: readonly PairException[], title: string | null, shown: number | 'large' = SIDE_ROWS, faces?: readonly Face[] | null): TitledBreakdown[] {
  const b = axisBreakdown(row, scored, overlap, settings, exceptions, shown, faces);
  // A part's name and its outcome on one line ("Now · Clutter: Products is clutter"); without a name, the outcome alone.
  const empty = { heading: '', rows: [], more: null };
  const tagsLine: TitledBreakdown[] = b.tagsLine === null ? [] : [{ title: b.tagsLine, side: true, joined: true, small: true, breakdown: empty }];
  return named([{ title: title === null ? b.outcome : `${title} · ${b.outcome}`, breakdown: empty }, ...tagsLine, ...b.sides.flatMap(sideCards)], scored);
}

/** A photo's breakdown under two lists or settings ([names]), each part said once where they agree ([axisComparison]). */
export function comparedCards(before: BreakdownInput, after: BreakdownInput, names: readonly [string, string]): TitledBreakdown[] {
  const c = axisComparison(before, after, names, SIDE_ROWS);
  const empty = { heading: '', rows: [], more: null };
  // Three sections: what each part comes to, each side that changed, and what didn't change; one divider between sections.
  const changed = c.changed.flatMap((s): TitledBreakdown[] => [{ title: `${s.name}:\n${s.before}`, side: true, breakdown: { heading: '', rows: s.beforeRows, more: null } }, { title: '↓', side: true, joined: true, arrow: true, breakdown: empty }, { title: s.after, side: true, joined: true, breakdown: { heading: '', rows: s.rows, more: null } }]);
  const rest: TitledBreakdown[] = c.unchangedLine === null ? c.unchanged.flatMap(sideCards) : [{ title: null, breakdown: empty, fold: { summary: c.unchangedLine, parts: c.unchanged.flatMap(sideCards) } }];
  // An outcome's lines as one title, a line each, so they sit as close as any two lines (2026-11-27).
  const lines = (texts: string[], first: boolean): TitledBreakdown[] => [{ title: texts.join('\n'), side: true, joined: !first, breakdown: empty }];
  const outcome = [...lines(c.summary.before, true), ...(c.summary.after ? [{ title: '↓', side: true, joined: true, arrow: true, breakdown: empty }, ...lines(c.summary.after, false)] : [])];
  return named([...outcome, ...changed, ...rest], before.scored, after.scored);
}

/** A counted photo's tile: its caption, its hover card with the scores, and its stamp. */
export function photoTile(p: CategoryPhoto, worked: AxisWorked, scores: Scores, settings: AxisSettings, exceptions: PairException[], badge: BadgeRow[] | null): Tile {
  const row = scores.rows.get(p.mediaKey);
  if (!row) throw new Error('A counted photo is missing from the scores');
  return { mediaKey: p.mediaKey, thumbUrl: worked.photos.get(p.mediaKey)?.thumbUrl ?? null, caption: captionOf(photoCaption(p), worked.scored), breakdowns: () => axisCards(row, scores.scored, scores.overlap, settings, exceptions, null, SIDE_ROWS, facesOf(p.mediaKey)), everything: () => axisCards(row, scores.scored, scores.overlap, settings, exceptions, null, 'large', facesOf(p.mediaKey)), badge };
}

/** The photos a change makes leave, join or move, as grids with hover cards for now and after, and Stay under those leaving. */
export function changeGrids(effects: { leaves: AxisChange[]; joins: AxisChange[]; moves: AxisChange[] }, lists: AxisLists, tile: (change: AxisChange) => Tile): { key: string; title: string; open: boolean; tiles: Tile[] }[] {
  return [
    ...axisGroups(effects.leaves, lists.before, (c) => c.before.category!).map((g) => ({ key: `leave ${g.key}`, title: `Leave ${g.title}`, open: true, tiles: g.changes.map(tile) })),
    ...axisGroups(effects.joins, lists.after, (c) => c.after.category!).map((g) => ({ key: `join ${g.key}`, title: `Join ${g.title}`, open: true, tiles: g.changes.map(tile) })),
    ...(effects.moves.length === 0 ? [] : [{ key: 'moves', title: `Moved between suggestions · ${effects.moves.length.toLocaleString()}`, open: false, tiles: effects.moves.map(tile) }]),
  ];
}
