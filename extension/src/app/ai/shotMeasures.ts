// Two more measures of a shot, beside ai/quality.ts's sharpness (2026-12-09, for Accidental shots on the developer page;
// not part of the analysis): whether a photo's edges all run one way, as a smear from a moving camera leaves them while
// its sharpness stays high, and how much is in the picture at all, which a blank wall or floor lacks without being
// blurry. Worked out on a preview's luma with Sobel's gradients, for a few hundred close calls at a time, never stored.

import type { RgbaImage } from './quality';

export interface ShotMeasures {
  /**
   * How much the edges run one way, 0 to 1: the coherence of the photo's structure tensor, (λ1 − λ2) / (λ1 + λ2). Near 1:
   * every edge one way (a smear, or stripes); near 0: edges every way. 0 with no edges at all.
   */
  oneWay: number;
  /** The share of pixels on an edge: a Sobel gradient of at least [EDGE_LEVEL]. A blank wall has few. */
  edges: number;
  /** The spread of the luma (its standard deviation, 0–127.5): how much the picture varies at all. */
  spread: number;
}

/** The Sobel gradient (on 0–255 luma, so at most 1,020 each way) a pixel needs to be on an edge. */
export const EDGE_LEVEL = 40;

/** Luma as ai/quality.ts takes it (ITU-R 601, integer, rounded). */
function grayscale({ data, width, height }: RgbaImage): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (data[p]! * 19595 + data[p + 1]! * 38470 + data[p + 2]! * 7471 + 0x8000) >> 16;
  }
  return gray;
}

/** [image]'s [ShotMeasures]: gradients on every pixel but the outermost ones; an image under 3 px a side has none to measure. */
export function measureShot(image: RgbaImage): ShotMeasures {
  const { width, height } = image;
  if (width < 3 || height < 3) throw new Error(`An image of ${width}×${height} px is too small to measure`);
  const gray = grayscale(image);
  let [sum, sumSq] = [0, 0];
  for (const v of gray) {
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / gray.length;
  let [jxx, jyy, jxy, edges] = [0, 0, 0, 0];
  const at = (x: number, y: number) => gray[y * width + x]!;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      jxx += gx * gx;
      jyy += gy * gy;
      jxy += gx * gy;
      if (Math.hypot(gx, gy) >= EDGE_LEVEL) edges++;
    }
  }
  const trace = jxx + jyy;
  // λ1 − λ2 over λ1 + λ2 of [[jxx, jxy], [jxy, jyy]].
  const oneWay = trace === 0 ? 0 : Math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / trace;
  return { oneWay, edges: edges / ((width - 2) * (height - 2)), spread: Math.sqrt(Math.max(0, sumSq / gray.length - mean * mean)) };
}

/** The pixels of a preview ([url], as the page's preview gives it), decoded in the page. */
export async function pixelsOf(url: string): Promise<RgbaImage> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
  try {
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('This browser can’t draw a photo to measure it');
    g.drawImage(image, 0, 0);
    const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height);
    return { data, width, height };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
