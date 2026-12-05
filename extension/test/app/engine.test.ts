// The background page, where scans and analyses run, is an offscreen document: Chrome gives it only
// runtime messaging. Anything else it touches throws, the page stops before it runs a single job,
// and every scan sits at "Scanning" with nothing read (as with getManifest in 0.4.33).

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_STARTED_KEY } from '../../src/app/shared/constants';
import { ALIVE_EVERY_MS, jobId, startScanJob } from '../../src/app/shared/job';
import { IndexedDbReviewStore } from '../../src/app/duplicates/reviewStore';
import { IndexedDbInventoryStore } from '../../src/app/scan/inventoryStore';
import { IndexedDbProblemLog } from '../../src/app/shared/problemLog';
import { IndexedDbJobStore } from '../../src/app/shared/store';
import type { OpResult, PageOp } from '../../src/shared/protocol';
import { fakeDedupKey, fakeItem, FakeGoogle, FakePhotos, NOW, scan } from './fakes';

// The AI model isn't needed to start, nor for a scan.
vi.mock('../../src/app/ai/embedder', () => ({
  TransformersEmbedder: class {},
  decodePreview: async () => { throw new Error('not used'); },
}));
vi.mock('../../src/app/ai/faceModel', () => ({
  findFacesInPixels: async () => { throw new Error('not used'); },
}));

/** What Chrome gives an offscreen document: runtime messaging. Reaching for anything else fails, as in Chrome. */
const MESSAGING = new Set(['id', 'getURL', 'sendMessage', 'onMessage', 'connect', 'onConnect']);

function offscreenChrome(answer: (message: { kind: string; account?: string; op?: PageOp; params?: Record<string, unknown> }) => unknown) {
  const runtime: Record<string, unknown> = {
    id: 'photo-cleaner',
    getURL: (path: string) => `chrome-extension://photo-cleaner/${path}`,
    sendMessage: vi.fn(async (message: { kind: string; account?: string; op?: PageOp; params?: Record<string, unknown> }) => answer(message)),
    onMessage: { addListener: () => {} },
    connect: () => { throw new Error('not used'); },
    onConnect: { addListener: () => {} },
  };
  const strict = new Proxy(runtime, {
    get(target, name) {
      if (typeof name === 'string' && !MESSAGING.has(name)) throw new TypeError(`chrome.runtime.${name} is not available in an offscreen document`);
      return target[name as string];
    },
  });
  return { chrome: new Proxy({ runtime: strict }, {
    get(target, name) {
      if (name !== 'runtime') throw new TypeError(`chrome.${String(name)} is not available in an offscreen document`);
      return target.runtime;
    },
  }), sendMessage: runtime['sendMessage'] as ReturnType<typeof vi.fn> };
}

