// The real trash: Google Photos' own, reached through a Photos tab signed in to the account (the
// service worker picks the tab; the page script refuses a tab signed in to anyone else).
//
// What counts is where each photo is afterwards, read back from Google's trash, not what Google
// answered: a request can fail after doing its work, or succeed without it. A photo whose request
// failed for a passing reason is "uncertain": the trash queue checks it again on its next pass and
// sends it again if it isn't in the trash, up to MAX_SENDS_PER_PHOTO times; after that it has failed,
// saying why, instead of being sent without end. While Google is limiting requests, no Photos tab
// is signed in to the account, or Google's trash could not be read, the queue waits instead of trying
// every two seconds.

import { MAX_TRASH_BATCH, type OpError, type OpResult, type PageOp } from '../../shared/protocol';
import { INCOMPATIBLE_TEXT, isIncompatible, logGoogleProblem, trashWhere } from '../shared/googleProblems';
import { StopTrashQueue, type TrashOutcome, type TrashService, type TrashTarget } from './trash';
import type { DedupKey } from '../../shared/ids';

/** Runs one operation in a Photos tab signed in to [account]. */
export type RunPageOp = (account: string, op: PageOp, params: Record<string, unknown>) => Promise<OpResult>;

/** A trash this long (pages of Google's listing) is not read to the end: the photos' state is then uncertain. */
const MAX_TRASH_PAGES = 400;
/** How long the queue rests after Google limited requests, or when no Photos tab was signed in to the account. */
export const REST_AFTER_RATE_LIMIT_MS = 60_000;
export const REST_WITHOUT_PHOTOS_MS = 15_000;
/** How long the queue rests after Google Photos' trash could not be read (see [GoogleTrash.inTrash]). */
export const REST_AFTER_UNREADABLE_TRASH_MS = 60_000;
export const UNREADABLE_TRASH_WAIT = "Waiting: Google Photos' trash could not be read; trying again in a minute.";
/**
 * How many requests may leave the same photo where it was, each failing for a reason that is tried
 * again straight away (RETRIED_AT_ONCE), before it counts as failed. Counted while this page runs (the
 * background page, for the trash queue): a new page starts counting again.
 */
export const MAX_SENDS_PER_PHOTO = 5;

const PASSING: ReadonlySet<OpError['kind']> = new Set(['TRANSIENT', 'RATE_LIMIT', 'NO_PHOTOS_TAB', 'SESSION', 'RPC_ERROR']);
/**
 * The passing failures the queue tries again on its next pass, two seconds later. The others make it
 * rest first (Google limiting requests, no Photos tab signed in to the account) and are not counted:
 * waiting for the user to open Google Photos is no reason to give up on a photo.
 */
const RETRIED_AT_ONCE: ReadonlySet<OpError['kind']> = new Set(['TRANSIENT', 'RPC_ERROR']);

export class GoogleTrash implements TrashService {
  private restUntilMs = 0;
  private restReason: string | null = null;
  /** Requests sent for a photo (by account, request and dedup key) that left it where it was. */
  private readonly sendsLeftUnmoved = new Map<string, number>();

  constructor(private readonly run: RunPageOp, private readonly now: () => number = Date.now) {}

  /** Why the queue should wait before the next request, or null. */
  waitingReason(): string | null {
    return this.now() < this.restUntilMs ? this.restReason : null;
  }

  moveToTrash(account: string, targets: TrashTarget[]): Promise<TrashOutcome[]> {
    return this.change(account, targets, 'moveToTrash', true);
  }

  restore(account: string, targets: TrashTarget[]): Promise<TrashOutcome[]> {
    return this.change(account, targets, 'restoreFromTrash', false);
  }

  /**
   * Reads Google's trash until every key is found, or to its end. Throws when it can't be read; then the
   * queue rests a minute (unless a longer rest already applies): a trash that just failed to load, as
   * behind a VPN that blocks it, rarely loads two seconds later, and each try reads it from the start.
   */
  async inTrash(account: string, dedupKeys: DedupKey[]): Promise<Map<DedupKey, boolean>> {
    try {
      return await this.readTrash(account, dedupKeys);
    } catch (error) {
      if (!(error instanceof StopTrashQueue) && this.waitingReason() === null) this.rest(REST_AFTER_UNREADABLE_TRASH_MS, UNREADABLE_TRASH_WAIT);
      throw error;
    }
  }

  private async readTrash(account: string, dedupKeys: DedupKey[]): Promise<Map<DedupKey, boolean>> {
    const wanted = new Set(dedupKeys);
    const found = new Set<DedupKey>();
    let token: string | null = null;
    let pages = 0;
    do {
      if (++pages > MAX_TRASH_PAGES) throw new Error(`The trash is longer than ${MAX_TRASH_PAGES} pages; it can't be checked`);
      const result = await this.call(account, 'listTrashPage', token ? { pageToken: token } : {});
      if (!result.ok) {
        // Rests too while Google limits requests or no Photos tab is signed in, as after a trash request.
        this.noteProblem(result.error, 'list');
        if (isIncompatible(result.error.kind)) throw new StopTrashQueue(INCOMPATIBLE_TEXT);
        throw new Error(`The trash could not be read: ${result.error.message}`);
      }
      const page = result.data as { dedupKeys: DedupKey[]; nextPageToken: string | null; accountFingerprint: string };
      if (page.accountFingerprint !== account) throw new Error('The trash was read in a tab signed in to another account');
      for (const key of page.dedupKeys) if (wanted.has(key)) found.add(key);
      token = page.nextPageToken;
    } while (token !== null && found.size < wanted.size);
    return new Map(dedupKeys.map((k) => [k, found.has(k)]));
  }

