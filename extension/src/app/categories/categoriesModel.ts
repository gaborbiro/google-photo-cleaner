// The Categories tab (docs/categories-tab.md): the list of categories, each category's or tag's review page, set
// aside, the confirm with its Undo, and each fold's "Trashed from here" with Restore. The state machine lives here,
// and view() works out every text the screen shows; the screen (review/Categories.tsx) only draws it.

import { count, n } from '../shared/format';
import { emitUsage } from '../shared/usageClient';
import type { UsageEvent } from '../shared/usage';
import { PhotoSize, type SizeMemory } from '../shared/photoSize';
import { ViewRotations } from '../shared/viewRotation';
import { clearSelection, clickAt, moveBy, newSelection, SELECT_HELP, selectAllOf, selectOnly, markStateOf, type GridSelection, type MarkState } from '../shared/gridSelection';
import { Thumbnails } from '../shared/thumbnails';
import { previewProblem } from '../shared/googleProblems';
import { TRASH_DAYS } from '../shared/constants';
import type { ProtectionChoices } from '../shared/preferences';
import { ACTION_FAILED } from '../duplicates/reviewModel';
import { SCAN_OUT_OF_DATE_SWEEP, TILE_SIZES, type SearchBlocked } from '../search/searchModel';
import type { Choice, NewChoice } from './choices';
import { setAsideByPlace } from './choices';
import { HARD_TO_SAY, type Place } from './places';
import type { Face } from '../ai/faces';

/** How a category is offered: clutter is suggested for the trash; keep and neutral are not; a tag is like clutter; Hard to say is apart. */
export type PlaceKind = 'clutter' | 'keep' | 'neutral' | 'tag' | 'hard';

/** A category or tag the tab can show, in the shipped list's order (Hard to say last). */
export interface PlaceInfo {
  id: string;
  label: string;
  about: string;
  kind: PlaceKind;
}

export type ProtectionReason = 'FAVOURITE' | 'IN_ALBUM' | 'ARCHIVED';
export type PhotoStatus = 'trashable' | 'protected' | 'unknown';

/** What the tab knows about one analysed photo of the latest library scan. */
export interface CategoriesPhoto {
  mediaKey: string;
  dedupKey: string;
  takenAtMs: number;
  takenOffsetMs: number | null;
  thumbUrl: string | null;
  vector: Float32Array;
  /** The faces the analysis found in it (none: looked at, no face). */
  faces: readonly Face[];
  /** As the protection settings now say: may be trashed, protected, or of unknown status (never trashed). */
  status: PhotoStatus;
  /** Why it is protected now. */
  protectedBy: ProtectionReason[];
  /** For a photo that may be trashed: what would protect it with every protection on (album protection is off…). */
  unprotected: ProtectionReason[];
  /** In the trash queue already. */
  approved: boolean;
  /** In Google's own screenshot album, as the latest scan read it: in the Screenshots tag whatever the AI says. */
  googleScreenshot: boolean;
}

export interface CategoriesLibrary {
  blocked: SearchBlocked | null;
  /** More than a day old: categories show, but nothing is trashed until it is checked again. */
  scanOutOfDate: boolean;
  /** The analysed photos, with a fingerprint and their faces looked for (videos and photos not analysed yet are not sorted). */
  photos: Map<string, CategoriesPhoto>;
  /** Every photo in the library scan, analysed or not. */
  photosInLibrary: number;
  protection: ProtectionChoices;
}

/** One trashing from a category or a tag, as "Trashed from here" lists it. */
export interface Batch {
  decisionId: number;
  place: string;
  /** The category's name when it was trashed from. */
  label: string;
  photos: number;
  atMs: number;
  undone: boolean;
  /** Photos waiting to be restored, and restored (read back from Google Photos' trash). */
  restoring: number;
  restored: number;
  /** Photos taken back by an undo before they were sent: they never left the library. */
  cancelled: number;
}

export interface CategoryTrashResult {
  queued: string[];
  leftOut: string[];
  /** The batch's decision, for its Undo; null when nothing was queued. */
  decisionId: number | null;
}

export interface CategoriesDeps {
  /** Every category and tag the tab can show, in order, Hard to say last. */
  places: PlaceInfo[];
  /** The shipped list's version, kept with each choice. */
  listVersion: string;
  loadLibrary(): Promise<CategoriesLibrary>;
  /** Each photo's category and tags ([sortLibrary]); [say] tells what it is doing. */
  sort(photos: CategoriesPhoto[], say: (text: string) => void): Promise<Place[]>;
  choices(): Promise<Choice[]>;
  recordChoices(choices: NewChoice[]): Promise<void>;
  /** Checks each photo again against a fresh scan and queues those still trashable, as one batch of [place]; throws with the reason if it can't. */
  trash(place: PlaceInfo, mediaKeys: string[]): Promise<CategoryTrashResult>;
  /** Undoes a batch: cancels what wasn't sent, restores what was; false when it was undone already. */
  undoBatch(decisionId: number): Promise<boolean>;
  batches(): Promise<Batch[]>;
  /** A description's fingerprint, for the Like box; the first call gets the AI model ready. */
  embedQuery(text: string, onProgress: (fraction: number) => void): Promise<Float32Array>;
  preview(thumbUrl: string, sizePx: number): Promise<string>;
  sizeMemory: SizeMemory;
  now(): number;
  /** A random number in [0, 1), for Hard to say's sample. */
  random(): number;
}

export type Tone = 'positive' | 'caution' | 'negative' | 'neutral';

export interface Notice {
  text: string;
  tone: Tone;
  sequence: number;
  visibleMs: number;
}

/** Categories with fewer photos than this go under "A few more". */
export const FEW = 20;
/** How many of a fold's surest and least sure photos it shows. */
export const SUREST_SHOWN = 8;
export const LEAST_SURE_SHOWN = 10;
/** Hard to say has no surest or least sure worth showing, only what it holds: this many of its photos at random. */
export const SAMPLE_SHOWN = 20;
/** The history of every trashing still in Google Photos' trash, behind the list's history icon. */
export const RECENTLY_TRASHED = 'recently-trashed';
/** The id of a category's or tag's "Trashed from here", behind its review page's history icon. */
export const trashedFromHereId = (placeId: string): string => `trashed:${placeId}`;
/** The label, button and viewer word for a photo set aside (the user, 2026-12-06: "Set aside" said the gesture, not what it means). */
export const DOESNT_BELONG = 'Doesn’t belong';
/** "3 don’t belong", in a fold's and a page's counts. */
const dontBelong = (k: number): string => `${n(k)} ${k === 1 ? 'doesn’t' : 'don’t'} belong`;
const DAY_MS = 86_400_000;
const VIEWER_PX = 1024;

export type Sort = 'best' | 'least' | 'newest' | 'oldest' | 'like';
export const SORTS: { id: Exclude<Sort, 'like'>; label: string }[] = [
  { id: 'best', label: 'Best' }, { id: 'least', label: 'Least sure' }, { id: 'newest', label: 'Newest' }, { id: 'oldest', label: 'Oldest' },
];

export interface PreviewTile {
  mediaKey: string;
  imageUrl: string | null;
  error: string | null;
  setAside: boolean;
  /** "Set aside" on a photo set aside, drawn as a label: not dimmed, which is how protected photos look (the user, 2026-12-06). */
  note: string | null;
  status: PhotoStatus;
  title: string;
}

export interface BatchView {
  decisionId: number;
  text: string;
  canRestore: boolean;
}

/** A row of a fold's preview photos under its label. */
export interface PreviewRowView {
  label: string;
  tiles: PreviewTile[];
}

export interface FoldView {
  id: string;
  name: string;
  about: string;
  countText: string;
  open: boolean;
  focused: boolean;
  /** Only a category or tag has a review page; "A few more" holds folds instead. */
  canReview: boolean;
  /** Surest and least sure; for Hard to say, a random sample. Rows without photos left out. */
  previews: PreviewRowView[];
  /** "A few more": its smaller categories, folds of their own. */
  folds: FoldView[];
}

/**
 * Trashings, each with Restore while it can be: "Recently trashed" (every trashing from this tab younger than Google's
 * trash days, newest first) on the list, and a category's or tag's "Trashed from here" on its page. Behind a history
 * icon at the top right, opened with a click: a line of its own on the page was too much (the user, 2026-12-07).
 */
export interface HistoryView {
  id: string;
  title: string;
  countText: string;
  /** On the icon: how many trashings can still be restored; null when none can. */
  badge: string | null;
  /** On hover over the icon: its title and what can be restored. */
  tooltip: string;
  /** Said above the trashings when open. */
  about: string | null;
  open: boolean;
  /** Empty while closed. */
  batches: BatchView[];
}

export interface SectionView {
  key: 'clutter' | 'other';
  title: string;
  intro: string;
  folds: FoldView[];
}

export interface ChipView {
  id: string;
  text: string;
}

export interface ConfirmView {
  /** Trashing (D), or several photos that don’t belong (H). */
  kind: 'trash' | 'setAside';
  title: string;
  lines: string[];
  /** The least sure photos were never on screen: [Show them] and [Trash anyway] instead of Trash. */
  leastSureUnseen: boolean;
  buttonText: string;
}

export interface ReviewTile {
  mediaKey: string;
  imageUrl: string | null;
  error: string | null;
  selected: boolean;
  /**
   * Marked for the trash with Space, so D trashes it: framed in red with "Trash" on it (the user, 2026-12-07). The
   * selection is only the plain outline, and a photo can be both.
   */
  trash: boolean;
  setAside: boolean;
  /** "Doesn’t belong" on a photo set aside, or "Trash" on one D would trash, drawn as a label (not dimmed: dimmed is protected). */
  note: string | null;
  status: PhotoStatus;
  caption: string;
  badges: string[];
  /** Said on hover: why it is protected, or what clicking does. */
  title: string;
  link: string;
}

