// What users choose about photos (docs/categories-tab.md, "The choices store"): one generic store, not a table
// per feature, so choices can grow into learning from them. Append-only: choosing again adds a record, and the
// latest record per photo and place counts. Local only; erased with "Erase Photo Cleaner's data".

import { CHANGES_CHANNEL } from '../shared/constants';
import { committed, openDatabase, request, STORES } from '../shared/db';
import type { MediaKey } from '../../shared/ids';

/**
 * keep: "never offer this photo for the trash" (Keep, in any tab; shared/kept.ts reads it); unkeep: Stop keeping;
 * trashed: trashed from a category or tag. setAside ("doesn't belong here") and putBack are no longer written (Doesn't
 * belong became Keep, 2026-12-08): those already saved count as keeps (shared/kept.ts).
 */
export type ChoiceKind = 'setAside' | 'putBack' | 'trashed' | 'keep' | 'unkeep';

/** Where a keep or a stop keeping was chosen: on a Clutter page (its category, as for a set-aside), or in a Duplicates group. */
export type KeepContext =
  | { tab: 'clutter'; place: string; list: string; where: 'review' | 'viewer' }
  | { tab: 'duplicates'; groupId: string };

/** Where a set-aside or put-back was chosen. */
export interface PlaceContext {
  /** The category's or the tag's id ([HARD_TO_SAY] included): the choice counts there only. */
  place: string;
  /** The shipped list's version then ([listVersion]). */
  list: string;
  /** On the category's review page, or in its fold's preview (the viewer opened from it). */
  where: 'review' | 'preview';
}

/** A trashing from a category or tag: its batch (the trash queue's decision) and the category's name then. */
export interface TrashedContext {
  place: string;
  list: string;
  label: string;
  decisionId: number;
}

/** Each kind's context, typed; the stored record keeps it as given. */
export interface ChoiceContexts {
  setAside: PlaceContext;
  putBack: PlaceContext;
  trashed: TrashedContext;
  keep: KeepContext;
  unkeep: KeepContext;
}

/** One choice; [context] is typed by [kind]. */
export type NewChoice = { [K in ChoiceKind]: { mediaKey: MediaKey; kind: K; atMs: number; context: ChoiceContexts[K] } }[ChoiceKind];

export type Choice = NewChoice & { id: number; account: string };

/** The category's name when each batch was trashed, by its decision id. */
export function trashedLabels(choices: readonly Choice[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const c of choices) if (c.kind === 'trashed') out.set(c.context.decisionId, c.context.label);
  return out;
}

/**
 * The photos set aside now, by place: for each photo and place, its latest set-aside or put-back (by id, the order
 * they were made in) decides. Only the records saved before Keep (shared/kept.ts carries them over).
 */
export function setAsideByPlace(choices: readonly Choice[]): Map<string, Set<MediaKey>> {
  const latest = new Map<string, Choice>();
  for (const c of [...choices].sort((a, b) => a.id - b.id)) {
    if (c.kind === 'setAside' || c.kind === 'putBack') latest.set(`${c.context.place}\n${c.mediaKey}`, c);
  }
  const out = new Map<string, Set<MediaKey>>();
  for (const c of latest.values()) {
    if (c.kind !== 'setAside') continue;
    const set = out.get(c.context.place) ?? new Set<MediaKey>();
    set.add(c.mediaKey);
    out.set(c.context.place, set);
  }
  return out;
}

export class IndexedDbChoicesStore {
  private db: Promise<IDBDatabase> | null = null;
  private changes: BroadcastChannel | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private database(): Promise<IDBDatabase> {
    this.db ??= openDatabase(this.factory, () => (this.db = null)).catch((error: unknown) => {
      this.db = null;
      throw error;
    });
    return this.db;
  }

  /** Saves [choices] together, in their order. */
  async record(account: string, choices: readonly NewChoice[]): Promise<void> {
    if (choices.length === 0) return;
    const tx = (await this.database()).transaction([STORES.choices], 'readwrite');
    for (const c of choices) tx.objectStore(STORES.choices).add({ ...c, account });
    await committed(tx);
    this.changes ??= new BroadcastChannel(CHANGES_CHANNEL);
    this.changes.postMessage({ kind: 'choices-changed', account });
  }

  /** Every choice [account] made, oldest first. */
  async all(account: string): Promise<Choice[]> {
    const tx = (await this.database()).transaction([STORES.choices], 'readonly');
    const all = await request(tx.objectStore(STORES.choices).index('account').getAll(account) as IDBRequest<Choice[]>);
    return all.sort((a, b) => a.id - b.id);
  }
}
