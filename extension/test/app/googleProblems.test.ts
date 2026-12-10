// What the user is told when Google Photos answers in a way Photo Cleaner can't use.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlainError, plainMessage } from '../../src/app/shared/errors';
import {
  ACCOUNT_CHECK, analysisWhere, googleProblemLine, logGoogleProblem, NO_PHOTOS_TAB, noteUnclearSignIn, previewProblemText, previewWhere, scanWhere, tabProblem, trashWhere,
  type GoogleWhere,
} from '../../src/app/shared/googleProblems';
import { SourceError, TAB_NOT_RESPONDING, waitingForPhotosText } from '../../src/app/scan/source';
import { checkedUsage } from '../../src/app/shared/usage';
import * as usage from '../../src/app/shared/usageClient';
import type { OpError } from '../../src/shared/protocol';

const failure = (kind: OpError['kind']): OpError => ({ kind, message: kind });
/** The trash request's name, which the page script reports (built here: test/ops.test.ts keeps it to the trash module). */
const TRASH_REQUEST = ['Xw', 'AOJf'].join('');
afterEach(() => { vi.restoreAllMocks(); });

describe('Google Photos problems', () => {
  it('without a tab signed in to the account, the most telling reason wins', () => {
    expect(tabProblem([])).toBe(NO_PHOTOS_TAB); // no tab answered at all
    expect(tabProblem([failure('TRANSIENT')]).kind).toBe('TRANSIENT');
    expect(tabProblem([failure('TRANSIENT'), failure('SESSION')]).kind).toBe('SESSION');
    // A changed answer from Google: waiting for a tab or a sign-in would never help.
    expect(tabProblem([failure('SESSION'), failure('PROTOCOL')]).kind).toBe('PROTOCOL');
    expect(tabProblem([failure('BAD_REQUEST'), failure('SESSION')]).kind).toBe('BAD_REQUEST');
  });

  it('a missing preview says why', () => {
    expect(previewProblemText('NO_PHOTOS_TAB')).toBe('Preview unavailable: open Google Photos');
    expect(previewProblemText('SESSION')).toBe('Preview unavailable: Google Photos is signed out');
    expect(previewProblemText('PROTOCOL')).toBe('Preview unavailable: Photo Cleaner needs an update');
    expect(previewProblemText('PREVIEW_UNAVAILABLE')).toBe('Preview unavailable');
    expect(previewProblemText(null)).toBe('Preview unavailable');
  });

  it("Google's details are logged and kept for a support request, without addresses or IDs", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const problem = logGoogleProblem(analysisWhere('preview'), {
      kind: 'PROTOCOL',
      message: 'Cannot read AF1QipNabcdefghijklmnopqrstuvwxyz0123456789ABCDE at https://lh3.googleusercontent.com/pw/ABC=w224',
      httpStatus: 400,
    });
    expect(problem).toEqual({ where: 'analysis: preview', kind: 'PROTOCOL', message: 'Cannot read … at …', rpcCode: null, httpStatus: 400 });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/AF1Qip|googleusercontent/);
    expect(logGoogleProblem(ACCOUNT_CHECK, { kind: 'PROTOCOL', message: 'Signed in as someone.private@example.com' })).toMatchObject({ where: 'account check', message: 'Signed in as …' });
    warn.mockRestore();
    // The fixed messages stay readable.
    expect(googleProblemLine({ where: 'scan: library', kind: 'PROTOCOL', message: 'Parser item count differs from raw item count', rpcCode: null, httpStatus: null }))
      .toBe('For support: scan: library · PROTOCOL · Parser item count differs from raw item count');
    expect(googleProblemLine({ where: 'analysis: library', kind: 'RPC_ERROR', message: 'RPC lcxiM returned error code 3', rpcCode: 3, httpStatus: null }))
      .toBe('For support: analysis: library · RPC_ERROR · RPC lcxiM returned error code 3 · code 3');
  });

  it('usage statistics get fixed codes only: the feature and stage, what Google did, which request and its code (2026-12-10)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent: { event: unknown; receipt?: string }[] = [];
    vi.spyOn(usage, 'emitUsage').mockImplementation((event, receipt) => void sent.push({ event, receipt }));
    const diagnostic = { rpcId: 'Z5xsfc', at: [0, 3], answer: [['s:12']], focus: null, envelope: null, cause: 'Cannot read albums of someone@example.com' };
    logGoogleProblem(scanWhere('album list'), { kind: 'PROTOCOL', message: 'Album row 3 has no key; seen at https://photos.google.com/album/AF1QipXYZ', diagnostic });
    expect(sent).toEqual([
      { event: { name: 'feature_failed', params: { feature: 'scan', reason: 'google_changed' } }, receipt: undefined },
      {
        event: { name: 'google_problem', params: { feature: 'scan', stage: 'scan_album_list', problem_kind: 'changed', request: 'Z5xsfc', status_code: 0 } },
        receipt: `google:scan:scan_album_list:changed:Z5xsfc:0:${Math.floor(Date.now() / 86_400_000)}`,
      },
    ]);
    // Nothing of the message, the parser's path, the answer or the account.
    expect(JSON.stringify(sent)).not.toMatch(/Album row|someone|AF1Qip|s:12|0,3/);
    for (const { event } of sent) expect(checkedUsage(event)).toEqual(event);
  });

  it.each([
    [scanWhere('library'), { kind: 'RPC_ERROR', message: 'RPC lcxiM returned error code 3', rpcCode: 3, diagnostic: { rpcId: 'lcxiM' } }, { feature: 'scan', stage: 'scan_library', problem_kind: 'error_code', request: 'lcxiM', status_code: 3 }],
    [scanWhere('session check'), { kind: 'PROTOCOL', message: 'x' }, { feature: 'scan', stage: 'account_check', problem_kind: 'changed', request: 'none', status_code: 0 }],
    [scanWhere('Google’s screenshots'), { kind: 'PROTOCOL', message: 'x', diagnostic: { rpcId: 'yQelMe' } }, { feature: 'scan', stage: 'scan_screenshots', problem_kind: 'changed', request: 'yQelMe', status_code: 0 }],
    [analysisWhere('preview'), { kind: 'BAD_REQUEST', message: 'x', httpStatus: 400 }, { feature: 'analysis', stage: 'analysis_preview', problem_kind: 'refused', request: 'none', status_code: 400 }],
    [trashWhere('moveToTrash'), { kind: 'PROTOCOL', message: 'x', diagnostic: { rpcId: TRASH_REQUEST } }, { feature: 'trash', stage: 'trash_send', problem_kind: 'changed', request: 'trash_write', status_code: 0 }],
    [trashWhere('restoreFromTrash'), { kind: 'PROTOCOL', message: 'x' }, { feature: 'trash', stage: 'trash_restore', problem_kind: 'changed', request: 'none', status_code: 0 }],
    [trashWhere('list'), { kind: 'PROTOCOL', message: 'x', diagnostic: { rpcId: 'zy0IHe' } }, { feature: 'trash', stage: 'trash_list', problem_kind: 'changed', request: 'zy0IHe', status_code: 0 }],
    // Was counted as the trash's before 2026-12-10.
    [ACCOUNT_CHECK, { kind: 'SESSION', message: 'x', maybeGoogleChange: true }, { feature: 'account', stage: 'account_check', problem_kind: 'unclear_sign_in', request: 'none', status_code: 0 }],
    [previewWhere('Categories viewer'), { kind: 'PROTOCOL', message: 'x' }, { feature: 'categories', stage: 'review_preview', problem_kind: 'changed', request: 'none', status_code: 0 }],
    [previewWhere('Search'), { kind: 'PROTOCOL', message: 'x' }, { feature: 'search', stage: 'review_preview', problem_kind: 'changed', request: 'none', status_code: 0 }],
    [previewWhere('Duplicates viewer'), { kind: 'PROTOCOL', message: 'x' }, { feature: 'duplicates', stage: 'review_preview', problem_kind: 'changed', request: 'none', status_code: 0 }],
    // A request id from no fixed list, or a code out of range, is sent as none and 0.
    [ACCOUNT_CHECK, { kind: 'PROTOCOL', message: 'x', httpStatus: 12345, diagnostic: { rpcId: 'someone@example.com' } }, { feature: 'account', stage: 'account_check', problem_kind: 'changed', request: 'none', status_code: 0 }],
  ] as [GoogleWhere, OpError, Record<string, unknown>][])('%o: %o', (where, error, params) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent: unknown[] = [];
    vi.spyOn(usage, 'emitUsage').mockImplementation((event) => void sent.push(event));
    logGoogleProblem(where, error);
    expect(sent).toContainEqual({ name: 'google_problem', params });
    expect(sent).toContainEqual({ name: 'feature_failed', params: expect.objectContaining({ feature: params.feature }) });
    for (const event of sent) expect(checkedUsage(event)).toEqual(event);
  });

  it('a sign-out that may be a change of Google’s is logged and reported; a plain sign-out is not', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent: unknown[] = [];
    vi.spyOn(usage, 'emitUsage').mockImplementation((event) => void sent.push(event));
    noteUnclearSignIn(scanWhere('library'), new SourceError('SESSION', 'signed out'));
    expect(sent).toEqual([]);
    noteUnclearSignIn(scanWhere('library'), new SourceError('SESSION', 'unsure', null, null, null, null, true));
    expect(sent).toContainEqual({ name: 'google_problem', params: { feature: 'scan', stage: 'scan_library', problem_kind: 'unclear_sign_in', request: 'none', status_code: 0 } });
    expect(waitingForPhotosText(new SourceError('SESSION', 'unsure', null, null, null, null, true))).toBe(
      'Google Photos looks signed out, or Google changed something. If it is signed out, sign in again at photos.google.com; if not, check for a Photo Cleaner update. The scan continues by itself once it can.',
    );
    expect(waitingForPhotosText(new SourceError('SESSION', 'signed out'))).toBe('Google Photos is signed out. Sign in again at photos.google.com; the scan continues by itself.');
  });

  it('a Google Photos tab open but not responding is said as such, not as a closed one (2026-12-10)', () => {
    expect(waitingForPhotosText(new SourceError(TAB_NOT_RESPONDING.kind, TAB_NOT_RESPONDING.message))).toBe(
      'The Google Photos tab is not responding. Reload it, or close it and open photos.google.com again; the scan continues by itself.',
    );
    expect(waitingForPhotosText(new SourceError('NO_PHOTOS_TAB', 'Open photos.google.com, signed in to the account being scanned.'))).toBe(
      'Google Photos was closed. Open photos.google.com, signed in to this account; the scan continues by itself.',
    );
  });

  it('only messages written for the user are shown as they are; anything else gets the plain fallback', () => {
    expect(plainMessage(new PlainError('Free up some space, then resume.'), 'fallback')).toBe('Free up some space, then resume.');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(plainMessage(new DOMException('QuotaExceededError'), 'Something went wrong.')).toBe('Something went wrong.');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
