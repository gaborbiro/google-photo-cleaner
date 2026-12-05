// The Categories tab in the review tab (docs/categories-tab.md): the list of categories as folds, and each category's
// or tag's review page with every photo in a virtualised grid. All state and texts come from CategoriesModel.

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { categoryListKey, categoryReviewKey, searchViewerKey } from '../duplicates/keys';
import { SORTS, type CategoriesModel, type FoldView, type PageTabView, type PreviewTile, type ReviewPageView } from '../categories/categoriesModel';
import { ProtectionLine } from '../ui/JobCard';
import { ScrollFrame, type FramePlace } from '../ui/scrollFrames';
import { VirtualGrid } from '../ui/VirtualGrid';
import { enter, SizeButtons, tileSizeStyle, Toast, usePinnedHeight, useWorkbenchKeys, Viewer, type Motion } from '../ui/Workbench';

/** A lock, on protected photos (Tabler's "lock" icon, MIT). */
function LockIcon() {
  return (
    <svg className="lock-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z" />
      <path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0" />
      <path d="M8 11v-4a4 4 0 1 1 8 0v4" />
    </svg>
  );
}

function PreviewRow({ label, tiles, foldId, model }: { label: string; tiles: PreviewTile[]; foldId: string; model: CategoriesModel }) {
  if (tiles.length === 0) return null;
  return (
    <div className="fold-preview">
      <span className="muted small">{label}</span>
      <div className="fold-photos">
        {tiles.map((t) => (
          <button key={t.mediaKey} tabIndex={-1} className={`fold-photo${t.setAside ? ' set-aside' : ''}${t.status !== 'trashable' ? ' protected' : ''}`} title={t.title} onClick={() => model.openPreview(foldId, t.mediaKey)}>
            {t.imageUrl ? <img src={t.imageUrl} alt="" draggable={false} /> : <span className="muted small">{t.error ?? '…'}</span>}
            {t.status === 'protected' && <LockIcon />}
          </button>
        ))}
      </div>
    </div>
  );
}

