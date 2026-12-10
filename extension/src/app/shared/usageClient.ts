import { USAGE_CONFIG, type UsageEvent, type UsageSurface } from './usage';
import type { ReviewTab } from './messages';
import { IndexedDbUsageStore } from './usageStore';
import type { UsageState } from './usageStore';
import { CHANGES_CHANNEL } from './constants';

// Optional statistics must never interrupt the product: every failure here is said in the console
// (a fixed text, never the event) and the event is lost.
let snapshot: UsageState | null = null;
let refreshSnapshot: () => Promise<void> = async () => {};
/** Whether "reporting is off on this page" has been said since the choice was last read. */
let saidUnreadable = false;
export function refreshUsageConsent(): Promise<void> { return refreshSnapshot(); }

/** Reads the usage choice for this page and follows its changes; until it can be read, nothing is reported. */
function followConsent(store: IndexedDbUsageStore): void {
  let revision = 0;
  const refresh = async () => {
    const read = ++revision;
    await store.get().then((state) => {
      if (read === revision) { snapshot = state; saidUnreadable = false; }
    }, (error: unknown) => {
      snapshot = null;
      // Said once, not on every event this page then leaves unreported.
      if (saidUnreadable) return;
      saidUnreadable = true;
      console.warn('Photo Cleaner: could not read the usage choice; no usage events from this page until it can be read', error);
    });
  };
  refreshSnapshot = refresh;
  void refresh();
  const channel = new BroadcastChannel(CHANGES_CHANNEL);
  channel.onmessage = (event) => {
    if (event.data?.kind === 'erased') { revision++; snapshot = null; }
    if (event.data?.kind === 'usage-changed') { snapshot = null; void refresh(); }
  };
}
if (USAGE_CONFIG) {
  try {
    followConsent(new IndexedDbUsageStore());
  } catch (error) {
    console.warn('Photo Cleaner: could not follow the usage choice; no usage events from this page', error);
  }
}
let local: ((event: UsageEvent, receipt?: string) => void) | null = null;
/** The worker uses its own sender, rather than sending runtime messages to itself. */
export function bindUsageEmitter(emit: (event: UsageEvent, receipt?: string) => void): void { local = emit; }
/**
 * After a yes, to be sent; before any answer, to be kept on this computer (see [UsageSender]); after a
 * no, nothing. The authoritative worker checks this consent epoch again before keeping or sending.
 */
export function emitUsage(event: UsageEvent, receipt?: string, engagementMs?: number): void {
  if (local) {
    try { local(event, receipt); } catch (error) { console.warn('Photo Cleaner: a usage event could not be handed to the sender', error); }
    return;
  }
  if (!USAGE_CONFIG || !snapshot || snapshot.answer === 'no') return;
  const atMs = Date.now();
  const lost = (error: unknown) => { console.warn('Photo Cleaner: a usage event could not reach the background page', error); };
  try {
    void chrome.runtime.sendMessage({ kind: 'app-usage-event', input: { event, epoch: snapshot.epoch, atMs, receipt, engagementMs } }).catch(lost);
  } catch (error) { lost(error); }
}

export function decisionSource(groupId: string): 'search' | 'duplicates' | 'clutter' {
  return groupId.startsWith('sweep:') ? 'search' : groupId.startsWith('category:') ? 'clutter' : 'duplicates';
}

/** The review tab's usage surface: the Clutter tab is "categories" in the code. */
export function tabSurface(tab: ReviewTab): UsageSurface {
  return tab === 'categories' ? 'clutter' : tab;
}
