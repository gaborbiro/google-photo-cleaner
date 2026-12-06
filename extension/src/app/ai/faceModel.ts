// The face model in the developer page, on photos it has a link to. The analysis runs it in its own worker
// (ai/faceWorker.ts); both share ai/faceCore.ts.

import { facesIn, type FaceModelFiles } from './faceCore';
import type { Face } from './faces';

const files = (): FaceModelFiles => ({
  wasmPaths: chrome.runtime.getURL('ort/'),
  model: chrome.runtime.getURL('face/face_detection_yunet_2023mar.onnx'),
});

/** The faces in the photo at [url] (a preview the developer page made), in the photo's own proportions. */
export async function findFaces(url: string): Promise<Face[]> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return facesIn({ source: image, width: image.width, height: image.height }, files());
}
