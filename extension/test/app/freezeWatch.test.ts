// The service worker's side of the heartbeat: a visible page whose beats stop is frozen; it recovers, goes away
// frozen (Exit page), or stays frozen. Hidden pages and a computer asleep are not freezes.

import { describe, expect, it } from 'vitest';
import { ASLEEP_AFTER_MS, checkedBeat, FROZEN_AFTER_MS, FreezeWatch, GIVE_UP_AFTER_MS, TICK_MS, type HeartbeatFreeze } from '../../src/app/background/freezeWatch';

/** A watch on a clock the test moves, ticking as main.ts does. */
function watch() {
  let now = 1_000_000;
  const ended: HeartbeatFreeze[] = [];
  const w = new FreezeWatch(() => now, (f) => ended.push(f));
  const pass = (ms: number) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      now += TICK_MS;
      w.tick();
    }
  };
  return { w, ended, pass, jump: (ms: number) => { now += ms; } };
}

const beat = (surface: 'search' | 'panel' | 'popup' = 'search', visible = true) => ({ kind: 'beat' as const, surface, visible });

describe('the heartbeat, in the service worker', () => {
  it('a page beating every second is not frozen, nor one that paused a few seconds', () => {
    const { w, ended, pass } = watch();
    w.beat(1, beat());
    for (let i = 0; i < 30; i++) {
      pass(TICK_MS);
      w.beat(1, beat());
    }
    pass(FROZEN_AFTER_MS - TICK_MS);
    w.beat(1, beat());
    expect(w.anyFrozen).toBe(false);
    expect(ended).toEqual([]);
  });

  it('beats that stop are a freeze; when they come back, it is over, with its length', () => {
    const { w, ended, pass } = watch();
    w.beat(1, beat());
    pass(FROZEN_AFTER_MS);
    expect(w.anyFrozen).toBe(true);
    pass(7_000);
    w.beat(1, beat());
    expect(w.anyFrozen).toBe(false);
    expect(ended).toEqual([{ surface: 'search', durationMs: 12_000, ending: 'recovered' }]);
  });

  it('a page that goes away frozen (Exit page) is closed frozen; one closed while beating is nothing', () => {
    const { w, ended, pass } = watch();
    w.beat(1, beat('panel'));
    w.beat(2, beat('popup'));
    pass(40_000);
    w.disconnected(1);
    w.beat(3, beat());
    w.disconnected(3);
    expect(ended).toEqual([{ surface: 'panel', durationMs: 40_000, ending: 'closed frozen' }]);
    expect(w.watching).toBe(true);
    w.disconnected(2);
    expect(ended).toHaveLength(2);
    expect(w.watching).toBe(false);
  });

  it('a hidden page is not watched (its timers are slowed down), until it is shown again', () => {
    const { w, ended, pass } = watch();
    w.beat(1, beat('search', false));
    pass(10 * 60_000);
    expect(w.anyFrozen).toBe(false);
    w.beat(1, beat());
    pass(FROZEN_AFTER_MS);
    expect(w.anyFrozen).toBe(true);
    expect(ended).toEqual([]);
  });

  it('beats missed while the computer slept are no freeze', () => {
    const { w, ended, pass, jump } = watch();
    w.beat(1, beat());
    pass(TICK_MS);
    jump(ASLEEP_AFTER_MS + 60_000);
    pass(TICK_MS);
    expect(w.anyFrozen).toBe(false);
    w.beat(1, beat());
    expect(ended).toEqual([]);
  });

  it('a page frozen for good is said to be still frozen, and no longer waited for', () => {
    const { w, ended, pass } = watch();
    w.beat(1, beat());
    pass(GIVE_UP_AFTER_MS);
    expect(ended).toEqual([{ surface: 'search', durationMs: GIVE_UP_AFTER_MS, ending: 'still frozen' }]);
    expect(w.watching).toBe(false);
    w.disconnected(1);
    expect(ended).toHaveLength(1);
  });

  it('takes only beats made of our own fixed codes', () => {
    expect(checkedBeat({ kind: 'beat', surface: 'clutter', visible: true })).toEqual({ kind: 'beat', surface: 'clutter', visible: true });
    for (const junk of [null, 'beat', { kind: 'beat', surface: 'Holiday 2019', visible: true }, { kind: 'beat', surface: 'search', visible: 'yes' }, { kind: 'other', surface: 'search', visible: true }]) {
      expect(checkedBeat(junk)).toBeNull();
    }
  });
});
