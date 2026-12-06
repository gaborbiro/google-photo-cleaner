// The analysis's face model, in a worker of the background page: it looks for faces in one photo on its own
// processor core while the graphics card makes the next fingerprint, instead of after it on the page's one
// thread (on a fast graphics card, faces took a third of each photo's time: Linux, NVIDIA, 2026-12-06).
// Messages: ai/faceWorkerClient.ts.

import { findFacesInPixels, type FaceModelFiles } from './faceCore';
import type { FaceRequest, FaceResponse } from './faceWorkerClient';

// A worker has no chrome.runtime: the extension's files are found next to this script.
const files: FaceModelFiles = {
  wasmPaths: new URL('ort/', self.location.href).href,
  model: new URL('face/face_detection_yunet_2023mar.onnx', self.location.href).href,
};

self.onmessage = async (event: MessageEvent<FaceRequest>) => {
  const { id, image } = event.data;
  let response: FaceResponse;
  try {
    response = { id, faces: await findFacesInPixels(image, files) };
  } catch (error) {
    response = { id, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
  self.postMessage(response);
};
