// What the library's videos add up to, for the developer page dev-videos.html: how many, how long,
// how large, and whether they count against storage. It answers milestone 5's "check first" in
// docs/cleanup-roadmap.md before anything about videos goes into the product. Only read requests:
// the library listing again (for each video's length) and the file info request (getMediaInfo).
// Nothing is saved and nothing is trashed.

import type { LibraryPageDto, MediaInfoDto, MediaInfoDtoBatch } from '../../page/normalize';
import type { ReadOp } from '../../shared/protocol';
import { count, n } from '../shared/format';
import { googleProblemLine, INCOMPATIBLE_TEXT, isIncompatible, logGoogleProblem } from '../shared/googleProblems';
import { requestDetails } from '../shared/problemLog';
import { SourceError, type RunOp } from '../scan/source';

/** Videos asked about in one file info request (Google takes up to MAX_MEDIA_INFO_BATCH). */
export const INFO_BATCH = 1000;
/** Tries of a request that failed for a reason that passes (network, too many requests). */
const TRIES = 3;
const RETRY_WAIT_MS = 2000;

export interface SurveyVideo {
  mediaKey: string;
  takenAtMs: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  /** Whether the item is the account's own upload (the listing's ownership flag); null when not given. */
  isOwned: boolean | null;
}

export type FileInfo = Omit<MediaInfoDto, 'mediaKey'>;

export interface Survey {
  /** Every item in the library listing, photos too. */
  libraryItems: number;
  /** Items whose type is unknown (video details without a length). */
  unknownType: number;
  videos: SurveyVideo[];
  /** File info by media key, for every video. */
  info: Map<string, FileInfo>;
  /** The structure of the first file info answer, without its values (page/skeleton.ts). */
  infoShape: unknown;
  /** The structure of that answer's first row, in depth (lists up to 64 entries). */
  infoRowShape: unknown;
}

export interface SurveyDeps {
  run: RunOp;
  /** The account the survey is for; an answer from any other stops it. */
  account: string;
  onProgress: (text: string) => void;
  wait?: (ms: number) => Promise<void>;
}

