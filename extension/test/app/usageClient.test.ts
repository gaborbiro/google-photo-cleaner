import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../src/app/shared/usage', async (original) => ({
  ...await original<typeof import('../../src/app/shared/usage')>(),
  USAGE_CONFIG: { measurementId: 'G-TEST123', apiSecret: 'test_secret_only', debug: true },
}));

let send: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  send = vi.fn().mockResolvedValue(true);
  vi.stubGlobal('chrome', { runtime: { sendMessage: send } });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('configured producers pass events on before an answer (the worker keeps them, unsent), nothing after a no, and attach the current consent epoch', async () => {
  const client = await import('../../src/app/shared/usageClient');
  const { IndexedDbUsageStore } = await import('../../src/app/shared/usageStore');
  const { UsageSender } = await import('../../src/app/shared/usageSender');
  const store = new IndexedDbUsageStore(indexedDB);
  const sender = new UsageSender(store, null);
  await client.refreshUsageConsent();
  client.emitUsage({ name: 'scan_started', params: {} });
  expect(send).toHaveBeenCalledExactlyOnceWith({ kind: 'app-usage-event', input: {
    event: { name: 'scan_started', params: {} }, epoch: '', atMs: expect.any(Number), receipt: undefined, engagementMs: undefined,
  } });
  const state = await sender.consent('yes');
  await client.refreshUsageConsent();
  expect(send).toHaveBeenCalledOnce(); // the page never sends again what the worker kept
  client.emitUsage({ name: 'scan_started', params: {} }, 'local-only-key');
  expect(send).toHaveBeenLastCalledWith({ kind: 'app-usage-event', input: {
    event: { name: 'scan_started', params: {} }, epoch: state.epoch, atMs: expect.any(Number), receipt: 'local-only-key', engagementMs: undefined,
  } });
  await sender.consent('no');
  await client.refreshUsageConsent();
  client.emitUsage({ name: 'scan_started', params: {} });
  expect(send).toHaveBeenCalledTimes(2);
});

it('a stopped or restarting worker cannot turn a producer error into an application error', async () => {
  const client = await import('../../src/app/shared/usageClient');
  const { IndexedDbUsageStore } = await import('../../src/app/shared/usageStore');
  const { UsageSender } = await import('../../src/app/shared/usageSender');
  await new UsageSender(new IndexedDbUsageStore(indexedDB), null).consent('yes');
  await client.refreshUsageConsent();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  send.mockImplementation(() => { throw new Error('worker stopped'); });
  expect(() => client.emitUsage({ name: 'scan_started', params: {} })).not.toThrow();
  send.mockRejectedValue(new Error('Could not establish connection'));
  client.emitUsage({ name: 'scan_started', params: {} });
  await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
  // Logged, with a fixed text: never the event.
  for (const [text] of warn.mock.calls) expect(text).toBe('Photo Cleaner: a usage event could not reach the background page');
  expect(JSON.stringify(warn.mock.calls)).not.toContain('scan_started');
  warn.mockRestore();
});

it('the worker\'s own hand-off that throws is logged, not thrown into the product', async () => {
  const client = await import('../../src/app/shared/usageClient');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  client.bindUsageEmitter(() => { throw new Error('launches failed'); });
  expect(() => client.emitUsage({ name: 'scan_started', params: {} })).not.toThrow();
  expect(warn).toHaveBeenCalledExactlyOnceWith('Photo Cleaner: a usage event could not be handed to the sender', expect.any(Error));
  warn.mockRestore();
});

it('a usage choice that cannot be read turns reporting off on the page, said once rather than on every event', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { IndexedDbUsageStore } = await import('../../src/app/shared/usageStore');
  const read = vi.spyOn(IndexedDbUsageStore.prototype, 'get').mockRejectedValue(new Error('database blocked'));
  const client = await import('../../src/app/shared/usageClient');
  await client.refreshUsageConsent();
  await client.refreshUsageConsent();
  for (let i = 0; i < 3; i++) client.emitUsage({ name: 'scan_started', params: {} });
  expect(send).not.toHaveBeenCalled(); // off: nothing is passed on, not even to be kept
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    'Photo Cleaner: could not read the usage choice; no usage events from this page until it can be read', expect.any(Error));
  // Once it can be read again, reporting is back, and a later failure is said again.
  read.mockRestore();
  await client.refreshUsageConsent();
  client.emitUsage({ name: 'scan_started', params: {} });
  expect(send).toHaveBeenCalledOnce();
  vi.spyOn(IndexedDbUsageStore.prototype, 'get').mockRejectedValue(new Error('database blocked'));
  await client.refreshUsageConsent();
  expect(warn).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});
