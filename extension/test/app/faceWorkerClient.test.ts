// The background page's side of the face worker: requests answered by number, the analysis's pixels left
// alone, and a broken worker failing what waited and being replaced on the next photo.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACE_WORKER_SILENCE_MS, FaceWorkerClient, type FaceRequest, type FaceResponse, type WorkerLike } from '../../src/app/ai/faceWorkerClient';
import type { Face } from '../../src/app/ai/faces';

const FACE: Face = { x: 0.3, y: 0.2, w: 0.4, h: 0.5, score: 0.98, cut: 0, marks: [] };

class FakeWorker implements WorkerLike {
  readonly received: FaceRequest[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<FaceResponse>) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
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
  /** An answer the browser could not read back (structured clone failed on the way). */
  garble() {
    this.onmessageerror!({ data: null } as MessageEvent);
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

describe('the face worker client, when the worker misbehaves', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A client whose workers are kept in [workers], newest last. */
  function client() {
    const workers: FakeWorker[] = [];
    const faces = new FaceWorkerClient(() => { const w = new FakeWorker(); workers.push(w); return w; });
    return { faces, workers };
  }

  it('the silence limit is generous next to a photo’s measured face cost (about 130 ms)', () => {
    expect(FACE_WORKER_SILENCE_MS).toBeGreaterThanOrEqual(100 * 130);
  });

  it('a worker that stops answering fails what waits once the limit has passed, and the next photo starts a new one', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { faces, workers } = client();
    const one = faces.find(image());
    const two = faces.find(image());
    const outcomes = Promise.allSettled([one, two]);
    await vi.advanceTimersByTimeAsync(FACE_WORKER_SILENCE_MS - 1);
    expect(workers[0]!.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const [a, b] = await outcomes;
    expect(a).toMatchObject({ status: 'rejected', reason: { message: 'The face worker did not answer within 30 s' } });
    expect(b).toMatchObject({ status: 'rejected', reason: { message: 'The face worker did not answer within 30 s' } });
    expect(workers[0]!.terminated).toBe(true);
    const three = faces.find(image());
    expect(workers).toHaveLength(2);
    workers[1]!.answer({ id: workers[1]!.received[0]!.id, faces: [FACE] });
    expect(await three).toEqual([FACE]);
  });

  it('counts the limit from the last answer, so photos queued behind slow ones are not failed for waiting their turn', async () => {
    vi.useFakeTimers();
    const { faces, workers } = client();
    const found = [faces.find(image()), faces.find(image()), faces.find(image())];
    for (const request of workers[0]!.received) {
      await vi.advanceTimersByTimeAsync(FACE_WORKER_SILENCE_MS - 1);
      workers[0]!.answer({ id: request.id, faces: [] });
    }
    expect(await Promise.all(found)).toEqual([[], [], []]);
    expect(workers[0]!.terminated).toBe(false);
    // Nothing waits: no limit runs, however long the worker is idle.
    await vi.advanceTimersByTimeAsync(10 * FACE_WORKER_SILENCE_MS);
    expect(workers[0]!.terminated).toBe(false);
  });

  it('an answer that cannot be read fails everything waiting, and the next photo starts a new worker', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { faces, workers } = client();
    const one = faces.find(image());
    workers[0]!.garble();
    await expect(one).rejects.toThrow('The face worker sent an answer that could not be read');
    expect(workers[0]!.terminated).toBe(true);
    void faces.find(image());
    expect(workers).toHaveLength(2);
  });

  it('an answer without a request number is one that cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { faces, workers } = client();
    const one = faces.find(image());
    workers[0]!.onmessage!({ data: { faces: [] } } as unknown as MessageEvent<FaceResponse>);
    await expect(one).rejects.toThrow('The face worker sent an answer that could not be read');
    expect(workers[0]!.terminated).toBe(true);
  });

  it('a photo that cannot be sent to the worker fails at once, and is not left waiting', async () => {
    vi.useFakeTimers();
    const { faces, workers } = client();
    const fine = faces.find(image());
    workers[0]!.postMessage = () => { throw new DOMException('could not be cloned', 'DataCloneError'); };
    await expect(faces.find(image())).rejects.toThrow('The photo could not be sent to the face worker: could not be cloned');
    workers[0]!.answer({ id: workers[0]!.received[0]!.id, faces: [FACE] });
    expect(await fine).toEqual([FACE]);
    // Nothing is left waiting, so the silence limit does not give up on a worker that is fine.
    await vi.advanceTimersByTimeAsync(2 * FACE_WORKER_SILENCE_MS);
    expect(workers[0]!.terminated).toBe(false);
  });

  it('an answer for a request nothing waits for is logged, not dropped silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { faces, workers } = client();
    const one = faces.find(image());
    workers[0]!.answer({ id: 999, faces: [] });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('request 999'));
    workers[0]!.answer({ id: workers[0]!.received[0]!.id, faces: [FACE] });
    expect(await one).toEqual([FACE]);
    expect(workers[0]!.terminated).toBe(false);
  });
});