/** Reads the whole library listing, then the file info of every video in it. */
export async function surveyVideos({ run, account, onProgress, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: SurveyDeps): Promise<Survey> {
  const call = async <T>(op: ReadOp, params: Record<string, unknown>): Promise<T & { accountFingerprint: string }> => {
    for (let attempt = 1; ; attempt++) {
      const result = await run(op, params);
      if (result === undefined) throw new SourceError('TRANSIENT', 'No answer from the extension');
      if (result.ok) {
        const data = result.data as T & { accountFingerprint: string };
        if (data.accountFingerprint !== account) throw new Error('Google Photos switched to another account while the videos were read.');
        return data;
      }
      const e = result.error;
      const passing = e.kind === 'TRANSIENT' || e.kind === 'RATE_LIMIT';
      if (!passing || attempt === TRIES) throw new SourceError(e.kind, e.message, e.httpStatus ?? null, e.rpcCode ?? null, requestDetails(op, params), e.diagnostic ?? null);
      await wait(RETRY_WAIT_MS * attempt);
    }
  };

  // The listing can name an item twice (it moves while being read); each counts once.
  const videos = new Map<string, SurveyVideo>();
  const items = new Set<string>();
  let unknownType = 0;
  let pageToken: string | null = null;
  let pages = 0;
  do {
    const page: LibraryPageDto = await call<LibraryPageDto>('listLibraryPage', pageToken ? { pageToken } : {});
    for (const item of page.items) {
      if (items.has(item.mediaKey)) continue;
      items.add(item.mediaKey);
      if (item.mediaType === null) unknownType++;
      if (item.mediaType === 'VIDEO') videos.set(item.mediaKey, { mediaKey: item.mediaKey, takenAtMs: item.takenAtMs, durationMs: item.durationMs, width: item.width, height: item.height, isOwned: item.isOwned });
    }
    pageToken = page.nextPageToken;
    onProgress(`Reading the library: ${count(++pages, 'page', 'pages')}, ${count(items.size, 'item', 'items')}, ${count(videos.size, 'video', 'videos')} so far`);
  } while (pageToken !== null);

  const keys = [...videos.keys()];
  const info = new Map<string, FileInfo>();
  let infoShape: unknown = null;
  let infoRowShape: unknown = null;
  for (let i = 0; i < keys.length; i += INFO_BATCH) {
    const batch = keys.slice(i, i + INFO_BATCH);
    const answer = await call<MediaInfoDtoBatch & { shapeSample?: unknown; rowShapeSample?: unknown }>('getMediaInfo', i === 0 ? { mediaKeys: batch, includeShape: true } : { mediaKeys: batch });
    if (i === 0) {
      infoShape = answer.shapeSample ?? null;
      infoRowShape = answer.rowShapeSample ?? null;
    }
    for (const { mediaKey, ...rest } of answer.items) info.set(mediaKey, rest);
    onProgress(`Reading file sizes: ${n(info.size)} of ${count(keys.length, 'video', 'videos')}`);
  }
  return { libraryItems: items.size, unknownType, videos: [...videos.values()], info, infoShape, infoRowShape };
}

/** What the page says when the survey stopped: the text, then details for whoever fixes it. */
export interface SurveyProblem {
  text: string;
  details: string[];
}

/**
 * Why the survey stopped. A changed answer from Google is logged (and kept for Copy diagnostics)
 * with the structure of what the page script saw, which is shown too: it is never a value.
 */
export function surveyProblem(error: unknown): SurveyProblem {
  if (error instanceof SourceError) {
    if (isIncompatible(error.kind)) {
      const problem = logGoogleProblem('scan: videos (developer page)', error);
      return { text: INCOMPATIBLE_TEXT, details: [googleProblemLine(problem), ...(error.diagnostic === null ? [] : [JSON.stringify(error.diagnostic)])] };
    }
    return { text: `Stopped: ${error.message} (${error.kind}). Nothing in your library was changed; try again.`, details: [] };
  }
  console.warn('Photo Cleaner: the video survey stopped', error);
  return { text: error instanceof Error ? error.message : String(error), details: [] };
}

// --- what the page shows ---

/** One row of a table: a label and its numbers, already in words. */
export interface SurveyRow {
  label: string;
  videos: string;
  length: string;
  size: string;
}

export interface LargeVideo {
  rank: number;
  mediaKey: string;
  size: string;
  length: string;
  dimensions: string;
  taken: string;
  storage: string;
  owner: string;
}

export interface SurveyView {
  /** The headline numbers, one line each. */
  lines: string[];
  storageRows: SurveyRow[];
  /** The same, split by whose upload each video is. */
  ownerRows: SurveyRow[];
  lengthRows: SurveyRow[];
  largest: LargeVideo[];
  sameLengthLines: string[];
  /** The lengths most videos share, most first. */
  commonLengths: SurveyRow[];
  /** The first file info answer's structure, as JSON, for docs/connector-findings.md. */
  infoShape: string;
  /** Its first row's structure in depth, as JSON. */
  infoRowShape: string;
}

/** Length groups of milestone 5, in ms: from (inclusive) and to (exclusive). */
export const LENGTH_GROUPS: readonly { label: string; fromMs: number; toMs: number }[] = [
  { label: 'Under 3 s', fromMs: 0, toMs: 3_000 },
  { label: '3–60 s', fromMs: 3_000, toMs: 60_000 },
  { label: '1–5 min', fromMs: 60_000, toMs: 300_000 },
  { label: 'Over 5 min', fromMs: 300_000, toMs: Infinity },
];

const LARGEST = 20;
const COMMON_LENGTHS = 10;

/** "1.2 GB", "340 MB", "12 KB": decimal units, as Google One shows storage. */
export function bytesText(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return unit === 0 ? `${value} bytes` : `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** "0.4 s", "12.3 s", "4 min 05 s", "2 h 03 min". */
export function lengthText(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${String(Math.floor(seconds % 60)).padStart(2, '0')} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Whose upload a video is, by the listing's ownership flag (the one that protects items owned by others). */
export function ownerText(isOwned: boolean | null): string {
  return isOwned === null ? 'owner not given' : isOwned ? 'yours' : "someone else's";
}

/** How a video's file counts against storage, as GPTK reads the codes (storage 1: it counts; quality 2: original). */
export function storageText(info: FileInfo | undefined): string {
  if (info === undefined) return 'no file info';
  const storage = info.storageCode === null ? 'storage not given' : info.storageCode === 1 ? 'counts against storage' : `storage code ${info.storageCode} (doesn't count)`;
  const quality = info.qualityCode === null ? 'quality not given' : info.qualityCode === 2 ? 'original quality' : `quality code ${info.qualityCode}`;
  return `${storage}, ${quality}`;
}

interface Totals {
  videos: number;
  lengthMs: number;
  withoutLength: number;
  sizeBytes: number;
  withoutSize: number;
}

function totals(videos: SurveyVideo[], info: Map<string, FileInfo>): Totals {
  const t: Totals = { videos: videos.length, lengthMs: 0, withoutLength: 0, sizeBytes: 0, withoutSize: 0 };
  for (const v of videos) {
    if (v.durationMs === null) t.withoutLength++;
    else t.lengthMs += v.durationMs;
    const size = info.get(v.mediaKey)?.sizeBytes ?? null;
    if (size === null) t.withoutSize++;
    else t.sizeBytes += size;
  }
  return t;
}

function row(label: string, t: Totals): SurveyRow {
  return {
    label,
    videos: n(t.videos),
    length: lengthText(t.lengthMs) + (t.withoutLength > 0 ? ` (${n(t.withoutLength)} without a length)` : ''),
    size: bytesText(t.sizeBytes) + (t.withoutSize > 0 ? ` (${n(t.withoutSize)} without a size)` : ''),
  };
}

/** Videos grouped by [keyOf], the groups in order of their first video. */
function groupBy<K>(videos: SurveyVideo[], keyOf: (v: SurveyVideo) => K): Map<K, SurveyVideo[]> {
  const groups = new Map<K, SurveyVideo[]>();
  for (const v of videos) {
    const key = keyOf(v);
    const group = groups.get(key);
    if (group) group.push(v);
    else groups.set(key, [v]);
  }
  return groups;
}

export function surveyView(survey: Survey): SurveyView {
  const { videos, info } = survey;
  const all = totals(videos, info);
  const lines = [
    `${count(all.videos, 'video', 'videos')} among ${count(survey.libraryItems, 'item', 'items')} in the library` +
      (survey.unknownType > 0 ? `; ${count(survey.unknownType, 'item', 'items')} of unknown type (video details without a length)` : ''),
    `Total length: ${lengthText(all.lengthMs)}` + (all.withoutLength > 0 ? ` (${count(all.withoutLength, 'video', 'videos')} without a length)` : ''),
    `Total size: ${bytesText(all.sizeBytes)}` + (all.withoutSize > 0 ? ` (${count(all.withoutSize, 'video', 'videos')} without a size)` : ''),
  ];

  const byStorage = groupBy(videos, (v) => storageText(info.get(v.mediaKey)));
  const storageRows = [...byStorage].sort((a, b) => b[1].length - a[1].length).map(([label, group]) => row(label, totals(group, info)));
  const byOwner = groupBy(videos, (v) => `${ownerText(v.isOwned)}: ${storageText(info.get(v.mediaKey))}`);
  const ownerRows = [...byOwner].sort((a, b) => b[1].length - a[1].length).map(([label, group]) => row(label, totals(group, info)));

  const lengthRows = LENGTH_GROUPS.map((g) => row(g.label, totals(videos.filter((v) => v.durationMs !== null && v.durationMs >= g.fromMs && v.durationMs < g.toMs), info)));
  const unknownLength = videos.filter((v) => v.durationMs === null);
  if (unknownLength.length > 0) lengthRows.push(row('No length', totals(unknownLength, info)));

  const sized = videos.flatMap((v) => {
    const sizeBytes = info.get(v.mediaKey)?.sizeBytes ?? null;
    return sizeBytes === null ? [] : [{ v, sizeBytes }];
  });
  const largest = sized
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, LARGEST)
    .map(({ v, sizeBytes }, i) => ({
      rank: i + 1,
      mediaKey: v.mediaKey,
      size: bytesText(sizeBytes),
      length: v.durationMs === null ? 'no length' : lengthText(v.durationMs),
      dimensions: v.width !== null && v.height !== null ? `${v.width} × ${v.height}` : 'not given',
      taken: new Date(v.takenAtMs).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' }),
      storage: storageText(info.get(v.mediaKey)),
      owner: ownerText(v.isOwned),
    }));

  const timed = videos.filter((v) => v.durationMs !== null);
  const sameLength = [...groupBy(timed, (v) => v.durationMs!).values()].filter((g) => g.length > 1);
  const sharing = sameLength.reduce((sum, g) => sum + g.length, 0);
  // A video without the value is never the same as another.
  const alsoSameSize = sameLength.flatMap((g) => [...groupBy(g, (v) => (v.width === null || v.height === null ? v.mediaKey : `${v.width}×${v.height}`)).values()].filter((d) => d.length > 1));
  const alsoSameBytes = sameLength.flatMap((g) => [...groupBy(g, (v) => info.get(v.mediaKey)?.sizeBytes ?? v.mediaKey).values()].filter((d) => d.length > 1));
  const sameLengthLines = [
    `${count(sharing, 'video has', 'videos have')} the same length to the millisecond as another video, in ${count(sameLength.length, 'group', 'groups')}` +
      (sameLength.length > 0 ? `; the largest group has ${n(Math.max(...sameLength.map((g) => g.length)))}` : ''),
    `Of those, ${count(alsoSameSize.reduce((sum, g) => sum + g.length, 0), 'video', 'videos')} also share their width and height (${count(alsoSameSize.length, 'group', 'groups')}): possible duplicates`,
    `And ${count(alsoSameBytes.reduce((sum, g) => sum + g.length, 0), 'video', 'videos')} also share their file size to the byte (${count(alsoSameBytes.length, 'group', 'groups')}): likely the same file`,
  ];
  const commonLengths = [...sameLength].sort((a, b) => b.length - a.length).slice(0, COMMON_LENGTHS)
    .map((g) => row(`${n(g[0]!.durationMs!)} ms`, totals(g, info)));

  return { lines, storageRows, ownerRows, lengthRows, largest, sameLengthLines, commonLengths, infoShape: JSON.stringify(survey.infoShape), infoRowShape: JSON.stringify(survey.infoRowShape) };
}
