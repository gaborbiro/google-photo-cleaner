// An account's latest library scan, classified by the shared rules with the current protection
// choices and the photos kept now, worked out once and kept while none of them changes: the trash
// queue checks every batch against it, and classifying a large library for every batch of 25 photos
// is slow.
//
// Why a kept classification is the one a fresh classification would give:
// - The scan, the protection choices and the kept photos are read again on every use; when any
//   differs from what the kept one was worked out from, it is dropped and worked out again, there
//   and then. So a photo kept after it was queued is refused by the next batch's check.
// - Only a completed scan run is kept, and a completed run is never changed afterwards: a new scan
//   is a new run (scan/session.ts), and the data comes from the same read as the run it is keyed on.
// - The shared rules read the time only to say whether the scan is out of date (from its finish and
//   from when its albums were read in full, both on the run). That is asked of them again on every
//   use (with the run alone); once it is, the kept classification is dropped.

import type { IndexedDbPreferences, ProtectionChoices } from '../shared/preferences';
import type { IndexedDbInventoryStore } from './inventoryStore';
import type { InventorySnapshot, ScanRun } from './model';
import { classify, NONE_KEPT, type Classification } from './report';
import type { MediaKey } from '../../shared/ids';

interface Kept {
  /** The run the classification was worked out from, the protection choices and the kept photos, as read. */
  run: string;
  choices: string;
  keptPhotos: string;
  classification: Classification;
}

export class LatestClassification {
  private readonly kept = new Map<string, Kept>();

  /** [keptPhotos]: the photos [account] kept now, read on every use (shared/kept.ts). */
  constructor(
    private readonly inventory: IndexedDbInventoryStore,
    private readonly preferences: IndexedDbPreferences,
    private readonly keptPhotos: (account: string) => Promise<ReadonlyMap<MediaKey, unknown>>,
  ) {}

  /**
   * The latest scan of [account], classified at [nowMs] with its current protection choices and
   * kept photos; null before any scan. The same object is returned while those are unchanged.
   */
  async get(account: string, nowMs: number): Promise<Classification | null> {
    const run = await this.inventory.latestRun(account);
    const choices = await this.preferences.protection(account);
    const keptPhotos = await this.keptPhotos(account);
    const keptKey = [...keptPhotos.keys()].sort().join('\n');
    const kept = this.kept.get(account);
    if (run === null) {
      this.kept.delete(account);
      return null;
    }
    if (kept && kept.run === JSON.stringify(run) && kept.choices === JSON.stringify(choices) && kept.keptPhotos === keptKey && !outOfDate(run, nowMs, choices)) {
      return kept.classification;
    }
    this.kept.delete(account);
    const snapshot = await this.inventory.snapshot(run.id);
    const classification = classify(snapshot, nowMs, choices, keptPhotos);
    const coverage = classification.report.coverage;
    // An unfinished scan still changes as it reads; an incomplete or out-of-date one is waited on anyway.
    if (snapshot.run.status === 'COMPLETED' && coverage.isComplete && !coverage.isStale) {
      this.kept.set(account, { run: JSON.stringify(snapshot.run), choices: JSON.stringify(choices), keptPhotos: keptKey, classification });
    }
    return classification;
  }
}

/** Whether the shared rules call [run] out of date at [nowMs]: they read nothing else of the scan for it. */
function outOfDate(run: ScanRun, nowMs: number, choices: ProtectionChoices): boolean {
  const runAlone: InventorySnapshot = {
    run, cursors: [], items: [], favouriteDedupKeys: [], archivedDedupKeys: [], googleScreenshotMediaKeys: [], albums: [], albumMembership: {},
  };
  return classify(runAlone, nowMs, choices, NONE_KEPT).report.coverage.isStale;
}
