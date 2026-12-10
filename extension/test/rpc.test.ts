import { describe, expect, it } from 'vitest';
import { callRpc, decodeEnvelope, NO_SIGNS, OpFailure, readSessionTokens, signInFrom, type Fetcher, type SignInSigns } from '../src/page/rpc';
import { envelope, errorEnvelope } from './fixtures';

const tokens = { at: 'AT_TOKEN', fSid: '123', bl: 'boq', path: '/_/PhotosUi/', account: 'someone@example.com' };

function kindOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof OpFailure) return error.error.kind;
    throw error;
  }
  return 'NO_ERROR';
}

async function kindOfAsync(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof OpFailure) return error.error.kind;
    throw error;
  }
  return 'NO_ERROR';
}

function respond(status: number, body: string, extra: Partial<Response> = {}): Fetcher {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    url: 'https://photos.google.com/_/PhotosUi/data/batchexecute',
    text: async () => body,
    ...extra,
  }) as Response;
}

describe('decodeEnvelope', () => {
  it('returns the payload for the requested rpc', () => {
    expect(decodeEnvelope('lcxiM', envelope('lcxiM', [[1, 2], 'tok']))).toEqual([[1, 2], 'tok']);
  });

  it('maps error codes to failure kinds', () => {
    expect(kindOf(() => decodeEnvelope('lcxiM', errorEnvelope('lcxiM', 16)))).toBe('SESSION');
    expect(kindOf(() => decodeEnvelope('lcxiM', errorEnvelope('lcxiM', 8)))).toBe('RATE_LIMIT');
    expect(kindOf(() => decodeEnvelope('lcxiM', errorEnvelope('lcxiM', 14)))).toBe('TRANSIENT');
    expect(kindOf(() => decodeEnvelope('lcxiM', errorEnvelope('lcxiM', 3)))).toBe('RPC_ERROR');
  });

  it('treats an HTML page as a lost session', () => {
    expect(kindOf(() => decodeEnvelope('lcxiM', '<!DOCTYPE html><html>sign in</html>'))).toBe('SESSION');
  });

  it('reports a missing envelope or one for another rpc as a protocol failure', () => {
    expect(kindOf(() => decodeEnvelope('lcxiM', ")]}'\n\n[]"))).toBe('PROTOCOL');
    expect(kindOf(() => decodeEnvelope('lcxiM', envelope('Z5xsfc', [])))).toBe('PROTOCOL');
  });

  it('reports an empty body as transient', () => {
    expect(kindOf(() => decodeEnvelope('lcxiM', ''))).toBe('TRANSIENT');
  });
});

