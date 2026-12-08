// Previews failing one after another: what the analysis (and its speed check) does about it. Preview links
// expire: links read before a laptop slept for hours are refused afterwards (2026-11-27), and so are a scan's
// when the analysis resumes long after it. So a run of failures first reads the library again once, for fresh
// links, from the first photo of the run; failing again with fresh links means previews stopped working.

/** After a failure: carry on, read the library again from [from] ([failed] photos failed there), or stop. */
export type AfterFailure = { kind: 'go on' } | { kind: 'read again'; from: number; failed: number } | { kind: 'stopped' };

export class PreviewFailures {
  private inARow = 0;
  private readAgain = false;

  constructor(private readonly maxInARow: number) {}

  /** A preview arrived: the run of failures, and the reading again it led to, are over. */
  succeeded(): void {
    this.inARow = 0;
    this.readAgain = false;
  }

  /** The preview of the photo at [index] failed. */
  failed(index: number): AfterFailure {
    if (++this.inARow < this.maxInARow) return { kind: 'go on' };
    if (this.readAgain) return { kind: 'stopped' };
    const failed = this.inARow;
    this.readAgain = true;
    this.inARow = 0;
    return { kind: 'read again', from: index - failed + 1, failed };
  }
}
