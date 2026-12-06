// How long the face model takes per photo on this computer's processor, on one core as in the extension:
// npm run bench:faces. Each analysed photo is looked at twice (ai/faceCore.ts), so a photo costs twice this.
// The analysis runs it in a worker beside the fingerprint (ai/faceWorker.ts); see "Speed" in AGENTS.md.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web');
ort.env.wasm.numThreads = 1;

const SIZE = 640; // FACE_INPUT in src/app/ai/faces.ts
const RUNS = 10;
const session = await ort.InferenceSession.create(new URL('../static-app/face/face_detection_yunet_2023mar.onnx', import.meta.url).pathname, { executionProviders: ['wasm'] });
const input = new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE).map(() => Math.random() * 255), [1, 3, SIZE, SIZE]);
await session.run({ [session.inputNames[0]]: input }); // the first run prepares the model
const times = [];
for (let i = 0; i < RUNS; i++) {
  const start = performance.now();
  await session.run({ [session.inputNames[0]]: input });
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
const median = times[Math.floor(RUNS / 2)];
console.log(`Face model, ${SIZE} px, one core: ${median.toFixed(0)} ms per look (median of ${RUNS}), so about ${(2 * median).toFixed(0)} ms per photo`);
