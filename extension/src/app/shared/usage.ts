// Optional usage statistics. Only this closed vocabulary may leave the computer.
import type { Job } from './job';

const surfaces = ['popup', 'panel', 'review', 'scan', 'duplicates', 'categories', 'search', 'settings'] as const;
const features = ['scan', 'analysis', 'duplicates', 'categories', 'search', 'trash', 'engine'] as const;
const sources = ['duplicates', 'search', 'categories'] as const;
/**
 * The ids of the categories and tags the Categories tab shows (search/clutterAxes.ts' AXIS_LIST without its
 * counter-forms, and Hard to say): our own words, never the user's. test/app/categories.test.ts checks they are what
 * the tab shows, so a list change must change them too.
 */
export const CATEGORY_IDS = [
  'receipts', 'documents', 'cards', 'whiteboards', 'notes', 'parking', 'signs', 'menus', 'tickets', 'products', 'homeitems', 'rooms', 'groceries', 'parcels',
  'codes', 'readings', 'repairs', 'memes', 'people', 'children', 'celebrations', 'animals', 'journeys', 'views', 'landmarks', 'hobbies', 'memories',
  'food', 'plants', 'vehicles', 'clothes', 'health', 'medical', 'buildings', 'custom-architecture-and-interiors', 'carparks', 'shops', 'eating',
  'transport', 'travel', 'heritage', 'nature', 'occasions', 'adventures', 'home', 'streets', 'work', 'hospitals', 'closeup', 'screenshots',
  'accidental', 'hard-to-say',
] as const;
const reasons = ['unknown', 'user', 'photos_closed', 'signed_out', 'google_changed', 'network', 'rate_limit', 'model', 'storage', 'stale_scan', 'unfinished_scan', 'not_scanned', 'protection', 'gentle', 'launch'] as const;
const durations = ['under_10s', '10s_1m', '1m_5m', '5m_30m', '30m_2h', '2h_8h', '8h_plus', 'unknown'] as const;
const schema = {
  usage_enabled: {},
  surface_view: { surface: surfaces },
  surface_engagement: { surface: surfaces },
  surface_ready: { surface: ['panel', 'review'] },
  surface_open_requested: { source_surface: surfaces, target_surface: ['panel', 'review'] },
  surface_open_result: { source_surface: surfaces, target_surface: ['panel', 'review'], result: ['accepted', 'failed'] },
  scan_requested: { attempt_kind: ['initial', 'refresh'] },
  scan_started: {},
  scan_finished: { duration_bucket: durations },
  analysis_started: { work_kind: ['new_work', 'no_work'] },
  model_load_started: { feature: ['analysis', 'search'] },
  model_ready: { feature: ['analysis', 'search'], duration_bucket: durations },
  analysis_progress: { milestone: ['first', '25', '50', '75'] },
  analysis_finished: { result: ['complete', 'with_skips', 'no_work'], duration_bucket: durations },
  /** Duplicates, shown, has built its queue; `blocked_reason` says why it is blocked, `none` when it isn't. */
  duplicates_ready: { state: ['usable', 'empty', 'blocked'], blocked_reason: ['none', 'not_scanned', 'unfinished_scan'] },
  /** The Clutter tab, shown, has sorted the photos: usable when a "Probably clutter" category has photos. */
  categories_ready: { state: ['usable', 'empty', 'blocked'] },
  review_progress: { milestone: ['1', '10', '50'], decision: ['approve', 'keep', 'later'] },
  search_submitted: { search_kind: ['text', 'like', 'examples'] },
  search_results: { search_kind: ['text', 'like', 'examples'], state: ['usable', 'empty', 'blocked'], duration_bucket: durations },
  search_selected: {},
  trash_confirmation: { action: ['shown', 'cancelled'] },
  trash_approved: { source: sources },
  trash_result: { source: sources, result: ['confirmed', 'failed', 'uncertain', 'blocked', 'cancelled', 'restored'] },
  undo_used: { source: sources },
  /**
   * A category's or tag's review page was closed (its tab's ×; docs/categories-tab.md, "Feedback to the developer"): its size, how
   * many were kept on this visit (K; named set_aside from before Keep replaced Doesn't belong) and where they sat in the Best order (the top tenth, the least sure tenth, or
   * between), whether any were trashed, and how the "least sure" question was answered.
   */
  category_reviewed: {
    category: CATEGORY_IDS,
    verdict: ['clutter', 'keep', 'neutral', 'tag'],
    size_bucket: ['1_19', '20_99', '100_999', '1000_plus'],
    set_aside: ['none', '1', '2_9', '10_plus'],
    set_aside_place: ['none', 'top', 'middle', 'least_sure', 'mixed'],
    trashed: ['none', 'some'],
    least_sure_question: ['not_asked', 'show_them', 'trash_anyway', 'cancelled'],
  },
  job_paused: { feature: features, reason: reasons, actor: ['user', 'automatic'] },
  job_resumed: { feature: features, actor: ['user', 'automatic'] },
  feature_failed: { feature: features, reason: reasons },
  feature_blocked: { feature: features, reason: reasons },
} as const;

