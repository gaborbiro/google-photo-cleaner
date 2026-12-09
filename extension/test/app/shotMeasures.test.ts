// Two more measures of a shot (ai/shotMeasures.ts, 2026-12-09): whether the edges run one way, and how much is in it.

import { describe, expect, it } from 'vitest';
import { measureShot } from '../../src/app/ai/shotMeasures';

/** A [w]×[h] grey image whose luma at (x, y) is [luma](x, y). */
function image(w: number, h: number, luma: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      data[p] = data[p + 1] = data[p + 2] = luma(x, y);
      data[p + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

/** A fixed pseudo-random luma, the same on every run. */
const noise = (x: number, y: number) => (Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 24) & 255;

describe('two more measures of a shot', () => {
  it('a blank wall: nothing in it, no edges, no direction', () => {
    expect(measureShot(image(32, 24, () => 200))).toEqual({ oneWay: 0, edges: 0, spread: 0 });
  });

  it('stripes or a smear: every edge one way', () => {
    const stripes = measureShot(image(32, 24, (x) => (x % 4 < 2 ? 40 : 220)));
    expect(stripes.oneWay).toBeCloseTo(1, 6);
    expect(stripes.edges).toBeGreaterThan(0.9);
    expect(stripes.spread).toBeCloseTo(90, 0);
    // Noise smeared sideways (each row's noise along it averaged): edges across the rows only.
    const smear = measureShot(image(48, 48, (_x, y) => noise(0, y)));
    expect(smear.oneWay).toBeCloseTo(1, 6);
  });

  it('detail every way: edges everywhere, no one direction', () => {
    const busy = measureShot(image(64, 64, noise));
    expect(busy.oneWay).toBeLessThan(0.1);
    expect(busy.edges).toBeGreaterThan(0.8);
    expect(busy.spread).toBeGreaterThan(60);
  });

  it('a soft slope: something in it, gradients too small to be edges', () => {
    const slope = measureShot(image(40, 40, (x) => 60 + x * 2));
    expect(slope.edges).toBe(0);
    expect(slope.oneWay).toBeCloseTo(1, 6);
    expect(slope.spread).toBeGreaterThan(20);
  });

  it('refuses an image too small to have gradients', () => {
    expect(() => measureShot(image(2, 10, () => 0))).toThrow('too small to measure');
  });
});
