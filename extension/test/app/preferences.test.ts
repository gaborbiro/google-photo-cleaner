// The user's choices, saved per account: the protection choices, applied by the shared rules everywhere,
// and how many new photos the check on opening analyses by itself.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { classify, NONE_KEPT } from '../../src/app/scan/report';
import { ALL_PROTECTED, AUTO_ANALYSIS_LIMIT, AUTO_ANALYSIS_LIMIT_MAX, IndexedDbPreferences, parseAutoAnalysisLimit } from '../../src/app/shared/preferences';
import { newStore, NOW, scan, standardAccount } from './fakes';

describe('protection choices', () => {
  it('everything is protected until the user changes it; each account keeps its own', async () => {
    const preferences = new IndexedDbPreferences(new IDBFactory());
    expect(await preferences.protection('acc1')).toEqual({ favourites: true, albums: true, archived: true });
    await preferences.setProtection('acc1', { favourites: true, albums: false, archived: true });
    expect(await preferences.protection('acc1')).toEqual({ favourites: true, albums: false, archived: true });
    expect(await preferences.protection('acc2')).toEqual({ favourites: true, albums: true, archived: true });
  });

  it('how many new photos the check on opening analyses by itself: 300 until changed, per account, kept beside the protection choices', async () => {
    const preferences = new IndexedDbPreferences(new IDBFactory());
    expect(AUTO_ANALYSIS_LIMIT).toBe(300);
    expect(await preferences.autoAnalysisLimit('acc1')).toBe(300);
    await preferences.setProtection('acc1', { favourites: true, albums: false, archived: true });
    await preferences.setAutoAnalysisLimit('acc1', 1_500);
    expect(await preferences.autoAnalysisLimit('acc1')).toBe(1_500);
    expect(await preferences.protection('acc1')).toEqual({ favourites: true, albums: false, archived: true });
    expect(await preferences.autoAnalysisLimit('acc2')).toBe(300);
    await preferences.setAutoAnalysisLimit('acc1', 0);
    expect(await preferences.autoAnalysisLimit('acc1')).toBe(0);
  });

  it('refuses to save a limit that is not a whole number from 0 to the most allowed', async () => {
    const preferences = new IndexedDbPreferences(new IDBFactory());
    for (const bad of [-1, 2.5, Number.NaN, AUTO_ANALYSIS_LIMIT_MAX + 1]) {
      await expect(preferences.setAutoAnalysisLimit('acc1', bad)).rejects.toThrow('Not a limit');
    }
    expect(await preferences.autoAnalysisLimit('acc1')).toBe(300);
  });

  it('reads the limit as typed in Settings', () => {
    expect(parseAutoAnalysisLimit('500')).toBe(500);
    expect(parseAutoAnalysisLimit(' 1,500 ')).toBe(1_500);
    expect(parseAutoAnalysisLimit('0')).toBe(0);
    expect(parseAutoAnalysisLimit(String(AUTO_ANALYSIS_LIMIT_MAX))).toBe(AUTO_ANALYSIS_LIMIT_MAX);
    for (const bad of ['', 'abc', '-5', '2.5', '1e3', String(AUTO_ANALYSIS_LIMIT_MAX + 1)]) expect(parseAutoAnalysisLimit(bad)).toBeNull();
  });

  it('with albums unticked, photos protected only by an album become eligible; favourites stay protected', async () => {
    // Photos 1 and 2 are favourites; album A holds 2, 3 and 4, album B 4 and 5.
    const store = newStore();
    await scan(standardAccount(), store);
    const snapshot = await store.snapshot((await store.latestRun('account-a'))!.id);
    const eligible = (choices = ALL_PROTECTED) =>
      classify(snapshot, NOW, choices, NONE_KEPT).items.filter((i) => i.eligibility === 'ELIGIBLE').map((i) => i.mediaKey).sort();
    expect(eligible()).toEqual(['lib-0', 'lib-6', 'lib-7', 'lib-8', 'lib-9']);
    expect(eligible({ ...ALL_PROTECTED, albums: false })).toEqual(['lib-0', 'lib-3', 'lib-4', 'lib-5', 'lib-6', 'lib-7', 'lib-8', 'lib-9']);
    expect(eligible({ ...ALL_PROTECTED, favourites: false })).toEqual(['lib-0', 'lib-1', 'lib-6', 'lib-7', 'lib-8', 'lib-9']); // 2 is also in an album
  });
});
