// Panels of the developer clutter page: the categories' cards, the stamp filter, the list and how it differs from what ships, the pairs.

import { useMemo, useState } from 'react';
import { categorySamples, countLine, type CategoryCount, type CategoryPhoto } from '../search/clutter';
import { axisListSummary, type AxisCategory, type AxisSettings, type PairException, type PairRow } from '../search/clutterAxes';
import { otherwiseLine, stampOf, NEITHER_STAMP, OTHERWISE_OPTIONS, type BadgeRow, type StampTarget, type OtherwiseFilter, type FilterOption } from '../search/labelReview';
import { Info, PhotoGrid, SAMPLE, type Preview, type Tile } from './clutterUi';
import type { AxisWorked, Scores } from './axesWork';
import { photoTile } from './axesCards';

/**
 * The photos that come to neither with no side that counts (2026-12-04), all of them, each captioned by its best
 * subject; with the stamp filter on, only those it lets through ([shown]).
 */
export function UndecidedCard({ line, photos, shown, worked, scores, settings, exceptions, preview, badgeOf }: {
  line: string; photos: CategoryPhoto[]; shown: string[] | null; worked: AxisWorked; scores: Scores; settings: AxisSettings; exceptions: PairException[]; preview: Preview;
  badgeOf: (mediaKey: string, target: StampTarget) => BadgeRow[] | null;
}) {
  const [open, setOpen] = useState(false);
  const listed = useMemo(() => (shown === null ? photos : photos.filter((p) => shown.includes(p.mediaKey))), [photos, shown]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{line}</summary>
      {open && (
        <>
          <p className="clutter-sample-title">Each by its best subject, the highest scores first</p>
          <PhotoGrid tiles={listed.map((p) => photoTile(p, worked, scores, settings, exceptions, badgeOf(p.mediaKey, NEITHER_STAMP)))} preview={preview} />
        </>
      )}
    </details>
  );
}

/** A clutter or keep category's photos: samples, and Open all, where a clutter one's can be buffed. */
export function AxisCategoryCard({ count, worked, scores, settings, exceptions, preview, openAll, badgeOf, otherwise }: {
  count: CategoryCount; worked: AxisWorked; scores: Scores; settings: AxisSettings; exceptions: PairException[]; preview: Preview; openAll: () => void;
  badgeOf: (mediaKey: string, target: StampTarget) => BadgeRow[] | null;
  /** With the filter on, the photos it lets through ([labelledOtherwise]), shown in place of the samples; null with it off. */
  otherwise: { keys: string[]; filter: Exclude<OtherwiseFilter, 'all'> } | null;
}) {
  const [open, setOpen] = useState(false);
  const otherwisePhotos = useMemo(() => (open && otherwise ? count.trashable.filter((p) => otherwise.keys.includes(p.mediaKey)) : null), [open, otherwise, count]);
  const samples = useMemo(() => (open ? categorySamples(count, SAMPLE) : null), [open, count]);
  const tile = (p: CategoryPhoto): Tile => photoTile(p, worked, scores, settings, exceptions, badgeOf(p.mediaKey, stampOf(count.category as AxisCategory)));
  const grid = (title: string, photos: CategoryPhoto[]) =>
    photos.length > 0 && (
      <>
        <p className="clutter-sample-title">{title}</p>
        <PhotoGrid tiles={photos.map(tile)} preview={preview} />
      </>
    );
  const c = count.category as AxisCategory;
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{countLine(count)}{otherwise && ` · ${otherwiseLine(otherwise.keys.length, count.trashable.length, otherwise.filter)}`}</summary>
      {otherwisePhotos && grid(otherwise?.filter === 'verdict' ? 'Labelled with the other verdict, by you or the agent, best match first' : 'Labelled otherwise, by you or the agent, best match first', otherwisePhotos)}
      {samples && !otherwise && (
        <>
          <div className="buttons clutter-show-all">
            <button onClick={openAll}>Open all {count.trashable.length.toLocaleString()} in a new tab</button>            {c.verdict === 'clutter' && (
              <span className="muted small">
                There, a photo opened large can be buffed out of {c.label}: {c.axis === 'form' ? 'a form of its tag that isn’t clutter (Not a screenshot)' : 'a subject or setting that keeps it'} strengthened just enough, shown first for every photo it changes.
              </span>
            )}
          </div>
          {grid('Best: the highest scores (Search will show these first)', samples.best)}
          {grid('Riskiest: the smallest leads that still made it (Search will show these last, below “Show all”)', samples.riskiest)}
          {grid('Lowest scores still counted (developer page only, to compare with Riskiest)', samples.lowestScores)}
          {grid('Just missed: too close to the next of its kind to count; would be clutter here if it counted (developer page only)', samples.justMissed)}
        </>
      )}
    </details>
  );
}

