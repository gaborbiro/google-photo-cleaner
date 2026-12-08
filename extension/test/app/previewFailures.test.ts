// Previews failing one after another (ai/previewFailures.ts): read the library again once, for fresh links,
// from the first photo of the run; failing again with fresh links means previews stopped.

import { describe, expect, it } from 'vitest';
import { PreviewFailures } from '../../src/app/ai/previewFailures';

describe('previews failing one after another', () => {
  it('fewer than the limit in a row: carry on', () => {
    const failures = new PreviewFailures(3);
    expect(failures.failed(10)).toEqual({ kind: 'go on' });
    expect(failures.failed(11)).toEqual({ kind: 'go on' });
    failures.succeeded();
    expect(failures.failed(13)).toEqual({ kind: 'go on' });
    expect(failures.failed(14)).toEqual({ kind: 'go on' });
  });

  it('the limit in a row: read the library again from the first of them', () => {
    const failures = new PreviewFailures(3);
    failures.failed(10);
    failures.failed(11);
    expect(failures.failed(12)).toEqual({ kind: 'read again', from: 10, failed: 3 });
  });

  it('the limit in a row again with fresh links: stopped', () => {
    const failures = new PreviewFailures(3);
    for (const i of [10, 11, 12]) failures.failed(i);
    expect(failures.failed(10)).toEqual({ kind: 'go on' });
    expect(failures.failed(11)).toEqual({ kind: 'go on' });
    expect(failures.failed(12)).toEqual({ kind: 'stopped' });
  });

  it('a preview that arrives after reading again ends that: a later run may read again', () => {
    const failures = new PreviewFailures(2);
    failures.failed(0);
    expect(failures.failed(1)).toEqual({ kind: 'read again', from: 0, failed: 2 });
    failures.succeeded();
    failures.failed(5);
    expect(failures.failed(6)).toEqual({ kind: 'read again', from: 5, failed: 2 });
  });
});