  private async change(account: string, targets: TrashTarget[], op: 'moveToTrash' | 'restoreFromTrash', wantInTrash: boolean): Promise<TrashOutcome[]> {
    const outcomes: TrashOutcome[] = [];
    for (let i = 0; i < targets.length; i += MAX_TRASH_BATCH) {
      const keys = targets.slice(i, i + MAX_TRASH_BATCH).map((t) => t.dedupKey);
      // A request held back while resting counts as failed for a passing reason: tried again later.
      const heldBack = this.waitingReason() !== null;
      const answer: OpResult = heldBack
        ? { ok: false, error: { kind: 'TRANSIENT', message: 'Waiting before trying again' } }
        : await this.call(account, op, { account, dedupKeys: keys });
      const problem = answer.ok ? null : answer.error;
      if (problem) this.noteProblem(problem, op);
      if (problem && isIncompatible(problem.kind)) throw new StopTrashQueue(INCOMPATIBLE_TEXT);

      let where: Map<DedupKey, boolean>;
      try {
        where = await this.inTrash(account, keys);
      } catch (error) {
        if (error instanceof StopTrashQueue) throw error;
        console.warn('Photo Cleaner: could not check the trash after a trash request', error);
        // Where the photos are is unknown, so this send is not counted against them.
        outcomes.push(...keys.map((dedupKey) => ({ dedupKey, succeeded: false, uncertain: true, error: "Couldn't check Google Photos' trash afterwards" })));
        continue;
      }
      for (const dedupKey of keys) {
        const tally = `${account} ${op} ${dedupKey}`; // dedup keys hold no spaces (trashOps.ts)
        if (where.get(dedupKey) === wantInTrash) {
          this.sendsLeftUnmoved.delete(tally);
          outcomes.push({ dedupKey, succeeded: true, error: null });
          continue;
        }
        const counted = !heldBack && problem !== null && RETRIED_AT_ONCE.has(problem.kind);
        const sends = (this.sendsLeftUnmoved.get(tally) ?? 0) + (counted ? 1 : 0);
        this.sendsLeftUnmoved.set(tally, sends);
        const outcome = this.failure(dedupKey, problem, wantInTrash, sends);
        if (!outcome.uncertain) this.sendsLeftUnmoved.delete(tally);
        outcomes.push(outcome);
      }
    }
    return outcomes;
  }

  /**
   * A photo the request left where it was, after [sends] counted such requests: for a passing reason,
   * tried again later until MAX_SENDS_PER_PHOTO; otherwise, or after that, failed, saying why. (A
   * changed answer from Google never gets here: it stops the queue first.)
   */
  private failure(dedupKey: DedupKey, problem: OpError | null, wantInTrash: boolean, sends: number): TrashOutcome {
    const where = wantInTrash ? "the photo is not in Google Photos' trash" : "the photo is still in Google Photos' trash";
    if (problem === null) return { dedupKey, succeeded: false, error: `Google Photos accepted the request, but ${where}` };
    if (!PASSING.has(problem.kind)) return { dedupKey, succeeded: false, error: `${problem.message}; ${where}` };
    if (sends < MAX_SENDS_PER_PHOTO) return { dedupKey, succeeded: false, uncertain: true, error: problem.message };
    return { dedupKey, succeeded: false, error: `Tried ${sends} times, but ${where} (last problem: ${problem.message})` };
  }

  private noteProblem(problem: OpError, request: Parameters<typeof trashWhere>[0]): void {
    if (isIncompatible(problem.kind)) logGoogleProblem(trashWhere(request), problem);
    if (problem.kind === 'RATE_LIMIT') this.rest(REST_AFTER_RATE_LIMIT_MS, 'Waiting: Google is limiting requests; trying again in a minute.');
    if (problem.kind === 'NO_PHOTOS_TAB' || problem.kind === 'SESSION') this.rest(REST_WITHOUT_PHOTOS_MS, 'Waiting: open Google Photos, signed in to this account.');
  }

  private rest(ms: number, reason: string): void {
    this.restUntilMs = this.now() + ms;
    this.restReason = reason;
  }

  /** One operation; a message that never came back counts as a passing failure. */
  private async call(account: string, op: PageOp, params: Record<string, unknown>): Promise<OpResult> {
    try {
      return (await this.run(account, op, params)) ?? { ok: false, error: { kind: 'TRANSIENT', message: 'No answer from the extension' } };
    } catch (error) {
      console.warn('Photo Cleaner: a trash request was cut off inside the browser', error);
      return { ok: false, error: { kind: 'TRANSIENT', message: 'The request was cut off inside the browser' } };
    }
  }
}
