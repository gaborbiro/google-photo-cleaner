// Settings' Erase card: two choices (the AI data only, or everything), each in two clicks, then however the erase
// ends, the card says so; it is never left "Erasing…".

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_ERASED_TEXT,
  ERASE_AI_LABEL,
  ERASE_ALL_LABEL,
  ERASE_FAILED_TEXT,
  ERASE_NO_ANSWER_TEXT,
  ERASE_NOTE_TEXT,
  ERASED_TEXT,
  EraseModel,
  eraseRequest,
  type EraseChoice,
  type EraseView,
} from '../../src/app/shared/eraseModel';
import { isAppRequest } from '../../src/app/shared/messages';

afterEach(() => { vi.restoreAllMocks(); });

/** The model with a background page whose answer the test gives when it likes. */
function erasing() {
  let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } | null = null;
  const erase = vi.fn((_choice: EraseChoice) => new Promise<unknown>((resolve, reject) => { answer = { resolve, reject }; }));
  const model = new EraseModel({ erase });
  const answered = () => {
    if (answer === null) throw new Error('Nothing was asked of the background page');
    return answer;
  };
  return { model, erase, answered };
}

const explanation = (view: EraseView) => view.explanation.map((p) => p.text).join('');
const strong = (view: EraseView) => view.explanation.filter((p) => p.strong).map((p) => p.text);

const BUTTONS = [{ choice: 'ai', label: ERASE_AI_LABEL }, { choice: 'all', label: ERASE_ALL_LABEL }];
const WAITING = { step: 'confirm', confirmLabel: 'Erasing…', busy: true, problemText: null, doneText: null };
const CONFIRMING = { step: 'confirm', confirmLabel: 'Confirm to erase', busy: false, doneText: null };

describe('erasing Photo Cleaner’s data', () => {
  it('offers both choices under the note on where the data lives; each takes two clicks; Cancel goes back and nothing is asked', () => {
    const { model, erase } = erasing();
    expect(model.getView()).toEqual({
      noteText: ERASE_NOTE_TEXT, step: 'button', choice: null, buttons: BUTTONS, explanation: [],
      confirmLabel: 'Confirm to erase', busy: false, problemText: null, doneText: null,
    });
    for (const choice of ['ai', 'all'] as const) {
      model.ask(choice);
      expect(model.getView()).toMatchObject({ ...CONFIRMING, choice, problemText: null, noteText: ERASE_NOTE_TEXT });
      model.ask(choice === 'ai' ? 'all' : 'ai'); // the other button is gone meanwhile
      expect(model.getView().choice).toBe(choice);
      model.cancel();
      expect(model.getView()).toMatchObject({ step: 'button', choice: null, explanation: [] });
    }
    expect(erase).not.toHaveBeenCalled();
  });

  it('the note says the data lives only in this browser: uninstalling deletes it, turning it off keeps it', () => {
    expect(ERASE_NOTE_TEXT).toContain('only in this browser');
    expect(ERASE_NOTE_TEXT).toContain('Uninstalling Photo Cleaner deletes it');
    expect(ERASE_NOTE_TEXT).toContain('turning Photo Cleaner off');
    expect(ERASE_NOTE_TEXT).toContain('keeps it');
  });

  it('the AI choice says what goes, what stays, that Google Photos is not touched, and that a new scan and analysis are needed', () => {
    const { model } = erasing();
    model.ask('ai');
    const text = explanation(model.getView());
    for (const goes of ['fingerprints', 'faces', 'Clutter scores', 'preview addresses', 'album names', 'scan or analysis under way stops']) expect(text).toContain(goes);
    for (const stays of ['Keeps your choices', 'the photos you kept', 'what you protect', "duplicate groups you've gone through", 'settings', 'trash history', 'can still undo']) expect(text).toContain(stays);
    expect(strong(model.getView())).toEqual(['Your photos in Google Photos are not touched.']);
    expect(text).toContain('scan your library again and the analysis has run (about an hour)');
    // Plain words: photos are trashed, never deleted.
    expect(text).not.toMatch(/delet/i);
  });

  it('the full erase still says it is as uninstalling would, and that trashed photos can no longer be undone', () => {
    const { model } = erasing();
    model.ask('all');
    const text = explanation(model.getView());
    expect(text).toContain('as uninstalling would');
    expect(text).toContain('Photo Cleaner can no longer undo them');
    expect(strong(model.getView())).toEqual(['Your photos in Google Photos are not touched']);
  });

  it('asks the background page for the chosen erase', () => {
    expect(eraseRequest('all')).toEqual({ kind: 'app-erase-all' });
    expect(eraseRequest('ai')).toEqual({ kind: 'app-erase-ai' });
    for (const choice of ['all', 'ai'] as const) expect(isAppRequest(eraseRequest(choice))).toBe(true);
  });

  for (const [choice, done] of [['all', ERASED_TEXT], ['ai', AI_ERASED_TEXT]] as const) {
    it(`waits while erasing (${choice}), then says it is done (the page starts over when the background page says so)`, async () => {
      const { model, erase, answered } = erasing();
      const changes = vi.fn();
      model.subscribe(changes);
      model.ask(choice);
      const confirming = model.getView();
      const pending = model.confirm();
      expect(model.getView()).toEqual({ ...confirming, ...WAITING });
      model.cancel(); // can't be pressed meanwhile
      expect(model.getView()).toMatchObject(WAITING);
      answered().resolve({ ok: true });
      await pending;
      expect(model.getView()).toEqual({ ...confirming, step: 'confirm', confirmLabel: 'Erased', busy: true, problemText: null, doneText: done });
      expect(erase).toHaveBeenCalledTimes(1);
      expect(erase).toHaveBeenCalledWith(choice);
      expect(changes).toHaveBeenCalledTimes(3); // asked, erasing, erased
    });
  }

  it('a failure the background page reports is shown, and it can be tried again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { model, erase, answered } = erasing();
    model.ask('ai');
    const first = model.confirm();
    answered().resolve({ error: 'Another Photo Cleaner page is still holding the saved data.' });
    await first;
    expect(model.getView()).toMatchObject({ ...CONFIRMING, choice: 'ai', problemText: 'Another Photo Cleaner page is still holding the saved data.' });
    const second = model.confirm();
    expect(model.getView()).toMatchObject(WAITING); // the old problem goes while trying again
    answered().resolve({ ok: true });
    await second;
    expect(model.getView().doneText).toBe(AI_ERASED_TEXT);
    expect(erase.mock.calls).toEqual([['ai'], ['ai']]);
  });

  it('no answer at all (the background page restarted or reloaded meanwhile) is a failure, not "Erasing…" for good', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const ending of [
      (a: ReturnType<ReturnType<typeof erasing>['answered']>) => a.reject(new Error('The message port closed before a response was received.')),
      (a: ReturnType<ReturnType<typeof erasing>['answered']>) => a.resolve(undefined),
    ]) {
      const { model, answered } = erasing();
      model.ask('all');
      const done = model.confirm();
      ending(answered());
      await done;
      expect(model.getView()).toMatchObject({ ...CONFIRMING, problemText: ERASE_NO_ANSWER_TEXT });
    }
    expect(warnings).toHaveBeenCalledTimes(2);
  });

  it('an answer it does not understand is a plain failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { model, answered } = erasing();
    model.ask('all');
    const done = model.confirm();
    answered().resolve({ ok: false });
    await done;
    expect(model.getView().problemText).toBe(ERASE_FAILED_TEXT);
  });
});
