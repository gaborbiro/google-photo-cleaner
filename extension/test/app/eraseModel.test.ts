// Settings' Erase card: two clicks, then however the erase ends, the card says so; it is never left "Erasing…".

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ERASE_FAILED_TEXT, ERASE_NO_ANSWER_TEXT, ERASED_TEXT, EraseModel } from '../../src/app/shared/eraseModel';

afterEach(() => { vi.restoreAllMocks(); });

/** The model with a background page whose answer the test gives when it likes. */
function erasing() {
  let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } | null = null;
  const erase = vi.fn(() => new Promise<unknown>((resolve, reject) => { answer = { resolve, reject }; }));
  const model = new EraseModel({ erase });
  const answered = () => {
    if (answer === null) throw new Error('Nothing was asked of the background page');
    return answer;
  };
  return { model, erase, answered };
}

const WAITING = { step: 'confirm', confirmLabel: 'Erasing…', busy: true, problemText: null, doneText: null };
const CONFIRMING = { step: 'confirm', confirmLabel: 'Confirm to erase', busy: false, doneText: null };

describe('erasing Photo Cleaner’s data', () => {
  it('takes two clicks; Cancel goes back and nothing is asked', () => {
    const { model, erase } = erasing();
    expect(model.getView()).toEqual({ step: 'button', confirmLabel: 'Confirm to erase', busy: false, problemText: null, doneText: null });
    model.ask();
    expect(model.getView()).toMatchObject({ ...CONFIRMING, problemText: null });
    model.cancel();
    expect(model.getView().step).toBe('button');
    expect(erase).not.toHaveBeenCalled();
  });

  it('waits while erasing, then says it is done (the page starts over when the background page says so)', async () => {
    const { model, erase, answered } = erasing();
    const changes = vi.fn();
    model.subscribe(changes);
    model.ask();
    const done = model.confirm();
    expect(model.getView()).toEqual(WAITING);
    model.cancel(); // can't be pressed meanwhile
    expect(model.getView()).toEqual(WAITING);
    answered().resolve({ ok: true });
    await done;
    expect(model.getView()).toEqual({ step: 'confirm', confirmLabel: 'Erased', busy: true, problemText: null, doneText: ERASED_TEXT });
    expect(erase).toHaveBeenCalledTimes(1);
    expect(changes).toHaveBeenCalledTimes(3); // asked, erasing, erased
  });

  it('a failure the background page reports is shown, and it can be tried again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { model, erase, answered } = erasing();
    model.ask();
    const first = model.confirm();
    answered().resolve({ error: 'Another Photo Cleaner page is still holding the saved data.' });
    await first;
    expect(model.getView()).toEqual({ ...CONFIRMING, problemText: 'Another Photo Cleaner page is still holding the saved data.' });
    const second = model.confirm();
    expect(model.getView()).toEqual(WAITING); // the old problem goes while trying again
    answered().resolve({ ok: true });
    await second;
    expect(model.getView().doneText).toBe(ERASED_TEXT);
    expect(erase).toHaveBeenCalledTimes(2);
  });

  it('no answer at all (the background page restarted or reloaded meanwhile) is a failure, not "Erasing…" for good', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const ending of [
      (a: ReturnType<ReturnType<typeof erasing>['answered']>) => a.reject(new Error('The message port closed before a response was received.')),
      (a: ReturnType<ReturnType<typeof erasing>['answered']>) => a.resolve(undefined),
    ]) {
      const { model, answered } = erasing();
      model.ask();
      const done = model.confirm();
      ending(answered());
      await done;
      expect(model.getView()).toEqual({ ...CONFIRMING, problemText: ERASE_NO_ANSWER_TEXT });
    }
    expect(warnings).toHaveBeenCalledTimes(2);
  });

  it('an answer it does not understand is a plain failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { model, answered } = erasing();
    model.ask();
    const done = model.confirm();
    answered().resolve({ ok: false });
    await done;
    expect(model.getView().problemText).toBe(ERASE_FAILED_TEXT);
  });
});