export type UsageEvent = { [N in keyof typeof schema]: { name: N; params: { [P in keyof typeof schema[N]]: typeof schema[N][P] extends readonly string[] ? typeof schema[N][P][number] : never } } }[keyof typeof schema];
export type UsageSurface = typeof surfaces[number];
export type UsageFeature = typeof features[number];
export type UsageReason = typeof reasons[number];
export type UsageAnswer = 'yes' | 'no' | 'unknown';
export interface UsageConfig { measurementId: string; apiSecret: string; debug: boolean }
declare const __PHOTO_CLEANER_USAGE__: UsageConfig | null;
export const USAGE_CONFIG: UsageConfig | null = typeof __PHOTO_CLEANER_USAGE__ === 'undefined' ? null : __PHOTO_CLEANER_USAGE__;
export const USAGE_POLICY = 'https://gaborbiro.github.io/google-photos-cleaner/privacy.html#usage';

/** Rebuilds only exact approved fields; never spreads untrusted payloads into a request. */
export function checkedUsage(value: unknown): UsageEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const event = value as Record<string, unknown>;
  if (Object.keys(event).sort().join(',') !== 'name,params' || typeof event.name !== 'string' || !Object.hasOwn(schema, event.name)) return null;
  const fields = schema[event.name as keyof typeof schema] as Record<string, readonly string[]>;
  if (!event.params || typeof event.params !== 'object' || Array.isArray(event.params)) return null;
  const params = event.params as Record<string, unknown>;
  if (Object.keys(params).sort().join(',') !== Object.keys(fields).sort().join(',')) return null;
  const clean: Record<string, string> = {};
  for (const [key, allowed] of Object.entries(fields)) {
    if (typeof params[key] !== 'string' || !allowed.includes(params[key] as string)) return null;
    clean[key] = params[key] as string;
  }
  return { name: event.name, params: clean } as UsageEvent;
}

export function durationBucket(ms: number): typeof durations[number] {
  if (!Number.isFinite(ms) || ms < 0) return 'unknown';
  return durations[[10_000, 60_000, 300_000, 1_800_000, 7_200_000, 28_800_000].findIndex((edge) => ms < edge)] ?? '8h_plus';
}

/**
 * Whether the person answering set Photo Cleaner up after the reporting began: new when nothing was
 * scanned yet, or when the first kept event (see [UsageSender]) came before every scan started.
 */
export function setupStateOf(jobStartsMs: number[], firstKeptAtMs: number | null): 'new' | 'existing' {
  if (jobStartsMs.length === 0) return 'new';
  return firstKeptAtMs !== null && firstKeptAtMs <= Math.min(...jobStartsMs) ? 'new' : 'existing';
}

/**
 * Where the usage card is. `setting`: the review tab's Settings, always there. `surface`: the popup and
 * the panel, asking once a scan has finished, then keeping the checkbox as a quiet second chance.
 * `question`: the review tab's Scan tab, only asking, once a scan has finished.
 */
export type UsagePlace = 'setting' | 'surface' | 'question';

/** Whether a library scan has finished for any account: the moment to ask, after the app has shown what it does. */
export function anyScanFinished(jobs: Job[]): boolean {
  return jobs.some((j) => j.kind === 'library-scan' && j.status === 'finished');
}

export function usageView(answer: UsageAnswer, configured: boolean, place: UsagePlace = 'setting', scanFinished = true) {
  return {
    shown: place === 'setting' || (answer === 'unknown' ? scanFinished : place === 'surface'),
    ask: answer === 'unknown',
    enabled: answer === 'yes',
    title: 'Help improve Photo Cleaner?',
    description: 'Photo Cleaner is made by one person, and Google changes Google Photos without warning. Usage statistics show me quickly when something stops working for you: if you agree, Google Analytics gets which features you use, how far you get and whether they work. Never your photos, searches, albums or Google account.',
    setting: 'Send optional usage statistics',
    status: configured ? 'You can change this at any time.' : 'Reporting is not configured in this build; nothing will be sent.',
  };
}
