// Working the categories out for a library (docs/categories-tab.md, "Working the categories out"): every analysed
// photo scored against the shipped list's descriptions, evened out to measure how the descriptions overlap, then
// matched with the shipped settings as on the developer page (search/clutterTrips.ts' matchLibrary, trips and the
// face vote included), a chunk at a time so the page keeps drawing.

import { descriptionNorms, descriptionScores, evenedRow } from '../search/clutter';
import { apart, OverlapSums, type AxisList, type AxisSettings, type Overlap, type ScoredAxis } from '../search/clutterAxes';
import { FACE_DESCRIPTION, facedOf, withFaceVote } from '../search/clutterFaces';
import { matchLibrary, type Dated } from '../search/clutterTrips';
import type { Face } from '../ai/faces';
import type { Quality } from '../ai/quality';
import { placeOf, type Place } from './places';
import type { MediaKey } from '../../shared/ids';

/** An analysed photo as sorting reads it. */
export interface SortedPhoto extends Dated {
  mediaKey: MediaKey;
  vector: Float32Array;
  /** The faces the face model found in it (none: looked at, no face). */
  faces: readonly Face[];
  /** In Google's own screenshot album, as the latest scan read it: in the Screenshots tag whatever the AI says. */
  googleScreenshot: boolean;
  /** As the analysis measured it beside the fingerprint: the shipped sharpness check reads it (search/clutterSharpness.ts). */
  quality: Quality;
}

/** How a photo's closest match reads when it is the face vote ([FACE_DESCRIPTION] is the developer page's word). */
export const FACE_CLOSEST = 'a face';

/** How many photos are scored between two pauses. */
const CHUNK = 500;

/** Lets the page draw. */
export type Pause = () => Promise<void>;
export const breathe: Pause = () => new Promise((resolve) => setTimeout(resolve, 0));

/** [list]'s categories with their descriptions' fingerprints; throws when one is missing. */
export function scoredList(list: AxisList, fingerprints: ReadonlyMap<string, Float32Array>): ScoredAxis[] {
  return list.categories.map((category) => ({
    category,
    vectors: category.descriptions.map((d) => {
      const vector = fingerprints.get(d);
      if (!vector) throw new Error(`The description “${d}” has no fingerprint`);
      return vector;
    }),
  }));
}

/**
 * Every photo's place ([placeOf]) with [list] and [settings]. [onProgress]: photos scored so far, of all; then
 * the matching, which says nothing more. Photos and descriptions must have fingerprints of the same model.
 */
export async function sortLibrary(photos: readonly SortedPhoto[], list: AxisList, settings: AxisSettings, fingerprints: ReadonlyMap<string, Float32Array>, onProgress: (done: number, of: number) => void, pause: Pause = breathe): Promise<Place[]> {
  const scored = scoredList(list, fingerprints);
  // Nothing analysed yet (faces included): nothing to place, and nothing to measure the face vote against.
  if (photos.length === 0) return [];
  const rows = new Map<MediaKey, Float32Array>();
  for (let i = 0; i < photos.length; i += CHUNK) {
    for (const p of photos.slice(i, i + CHUNK)) rows.set(p.mediaKey, descriptionScores(p.vector, scored));
    onProgress(rows.size, photos.length);
    await pause();
  }
  const overlap = await overlapOf([...rows.values()], scored, pause);
  const dated = new Map(photos.map((p) => [p.mediaKey, p]));
  const faces = new Map(photos.map((p) => [p.mediaKey, p.faces]));
  // As on the developer page: with the vote on, a face is one more of People's descriptions (search/clutterFaces.ts).
  const voted = settings.faces.weight > 0 ? withFaceVote(scored, overlap, rows, faces, settings.faces) : { scored, overlap, rows };
  const { matches } = matchLibrary(voted.rows, voted.scored, voted.overlap, settings, dated, (key) => facedOf(faces.get(key), settings.faces));
  const categories = voted.scored.map((s) => ({ ...s.category, descriptions: s.category.descriptions.map((d) => (d === FACE_DESCRIPTION ? FACE_CLOSEST : d)) }));
  const google = new Set(photos.filter((p) => p.googleScreenshot).map((p) => p.mediaKey));
  return matches.map((m) => placeOf(m, categories, list.exceptions, google.has(m.mediaKey)));
}

/** How the descriptions overlap over [rows] evened out, as the developer page measures it; none with fewer than two photos. */
async function overlapOf(rows: Float32Array[], scored: ScoredAxis[], pause: Pause): Promise<Overlap> {
  const width = scored.reduce((sum, s) => sum + s.vectors.length, 0);
  if (rows.length < 2) return apart(width);
  const norms = descriptionNorms(rows);
  const sums = new OverlapSums(width);
  for (let i = 0; i < rows.length; i += CHUNK) {
    for (const row of rows.slice(i, i + CHUNK)) sums.add(evenedRow(row, norms));
    await pause();
  }
  return sums.overlap();
}
