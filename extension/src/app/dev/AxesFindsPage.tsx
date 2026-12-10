// A tab of finds opened from the developer clutter page (dev-clutter.html?all=<id>): the photos handed over, buffs sent back.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MAX_BUFFS, weightChanges, type CaptionPart, type ClutterPhoto, type Scoring, type WeightChange } from '../search/clutter';
import { axisBuffButton, axisBuffsFor, axisCaption, axisEffects, sideOutcome, axisStayRaise, axisSummary, changesLine, clutterIn, matchAxes, withAxisBuff, type AxisBuff, type AxisChange, type AxisLists, type AxisSettings, type Overlap, type PairException, type ScoredAxis, type Side, type Verdict, NO_PHOTO } from '../search/clutterAxes';
import { kindGuesses, isLabelKind } from '../search/clutterLabels';
import { answered, answerOf, buttonAnswer, cleared, YOU } from '../search/labelBook';
import { kindNamer, kindPicker, withKind, zoomLabel, confirmCategory, confirmedCategory, labelBadge, otherwiseLine, passesOtherwise, stampTarget, type OtherwiseFilter } from '../search/labelReview';
import { withTrips } from '../search/clutterTrips';
import { tripReasoning, type TripFacts, type TripReason, type Trips } from '../search/trips';
import { searchDeps } from '../search/session';
import type { Face } from '../ai/faces';
import { withSharpness, type Measured } from '../search/clutterSharpness';
import { useLabelBook } from './useLabelBook';
import { ANSWER, APPLIED, APPLY, APPLY_WAIT_MS, ASK, ChangePopup, Info, HANDOVER_WAIT_MS, PhotoGrid, TripReasoningContext, ZoomLabellingContext, type BuffOption, type ZoomLabelling, type Nudge, type Preview, type Tile } from './clutterUi';
import { byMediaKey } from './devKeys';
import { SIDE_ROWS, facedBy } from './axesWork';
import { axisCards, comparedCards, changeGrids } from './axesCards';
import { OtherwiseChoice } from './axesPanels';
import { withWeightOrNone } from './axesModel';

/** What a tab of finds needs: the photos to show, and for a clutter category's, what a buff needs to weigh its effect. */
export interface AxisFinds {
  account: string;
  /** The side the photos were counted on: by subject and setting, or in a tag (Screenshots). */
  side: Side;
  title: string;
  settingsLine: string;
  photos: { mediaKey: string; thumbUrl: string | null; caption: CaptionPart[]; row: Float32Array }[];
  scored: ScoredAxis[];
  overlap: Overlap;
  /** The scoring the rows and settings are for, which buffs applied from the tab go to. */
  scoring: Scoring;
  settings: AxisSettings;
  exceptions: PairException[];
  buffing: { rows: Map<string, Float32Array>; photos: Map<string, ClutterPhoto & Measured>; thumbUrls: Map<string, string | null> } | null;
  /** The photos on trips, as the clutter page found them (empty with trips off). */
  onTrip: Map<string, TripReason>;
  /** The trips the clutter page found, and the dates of this tab's photos: for each photo's trip reasoning in its card. */
  trips: Trips | null;
  tripFacts: Map<string, TripFacts>;
  /** The faces the face model found, by photo, for the face's row in hover cards (a photo missing: not looked at yet). */
  faces: Map<string, Face[]>;
  /** The clutter categories offering each photo, as the clutter page counted them ([offeredIn]): for the category asked with your label. */
  offered: Map<string, string[]>;
  /** For a clutter category's finds, that category: the kind the rest are labelled with once looked through ([confirmCategory]); null otherwise. */
  confirmKind: string | null;
  /** The category the photos are shown for, to badge labels that say another ([labelBadge]); null for a pair of subject and setting. */
  category: { id: string; verdict: Verdict } | null;
}

/** A buff applied in a tab, sent to the page that opened it ([APPLY]): its changes, each added to the weight there, for [scoring]. */
export interface AppliedChanges {
  type: typeof APPLY;
  id: string;
  scoring: Scoring;
  changes: WeightChange[];
}

