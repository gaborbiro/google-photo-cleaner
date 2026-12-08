// The latest library scan of an account, as the tabs that queue photos for the trash read it (Search,
// Clutter) and as the shared queueing step checks a selection against it (queueForTrash.ts): classified by
// the shared rules with the current protection choices and the photos the user kept (shared/kept.ts), with the photos
// already approved for the trash.
//
// Not scan/latestClassification.ts: that one keeps one classification at the time of asking for the trash
// queue's batches. The tabs need the scan itself (to build their photos) and the rule for a scan more than a
// day old, which is shown as it was when it finished; the queueing step refuses one.

import type { InventorySnapshot } from '../scan/model';
import type { IndexedDbInventoryStore } from '../scan/inventoryStore';
import { classify, type Classification } from '../scan/report';
import type { IndexedDbPreferences, ProtectionChoices } from '../shared/preferences';
import { loadKept, type KeptBy } from '../shared/kept';
import type { IndexedDbChoicesStore } from '../categories/choices';
import type { IndexedDbReviewStore } from './reviewStore';

/** The saved data the latest scan is read from. */
export interface LatestScanStores {
  inventory: IndexedDbInventoryStore;
  review: IndexedDbReviewStore;
  preferences: IndexedDbPreferences;
  /** Read for the kept photos, with [review]'s decisions. */
  choices: IndexedDbChoicesStore;
}

/** Why there is no usable scan: none yet, or the latest one is unfinished. */
export type ScanBlocked = 'NOT_SCANNED' | 'SCAN_UNFINISHED';

export type LatestScan =
  | { blocked: ScanBlocked; protection: ProtectionChoices }
  | {
    blocked: null;
    protection: ProtectionChoices;
    snapshot: InventorySnapshot;
    /** More than a day old: proves nothing now. Shown as it was when it finished; nothing is queued from it. */
    scanOutOfDate: boolean;
    /** When [classification] is of: now, or the scan's finish time when it is out of date. */
    classifiedAtMs: number;
    classification: Classification;
    /** Photos in an active approval (queued for the trash or already there), by media key. */
    approved: ReadonlySet<string>;
    /** The photos the user kept, with why; [classification] has them protected (KEPT_BY_YOU). */
    kept: ReadonlyMap<string, KeptBy>;
  };

export async function loadLatestScan(stores: LatestScanStores, account: string, nowMs: number): Promise<LatestScan> {
  const { inventory, review, preferences } = stores;
  const protection = await preferences.protection(account);
  const run = await inventory.latestRun(account);
  if (!run) return { blocked: 'NOT_SCANNED', protection };
  const snapshot = await inventory.snapshot(run.id);
  const kept = await loadKept(stores, account);
  const current = classify(snapshot, nowMs, protection, kept);
  const coverage = current.report.coverage;
  if (!coverage.isComplete) return { blocked: 'SCAN_UNFINISHED', protection };
  // An old scan proves nothing now, so every photo would be unknown. It is shown as it was when it
  // finished, and protected photos stay protected; only queueing for the trash waits for a fresh scan.
  if (coverage.isStale && coverage.finishedAtMs === null) throw new Error('A finished library scan has no finish time.');
  const classifiedAtMs = coverage.isStale ? coverage.finishedAtMs! : nowMs;
  const classification = coverage.isStale ? classify(snapshot, classifiedAtMs, protection, kept) : current;
  const approved = new Set((await review.activeDecisions(account)).filter((d) => d.kind === 'APPROVED').flatMap((d) => d.items.map((i) => i.mediaKey)));
  return { blocked: null, protection, snapshot, scanOutOfDate: coverage.isStale, classifiedAtMs, classification, approved, kept };
}