/** The stamp filter (2026-12-02): all photos, only those labelled with the other verdict, or any stamped; [line] says how many. */
export function OtherwiseChoice({ value, onChange, line }: { value: OtherwiseFilter; onChange: (filter: OtherwiseFilter) => void; line: string | null }) {
  return (
    <div className="clutter-otherwise small">
      <span>Show</span>
      <div className="segmented" role="group" aria-label="Photos labelled otherwise">
        {OTHERWISE_OPTIONS.map((o) => <button key={o.value} className={value === o.value ? 'selected' : ''} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
      <Info>A stamp says a label differs from the category the photo is in. Red: the other verdict (a keeper offered, or clutter kept). Grey: only the category (one that doesn’t offer or keep it). 🤖: the agent’s label.</Info>
      {line && <span className="muted">{line}</span>}
    </div>
  );
}

/** One of Review labels' filters: a list of choices. */
export function ReviewSelect({ label, value, options, onChange }: { label: string; value: string; options: readonly FilterOption[]; onChange: (value: string) => void }) {
  return (
    <select aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/**
 * How the page's list and saved settings differ from what ships, the face vote and trips included: what is being
 * compared when the page's counts are set beside the Categories tab's, and what an export would ship.
 */
export function ShippedView({ lines, copied, onCopy }: { lines: string[]; copied: string | null; onCopy: () => void }) {
  if (lines.length === 0) return <p className="muted small">The categories and settings are what ships: the Clutter tab counts as this page does.</p>;
  return (
    <details className="clutter-list-changes">
      <summary>
        Differs from what ships · {lines.length.toLocaleString()} <span className="muted small">(the Clutter tab and users have what ships; an export would ship these)</span>
      </summary>
      <ul className="small">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <div className="buttons">
        <button onClick={onCopy}>Copy</button>
        {copied && <span className="muted small">{copied}</span>}
      </div>
    </details>
  );
}

/** The list, weights and leads, always open to editing ([children]: the editor), then how it differs from the shipped list, folded away. */
export function AxisListView({ list, changes, copied, open, onToggle, onCopy, canReset, onReset, children }: {
  list: { categories: AxisCategory[]; exceptions: PairException[] };
  /** Whether the list is open: kept by the page. */
  open: boolean;
  onToggle: (open: boolean) => void;
  changes: string[];
  copied: string | null;
  onCopy: () => void;
  canReset: boolean;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <details className="clutter-categories" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary>
        Categories: {axisListSummary(list)}
        {changes.length > 0 && ' (edited)'}
      </summary>
      {children}
      {changes.length > 0 && (
        <details className="clutter-list-changes">
          <summary>Added on top of the shipped list · {changes.length.toLocaleString()} <span className="muted small">(in this browser only; the shipped list is unchanged)</span></summary>
          <ul className="small">{changes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="buttons">
            <button onClick={onCopy}>Copy changes</button>
            <button disabled={!canReset} onClick={onReset}>Reset to the shipped list…</button>
            {copied && <span className="muted small">{copied}</span>}
          </div>
        </details>
      )}
    </details>
  );
}

/** Pairs of subject and setting: what each comes to, how many photos, and a button to see them. */
export function PairTable({ rows, onOpen }: { rows: PairRow[]; onOpen: (row: PairRow) => void }) {
  return (
    <table className="clutter-pairs">
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.subject} ${r.setting}`}>
            <td>{r.subject}</td>
            <td className="muted">in</td>
            <td>{r.setting}</td>
            <td className={`clutter-pair-${r.verdict}`}>{r.verdict === 'none' ? 'neither' : r.verdict === 'keep' ? 'kept' : 'clutter'}</td>
            <td className="mono">{r.count.toLocaleString()}</td>
            <td><button onClick={() => onOpen(r)}>Open</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
