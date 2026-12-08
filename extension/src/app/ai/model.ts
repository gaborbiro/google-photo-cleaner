// Which AI model the extension uses, and how. Chosen by the browser AI test (docs/roadmap.md):
// EmbeddingGemma 2 in 4-bit, detail 140 on a capable graphics card, 70 on a slow one.

export const MODEL_ID = 'onnx-community/embeddinggemma-2-ONNX';
/** Pinned so stored fingerprints stay comparable; change deliberately and re-analyse. */
export const MODEL_REVISION = 'daa72c51243991dfcaf9f9137d2c573d8f7790c0';
export const MODEL_DTYPE = 'q4';
/**
 * Download size at MODEL_REVISION, for the space check, the progress and what the screens say: the
 * 4-bit text model (174.5 MB) and vision encoder (109.1 MB), and the tokenizer (32.2 MB) with the configs.
 */
export const MODEL_DOWNLOAD_BYTES = 316_000_000;
/** Longest side of the previews that are analysed (as the desktop app). */
export const PREVIEW_SIZE_PX = 512;

export type Detail = 140 | 70;
export const PREFERRED_DETAIL: Detail = 140;
export const FALLBACK_DETAIL: Detail = 70;

/**
 * Detail 140 unless the whole first analysis would take longer than this on this computer;
 * then 70, about twice as fast and almost as good (browser AI test).
 */
export const MAX_FIRST_ANALYSIS_HOURS_AT_PREFERRED = 4;

/** Photos analysed for the speed check before choosing the detail. */
export const SPEED_CHECK_PHOTOS = 10;

/** Identifies how a fingerprint was made; fingerprints are only ever compared with the same key. */
export function modelKey(detail: Detail): string {
  return `${MODEL_ID}@${MODEL_REVISION.slice(0, 12)}/${MODEL_DTYPE}/t${detail}/p${PREVIEW_SIZE_PX}`;
}

/** The detail to analyse a library at, from the measured speed at the preferred detail. */
export function chooseDetail(photosPerSecondAtPreferred: number, photosToAnalyse: number): Detail {
  if (photosPerSecondAtPreferred <= 0) return FALLBACK_DETAIL;
  const hours = photosToAnalyse / photosPerSecondAtPreferred / 3600;
  return hours > MAX_FIRST_ANALYSIS_HOURS_AT_PREFERRED ? FALLBACK_DETAIL : PREFERRED_DETAIL;
}

/**
 * Photos at least this similar (and taken within 2 minutes of each other) count as duplicates.
 * Per detail, because similarity runs differently at each; chosen like the desktop's 0.925 at its
 * detail 280: the lowest threshold that wrongly flags only one of the labelled pairs.
 * - 140: from the 180 calibration labels (dev-calibration.html, 2026-10-14): 98.7% precision,
 *   86.0% of duplicates found (desktop: 99%, 88%). Only zero wrong pairs would mean 0.970 and 41%.
 * - 70: from the same labels (179 scored, dev-calibration.html, 2026-10-16): 0.915 groups none of
 *   the different pairs and finds 83.7% of duplicates. One wrong pair would mean 0.910, which finds
 *   no more; the desktop's 0.925 (used before) found 75.6%.
 */
export const DUPLICATE_THRESHOLD: Record<Detail, number> = { 140: 0.915, 70: 0.915 };

/**
 * Where the words for how close a photo is to its keeper change: "Practically identical" from
 * [practicallyIdentical] up, "Very close" from [veryClose], "Similar, check it" from the threshold.
 * They only change the word shown, never what is grouped or proposed. From the same labels as the
 * threshold, scored again on 2026-12-08 (dev-calibration.html; 161 of the 180 pairs still had both
 * photos, 24 same, 47 near-duplicate, 90 different):
 * - 140, practically identical from 0.970: the lowest step above every pair labelled different; the
 *   26 pairs there were all duplicates, half of them the same photo. Very close from 0.950: 22 of 23
 *   were duplicates (the one different pair at 0.968), 7 the same photo. From the threshold to 0.950
 *   all 11 were duplicates, but only 1 the same photo: mostly other shots of the moment, and just under
 *   the threshold 3 of 7 pairs were different photos.
 * - 70 runs lower (no different pair above 0.911), so its breaks are where its words hold the same
 *   kinds of pairs as at 140. Practically identical from 0.955: 23 pairs, all duplicates, 13 the same
 *   photo. Very close from 0.935: 23 pairs, all duplicates, 7 the same photo. From the threshold to
 *   0.935: 13 pairs, all duplicates, 2 the same photo; just under the threshold 2 of 3 were different.
 */
export interface SimilarityBreaks {
  practicallyIdentical: number;
  veryClose: number;
}
export const SIMILARITY_BREAKS: Record<Detail, SimilarityBreaks> = {
  140: { practicallyIdentical: 0.97, veryClose: 0.95 },
  70: { practicallyIdentical: 0.955, veryClose: 0.935 },
};
