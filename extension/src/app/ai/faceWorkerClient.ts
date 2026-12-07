// The background page's side of the face worker (ai/faceWorker.ts): one worker, started on the first photo,
// answering each photo's request by its number. If the worker breaks, stops answering, or sends an answer
// that can't be read, what was waiting fails (the analysis then counts it as the AI failing) and the next
// photo starts a new worker.

import type { FaceFinder } from './analysis';
import type { Face } from './faces';
import type { RgbaImage } from './quality';

export interface FaceRequest {
  id: number;
  image: RgbaImage;
}

export type FaceResponse = { id: number; faces: Face[] } | { id: number; error: string };

/** What the client needs of a worker: a browser Worker, or a fake in the tests. */
export interface WorkerLike {
  postMessage(message: FaceRequest, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<FaceResponse>) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

/**
 * How long the worker may go without answering while photos wait for it, before it counts as hung. A
 * photo's faces cost about 100–130 ms on one core (51 ms a look, two looks: test/cpu/photoCost.cpu.ts,
 * 2026-12-07; docs/roadmap.md, RTX 2070). The first photo also loads the face model, and a slow or busy
 * computer may be many times slower: 30 s is over 200 times a photo's cost. It counts from the last answer,
 * not from each request, so photos queued behind a slow one are not failed for waiting their turn.
 */
export const FACE_WORKER_SILENCE_MS = 30_000;

export class FaceWorkerClient implements FaceFinder {
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (faces: Face[]) => void; reject: (error: Error) => void }>();
  private silence: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly start: () => WorkerLike, private readonly silenceMs = FACE_WORKER_SILENCE_MS) {}

  find(image: RgbaImage): Promise<Face[]> {
    const worker = this.worker ?? this.started();
    const id = this.nextId++;
    // A copy goes to the worker: the analysis still needs the pixels (quality), and a transferred buffer is gone.
    const data = new Uint8ClampedArray(image.data);
    return new Promise<Face[]>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, image: { data, width: image.width, height: image.height } }, [data.buffer]);
      } catch (error) {
        this.waiting.delete(id);
        reject(new Error(`The photo could not be sent to the face worker: ${error instanceof Error ? error.message : String(error)}`));
        return;
      }
      if (this.silence === null) this.listen(worker);
    });
  }

  private started(): WorkerLike {
    const worker = this.start();
    worker.onmessage = (event) => {
      const response = event.data as FaceResponse | null | undefined;
      if (typeof response !== 'object' || response === null || typeof response.id !== 'number') {
        this.broken(worker, new Error('The face worker sent an answer that could not be read'));
        return;
      }
      const waiter = this.waiting.get(response.id);
      if (!waiter) {
        // Already failed (the worker was given up on) or never asked: nobody waits for it.
        console.warn(`Photo Cleaner: the face worker answered request ${response.id}, which nothing is waiting for`);
        return;
      }
      this.waiting.delete(response.id);
      this.listen(worker);
      if ('faces' in response) waiter.resolve(response.faces);
      else waiter.reject(new Error(`The face model failed: ${response.error}`));
    };
    worker.onmessageerror = () => {
      // An answer arrived that could not be read: which photo it was for is unknown, so all waiting fail.
      this.broken(worker, new Error('The face worker sent an answer that could not be read'));
    };
    worker.onerror = (event) => {
      // The worker itself broke (it couldn't start, or crashed).
      this.broken(worker, new Error(`The face worker stopped: ${event.message || 'no reason given'}`));
    };
    this.worker = worker;
    return worker;
  }

  /** (Re)starts the wait for [worker]'s next answer while photos wait for one; stops it when none do. */
  private listen(worker: WorkerLike): void {
    if (this.silence !== null) clearTimeout(this.silence);
    this.silence = null;
    if (this.waiting.size === 0) return;
    this.silence = setTimeout(() => {
      this.silence = null;
      this.broken(worker, new Error(`The face worker did not answer within ${this.silenceMs / 1000} s`));
    }, this.silenceMs);
  }

  /** [worker] can't be trusted with more photos: everything waiting fails with [error], and the next photo gets a new one. */
  private broken(worker: WorkerLike, error: Error): void {
    if (this.worker !== worker) return; // already given up on
    console.warn('Photo Cleaner: giving up on the face worker', error.message);
    for (const waiter of this.waiting.values()) waiter.reject(error);
    this.waiting.clear();
    if (this.silence !== null) clearTimeout(this.silence);
    this.silence = null;
    worker.terminate();
    this.worker = null;
  }
}

/** The face worker of the background page, from the extension's own face-worker.js. */
export function faceWorker(): FaceWorkerClient {
  return new FaceWorkerClient(() => new Worker(chrome.runtime.getURL('face-worker.js'), { type: 'module' }) as unknown as WorkerLike);
}
