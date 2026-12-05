// The categories' description fingerprints, shipped with the extension (docs/categories-tab.md, "Working the
// categories out"): the developer page exports them with the list (a lab request's exportList), so users never
// load the text model for categories. The file is static-app/category-fingerprints.json; a description it lacks
// (a list changed since the last export) is described by the text model in the review tab, once per visit.

import { MODEL_DTYPE, MODEL_ID, MODEL_REVISION } from '../ai/model';

/** How description fingerprints are made: they are only used with the same model. */
export const TEXT_MODEL = `${MODEL_ID}@${MODEL_REVISION}/${MODEL_DTYPE}`;

/** Where the shipped fingerprints are, in the built extension. */
export const FINGERPRINTS_FILE = 'category-fingerprints.json';

/** The file's shape: the model, and each description's fingerprint as base64 of its float32 numbers (little-endian). */
export interface FingerprintFile {
  model: string;
  descriptions: Record<string, string>;
}

/** [vectors] packed for the file, descriptions in text order so the file changes only where they do. */
export function packFingerprints(vectors: ReadonlyMap<string, Float32Array>): FingerprintFile {
  const descriptions: Record<string, string> = {};
  for (const text of [...vectors.keys()].sort()) descriptions[text] = toBase64(vectors.get(text)!);
  return { model: TEXT_MODEL, descriptions };
}

/**
 * The fingerprints in [file] (parsed JSON), by description. A file of another model gives none: its fingerprints
 * can't be compared with the photos'. Throws when the file isn't one: a broken file must not pass for an empty one.
 */
export function readFingerprints(file: unknown): Map<string, Float32Array> {
  const f = file as Partial<FingerprintFile> | null;
  if (typeof f !== 'object' || f === null || typeof f.model !== 'string' || typeof f.descriptions !== 'object' || f.descriptions === null) {
    throw new Error('The shipped category fingerprints are not a fingerprint file');
  }
  if (f.model !== TEXT_MODEL) return new Map();
  const out = new Map<string, Float32Array>();
  for (const [text, packed] of Object.entries(f.descriptions)) {
    if (typeof packed !== 'string') throw new Error('A shipped category fingerprint is not text');
    out.set(text, fromBase64(packed));
  }
  return out;
}

function toBase64(vector: Float32Array): string {
  const bytes = new Uint8Array(vector.length * 4);
  const view = new DataView(bytes.buffer);
  vector.forEach((v, i) => view.setFloat32(i * 4, v, true));
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

function fromBase64(packed: string): Float32Array {
  const text = atob(packed);
  if (text.length % 4 !== 0) throw new Error('A shipped category fingerprint has a broken length');
  const view = new DataView(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer);
  return Float32Array.from({ length: text.length / 4 }, (_, i) => view.getFloat32(i * 4, true));
}