export interface ReviewPageView {
  id: string;
  title: string;
  about: string;
  /** For keep and neutral categories: these are not suggestions. */
  kindNote: string | null;
  /** How many photos and how many are protected or don't belong; how many are selected is on the Trash button. */
  barText: string;
  /** "Trash marked (2)": the photos D would trash (the user, 2026-12-07). */
  trashButtonText: string;
  /** Space's checkbox: whether the selected photos that can be trashed from here are marked; null (not shown) while nothing is selected. */
  markState: MarkState | null;
  sort: Sort;
  /** The Like box is open in place of the order's buttons (the magnifier, 2026-12-05). */
  likeOpen: boolean;
  likeText: string;
  likeStatus: string | null;
  likeBusy: boolean;
  count: number;
  focusIndex: number;
  focusPulse: number;
  setAsideText: string | null;
  showingSetAside: boolean;
  confirm: ConfirmView | null;
  /** After trashing: what was moved, with Undo while it can be undone. */
  trashed: { text: string; canUndo: boolean } | null;
  /** "Trashed from here", behind the page's history icon; null while nothing was. */
  history: HistoryView | null;
}

/** The tab of a category open for review, in the main tab row after "Clutter ›" (the Categories tab, named so for users 2026-12-06); each has a ×. */
export interface PageTabView {
  id: string;
  text: string;
  selected: boolean;
  /** Which opening of a page this tab is, counted up: a page closed and opened again is a new tab (0: the list). */
  opening: number;
}

export interface ViewerView {
  mediaKey: string;
  imageUrl: string | null;
  loading: boolean;
  statusText: string | null;
  detailText: string | null;
  infoText: string;
  selectionText: string;
  toggleText: string;
  tone: Tone;
  link: string;
  rotationDeg: number;
  sideways: boolean;
  rotationText: string | null;
}

export interface CategoriesView {
  /** What the tab is doing (sorting the photos); null when it is done. */
  workingText: string | null;
  failureText: string | null;
  blockedText: string | null;
  /** "Sorted 12,000 of 50,000 photos…", while the analysis isn't done. */
  coverageText: string | null;
  /** Null while nothing was trashed from here in the last [TRASH_DAYS] days. */
  recentlyTrashed: HistoryView | null;
  sections: SectionView[];
  chips: ChipView[];
  chipsText: string | null;
  /** Nothing to show yet: no photo has been sorted. */
  emptyText: string | null;
  /** The tabs of the categories open for review (the list itself is the Categories tab, 2026-12-06); none until one is. */
  pageTabs: PageTabView[];
  /** The [PageTabView.opening] of the tab showing: 0 on the list. */
  shownOpening: number;
  /** The category page showing; null on the list. */
  page: ReviewPageView | null;
  tilePx: number;
  canShrink: boolean;
  canGrow: boolean;
  /** A protected photo was clicked: why, and how to change it. */
  protectedNote: { text: string; settings: boolean } | null;
  notice: Notice | null;
  viewer: ViewerView | null;
  /** Changes with every publish, so the grid draws its tiles again ([tileAt]). */
  version: number;
}

const BLOCKED_TEXT: Record<SearchBlocked, string> = {
  NOT_SCANNED: 'The library has not been scanned yet. Start a scan on the Scan tab; the categories follow once its photos are analysed.',
  SCAN_UNFINISHED: 'The library scan is unfinished. Finish it on the Scan tab; the categories follow.',
};

const REASON_WORDS: Record<ProtectionReason, { why: string; short: string; setting: string; photo: string; photos: string }> = {
  FAVOURITE: { why: 'it’s a favourite', short: 'favourite', setting: 'favourite protection', photo: 'favourite', photos: 'favourites' },
  IN_ALBUM: { why: 'it’s in an album', short: 'in an album', setting: 'album protection', photo: 'photo in an album', photos: 'photos in albums' },
  ARCHIVED: { why: 'it’s archived', short: 'archived', setting: 'archive protection', photo: 'archived photo', photos: 'archived photos' },
};

/** "Protected: in an album, favourite". */
const protectedTitle = (photo: CategoriesPhoto) => `Protected: ${photo.protectedBy.map((r) => REASON_WORDS[r].short).join(', ')}`;

