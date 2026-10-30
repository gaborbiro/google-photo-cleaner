import { describe, expect, it, vi } from 'vitest';
import { normalizeMediaInfo, normalizeTimelinePage } from '../../src/page/normalize';
import { OpFailure } from '../../src/page/rpc';
import type { OpResult, ReadOp } from '../../src/shared/protocol';
import { SourceError } from '../../src/app/scan/source';
import { bytesText, INFO_BATCH, lengthText, surveyProblem, surveyVideos, surveyView, type FileInfo, type Survey, type SurveyVideo } from '../../src/app/videos/survey';
import { INCOMPATIBLE_TEXT } from '../../src/app/shared/googleProblems';
import { marker, mediaInfoPayload, mediaKey, rawLibraryItem, rawMediaInfoRow, timelinePayload } from '../fixtures';

const ACCOUNT = 'abcdef0123456789';

/** A library of [pages] (raw rows), read through the page script's own reading, and file info for every video. */
function fakeGoogle(pages: unknown[][], sizes: Map<string, number>, fail: (op: ReadOp, call: number) => OpResult | null = () => null) {
  const calls: { op: ReadOp; params: Record<string, unknown> }[] = [];
  const run = async (op: ReadOp, params: Record<string, unknown>): Promise<OpResult> => {
    calls.push({ op, params });
    const failed = fail(op, calls.length);
    if (failed) return failed;
    try {
      if (op === 'listLibraryPage') {
        const index = params['pageToken'] ? Number(String(params['pageToken']).slice(6, 9)) : 0;
        const next = index + 1 < pages.length ? marker(String(index + 1).padStart(3, '0')) : null;
        return { ok: true, data: { ...normalizeTimelinePage(timelinePayload(pages[index]!, next)), accountFingerprint: ACCOUNT } };
      }
      if (op === 'getMediaInfo') {
        const keys = params['mediaKeys'] as string[];
        const page = normalizeMediaInfo(mediaInfoPayload(keys.map((k) => rawMediaInfoRow(k, { sizeBytes: sizes.get(k) ?? null }))), keys);
        return { ok: true, data: { ...page, accountFingerprint: ACCOUNT, ...(params['includeShape'] ? { shapeSample: ['shape'], rowShapeSample: ['row'] } : {}) } };
      }
    } catch (error) {
      if (error instanceof OpFailure) return { ok: false, error: error.error };
      throw error;
    }
    throw new Error(`unexpected ${op}`);
  };
  return { run, calls };
}

const video = (label: string, durationMs: number) => rawLibraryItem({ mediaKey: mediaKey(label), videoDurationMs: durationMs });
const photo = (label: string) => rawLibraryItem({ mediaKey: mediaKey(label) });

describe('surveyVideos', () => {
  it('reads every page of the library, then the file info of each video once', async () => {
    const google = fakeGoogle(
      [[photo('p1'), video('v1', 2_000)], [rawLibraryItem({ mediaKey: mediaKey('v2'), videoDurationMs: 90_000, notOwned: true }), photo('p2'), video('v1', 2_000)]],
      new Map([[mediaKey('v1'), 1_000], [mediaKey('v2'), 50_000_000]]),
    );
    const survey = await surveyVideos({ run: google.run, account: ACCOUNT, onProgress: () => {} });
    expect(survey.libraryItems).toBe(4);
    expect(survey.videos.map((v) => [v.mediaKey, v.durationMs, v.isOwned])).toEqual([[mediaKey('v1'), 2_000, true], [mediaKey('v2'), 90_000, false]]);
    expect(survey.info.get(mediaKey('v2'))?.sizeBytes).toBe(50_000_000);
    expect(survey.infoShape).toEqual(['shape']);
    expect(survey.infoRowShape).toEqual(['row']);
    expect(google.calls.map((c) => c.op)).toEqual(['listLibraryPage', 'listLibraryPage', 'getMediaInfo']);
    expect(google.calls[2]!.params['mediaKeys']).toEqual([mediaKey('v1'), mediaKey('v2')]);
  });

  it('asks about at most a batch of videos at a time', async () => {
    const videos = Array.from({ length: INFO_BATCH + 1 }, (_, i) => video(`v${i}`, 1_000));
    const google = fakeGoogle([videos], new Map());
    await surveyVideos({ run: google.run, account: ACCOUNT, onProgress: () => {} });
    expect(google.calls.filter((c) => c.op === 'getMediaInfo').map((c) => (c.params['mediaKeys'] as string[]).length)).toEqual([INFO_BATCH, 1]);
  });

  it('tries again after a network problem, but never after an answer that does not fit', async () => {
    const transient: OpResult = { ok: false, error: { kind: 'TRANSIENT', message: 'Network error calling lcxiM' } };
    const wait = vi.fn(async () => {});
    const flaky = fakeGoogle([[video('v1', 1_000)]], new Map(), (_op, call) => (call === 1 ? transient : null));
    await expect(surveyVideos({ run: flaky.run, account: ACCOUNT, onProgress: () => {}, wait })).resolves.toMatchObject({ libraryItems: 1 });
    expect(wait).toHaveBeenCalledTimes(1);

    const changed: OpResult = { ok: false, error: { kind: 'PROTOCOL', message: 'Media info answers 0 of the 1 photos asked about' } };
    const broken = fakeGoogle([[video('v1', 1_000)]], new Map(), (op) => (op === 'getMediaInfo' ? changed : null));
    await expect(surveyVideos({ run: broken.run, account: ACCOUNT, onProgress: () => {}, wait })).rejects.toMatchObject({ kind: 'PROTOCOL' });
    expect(broken.calls.filter((c) => c.op === 'getMediaInfo')).toHaveLength(1);
  });

  it('stops when the answers come from another account', async () => {
    const google = fakeGoogle([[video('v1', 1_000)]], new Map());
    await expect(surveyVideos({ run: google.run, account: 'someone-else', onProgress: () => {} })).rejects.toThrow('another account');
  });
});

