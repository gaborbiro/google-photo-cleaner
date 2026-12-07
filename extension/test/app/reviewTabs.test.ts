// The review tab's tabs: which is open, which were opened (kept alive while hidden), the one remembered,
// and the tab asked for in the address.

import { describe, expect, it } from 'vitest';
import type { ReviewTab } from '../../src/app/shared/messages';
import { ReviewTabs, type TabMemory } from '../../src/app/shared/reviewTabs';

function memory(saved: string | null = null): TabMemory & { saves: ReviewTab[] } {
  const saves: ReviewTab[] = [];
  return { saves, load: () => saved, save: (tab) => { saves.push(tab); } };
}

describe("the review tab's tabs", () => {
  it('opens on the tab asked for in the address, else the one last open, else Scan', () => {
    expect(new ReviewTabs(memory('search'), '#duplicates').getView().tab).toBe('duplicates');
    expect(new ReviewTabs(memory('search'), '').getView().tab).toBe('search');
    expect(new ReviewTabs(memory('no-such-tab'), '#nothing').getView().tab).toBe('scan');
    expect(new ReviewTabs(memory(), '').getView()).toEqual({ tab: 'scan', opened: new Set(['scan']) });
  });

  it('a tab, once opened, stays among the opened; each new one is remembered', () => {
    const saved = memory();
    const tabs = new ReviewTabs(saved, '');
    let changes = 0;
    tabs.subscribe(() => changes++);
    tabs.open('duplicates');
    tabs.open('settings');
    tabs.open('duplicates');
    expect(tabs.getView()).toEqual({ tab: 'duplicates', opened: new Set(['scan', 'duplicates', 'settings']) });
    expect(saved.saves).toEqual(['duplicates', 'settings', 'duplicates']);
    const before = tabs.getView();
    tabs.open('duplicates'); // already open: nothing changes
    expect(tabs.getView()).toBe(before);
    expect(changes).toBe(3);
  });

  it('follows a tab asked for in the address, whichever is open now, and says to take the request out', () => {
    const saved = memory();
    const tabs = new ReviewTabs(saved, '');
    tabs.open('search');
    expect(tabs.followAddress('#settings')).toBe(true);
    expect(tabs.getView().tab).toBe('settings');
    // The one already open: remembered all the same, and the request still taken out so it can be asked again.
    expect(tabs.followAddress('#settings')).toBe(true);
    expect(saved.saves.at(-1)).toBe('settings');
    expect(tabs.followAddress('')).toBe(false);
    expect(tabs.followAddress('#nothing')).toBe(false);
    expect(tabs.getView().tab).toBe('settings');
  });
});
