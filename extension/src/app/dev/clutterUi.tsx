// What both kinds of clutter page share (the single list, clutter.tsx, and subject and setting,
// clutterAxes.tsx): photo grids, a photo opened large, the hover card, number fields, collapsible parts,
// and the popup that shows what a change does before it is made.

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { hoverCardTop, stayButton, stayTitle, typedNumber, type Breakdown, type CaptionPart, type CategoryKind, type ChangeSummary } from '../search/clutter';
import type { TextPart } from '../search/clutterAxes';
import type { BadgeRow, KindPicker, ZoomLabel } from '../search/labelReview';

/** Photos scored between pauses, so the page keeps drawing while it works. */
export const CHUNK = 500;

/**
 * A pause between chunks that lets the page draw. Not setTimeout: Chrome holds a hidden tab's timers
 * back to one a second, then one a minute, which stalled scoring whenever the tab was in the background.
 * A message to itself isn't held back.
 */
export function pause(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(null);
  });
}
/** Photos shown in each of a category's samples (strongest, weakest, just counted, just missed). */
export const SAMPLE = 24;
/** How far outside the window a photo's preview starts loading, so scrolling finds it ready. */
export const PRELOAD_MARGIN = '600px';
/** How long a tab showing all of a category's finds waits for the page that opened it to answer. */
export const HANDOVER_WAIT_MS = 5000;
export const ASK = 'clutter-all-ask';
export const ANSWER = 'clutter-all-answer';
export const APPLY = 'clutter-apply-buff';
export const APPLIED = 'clutter-buff-applied';
/** How long a tab waits for the clutter page to confirm a buff was added to its settings. */
export const APPLY_WAIT_MS = 5000;
/** Categories listed in a photo's hover card, best first. */
export const BREAKDOWN_ROWS = 6;
/** The hover card's width (as in app.css), to open it on the side where it fits. */
export const CARD_WIDTH = 380;
/** Preview sizes: a tile, and a photo opened large (as the review tab's viewer). */
export const THUMB_PX = 160;
export const ZOOM_PX = 1024;


export interface TitledBreakdown {
  title: string | null;
  /** A subject's, setting's or form's title, shown plain under a part's bold one ("Now", "With the buff"). */
  side?: boolean;
  breakdown: Breakdown;
  /** [title] in pieces, its category names apart, to set them apart; without it, [title] as it is. */
  titleParts?: TextPart[];
  /** Part of the section above it: no divider between them (a comparison's "Now" and "With the edits" lines). */
  joined?: boolean;
  /** Parts shown folded under [Fold.summary] (what a change left as it was). */
  fold?: Fold;
  /** The ↓ between before and after, centred (2026-11-27). */
  arrow?: boolean;
  /** A line in a smaller type (the tags' results under the outcome, 2026-12-04). */
  small?: boolean;
}

export interface Fold {
  summary: string;
  /** [summary] in pieces, as [TitledBreakdown.titleParts]. */
  summaryParts?: TextPart[];
  parts: TitledBreakdown[];
}

/** The gap kept between a hover card and the window's edges. */
const CARD_MARGIN = 8;

/**
 * A photo's score card, beside [anchor] (the photo), scrolling when taller than the window. Drawn on the page itself, in a fixed place, not inside the photo:
 * a folded part (which clips what sticks out, to slide open) or a popup's scrolling box cut it off (2026-11-27).
 */
export function BreakdownCard({ breakdowns, side, anchor }: { breakdowns: TitledBreakdown[]; side: 'right' | 'left'; anchor: HTMLElement }) {
  const card = useRef<HTMLDivElement>(null);
  // Before it shows: beside the photo, lifted so a photo low in the window opens its card upwards, not past the window's bottom.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const photo = anchor.getBoundingClientRect();
    element.style.top = `${photo.top + hoverCardTop(photo.top, element.offsetHeight, window.innerHeight, CARD_MARGIN)}px`;
    element.style.left = `${side === 'right' ? photo.right + CARD_MARGIN : photo.left - CARD_MARGIN - element.offsetWidth}px`;
  });
  return createPortal(
    <div ref={card} className="clutter-card" role="dialog" aria-label="How it scored">
      <Breakdowns breakdowns={breakdowns} />
    </div>,
    document.body,
  );
}

