import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureReason, googleFailureReason, reportedFailureReason, reportFailure } from '../../src/app/shared/failureReason';
import { FAILURE_REASONS, type FailureReason } from '../../src/app/shared/usage';
import { keepProblems, problemsSaved, type ProblemEntry } from '../../src/app/shared/problemLog';
import * as usage from '../../src/app/shared/usageClient';
import { SourceError } from '../../src/app/scan/source';
import { ERROR_KINDS } from '../../src/shared/protocol';

const named = (name: string, message: string) => Object.assign(new Error(message), { name });

/**
 * One real-looking error for every reason. A reason added to FAILURE_REASONS without a way to reach it, or a
 * failure that stops reaching its reason, fails here (docs/usage-events.md, "Failure reasons").
 */
const EXAMPLES: Record<FailureReason, unknown[]> = {
  photos_closed: [new SourceError('NO_PHOTOS_TAB', 'no tab'), { kind: 'NO_PHOTOS_TAB', message: 'no tab' }],
  signed_out: [new SourceError('SESSION', 'signed out')],
  unclear_sign_in: [new SourceError('SESSION', 'no tokens', null, null, null, null, true)],
  rate_limit: [new SourceError('RATE_LIMIT', '429', 429)],
  google_error: [new SourceError('RPC_ERROR', 'error code 3', null, 3)],
  google_changed: [new SourceError('PROTOCOL', 'shape changed'), new SourceError('BAD_REQUEST', '400', 400)],
  preview_unavailable: [new SourceError('PREVIEW_UNAVAILABLE', '404', 404)],
  network: [new SourceError('TRANSIENT', 'offline'), new TypeError('Failed to fetch')],
  timeout: [named('TimeoutError', 'signal timed out')],
  storage: [named('TransactionInactiveError', 'The transaction is not active'), named('VersionError', 'v'), new Error('database blocked')],
  storage_full: [named('QuotaExceededError', 'The quota has been exceeded.')],
  out_of_memory: [new RangeError('Array buffer allocation failed'), new Error('out of memory')],
  too_big: [new RangeError('Maximum call stack size exceeded'), new RangeError('Invalid array length')],
  extension_updated: [new Error('Extension context invalidated.')],
  messaging: [new Error('Could not establish connection. Receiving end does not exist.')],
  aborted: [named('AbortError', 'The user aborted a request.')],
  model: [new Error('Failed to create WebGPU adapter'), new Error('no available backend found. ERR: [webgpu] onnx')],
  // As the Clutter tab's sorting did on 2026-12-10, when it gave the sharpness check no quality.
  check_failed: [new Error('The sharpness check needs the quality the scan measured of every photo')],
  code_error: [new TypeError("Cannot read properties of undefined (reading 'score')"), new ReferenceError('x is not defined')],
  not_started: [], // the background page's own report: see below
  other: [null, 'a string', 42, { message: 'not an error' }, named('NotSupportedError', 'nope')],
};

afterEach(() => {
  keepProblems({ add: async () => { throw new Error('a test recorded into a log it did not set up'); } }, 'none');
  vi.restoreAllMocks();
});

describe('failure reasons', () => {
  for (const [reason, errors] of Object.entries(EXAMPLES)) {
    for (const error of errors) {
      it(`${reason}: ${error instanceof Error ? `${error.name}: ${error.message}` : JSON.stringify(error)}`, () => {
        expect(failureReason(error)).toBe(reason);
      });
    }
  }

  it('every reason on the list is reached by some failure, and every one of Google\'s error kinds has a reason', () => {
    expect(Object.keys(EXAMPLES).sort()).toEqual([...FAILURE_REASONS].sort());
    for (const reason of FAILURE_REASONS) {
      if (reason !== 'not_started') expect(EXAMPLES[reason].length, reason).toBeGreaterThan(0);
    }
    for (const kind of ERROR_KINDS) expect(FAILURE_REASONS).toContain(googleFailureReason({ kind }));
  });

  it('reads another page\'s report ("<name>: <message>") the same way, and anything else as other', () => {
    expect(reportedFailureReason("TypeError: Cannot read properties of undefined (reading 'x')")).toBe('code_error');
    expect(reportedFailureReason('QuotaExceededError: The quota has been exceeded.')).toBe('storage_full');
    expect(reportedFailureReason('Error: The sharpness check needs the quality the scan measured of every photo')).toBe('check_failed');
    expect(reportedFailureReason('Not an Error: string')).toBe('other');
  });

  it('a failure is counted with its reason, and its scrubbed message and stack go to the problem log for Copy diagnostics', async () => {
    const saved: ProblemEntry[] = [];
    keepProblems({ add: async (entry) => void saved.push(entry) }, '1.0.0');
    const events: unknown[] = [];
    vi.spyOn(usage, 'emitUsage').mockImplementation((event) => void events.push(event));
    reportFailure('clutter', 'clutter: sorting', new TypeError("Cannot read properties of undefined (reading 'score')"));
    await problemsSaved();
    expect(events).toEqual([{ name: 'feature_failed', params: { feature: 'clutter', reason: 'code_error' } }]);
    expect(saved).toEqual([expect.objectContaining({ where: 'clutter: sorting', kind: 'UNEXPECTED', message: expect.stringContaining('TypeError'), stack: expect.any(String) })]);
  });
});
