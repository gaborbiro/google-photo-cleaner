// The face model (YuNet, ai/faces.ts) run on a picture, wherever it runs: in the analysis's face worker
// (ai/faceWorker.ts), off the background page's thread, and in the developer page (ai/faceModel.ts). On the
// same ONNX runtime build as the AI model (the WebGPU bundle, whose CPU side uses the asyncify files in ort/),
// on the CPU: about 60 ms per look at 640 px on one core, and each photo is looked at twice.
// Canvases are OffscreenCanvas (a worker has no document), kept in ordinary memory and emptied once read.

import * as ort from 'onnxruntime-web/webgpu';
import { decodeFaces, FACE_INPUT, inImage, mergeFaces, type Face } from './faces';
import type { RgbaImage } from './quality';

/** A picture to look in, at its own size. */
export interface Picture {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/** Where the runtime's files and the model are: the extension's own files ("…/ort/", "…/face/….onnx"). */
export interface FaceModelFiles {
  wasmPaths: string;
  model: string;
}

/** The model, loaded on first use. */
let session: Promise<ort.InferenceSession> | null = null;
/** The model's last run, which the next waits for. */
let running: Promise<unknown> = Promise.resolve();

function model(files: FaceModelFiles): Promise<ort.InferenceSession> {
  if (session === null) {
    ort.env.wasm.wasmPaths = files.wasmPaths;
    session = ort.InferenceSession.create(files.model, { executionProviders: ['wasm'] }).catch((error: unknown) => {
      session = null;
      throw error;
    });
  }
  return session;
}

/** The faces in a decoded preview (the analysis's, [FACE_INPUT] px), in the photo's own proportions. */
export async function findFacesInPixels(image: RgbaImage, files: FaceModelFiles): Promise<Face[]> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  try {
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('This browser can’t draw a photo for the face model');
    g.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    return await facesIn({ source: canvas, width: image.width, height: image.height }, files);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/**
 * Looked for twice: with the photo as large as fits the model's square, and at half that, where a face filling most
 * of the photo becomes one the model's largest grid can find (2026-11-29: a close-up behind glasses and a face mask
 * was found by neither alone).
 */
export async function facesIn(picture: Picture, files: FaceModelFiles): Promise<Face[]> {
  const fit = Math.min(FACE_INPUT / picture.width, FACE_INPUT / picture.height);
  const found = [...(await facesAt(picture, fit, files)), ...(await facesAt(picture, fit / 2, files))];
  return mergeFaces(found);
}

/** The faces with the photo drawn at [scale] into the model's square from the top left, the rest black, in the photo's proportions. */
async function facesAt(picture: Picture, scale: number, files: FaceModelFiles): Promise<Face[]> {
  const canvas = new OffscreenCanvas(FACE_INPUT, FACE_INPUT);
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
  const s = await model(files);
  // One run at a time: a session runs one input at once.
  const run = running.then(() => s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, FACE_INPUT, FACE_INPUT]) }));
  running = run.then(() => undefined, () => undefined);
  const result = await run;
  const out = Object.fromEntries(Object.entries(result).map(([name, t]) => [name, t.data as Float32Array]));
  return inImage(mergeFaces(decodeFaces(out)), scale, picture.width, picture.height);
}
