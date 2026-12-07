// Moving approved photos to the trash, one queue per account.
// The trash is Google Photos' own (googleTrash.ts).

import type { Classification, Eligibility } from '../scan/report';
import type { IndexedDbReviewStore, TrashJob, TrashJobState } from './reviewStore';

export interface TrashTarget {
  mediaKey: string;
  dedupKey: string;
}

export interface TrashOutcome {
  dedupKey: string;
  succeeded: boolean;
  /** Failed for a passing reason, or couldn't be checked: checked again on the next pass, and sent again if needed. */
  uncertain?: boolean;
  error: string | null;
}

export interface TrashService {
  moveToTrash(account: string, targets: TrashTarget[]): Promise<TrashOutcome[]>;
  restore(account: string, targets: TrashTarget[]): Promise<TrashOutcome[]>;
  /** Whether each dedup key is in the trash now. */
  inTrash(account: string, dedupKeys: string[]): Promise<Map<string, boolean>>;
  /** Why the queue should wait before contacting the trash again (e.g. Google is limiting requests); null to go on. */
  waitingReason?(): string | null;
}

export interface TrashQueueStatus {
  counts: Partial<Record<TrashJobState, number>>;
  /** Why queued jobs are not moving, e.g. the library scan needs refreshing; null when they are. */
  waitingReason: string | null;
}

/** Google Photos answered incompatibly: stop this account's queue instead of trying it again. */
export class StopTrashQueue extends Error {}

export interface TrashQueueDeps {
  account: string;
  review: IndexedDbReviewStore;
  trash: TrashService;
  /**
   * The latest library scan, classified now with the current protection choices; null before any scan.
   * Asked on every pass. It may return the same object while the scan and the choices are unchanged
   * and the scan is not out of date, never once either changed (scan/latestClassification.ts).
   */
  classify: () => Promise<Classification | null>;
  now: () => number;
  batchSize?: number;
}

/** At start: jobs left SENDING when a page closed mid-request become UNCERTAIN, to be checked before any retry. */
export async function recoverInterrupted(deps: TrashQueueDeps): Promise<void> {
  for (const job of await deps.review.jobs(deps.account, ['SENDING'])) {
    await deps.review.transition(job.id, 'SENDING', 'UNCERTAIN', 'Interrupted while sending', deps.now());
  }
}

/**
 * One pass of the trash queue:
 * 1. UNCERTAIN jobs are reconciled against the trash before anything is retried.
 * 2. Restorations requested by undo are carried out.
 * 3. Queued jobs are checked against a fresh, complete library scan: a photo no longer eligible
 *    (now a favourite, in an album, archived, unknown) is BLOCKED; the rest are sent.
 */
export async function processTrashQueue(deps: TrashQueueDeps): Promise<TrashQueueStatus> {
  const stopped = await deps.review.stoppedTrashReason(deps.account);
  if (stopped) return { counts: await deps.review.jobCounts(deps.account), waitingReason: stopped };
  const resting = deps.trash.waitingReason?.() ?? null;
  if (resting !== null) return { counts: await deps.review.jobCounts(deps.account), waitingReason: resting };
  try {
    await reconcileUncertain(deps);
    await restoreRequested(deps);
    const waitingReason = await sendQueued(deps);
    return { counts: await deps.review.jobCounts(deps.account), waitingReason };
  } catch (error) {
    if (!(error instanceof StopTrashQueue)) throw error;
    await deps.review.stopTrashWork(deps.account, error.message, deps.now());
    return { counts: await deps.review.jobCounts(deps.account), waitingReason: error.message };
  }
}

/** Reads the queue for display without sending, restoring or changing any job. */
export async function readTrashQueueStatus(deps: TrashQueueDeps): Promise<TrashQueueStatus> {
  const counts = await deps.review.jobCounts(deps.account);
  const stopped = await deps.review.stoppedTrashReason(deps.account);
  if (stopped) return { counts, waitingReason: stopped };
  const resting = deps.trash.waitingReason?.() ?? null;
  if (resting !== null || (counts.QUEUED ?? 0) === 0) return { counts, waitingReason: resting };
  const classification = await deps.classify();
  if (classification === null) return { counts, waitingReason: 'Waiting: no library scan.' };
  const coverage = classification.report.coverage;
  if (!coverage.isComplete) return { counts, waitingReason: 'Waiting: the library scan is unfinished. Finish it to continue.' };
  if (coverage.isStale) return { counts, waitingReason: 'Waiting: the library scan is out of date. Check for new photos to continue.' };
  return { counts, waitingReason: null };
}

const batch = (deps: TrashQueueDeps) => deps.batchSize ?? 25;

async function activeIds(deps: TrashQueueDeps): Promise<Set<number>> {
  return new Set((await deps.review.activeDecisions(deps.account)).map((d) => d.id));
}

async function reconcileUncertain(deps: TrashQueueDeps): Promise<void> {
  const uncertain = await deps.review.jobs(deps.account, ['UNCERTAIN'], batch(deps));
  if (uncertain.length === 0) return;
  const inTrash = await deps.trash.inTrash(deps.account, uncertain.map((j) => j.dedupKey));
  const active = await activeIds(deps);
  for (const job of uncertain) {
    // Undone while its outcome was unknown, and it never reached the trash: cancelled.
    const to: TrashJobState = inTrash.get(job.dedupKey) ? 'COMPLETED' : active.has(job.decisionId) ? 'QUEUED' : 'CANCELLED';
    await deps.review.transition(job.id, 'UNCERTAIN', to, null, deps.now());
  }
  // A reconciled COMPLETED job whose decision was undone in the meantime still needs restoring.
  await markUndoneCompletions(deps, uncertain);
}

