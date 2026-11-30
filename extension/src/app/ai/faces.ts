// Faces in a photo, from YuNet (OpenCV Zoo, MIT: static-app/face/LICENSE-yunet.txt), a small face detector run
// on the same ONNX runtime as the AI model. On the developer page only (2026-11-28): a trial, then a vote for People
// (search/clutterFaces.ts). This file holds what the model's raw answer means, as OpenCV's FaceDetectorYN reads it;
// running the model is in dev/faceModel.ts.

/** A face, in the image's own proportions: where (0–1 from the top left) and how big (0–1 of its width and height). */
export interface Face {
  x: number;
  y: number;
  w: number;
  h: number;
  /** How sure the model is, 0–1. */
  score: number;
  /** How much of the face's box lies outside the photo, 0 (all of it inside) to 1: a face cut off at the edge. */
  cut: number;
  /**
   * Five marks, x then y each, in the same proportions: right eye, left eye, nose tip, right and left corner of the
   * mouth (the person's right and left). How far the nose is from between the eyes says how much it faces the camera.
   */
  marks: number[];
}

/** The model's input: a square this many pixels a side (the 2023mar model's fixed shape). */
export const FACE_INPUT = 640;
/** OpenCV's defaults for YuNet: a face counts from this score, and of two boxes overlapping more than this, the lower goes. */
export const FACE_MIN_SCORE = 0.6;
export const FACE_OVERLAP = 0.3;
/**
 * The model and how it is run, for what is kept of its answers: faces found another way are found afresh. "two sizes"
 * (2026-11-29): each photo looked at full size and at half (dev/faceModel.ts), for faces filling the photo.
 */
export const FACE_MODEL = 'yunet-2023mar, two sizes';
const STRIDES = [8, 16, 32] as const;
const MARKS = 5;

/**
 * The faces in the model's answer ([out], by output name), in input pixels, before overlapping boxes are merged:
 * at each stride, each cell of the grid scores sqrt(class × objectness), its box is its centre's offset from the
 * cell and its size as exp() of the stride, and its marks are offsets from the cell.
 */
export function decodeFaces(out: Record<string, Float32Array>, input = FACE_INPUT, minScore = FACE_MIN_SCORE): Face[] {
  const faces: Face[] = [];
  for (const stride of STRIDES) {
    const [cls, obj, box, kps] = [`cls_${stride}`, `obj_${stride}`, `bbox_${stride}`, `kps_${stride}`].map((name) => {
      const values = out[name];
      if (!values) throw new Error(`The face model gave no ${name}`);
      return values;
    }) as [Float32Array, Float32Array, Float32Array, Float32Array];
    const cols = input / stride;
    const cells = cols * cols;
    if (cls.length !== cells || obj.length !== cells || box.length !== cells * 4 || kps.length !== cells * MARKS * 2) throw new Error(`The face model's answer at stride ${stride} isn't ${cols}×${cols}`);
    for (let i = 0; i < cells; i++) {
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      const score = Math.sqrt(clamp(cls[i]!) * clamp(obj[i]!));
      if (score < minScore) continue;
      const [row, col] = [Math.floor(i / cols), i % cols];
      const cx = (col + box[i * 4]!) * stride;
      const cy = (row + box[i * 4 + 1]!) * stride;
      const w = Math.exp(box[i * 4 + 2]!) * stride;
      const h = Math.exp(box[i * 4 + 3]!) * stride;
      const marks = Array.from({ length: MARKS * 2 }, (_, k) => ((k % 2 === 0 ? col : row) + kps[i * MARKS * 2 + k]!) * stride);
      faces.push({ x: cx - w / 2, y: cy - h / 2, w, h, score, cut: 0, marks });
    }
  }
  return faces;
}

/** How much two boxes overlap: their shared area over their joined area. */
function overlap(a: Face, b: Face): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const shared = w * h;
  return shared === 0 ? 0 : shared / (a.w * a.h + b.w * b.h - shared);
}

/** [faces] with each one that overlaps a surer one by more than [most] left out, surest first. */
export function mergeFaces(faces: readonly Face[], most = FACE_OVERLAP): Face[] {
  const kept: Face[] = [];
  for (const f of [...faces].sort((a, b) => b.score - a.score)) if (kept.every((k) => overlap(k, f) <= most)) kept.push(f);
  return kept;
}

/**
 * [faces] found in a [width]×[height] image drawn into the model's square input at [scale] from the top left (the
 * rest left black), in the image's own proportions, cut to its edges: [Face.cut] says how much was cut off.
 */
export function inImage(faces: readonly Face[], scale: number, width: number, height: number): Face[] {
  return faces.map((f) => {
    const x = Math.max(0, f.x / scale);
    const y = Math.max(0, f.y / scale);
    const right = Math.min(width, (f.x + f.w) / scale);
    const bottom = Math.min(height, (f.y + f.h) / scale);
    const [w, h] = [Math.max(0, right - x), Math.max(0, bottom - y)];
    const whole = (f.w / scale) * (f.h / scale);
    const cut = whole > 0 ? Math.min(1, Math.max(0, 1 - (w * h) / whole)) : 1;
    const marks = f.marks.map((m, k) => m / scale / (k % 2 === 0 ? width : height));
    return { x: x / width, y: y / height, w: w / width, h: h / height, score: f.score, cut, marks };
  });
}

/** The largest face's share of the photo, 0–1; 0 with none. */
export function largestFace(faces: readonly Face[]): number {
  return faces.reduce((most, f) => Math.max(most, f.w * f.h), 0);
}