function photoDay(ms: number): string {
  if ([0, 315_532_800_000].some((d) => Math.abs(ms - d) <= 14 * 3_600_000)) return 'Date unknown';
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const shortDay = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** A photo in a category or tag, with how sure it is there. */
interface Entry {
  mediaKey: string;
  sureness: number;
  closest: string;
}

/** A category's or tag's photos (not in the trash queue), surest first, and its counts. */
interface Group {
  info: PlaceInfo;
  entries: Entry[];
  /** Not set aside. */
  shown: number;
  protectedShown: number;
  setAside: number;
}

/** A review page while it is open. */
interface Page {
  info: PlaceInfo;
  /** Clutter and tags offer their photos for the trash: trashing the least sure ones unseen asks to look first. */
  suggests: boolean;
  /** Its photos as they were when it opened (surest first): set-aside ones only when [showSetAside]. */
  base: Entry[];
  /** [base] in the chosen order, without those trashed since. */
  order: Entry[];
  showSetAside: boolean;
  /** Set aside before the page opened. */
  setAsideEarlier: number;
  sort: Sort;
  likeOpen: boolean;
  /** The order to go back to when the Like box closes. */
  sortBeforeLike: Exclude<Sort, 'like'>;
  likeText: string;
  likeVector: Float32Array | null;
  likeLoading: boolean;
  likePercent: number | null;
  /** Counts the Like box's runs, so one closed while the AI model was still working changes nothing when it ends. */
  likeRun: number;
  /**
   * What the user selected, as in Search (shared/gridSelection.ts): every page opens with nothing selected (the user,
   * 2026-12-07; clutter and tags opened with every photo selected before). Protected photos and photos that don’t
   * belong may be selected, for H. Space marks the selected photos for the trash ([marked]); D trashes those.
   */
  grid: GridSelection;
  /**
   * Marked for the trash with Space, apart from the selection (the user, 2026-12-07: a click elsewhere must not lose
   * them, and the selection can be built in several stretches): what D trashes. Only photos that can be trashed from
   * here are marked; one set aside since is unmarked. Kept while the page is open.
   */
  marked: Set<string>;
  /** The least sure trashable photos (smallest leads), and those of them that have been on screen. */
  leastSure: Set<string>;
  seen: Set<string>;
  /**
   * The places in [order] the grid draws now (none: last < first). Kept so a new order (Like, a sort, a trashing)
   * fetches the thumbnails of the photos it brings there: the grid reports only when it scrolls or resizes.
   */
  shown: { first: number; last: number };
  confirming: ConfirmView | null;
  trashed: { decisionId: number | null; text: string; undone: boolean } | null;
  // For the usage event when the page is left: its size as it opened, and where in the Best order each photo set
  // aside on this visit sat when it was (trashings since move the rest).
  openedSize: number;
  setAsideHere: Map<string, 'top' | 'middle' | 'least_sure'>;
  trashedAny: boolean;
  question: 'not_asked' | 'show_them' | 'trash_anyway' | 'cancelled';
  /** Its [PageTabView.opening]. */
  opening: number;
}

/** The large view of a review page's photos (a fold's preview doesn't open it: Review is where photos are looked at). */
interface Viewer {
  keys: string[];
  index: number;
  /** The category or tag whose page it was opened from. */
  place: string;
}

export class CategoriesModel {
  private readonly listeners = new Set<() => void>();
  private readonly decisionListeners = new Set<() => void>();
  private current: CategoriesView;
  private version = 0;

  private library: CategoriesLibrary | null = null;
  private places = new Map<string, Place>();
  /** The photo keys the categories were last worked out for: they are worked out again when these change. */
  private sortedFor: string | null = null;
  private setAside = new Map<string, Set<string>>();
  private batchList: Batch[] = [];
  private groups = new Map<string, Group>();
  private started = false;
  /** The user opened the tab: from then on it follows every change at once, as it always did. */
  private openedByUser = false;
  /** No library scan or analysis runs, or is about to, in the background page ([backgroundIdle]). */
  private idle = false;
  /** A change came while the background page was busy and the tab had not been opened: read once it is idle. */
  private heldBack = false;
  private loadingText: string | null = null;
  private failure: string | null = null;
  private reloadWanted = false;
  private loadingNow = false;
  private batchesLoading = false;
  private batchesWanted = false;

  private readonly openFolds = new Set<string>();
  /** Hard to say's random sample, drawn when its fold opens and kept until it closes. */
  private readonly samples = new Map<string, string[]>();
  private listFocus = 0;
  /** The category pages open in the second row of tabs, in the order they were opened. */
  private pages: Page[] = [];
  /** How many pages were opened, for [PageTabView.opening]. */
  private openings = 0;
  /** The one showing; null: the list. */
  private activeId: string | null = null;
  private viewer: Viewer | null = null;
  private columns = 1;
  private focusPulse = 0;
  private protectedNote: { text: string; settings: boolean } | null = null;
  private notice: Notice | null = null;
  private sequence = 0;

  private readonly size: PhotoSize;
  private readonly thumbs: Thumbnails;
  private readonly large = new Map<string, string | null>();
  private readonly rotations = new ViewRotations();
  private readonly infoById: Map<string, PlaceInfo>;

  constructor(private readonly deps: CategoriesDeps) {
    this.size = new PhotoSize(TILE_SIZES, 1, deps.sizeMemory);
    this.thumbs = new Thumbnails(deps.preview, 'Categories', () => this.publish());
    this.infoById = new Map(deps.places.map((p) => [p.id, p]));
    this.current = this.view();
  }

  /** The category page showing, which the keys and buttons act on; null on the list. */
  private get page(): Page | null {
    return this.pages.find((p) => p.info.id === this.activeId) ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = (): CategoriesView => this.current;

  /** [listener] hears when the tab changed the saved decisions (a trashing, an undo, a restore), so the other tabs follow. */
  onDecisionsChanged(listener: () => void): () => void {
    this.decisionListeners.add(listener);
    return () => this.decisionListeners.delete(listener);
  }

  private decisionsChanged(): void {
    for (const l of this.decisionListeners) l();
  }

  private publish(): void {
    this.version++;
    this.current = this.view();
    this.reportUsageReady();
    for (const l of this.listeners) l();
  }

  private usageActive = false;
  private usageReady: 'usable' | 'empty' | 'blocked' | null = null;
  /** The Clutter tab is shown ([active]) or hidden: while shown, [reportUsageReady] says what it offers, as Duplicates does. */
  setUsageActive(active: boolean): void {
    this.usageActive = active;
    if (!active) this.usageReady = null;
    else this.reportUsageReady();
  }

  /**
   * Once per showing of the tab, and again when it changes: whether it suggests something to clean (a "Probably
   * clutter" category with photos), nothing, or can't sort the photos yet (no finished scan). Nothing while it is
   * still reading or sorting.
   */
  private reportUsageReady(): void {
    const library = this.library;
    if (!this.usageActive || library === null || this.loadingText !== null) return;
    const state = library.blocked ? 'blocked' : this.sortedFor === null ? null : this.listed('clutter').some((g) => g.shown > 0) ? 'usable' : 'empty';
    if (state === null || state === this.usageReady) return;
    this.usageReady = state;
    emitUsage({ name: 'categories_ready', params: { state } });
  }

  private say(text: string, tone: Tone): void {
    this.notice = { text, tone, sequence: ++this.sequence, visibleMs: Math.min(4_000 + 70 * text.length, 15_000) };
  }

  private sayAndPublish(text: string, tone: Tone): void {
    this.say(text, tone);
    this.publish();
  }

  // --- loading ---

  /**
   * The tab was opened: the library is read and its photos sorted into categories, once, whatever runs in the
   * background page; a change held back meanwhile ([libraryChanged]) is read now.
   */
  start(): void {
    this.openedByUser = true;
    this.beginOrCatchUp();
  }

  /**
   * The review tab is open, on whichever tab, and [idle] says whether the background page is free: no library scan or
   * analysis running or about to start. While it is, the categories are worked out without waiting for a click on
   * the tab, so they are ready when it is first opened (the user, 2026-12-07: "they shouldn't wait to have to click on
   * clutter to get started"). Never while it is busy: sorting a large library takes the processor for many seconds,
   * and Chrome runs the extension's pages, the background page with its analysis included, in one process.
   */
  backgroundIdle(idle: boolean): void {
    this.idle = idle;
    if (idle) this.beginOrCatchUp();
  }

  private beginOrCatchUp(): void {
    if (!this.started) {
      this.started = true;
      void this.reload();
    } else if (this.heldBack) {
      this.heldBack = false;
      void this.reload();
    }
  }

  /**
   * The library, the analysis or the decisions changed (a scan, photos analysed, a trashing or restore in another
   * tab): read them again. The categories are worked out again only when the analysed photos changed; an open review
   * page keeps its photos, without those trashed since. Before the tab was ever opened, this waits while the background
   * page is busy ([backgroundIdle]).
   */
  libraryChanged(): void {
    if (!this.started) return;
    if (!this.openedByUser && !this.idle) {
      this.heldBack = true;
      return;
    }
    void this.reload();
  }

  /**
   * The trash queue moved on (photos sent to the trash, restored): only the trashings in "Trashed from here" are read
   * again, one read at a time however often it is called.
   */
  queueChanged(): void {
    if (!this.started) return;
    if (this.batchesLoading) {
      this.batchesWanted = true;
      return;
    }
    this.batchesLoading = true;
    void (async () => {
      try {
        do {
          this.batchesWanted = false;
          this.batchList = await this.deps.batches();
        } while (this.batchesWanted);
        this.publish();
      } catch (error) {
        console.error('Photo Cleaner: the Categories tab could not read its trashings again', error);
      } finally {
        this.batchesLoading = false;
      }
    })();
  }

  private async reload(): Promise<void> {
    if (this.loadingNow) {
      this.reloadWanted = true;
      return;
    }
    this.loadingNow = true;
    try {
      do {
        this.reloadWanted = false;
        await this.loadOnce();
      } while (this.reloadWanted);
    } finally {
      this.loadingNow = false;
    }
  }

  private async loadOnce(): Promise<void> {
    try {
      const [library, choices, batches] = await Promise.all([this.deps.loadLibrary(), this.deps.choices(), this.deps.batches()]);
      this.library = library;
      this.setAside = setAsideByPlace(choices);
      this.batchList = batches;
      if (!library.blocked) {
        // Sorted again when the photos change, or which of them are in Google's screenshot album (a new scan).
        const keys = [...library.photos.values()].map((p) => `${p.mediaKey}${p.googleScreenshot ? ' google' : ''}`).sort().join('\n');
        if (keys !== this.sortedFor) {
          this.loadingText = 'Sorting your photos into categories…';
          this.publish();
          const places = await this.deps.sort([...library.photos.values()], (text) => {
            this.loadingText = text;
            this.publish();
          });
          this.places = new Map(places.map((p) => [p.mediaKey, p]));
          this.sortedFor = keys;
        }
      }
      this.failure = null;
      this.regroup();
      this.refreshPages();
    } catch (error) {
      console.error('Photo Cleaner: the categories could not be worked out', error);
      emitUsage({ name: 'feature_failed', params: { feature: 'categories', reason: 'unknown' } });
      this.failure = `The categories could not be worked out: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      this.loadingText = null;
      this.publish();
    }
  }

  /** Every category's and tag's photos from the places, without those in the trash queue, surest first. */
  private regroup(): void {
    const entries = new Map<string, Entry[]>(this.deps.places.map((p) => [p.id, []]));
    const photos = this.library?.photos;
    for (const place of this.places.values()) {
      const photo = photos?.get(place.mediaKey);
      if (!photo || photo.approved) continue;
      for (const m of [place.category, ...place.tags]) entries.get(m.id)?.push({ mediaKey: place.mediaKey, sureness: m.sureness, closest: m.closest });
    }
    this.groups = new Map();
    for (const info of this.deps.places) {
      const list = entries.get(info.id)!.sort((a, b) => b.sureness - a.sureness || (a.mediaKey < b.mediaKey ? -1 : 1));
      const aside = this.setAside.get(info.id) ?? new Set<string>();
      const shown = list.filter((e) => !aside.has(e.mediaKey));
      this.groups.set(info.id, {
        info,
        entries: list,
        shown: shown.length,
        protectedShown: shown.filter((e) => photos?.get(e.mediaKey)?.status !== 'trashable').length,
        setAside: list.length - shown.length,
      });
    }
  }

  // --- the list page ---

  /**
   * The folds the arrows step through, in order: each section's, "A few more" and, while it is open, its own. Not
   * Recently trashed: a quiet fold, opened with a click (the user, 2026-12-06: it shouldn't look like a category).
   */
  private foldOrder(): string[] {
    return this.sectionFolds().flatMap((s) => s.flatMap((id) => (id.startsWith('few:') && this.openFolds.has(id) ? [id, ...this.fewOf(id)] : [id])));
  }

  /** Every trashing younger than Google's trash days, newest first: what Recently trashed lists. */
  private recentBatches(): Batch[] {
    const nowMs = this.deps.now();
    return this.batchList.filter((b) => nowMs < b.atMs + TRASH_DAYS * DAY_MS).sort((a, b) => b.atMs - a.atMs || b.decisionId - a.decisionId);
  }

  /** Each section's fold ids: categories shown, largest first; the small ones under "A few more"; Hard to say last. */
  private sectionFolds(): string[][] {
    return (['clutter', 'other'] as const).map((section) => {
      const big = this.listed(section).filter((g) => g.shown >= FEW || g.info.kind === 'hard');
      const few = this.listed(section).filter((g) => g.shown < FEW && g.info.kind !== 'hard');
      const ordered = big.filter((g) => g.info.kind !== 'hard').map((g) => g.info.id);
      if (few.length > 0) ordered.push(`few:${section}`);
      if (big.some((g) => g.info.kind === 'hard')) ordered.push(HARD_TO_SAY);
      return ordered;
    });
  }

  /** A section's categories that have photos (or set-aside ones), largest first. One trashed empty leaves: its trashings are in Recently trashed. */
  private listed(section: 'clutter' | 'other'): Group[] {
    const kinds: PlaceKind[] = section === 'clutter' ? ['clutter'] : ['keep', 'neutral', 'hard'];
    return [...this.groups.values()].filter((g) => kinds.includes(g.info.kind) && g.entries.length > 0).sort((a, b) => b.shown - a.shown);
  }

  /** How many photos trashed from [id] can still be restored: in batches not undone and younger than Google's trash days. */
  private trashedRecently(id: string): number {
    const nowMs = this.deps.now();
    return this.batchList.filter((b) => b.place === id && !b.undone && nowMs < b.atMs + TRASH_DAYS * DAY_MS).reduce((sum, b) => sum + b.photos, 0);
  }

  private fewOf(fewId: string): string[] {
    const section = fewId === 'few:clutter' ? 'clutter' : 'other';
    return this.listed(section).filter((g) => g.shown < FEW && g.info.kind !== 'hard').map((g) => g.info.id);
  }

  /** ↑ and ↓: the next fold. */
  listMove(delta: 1 | -1): void {
    const order = this.foldOrder();
    if (order.length === 0) return;
    this.listFocus = Math.min(Math.max(this.listFocus + delta, 0), order.length - 1);
    this.publish();
  }

  /** Enter and →: opens the focused fold. */
  listOpen(): void {
    const id = this.foldOrder()[this.listFocus];
    if (id) this.setFold(id, true);
  }

  /** ←: closes the focused fold, or the "A few more" it is in. */
  listClose(): void {
    const order = this.foldOrder();
    const id = order[this.listFocus];
    if (!id) return;
    if (this.openFolds.has(id)) return this.setFold(id, false);
    const few = order.slice(0, this.listFocus).reverse().find((f) => f.startsWith('few:'));
    if (few && this.fewOf(few).includes(id)) {
      this.listFocus = order.indexOf(few);
      this.setFold(few, false);
    }
  }

  /** A click on a fold's heading opens or closes it, and focuses it. */
  toggleFold(id: string): void {
    const at = this.foldOrder().indexOf(id);
    if (at >= 0) this.listFocus = at;
    this.setFold(id, !this.openFolds.has(id));
  }

  /** A click on a history icon ([RECENTLY_TRASHED] or [trashedFromHereId]) opens or closes its list of trashings. */
  toggleHistory(id: string): void {
    this.setFold(id, !this.openFolds.has(id));
  }

  private setFold(id: string, open: boolean): void {
    if (open) this.openFolds.add(id);
    else {
      this.openFolds.delete(id);
      this.samples.delete(id);
    }
    const at = this.foldOrder().indexOf(id);
    if (at >= 0) this.listFocus = at;
    // Only a category's or tag's fold has previews: not "A few more" nor a fold of trashings.
    if (open && this.groups.has(id)) {
      for (const key of this.previewKeys(id)) this.thumbs.want(key, this.library?.photos.get(key)?.thumbUrl ?? null, this.size.current.previewPx);
    }
    this.publish();
  }

  /**
   * A fold's preview rows, set-aside ones left out: its surest photos, then its least sure. Hard to say's photos are
   * there because nothing fitted them, so how sure it is says nothing: a random sample instead (the user, 2026-12-06).
   */
  private preview(id: string): { label: string; entries: Entry[] }[] {
    const group = this.groups.get(id);
    if (!group) return [];
    const aside = this.setAside.get(id) ?? new Set<string>();
    const shown = group.entries.filter((e) => !aside.has(e.mediaKey));
    const rows = group.info.kind === 'hard'
      ? [{ label: 'A random sample', entries: this.sample(id, shown) }]
      : [
        { label: 'Surest', entries: shown.slice(0, SUREST_SHOWN) },
        { label: 'Least sure, worth a look', entries: shown.slice(SUREST_SHOWN).slice(-LEAST_SURE_SHOWN).reverse() },
      ];
    return rows.filter((r) => r.entries.length > 0);
  }

  /** [SAMPLE_SHOWN] of [shown] at random, the same ones while the fold stays open; those trashed or set aside since drop out. */
  private sample(id: string, shown: Entry[]): Entry[] {
    let keys = this.samples.get(id);
    if (!keys) {
      const pool = shown.map((e) => e.mediaKey);
      for (let i = 0; i < Math.min(SAMPLE_SHOWN, pool.length); i++) {
        const j = i + Math.floor(this.deps.random() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      keys = pool.slice(0, SAMPLE_SHOWN);
      this.samples.set(id, keys);
    }
    const byKey = new Map(shown.map((e) => [e.mediaKey, e]));
    return keys.flatMap((k) => byKey.get(k) ?? []);
  }

  private previewKeys(id: string): string[] {
    return this.preview(id).flatMap((r) => r.entries.map((e) => e.mediaKey));
  }

  // --- a review page ---

  /**
   * Review (or a chip): the category's or tag's photos, every one of them, in a tab of its own in the second row; one
   * already open comes to the front as it was left.
   */
  openReview(id: string): void {
    if (this.pages.some((p) => p.info.id === id)) return this.showPage(id);
    const group = this.groups.get(id);
    if (!group) return;
    const aside = this.setAside.get(id) ?? new Set<string>();
    const page: Page = {
      info: group.info,
      suggests: group.info.kind === 'clutter' || group.info.kind === 'tag',
      base: [],
      order: [],
      showSetAside: false,
      setAsideEarlier: aside.size === 0 ? 0 : group.entries.filter((e) => aside.has(e.mediaKey)).length,
      sort: 'best',
      likeOpen: false,
      sortBeforeLike: 'best',
      likeText: '',
      likeVector: null,
      likeLoading: false,
      likePercent: null,
      likeRun: 0,
      grid: newSelection(),
      marked: new Set(),
      leastSure: new Set(),
      seen: new Set(),
      shown: { first: 0, last: -1 },
      confirming: null,
      trashed: null,
      openedSize: 0,
      setAsideHere: new Map(),
      trashedAny: false,
      question: 'not_asked',
      opening: ++this.openings,
    };
    this.fillPage(page);
    page.openedSize = page.base.length;
    this.pages.push(page);
    this.showPage(id);
  }

  /** A category's tab: that category's page, as it was left. */
  showPage(id: string): void {
    if (!this.pages.some((p) => p.info.id === id)) return;
    this.leaving();
    this.activeId = id;
    this.focusPulse++;
    this.publish();
  }

  /**
   * Esc on a page: cancels the question if one is asked, or else closes the Like box if it is open (the user,
   * 2026-12-05: Esc ends the word sort first, even with the cursor out of the box), or else the trashings behind the
   * history icon. It never leaves the page: the Clutter tab shows the list (the user, 2026-12-07).
   */
  escape(): void {
    const page = this.page;
    if (!page) return;
    if (page.confirming) return this.cancel();
    if (page.likeOpen) return this.closeLike();
    const history = trashedFromHereId(page.info.id);
    if (this.openFolds.has(history)) this.setFold(history, false);
  }

  /** The Clutter tab: the list again, with its counts as they are now; the pages stay open. */
  showList(): void {
    const page = this.page;
    this.leaving();
    this.activeId = null;
    this.regroup();
    const at = page ? this.foldOrder().indexOf(page.info.id) : -1;
    if (at >= 0) this.listFocus = at;
    this.publish();
  }

  /** A tab's ×: the page closes (what it set aside stays set aside), and the list or the tab before it shows. */
  closePage(id: string): void {
    const at = this.pages.findIndex((p) => p.info.id === id);
    if (at < 0) return;
    const [page] = this.pages.splice(at, 1);
    this.emitReviewed(page!);
    if (this.activeId !== id) return this.publish();
    this.activeId = null;
    const before = this.pages[at - 1];
    if (before) return this.showPage(before.info.id);
    this.showList();
  }

  /** What one tab leaves behind when another shows: its question, the viewer, the note, the thumbnails still waiting. */
  private leaving(): void {
    if (this.page?.confirming) this.cancel();
    this.viewer = null;
    this.protectedNote = null;
    this.thumbs.dropWaiting();
  }

  /** The page's photos from its group, as the page opened (or as "Show" set-aside ones asks). */
  private fillPage(page: Page): void {
    const group = this.groups.get(page.info.id)!;
    const aside = this.setAside.get(page.info.id) ?? new Set<string>();
    page.base = page.showSetAside ? [...group.entries] : group.entries.filter((e) => !aside.has(e.mediaKey));
    const trashable = page.base.filter((e) => this.trashable(e.mediaKey));
    page.leastSure = page.suggests ?new Set(trashable.slice(-LEAST_SURE_SHOWN).map((e) => e.mediaKey)) : new Set();
    page.seen = new Set([...page.seen].filter((k) => page.leastSure.has(k)));
    this.applyOrder(page);
  }

  private applyOrder(page: Page): void {
    const photo = (e: Entry) => this.library!.photos.get(e.mediaKey)!;
    const base = page.base.filter((e) => this.library?.photos.has(e.mediaKey));
    if (page.sort === 'best') page.order = base;
    else if (page.sort === 'least') page.order = [...base].reverse();
    else if (page.sort === 'newest') page.order = [...base].sort((a, b) => photo(b).takenAtMs - photo(a).takenAtMs);
    else if (page.sort === 'oldest') page.order = [...base].sort((a, b) => photo(a).takenAtMs - photo(b).takenAtMs);
    else {
      const like = page.likeVector!;
      const score = new Map(base.map((e) => [e.mediaKey, dot(photo(e).vector, like)]));
      page.order = [...base].sort((a, b) => score.get(b.mediaKey)! - score.get(a.mediaKey)!);
    }
    page.grid.focus = Math.min(page.grid.focus, Math.max(0, page.order.length - 1));
    // A Shift range counts places in the order, which has just changed.
    page.grid.rangeStart = null;
    // Other photos now sit where the grid draws: their thumbnails, without waiting for a scroll.
    if (page === this.page) this.wantShown(page);
  }

  private emitReviewed(page: Page): void {
    const size = page.openedSize;
    const bucket = (x: number, edges: [number, string][], last: string) => edges.find(([edge]) => x < edge)?.[1] ?? last;
    const where = new Set(page.setAsideHere.values());
    const event = {
      name: 'category_reviewed',
      params: {
        category: page.info.id,
        verdict: page.info.kind === 'hard' ? 'neutral' : page.info.kind,
        size_bucket: bucket(size, [[20, '1_19'], [100, '20_99'], [1000, '100_999']], '1000_plus'),
        set_aside: bucket(page.setAsideHere.size, [[1, 'none'], [2, '1'], [10, '2_9']], '10_plus'),
        set_aside_place: where.size === 0 ? 'none' : where.size > 1 ? 'mixed' : [...where][0],
        trashed: page.trashedAny ? 'some' : 'none',
        least_sure_question: page.question,
      },
    } as UsageEvent;
    emitUsage(event);
  }

  setSort(sort: Exclude<Sort, 'like'>): void {
    const page = this.page;
    if (!page || page.sort === sort) return;
    page.sort = sort;
    page.grid.focus = 0;
    this.applyOrder(page);
    this.focusPulse++;
    this.publish();
  }

  setLikeText(text: string): void {
    if (!this.page) return;
    this.page.likeText = text;
    this.publish();
  }

  /** The magnifier after the order's buttons: the Like box opens in their place. */
  openLike(): void {
    const page = this.page;
    if (!page || page.likeOpen) return;
    page.likeOpen = true;
    if (page.sort !== 'like') page.sortBeforeLike = page.sort;
    this.publish();
  }

  /** The Like box's × (or Esc in it): it closes, emptied, and the order is what it was before. */
  closeLike(): void {
    const page = this.page;
    if (!page || !page.likeOpen) return;
    page.likeOpen = false;
    page.likeText = '';
    page.likeVector = null;
    page.likeRun++;
    page.likeLoading = false;
    page.likePercent = null;
    if (page.sort === 'like') {
      page.sort = page.sortBeforeLike;
      page.grid.focus = 0;
      this.applyOrder(page);
      this.focusPulse++;
    }
    this.publish();
  }

  /** The Like box: the photos most like the description first. A sort, not a filter: nothing is hidden. */
  sortLike(): void {
    const page = this.page;
    if (!page || page.likeLoading) return;
    const text = page.likeText.trim();
    if (text === '') return this.closeLike();
    if (!page.likeOpen) {
      page.likeOpen = true;
      if (page.sort !== 'like') page.sortBeforeLike = page.sort;
    }
    page.likeLoading = true;
    const run = ++page.likeRun;
    this.publish();
    void this.deps.embedQuery(text, (fraction) => {
      if (page.likeRun !== run) return;
      page.likePercent = fraction < 1 ? Math.floor(fraction * 100) : null;
      this.publish();
    }).then(
      (vector) => {
        if (page.likeRun !== run) return;
        page.likeVector = vector;
        page.sort = 'like';
        page.grid.focus = 0;
        this.applyOrder(page);
        this.focusPulse++;
      },
      (error: unknown) => {
        if (page.likeRun !== run) return;
        console.error('Photo Cleaner: the Like box could not describe its text', error);
        this.say('Sorting by description failed: the AI model could not be loaded.', 'negative');
      },
    ).finally(() => {
      if (page.likeRun !== run) return;
      page.likeLoading = false;
      page.likePercent = null;
      this.publish();
    });
  }

  /** "Show" next to the photos set aside before: they join the page, dimmed, so they can be put back. */
  showSetAside(): void {
    const page = this.page;
    if (!page || page.showSetAside) return;
    page.showSetAside = true;
    this.fillPage(page);
    this.publish();
  }

  /** The grid's photos per row, so ↑ and ↓ move by a whole row. */
  columnsMeasured = (columns: number): void => {
    this.columns = Math.max(1, columns);
  };

  /** The grid draws photos [first] to [last]: their thumbnails are fetched, and the least sure among them count as seen. */
  rangeShown = (first: number, last: number): void => {
    const page = this.page;
    if (!page) return;
    page.shown = { first, last };
    this.wantShown(page);
  };

  /** The thumbnails of the photos in [page]'s shown places, in its order as it is now. */
  private wantShown(page: Page): void {
    const { first, last } = page.shown;
    this.thumbs.dropWaiting();
    let seenMore = false;
    for (let i = Math.max(0, first); i <= last && i < page.order.length; i++) {
      const key = page.order[i]!.mediaKey;
      this.thumbs.want(key, this.library?.photos.get(key)?.thumbUrl ?? null, this.size.current.previewPx);
      if (page.leastSure.has(key) && !page.seen.has(key)) {
        page.seen.add(key);
        seenMore = true;
      }
    }
    if (seenMore && page.confirming?.kind === 'trash') {
      page.confirming = this.confirmView(page, 'trash');
      this.publish();
    }
  }

  private trashable(key: string): boolean {
    const photo = this.library?.photos.get(key);
    return photo !== undefined && photo.status === 'trashable' && !photo.approved;
  }

  private isSetAside(place: string, key: string): boolean {
    return this.setAside.get(place)?.has(key) ?? false;
  }

  /** Whether D trashes [key] when it is selected: it can be trashed, and the user didn’t say it doesn’t belong here. */
  private trashableHere(page: Page, key: string): boolean {
    return this.trashable(key) && !this.isSetAside(page.info.id, key);
  }

  private orderKeys(page: Page): string[] {
    return page.order.map((e) => e.mediaKey);
  }

  /** The selected photos, in the page's order. */
  private selectedKeys(page: Page): string[] {
    return page.order.filter((e) => page.grid.selected.has(e.mediaKey)).map((e) => e.mediaKey);
  }

  /** The photos D would trash: the marked ones that can still be trashed from here, in the page's order. */
  private keysToTrash(page: Page): string[] {
    return page.order.filter((e) => page.marked.has(e.mediaKey) && this.trashableHere(page, e.mediaKey)).map((e) => e.mediaKey);
  }

  /**
   * Space: marks the selected photos for the trash, or unmarks them when they all are already, as Space toggles the
   * trash in Duplicates (the user, 2026-12-07). Those that can't be trashed from here are left as they are.
   */
  markSelected(): void {
    const page = this.page;
    if (!page || !this.hasPhotos(page)) return;
    const selected = this.selectedKeys(page);
    if (selected.length === 0) return this.sayAndPublish('Select photos first, then press Space to mark them for the trash.', 'caution');
    const markable = selected.filter((key) => this.trashableHere(page, key));
    if (markable.length === 0) return this.sayAndPublish('None of the selected photos can be trashed: they are protected, or you said they don’t belong here.', 'caution');
    const unmark = markable.every((key) => page.marked.has(key));
    for (const key of markable) {
      if (unmark) page.marked.delete(key);
      else page.marked.add(key);
    }
    page.confirming = null;
    this.publish();
  }

  /**
   * A click on a photo, as in Search: it selects just this photo; Ctrl/Cmd-click adds or removes it, Shift-click
   * selects the range from the photo last clicked. A protected photo clicked into the selection says why it is protected.
   */
  tileClicked(index: number, shift = false, additive = false): void {
    const page = this.page;
    const key = page?.order[index]?.mediaKey;
    if (!page || key === undefined) return;
    if (clickAt(page.grid, this.orderKeys(page), index, shift, additive)) this.focusPulse++;
    page.confirming = null;
    if (!shift && page.grid.selected.has(key) && !this.trashable(key)) this.explainProtected(key);
    else this.protectedNote = null;
    this.publish();
  }

  /** A click on blank page space clears the selection. */
  clearSelection(): void {
    const page = this.page;
    if (!page || (page.grid.selected.size === 0 && page.confirming === null)) return;
    clearSelection(page.grid);
    page.confirming = null;
    this.publish();
  }

  private explainProtected(key: string): void {
    const photo = this.library?.photos.get(key);
    if (photo?.status === 'protected' && photo.protectedBy.length > 0) {
      const reason = REASON_WORDS[photo.protectedBy[0]!];
      this.protectedNote = { text: `This photo is protected because ${reason.why}. To trash it, turn off ${reason.setting} in Settings.`, settings: true };
    } else if (photo?.approved) {
      this.protectedNote = { text: 'This photo is in the trash queue already.', settings: false };
    } else {
      this.protectedNote = { text: 'Photo Cleaner can’t tell whether this photo is protected (the library scan doesn’t say), so it is never trashed. Checking for new photos on the Scan tab may settle it.', settings: false };
    }
  }

  /**
   * H: the selected photos don’t belong here (protected ones too), or, when every one of them is marked so already,
   * they belong again. One photo at once, several only after confirmation, as Search's Hide.
   */
  setAsideSelected(): void {
    const page = this.page;
    if (!page || !this.hasPhotos(page)) return;
    const keys = this.selectedKeys(page);
    if (keys.length === 0) return this.sayAndPublish('Select the photos that don’t belong here first.', 'caution');
    const notYet = keys.filter((key) => !this.isSetAside(page.info.id, key));
    if (notYet.length === 0 || notYet.length === 1) {
      page.confirming = null;
      return notYet.length === 0 ? this.markSetAside(page.info.id, keys, 'putBack') : this.markSetAside(page.info.id, notYet, 'setAside');
    }
    this.viewer = null;
    page.confirming = this.confirmView(page, 'setAside');
    this.publish();
  }

  private hasPhotos(page: Page): boolean {
    if (page.order.length > 0) return true;
    this.sayAndPublish('No photos here.', 'caution');
    return false;
  }

  /**
   * Where [key] sits in [place]'s Best order: its surest tenth, its least sure tenth, or between. Null when it has
   * left the category since (queued for the trash in another tab while the viewer showed it).
   */
  private bestPlace(place: string, key: string): 'top' | 'middle' | 'least_sure' | null {
    const entries = this.groups.get(place)?.entries ?? [];
    const at = entries.findIndex((e) => e.mediaKey === key);
    if (at < 0) return null;
    return at < entries.length * 0.1 ? 'top' : at >= entries.length * 0.9 ? 'least_sure' : 'middle';
  }

  /** Sets [key] aside in [place], or puts it back (H in the viewer). */
  private flipSetAside(place: string, key: string): void {
    this.markSetAside(place, [key], this.isSetAside(place, key) ? 'putBack' : 'setAside');
  }

  /**
   * Sets [keys] aside in [place] or puts them back: remembered (the choices store, one save), and shown at once. Photos
   * set aside leave the selection, as photos hidden from Search's results do; they stay on screen with their label.
   */
  private markSetAside(place: string, keys: string[], kind: 'setAside' | 'putBack'): void {
    const aside = this.setAside.get(place) ?? new Set<string>();
    this.setAside.set(place, aside);
    for (const key of keys) {
      if (kind === 'setAside') aside.add(key);
      else aside.delete(key);
    }
    // Its page, if open.
    const page = this.pages.find((p) => p.info.id === place);
    if (page) {
      for (const key of keys) {
        if (kind === 'setAside') {
          const at = this.bestPlace(place, key);
          if (at) page.setAsideHere.set(key, at);
          page.grid.selected.delete(key);
          page.marked.delete(key);
        } else page.setAsideHere.delete(key);
      }
      if (page.confirming) page.confirming = this.confirmView(page, page.confirming.kind);
    }
    if (keys.length > 1) this.say(kind === 'setAside' ? `${count(keys.length, 'photo', 'photos')} won’t be offered here again. Nothing was trashed.` : `${count(keys.length, 'photo is', 'photos are')} back.`, 'neutral');
    this.publish();
    const atMs = this.deps.now();
    const choices: NewChoice[] = keys.map((mediaKey) => ({ mediaKey, kind, atMs, context: { place, list: this.deps.listVersion, where: 'review' } }));
    this.deps.recordChoices(choices).catch((error: unknown) => {
      console.error('Photo Cleaner: a choice could not be saved', error);
      for (const key of keys) {
        if (kind === 'setAside') aside.delete(key);
        else aside.add(key);
      }
      this.sayAndPublish('That could not be saved, so nothing changed. Try again.', 'negative');
    });
  }

  /** A: every photo that can be trashed from here, or none when all of them are selected already. */
  selectAll(): void {
    const page = this.page;
    if (!page || !this.hasPhotos(page)) return;
    selectAllOf(page.grid, this.orderKeys(page).filter((key) => this.trashableHere(page, key)));
    page.confirming = null;
    this.protectedNote = null;
    this.publish();
  }

  /** Arrows: the selection moves as in Search (shared/gridSelection.ts); Shift extends a range. */
  focusMove(dx: number, dy: number, held = false, extend = false): void {
    const page = this.page;
    if (!page || !this.hasPhotos(page)) return;
    const moved = moveBy(page.grid, this.orderKeys(page), this.columns, dx, dy, held, extend);
    if (moved === 'held') return;
    if (moved === 'changed') page.confirming = null;
    this.focusPulse++;
    this.publish();
  }

  /** Home and End: the first or the last photo (the least sure, in the Best order) is selected. */
  focusEdge(edge: 'first' | 'last'): void {
    const page = this.page;
    if (!page || !this.hasPhotos(page)) return;
    selectOnly(page.grid, this.orderKeys(page), edge === 'first' ? 0 : page.order.length - 1);
    page.confirming = null;
    this.focusPulse++;
    this.publish();
  }

  // --- trashing ---

  /** D: asks to confirm trashing the selected photos that can be trashed from here. */
  approve(): void {
    const page = this.page;
    if (!page) return;
    if (this.keysToTrash(page).length === 0) return this.sayAndPublish('Mark photos for the trash first: select them and press Space.', 'caution');
    if (this.library?.scanOutOfDate) {
      emitUsage({ name: 'feature_blocked', params: { feature: 'categories', reason: 'stale_scan' } });
      return this.sayAndPublish(SCAN_OUT_OF_DATE_SWEEP, 'caution');
    }
    if (page.confirming?.kind === 'trash') return this.sayAndPublish('Press Enter to trash them, or Esc to cancel.', 'caution');
    page.confirming = this.confirmView(page, 'trash');
    this.viewer = null;
    emitUsage({ name: 'trash_confirmation', params: { action: 'shown' } });
    this.publish();
  }

  private confirmView(page: Page, kind: ConfirmView['kind']): ConfirmView {
    if (kind === 'setAside') {
      const keys = this.selectedKeys(page).filter((key) => !this.isSetAside(page.info.id, key));
      return {
        kind,
        title: `${DOESNT_BELONG}?`,
        lines: [`Say ${count(keys.length, 'photo doesn’t', 'photos don’t')} belong in ${page.info.label}? They won’t be offered here again; “Show” at the top of the page brings them back. Nothing is trashed.`],
        leastSureUnseen: false,
        buttonText: DOESNT_BELONG,
      };
    }
    const keys = this.keysToTrash(page);
    const unseen = page.suggests && [...page.leastSure].some((k) => keys.includes(k) && !page.seen.has(k));
    const lines = [`Trash ${count(keys.length, 'photo', 'photos')} from ${page.info.label}? They stay in Google Photos’ trash for ${TRASH_DAYS} days, and you can restore them from here.`];
    // Marked, then protected since (in Settings, or in Google Photos): never trashed.
    const staying = page.order.filter((e) => page.marked.has(e.mediaKey)).length - keys.length;
    if (staying > 0) lines.push(`${count(staying, 'marked photo stays', 'marked photos stay')}: ${staying === 1 ? 'it is' : 'they are'} protected now.`);
    if (unseen) lines.push('You haven’t looked at the least sure ones yet.');
    if (page.info.kind === 'keep') lines.push('Most people keep photos like these: check them before you trash them.');
    if (page.info.kind === 'neutral' || page.info.kind === 'hard') lines.push('These aren’t suggestions: most people don’t trash photos like these.');
    for (const reason of ['IN_ALBUM', 'FAVOURITE', 'ARCHIVED'] as const) {
      const with_ = keys.filter((k) => this.library!.photos.get(k)!.unprotected.includes(reason)).length;
      if (with_ > 0) lines.push(`Includes ${count(with_, REASON_WORDS[reason].photo, REASON_WORDS[reason].photos)} (${REASON_WORDS[reason].setting} is off).`);
    }
    return { kind, title: 'Move to the trash?', lines, leastSureUnseen: unseen, buttonText: unseen ? 'Trash anyway' : 'Trash' };
  }

  /** Enter: confirms while asking; otherwise views the photo last selected large. */
  enter(): void {
    const page = this.page;
    if (!page) return;
    if (page.confirming?.kind === 'setAside') {
      page.confirming = null;
      return this.markSetAside(page.info.id, this.selectedKeys(page).filter((key) => !this.isSetAside(page.info.id, key)), 'setAside');
    }
    if (page.confirming) return void this.confirm(page);
    if (!this.hasPhotos(page)) return;
    this.openViewer(page.grid.focus);
  }

  /** Esc while asking: nothing is trashed or set aside. */
  cancel(): void {
    const page = this.page;
    if (!page?.confirming) return;
    const kind = page.confirming.kind;
    if (page.confirming.leastSureUnseen) page.question = 'cancelled';
    page.confirming = null;
    if (kind === 'trash') emitUsage({ name: 'trash_confirmation', params: { action: 'cancelled' } });
    this.publish();
  }

  /** [Show them]: the least sure photos, at the end of the Best order. */
  showLeastSure(): void {
    const page = this.page;
    if (!page) return;
    page.question = 'show_them';
    page.confirming = null;
    if (page.sort !== 'best') {
      page.sort = 'best';
      this.applyOrder(page);
    }
    page.grid.focus = Math.max(0, page.order.length - 1);
    this.focusPulse++;
    this.publish();
  }

  private async confirm(page: Page): Promise<void> {
    const keys = this.keysToTrash(page);
    if (page.confirming?.leastSureUnseen) page.question = 'trash_anyway';
    page.confirming = null;
    this.publish();
    let result: CategoryTrashResult;
    try {
      result = await this.deps.trash(page.info, keys);
    } catch (error) {
      return this.sayAndPublish(error instanceof Error ? error.message : 'Trashing failed.', 'negative');
    }
    const { queued, leftOut } = result;
    if (queued.length === 0) emitUsage({ name: 'feature_blocked', params: { feature: 'categories', reason: 'protection' } });
    for (const key of queued) {
      const photo = this.library?.photos.get(key);
      if (photo) photo.approved = true;
    }
    if (queued.length > 0) {
      page.trashedAny = true;
      this.decisionsChanged();
    }
    const gone = new Set(queued);
    const focusKey = page.order.slice(page.grid.focus).find((e) => !gone.has(e.mediaKey))?.mediaKey;
    page.base = page.base.filter((e) => !gone.has(e.mediaKey));
    this.applyOrder(page);
    page.grid.focus = Math.max(0, focusKey ? page.order.findIndex((e) => e.mediaKey === focusKey) : page.order.length - 1);
    // As after Search's sweep: nothing is selected or marked afterwards; those left out are no longer trashable.
    clearSelection(page.grid);
    for (const key of keys) page.marked.delete(key);
    page.trashed = { decisionId: result.decisionId, text: trashedText(page.info.label, queued.length, leftOut.length), undone: false };
    this.focusPulse++;
    // Left out: changed since the page opened (protected now, or queued elsewhere); read again.
    if (leftOut.length > 0 || queued.length > 0) void this.reload();
    this.publish();
  }

  /** Undo, after trashing: cancels what wasn't sent, restores what was. */
  undoTrash(): void {
    const page = this.page;
    const id = page?.trashed?.decisionId;
    if (!page?.trashed || id === null || id === undefined || page.trashed.undone) return;
    const trashed = page.trashed;
    void this.undoBatch(id).then((undone) => {
      if (!undone) return;
      trashed.undone = true;
      trashed.text = 'Undone: the photos are back here, and any already in Google Photos’ trash are being restored.';
      this.publish();
    });
  }

  /** Restore, in a fold's "Trashed from here": the whole batch comes back. */
  restore(decisionId: number): void {
    void this.undoBatch(decisionId).then((undone) => {
      if (undone) this.sayAndPublish('Restored: the photos are back in their categories, and any already in Google Photos’ trash are being restored.', 'positive');
    });
  }

  private async undoBatch(decisionId: number): Promise<boolean> {
    try {
      const undone = await this.deps.undoBatch(decisionId);
      if (!undone) {
        this.sayAndPublish('That trashing was undone already.', 'caution');
        return false;
      }
      this.decisionsChanged();
      void this.reload();
      return true;
    } catch (error) {
      console.error('Photo Cleaner: undoing a trashing failed', error);
      this.sayAndPublish(ACTION_FAILED, 'negative');
      return false;
    }
  }

  /**
   * After a reload, every open page shows its photos as they are now: those queued for the trash since (from any page
   * or tab) leave, and those whose trashing was undone or restored come back (the user, 2026-12-06: before, an undone
   * trashing never came back to its page). Photos set aside while the page is open stay on it, dimmed; those set aside
   * before it opened stay hidden unless "Show" asked for them.
   */
  private refreshPages(): void {
    for (const page of this.pages) {
      const focusKey = page.order[page.grid.focus]?.mediaKey;
      const aside = this.setAside.get(page.info.id) ?? new Set<string>();
      page.base = this.groups.get(page.info.id)!.entries.filter((e) => page.showSetAside || !aside.has(e.mediaKey) || page.setAsideHere.has(e.mediaKey));
      this.applyOrder(page);
      const at = focusKey ? page.order.findIndex((e) => e.mediaKey === focusKey) : -1;
      if (at >= 0) page.grid.focus = at;
      if (page.trashed && !page.trashed.undone && page.trashed.decisionId !== null) {
        const batch = this.batchList.find((b) => b.decisionId === page.trashed!.decisionId);
        if (batch?.undone) page.trashed.undone = true;
      }
    }
  }

  // --- size, the viewer and thumbnails ---

  /** − and +: the photos one size smaller or larger. */
  resize(delta: 1 | -1): void {
    if (!this.size.change(delta)) return this.sayAndPublish(delta > 0 ? 'The photos are at their largest.' : 'The photos are at their smallest.', 'caution');
    this.focusPulse++;
    this.publish();
  }

  openViewer(index: number): void {
    const page = this.page;
    if (!page || index < 0 || index >= page.order.length) return;
    page.grid.focus = index;
    this.viewer = { keys: page.order.map((e) => e.mediaKey), index, place: page.info.id };
    this.loadLarge();
    this.publish();
  }

  viewerStep(delta: number): void {
    if (!this.viewer) return;
    this.viewer.index = Math.min(Math.max(this.viewer.index + delta, 0), this.viewer.keys.length - 1);
    this.loadLarge();
    this.publish();
  }

  viewerClose(): void {
    const viewer = this.viewer;
    if (!viewer) return;
    if (this.page) {
      const at = this.page.order.findIndex((e) => e.mediaKey === viewer.keys[viewer.index]);
      if (at >= 0) this.page.grid.focus = at;
      this.page.grid.rangeStart = null;
      this.focusPulse++;
    }
    this.viewer = null;
    this.publish();
  }

  /** Space in the viewer: the photo shown is marked for the trash or unmarked, as Space does on the page. */
  viewerToggle(): void {
    const viewer = this.viewer;
    const page = this.page;
    if (!viewer || !page) return;
    const key = viewer.keys[viewer.index]!;
    if (!this.trashableHere(page, key)) return this.sayAndPublish('This photo can’t be trashed: it is protected, or you said it doesn’t belong here.', 'caution');
    if (page.marked.has(key)) page.marked.delete(key);
    else page.marked.add(key);
    page.confirming = null;
    this.publish();
  }

  /** H in the viewer: sets the photo aside, or puts it back. */
  viewerSetAside(): void {
    const viewer = this.viewer;
    if (!viewer) return;
    this.flipSetAside(viewer.place, viewer.keys[viewer.index]!);
  }

  viewerRotate(delta: 1 | -1): void {
    const viewer = this.viewer;
    if (!viewer) return;
    this.rotations.turn(viewer.keys[viewer.index]!, delta);
    this.publish();
  }

  private loadLarge(): void {
    const viewer = this.viewer!;
    for (const offset of [0, 1, -1, 2]) {
      const key = viewer.keys[viewer.index + offset];
      const photo = key === undefined ? undefined : this.library?.photos.get(key);
      if (!photo?.thumbUrl || this.large.has(photo.mediaKey)) continue;
      this.large.set(photo.mediaKey, null);
      void this.deps.preview(photo.thumbUrl, VIEWER_PX).then(
        (url) => this.large.set(photo.mediaKey, url),
        (error: unknown) => {
          previewProblem('Categories viewer', error);
          this.large.set(photo.mediaKey, 'failed');
        },
      ).finally(() => this.publish());
    }
  }

  /** The "Open Settings" note after a protected photo was clicked goes away. */
  dismissProtectedNote(): void {
    if (!this.protectedNote) return;
    this.protectedNote = null;
    this.publish();
  }

  // --- what the screen shows ---

  /** The review page's photo at [index], drawn only while it is near the screen. */
  tileAt(index: number): ReviewTile {
    const page = this.page!;
    const entry = page.order[index]!;
    const key = entry.mediaKey;
    const photo = this.library!.photos.get(key)!;
    const place = this.places.get(key);
    const setAside = this.isSetAside(page.info.id, key);
    const onTag = page.info.kind === 'tag';
    const selected = page.grid.selected.has(key);
    const trash = page.marked.has(key) && this.trashableHere(page, key);
    return {
      mediaKey: key,
      imageUrl: this.thumbs.url(key),
      error: this.thumbs.error(key),
      selected,
      trash,
      setAside,
      note: setAside ? DOESNT_BELONG : trash ? 'Trash' : null,
      status: photo.approved ? 'unknown' : photo.status,
      caption: onTag && place ? `${photoDay(photo.takenAtMs)} · ${this.infoById.get(place.category.id)?.label ?? ''}` : photoDay(photo.takenAtMs),
      badges: onTag || !place ? [] : place.tags.map((t) => this.infoById.get(t.id)?.label ?? t.id),
      title: this.tileTitle(photo, setAside),
      link: `https://photos.google.com/photo/${key}`,
    };
  }

  private tileTitle(photo: CategoriesPhoto, setAside: boolean): string {
    if (photo.status === 'protected') return protectedTitle(photo);
    if (photo.status === 'unknown' || photo.approved) return 'Never trashed: its status is unknown';
    if (setAside) return 'Doesn’t belong: it won’t be offered here again (“Show” at the top of the page brings it back). Select it and press H to bring it back now';
    return SELECT_HELP;
  }

  private previewTile(id: string, e: Entry): PreviewTile {
    const photo = this.library!.photos.get(e.mediaKey)!;
    const setAside = this.isSetAside(id, e.mediaKey);
    return {
      mediaKey: e.mediaKey,
      imageUrl: this.thumbs.url(e.mediaKey),
      error: this.thumbs.error(e.mediaKey),
      setAside,
      note: setAside ? DOESNT_BELONG : null,
      status: photo.status,
      title: photo.status === 'protected' ? protectedTitle(photo) : `${photoDay(photo.takenAtMs)} · closest match: “${e.closest}”`,
    };
  }

  private foldView(id: string, focusedId: string | undefined): FoldView {
    const open = this.openFolds.has(id);
    if (id.startsWith('few:')) {
      const folds = this.fewOf(id).map((f) => this.foldView(f, focusedId));
      const photos = folds.reduce((sum, f) => sum + this.groups.get(f.id)!.shown, 0);
      return {
        id, name: 'A few more', about: `Categories with fewer than ${FEW} photos.`, countText: `${count(folds.length, 'category', 'categories')} · ${count(photos, 'photo', 'photos')}`,
        open, focused: id === focusedId, canReview: false, previews: [], folds: open ? folds : [],
      };
    }
    const group = this.groups.get(id)!;
    const parts = [count(group.shown, 'photo', 'photos')];
    if (group.protectedShown > 0) parts.push(`${n(group.protectedShown)} protected`);
    if (group.setAside > 0) parts.push(dontBelong(group.setAside));
    const trashed = this.trashedRecently(id);
    if (trashed > 0) parts.push(`${n(trashed)} in the trash`);
    const previews = open ? this.preview(id) : [];
    return {
      id,
      name: group.info.label,
      about: group.info.about,
      countText: parts.join(' · '),
      open,
      focused: id === focusedId,
      canReview: true,
      previews: previews.map((r) => ({ label: r.label, tiles: r.entries.map((e) => this.previewTile(id, e)) })),
      folds: [],
    };
  }

  /** A category's or tag's own trashings, on its page; null while nothing was trashed from it. */
  private trashedFromHere(placeId: string): HistoryView | null {
    const batches = this.batchList.filter((b) => b.place === placeId);
    return this.history(trashedFromHereId(placeId), 'Trashed from here', null, batches, () => '');
  }

  private recentlyTrashedView(): HistoryView | null {
    const about = 'What you trashed here, while Google Photos keeps it in its trash. Restore brings back a whole trashing.';
    return this.history(RECENTLY_TRASHED, 'Recently trashed', about, this.recentBatches(), (b) => `${b.label} · `);
  }

  /** The trashings behind a history icon, closed until clicked: how many can still be restored, and each trashing's line when open. */
  private history(id: string, title: string, about: string | null, batches: Batch[], prefix: (b: Batch) => string): HistoryView | null {
    if (batches.length === 0) return null;
    const nowMs = this.deps.now();
    const restorable = batches.filter((b) => !b.undone && nowMs < b.atMs + TRASH_DAYS * DAY_MS);
    const photos = restorable.reduce((sum, b) => sum + b.photos, 0);
    const open = this.openFolds.has(id);
    const countText = restorable.length > 0 ? `${count(restorable.length, 'trashing', 'trashings')} · ${count(photos, 'photo', 'photos')} can be restored` : 'Nothing left to restore';
    return {
      id,
      title,
      countText,
      badge: restorable.length > 0 ? n(restorable.length) : null,
      tooltip: `${title}: ${countText}`,
      about,
      open,
      batches: open ? batches.map((b) => this.batchView(b, nowMs, prefix(b))) : [],
    };
  }

  /** A trashing's line: [prefix] (its category's name, in Recently trashed), how many and when, and whether it can be restored. */
  private batchView(b: Batch, nowMs: number, prefix: string): BatchView {
    const until = b.atMs + TRASH_DAYS * DAY_MS;
    const head = `${prefix}${count(b.photos, 'photo', 'photos')} · ${shortDay(b.atMs)}`;
    if (b.undone) {
      // Those never sent count as back too: "13 restored" of 26 read as half lost (the user, 2026-12-06).
      const back = b.restored + b.cancelled;
      const state = b.restoring > 0 ? `restoring, ${n(back)} of ${n(b.photos)} back in Google Photos so far`
        : back >= b.photos ? 'all back in Google Photos' : `${n(back)} of ${n(b.photos)} back in Google Photos`;
      return { decisionId: b.decisionId, text: `${head} · undone: ${state}`, canRestore: false };
    }
    const canRestore = nowMs < until;
    return { decisionId: b.decisionId, text: canRestore ? `${head} · restore until ${shortDay(until)}` : `${head} · Google Photos has emptied its trash`, canRestore };
  }

  view(): CategoriesView {
    const library = this.library;
    const ready = library !== null && !library.blocked && this.sortedFor !== null;
    const order = ready ? this.foldOrder() : [];
    const focusedId = order[Math.min(this.listFocus, order.length - 1)];
    const [clutterFolds, otherFolds] = ready ? this.sectionFolds() : [[], []];
    const sections: SectionView[] = [];
    if (clutterFolds!.length > 0) {
      sections.push({
        key: 'clutter',
        title: 'Probably clutter',
        intro: 'Photos like these are rarely worth keeping. Trashing them tidies your library and can free up storage. Best matches first: open Review, scroll down to the end and check the least sure ones before you trash.',
        folds: clutterFolds!.map((id) => this.foldView(id, focusedId)),
      });
    }
    if (otherFolds!.length > 0) {
      sections.push({
        key: 'other',
        title: 'You also have a lot of these',
        intro: 'Not suggestions, just what’s in your library. Trash from them only if you want to.',
        folds: otherFolds!.map((id) => this.foldView(id, focusedId)),
      });
    }
    const chips = ready ? [...this.groups.values()].filter((g) => g.info.kind === 'tag' && g.shown > 0).map((g) => ({ id: g.info.id, text: `${g.info.label} · ${n(g.shown)}` })) : [];
    const analysed = library?.photos.size ?? 0;
    return {
      workingText: this.loadingText ?? (!this.started || (library === null && this.failure === null) ? 'Reading your library…' : null),
      failureText: this.failure,
      blockedText: library?.blocked ? BLOCKED_TEXT[library.blocked] : null,
      coverageText: ready && analysed < library!.photosInLibrary
        ? `Sorted ${n(analysed)} of ${n(library!.photosInLibrary)} photos. The rest aren’t analysed yet: Check for new photos on the Scan tab analyses them, and categories grow as they are.`
        : null,
      recentlyTrashed: ready ? this.recentlyTrashedView() : null,
      sections,
      chips,
      chipsText: chips.length > 0 ? 'Tagged across all categories:' : null,
      emptyText: ready && sections.length === 0 && chips.length === 0 ? 'No photo has been analysed yet. Check for new photos on the Scan tab analyses them; then your photos are sorted into categories here.' : null,
      pageTabs: this.pages.map((p) => ({ id: p.info.id, text: p.info.label, selected: p.info.id === this.activeId, opening: p.opening })),
      shownOpening: this.page?.opening ?? 0,
      page: this.pageView(),
      tilePx: this.size.current.tilePx,
      canShrink: this.size.canShrink,
      canGrow: this.size.canGrow,
      protectedNote: this.protectedNote,
      notice: this.notice,
      viewer: this.viewerView(),
      version: this.version,
    };
  }

  private pageView(): ReviewPageView | null {
    const page = this.page;
    if (!page) return null;
    const protectedCount = page.order.filter((e) => this.library!.photos.get(e.mediaKey)!.status !== 'trashable').length;
    const asideNow = page.order.filter((e) => this.isSetAside(page.info.id, e.mediaKey)).length;
    const bar = [count(page.order.length, 'photo', 'photos')];
    if (protectedCount > 0) bar.push(`${n(protectedCount)} protected`);
    if (asideNow > 0) bar.push(dontBelong(asideNow));
    const kind = page.info.kind;
    return {
      id: page.info.id,
      title: page.info.label,
      about: page.info.about,
      kindNote: kind === 'keep' ? 'Most people keep photos like these.'
        : kind === 'neutral' || kind === 'hard' ? 'Not suggestions, just what’s in your library.'
          : null,
      barText: bar.join(' · '),
      trashButtonText: `Trash marked (${n(this.keysToTrash(page).length)})`,
      markState: page.grid.selected.size === 0 ? null : markStateOf(this.selectedKeys(page).filter((key) => this.trashableHere(page, key)), page.marked),
      sort: page.sort,
      likeOpen: page.likeOpen,
      likeText: page.likeText,
      likeStatus: page.likeLoading
        ? page.likePercent !== null ? `Downloading the AI model (once): ${page.likePercent}%` : 'Getting the AI model ready (about 10–20 s the first time)…'
        : page.sort === 'like' ? `Most like “${page.likeText.trim()}” first; nothing is hidden.` : null,
      likeBusy: page.likeLoading,
      count: page.order.length,
      focusIndex: page.grid.focus,
      focusPulse: this.focusPulse,
      setAsideText: page.setAsideEarlier > 0 && !page.showSetAside ? `Hidden: ${count(page.setAsideEarlier, 'photo', 'photos')} you said ${page.setAsideEarlier === 1 ? 'doesn’t' : 'don’t'} belong here.` : null,
      showingSetAside: page.showSetAside,
      confirm: page.confirming,
      trashed: page.trashed ? { text: page.trashed.text, canUndo: !page.trashed.undone && page.trashed.decisionId !== null } : null,
      history: this.trashedFromHere(page.info.id),
    };
  }

  private viewerView(): ViewerView | null {
    const viewer = this.viewer;
    if (!viewer) return null;
    const key = viewer.keys[viewer.index]!;
    const photo = this.library?.photos.get(key);
    if (!photo) return null;
    const large = this.large.get(key);
    const failed = large === 'failed';
    const place = this.places.get(key);
    const membership = place ? [place.category, ...place.tags].find((m) => m.id === viewer.place) : undefined;
    const setAside = this.isSetAside(viewer.place, key);
    const page = this.page;
    const marked = page !== null && page.marked.has(key) && this.trashableHere(page, key);
    const selectionText = photo.status !== 'trashable' || photo.approved ? this.tileTitle(photo, false)
      : setAside ? 'Doesn’t belong: not offered here'
        : marked ? 'Marked for the trash' : 'Not marked for the trash';
    return {
      mediaKey: key,
      imageUrl: (large && !failed ? large : null) ?? this.thumbs.url(key),
      loading: large === null || large === undefined,
      statusText: failed ? 'The large preview could not be loaded; showing the thumbnail.' : large ? null : 'Loading the large preview…',
      detailText: membership ? `Closest match: “${membership.closest}”` : null,
      infoText: `${viewer.index + 1} of ${n(viewer.keys.length)} · ${photoDay(photo.takenAtMs)}`,
      selectionText,
      toggleText: 'Toggle trash',
      tone: marked ? 'negative' : 'neutral',
      link: `https://photos.google.com/photo/${key}`,
      ...this.rotations.of(key),
    };
  }
}

/** What a trashing did, in words. */
function trashedText(label: string, queued: number, leftOut: number): string {
  const why = leftOut === 1 ? 'it is protected now, gone from the library or already in the trash queue' : 'they are protected now, gone from the library or already in the trash queue';
  if (queued === 0) return `Nothing was moved to the trash: ${count(leftOut, 'photo', 'photos')} changed since the page opened; ${why}.`;
  const moved = `Moved ${count(queued, 'photo', 'photos')} from ${label} to the trash. You can restore them from the Clutter list for ${TRASH_DAYS} days.`;
  return leftOut === 0 ? moved : `${moved} ${count(leftOut, 'photo was', 'photos were')} left out: ${why}.`;
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}