let generation = 0;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  // Each test's background page hears only its own test's saved changes (Node's channels span the file).
  const scope = ++generation;
  vi.stubGlobal('BroadcastChannel', class extends BroadcastChannel {
    constructor(name: string) {
      super(`${name}#${scope}`);
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sentKinds = (sendMessage: ReturnType<typeof vi.fn>) => sendMessage.mock.calls.map(([m]) => (m as { kind: string; op?: string }).op ?? (m as { kind: string }).kind);

describe('the background page', () => {
  it('starts with only what Chrome gives an offscreen document, and asks to be closed with nothing to run', async () => {
    const { chrome, sendMessage } = offscreenChrome(() => undefined);
    vi.stubGlobal('chrome', chrome);
    await import('../../src/app/engine/main');
    await vi.waitFor(() => expect(sentKinds(sendMessage)).toEqual(['app-engine-idle']), { timeout: 3_000 });
  });

  it('runs a scan there: one that stops on a changed answer is saved as stopped, with its problem kept, before it asks to be closed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const jobs = new IndexedDbJobStore(indexedDB);
    await jobs.update(jobId('library-scan', 'account-a'), () => startScanJob('account-a', Date.now()));
    const { chrome, sendMessage } = offscreenChrome((message): OpResult | undefined => {
      if (message.kind !== 'app-run-op') return undefined;
      if (message.op === 'status') return { ok: true, data: { accountFingerprint: 'account-a' } };
      return { ok: false, error: { kind: 'PROTOCOL', message: 'Library page is not an array', diagnostic: { rpcId: 'lcxiM', at: null, answer: { k1: 's:6' }, focus: null, envelope: null, cause: null } } };
    });
    vi.stubGlobal('chrome', chrome);
    await import('../../src/app/engine/main');
    await vi.waitFor(async () => expect(await jobs.get(jobId('library-scan', 'account-a'))).toMatchObject({ status: 'failed' }), { timeout: 5_000 });
    const sent = () => sentKinds(sendMessage);
    await vi.waitFor(() => expect(sent().lastIndexOf('app-engine-idle')).toBeGreaterThan(sent().indexOf('listLibraryPage')), { timeout: 3_000 });
    // (It also says it is idle each time a saved change finds nothing new to run; the service worker closes it only with no job running.)
    expect(sent().filter((kind) => kind !== 'app-engine-idle')).toEqual(['status', 'listLibraryPage']);
    expect(await new IndexedDbProblemLog(indexedDB).recent(Date.now())).toMatchObject([{
      where: 'scan: library', kind: 'PROTOCOL', version: '0.0.0-test', request: { op: 'listLibraryPage', sent: [] }, answer: { rpcId: 'lcxiM', answer: { k1: 's:6' } },
    }]);
    // And the run's numbers, with how it ended.
    await vi.waitFor(async () => expect(await new IndexedDbProblemLog(indexedDB).recentRuns(Date.now())).toMatchObject([{
      type: 'run', outcome: 'failed', version: '0.0.0-test',
      stats: { stage: 'library read', listings: { 'session check': { pages: 1 }, library: { pages: 0 } } },
    }]));
    expect(warn).toHaveBeenCalled();
  }, 10_000);

  it('runs queued trash work without a review tab and closes only after Google confirms it', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    await scan(new FakePhotos([fakeItem(0), fakeItem(1)]), new IndexedDbInventoryStore(indexedDB));
    const review = new IndexedDbReviewStore(indexedDB);
    await review.recordDecision('account-a', 'group-a', 'APPROVED', [{ mediaKey: 'lib-1', dedupKey: fakeDedupKey(1) }], ['lib-0', 'lib-1'], NOW);
    const google = new FakeGoogle();
    const { chrome, sendMessage } = offscreenChrome((message) => {
      if (message.kind !== 'app-run-op') return undefined;
      return google.run(message.account!, message.op!, message.params ?? {});
    });
    vi.stubGlobal('chrome', chrome);

    await import('../../src/app/engine/main');

    await vi.waitFor(async () => expect(await review.jobs('account-a', ['COMPLETED'])).toHaveLength(1), { timeout: 5_000 });
    expect(google.changes()).toEqual([`moveToTrash: ${fakeDedupKey(1)}`]);
    expect(google.trash).toEqual(new Set([fakeDedupKey(1)]));
    await vi.waitFor(() => expect(sentKinds(sendMessage).at(-1)).toBe('app-engine-idle'), { timeout: 5_000 });
  }, 10_000);

  it('says it has started, and while a request takes long, keeps saying the job is in hand', async () => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    const jobs = new IndexedDbJobStore(indexedDB);
    await jobs.update(jobId('library-scan', 'account-a'), () => startScanJob('account-a', 1_000));
    const { chrome, sendMessage } = offscreenChrome((message) => {
      if (message.kind !== 'app-run-op') return undefined;
      if (message.op === 'status') return { ok: true, data: { accountFingerprint: 'account-a' } };
      return new Promise(() => {}); // Google takes its time
    });
    vi.stubGlobal('chrome', chrome);
    await import('../../src/app/engine/main');
    expect((globalThis as Record<string, unknown>)[ENGINE_STARTED_KEY]).toBe(true);
    await vi.waitFor(() => expect(sentKinds(sendMessage)).toContain('listLibraryPage'), { timeout: 3_000 });
    expect((await jobs.get(jobId('library-scan', 'account-a')))?.aliveAtMs).toBeUndefined();
    vi.advanceTimersByTime(ALIVE_EVERY_MS);
    await vi.waitFor(async () => expect((await jobs.get(jobId('library-scan', 'account-a')))?.aliveAtMs).toBeGreaterThan(1_000));
    vi.useRealTimers();
  });
});
