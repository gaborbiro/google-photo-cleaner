// The developer page's photo keys, where they meet the shared analysis.
//
// The page and its labelling tools (search/clutterLabels.ts, labelBook.ts, labelReview.ts, clutterLab.ts) keep
// photo keys as plain strings: most come back to them from what they read, not from a scan (the label book,
// blind draws kept in the browser, lab requests). They are the scan's media keys all the same, so where the page
// hands its maps of photos to the shared analysis, which takes media keys (shared/ids.ts), they are named so
// here, and only here. The page never trashes anything.

import type { MediaKey } from '../../shared/ids';

/** [photos], a map by the page's photo keys, as the map by media key the shared analysis takes. */
export const byMediaKey = <V>(photos: ReadonlyMap<string, V>): ReadonlyMap<MediaKey, V> => photos as ReadonlyMap<MediaKey, V>;
