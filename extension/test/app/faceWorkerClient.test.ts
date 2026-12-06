// The background page's side of the face worker: requests answered by number, the analysis's pixels left
// alone, and a broken worker failing what waited and being replaced on the next photo.

import { describe, expect, it } from 'vitest';
import { FaceWorkerClient, type FaceRequest, type FaceResponse, type WorkerLike } from '../../src/app/ai/faceWorkerClient';
import type { Face } from '../../src/app/ai/faces';

const FACE: Face = { x: 0.3, y: 0.2, w: 0.4, h: 0.5, score: 0.98, cut: 0, marks: [] };

class FakeWorker implements WorkerLike {
  readonly received: FaceRequest[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<FaceResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: FaceRequest, transfer: Transferable[]) {
    // As a browser does: what is transferred is no longer the sender's.
    this.received.push({ ...message, image: { ...message.image, data: new Uint8ClampedArray(message.image.data) } });
    for (const t of transfer) structuredClone(t, { transfer: [t] });
  }
  answer(response: FaceResponse) {
    this.onmessage!({ data: response } as MessageEvent<FaceResponse>);
  }
  crash(message: string) {
    this.onerror!({ message } as ErrorEvent);
  }
  terminate() {
    this.terminated = true;
  }
}

const image = () => ({ data: Uint8ClampedArray.from([1, 2, 3, 255]), width: 1, height: 1 });

describe('the face worker client', () => {
  it('starts one worker on the first photo and answers each request by its number, whatever the order', async () => {
    const workers: FakeWorker[] = [];
    const client = new FaceWorkerClient(() => { const w = new FakeWorker(); workers.push(w); return w; });
    expect(workers).toHaveLength(0);
    const first = client.find(image());
    const second = client.find(image());
    expect(workers).toHaveLength(1);
    const [a, b] = workers[0]!.received;
    workers[0]!.answer({ id: b!.id, faces: [] });
    workers[0]!.answer({ id: a!.id, faces: [FACE] });
    expect(await first).toEqual([FACE]);
    expect(await second).toEqual([]);
  });

  it('sends a copy of the pixels, so the analysis keeps its own', async () => {
    const worker = new FakeWorker();
    const client = new FaceWorkerClient(() => worker);
    const mine = image();
    void client.find(mine);
    expect(mine.data).toEqual(Uint8ClampedArray.from([1, 2, 3, 255]));
    expect(worker.received[0]!.image.data).toEqual(Uint8ClampedArray.from([1, 2, 3, 255]));
  });

  it('a failure inside the face model fails that photo only', async () => {
    const worker = new FakeWorker();
    const client = new FaceWorkerClient(() => worker);
    const failing = client.find(image());
    const fine = client.find(image());
    worker.answer({ id: worker.received[0]!.id, error: 'Error: no session' });
    worker.answer({ id: worker.received[1]!.id, faces: [] });
    await expect(failing).rejects.toThrow('The face model failed: Error: no session');
    expect(await fine).toEqual([]);
    expect(worker.terminated).toBe(false);
  });

  it('a broken worker fails everything waiting, and the next photo starts a new one', async () => {
    const workers: FakeWorker[] = [];
    const client = new FaceWorkerClient(() => { const w = new FakeWorker(); workers.push(w); return w; });
    const one = client.find(image());
    const two = client.find(image());
    workers[0]!.crash('out of memory');
    await expect(one).rejects.toThrow('The face worker stopped: out of memory');
    await expect(two).rejects.toThrow('The face worker stopped: out of memory');
    expect(workers[0]!.terminated).toBe(true);
    const three = client.find(image());
    expect(workers).toHaveLength(2);
    workers[1]!.answer({ id: workers[1]!.received[0]!.id, faces: [FACE] });
    expect(await three).toEqual([FACE]);
  });
});
