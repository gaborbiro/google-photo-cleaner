// What the background page makes of the service worker's reply to one operation in a Google Photos tab.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPageOp } from '../../src/app/shared/pageOps';

function replies(reply: unknown) {
  const sendMessage = vi.fn().mockResolvedValue(reply);
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  return sendMessage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('one operation in a Google Photos tab', () => {
  it('asks the service worker for it and gives its result', async () => {
    const sendMessage = replies({ ok: true, data: { items: [] } });
    expect(await runPageOp('acc1', 'listLibraryPage', { pageToken: 't' })).toEqual({ ok: true, data: { items: [] } });
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'app-run-op', account: 'acc1', op: 'listLibraryPage', params: { pageToken: 't' } });
  });

  it('no answer at all (the service worker went away) is a passing failure', async () => {
    replies(undefined);
    expect(await runPageOp('acc1', 'moveToTrash', {})).toEqual({ ok: false, error: { kind: 'TRANSIENT', message: 'No answer from the extension' } });
  });

  it('a request the service worker could not handle throws, saying why', async () => {
    replies({ error: 'Something went wrong inside the extension.' });
    await expect(runPageOp('acc1', 'status', {})).rejects.toThrow('The extension could not run "status": Something went wrong inside the extension.');
  });

  it('an answer that is no result throws', async () => {
    replies({ ok: false, error: { kind: 'NOT_A_KIND', message: 'x' } });
    await expect(runPageOp('acc1', 'status', {})).rejects.toThrow('its answer could not be read');
  });
});
