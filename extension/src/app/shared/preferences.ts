// The user's choices, per Google account: which kinds of photo are never trashed, and how many new
// photos Photo Cleaner's own check for new photos analyses by itself. Saved in the browser database;
// a change is announced to every open surface.

import { CHANGES_CHANNEL } from './constants';
import { committed, openDatabase, request, STORES } from './db';

/** Which kinds of photo are protected (never trashed). Photos of unknown status always are. */
export interface ProtectionChoices {
  favourites: boolean;
  albums: boolean;
  archived: boolean;
}

/** As the desktop app has always worked: everything protected. */
export const ALL_PROTECTED: ProtectionChoices = { favourites: true, albums: true, archived: true };

/**
 * At most this many new photos are analysed by themselves after Photo Cleaner's own check for new photos (at full
 * speed, on the graphics card); with more, they wait for Check for new photos on the Scan tab. The user can change it.
 */
export const AUTO_ANALYSIS_LIMIT = 300;
/** The most the limit may be set to: about five hours of analysis on a fast graphics card. */
export const AUTO_ANALYSIS_LIMIT_MAX = 100_000;

/** The limit as typed in Settings ("1,500" too): a whole number from 0 to [AUTO_ANALYSIS_LIMIT_MAX], or null when it isn't one. */
export function parseAutoAnalysisLimit(text: string): number | null {
  const digits = text.trim().replace(/[,\s]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const limit = Number(digits);
  return limit <= AUTO_ANALYSIS_LIMIT_MAX ? limit : null;
}

interface SavedPreferences {
  account: string;
  protection?: ProtectionChoices;
  /** See [AUTO_ANALYSIS_LIMIT]; absent until the user changes it. */
  autoAnalysisLimit?: number;
}

export class IndexedDbPreferences {
  private db: Promise<IDBDatabase> | null = null;
  private changes: BroadcastChannel | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private database(): Promise<IDBDatabase> {
    // Opened again on the next call after a failed open (an upgrade blocked by an older page) or
    // after the connection closed (a newer version took over, or the data was erased).
    this.db ??= openDatabase(this.factory, () => (this.db = null)).catch((error: unknown) => {
      this.db = null;
      throw error;
    });
    return this.db;
  }

  private async saved(account: string): Promise<SavedPreferences | null> {
    const tx = (await this.database()).transaction(STORES.preferences, 'readonly');
    return (await request(tx.objectStore(STORES.preferences).get(account) as IDBRequest<SavedPreferences | undefined>)) ?? null;
  }

  /** Changes some of the account's choices, keeping the others. */
  private async change(account: string, change: Omit<SavedPreferences, 'account'>): Promise<void> {
    const tx = (await this.database()).transaction(STORES.preferences, 'readwrite');
    const store = tx.objectStore(STORES.preferences);
    const saved = (await request(store.get(account) as IDBRequest<SavedPreferences | undefined>)) ?? { account };
    store.put({ ...saved, ...change, account } satisfies SavedPreferences);
    await committed(tx);
    this.changes ??= new BroadcastChannel(CHANGES_CHANNEL);
    this.changes.postMessage({ kind: 'preferences-changed', account });
  }

  /** The account's protection choices; everything protected until the user changes it. */
  async protection(account: string): Promise<ProtectionChoices> {
    return (await this.saved(account))?.protection ?? ALL_PROTECTED;
  }

  async setProtection(account: string, protection: ProtectionChoices): Promise<void> {
    await this.change(account, { protection });
  }

  /** How many new photos the automatic check analyses by itself; [AUTO_ANALYSIS_LIMIT] until the user changes it. */
  async autoAnalysisLimit(account: string): Promise<number> {
    return (await this.saved(account))?.autoAnalysisLimit ?? AUTO_ANALYSIS_LIMIT;
  }

  async setAutoAnalysisLimit(account: string, limit: number): Promise<void> {
    if (!Number.isInteger(limit) || limit < 0 || limit > AUTO_ANALYSIS_LIMIT_MAX) throw new Error(`Not a limit for the automatic analysis: ${limit}`);
    await this.change(account, { autoAnalysisLimit: limit });
  }
}
