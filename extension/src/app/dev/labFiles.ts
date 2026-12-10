// The files the developer clutter page writes: contact sheets, review files, and the lab folder they go to.

import { categorySamples, countLine, photoCaption, type CategoryCount } from '../search/clutter';
import { axisBreakdown, reviewText, type AxisSettings, type PairException } from '../search/clutterAxes';
import { LAB_DB_NAME } from '../shared/constants';
import { WORKTREE } from '../shared/version';
import type { Face } from '../ai/faces';
import { SAMPLE, type Preview } from './clutterUi';
import { SIDE_ROWS, type AxisWorked, type Scores, facesOf } from './axesWork';

/** A contact sheet's columns, and each photo's cell (px): numbered photos, to review away from the page. */
const SHEET_COLUMNS = 6;
// 192 px: still recognisable, and a sheet half the size of one at 256 for the agent reading it (lab/).
export const SHEET_CELL = 192;
/** The most photos each side of a googleScreenshots comparison draws on sheets (ten sheets). */
export const GOOGLE_SHEETS_MAX = 240;
/** A zoom sheet's columns and photos (a lab request's zoom): a few at a time, large. */
export const ZOOM_COLUMNS = 2;
/** The face trial's sheets: large enough to see the boxes. */
export const FACE_CELL = 320;
export const FACE_COLUMNS = 4;
export const FACE_PER_SHEET = 16;
export const ZOOM_PER_SHEET = 4;

/**
 * [photos] as one numbered contact sheet (PNG), their previews fitted into square cells of [cell] px in [columns];
 * "no preview" where there is none. Larger cells for a closer look (a lab request's zoom).
 */
export async function contactSheet(photos: { number: number; url: string | null; boxes?: Face[]; note?: string }[], cell = SHEET_CELL, columns = SHEET_COLUMNS): Promise<Blob> {
  const rows = Math.ceil(photos.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cell;
  canvas.height = rows * cell;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('This browser can’t draw a contact sheet');
  g.fillStyle = '#111';
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, p] of photos.entries()) {
    const [x, y] = [(i % columns) * cell, Math.floor(i / columns) * cell];
    if (p.url) {
      const image = new Image();
      image.src = p.url;
      await image.decode();
      const fit = Math.min((cell - 4) / image.width, (cell - 4) / image.height);
      const [w, h] = [image.width * fit, image.height * fit];
      const [left, top] = [x + (cell - w) / 2, y + (cell - h) / 2];
      g.drawImage(image, left, top, w, h);
      // Faces the trial found (2026-11-28), drawn where they are.
      g.strokeStyle = '#0f0';
      g.lineWidth = 3;
      for (const f of p.boxes ?? []) g.strokeRect(left + f.x * w, top + f.y * h, f.w * w, f.h * h);
    } else {
      g.fillStyle = '#888';
      g.font = '16px sans-serif';
      g.fillText('no preview', x + 8, y + cell / 2);
    }
    g.fillStyle = '#000c';
    g.fillRect(x + 2, y + 2, 58, 30);
    g.fillStyle = '#ff0';
    g.font = 'bold 22px sans-serif';
    g.fillText(`#${p.number}`, x + 6, y + 25);
    if (p.note) {
      g.font = 'bold 18px sans-serif';
      const width = g.measureText(p.note).width;
      g.fillStyle = '#000c';
      g.fillRect(x + 2, y + cell - 30, width + 10, 28);
      g.fillStyle = '#0f0';
      g.fillText(p.note, x + 7, y + cell - 10);
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The contact sheet couldn’t be saved'))), 'image/png'));
}

/**
 * A category's review files: a numbered contact sheet each of Riskiest, Lowest scores and Just missed
 * (numbered through), and one text file with every photo's scores.
 */
export async function reviewFiles(count: CategoryCount, worked: AxisWorked, scores: Scores, settings: AxisSettings, settingsLine: string, exceptions: PairException[], preview: Preview): Promise<{ name: string; blob: Blob }[]> {
  const samples = categorySamples(count, SAMPLE);
  const id = count.category.id;
  // A small category (no more photos than a sample) has nothing beyond Best: then Best is reviewed instead.
  const groups = count.trashable.length <= SAMPLE
    ? ([['Best', samples.best], ['Just missed', samples.justMissed]] as const)
    : ([['Riskiest', samples.riskiest], ['Lowest scores', samples.lowestScores], ['Just missed', samples.justMissed]] as const);
  let number = 0;
  const files: { name: string; blob: Blob }[] = [];
  const reviewed = [];
  for (const [sample, photos] of groups) {
    const sheet = [];
    for (const photo of photos) {
      number++;
      const thumbUrl = worked.photos.get(photo.mediaKey)?.thumbUrl ?? null;
      sheet.push({ number, url: thumbUrl ? await preview(thumbUrl, SHEET_CELL) : null });
      const row = scores.rows.get(photo.mediaKey);
      if (!row) throw new Error('A counted photo is missing from the scores');
      reviewed.push({ number, sample, caption: photoCaption(photo), breakdown: axisBreakdown(row, scores.scored, scores.overlap, settings, exceptions, SIDE_ROWS, facesOf(photo.mediaKey)) });
    }
    if (sheet.length > 0) files.push({ name: `${id}-${sample.toLowerCase().replace(/ /g, '-')}.png`, blob: await contactSheet(sheet) });
  }
  files.push({ name: `${id}.txt`, blob: new Blob([reviewText(countLine(count), settingsLine, reviewed)], { type: 'text/plain' }) });
  return files;
}

/** Chrome's folders (File System Access), which the DOM types this project builds with don't name. */
export interface WritableFolder {
  getFileHandle(name: string, options: { create: boolean }): Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>; getFile(): Promise<File> }>;
  getDirectoryHandle(name: string, options: { create: boolean }): Promise<WritableFolder>;
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}

