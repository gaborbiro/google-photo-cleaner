// The background page's side of the face worker (ai/faceWorker.ts): one worker, started on the first photo,
// answering each photo's request by its number. If the worker breaks, what was waiting fails (the analysis
// then counts it as the AI failing) and the next photo starts a new worker.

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
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

export class FaceWorkerClient implements FaceFinder {
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (faces: Face[]) => void; reject: (error: Error) => void }>();

  constructor(private readonly start: () => WorkerLike) {}

  find(image: RgbaImage): Promise<Face[]> {
    const worker = this.worker ?? this.started();
    const id = this.nextId++;
    // A copy goes to the worker: the analysis still needs the pixels (quality), and a transferred buffer is gone.
    const data = new Uint8ClampedArray(image.data);
    return new Promise<Face[]>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      worker.postMessage({ id, image: { data, width: image.width, height: image.height } }, [data.buffer]);
    });
  }

  private started(): WorkerLike {
    const worker = this.start();
    worker.onmessage = (event) => {
      const response = event.data;
      const waiter = this.waiting.get(response.id);
      if (!waiter) return;
      this.waiting.delete(response.id);
      if ('faces' in response) waiter.resolve(response.faces);
      else waiter.reject(new Error(`The face model failed: ${response.error}`));
    };
    worker.onerror = (event) => {
      // The worker itself broke (it couldn't start, or crashed): everything waiting fails, and the next photo gets a new one.
      const error = new Error(`The face worker stopped: ${event.message || 'no reason given'}`);
      for (const waiter of this.waiting.values()) waiter.reject(error);
      this.waiting.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    this.worker = worker;
    return worker;
  }
}

/** The face worker of the background page, from the extension's own face-worker.js. */
export function faceWorker(): FaceWorkerClient {
  return new FaceWorkerClient(() => new Worker(chrome.runtime.getURL('face-worker.js'), { type: 'module' }) as unknown as WorkerLike);
}
