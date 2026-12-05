import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeFaces, inImage, largestFace, mergeFaces, type Face } from '../../src/app/ai/faces';

// A model answer for a tiny 32×32 input: every cell scores 0 but those set.
function answer(input: number, cells: { stride: 8 | 16 | 32; row: number; col: number; cls: number; obj: number; box: [number, number, number, number]; kps?: number[] }[]): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  for (const stride of [8, 16, 32] as const) {
    const n = (input / stride) ** 2;
    out[`cls_${stride}`] = new Float32Array(n);
    out[`obj_${stride}`] = new Float32Array(n);
    out[`bbox_${stride}`] = new Float32Array(n * 4);
    out[`kps_${stride}`] = new Float32Array(n * 10);
  }
  for (const c of cells) {
    const i = c.row * (input / c.stride) + c.col;
    out[`cls_${c.stride}`]![i] = c.cls;
    out[`obj_${c.stride}`]![i] = c.obj;
    out[`bbox_${c.stride}`]!.set(c.box, i * 4);
    if (c.kps) out[`kps_${c.stride}`]!.set(c.kps, i * 10);
  }
  return out;
}

describe('faces, from the face model’s answer (a trial on the developer page)', () => {
  it('reads each cell’s score and box as OpenCV does: sqrt(class × objectness), the centre from the cell, the size as exp() of the stride', () => {
    // At stride 8, row 1, column 2: centre (2 + 0.5) × 8 = 20, (1 + 0.5) × 8 = 12; size e^0 × 8 = 8 by e^1 × 8.
    const out = answer(32, [{ stride: 8, row: 1, col: 2, cls: 0.81, obj: 1, box: [0.5, 0.5, 0, 1], kps: [0.25, 0.5, 0.75, 0.5, 0.5, 1, 0.25, 1.25, 0.75, 1.25] }]);
    const [face] = decodeFaces(out, 32);
    expect(face!.score).toBeCloseTo(0.9, 6);
    expect(face!.w).toBeCloseTo(8, 6);
    expect(face!.h).toBeCloseTo(8 * Math.E, 6);
    expect(face!.x).toBeCloseTo(20 - 4, 6);
    expect(face!.y).toBeCloseTo(12 - 4 * Math.E, 6);
    // The marks as offsets from the cell: the right eye at (2.25, 1.5) × 8.
    expect(face!.marks.slice(0, 2)).toEqual([18, 12]);
    expect(face!.marks).toHaveLength(10);
    expect(face!.cut).toBe(0);
    // Below the minimum score, nothing; scores out of 0–1 are clamped.
    expect(decodeFaces(answer(32, [{ stride: 16, row: 0, col: 0, cls: 0.3, obj: 1, box: [0, 0, 0, 0] }]), 32)).toEqual([]);
    expect(decodeFaces(answer(32, [{ stride: 32, row: 0, col: 0, cls: 1.4, obj: 1, box: [0, 0, 0, 0] }]), 32)[0]!.score).toBe(1);
    // An answer of the wrong size is refused, not misread.
    expect(() => decodeFaces({ ...out, cls_8: new Float32Array(3) }, 32)).toThrow("The face model's answer at stride 8 isn't 4×4");
    expect(() => decodeFaces({}, 32)).toThrow('The face model gave no cls_8');
  });

  it('keeps the surest of overlapping boxes, and boxes apart', () => {
    const box = (x: number, y: number, score: number): Face => ({ x, y, w: 10, h: 10, score, cut: 0, marks: [] });
    const a = box(0, 0, 0.9);
    const b = box(1, 1, 0.95);
    const c = box(50, 50, 0.7);
    expect(mergeFaces([a, b, c])).toEqual([b, c]);
  });

  it('puts faces back in the photo’s proportions, cut to its edges, and says the largest one’s share', () => {
    // A 200×100 photo drawn at scale 3.2 (640 wide): a box of 64×64 at (320, 32) is 20×20 at (100, 10).
    const [f] = inImage([{ x: 320, y: 32, w: 64, h: 64, score: 0.8, cut: 0, marks: [352, 64, 0, 0, 0, 0, 0, 0, 0, 0] }], 3.2, 200, 100);
    expect(f).toEqual({ x: 0.5, y: 0.1, w: 0.1, h: 0.2, score: 0.8, cut: 0, marks: [0.55, 0.2, 0, 0, 0, 0, 0, 0, 0, 0] });
    // Past the right edge: cut, and how much of it is said (half of the box lies past 640).
    const [edge] = inImage([{ x: 608, y: 0, w: 64, h: 64, score: 0.8, cut: 0, marks: [] }], 3.2, 200, 100);
    expect(edge!.w).toBeCloseTo(10 / 200, 9);
    expect(edge!.cut).toBeCloseTo(0.5, 9);
    expect(largestFace([f!, { x: 0, y: 0, w: 0.5, h: 0.5, score: 0.7, cut: 0, marks: [] }])).toBe(0.25);
    expect(largestFace([])).toBe(0);
  });
});

describe('the face model file', () => {
  it('ships with the extension: the analysis looks for faces in every photo (ai/faceModel.ts)', () => {
    // Git-ignored with every other .onnx until 2026-12-05, when it was copied in by hand; a build without it fails every analysis.
    const model = readFileSync(resolve(import.meta.dirname, '../../static-app/face/face_detection_yunet_2023mar.onnx'));
    expect(model.length).toBe(232_589);
    expect(readFileSync(resolve(import.meta.dirname, '../../static-app/face/LICENSE-yunet.txt'), 'utf8')).toContain('MIT');
  });
});