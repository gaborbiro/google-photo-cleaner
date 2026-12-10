// Where the analysis is saved: each photo's fingerprint (embedding) and quality, the faces in it, its upload
// time and size, and the detail each account's library is analysed at. Only numbers: no images.

import { committed, openDatabase, prefixRange, request, STORES } from '../shared/db';
import type { Face } from './faces';
import type { Detail } from './model';
import type { Quality } from './quality';
import type { MediaKey } from '../../shared/ids';

export interface StoredEmbedding {
  modelKey: string;
  mediaKey: MediaKey;
  account: string;
  /** L2-normalised, so the dot product of two is their cosine similarity. */
  vector: Float32Array;
  quality: Quality;
  createdAtMs: number;
}

/** The faces the face model found in one photo (none is an answer too: looked at, no face). */
export interface StoredFaces {
  account: string;
  /** The face model and how it ran ([FACE_MODEL]): faces found another way are found afresh. */
  model: string;
  mediaKey: MediaKey;
  faces: Face[];
}

export interface PhotoInfo {
  account: string;
  mediaKey: MediaKey;
  uploadedAtMs: number | null;
  width: number | null;
  height: number | null;
}

/** Chosen once per account by the speed check; a library is never analysed at two details. */
export interface AnalysisSettings {
  account: string;
  detail: Detail;
  modelKey: string;
  /** What the speed check measured, at the preferred detail. */
  measuredPhotosPerSecond: number;
  chosenAtMs: number;
}

export class IndexedDbAnalysisStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private database(): Promise<IDBDatabase> {
    // Opened again on the next call after a failed open (an upgrade blocked by an older page) or
    // after the connection closed (a newer version took over, or the data was erased).
    this.db ??= openDatabase(this.factory, () => (this.db = null)).catch((error: unknown) => {
      this.db = null;
      throw error;
    });
    return this.db;
  }

  private async tx(stores: string[], mode: IDBTransactionMode): Promise<IDBTransaction> {
    return (await this.database()).transaction(stores, mode);
  }

  async settings(account: string): Promise<AnalysisSettings | null> {
    const tx = await this.tx([STORES.analysisSettings], 'readonly');
    return (await request(tx.objectStore(STORES.analysisSettings).get(account) as IDBRequest<AnalysisSettings | undefined>)) ?? null;
  }

  async saveSettings(settings: AnalysisSettings): Promise<void> {
    const tx = await this.tx([STORES.analysisSettings], 'readwrite');
    tx.objectStore(STORES.analysisSettings).put(settings);
    await committed(tx);
  }

  /** Keys of [account]'s photos already analysed with [modelKey]. */
  async analysedKeys(modelKey: string, account: string): Promise<Set<MediaKey>> {
    const tx = await this.tx([STORES.fingerprints], 'readonly');
    const keys = await request(tx.objectStore(STORES.fingerprints).getAllKeys(prefixRange(account, modelKey)));
    return new Set(keys.map((k) => (k as IDBValidKey[])[2] as MediaKey));
  }

  async saveEmbedding(embedding: StoredEmbedding): Promise<void> {
    const tx = await this.tx([STORES.fingerprints], 'readwrite');
    tx.objectStore(STORES.fingerprints).put(embedding);
    await committed(tx);
  }

  /** Every fingerprint of [account] made with [modelKey]. */
  async embeddings(modelKey: string, account: string): Promise<StoredEmbedding[]> {
    const tx = await this.tx([STORES.fingerprints], 'readonly');
    return request(tx.objectStore(STORES.fingerprints).getAll(prefixRange(account, modelKey)) as IDBRequest<StoredEmbedding[]>);
  }

  /** One photo's fingerprint, without reading a large library's other fingerprints. */
  async embedding(modelKey: string, account: string, mediaKey: MediaKey): Promise<StoredEmbedding | null> {
    const tx = await this.tx([STORES.fingerprints], 'readonly');
    const key = [account, modelKey, mediaKey];
    return (await request(tx.objectStore(STORES.fingerprints).get(key) as IDBRequest<StoredEmbedding | undefined>)) ?? null;
  }

  /** Keys of [account]'s photos the face model [model] has looked at. */
  async facedKeys(model: string, account: string): Promise<Set<MediaKey>> {
    const tx = await this.tx([STORES.faces], 'readonly');
    const keys = await request(tx.objectStore(STORES.faces).getAllKeys(prefixRange(account, model)));
    return new Set(keys.map((k) => (k as IDBValidKey[])[2] as MediaKey));
  }

  async saveFaces(faces: StoredFaces): Promise<void> {
    const tx = await this.tx([STORES.faces], 'readwrite');
    tx.objectStore(STORES.faces).put(faces);
    await committed(tx);
  }

  /** Every photo of [account] the face model [model] has looked at, with its faces. */
  async faces(model: string, account: string): Promise<StoredFaces[]> {
    const tx = await this.tx([STORES.faces], 'readonly');
    return request(tx.objectStore(STORES.faces).getAll(prefixRange(account, model)) as IDBRequest<StoredFaces[]>);
  }

  async savePhotoInfo(info: PhotoInfo[]): Promise<void> {
    if (info.length === 0) return;
    const tx = await this.tx([STORES.photoInfo], 'readwrite');
    const store = tx.objectStore(STORES.photoInfo);
    for (const i of info) store.put(i);
    await committed(tx);
  }

  async photoInfo(account: string): Promise<PhotoInfo[]> {
    const tx = await this.tx([STORES.photoInfo], 'readonly');
    return request(tx.objectStore(STORES.photoInfo).getAll(prefixRange(account)) as IDBRequest<PhotoInfo[]>);
  }
}