describe('callRpc', () => {
  it('classifies HTTP failures', async () => {
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', respond(429, '')))).toBe('RATE_LIMIT');
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', respond(503, '')))).toBe('TRANSIENT');
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', respond(401, '')))).toBe('SESSION');
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', respond(400, '')))).toBe('RPC_ERROR');
  });

  it('treats a redirect to sign-in as a lost session', async () => {
    // Valid RPC data prevents the HTML-body fallback from masking a broken redirect check.
    const fetcher = respond(200, envelope('lcxiM', [null, null]), { redirected: true, url: 'https://accounts.google.com/ServiceLogin' });
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', fetcher))).toBe('SESSION');
  });

  it('treats a network error as transient', async () => {
    const fetcher: Fetcher = async () => { throw new TypeError('Failed to fetch'); };
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', fetcher))).toBe('TRANSIENT');
  });

  it('treats a connection lost while the answer comes in as transient, not as a changed answer', async () => {
    const fetcher = respond(200, '', { text: async () => { throw new TypeError('network error'); } });
    expect(await kindOfAsync(callRpc('lcxiM', [], tokens, '/', fetcher))).toBe('TRANSIENT');
  });

  it('posts to the batchexecute endpoint of the signed-in path', async () => {
    let seenUrl = '';
    let seenRequest: RequestInit = {};
    const fetcher: Fetcher = async (url, init) => {
      seenUrl = url;
      seenRequest = init;
      return respond(200, envelope('lcxiM', [null, null]))(url, {});
    };
    await callRpc('lcxiM', [null], tokens, '/photos', fetcher);
    expect(seenUrl.startsWith('https://photos.google.com/_/PhotosUi/data/batchexecute?rpcids=lcxiM')).toBe(true);
    expect(seenRequest).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(seenRequest.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' });
    const form = new URLSearchParams(String(seenRequest.body));
    expect(form.get('at')).toBe('AT_TOKEN');
    expect(JSON.parse(form.get('f.req')!)).toEqual([[['lcxiM', '[null]', null, 'generic']]]);
    const query = new URL(seenUrl).searchParams;
    expect(query.get('source-path')).toBe('/photos');
    expect(query.get('f.sid')).toBe('123');
    expect(query.get('bl')).toBe('boq');
  });
});

describe('readSessionTokens', () => {
  it('reports missing page data as a session problem when nothing else on the page says it is signed in', () => {
    expect(kindOf(() => readSessionTokens(undefined))).toBe('SESSION');
    expect(kindOf(() => readSessionTokens({ SNlM0e: '', FdrFJe: '1', cfb2h: 'b', eptZe: '/', oPEP7c: 'x' }))).toBe('SESSION');
  });

  it('asks the page for other signs only when a value is missing', () => {
    let asked = 0;
    expect(readSessionTokens({ SNlM0e: 'AT', FdrFJe: '1', cfb2h: 'b', eptZe: '/', oPEP7c: 'x' }, () => { asked++; return NO_SIGNS; })).toMatchObject({ at: 'AT' });
    expect(asked).toBe(0);
  });

  const failure = (signs: SignInSigns) => {
    try {
      readSessionTokens({ FdrFJe: '1', cfb2h: 'b', eptZe: '/' }, () => signs);
    } catch (error) {
      if (error instanceof OpFailure) return error.error;
    }
    throw new Error('no failure');
  };

  it('a value missing on a page plainly signed in is a change of Google’s; one plainly signed out is a sign-out; otherwise it says both', () => {
    const sign = (accountButton: boolean, signInLink: boolean, sessionCookie: boolean): SignInSigns => ({ accountButton, signInLink, sessionCookie });
    // Signed in: Google's account button, and no sign-in link (the cookie may be there or not).
    for (const s of [sign(true, false, true), sign(true, false, false)]) {
      expect(signInFrom(s)).toBe('signed-in');
      expect(failure(s)).toEqual({ kind: 'PROTOCOL', message: 'Google Photos is signed in, but its page no longer has the session values Photo Cleaner reads (missing: SNlM0e, oPEP7c)' });
    }
    // Signed out: a sign-in link, and neither of the others.
    expect(signInFrom(sign(false, true, false))).toBe('signed-out');
    expect(failure(sign(false, true, false))).toEqual({ kind: 'SESSION', message: 'Google Photos is signed out on this page (missing: SNlM0e, oPEP7c)' });
    // Signs that disagree, or none: both.
    // Google's sign-in cookie alone settles nothing: it is google.com's, there on error pages too (review, 2026-12-10).
    for (const s of [NO_SIGNS, sign(false, false, true), sign(true, true, false), sign(false, true, true), sign(true, true, true)]) {
      expect(signInFrom(s)).toBe('unsure');
      expect(failure(s)).toMatchObject({ kind: 'SESSION', maybeGoogleChange: true });
    }
  });

  it("says Google changed something only on the app's own page: WIZ_global_data there with some values gone, and the account button (review, 2026-12-10)", () => {
    const kindAndFlag = (wiz: Parameters<typeof readSessionTokens>[0], signs: SignInSigns) => {
      try {
        readSessionTokens(wiz, () => signs);
      } catch (error) {
        if (error instanceof OpFailure) return { kind: error.error.kind, maybeGoogleChange: error.error.maybeGoogleChange ?? false };
      }
      throw new Error('no failure');
    };
    const cookieOnly = { accountButton: false, signInLink: false, sessionCookie: true };
    const button = { accountButton: true, signInLink: false, sessionCookie: true };
    const oneMissing = { SNlM0e: 'AT', FdrFJe: '1', cfb2h: 'b', eptZe: '/' };
    // No WIZ_global_data (an error page, one still loading), with the cookie, even with the button: rests and tries again.
    expect(kindAndFlag(undefined, cookieOnly)).toEqual({ kind: 'SESSION', maybeGoogleChange: true });
    expect(kindAndFlag(undefined, button)).toEqual({ kind: 'SESSION', maybeGoogleChange: true });
    // WIZ_global_data with every value gone is no app page either.
    expect(kindAndFlag({}, button)).toEqual({ kind: 'SESSION', maybeGoogleChange: true });
    // A value missing, the cookie, but no account button: unsure.
    expect(kindAndFlag(oneMissing, cookieOnly)).toEqual({ kind: 'SESSION', maybeGoogleChange: true });
    // A value missing and the account button: Google changed its page.
    expect(kindAndFlag(oneMissing, button)).toEqual({ kind: 'PROTOCOL', maybeGoogleChange: false });
  });
  it("never names a value's contents, only Google's names for the missing ones", () => {
    const { message } = failure({ accountButton: true, signInLink: false, sessionCookie: false });
    expect(message).not.toMatch(/AT|someone/);
  });
});
