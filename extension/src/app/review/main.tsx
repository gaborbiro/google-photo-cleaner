// The review tab: the workbench. Scan shows the selected account's library scan, its full protection
// report and the analysis; Duplicates reviews the duplicate groups; Categories sorts the library into
// kinds of photo (clutter first) to review and trash a kind at a time; Search finds photos by
// description or example and sweeps them to the trash queue. Settings, apart at the far end, holds
// what applies to all of them: the protection choices, usage statistics, diagnostics, the version
// and erasing.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { documentTitle, reviewAccount, reviewPageView, scanView } from '../shared/jobView';
import { isShowEmbeddingStats, REVIEW_TABS, WORK_TABS, requestedReviewTab, type ReviewTab } from '../shared/messages';
import { LOCAL_BUILD } from '../shared/version';
import { extensionVersion, openPhotos, useAccount, useAllJobs, useAnalysisJob, useProtectionChoices, useReport, useScanJob, useSpinningTabIcon, useStartOverWhenErased } from '../ui/hooks';
import { ProtectionLine, ScanCard, StorageProblem } from '../ui/JobCard';
import { DuplicatesReview } from '../duplicates/reviewModel';
import { reviewDeps } from '../duplicates/session';
import { SearchModel } from '../search/searchModel';
import { searchDeps } from '../search/session';
import { CategoriesModel } from '../categories/categoriesModel';
import { categoriesDeps } from '../categories/session';
import { onJobsChanged } from '../shared/store';
import { Categories } from './Categories';
import { Duplicates, useTrashQueueStatus } from './Duplicates';
import { Search } from './Search';
import { Settings } from './Settings';
import { ScrollFrame, useOneScroll } from '../ui/scrollFrames';
import { usePinnedHeight } from '../ui/Workbench';
import { UsageCard, useUsageSurface } from '../ui/UsageCard';
import { EmbeddingStats, embeddingStatsDeps } from './embeddingStats';
import { EmbeddingStatsDialog } from './EmbeddingStatsDialog';

type Tab = ReviewTab;
const TABS = REVIEW_TABS;
const TAB_KEY = 'photo-cleaner.review-tab';

/** The tab last open in this browser; Scan the first time (or when storage is unavailable). */
function rememberedTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    return TABS.find((t) => t === saved) ?? 'scan';
  } catch (error) {
    console.warn('Photo Cleaner: could not read which tab was open last', error);
    return 'scan';
  }
}

function remember(tab: Tab): void {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch (error) {
    // Only a convenience: the tab simply isn't remembered.
    console.warn('Photo Cleaner: could not remember the open tab', error);
  }
}

/** After an erase: the page starts again from nothing and says what happened. */
function afterErase(): void {
  location.replace(`${location.pathname}?erased=1`);
}

const ERASED = new URLSearchParams(location.search).has('erased');

