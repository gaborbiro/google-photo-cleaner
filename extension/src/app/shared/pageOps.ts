// One operation in a Google Photos tab signed in to [account]: the service worker picks the tab and
// the page script runs it there. Used by the background page (scans, previews, the real trash), not the screens.

import { isOpResult, type OpResult, type PageOp } from '../../shared/protocol';
import type { AppRequest } from './messages';

/**
 * The operation's result. No answer at all (the service worker went away before replying) is a passing
 * failure. An answer that is no result, such as the service worker's `{ error }` for a request it could
 * not handle, throws, saying why: the callers count a throw as the request being cut off.
 */
export async function runPageOp(account: string, op: PageOp, params: Record<string, unknown>): Promise<OpResult> {
  const request: AppRequest = { kind: 'app-run-op', account, op, params };
  const reply: unknown = await chrome.runtime.sendMessage(request);
  if (reply === undefined) return { ok: false, error: { kind: 'TRANSIENT', message: 'No answer from the extension' } };
  if (isOpResult(reply)) return reply;
  const error = typeof reply === 'object' && reply !== null ? (reply as { error?: unknown }).error : undefined;
  throw new Error(`The extension could not run "${op}": ${typeof error === 'string' ? error : 'its answer could not be read'}`);
}