/** A line in pieces, its category names set apart as in the rows. */
function Parts({ parts }: { parts: TextPart[] }) {
  return <>{parts.map((p, i) => (p.kind !== null ? <span key={i} className={`clutter-name ${p.kind}`}>{p.text}</span> : p.term ? <span key={i} className="clutter-term">{p.text}</span> : p.text))}</>;
}

/** How a photo scored, side by side: in a hover card, or beside a photo opened large. */
function Breakdowns({ breakdowns, legend = true }: { breakdowns: TitledBreakdown[]; legend?: boolean }) {
  return (
    <>
      {breakdowns.map(({ title, titleParts, side, breakdown, fold, joined, arrow, small }, i) => (
        <div key={`${i} ${title ?? ''}`} className={joined ? 'clutter-card-scoring clutter-card-joined' : 'clutter-card-scoring'}>
          {fold && (
            <details className="clutter-card-fold">
              <summary className="clutter-card-title clutter-card-side">{fold.summaryParts ? <Parts parts={fold.summaryParts} /> : fold.summary}</summary>
              <Breakdowns breakdowns={fold.parts} legend={false} />
            </details>
          )}
          {title && <p className={`${side ? 'clutter-card-title clutter-card-side' : 'clutter-card-title'}${arrow ? ' clutter-card-arrow' : ''}${small ? ' clutter-card-small' : ''}`}>{titleParts ? <Parts parts={titleParts} /> : title}</p>}
          {breakdown.heading && <p className="clutter-card-heading">{breakdown.heading}</p>}
          {breakdown.rows.length > 0 && (
            <table>
              <tbody>
                {breakdown.rows.map((r) => (
                  <tr key={`${r.label} ${r.description}`} className={r.vote ? `${r.kind} voted` : r.kind}>
                    <td className="mono">{r.score}</td>
                    <td><span className={`clutter-name ${r.kind}`}>{r.label}</span><span className="muted"> · </span><span className="muted clutter-term">{r.description}</span>{r.note && <span className="muted"> ({r.note})</span>}<span className="muted">{r.weight && ` (weight ${r.weight})`}</span>{r.vote && <span className="clutter-vote"> · vote {r.vote}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {breakdown.more && <p className="muted">{breakdown.more}.</p>}
        </div>
      ))}
      {legend && (
        <p className="small clutter-card-legend">
          <span className="clutter-kind-clutter">Red: clutter</span>; <span className="clutter-kind-counterweight">green: counterweights, or what keeps a photo</span>; <span className="clutter-kind-neutral">grey: neither</span>.
        </p>
      )}
    </>
  );
}

/** A preview of [thumbUrl] at [sizePx], through the Google Photos tab. */
export type Preview = (thumbUrl: string, sizePx: number) => Promise<string>;

/** One photo in a grid: what it shows under it, and how it scored for the hover card. */
export interface Tile {
  mediaKey: string;
  thumbUrl: string | null;
  caption: CaptionPart[];
  breakdowns: () => TitledBreakdown[];
  /** Every description's score, shown beside the photo opened large; without it, [breakdowns]. */
  everything?: () => TitledBreakdown[];
  /**
   * In a tab of a clutter category's finds: the buffs that could take the photo out, as buttons (null
   * when the buffs applied there already did).
   */
  buff?: { options: () => BuffOption[] | null };
  /** In a buff's popup, under a photo the change takes out: the weight of the clutter description it scored as there, to strengthen and keep it. */
  nudge?: Nudge;
  /** Labels that say otherwise than the category the photo is shown in ([labelBadge]), a row each: "📌 People". */
  badge?: BadgeRow[] | null;
}

/** A buff's button under a photo opened large: what it says, and what choosing it does (null: it can't be chosen). */
export interface BuffOption {
  key: string;
  label: string;
  onChoose: (() => void) | null;
}

/** One description's weight under a photo, typed, or raised just enough to keep the photo where it was. */
export interface Nudge {
  description: string;
  /** The category the photo is leaving, which Stay keeps it in. */
  category: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  /** The smallest raise that keeps the photo in its category with the change as it stands, or null when more than [max] is needed. */
  raise: number | null;
  /** The largest raise offered, for the scoring shown. */
  max: number;
  onRaise: () => void;
}

/** Photos numbered from 1, so they can be referred to; clicking one opens it large and uncropped. */
export function PhotoGrid({ tiles, preview }: { tiles: Tile[]; preview: Preview }) {
  // The photo opened large, by its key: the grid can change under it (a buff applied takes photos out),
  // and then the photo stays open where it now is, or closes once it is gone.
  const [zoomed, setZoomed] = useState<string | null>(null);
  const index = zoomed === null ? -1 : tiles.findIndex((t) => t.mediaKey === zoomed);
  // Once gone, it is forgotten: kept, it opened again by itself when a change brought it back (2026-12-01).
  useEffect(() => {
    if (zoomed !== null && index < 0) setZoomed(null);
  }, [zoomed, index]);
  return (
    <>
      <div className="search-grid">
        {tiles.map((tile, i) => <Thumb key={tile.mediaKey} number={i + 1} photo={tile} preview={preview} breakdowns={tile.breakdowns} nudge={tile.nudge} badge={tile.badge ?? null} onZoom={() => setZoomed(tile.mediaKey)} />)}
      </div>
      {index >= 0 && <Zoom tiles={tiles} index={index} preview={preview} onMove={(i) => setZoomed(tiles[i]!.mediaKey)} onClose={() => setZoomed(null)} />}
    </>
  );
}

/** The overlays open (a photo opened large, a buff's effect), last opened last: only the top one answers keys. */
const overlays: symbol[] = [];

/**
 * [onKey] for the keys pressed while this overlay is the top one, so Esc closes only it: a buff's
 * effect over a photo opened large closes first, and the photo stays open behind it.
 */
export function useOverlayKeys(onKey: (e: KeyboardEvent) => void) {
  const handler = useRef(onKey);
  handler.current = onKey;
  useEffect(() => {
    const me = Symbol('overlay');
    overlays.push(me);
    // While a key's handlers run, the overlay it closes is still listed, so the one below doesn't answer it too.
    const key = (e: KeyboardEvent) => {
      if (overlays[overlays.length - 1] === me) handler.current(e);
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      overlays.splice(overlays.indexOf(me), 1);
    };
  }, []);
}

/**
 * Holds the page behind still while a full-screen overlay is open: the wheel and the arrow keys would scroll it
 * (and show its scrollbar) through the overlay.
 */
export function usePageScrollLocked() {
  useEffect(() => {
    const page = document.documentElement;
    const was = page.style.overflow;
    page.style.overflow = 'hidden';
    return () => {
      page.style.overflow = was;
    };
  }, []);
}

/** The buff buttons under a photo opened large, the smallest buff first. The photo stays open behind the buff's effect. */
function BuffButtons({ tile }: { tile: Tile }) {
  const buff = tile.buff;
  const options = useMemo(() => (buff ? buff.options() : null), [buff]);
  if (!buff) return null;
  if (options === null) return <p className="muted small">No longer counted in this category, with the buffs applied from this tab.</p>;
  return (
    <div className="clutter-buffs">
      <span className="muted small">Leave this photo out by strengthening what would keep it, just enough (its effect on every photo is shown first):</span>
      <div className="viewer-buttons clutter-buffs-list">
        {options.map((o) => (
          <button key={o.key} disabled={o.onChoose === null} onClick={() => o.onChoose?.()}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Labelling a photo opened large (2026-11-28): where a page provides it (Results, Review labels, a category's finds),
 * the photo opened large says what it is labelled and has buttons to answer it there.
 */
export interface ZoomLabelling {
  label: (mediaKey: string) => ZoomLabel;
  onAnswer: (mediaKey: string, verdict: 'keep' | 'clutter' | 'unsure') => void;
  onClear: (mediaKey: string) => void;
  /** Which category your Keep or Clutter is about, to choose; null where the page can't say (no scores at hand). */
  picker: (mediaKey: string) => KindPicker | null;
  onKind: (mediaKey: string, kind: string) => void;
}

export const ZoomLabellingContext = createContext<ZoomLabelling | null>(null);

/**
 * Why a photo is, or isn't, on a trip, a line each ([tripReasoning]), shown last in its score card (2026-12-01);
 * null for a photo it can't say (trips off, or a photo the page has no date for).
 */
export const TripReasoningContext = createContext<((mediaKey: string) => string[] | null) | null>(null);

/** [cards] with a photo's trip reasoning last, when there is one. */
function withTrip(cards: TitledBreakdown[], lines: string[] | null): TitledBreakdown[] {
  return lines === null ? cards : [...cards, { title: lines.join('\n'), side: true, breakdown: { heading: '', rows: [], more: null } }];
}

const ANSWER_BUTTONS = [
  { verdict: 'keep', text: 'Keep. Don’t offer' },
  { verdict: 'clutter', text: 'Clutter. Fine to offer' },
  { verdict: 'unsure', text: 'Either. Fine both ways' },
] as const;

/** Your answer for a photo opened large, given or changed with a click; the latest answer is the one that holds. */
function ZoomLabelButtons({ mediaKey, labelling }: { mediaKey: string; labelling: ZoomLabelling }) {
  const view = labelling.label(mediaKey);
  const picker = labelling.picker(mediaKey);
  return (
    <>
      <div className="viewer-buttons clutter-zoom-label">
        <div className="segmented" role="group" aria-label="Your label">
          {ANSWER_BUTTONS.map((b) => (
            <button key={b.verdict} className={view.chosen === b.verdict ? 'selected' : ''} aria-pressed={view.chosen === b.verdict} onClick={() => labelling.onAnswer(mediaKey, b.verdict)}>{b.text}</button>
          ))}
        </div>
        <button disabled={view.chosen === null} onClick={() => labelling.onClear(mediaKey)}>Clear my label</button>
        <span className="muted small">{view.yours}{view.agent && <><br />{view.agent}</>}</span>
      </div>
      {picker && (
        <div className="viewer-buttons clutter-zoom-label">
          <label>
            {picker.question}{' '}
            <select value={picker.shown} onChange={(e) => labelling.onKind(mediaKey, e.target.value)}>
              {picker.shown === '' && <option value="" disabled>Choose…</option>}
              {picker.choices.map((c) => <option key={c.kind} value={c.kind}>{c.label}</option>)}
            </select>
          </label>
          {!picker.saved && picker.shown !== '' && <button onClick={() => labelling.onKind(mediaKey, picker.shown)}><kbd>Enter</kbd> · Save {picker.shownLabel}</button>}
        </div>
      )}
    </>
  );
}

/** One photo large and uncropped, as Google Photos gives it; ← and → move through the grid, Esc closes. */
export function Zoom({ tiles, index, preview, onMove, onClose }: { tiles: Tile[]; index: number; preview: Preview; onMove: (index: number) => void; onClose: () => void }) {
  const tile = tiles[index]!;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Loaded again only for another photo: the page redraws its grids (the lab looks for requests every few
  // seconds), and a photo loaded again for each new copy of its tile flickered.
  const thumbUrl = tile.thumbUrl;
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!thumbUrl) {
      setFailed(true);
      return;
    }
    let alive = true;
    preview(thumbUrl, ZOOM_PX).then((u) => alive && setUrl(u), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [thumbUrl, preview]);
  const previous = () => onMove(Math.max(0, index - 1));
  const next = () => onMove(Math.min(tiles.length - 1, index + 1));
  const labelling = useContext(ZoomLabellingContext);
  useOverlayKeys((e) => {
    // ← and → are the viewer's alone (2026-12-04): in Chrome on Windows they also step a focused category box to
    // the next category, which saved it, and so relabelled the photos passed with the box focused.
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.preventDefault();
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowLeft') previous();
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'Enter' && labelling && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement)) {
      // Enter saves the category shown for your Keep or Clutter, when none is saved yet.
      const picker = labelling.picker(tile.mediaKey);
      if (!picker || picker.saved || picker.shown === '') return;
      e.preventDefault();
      labelling.onKind(tile.mediaKey, picker.shown);
    }
  });
  const tripOf = useContext(TripReasoningContext);
  const scores = useMemo(() => withTrip((tile.everything ?? tile.breakdowns)(), tripOf ? tripOf(tile.mediaKey) : null), [tile, tripOf]);
  return (
    <div className="viewer clutter-viewer" role="dialog" aria-modal="true" aria-label="Photo">
      {/* The photo and everything under it on the left; the scores beside them, the window's full height. */}
      <div className="clutter-viewer-main">
      <div className="viewer-photo">{url ? <img src={url} alt="" /> : <span className="muted">{failed ? 'No preview' : 'Loading…'}</span>}</div>
      <div className="viewer-info">
        <span className="mono">#{index + 1} of {tiles.length}</span>
        <strong><Caption parts={tile.caption} /></strong>
      </div>
      <div className="viewer-buttons">
        <button disabled={index === 0} onClick={previous}>← Previous</button>
        <button disabled={index === tiles.length - 1} onClick={next}>Next →</button>
        <a href={`https://photos.google.com/photo/${tile.mediaKey}`} target="_blank" rel="noreferrer"><button tabIndex={-1}>Open in Google Photos <span aria-hidden="true">↗</span></button></a>
        <button onClick={onClose}><kbd>Esc</kbd> · Close</button>
      </div>
      {labelling && <ZoomLabelButtons mediaKey={tile.mediaKey} labelling={labelling} />}
      <BuffButtons key={tile.mediaKey} tile={tile} />
      </div>
      <div className="clutter-viewer-scores small">
        <Breakdowns breakdowns={scores} />
      </div>
    </div>
  );
}

/** A caption that names no category. */
export const plain = (text: string): CaptionPart[] => [{ text, kind: null }];

/** A caption with the categories it names coloured by kind, counterweights green as in the hover card. */
export function Caption({ parts }: { parts: CaptionPart[] }) {
  return (
    <>
      {parts.map((p, i) => {
        const text = p.kind ? <span key={i} className={`clutter-kind-${p.kind}`}>{p.text}</span> : p.term ? <span key={i} className="clutter-term">{p.text}</span> : p.text;
        return p.strong ? <strong key={i}>{text}</strong> : text;
      })}
    </>
  );
}

export function Thumb({ number, photo, preview, breakdowns, nudge, badge = null, onZoom }: { number: number; photo: { mediaKey: string; thumbUrl: string | null; caption: CaptionPart[] }; preview: Preview; breakdowns: () => TitledBreakdown[]; nudge?: Nudge; badge?: BadgeRow[] | null; onZoom: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [card, setCard] = useState<'right' | 'left' | null>(null);
  const [near, setNear] = useState(false);
  const figure = useRef<HTMLElement>(null);
  // A preview loads only once its photo is close to the window, so a long list doesn't ask for them all at once.
  useEffect(() => {
    const element = figure.current;
    if (!element) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setNear(true);
        watch.disconnect();
      }
    }, { rootMargin: PRELOAD_MARGIN });
    watch.observe(element);
    return () => {
      watch.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!near) return;
    if (!photo.thumbUrl) {
      setFailed(true);
      return;
    }
    let alive = true;
    preview(photo.thumbUrl, THUMB_PX).then((u) => alive && setUrl(u), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [near, photo.thumbUrl, preview]);
  const show = (element: HTMLElement) => setCard(element.getBoundingClientRect().right + CARD_WIDTH + 16 > window.innerWidth ? 'left' : 'right');
  // The score card opens with the photo's "i" button only (2026-11-30: cards opening on hover got in the way). It
  // stays while the pointer goes to it, to scroll a tall one; it closes with the button again, a click anywhere else,
  // a scroll of the page (which would leave it beside another photo), Escape, or the photo opened large.
  const tripOf = useContext(TripReasoningContext);
  const toggle = () => {
    if (card !== null) setCard(null);
    else if (figure.current) show(figure.current);
  };
  useEffect(() => {
    if (card === null) return;
    const outside = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && figure.current?.contains(target)) return;
      if (target instanceof Element && target.closest('.clutter-card')) return;
      setCard(null);
    };
    // Escape closes the card only: caught before the overlays' keys, so a popup the photo is in stays open.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      setCard(null);
    };
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('scroll', outside, { capture: true, passive: true });
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('mousedown', outside, true);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [card]);
  const zoom = () => {
    setCard(null);
    onZoom();
  };
  return (
    <figure ref={figure} className="search-tile clutter-tile">
      <div className="search-tile-image fit-whole" onClick={zoom}>
        {url ? <img src={url} alt="" draggable={false} /> : <span className="muted small">{failed ? 'No preview' : '…'}</span>}
        <button className="expand" title="View large" aria-label="View large" onClick={(e) => { e.stopPropagation(); zoom(); }}>⤢</button>
        {badge !== null && (
          <span className="clutter-badge small" title={badge.map((r) => `${r.text}: ${r.wrongVerdict ? 'the other verdict' : 'another category'}`).join(' · ')}>
            {badge.map((r) => <span key={r.text} className={r.wrongVerdict ? 'wrong' : 'slight'}>{r.text}</span>)}
          </span>
        )}
        <button className={`expand scores-button${card !== null ? ' on' : ''}`} title="How it scored" aria-label="How it scored" aria-pressed={card !== null} onClick={(e) => { e.stopPropagation(); toggle(); }}>i</button>
      </div>
      <figcaption className="small"><span className="clutter-number">#{number}</span> <a href={`https://photos.google.com/photo/${photo.mediaKey}`} target="_blank" rel="noreferrer"><Caption parts={photo.caption} /></a></figcaption>
      {nudge && (
        <div className="clutter-nudge small">
          <span className="muted" title={`The weight of “${nudge.description}”, the description it scored as where it was counted`}>weight</span>
          <OptionalNumber value={nudge.value} label={`${nudge.description} weight`} placeholder="0" onChange={nudge.onChange} />
          <button title={stayTitle(nudge.raise, nudge.description, nudge.category, nudge.max)} disabled={nudge.raise === null} onClick={nudge.onRaise}>{stayButton(nudge.raise)}</button>
        </div>
      )}
      {card && figure.current && <BreakdownCard breakdowns={withTrip(breakdowns(), tripOf ? tripOf(photo.mediaKey) : null)} side={card} anchor={figure.current} />}
    </figure>
  );
}

/**
 * A number that may be left empty ([value] undefined): typed as text, so a minus sign or a lone "0." can
 * be typed on the way to a number; only what reads as a number is passed on.
 */
/**
 * An explanation hidden behind a small round "i" (2026-11-30: the Settings panel's paragraphs were too much to read past):
 * a click shows it under the button, another hides it.
 */
export function Info({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="clutter-info">
      <InfoButton open={open} onToggle={() => setOpen((o) => !o)} />
      {open && <p className="muted small clutter-info-text">{children}</p>}
    </div>
  );
}

/**
 * The round "i" alone, for an explanation shown elsewhere (in a folding part's heading, its text under the heading). In a
 * heading it neither opens nor closes the part.
 */
export function InfoButton({ open, onToggle, label = 'How it works' }: { open: boolean; onToggle: () => void; label?: string }) {
  return (
    <button
      className={open ? 'clutter-info-button open' : 'clutter-info-button'}
      aria-expanded={open}
      aria-label={label}
      title="How it works"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
    >
      i
    </button>
  );
}

/**
 * A group of the Settings panel (2026-11-30): its title with the "i" beside it, the explanation under the title when
 * opened, then its controls, one to a line, labels in one column and fields in the next.
 */
export function SettingsGroup({ title, info, children }: { title: string; info: ReactNode; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="settings-group">
      <h3>
        {title}
        <InfoButton open={open} onToggle={() => setOpen((o) => !o)} label={`How it works: ${title}`} />
      </h3>
      {open && <p className="muted small clutter-info-text">{info}</p>}
      {children !== undefined && <div className="settings-fields">{children}</div>}
    </section>
  );
}

/** A labelled field in a settings group: the label in the first column, the field in the second. */
export function SettingsField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="settings-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** A switch in a settings group, on a line of its own. */
export function SettingsCheck({ label, checked, disabled, onChange }: { label: ReactNode; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="settings-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/** Anything else in a settings group (buttons, a table, a warning), across both columns. */
export function SettingsWide({ children }: { children: ReactNode }) {
  return <div className="settings-wide">{children}</div>;
}

export function OptionalNumber({ value, label, placeholder, onChange }: { value: number | undefined; label: string; placeholder: string; onChange: (value: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  // Changed from outside (cleared, another scoring): show it, unless the text already says it ("0.010" stays as typed).
  useEffect(() => {
    setText((t) => (typedNumber(t) === value ? t : value === undefined ? '' : String(value)));
  }, [value]);
  return (
    <input
      className="clutter-weight mono"
      type="text"
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const typed = typedNumber(e.target.value);
        if (typed !== null) onChange(typed);
      }}
    />
  );
}

/**
 * One category in the editor, closed to begin with so the list fits on a screen; a category added in
 * the editor (with no descriptions yet) starts open, to fill in. It stays as the user left it while
 * edited, as long as the category is there. Closed, [closedNote] (its descriptions) follows the heading;
 * open, the fields inside show them.
 */
export function Collapsible({ heading, kind, startOpen, closedNote, children }: { heading: string; kind: CategoryKind | 'neutral'; startOpen: boolean; closedNote?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details className="clutter-tuning-category clutter-edit-category" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`clutter-kind-${kind}`}>
        {heading}
        {!open && closedNote && <span className="clutter-closed-note">{closedNote}</span>}
      </summary>
      {children}
    </details>
  );
}

/** A field and button to add something by name, emptied once added. */
export function AddField({ label, placeholder, onAdd, children }: { label: string; placeholder: string; onAdd: (text: string) => void; children?: React.ReactNode }) {
  const [text, setText] = useState('');
  const add = () => {
    onAdd(text);
    setText('');
  };
  return (
    <div className="clutter-add">
      <input type="text" aria-label={label} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
      {children}
      <button onClick={add}>{label}</button>
    </div>
  );
}

/**
 * A text field whose value counts only when it is committed: on Enter or on leaving the field, and only when
 * it changed; Escape puts it back. For a value the page regroups by, such as a form's tag, which would move
 * the field away at the first letter typed (2026-11-25).
 */
export function CommitField({ value, label, list, className, onCommit }: { value: string; label: string; list?: string; className?: string; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  const commit = () => {
    if (text !== value) onCommit(text);
  };
  return (
    <input
      type="text"
      aria-label={label}
      list={list}
      className={className}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setText(value);
      }}
    />
  );
}

/**
 * What a buff would do: every photo it takes out of the suggestions, each with the clutter description it
 * scored as there to strengthen and keep it, and every photo that brings in, by suggestion, and where
 * each goes; nothing changes until Apply.
 */
export function ChangePopup({ title, summary, scores = null, note, applyLabel, cancelLabel, chosen, grids, preview, problem, onApply, onCancel }: {
  title: string;
  summary: ChangeSummary;
  /** What it does on the labels, a line each ("Random photos: keepers offered 0 (no change) · …"); null without labels. */
  scores?: string[] | null;
  note: string;
  applyLabel: string;
  cancelLabel: string;
  /** For a buff: the photo it was chosen under, and what becomes of it. */
  chosen?: { tiles: Tile[]; line: string };
  grids: { key: string; title: string; open: boolean; tiles: Tile[] }[];
  preview: Preview;
  problem: string | null;
  onApply: () => void;
  onCancel: () => void;
}) {
  // Esc cancels, unless a photo is opened large from here: that closes first.
  useOverlayKeys((e) => {
    if (e.key === 'Escape') onCancel();
  });
  return (
    <div className="clutter-popup" role="dialog" aria-modal="true" aria-label={title}>
      <div className="clutter-popup-box card">
        <h2>{title}</h2>
        <p>{summary.what}</p>
        <p className="clutter-popup-count">
          <strong>{summary.leave}</strong>
          {summary.leaveFrom && <span className="clutter-popup-where"> ({summary.leaveFrom})</span>}
        </p>
        {summary.join && (
          <p className="clutter-popup-count">
            <strong>{summary.join}</strong>
            {summary.joinTo && <span className="clutter-popup-where"> ({summary.joinTo})</span>}
          </p>
        )}
        {summary.move && <p className="clutter-popup-details small">{summary.move}</p>}
        {scores && (
          <div className="clutter-popup-scores">
            <p>On your labels:</p>
            {scores.map((line) => <p key={line}>{line}</p>)}
          </div>
        )}
        {chosen && (
          <div className="clutter-chosen">
            <PhotoGrid tiles={chosen.tiles} preview={preview} />
            <p className="small">{chosen.line}</p>
          </div>
        )}
        <p className="muted small">{note}</p>
        {problem && <p className="warn">{problem}</p>}
        <div className="buttons">
          <button className="primary" onClick={onApply}>{applyLabel}</button>
          <button onClick={onCancel}><kbd>Esc</kbd> · {cancelLabel}</button>
        </div>
        {/* Keyed by what the group is, not its title, whose count changes as weights do: a group closed stays closed. */}
        {grids.map((grid) => (
          <details key={grid.key} className="clutter-popup-photos" open={grid.open}>
            <summary className="clutter-popup-group">{grid.title}</summary>
            <PhotoGrid tiles={grid.tiles} preview={preview} />
          </details>
        ))}
      </div>
    </div>
  );
}

