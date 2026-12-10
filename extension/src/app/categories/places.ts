// Where each photo goes in the Categories tab (docs/categories-tab.md, "One photo, one category"): exactly one
// category, from the clutter rules' matches (search/clutterAxes.ts), and any number of tags. Users never see
// subjects and settings, only one flat list of categories.

import { phrase } from '../search/clutter';
import { axisOutcome, neutralPick, tagOutcome, type AxisCategory, type AxisMatch, type AxisPick, type PairException } from '../search/clutterAxes';
import type { MediaKey } from '../../shared/ids';

/** The category of photos that fit no category clearly: always listed last. */
export const HARD_TO_SAY = 'hard-to-say';

/**
 * The clutter form Google's own screenshot album feeds (2026-12-07, docs/cleanup-roadmap.md "Google's own
 * screenshots"): Google knows a phone screenshot by how it was made, so a photo in its album is in the Screenshots tag
 * whatever the AI makes of the picture. The AI's tag still finds the rest (older years, screenshots Google filed
 * elsewhere or never sorted).
 */
export const GOOGLE_SCREENSHOTS_FORM = 'screenshots';
/** How a photo in Google's screenshot album reads in the viewer ("Closest match: …"). */
export const GOOGLE_SCREENSHOT_CLOSEST = 'a screenshot, says Google Photos';
/** Google's word is surer than any lead the AI measures: its screenshots come first in the tag. */
export const GOOGLE_SURENESS = Number.POSITIVE_INFINITY;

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
  mediaKey: MediaKey;
  category: Membership;
  /** The tags it is in (a tag's clutter form counts), in the list's order. */
  tags: Membership[];
}

/**
 * The photo's one category: the one the rules' outcome names when it is clutter or kept; otherwise its best
 * neutral category that counts, the subject's first, then the setting's; otherwise Hard to say. A photo whose best
 * is clutter but doesn't count is Hard to say: nothing doubtful lands in a clutter category, where it would be
 * selected for the trash. A photo in Google's screenshot album ([googleScreenshot]) is in the Screenshots tag
 * ([GOOGLE_SCREENSHOTS_FORM]) whatever the AI says; its category is the AI's as for any photo.
 */
export function placeOf(match: AxisMatch, categories: readonly AxisCategory[], exceptions: readonly PairException[], googleScreenshot = false): Place {
  return { mediaKey: match.mediaKey, category: categoryOf(match, categories, exceptions), tags: tagsOf(match, categories, googleScreenshot) };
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

function tagsOf(match: AxisMatch, categories: readonly AxisCategory[], googleScreenshot: boolean): Membership[] {
  const google = googleScreenshot ? googleForm(categories) : null;
  return match.tags.flatMap((c) => {
    if (google !== null && c.tag === google.tag) return [{ id: google.id, sureness: GOOGLE_SURENESS, closest: GOOGLE_SCREENSHOT_CLOSEST }];
    const outcome = tagOutcome(match, categories, c.tag);
    return outcome.verdict === 'clutter' ? [membership(categories, c)] : [];
  });
}

/** The list's Screenshots form, which Google's screenshots go to; a list without it can't take them. */
function googleForm(categories: readonly AxisCategory[]): AxisCategory & { tag: string } {
  const form = categories.find((c) => c.id === GOOGLE_SCREENSHOTS_FORM);
  if (!form || form.axis !== 'form' || form.verdict !== 'clutter' || form.tag === undefined) {
    throw new Error(`Google’s screenshots need the list’s clutter form “${GOOGLE_SCREENSHOTS_FORM}” in a tag`);
  }
  return { ...form, tag: form.tag };
}
