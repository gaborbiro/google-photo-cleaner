// Runs YuNet (search for faces, ai/faces.ts) on a photo: for the analysis, whose faces vote for People in the
// Categories tab (2026-12-05), and for the developer page, which found them first (2026-11-28). On the same ONNX
// runtime build as the AI model (the WebGPU bundle, whose CPU side uses the asyncify files in ort/), on the CPU: the
// model is 232 KB and a photo takes a few milliseconds.

import * as ort from 'onnxruntime-web/webgpu';
import { decodeFaces, FACE_INPUT, inImage, mergeFaces, type Face } from './faces';
import type { RgbaImage } from './quality';

ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');

/** A picture to look in, at its own size. */
interface Picture {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/** The model, loaded on first use from the extension's own files. */
let session: Promise<ort.InferenceSession> | null = null;
/** The model's last run, which the next waits for. */
let running: Promise<unknown> = Promise.resolve();

function model(): Promise<ort.InferenceSession> {
  session ??= ort.InferenceSession.create(chrome.runtime.getURL('face/face_detection_yunet_2023mar.onnx'), { executionProviders: ['wasm'] }).catch((error: unknown) => {
    session = null;
    throw error;
  });
  return session;
}

/** The faces in the photo at [url] (a preview the developer page made), in the photo's own proportions. */
export async function findFaces(url: string): Promise<Face[]> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return facesIn({ source: image, width: image.width, height: image.height });
}

/** The faces in a decoded preview (the analysis's, [FACE_INPUT] px), in the photo's own proportions. */
export async function findFacesInPixels(image: RgbaImage): Promise<Face[]> {
  // In ordinary memory, not on the graphics card, and emptied once used (see decodePreview in embedder.ts).
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  try {
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('This browser can’t draw a photo for the face model');
    g.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    return await facesIn({ source: canvas, width: image.width, height: image.height });
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/**
 * Looked for twice: with the photo as large as fits the model's square, and at half that, where a face filling most
 * of the photo becomes one the model's largest grid can find (2026-11-29: a close-up behind glasses and a face mask
 * was found by neither alone).
 */
async function facesIn(picture: Picture): Promise<Face[]> {
  const fit = Math.min(FACE_INPUT / picture.width, FACE_INPUT / picture.height);
  const found = [...(await facesAt(picture, fit)), ...(await facesAt(picture, fit / 2))];
  return mergeFaces(found);
}

/** The faces with the photo drawn at [scale] into the model's square from the top left, the rest black, in the photo's proportions. */
async function facesAt(picture: Picture, scale: number): Promise<Face[]> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FACE_INPUT;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('This browser can’t draw a photo for the face model');
  g.fillStyle = '#000';
  g.fillRect(0, 0, FACE_INPUT, FACE_INPUT);
  g.drawImage(picture.source, 0, 0, picture.width * scale, picture.height * scale);
  const pixels = g.getImageData(0, 0, FACE_INPUT, FACE_INPUT).data;
  canvas.width = canvas.height = 0;
  // Blue, green and red planes of 0–255 values, as OpenCV gives it.
  const plane = FACE_INPUT * FACE_INPUT;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    input[i] = pixels[i * 4 + 2]!;
    input[plane + i] = pixels[i * 4 + 1]!;
    input[2 * plane + i] = pixels[i * 4]!;
  }
  const s = await model();
  // One run at a time: photos are fetched side by side, but a session runs one input at once.
  const run = running.then(() => s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, FACE_INPUT, FACE_INPUT]) }));
  running = run.then(() => undefined, () => undefined);
  const result = await run;
  const out = Object.fromEntries(Object.entries(result).map(([name, t]) => [name, t.data as Float32Array]));
  return inImage(mergeFaces(decodeFaces(out)), scale, picture.width, picture.height);
}