function Fold({ fold, model, onReview }: { fold: FoldView; model: CategoriesModel; onReview: (id: string) => void }) {
  return (
    <section className={`fold${fold.open ? ' open' : ''}${fold.focused ? ' focused' : ''}`}>
      <button className="fold-head" tabIndex={-1} aria-expanded={fold.open} onClick={() => model.toggleFold(fold.id)}>
        <span className="fold-arrow" aria-hidden="true">{fold.open ? '▾' : '▸'}</span>
        <strong>{fold.name}</strong>
        <span className="muted">{fold.countText}</span>
      </button>
      {fold.open && (
        <div className="fold-body">
          <p className="muted small">{fold.about}</p>
          {fold.folds.map((f) => <Fold key={f.id} fold={f} model={model} onReview={onReview} />)}
          <PreviewRow label="Surest" tiles={fold.surest} foldId={fold.id} model={model} />
          <PreviewRow label="Least sure, worth a look" tiles={fold.leastSure} foldId={fold.id} model={model} />
          {fold.canReview && <button tabIndex={-1} className="primary" onClick={() => onReview(fold.id)}><kbd>R</kbd> · Review</button>}
          {fold.history.length > 0 && (
            <div className="fold-history">
              <span className="muted small">Trashed from here</span>
              <ul>
                {fold.history.map((b) => (
                  <li key={b.decisionId}>
                    {b.text}
                    {b.canRestore && <button tabIndex={-1} onClick={() => model.restore(b.decisionId)}>Restore</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ReviewPage({ page, model, active, protectionText, openSettings, tilePx, canShrink, canGrow }: {
  page: ReviewPageView; model: CategoriesModel; active: boolean; protectionText: string | null; openSettings: () => void; tilePx: number; canShrink: boolean; canGrow: boolean;
}) {
  const bar = useRef<HTMLElement>(null);
  const like = useRef<HTMLInputElement>(null);
  usePinnedHeight(bar, '--bar-h');
  return (
    <div className="category-page">
      <section className="collapsing category-head">
        <button tabIndex={-1} onClick={() => model.back()}><kbd>Esc</kbd> · All categories</button>
        <h2>{page.title}</h2>
        <p className="muted">{page.about}</p>
        {page.kindNote && <p className="muted">{page.kindNote}</p>}
        {page.setAsideText && (
          <p className="muted small">{page.setAsideText} <button tabIndex={-1} onClick={() => model.showSetAside()}>Show</button></p>
        )}
        <ProtectionLine text={protectionText} openSettings={openSettings} />
      </section>
      <section className="pinned-bar category-bar" ref={bar} onMouseDown={() => like.current?.blur()}>
        <div className="action-bar">
          <div className="selection">{page.barText}</div>
          <span className="segmented" role="group" aria-label="Order">
            {SORTS.map((s) => (
              <button key={s.id} tabIndex={-1} className={s.id === page.sort ? 'selected' : ''} aria-pressed={s.id === page.sort} onClick={() => model.setSort(s.id)}>{s.label}</button>
            ))}
          </span>
          <form className="row like-form" onSubmit={(e) => { e.preventDefault(); model.sortLike(); like.current?.blur(); }}>
            <label htmlFor="category-like">Like:</label>
            <input ref={like} id="category-like" type="search" value={page.likeText} onChange={(e) => model.setLikeText(e.target.value)} />
            <button type="submit" tabIndex={-1} disabled={page.likeBusy}>Sort</button>
          </form>
        </div>
        {page.likeStatus && <p className="muted small" role="status">{page.likeStatus}</p>}
        <div className="buttons">
          <button tabIndex={-1} className="danger" onClick={() => model.approve()}><kbd>D</kbd> · Trash selected</button>
          <button tabIndex={-1} onClick={() => model.setAsideFocused()}><kbd>H</kbd> · Set aside</button>
          {page.canSelectAll && <button tabIndex={-1} onClick={() => model.selectAll()}><kbd>A</kbd> · Select all</button>}
          <button tabIndex={-1} onClick={() => model.focusEdge('last')}><kbd>End</kbd> · Least sure</button>
          <SizeButtons canShrink={canShrink} canGrow={canGrow} onResize={(d) => model.resize(d)} />
        </div>
        {page.confirm && (
          <div className="confirm" role="alertdialog" aria-label="Move to the trash?">
            {page.confirm.lines.map((line) => <strong key={line}>{line}</strong>)}
            <div className="buttons">
              {page.confirm.leastSureUnseen && <button className="primary" onClick={() => model.showLeastSure()}>Show them</button>}
              <button className="danger" onClick={() => model.enter()}><kbd>Enter</kbd> · {page.confirm.buttonText}</button>
              <button onClick={() => model.cancel()}><kbd>Esc</kbd> · Cancel</button>
            </div>
          </div>
        )}
        {page.trashed && (
          <div className="banner tone-positive" role="status">
            <span>{page.trashed.text}</span>
            {page.trashed.canUndo && <button onClick={() => model.undoTrash()}>Undo</button>}
          </div>
        )}
      </section>
      <VirtualGrid
        count={page.count}
        tilePx={tilePx}
        focusIndex={page.count > 0 ? page.focusIndex : null}
        focusPulse={page.focusPulse}
        active={active}
        onRange={model.rangeShown}
        onColumns={model.columnsMeasured}
        renderTile={(i) => {
          const t = model.tileAt(i);
          const classes = ['category-tile', t.selected && 'selected', t.setAside && 'set-aside', t.status !== 'trashable' && 'protected', t.current && 'current'].filter(Boolean).join(' ');
          return (
            <figure key={t.mediaKey} className={classes}>
              <div className="search-tile-image" title={t.title} onClick={() => model.tileClicked(i)}>
                {t.imageUrl ? <img src={t.imageUrl} alt="" draggable={false} /> : <span className="muted small">{t.error ?? '…'}</span>}
                {t.status === 'protected' && <LockIcon />}
                <span className="badges">{t.badges.map((b) => <span key={b} className="badge">{b}</span>)}</span>
                <button className="expand" title="View large (Enter)" aria-label="View large" tabIndex={-1} onClick={(e) => { e.stopPropagation(); model.openViewer(i); }}>⤢</button>
              </div>
              <figcaption className="small"><a href={t.link} target="_blank" rel="noreferrer" tabIndex={-1}>{t.caption}</a></figcaption>
            </figure>
          );
        }}
      />
    </div>
  );
}

/** The second row of tabs, when the first category opens: it slides down from under the main tabs. */
const ROW_SHOWN: Motion = {
  keyframes: [{ opacity: 0, transform: 'translateY(-100%)' }, { opacity: 1, transform: 'none' }],
  timing: { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
};

/** A page opened for the first time slides in from the side of its new tab. */
const PAGE_OPENED: Motion = {
  keyframes: [{ opacity: 0, transform: 'translateX(32px)' }, { opacity: 1, transform: 'none' }],
  timing: { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
};
/** Going back to a tab already open: a short fade, so the change is seen but not dwelt on. */
const PAGE_SHOWN: Motion = {
  keyframes: [{ opacity: 0.3 }, { opacity: 1 }],
  timing: { duration: 160, easing: 'ease-out' },
};

/** A new tab drops into the second row and glows in the accent colour [accent] for a moment. */
function tabOpened(accent: string): Motion {
  const glow = `color-mix(in srgb, ${accent} 28%, transparent)`;
  return {
    keyframes: [
      { opacity: 0, transform: 'translateY(-12px) scale(0.8)', backgroundColor: glow },
      { opacity: 1, transform: 'none', backgroundColor: glow, offset: 0.2 },
      { opacity: 1, transform: 'none', backgroundColor: glow, offset: 0.55 },
      { opacity: 1, transform: 'none', backgroundColor: 'transparent' },
    ],
    timing: { duration: 1600, easing: 'ease-out' },
  };
}

/** A tab in the second row; a category's tab arrives with [tabOpened]. */
function PageTab({ tab, model }: { tab: PageTabView; model: CategoriesModel }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (tab.closable) enter(el, tabOpened(getComputedStyle(el).getPropertyValue('--pc-accent').trim()));
  }, []);
  return (
    <span ref={ref} className={tab.selected ? 'page-tab selected' : 'page-tab'}>
      <button tabIndex={-1} aria-current={tab.selected ? 'page' : undefined} onClick={() => model.showTab(tab.id)}>{tab.text}</button>
      {tab.closable && <button tabIndex={-1} className="page-tab-close" title={`Close ${tab.text}`} aria-label={`Close ${tab.text}`} onClick={() => model.closePage(tab.id!)}>×</button>}
    </span>
  );
}

/** [active]: shown and answering keys; a hidden tab keeps its state but ignores the keyboard. */
export function Categories({ model, active, protectionText, openScan, openSettings }: {
  model: CategoriesModel; active: boolean; protectionText: string | null; openScan: () => void; openSettings: () => void;
}) {
  const view = useSyncExternalStore(model.subscribe, model.getView);
  const page = view.page;

  useEffect(() => {
    if (active) model.start();
  }, [active, model]);

  // Each tab of the second row scrolls in a frame of its own and comes back as far down as it was left; a page
  // opened for the first time, at its top (scrollFrames.tsx). Its frame is drawn anew each time, so its place is kept here.
  const opening = view.shownOpening;
  const places = useRef(new Map<number, FramePlace>());
  const placeOf = (n: number): FramePlace => {
    const kept = places.current.get(n) ?? { top: 0 };
    places.current.set(n, kept);
    return kept;
  };
  // The page under the tabs plays a movement at every switch: a new one slides in.
  const shown = useRef(opening);
  const seen = useRef(new Set([opening]));
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown.current === opening) return;
    shown.current = opening;
    const opened = !seen.current.has(opening);
    seen.current.add(opening);
    if (active) enter(content.current, opened ? PAGE_OPENED : PAGE_SHOWN);
  }, [opening]);
  const row = useRef<HTMLElement>(null);
  // The second row slides out from under the main tabs when the first category opens; it slides back under them
  // when the last one closes (`.page-tabs[hidden]` in app.css).
  const rowShown = view.pageTabs.length > 0;
  const rowWasShown = useRef(rowShown);
  useLayoutEffect(() => {
    if (rowWasShown.current === rowShown) return;
    rowWasShown.current = rowShown;
    if (rowShown && active) enter(row.current, ROW_SHOWN);
  }, [rowShown]);

  const viewer = {
    close: () => model.viewerClose(), previous: () => model.viewerStep(-1), next: () => model.viewerStep(1), toggle: () => model.viewerToggle(),
    rotate: () => model.viewerRotate(1), hide: () => model.viewerSetAside(),
  };
  useWorkbenchKeys({
    active: active && page === null,
    viewerOpen: view.viewer !== null,
    gridKey: categoryListKey,
    viewerKey: searchViewerKey,
    onGrid: {
      up: () => model.listMove(-1), down: () => model.listMove(1), open: () => model.listOpen(), close: () => model.listClose(),
      review: () => model.listReview(),
    },
    onViewer: viewer,
  });
  useWorkbenchKeys({
    active: active && page !== null,
    viewerOpen: view.viewer !== null,
    gridKey: categoryReviewKey,
    viewerKey: searchViewerKey,
    onGrid: {
      approve: () => model.approve(), setAside: () => model.setAsideFocused(), selectAll: () => model.selectAll(), toggle: () => model.toggleFocused(),
      enter: () => model.enter(), back: () => model.back(), first: () => model.focusEdge('first'), last: () => model.focusEdge('last'),
      left: () => model.focusMove(-1, 0), right: () => model.focusMove(1, 0), up: () => model.focusMove(0, -1), down: () => model.focusMove(0, 1),
      smaller: () => model.resize(-1), larger: () => model.resize(1),
    },
    onViewer: viewer,
  });

  const openPage = (id: string) => model.openReview(id);
  const clutter = view.sections.find((s) => s.key === 'clutter');
  const other = view.sections.find((s) => s.key === 'other');
  return (
    <div className="categories" hidden={!active} style={tileSizeStyle(view.tilePx)}>
      {/* Always there, hidden while empty, so it can slide away when the last page closes. */}
      <nav className="page-tabs" ref={row} aria-label="Open categories" hidden={!rowShown}>
        {view.pageTabs.map((t) => <PageTab key={t.opening} tab={t} model={model} />)}
      </nav>
      {view.protectedNote && (
        <div className="banner tone-caution" role="status">
          <span>{view.protectedNote.text}</span>
          {view.protectedNote.settings && <button onClick={openSettings}>Open Settings</button>}
          <button onClick={() => model.dismissProtectedNote()}>OK</button>
        </div>
      )}
      <ScrollFrame key={opening} className="category-content" active={active} place={placeOf(opening)} frameRef={content}>
        {page ? (
          <ReviewPage key={page.id} page={page} model={model} active={active} protectionText={protectionText} openSettings={openSettings} tilePx={view.tilePx} canShrink={view.canShrink} canGrow={view.canGrow} />
        ) : (
          <div className="category-list">
            <ProtectionLine text={protectionText} openSettings={openSettings} />
            {view.workingText && <p className="working" role="status"><span className="spinner-inline" />{view.workingText}</p>}
            {view.failureText && <div className="banner tone-negative">{view.failureText}</div>}
            {view.blockedText && (
              <div className="banner tone-caution">
                <strong>⚠ {view.blockedText}</strong>
                <button onClick={openScan}>Open Scan</button>
              </div>
            )}
            {view.coverageText && <p className="muted">{view.coverageText}</p>}
            {view.emptyText && <p className="muted">{view.emptyText}</p>}
            {clutter && (
              <section className="category-section">
                <h2>{clutter.title}</h2>
                <p className="muted">{clutter.intro}</p>
                {clutter.folds.map((f) => <Fold key={f.id} fold={f} model={model} onReview={openPage} />)}
              </section>
            )}
            {view.chipsText && (
              <div className="tag-chips">
                <span className="muted">{view.chipsText}</span>
                {view.chips.map((c) => <button key={c.id} tabIndex={-1} className="chip" onClick={() => openPage(c.id)}>{c.text}</button>)}
              </div>
            )}
            {other && (
              <section className="category-section">
                <h2>{other.title}</h2>
                <p className="muted">{other.intro}</p>
                {other.folds.map((f) => <Fold key={f.id} fold={f} model={model} onReview={openPage} />)}
              </section>
            )}
          </div>
        )}
      </ScrollFrame>
      {view.viewer && (
        <Viewer viewer={view.viewer} onContextPhoto={() => {}} onPrevious={() => model.viewerStep(-1)} onNext={() => model.viewerStep(1)} onToggle={() => model.viewerToggle()} onRotate={(d) => model.viewerRotate(d)} onClose={() => model.viewerClose()} />
      )}
      <Toast notice={view.notice} />
    </div>
  );
}
