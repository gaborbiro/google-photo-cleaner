// Search & sweep in the review tab: describe photos (or pick examples), select the matches and move
// them to the trash queue. All state and texts come from SearchModel.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { searchKey } from '../search/keys';
import type { ExampleView, SearchModel, SearchTile } from '../search/searchModel';
import { clickClearsSelection } from '../shared/gridSelection';
import { viewerKeyWithHide } from '../shared/keys';
import { ProtectionLine } from '../ui/JobCard';
import { ScrollFrame } from '../ui/scrollFrames';
import { BlockedBanner, Confirm, ExpandButton, MarkBox, OrderButtons, SizeButtons, Thumb, TileCaption, tileSizeStyle, Toast, useFocusFeedback, usePinnedHeight, useWorkbenchKeys, Viewer } from '../ui/Workbench';
import type { EmbeddingStats } from './embeddingStats';


function Tile({ tile, index, focusPulse, model, stats }: { tile: SearchTile; index: number; focusPulse: number; model: SearchModel; stats: EmbeddingStats }) {
  const ref = useRef<HTMLElement>(null);
  const image = useRef<HTMLDivElement>(null);
  useFocusFeedback(ref, image, tile.current, tile.current, focusPulse);
  // The thumbnail (or a sharper one, after the photos were made larger) is fetched once the tile comes near the screen.
  useEffect(() => {
    const el = ref.current;
    if (!el || !tile.imageWanted) return;
    const observer = new IntersectionObserver(([entry]) => entry!.isIntersecting && model.tileVisible(tile.mediaKey), { rootMargin: '400px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [model, tile.mediaKey, tile.imageWanted]);
  return (
    <figure ref={ref} className={tile.className}>
      <div className="search-tile-image" ref={image} title={tile.title} onContextMenu={() => stats.pointAt(tile.mediaKey)} onClick={(e) => model.tileClicked(index, e.shiftKey, e.ctrlKey || e.metaKey)}>
        <Thumb imageUrl={tile.imageUrl} error={tile.error} />
        {tile.note && <span className="tile-note">{tile.note}</span>}
        <ExpandButton onOpen={() => model.openViewer(index)} />
        <button className="hide-result" title="Hide this result (nothing is trashed)" aria-label="Hide this result" onClick={(e) => { e.stopPropagation(); model.hideResult(tile.mediaKey); }}>×</button>
      </div>
      <TileCaption link={tile.link} caption={tile.caption} />
    </figure>
  );
}

function Examples({ label, examples, model, stats }: { label: string; examples: ExampleView[]; model: SearchModel; stats: EmbeddingStats }) {
  if (examples.length === 0) return null;
  return (
    <div className="examples">
      <span className="muted">{label}</span>
      {examples.map((e) => (
        <span key={e.mediaKey} className="example">
          {e.imageUrl ? <img src={e.imageUrl} alt="" onContextMenu={() => stats.pointAt(e.mediaKey)} /> : <span className="muted small">…</span>}
          <button className="remove" title="No longer an example" aria-label="Remove this example" tabIndex={-1} onClick={() => model.removeExample(e.mediaKey)}>×</button>
        </span>
      ))}
    </div>
  );
}

/** [active]: shown and answering keys; a hidden tab keeps its state but ignores the keyboard. */
export function Search({ model, stats, active, protectionText, openScan, openSettings }: {
  model: SearchModel; stats: EmbeddingStats; active: boolean; protectionText: string | null; openScan: () => void; openSettings: () => void;
}) {
  const view = useSyncExternalStore(model.subscribe, model.getView);
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  usePinnedHeight(bar, '--bar-h');

  useWorkbenchKeys({
    active,
    viewerOpen: view.viewer !== null,
    gridKey: searchKey,
    viewerKey: viewerKeyWithHide,
    onGrid: {
      approve: () => model.approve(), mark: () => model.markSelected(), selectAll: () => model.selectAll(), enter: () => model.enter(),
      hide: () => model.hideSelected(),
      cancel: () => model.cancel(), more: () => model.addExamples('more'), less: () => model.addExamples('less'), undo: () => model.undo(),
      smaller: () => model.resize(-1), larger: () => model.resize(1),
      left: (h, s) => model.focusMove(-1, 0, h, s), right: (h, s) => model.focusMove(1, 0, h, s), up: (h, s) => model.focusMove(0, -1, h, s), down: (h, s) => model.focusMove(0, 1, h, s),
    },
    onViewer: {
      close: () => model.viewerClose(), previous: () => model.viewerStep(-1), next: () => model.viewerStep(1), toggle: () => model.viewerToggle(),
      rotate: () => model.viewerRotate(1),
      hide: () => model.hideSelected(),
    },
  });

  // New results: the keys work the grid, not the search field.
  useEffect(() => {
    if (view.resultsVersion > 0) field.current?.blur();
  }, [view.resultsVersion]);

  // The grid reports how many photos fit in a row, so up and down move by a whole row.
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => model.gridWidthMeasured(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [model, view.tiles.length > 0]);

  // Thumbnails of the examples too.
  useEffect(() => {
    model.loadExampleThumbs();
  }, [model, view.more, view.less]);

  return (
    <ScrollFrame className="search" active={active} style={tileSizeStyle(view.tilePx)} onClick={(e) => {
      if (clickClearsSelection(e.target as Element, false)) model.clearSelection();
    }}>
      <section className="collapsing search-head">
        <label htmlFor="search-query">Describe the photos</label>
        <p className="muted">{view.introText}</p>
        <form className="row search-form" onSubmit={(e) => { e.preventDefault(); model.searchText(); }}>
          <input
            ref={field}
            id="search-query"
            type="search"
            value={view.query}
            onChange={(e) => model.setQueryText(e.target.value)}
          />
          <button type="submit" className="primary" disabled={view.searching}>Search</button>
          {view.canStartOver && <button type="button" tabIndex={-1} disabled={view.searching} onClick={() => model.startOver()}>Start over</button>}
        </form>
        {view.progressText && <p className="working" role="status"><span className="spinner-inline" />{view.progressText}</p>}
        <Examples label="More like:" examples={view.more} model={model} stats={stats} />
        <Examples label="Less like:" examples={view.less} model={model} stats={stats} />
        {/* What the results leave out, on one line, as on a Clutter page. */}
        <div className="left-out">
          <ProtectionLine text={protectionText} openSettings={openSettings} />
          {view.hiddenText && <p className="muted">{view.hiddenText}</p>}
        </div>
      </section>
      <div className="search-body">
        <section className="pinned-bar" ref={bar} onMouseDown={() => field.current?.blur()}>
          <BlockedBanner text={view.blockedText} openScan={openScan} />
          {/* One row: the results, what to do with them, and at the far end their order and the photo size. */}
          <div className="bar-row">
            {view.resultText && <div className="selection">{view.resultText}</div>}
            <div className="buttons">
              <button tabIndex={-1} className="danger-outline" onClick={() => model.approve()}><kbd>D</kbd> · {view.trashButtonText}</button>
              <MarkBox state={view.markState} onToggle={() => model.markSelected()} />
              <button tabIndex={-1} disabled={!view.canHideSelected} title="Hidden until a new search" onClick={() => model.hideSelected()}><kbd>H</kbd> · Hide from results</button>
              <button tabIndex={-1} disabled={view.searching} onClick={() => model.addExamples('more')}><kbd>M</kbd> · More like selected</button>
              <button tabIndex={-1} disabled={view.searching} onClick={() => model.addExamples('less')}><kbd>L</kbd> · Less like selected</button>
              <button tabIndex={-1} onClick={() => model.selectAll()}><kbd>A</kbd> · Select all</button>
              <button tabIndex={-1} onClick={() => model.undo()}><kbd>Z</kbd> · Undo</button>
            </div>
            <div className="bar-end">
              {view.resultText && (
                <OrderButtons options={view.sortButtons} onSort={(id) => model.setSort(id)} />
              )}
              <SizeButtons canShrink={view.canShrink} canGrow={view.canGrow} onResize={(d) => model.resize(d)} />
            </div>
          </div>
          {view.confirm && <Confirm confirm={view.confirm} onEnter={() => model.enter()} onCancel={() => model.cancel()} />}
        </section>
        <div className="search-grid" ref={grid} onMouseDown={() => field.current?.blur()}>
          {view.tiles.map((t, i) => <Tile key={t.mediaKey} tile={t} index={i} focusPulse={view.focusPulse} model={model} stats={stats} />)}
        </div>
        {view.showMoreVisible && <div className="show-more"><button disabled={view.searching} onClick={() => model.showMore()}>Show more</button></div>}
      </div>
      {view.viewer && (
        <Viewer viewer={view.viewer} onContextPhoto={(mediaKey) => stats.pointAt(mediaKey)} onPrevious={() => model.viewerStep(-1)} onNext={() => model.viewerStep(1)} onToggle={() => model.viewerToggle()} onRotate={(d) => model.viewerRotate(d)} onClose={() => model.viewerClose()} />
      )}
      <Toast notice={view.notice} />
    </ScrollFrame>
  );
}