async function restoreRequested(deps: TrashQueueDeps): Promise<void> {
  const jobs = await deps.review.jobs(deps.account, ['RESTORE_REQUESTED'], batch(deps));
  if (jobs.length === 0) return;
  const outcomes = new Map((await deps.trash.restore(deps.account, jobs.map(target))).map((o) => [o.dedupKey, o]));
  for (const job of jobs) {
    const outcome = outcomes.get(job.dedupKey);
    // A failed restore stays RESTORE_REQUESTED and is retried; the error is kept for display.
    if (outcome?.succeeded) await deps.review.transition(job.id, 'RESTORE_REQUESTED', 'RESTORED', null, deps.now());
    else await deps.review.transition(job.id, 'RESTORE_REQUESTED', 'RESTORE_REQUESTED', outcome?.error ?? 'No result', deps.now());
  }
}

/** What the queue looks up for each photo, by media key. */
interface Verdicts {
  eligibility: Map<string, Eligibility>;
  identities: Map<string, string>;
  /** Videos are never cleanup candidates, whatever approved them. */
  photos: Set<string>;
}

/** Worked out once per classification: [TrashQueueDeps.classify] returns the same one while nothing it was worked out from changed. */
const verdicts = new WeakMap<Classification, Verdicts>();

function verdictsOf(classification: Classification): Verdicts {
  let found = verdicts.get(classification);
  if (!found) {
    found = {
      eligibility: new Map(classification.items.map((i) => [i.mediaKey, i.eligibility])),
      identities: new Map(classification.items.map((i) => [i.mediaKey, i.dedupKey])),
      photos: new Set(classification.items.filter((i) => i.mediaType === 'PHOTO').map((i) => i.mediaKey)),
    };
    verdicts.set(classification, found);
  }
  return found;
}

/** Returns why queued jobs are waiting, or null. */
async function sendQueued(deps: TrashQueueDeps): Promise<string | null> {
  const queued = await deps.review.jobs(deps.account, ['QUEUED'], batch(deps));
  if (queued.length === 0) return null;
  const classification = await deps.classify();
  if (classification === null) return 'Waiting: no library scan.';
  const coverage = classification.report.coverage;
  if (!coverage.isComplete) return 'Waiting: the library scan is unfinished. Finish it to continue.';
  if (coverage.isStale) return 'Waiting: the library scan is out of date. Check for new photos to continue.';
  const { eligibility, identities, photos } = verdictsOf(classification);
  const active = await activeIds(deps);

  const sendable: TrashJob[] = [];
  for (const job of queued) {
    const now = eligibility.get(job.mediaKey);
    if (!active.has(job.decisionId)) await deps.review.transition(job.id, 'QUEUED', 'CANCELLED', null, deps.now());
    else if (identities.has(job.mediaKey) && identities.get(job.mediaKey) !== job.dedupKey) {
      await deps.review.transition(job.id, 'QUEUED', 'BLOCKED', 'Photo identity changed since approval', deps.now());
    } else if (now === 'ELIGIBLE' && !photos.has(job.mediaKey)) {
      await deps.review.transition(job.id, 'QUEUED', 'BLOCKED', 'Not a photo: only photos are trashed', deps.now());
    } else if (now === 'ELIGIBLE') sendable.push(job);
    else if (now === undefined) await deps.review.transition(job.id, 'QUEUED', 'BLOCKED', 'No longer in the library', deps.now());
    else await deps.review.transition(job.id, 'QUEUED', 'BLOCKED', `No longer eligible (${now})`, deps.now());
  }
  const sending: TrashJob[] = [];
  for (const job of sendable) if (await deps.review.transition(job.id, 'QUEUED', 'SENDING', null, deps.now())) sending.push(job);
  if (sending.length === 0) return null;
  const outcomes = new Map((await deps.trash.moveToTrash(deps.account, sending.map(target))).map((o) => [o.dedupKey, o]));
  for (const job of sending) {
    const outcome = outcomes.get(job.dedupKey);
    if (outcome?.succeeded) await deps.review.transition(job.id, 'SENDING', 'COMPLETED', null, deps.now());
    // Checked again on the next pass: sent again if it isn't in the trash and still approved.
    else if (outcome?.uncertain) await deps.review.transition(job.id, 'SENDING', 'UNCERTAIN', outcome.error, deps.now());
    else await deps.review.transition(job.id, 'SENDING', 'FAILED', outcome?.error ?? 'No result for this photo', deps.now());
  }
  await markUndoneCompletions(deps, sending);
  return deps.trash.waitingReason?.() ?? null;
}

/** Jobs whose decision was undone while they were in flight are restored rather than left in the trash. */
async function markUndoneCompletions(deps: TrashQueueDeps, jobs: TrashJob[]): Promise<void> {
  const active = await activeIds(deps);
  for (const job of jobs) {
    if (!active.has(job.decisionId)) await deps.review.transition(job.id, 'COMPLETED', 'RESTORE_REQUESTED', null, deps.now());
  }
}

const target = (job: TrashJob): TrashTarget => ({ mediaKey: job.mediaKey, dedupKey: job.dedupKey });
