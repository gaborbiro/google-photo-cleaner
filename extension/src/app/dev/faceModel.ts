// Runs YuNet (search for faces, ai/faces.ts) on a photo, for the developer page's trial (2026-11-28). On the same
// ONNX runtime build as the AI model (the WebGPU bundle, whose CPU side uses the asyncify files in ort/), on the
// CPU: the model is 232 KB and a photo takes a few milliseconds.

import * as ort from 'onnxruntime-web/webgpu';
import { decodeFaces, FACE_INPUT, inImage, mergeFaces, type Face } from '../ai/faces';

ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');

/** The model, loaded on first use from the extension's own files. */
let session: Promise<ort.InferenceSession> | null = null;
/** The model's last run, which the next waits for. */
let running: Promise<unknown> = Promise.resolve();

function model(): Promise<ort.InferenceSession> {
  session ??= ort.InferenceSession.create(chrome.runtime.getURL('face/face_detection_yunet_2023mar.onnx'), { executionProviders: ['wasm'] });
  return session;
}

/**
 * The faces in the photo at [url] (a preview the page made), in the photo's own proportions. Looked for twice: with the
 * photo as large as fits the model's square, and at half that, where a face filling most of the photo becomes one the
 * model's largest grid can find (2026-11-29: a close-up behind glasses and a face mask was found by neither alone).
 */
export async function findFaces(url: string): Promise<Face[]> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const fit = Math.min(FACE_INPUT / image.width, FACE_INPUT / image.height);
  const found = [...(await facesAt(image, fit)), ...(await facesAt(image, fit / 2))];
  return mergeFaces(found);
}

/** The faces with the photo drawn at [scale] into the model's square from the top left, the rest black, in the photo's proportions. */
async function facesAt(image: HTMLImageElement, scale: number): Promise<Face[]> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FACE_INPUT;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('This browser can’t draw a photo for the face model');
  g.fillStyle = '#000';
  g.fillRect(0, 0, FACE_INPUT, FACE_INPUT);
  g.drawImage(image, 0, 0, image.width * scale, image.height * scale);
  const pixels = g.getImageData(0, 0, FACE_INPUT, FACE_INPUT).data;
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
  return inImage(mergeFaces(decodeFaces(out)), scale, image.width, image.height);
}
