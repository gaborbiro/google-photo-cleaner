// The developer clutter page's labelling screen: one photo at a time, from the keyboard.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Verdict } from '../search/clutterAxes';
import { OTHER_KIND, earlierAnswer, kindChoices, moveInGrid, type LabelMode, type Labels, type PhotoLabel } from '../search/clutterLabels';
import { useOverlayKeys, usePageScrollLocked, ZOOM_PX, type Preview } from './clutterUi';

/** The columns of the kinds' grid (`.clutter-kinds` in app.css): ↑ ↓ move a whole row. */
const KIND_COLUMNS = 2;

/**
 * Labelling, one photo at a time, from the keyboard, all on one screen (2026-11-24). First the answer: Space (or
 * K) keep, Delete clutter, U unsure, which saves. After Keep or Clutter, what should have decided the photo: that
 * side's kinds ([kindChoices]), the AI's best guess highlighted; Enter or the same key again, a click, or a kind's
 * key saves with it; Backspace goes back to the answer. Simple mode saves the answer alone. Backspace on the answer
 * goes back a photo, Shift+Delete clears an answer, → skips a photo labelled before, ← goes back a photo (both only on the answer, as the arrows move between kinds). (2026-11-25: clutter was Enter, which also confirmed, so Enter on
 * a keeper picked with the arrows switched to Clutter instead; Enter now only confirms.) (Taste, from before, is no
 * longer offered here; its labels still count as taste.)
 */