/** The Settings tab's gear (Tabler's "settings" icon, MIT). */
function GearIcon() {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function Review() {
  useStartOverWhenErased(afterErase);
  const { answer } = useAccount();
  const jobs = useAllJobs();
  const signedIn = answer?.account ?? null;
  const selected = reviewAccount(ERASED ? null : new URLSearchParams(location.search).get('account'), signedIn);
  const job = useScanJob(selected);
  const choices = useProtectionChoices(selected);
  const report = useReport(selected, job, choices);
  const analysis = useAnalysisJob(selected);
  const page = reviewPageView({ selected, signedIn, jobs, scan: job, analysis, choices, nowMs: Date.now(), version: extensionVersion(), localBuild: LOCAL_BUILD });
  const [tab, setTab] = useState<Tab>(() => requestedReviewTab(location.hash) ?? rememberedTab());
  useUsageSurface(tab, 'review');
  // A tab, once opened, stays alive while hidden: its groups, selections and place are kept.
  const [opened, setOpened] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  // Each tab scrolls in a frame of its own, kept as left; the page scrolls only to hide the header (scrollFrames.tsx).
  const header = useRef<HTMLElement>(null);
  useOneScroll(header);
  const open = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setOpened((o) => new Set(o).add(next));
    remember(next);
  };
  // The popup and the panel ask for a tab in the address ("#duplicates"), as this page opens or while it
  // is open. The request is then taken out of the address, so asking for the same tab again works.
  useEffect(() => {
    const follow = () => {
      const asked = requestedReviewTab(location.hash);
      if (asked === null) return;
      history.replaceState(null, '', `${location.pathname}${location.search}`);
      remember(asked);
      open(asked);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  });
  // The Scan tab shows its status: "Scan (done)"; the browser tab its progress.
  const scan = selected !== null && job !== undefined && analysis !== undefined ? scanView(job, analysis, Date.now(), 'tab') : null;
  const pageTitle = scan ? documentTitle(scan) : 'Photo Cleaner';
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);
  useSpinningTabIcon(scan?.tabStatus === 'scanning');
  const { refreshKey } = page;
  // The workbenches, once per account; both show decisions handled by the background trash queue.
  const duplicates = useMemo(() => (selected === null ? null : new DuplicatesReview(reviewDeps(selected))), [selected]);
  const search = useMemo(() => (selected === null ? null : new SearchModel(searchDeps(selected))), [selected]);
  const categories = useMemo(() => (selected === null ? null : new CategoriesModel(categoriesDeps(selected))), [selected]);
  const stats = useMemo(() => (selected === null ? null : new EmbeddingStats(embeddingStatsDeps(selected))), [selected]);
  useEffect(() => {
    if (stats === null) return;
    let alive = true;
    let show: ((message: unknown, sender: chrome.runtime.MessageSender) => void) | null = null;
    void chrome.tabs.getCurrent().then((current) => {
      if (!alive || current?.id === undefined) return;
      show = (message, sender) => {
        if (sender.id === chrome.runtime.id && isShowEmbeddingStats(message) && message.tabId === current.id) stats.openTarget();
      };
      chrome.runtime.onMessage.addListener(show);
    });
    return () => {
      alive = false;
      if (show) chrome.runtime.onMessage.removeListener(show);
    };
  }, [stats]);
  useTrashQueueStatus(selected, duplicates);
  useEffect(() => {
    if (refreshKey !== null) {
      search?.libraryChanged();
      categories?.libraryChanged();
    }
  }, [search, categories, refreshKey]);
  // Clutter's categories are worked out without waiting for its tab, while the background page is free. After the
  // effect above, so a first start that comes with a finished scan or analysis reads the library once, not twice.
  const { backgroundIdle } = page;
  useEffect(() => {
    categories?.backgroundIdle(backgroundIdle);
  }, [categories, backgroundIdle]);
  // All three record decisions in the same trash queue: what one decides, the others show.
  useEffect(() => {
    if (duplicates === null || search === null || categories === null) return;
    const fromSearch = search.onDecisionsChanged(() => {
      duplicates.decisionsChangedElsewhere();
      categories.libraryChanged();
    });
    const fromDuplicates = duplicates.onDecisionsChanged(() => {
      search.libraryChanged();
      categories.libraryChanged();
    });
    const fromCategories = categories.onDecisionsChanged(() => {
      duplicates.decisionsChangedElsewhere();
      search.libraryChanged();
    });
    return () => {
      fromSearch();
      fromDuplicates();
      fromCategories();
    };
  }, [duplicates, search, categories]);
  // The Categories tab's "Trashed from here" follows the trash queue (photos sent, restored).
  useEffect(() => {
    if (categories === null) return;
    return onJobsChanged(() => categories.queueChanged());
  }, [categories]);
  // The pinned action bars sit right under the tabs, however tall they wrap.
  const tabs = useRef<HTMLElement>(null);
  usePinnedHeight(tabs, '--tabs-h');
  // Where the Categories tab draws the categories open for review: in this row, right after its own tab.
  const [pageTabsSlot, setPageTabsSlot] = useState<HTMLElement | null>(null);
  // A click on a main tab. Categories shows its list: each category open for review has a tab of its own after it.
  const openTab = (t: Tab) => {
    open(t);
    if (t === 'categories') categories?.showList();
  };
  const openSettings = () => open('settings');
  const searchLike = (mediaKeys: string[]) => {
    open('search');
    search?.searchLike(mediaKeys);
  };
  return (
    <main className="review" onContextMenuCapture={() => stats?.clearTarget()}>
      <header className="collapsing page-header" ref={header}>
        <div className="surface-header">
          <div>
            <h1>Photo Cleaner</h1>
            {page.accountName && <p className="account mono" title="The Google account whose library this is">{page.accountName}</p>}
          </div>
          <button onClick={() => void openPhotos()}>Open Google Photos <span aria-hidden="true">↗</span></button>
        </div>
        <StorageProblem />
        {ERASED && (
          <section className="card tone-good">
            <strong>Photo Cleaner's data has been erased from this computer.</strong>
            <span>Your photos in Google Photos were not touched. Scan your library again to start over.</span>
          </section>
        )}
      </header>
      <nav className="tabs" ref={tabs}>
        {WORK_TABS.map((t) => (
          <Fragment key={t}>
            <button tabIndex={-1} className={t === tab ? 'tab selected' : 'tab'} aria-current={t === tab ? 'page' : undefined} onClick={() => openTab(t)}>{page.tabLabels[t]}</button>
            {t === 'categories' && <span className="page-tabs-slot" ref={setPageTabsSlot} />}
          </Fragment>
        ))}
        <button tabIndex={-1} className={tab === 'settings' ? 'tab settings-tab-button selected' : 'tab settings-tab-button'} aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => open('settings')}>
          <GearIcon />{page.tabLabels.settings}
        </button>
      </nav>
      {opened.has('settings') && (
        <Settings
          account={selected} choices={choices} scan={selected === null ? null : job} analysis={selected === null ? null : analysis} report={report}
          feedback={page.feedback} versionLabel={page.versionLabel} active={tab === 'settings'}
        />
      )}
      {selected === null ? (
        <ScrollFrame className="scan-tab" active={tab !== 'settings'}>
          <p className="muted">No account yet: open Google Photos and start a scan from the panel.</p>
          <UsageCard place="question" />
        </ScrollFrame>
      ) : (
        <>
          {opened.has('duplicates') && duplicates && stats && (
            <Duplicates review={duplicates} stats={stats} active={tab === 'duplicates'} refreshKey={refreshKey} protectionText={page.protectionText} openScan={() => open('scan')} openSettings={openSettings} onSearchLike={searchLike} />
          )}
          {opened.has('categories') && categories && (
            <Categories model={categories} active={tab === 'categories'} tabsSlot={pageTabsSlot} openTab={() => open('categories')} protectionText={page.protectionText} openScan={() => open('scan')} openSettings={openSettings} />
          )}
          {opened.has('search') && search && stats && <Search model={search} stats={stats} active={tab === 'search'} protectionText={page.protectionText} openScan={() => open('scan')} openSettings={openSettings} />}
          {opened.has('scan') && (
            <ScrollFrame className="scan-tab" active={tab === 'scan'}>
              <UsageCard place="question" />
              {job !== undefined && analysis !== undefined && <ScanCard account={selected} scan={job} analysis={analysis} report={report} surface="tab" />}
              <ProtectionLine text={page.protectionText} openSettings={openSettings} />
              {page.otherAccounts.length > 0 && (
                <section className="card other-accounts">
                  <h2>Other accounts on this computer</h2>
                  <table>
                    <thead><tr><th>Account</th><th>Scan</th></tr></thead>
                    <tbody>
                      {page.otherAccounts.map((row) => (
                        <tr key={row.account}>
                          <td className="mono"><a href={row.href}>{row.label}</a></td>
                          <td>{row.scanTitle}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </ScrollFrame>
          )}
        </>
      )}
      {stats && <EmbeddingStatsDialog stats={stats} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Review />);
