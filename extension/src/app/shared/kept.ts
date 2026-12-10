// The photos the user kept ("Kept by you", 2026-12-08): never offered for the trash in any tab, and refused by every
// check before trashing, through the shared rules' KEPT_BY_YOU protection. One account's set, worked out here and only
// here from what is saved already, never stored apart:
// - Duplicates' active decisions: Keep these (K) keeps the group's photos; trashing some of a group keeps the photos
//   left behind (its members less the approved ones). Undoing the decision takes its keeps away with it.
// - The choices store (categories/choices.ts): Keep and Stop keeping, from Clutter or Duplicates; and, carried over,
//   the photos marked "Doesn't belong" before Keep replaced it, each still set aside in some category.
// For a photo with several of these, the latest counts; at the same moment a keep wins.
// Worked out rather than copied into a store of its own: nothing to carry over in a database upgrade (no new version,
// nothing that could be half copied), and an undone decision can't leave a keep behind.

import { setAsideByPlace, type Choice } from '../categories/choices';
import type { ActiveDecision } from '../duplicates/rules';
import type { MediaKey } from '../../shared/ids';

/** Why a photo is kept: Keep in Duplicates, the copy left when the others were trashed there, or Keep in Clutter. */
export type KeptBy = 'duplicatesKeep' | 'leftBehind' | 'clutter';

interface Said {
  atMs: number;
  kept: boolean;
  by: KeptBy | null;
}

/** Every photo kept now, by media key, with why. [decisions]: the active ones (not undone); [choices]: all of them. */
export function keptPhotos(decisions: readonly ActiveDecision[], choices: readonly Choice[]): Map<MediaKey, KeptBy> {
  const latest = new Map<MediaKey, Said>();
  const say = (mediaKey: MediaKey, said: Said) => {
    const before = latest.get(mediaKey);
    if (!before || said.atMs > before.atMs || (said.atMs === before.atMs && said.kept)) latest.set(mediaKey, said);
  };
  for (const d of decisions) {
    if (d.kind === 'KEPT') for (const k of d.members) say(k, { atMs: d.createdAtMs, kept: true, by: 'duplicatesKeep' });
    if (d.kind === 'APPROVED') {
      const trashed = new Set(d.items.map((i) => i.mediaKey));
      for (const k of d.members) if (!trashed.has(k)) say(k, { atMs: d.createdAtMs, kept: true, by: 'leftBehind' });
    }
  }
  // "Doesn't belong" (set aside) in any category, as at the time of its latest set-aside still in force.
  const setAsideAt = new Map<MediaKey, number>();
  for (const [place, keys] of setAsideByPlace(choices)) {
    for (const c of choices) {
      if (c.kind === 'setAside' && c.context.place === place && keys.has(c.mediaKey)) setAsideAt.set(c.mediaKey, Math.max(setAsideAt.get(c.mediaKey) ?? 0, c.atMs));
    }
  }
  for (const [k, atMs] of setAsideAt) say(k, { atMs, kept: true, by: 'clutter' });
  for (const c of [...choices].sort((a, b) => a.id - b.id)) {
    if (c.kind === 'keep') say(c.mediaKey, { atMs: c.atMs, kept: true, by: c.context.tab === 'clutter' ? 'clutter' : 'duplicatesKeep' });
    if (c.kind === 'unkeep') say(c.mediaKey, { atMs: c.atMs, kept: false, by: null });
  }
  const out = new Map<MediaKey, KeptBy>();
  for (const [k, said] of latest) if (said.kept) out.set(k, said.by!);
  return out;
}

/** Where the decisions and choices are read from. */
export interface KeptSources {
  review: { activeDecisions(account: string): Promise<readonly ActiveDecision[]> };
  choices: { all(account: string): Promise<Choice[]> };
}

/** [account]'s kept photos, read now. */
export async function loadKept({ review, choices }: KeptSources, account: string): Promise<Map<MediaKey, KeptBy>> {
  const [decisions, all] = await Promise.all([review.activeDecisions(account), choices.all(account)]);
  return keptPhotos(decisions, all);
}