describe('surveyProblem', () => {
  it("says Google's answer changed and nothing was changed, with the answer's structure", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const problem = surveyProblem(new SourceError('PROTOCOL', 'File size is not a count', null, null, null, { rpcId: 'EWgK9e', at: [0, 1, 0, 1, 9] }));
    expect(problem.text).toBe(INCOMPATIBLE_TEXT);
    expect(problem.details.join('\n')).toContain('PROTOCOL');
    expect(problem.details.join('\n')).toContain('[0,1,0,1,9]');
  });
});

describe('surveyView', () => {
  const v = (label: string, durationMs: number | null, width = 1920, height = 1080, isOwned: boolean | null = true): SurveyVideo => ({ mediaKey: mediaKey(label), takenAtMs: new Date(2024, 4, 1, 12).getTime(), durationMs, width, height, isOwned });
  const file = (sizeBytes: number | null, storageCode: number | null = 1, qualityCode: number | null = 2): FileInfo => ({ sizeBytes, storageCode, spaceTakenBytes: sizeBytes, qualityCode });
  function survey(entries: [SurveyVideo, FileInfo][]): Survey {
    return { libraryItems: 100, unknownType: 0, videos: entries.map(([video]) => video), info: new Map(entries.map(([video, info]) => [video.mediaKey, info])), infoShape: [[null, ['key:44']]], infoRowShape: ['key:44', [null, 2]] };
  }

  it('adds up the videos, by storage and by length', () => {
    const view = surveyView(survey([
      [v('a', 1_500), file(2_000_000)],
      [v('b', 3_000), file(10_000_000)],
      [v('c', 60_000, 1920, 1080, false), file(100_000_000, 2, 1)],
      [v('d', 400_000), file(1_500_000_000)],
      [v('e', null, 1920, 1080, null), file(null, null, null)],
    ]));
    expect(view.lines).toEqual([
      '5 videos among 100 items in the library',
      'Total length: 7 min 44 s (1 video without a length)',
      'Total size: 1.6 GB (1 video without a size)',
    ]);
    expect(view.storageRows.map((r) => [r.label, r.videos])).toEqual([
      ['counts against storage, original quality', '3'],
      ["storage code 2 (doesn't count), quality code 1", '1'],
      ['storage not given, quality not given', '1'],
    ]);
    expect(view.ownerRows.map((r) => [r.label, r.videos])).toEqual([
      ['yours: counts against storage, original quality', '3'],
      ["someone else's: storage code 2 (doesn't count), quality code 1", '1'],
      ['owner not given: storage not given, quality not given', '1'],
    ]);
    expect(view.lengthRows.map((r) => [r.label, r.videos, r.size])).toEqual([
      ['Under 3 s', '1', '2.0 MB'],
      ['3–60 s', '1', '10 MB'],
      ['1–5 min', '1', '100 MB'],
      ['Over 5 min', '1', '1.5 GB'],
      ['No length', '1', '0 bytes (1 without a size)'],
    ]);
    expect(view.infoShape).toBe('[[null,["key:44"]]]');
    expect(view.infoRowShape).toBe('["key:44",[null,2]]');
  });

  it('lists the largest first, at most 20', () => {
    const entries = Array.from({ length: 25 }, (_, i): [SurveyVideo, FileInfo] => [v(`v${i}`, 1_000), file((i + 1) * 1_000_000)]);
    const view = surveyView(survey([...entries, [v('none', 1_000), file(null)]]));
    expect(view.largest).toHaveLength(20);
    expect(view.largest[0]).toMatchObject({ rank: 1, mediaKey: mediaKey('v24'), size: '25 MB', length: '1.0 s', dimensions: '1920 × 1080', taken: '1 May 2024', owner: 'yours' });
    expect(view.largest.map((l) => l.mediaKey)).not.toContain(mediaKey('none'));
  });

  it('counts videos of the same length to the millisecond, and of those the same dimensions and file size', () => {
    const view = surveyView(survey([
      [v('a', 12_345), file(5_000)],
      [v('b', 12_345), file(5_000)],
      [v('c', 12_345, 1080, 1920), file(6_000)],
      [v('d', 7_000), file(1)],
      [v('e', 7_000, null as never, null as never), file(2)],
      [v('f', 99), file(3)],
    ]));
    expect(view.sameLengthLines).toEqual([
      '5 videos have the same length to the millisecond as another video, in 2 groups; the largest group has 3',
      'Of those, 2 videos also share their width and height (1 group): possible duplicates',
      'And 2 videos also share their file size to the byte (1 group): likely the same file',
    ]);
    expect(view.commonLengths.map((r) => [r.label, r.videos])).toEqual([['12,345 ms', '3'], ['7,000 ms', '2']]);
  });

  it('writes sizes and lengths plainly', () => {
    expect([bytesText(999), bytesText(1_000), bytesText(12_500_000), bytesText(3_210_000_000_000)]).toEqual(['999 bytes', '1.0 KB', '13 MB', '3.2 TB']);
    expect([lengthText(400), lengthText(59_900), lengthText(245_000), lengthText(7_380_000)]).toEqual(['0.4 s', '59.9 s', '4 min 05 s', '2 h 03 min']);
  });
});
