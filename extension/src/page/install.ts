// Runs in the photos.google.com page (MAIN world) so requests carry the page's
// own session. Session tokens are read here and never posted anywhere.

import { isReadOp, isWriteOp, type OpResult, type PageRequest, type PageResponse, type WriteOp } from '../shared/protocol';
import { runOp, type PageEnvironment } from './ops';
import type { SignInSigns } from './rpc';

/** Runs a trash operation (trashOps.ts's runWriteOp); passed in only by Photo Cleaner's own page script. */
export type WriteHandler = (env: PageEnvironment, op: WriteOp, params: Record<string, unknown>) => Promise<OpResult>;

declare global {
  interface Window {
    WIZ_global_data?: Record<string, unknown>;
  }
}

export interface PageScriptConfig {
  /** postMessage channel shared with this extension's content script. */
  channel: string;
  /** window property naming the instance that answers; distinct per extension. */
  ownerKey: string;
  /**
   * Adds the signed-in email to "status", for showing which account a panel works on.
   * It is displayed, never stored: stored data is labelled with the account fingerprint.
   */
  exposeAccountEmail?: boolean;
  /**
   * Also answers the trash operations (WRITE_OPS) with this handler. Only Photo Cleaner's page
   * script passes one (a page script without it doesn't even contain them).
   * (Any script in the page could call Google directly anyway: this adds nothing for it.)
   */
  writes?: WriteHandler;
}

/**
 * Whether the page shows Google's account button, a sign-in link and Google's sign-in cookie (only whether they are
 * there: no address, name or cookie value is read). Links are found by where they go, not by their words or styling,
 * so neither the user's language nor a new look changes the answer.
 */
export function readSignInSigns(doc: Document): SignInSigns {
  return {
    accountButton: doc.querySelector('a[href^="https://accounts.google.com/SignOutOptions"]') !== null,
    signInLink: doc.querySelector('a[href^="https://accounts.google.com/ServiceLogin"], a[href^="https://accounts.google.com/signin"], a[href^="https://accounts.google.com/v3/signin"]') !== null,
    sessionCookie: /(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID)=/.test(doc.cookie),
  };
}

/**
 * Answers this extension's requests from the page. After an extension reload the
 * previous page script stays alive in the page. Each injection claims ownership, and
 * older instances stop answering, so a request is never executed twice and never by
 * outdated code.
 */
export function installPageScript({ channel, ownerKey, exposeAccountEmail = false, writes }: PageScriptConfig): void {
  const owners = window as unknown as Record<string, string | undefined>;
  const instanceId = crypto.randomUUID();
  owners[ownerKey] = instanceId;

  const env: PageEnvironment = {
    wiz: () => window.WIZ_global_data,
    signIn: () => readSignInSigns(document),
    sourcePath: () => window.location.pathname,
    fetcher: (url, init) => window.fetch(url, init),
    hidden: () => document.visibilityState === 'hidden',
    sha256Hex: async (text) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    },
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || owners[ownerKey] !== instanceId) return;
    const message = event.data as Partial<PageRequest> | null;
    if (message?.channel !== channel || message.dir !== 'request' || typeof message.id !== 'string') return;
    const id = message.id;
    const params = typeof message.params === 'object' && message.params !== null ? message.params : {};

    const respond = (response: PageResponse) => window.postMessage(response, window.location.origin);
    const op = message.op;
    if (writes && isWriteOp(op)) {
      void writes(env, op, params).then((result) => respond({ channel, dir: 'response', id, result }));
      return;
    }
    if (!isReadOp(op)) {
      respond({ channel, dir: 'response', id, result: { ok: false, error: { kind: 'BAD_REQUEST', message: 'Unknown operation' } } });
      return;
    }
    void runOp(env, op, params).then((result) => {
      const email = window.WIZ_global_data?.['oPEP7c'];
      const withEmail = exposeAccountEmail && op === 'status' && result.ok && typeof email === 'string'
        ? { ok: true as const, data: { ...(result.data as object), accountEmail: email } }
        : result;
      respond({ channel, dir: 'response', id, result: withEmail });
    });
  });
}
