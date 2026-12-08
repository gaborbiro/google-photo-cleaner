// What went wrong in the trash queue, for the banner above the review tab's tabs. The queue is shared by
// Duplicates, Clutter and Search, so its problems show whichever tab is open, not inside one of them.

import { INCOMPATIBLE_TEXT } from '../shared/googleProblems';
import { count } from '../shared/format';

/** What the trash queue's saved jobs say went wrong (read by trashQueueProblems in session.ts). */
export interface TrashQueueProblems {
  /** Google answered in a way Photo Cleaner can't use, and the queue stopped (see StopTrashQueue). */
  stopped: boolean;
  /** Photos that could not be moved to the trash, and the latest one's reason. */
  failed: number;
  failedReason: string | null;
  /** Photos whose restore (after an undo) failed and is being tried again, and the latest one's reason. */
  restoreFailing: number;
  restoreReason: string | null;
}

export const NO_QUEUE_PROBLEMS: TrashQueueProblems = { stopped: false, failed: 0, failedReason: null, restoreFailing: 0, restoreReason: null };

export const QUEUE_STOPPED_TEXT = `Photos waiting for the trash were not moved. ${INCOMPATIBLE_TEXT}`;
export const QUEUE_UNREADABLE_TEXT = "The trash queue could not be read, so what it is doing isn't shown. Reload this tab to try again.";

/** "(Google Photos accepted the request, but the photo is not in its trash)", without a doubled full stop. */
const reasonOf = (reason: string | null) => (reason === null ? '' : ` (${reason.replace(/\.$/, '')})`);

export interface QueueProblemsView {
  /** One warning each, in the banner above the tabs; empty when nothing is wrong. */
  lines: string[];
}

/** The trash queue's problems as last read (useTrashQueueStatus reads them again whenever the queue changes). */
export class QueueProblemsModel {
  private readonly listeners = new Set<() => void>();
  private problems: TrashQueueProblems = NO_QUEUE_PROBLEMS;
  private unreadable = false;
  private view: QueueProblemsView = { lines: [] };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = (): QueueProblemsView => this.view;

  /** The problems were read. */
  set(problems: TrashQueueProblems): void {
    this.problems = problems;
    this.unreadable = false;
    this.publish();
  }

  /** The queue could not be read: the problems last read stay, and the banner says they may be out of date. */
  readFailed(): void {
    this.unreadable = true;
    this.publish();
  }

  private publish(): void {
    const p = this.problems;
    this.view = {
      lines: [
        ...(this.unreadable ? [QUEUE_UNREADABLE_TEXT] : []),
        ...(p.stopped ? [QUEUE_STOPPED_TEXT] : []),
        ...(p.failed > 0 ? [`${count(p.failed, 'photo', 'photos')} could not be moved to the trash${reasonOf(p.failedReason)}.`] : []),
        ...(p.restoreFailing > 0
          ? [`${count(p.restoreFailing, 'photo', 'photos')} could not be restored from the trash yet; trying again${reasonOf(p.restoreReason)}.`]
          : []),
      ],
    };
    for (const listener of this.listeners) listener();
  }
}
