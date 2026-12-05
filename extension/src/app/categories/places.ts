// Where each photo goes in the Categories tab (docs/categories-tab.md, "One photo, one category"): exactly one
// category, from the clutter rules' matches (search/clutterAxes.ts), and any number of tags. Users never see
// subjects and settings, only one flat list of categories.

import { phrase } from '../search/clutter';
import { axisOutcome, checkOutcome, neutralPick, type AxisCategory, type AxisMatch, type AxisPick, type PairException } from '../search/clutterAxes';

/** The category of photos that fit no category clearly: always listed last. */
export const HARD_TO_SAY = 'hard-to-say';

/** A photo's place in a category or a tag. */
export interface Membership {
  /** A category's id ([HARD_TO_SAY] for none), or a tag's clutter form's id. */
  id: string;
  /** How sure: larger is surer. A category's lead over what it is measured against; for Hard to say, its best subject's score. */
  sureness: number;
  /** The one description it matched best (the viewer's "Closest match"). */
  closest: string;
}

export interface Place {
  mediaKey: string;
  category: Membership;
  /** The tags it is in (a tag's clutter form counts), in the list's order. */
  tags: Membership[];
}

/**
 * The photo's one category: the one the rules' outcome names when it is clutter or kept; otherwise its best
 * neutral category that counts, the subject's first, then the setting's; otherwise Hard to say. A photo whose best
 * is clutter but doesn't count is Hard to say: nothing doubtful lands in a clutter category, where it would be
 * selected for the trash.
 */
export function placeOf(match: AxisMatch, categories: readonly AxisCategory[], exceptions: readonly PairException[]): Place {
  return { mediaKey: match.mediaKey, category: categoryOf(match, categories, exceptions), tags: tagsOf(match, categories) };
}

function categoryOf(match: AxisMatch, categories: readonly AxisCategory[], exceptions: readonly PairException[]): Membership {
  const outcome = axisOutcome(match, categories, exceptions);
  if (outcome.verdict !== 'none' && outcome.category !== null) {
    const index = outcome.category;
    const pick = [match.subject, match.setting].find((p) => p.best === index || p.keeper?.index === index);
    if (!pick) throw new Error(`The outcome names ${categories[index]!.label}, which neither side picked`);
    // A keeper heard close behind the top: its own description, and how far short of the top it is (0 or less).
    const heard = pick.best !== index ? pick.keeper! : null;
    return heard
      ? { id: categories[index]!.id, sureness: heard.score - pick.score, closest: phrase(categories[index], heard.description) }
      : membership(categories, pick);
  }
  const neutral = neutralPick(match, categories);
  if (neutral) return membership(categories, neutral);
  return { id: HARD_TO_SAY, sureness: match.subject.score, closest: phrase(categories[match.subject.best], match.subject.description) };
}

function membership(categories: readonly AxisCategory[], pick: AxisPick): Membership {
  return { id: categories[pick.best]!.id, sureness: pick.lead, closest: phrase(categories[pick.best], pick.description) };
}

function tagsOf(match: AxisMatch, categories: readonly AxisCategory[]): Membership[] {
  return match.checks.flatMap((c) => {
    const outcome = checkOutcome(match, categories, c.check);
    return outcome.verdict === 'clutter' ? [membership(categories, c)] : [];
  });
}