/** A tab with a list of photos handed over by the subject-and-setting page; a clutter category's can be buffed. */
export function AxesFindsPage({ id }: { id: string }) {
  const [finds, setFinds] = useState<AxisFinds | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) {
      setProblem('This tab has lost the clutter page that opened it. Open it again from there.');
      return;
    }
    let answered = false;
    const receive = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== ANSWER || e.data.id !== id) return;
      answered = true;
      if (e.data.finds) setFinds(e.data.finds as AxisFinds);
      else setProblem('The clutter page that opened this tab no longer has these finds (it was reloaded or worked them out again). Open them again from there.');
    };
    window.addEventListener('message', receive);
    opener.postMessage({ type: ASK, id }, location.origin);
    const timer = setTimeout(() => {
      if (!answered) setProblem('The clutter page that opened this tab did not answer. Open the finds again from there.');
    }, HANDOVER_WAIT_MS);
    return () => {
      window.removeEventListener('message', receive);
      clearTimeout(timer);
    };
  }, [id]);
  useEffect(() => {
    if (finds) document.title = `${finds.title} · Photo Cleaner`;
  }, [finds]);
  const deps = useMemo(() => (finds ? searchDeps(finds.account) : null), [finds]);
  const preview: Preview = useCallback((thumbUrl: string, sizePx: number) => deps!.preview(thumbUrl, sizePx), [deps]);
  const buffing = finds?.buffing ?? null;
  const categories = useMemo(() => (finds ? finds.scored.map((s) => s.category) : []), [finds]);
  // Your label for a photo opened large here, as in Results (2026-11-28): kept in the book the clutter page shares.
  const { book: labelBook, change: changeBook } = useLabelBook();
  const findsKindName = useMemo(() => kindNamer(categories), [categories]);
  // The category asked with your label, as in Results: by the scores handed over.
  const findsKinds = useMemo(() => categories.filter(isLabelKind).map((c) => ({ id: c.id, label: c.label, verdict: c.verdict })), [categories]);
  const findsRows = useMemo(() => new Map((finds?.photos ?? []).map((p) => [p.mediaKey, p.row])), [finds]);
  const findsGuesses = useCallback((key: string) => {
    const row = findsRows.get(key);
    if (!finds || !row) throw new Error('A photo to label is missing from the finds');
    return kindGuesses(row, finds.scored, finds.settings);
  }, [finds, findsRows]);
  const findsOffered = useCallback((key: string) => {
    const offered = finds?.offered.get(key);
    if (!offered) throw new Error('A photo to label is missing from the finds');
    return offered;
  }, [finds]);
  // A photo's trip reasoning, from the trips handed over; none for a photo shown from elsewhere (a buff's changes).
  const findsTripOf = useCallback((key: string) => {
    const facts = finds?.tripFacts.get(key);
    // Buffs applied here change weights, never the trips: the handed-over settings say how they were found.
    return finds?.trips && facts ? tripReasoning(facts, finds.trips, finds.settings.trips) : null;
  }, [finds]);
  const findsLabelling = useMemo((): ZoomLabelling | null => (labelBook
    ? {
        label: (key) => zoomLabel(labelBook, key, undefined, findsKindName),
        onAnswer: (key, verdict) => changeBook((b) => answered(b, YOU, key, buttonAnswer(answerOf(b, YOU, key), verdict), 'results', Date.now())),
        onClear: (key) => changeBook((b) => cleared(b, YOU, key)),
        // Only for this tab's own photos: one a buff's popup shows from elsewhere has no handed-over scores.
        picker: (key) => (findsRows.has(key) ? kindPicker(answerOf(labelBook, YOU, key), findsGuesses(key), findsKinds, findsOffered(key), findsKindName) : null),
        onKind: (key, kind) => changeBook((b) => answered(b, YOU, key, withKind(answerOf(b, YOU, key), findsOffered(key), kind), 'results', Date.now())),
      }
    : null), [labelBook, findsKindName, changeBook, findsGuesses, findsKinds, findsOffered, findsRows]);
  // Confirming the category once every photo was looked at (2026-11-30): asked first, then said what was done.
  const findsKeys = useMemo(() => [...findsRows.keys()], [findsRows]);
  const confirm = useMemo(() => (finds?.confirmKind && labelBook ? confirmCategory(labelBook, findsKeys, finds.confirmKind, findsKindName) : null), [finds, labelBook, findsKeys, findsKindName]);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const confirmAll = () => {
    if (!confirm || !finds?.confirmKind) throw new Error('Nothing to confirm');
    const kind = finds.confirmKind;
    changeBook((b) => confirmedCategory(b, confirm.keys, kind, Date.now()));
    setConfirmed(confirm.done);
    setConfirming(false);
  };

  // The settings this tab counts with: the handed-over ones plus every buff applied from here.
  const [tuned, setTuned] = useState<AxisSettings | null>(null);
  useEffect(() => {
    setTuned(finds?.settings ?? null);
  }, [finds]);
  const [pending, setPending] = useState<{ buff: AxisBuff; mediaKey: string; balance: Record<string, number> } | null>(null);
  const [applyProblem, setApplyProblem] = useState<string | null>(null);
  const [applied, setApplied] = useState<string[]>([]);
  // The trips are the clutter page's, as found when the tab opened; their rules are this tab's settings'.
  const matches = useMemo(() => (finds && buffing && tuned ? withTrips(withSharpness([...byMediaKey(buffing.rows)].map(([key, row]) => matchAxes(key, row, finds.scored, finds.overlap, tuned, facedBy(tuned.faces)(key))), categories, tuned, buffing.photos), categories, tuned, finds.onTrip) : null), [finds, buffing, tuned, categories]);
  const weighed = useMemo(() => {
    if (!finds || !buffing || !tuned || !matches || !pending || pending.buff.by === null) return null;
    const after = withAxisBuff({ ...tuned, descriptionWeights: pending.balance }, pending.buff.description, pending.buff.by);
    const afterMatches = withTrips(withSharpness([...byMediaKey(buffing.rows)].map(([key, row]) => matchAxes(key, row, finds.scored, finds.overlap, after, facedBy(after.faces)(key))), categories, after, buffing.photos), categories, after, finds.onTrip);
    const lists: AxisLists = { before: categories, after: categories, exceptions: { before: finds.exceptions, after: finds.exceptions } };
    const effects = axisEffects(matches, afterMatches, lists, buffing.photos);
    const changes = weightChanges(tuned, after, categories);
    const row = buffing.rows.get(pending.mediaKey);
    if (!row) throw new Error('The photo a buff was chosen for is missing from the scores handed over');
    const own = categories[pending.buff.from]!;
    return { after, lists, effects, changes, own, summary: axisSummary(changesLine(changes, categories), effects, lists), stillOut: !clutterIn(row, finds.scored, finds.overlap, after, finds.exceptions, pending.buff.from) };
  }, [finds, buffing, tuned, matches, pending, categories]);
  const chooseBuff = useCallback(
    (buff: AxisBuff, mediaKey: string) => {
      if (!tuned || buff.by === null) throw new Error('A buff can only be weighed in a tab of a clutter category’s finds');
      setApplyProblem(null);
      setPending({ buff, mediaKey, balance: tuned.descriptionWeights });
    },
    [tuned],
  );
  const applyBuff = () => {
    const opener = window.opener as Window | null;
    if (!weighed || !finds) throw new Error('No buff to apply');
    if (!opener) {
      setApplyProblem('This tab has lost the clutter page that opened it, so the buff can’t be added to its weights. Open the finds again from there.');
      return;
    }
    const message: AppliedChanges = { type: APPLY, id: crypto.randomUUID(), scoring: finds.scoring, changes: weighed.changes };
    const { after, summary } = weighed;
    const timer = setTimeout(() => {
      window.removeEventListener('message', confirm);
      setApplyProblem('The clutter page didn’t confirm the buff. Check its weights there before trying again.');
    }, APPLY_WAIT_MS);
    const confirm = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== APPLIED || e.data.id !== message.id) return;
      window.removeEventListener('message', confirm);
      clearTimeout(timer);
      if (e.data.problem) {
        setApplyProblem(String(e.data.problem));
        return;
      }
      setTuned(after);
      setApplied((a) => [...a, `${summary.what}: ${summary.leave}${summary.join ? `, ${summary.join}` : ''}${summary.move ? `, ${summary.move}` : ''}.`]);
      setPending(null);
    };
    window.addEventListener('message', confirm);
    opener.postMessage(message, location.origin);
  };

  const tiles = useMemo(
    () =>
      finds
        ? finds.photos.map((p): Tile => ({
            ...p,
            badge: finds.category && labelBook ? labelBadge(labelBook, p.mediaKey, finds.category, new Set(categories.map((c) => c.id)), findsOffered(p.mediaKey), findsKindName) : null,
            breakdowns: () => axisCards(p.row, finds.scored, finds.overlap, tuned ?? finds.settings, finds.exceptions, null, SIDE_ROWS, finds.faces.get(p.mediaKey) ?? null),
            everything: () => axisCards(p.row, finds.scored, finds.overlap, tuned ?? finds.settings, finds.exceptions, null, 'large', finds.faces.get(p.mediaKey) ?? null),
            buff:
              buffing && tuned
                ? {
                    options: () => {
                      // Not clutter any more on this tab's side, with the buffs applied from it: nothing to buff.
                      const match = matchAxes(NO_PHOTO, p.row, finds.scored, finds.overlap, tuned, facedBy(tuned.faces)(p.mediaKey));
                      const now = sideOutcome(match, categories, finds.exceptions, finds.side);
                      if (now.verdict !== 'clutter') return null;
                      return axisBuffsFor(p.row, finds.scored, finds.overlap, tuned, finds.exceptions, finds.side, MAX_BUFFS[finds.scoring]).map((b): BuffOption => ({ key: String(b.category), label: axisBuffButton(b), onChoose: b.by === null ? null : () => chooseBuff(b, p.mediaKey) }));
                    },
                  }
                : undefined,
          }))
        : [],
    [finds, buffing, tuned, chooseBuff, categories, labelBook, findsKindName, findsOffered],
  );
  // The filter (2026-12-02): only the photos with a stamp.
  const [otherwiseFilter, setOtherwiseFilter] = useState<OtherwiseFilter>('all');
  const shownTiles = useMemo(() => tiles.filter((t) => passesOtherwise(t.badge ?? null, otherwiseFilter)), [otherwiseFilter, tiles]);
  const grids = useMemo(() => {
    if (!finds || !buffing || !tuned || !weighed || !pending) return { chosen: [] as Tile[], changes: [] };
    const tile = (c: AxisChange): Tile => {
      const row = buffing.rows.get(c.mediaKey);
      if (!row) throw new Error('A photo the buff changes is missing from the scores handed over');
      let nudge: Nudge | undefined;
      if (c.before.verdict === 'clutter' && c.after.verdict !== 'clutter' && c.fromDescription) {
        const description = c.fromDescription;
        const at = c.before.category!;
        const raise = axisStayRaise(row, finds.scored, finds.overlap, weighed.after, finds.exceptions, at, description, MAX_BUFFS[finds.scoring]);
        nudge = {
          description,
          category: categories[at]!.label,
          value: pending.balance[description],
          onChange: (value) => setPending((p) => (p ? { ...p, balance: withWeightOrNone(p.balance, description, value) } : p)),
          raise,
          max: MAX_BUFFS[finds.scoring],
          onRaise: () => setPending((p) => (p && raise !== null ? { ...p, balance: withAxisBuff({ ...tuned, descriptionWeights: p.balance }, description, raise).descriptionWeights } : p)),
        };
      }
      return {
        mediaKey: c.mediaKey,
        thumbUrl: buffing.thumbUrls.get(c.mediaKey) ?? null,
        caption: axisCaption(c, weighed.lists),
        breakdowns: () => comparedCards({ row, scored: finds.scored, overlap: finds.overlap, settings: tuned, exceptions: finds.exceptions, faces: finds.faces.get(c.mediaKey) ?? null }, { row, scored: finds.scored, overlap: finds.overlap, settings: weighed.after, exceptions: finds.exceptions, faces: finds.faces.get(c.mediaKey) ?? null }, ['Now', 'With the buff']),
        nudge,
        badge: labelBook ? labelBadge(labelBook, c.mediaKey, stampTarget(c.after, weighed.lists.after), new Set(weighed.lists.after.map((x) => x.id)), c.offered.after, findsKindName) : null,
      };
    };
    const chosenRow = buffing.rows.get(pending.mediaKey)!;
    const chosen: Tile[] = [{ mediaKey: pending.mediaKey, thumbUrl: buffing.thumbUrls.get(pending.mediaKey) ?? null, caption: [{ text: weighed.stillOut ? `Left out of ${weighed.own.label}` : `Clutter in ${weighed.own.label} again`, kind: null, strong: true }], breakdowns: () => comparedCards({ row: chosenRow, scored: finds.scored, overlap: finds.overlap, settings: tuned, exceptions: finds.exceptions, faces: finds.faces.get(pending.mediaKey) ?? null }, { row: chosenRow, scored: finds.scored, overlap: finds.overlap, settings: weighed.after, exceptions: finds.exceptions, faces: finds.faces.get(pending.mediaKey) ?? null }, ['Now', 'With the buff']) }];
    return { chosen, changes: changeGrids(weighed.effects, weighed.lists, tile) };
  }, [finds, buffing, tuned, weighed, pending, categories]);

  return (
    <TripReasoningContext.Provider value={findsTripOf}>
    <main className="review calibration clutter-finds">
      <header>
        <h1>Photo Cleaner <span className="muted">/ all finds, by subject and setting (developer tool)</span></h1>
        {finds && <p>{finds.title}</p>}
        {finds && <p className="muted">{finds.settingsLine}. Best score first; hover over a photo to see how it scored. Keep a Google Photos tab open for the previews.</p>}
        {buffing && <p className="muted">Open a photo large to buff it out of clutter: a subject or setting that keeps it strengthened just enough, shown first for every photo it changes.</p>}
      </header>
      {problem && <section className="card"><p className="warn">{problem}</p></section>}
      {applied.length > 0 && (
        <section className="card">
          <h2>Buffs applied from this tab</h2>
          {applied.map((line, i) => <p key={i} className="small">{line}</p>)}
          <Info>They are in the clutter page’s weights. This list stays as it was when the tab opened, to compare; open it again from the clutter page to see it with them.</Info>
        </section>
      )}
      {!finds && !problem && <section className="card"><p className="working" role="status"><span className="spinner-inline" />Getting the finds from the clutter page…</p></section>}
      {finds && (
        <section className="card">
          {(confirm || confirmed) && (
            <div className="clutter-confirm">
              {confirmed && <p className="small" role="status">{confirmed}</p>}
              {confirm && !confirming && <button type="button" onClick={() => setConfirming(true)}>{confirm.button}</button>}
              {confirm && confirming && (
                <>
                  <p className="small">{confirm.question}</p>
                  <div className="viewer-buttons">
                    <button type="button" className="primary" onClick={confirmAll}>Label them</button>
                    <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}
          {finds.category && (
            <OtherwiseChoice value={otherwiseFilter} onChange={setOtherwiseFilter} line={otherwiseFilter === 'all' ? null : otherwiseLine(shownTiles.length, tiles.length, otherwiseFilter)} />
          )}
          <ZoomLabellingContext.Provider value={findsLabelling}>
            <PhotoGrid tiles={shownTiles} preview={preview} />
          </ZoomLabellingContext.Provider>
        </section>
      )}
      {pending && weighed && (
        <ChangePopup
          title="What the buff changes"
          note="Each caption says what the photo was and what it becomes; hover over one to see how it scores now and with the buff. Under a photo the buff takes out of clutter: the description it scored as there, whose weight Stay raises just enough to keep it there (and others like it); that can bring photos in, shown under Join. Nothing changes until you apply it, which adds it all to the weights on the clutter page that opened this tab."
          applyLabel="Apply the buff"
          cancelLabel="Cancel"
          summary={weighed.summary}
          chosen={{ tiles: grids.chosen, line: weighed.stillOut ? `The photo you chose is left out of ${weighed.own.label}.` : `The photo you chose is clutter in ${weighed.own.label} again: the weights raised here outweigh the buff.` }}
          grids={grids.changes}
          preview={preview}
          problem={applyProblem}
          onApply={applyBuff}
          onCancel={() => setPending(null)}
        />
      )}
    </main>
    </TripReasoningContext.Provider>
  );
}