/** Chrome's folder picker. */
export function pickFolder(): Promise<WritableFolder> {
  return (window as unknown as { showDirectoryPicker(options: { mode: 'readwrite' }): Promise<WritableFolder> }).showDirectoryPicker({ mode: 'readwrite' });
}

/** [content] written to [name] in [folder], replacing what was there. */
export async function writeFile(folder: WritableFolder, name: string, content: Blob | string): Promise<void> {
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await writable.write(typeof content === 'string' ? new Blob([content], { type: 'text/plain' }) : content);
  await writable.close();
}

/**
 * The lab folder, kept in a small database of the developer page's own (a folder can't be kept in
 * localStorage), so it is found again after a reload; Chrome then asks once more for permission.
 */
const LAB_DB = LAB_DB_NAME;
function labStore<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(LAB_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folder');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = act(open.result.transaction('folder', mode).objectStore('folder'));
      request.onsuccess = () => {
        resolve(request.result);
        open.result.close();
      };
      request.onerror = () => reject(request.error);
    };
  });
}
/**
 * Each worktree's build keeps a lab folder of its own (WORKTREE): a browser of its own made as a copy of the main
 * one (`npm run try`) would otherwise pick up the main checkout's lab folder, and its lab runs would clash with the
 * main one's. The main checkout's build keeps it as before.
 */
const LAB_KEY = WORKTREE === null ? 'lab' : `lab:${WORKTREE}`;
export const keepLabFolder = (folder: WritableFolder) => labStore('readwrite', (s) => s.put(folder, LAB_KEY));
export const findLabFolder = () => labStore<WritableFolder | undefined>('readonly', (s) => s.get(LAB_KEY) as IDBRequest<WritableFolder | undefined>);

/** The lab folder as the page has it: none yet, found again but needing permission, or watched; [message] says what it is doing. */
export interface LabConnection {
  folder: WritableFolder | null;
  state: 'none' | 'reconnect' | 'watching';
  message: string;
}

/** How often the page looks for a new request in the lab folder (ms). */
export const LAB_POLL_MS = 3000;