export function LabelScreen({ mode, onMode, queue, labels, kinds, guesses, thumbUrl, preview, onLabel, onSkip, onUndo, onClear, onClose }: {
  /** With the kind after the answer, or simple: Keep, Clutter or Unsure alone; switched on the screen, for anyone. */
  mode: LabelMode;
  onMode: (mode: LabelMode) => void;
  /** The photos still to label, in order. */
  queue: string[];
  labels: Labels;
  /** What a photo can be ([isLabelKind]), by id, with its side. */
  kinds: { id: string; label: string; verdict: Verdict }[];
  guesses: (key: string) => string[];
  thumbUrl: (key: string) => string | null;
  preview: Preview;
  onLabel: (key: string, label: PhotoLabel) => void;
  /** Moves on past a photo labelled before, its label as it was; Back returns to it. */
  onSkip: (key: string) => void;
  /** Goes back to the photo labelled last here, its label kept; false when there is none. */
  onUndo: () => boolean;
  /** Takes the photo's label away: unlabelled, as if never answered. */
  onClear: (key: string) => void;
  onClose: () => void;
}) {
  const key = queue[0] ?? null;
  const simple = mode === 'simple';
  // Keep or Clutter pressed, its kinds shown; null while the answer is asked.
  const [asking, setAsking] = useState<'keep' | 'clutter' | null>(null);
  const [selected, setSelected] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const order = useMemo(() => (key ? guesses(key) : []), [key, guesses]);
  const choices = useMemo(() => (asking ? kindChoices(asking, order, kinds) : []), [asking, order, kinds]);
  const label = key ? labels[key] : undefined;
  // Gone back to a photo labelled before: its answer is marked, and its kind when that answer's kinds are shown.
  const earlier = useMemo(() => earlierAnswer(label, choices.map((c) => c.kind), simple), [label, choices, simple]);
  const earlierHere = asking !== null && earlier.answer === asking ? earlier.chosen : null;
  useEffect(() => {
    setAsking(null);
  }, [key, simple]);
  useEffect(() => {
    setSelected(earlierHere ?? 0);
  }, [key, asking, earlierHere]);
  const choiceButtons = useRef<(HTMLButtonElement | null)[]>([]);
  // The highlighted kind is always in view, also when the arrows move it past the column's scrolled edge.
  useEffect(() => {
    choiceButtons.current[selected]?.scrollIntoView({ block: 'nearest' });
  }, [selected, asking]);
  useEffect(() => {
    setUrl(null);
    if (!key) return;
    let alive = true;
    const own = thumbUrl(key);
    if (own) preview(own, ZOOM_PX).then((u) => alive && setUrl(u), (error: unknown) => console.warn('Photo Cleaner: a preview didn’t load', error));
    // The next one, so it is ready.
    const next = queue[1] ? thumbUrl(queue[1]) : null;
    if (next) preview(next, ZOOM_PX).catch((error: unknown) => console.warn('Photo Cleaner: a preview didn’t load', error));
    return () => {
      alive = false;
    };
  }, [key, queue, thumbUrl, preview]);
  const save = (verdict: 'keep' | 'clutter' | 'unsure', kind: string | null) => {
    if (key) onLabel(key, { verdict, kind });
  };
  // Keep or Clutter: in simple mode saved at once; otherwise its kinds are shown, and pressed again it saves with the highlighted one.
  const answer = (verdict: 'keep' | 'clutter') => {
    if (simple) save(verdict, null);
    else if (asking === verdict) save(verdict, choices[selected]!.kind);
    else setAsking(verdict);
  };
  usePageScrollLocked();
  useOverlayKeys((e) => {
    const k = e.key.toLowerCase();
    // A button tapped last keeps the focus: Enter or Space would click it too, and label a second photo. The arrows would scroll.
    if (['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    if (e.key === 'Escape') onClose();
    else if (e.key === 'Backspace') {
      if (asking) setAsking(null);
      else onUndo();
    } else if (!key) return;
    else if (e.key === 'Delete' && e.shiftKey) {
      if (earlier.answer !== null) onClear(key);
    } else if (k === 'k' || e.key === ' ') answer('keep');
    else if (e.key === 'Delete') answer('clutter');
    else if (k === 'u') save('unsure', null);
    // → on the answer passes over a photo labelled before, its label kept (2026-11-26: going through a list again
    // needed Space or Del for each). Not on a new photo: skipping the hard ones of a random sample would flatter it.
    else if (!asking && e.key === 'ArrowRight') {
      if (earlier.answer !== null) onSkip(key);
    } else if (!asking && e.key === 'ArrowLeft') onUndo();
    else if (!asking) return;
    // Enter confirms the highlighted kind, on either side.
    else if (e.key === 'Enter') save(asking, choices[selected]!.kind);
    else if (e.key === 'ArrowDown') setSelected((s) => moveInGrid(s, 'down', choices.length, KIND_COLUMNS));
    else if (e.key === 'ArrowUp') setSelected((s) => moveInGrid(s, 'up', choices.length, KIND_COLUMNS));
    else if (e.key === 'ArrowLeft') setSelected((s) => moveInGrid(s, 'left', choices.length, KIND_COLUMNS));
    else if (e.key === 'ArrowRight') setSelected((s) => moveInGrid(s, 'right', choices.length, KIND_COLUMNS));
    else {
      // A kind's key saves with it.
      const chosen = choices.find((c) => c.key === k);
      if (chosen) save(asking, chosen.kind);
    }
  });
  const done = Object.keys(labels).length;
  // The kind given with the earlier answer, on that answer's button only.
  const earlierKind = label && (label.verdict === 'keep' || label.verdict === 'clutter') && label.kind !== null ? (label.kind === OTHER_KIND ? 'Other' : kinds.find((c) => c.id === label.kind)?.label ?? null) : null;
  const answerClass = (verdict: 'keep' | 'clutter' | 'unsure') => `clutter-answer ${verdict}${earlier.answer === verdict ? ' chosen' : ''}${asking === verdict ? ' asking' : ''}`;
  return (
    <div className="viewer clutter-labeller" role="dialog" aria-modal="true" aria-label="Label photos">
      <div className="clutter-viewer-body">
        {/* The count and question over the photo only, so the answers beside it get the full height. */}
        <div className="clutter-label-main">
          <div className="clutter-label-info">
            <span className="mono">{key ? `${queue.length.toLocaleString()} to go` : 'All labelled'} · {done.toLocaleString()} labelled in all</span>
            <span className="muted">If Photo Cleaner offered this for the trash, would that be fine, or wrong?</span>
          </div>
          <div className="viewer-photo">{key ? (url ? <img src={url} alt="" /> : <span className="muted">Loading…</span>) : <span className="muted">Nothing left to label in this sample. Esc closes.</span>}</div>
        </div>
        {/* Beside the photo, so the eyes don't leave it; large, so a touch screen works as well as the keys. */}
        <div className="clutter-label-side">
          {/* For anyone, off by default: simple asks only keep, clutter or unsure. */}
          <label className="clutter-switch">
            <input type="checkbox" role="switch" checked={simple} onChange={(e) => onMode(e.target.checked ? 'simple' : 'kinds')} />
            <span className="clutter-switch-track" aria-hidden="true" />
            Simple mode
          </label>
          {earlier.answer !== null && <p className="clutter-earlier small">Labelled before: your answer is marked ✓. Give it again, another, or clear it (Shift+Delete).</p>}
          <button className={answerClass('keep')} disabled={!key} onClick={() => answer('keep')}>
            <kbd>Space</kbd> Keep. Don't offer{earlier.answer === 'keep' && ' ✓'}
            {earlier.answer === 'keep' && earlierKind && <span className="clutter-answer-kind"> · {earlierKind}</span>}
          </button>
          <button className={answerClass('clutter')} disabled={!key} onClick={() => answer('clutter')}>
            <kbd>Del</kbd> Clutter. Fine to offer for the trash{earlier.answer === 'clutter' && ' ✓'}
            {earlier.answer === 'clutter' && earlierKind && <span className="clutter-answer-kind"> · {earlierKind}</span>}
          </button>
          <button className={answerClass('unsure')} disabled={!key} onClick={() => save('unsure', null)}>
            <kbd>U</kbd> Either: fine both ways{earlier.answer === 'unsure' && ' ✓'}
          </button>
          {asking && (
            <fieldset className={`clutter-answer clutter-kinds-box ${asking}`} disabled={!key}>
              <legend>{asking === 'keep' ? 'Keep: what should have kept it?' : 'Clutter: what should have offered it?'}</legend>
              <div className="clutter-kinds" role="group" aria-label={asking === 'keep' ? 'What should have kept it' : 'What should have offered it'}>
                {choices.map((c, i) => (
                  <button key={c.kind} ref={(el) => { choiceButtons.current[i] = el; }} className={`${i === selected ? 'selected' : ''}${i === earlierHere ? ' chosen' : ''}`} onClick={() => save(asking, c.kind)}>
                    <kbd>{c.key}</kbd> {c.label}{i === earlierHere && ' ✓'}
                  </button>
                ))}
              </div>
              <p className="muted small clutter-kinds-note">
                Enter, or {asking === 'keep' ? 'Space' : 'Del'} again, saves the highlighted one, the AI&apos;s best guess unless the arrows move it; a kind&apos;s key or a click saves with that kind. Backspace goes back to the answer.
              </p>
            </fieldset>
          )}
          <div className="clutter-label-nav">
            <button onClick={() => (asking ? setAsking(null) : onUndo())}><kbd>⌫</kbd>{!asking && <kbd>←</kbd>} {asking ? 'Back to the answer' : 'Back'}</button>
            <button disabled={!key || earlier.answer === null} onClick={() => key && onSkip(key)}><kbd>→</kbd> Skip, as it is</button>
            <button disabled={!key || earlier.answer === null} onClick={() => key && onClear(key)}><kbd>Shift+Del</kbd> Clear answer</button>
            <button onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
