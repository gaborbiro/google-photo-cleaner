// Settings' Erase card: two clicks, then the erase itself, which the background page carries out
// (eraseAll in background/main.ts). Every way it can end is shown: on success every open page starts
// over (useStartOverWhenErased), and on a failure, or when the background page doesn't answer (it was
// restarted or reloaded meanwhile), the card says so and the erase can be tried again, never left
// "Erasing…" for good.

export interface EraseDeps {
  /** Asks the background page to erase everything: its answer, `{ ok: true }` or `{ error }`; it may also reject. */
  erase: () => Promise<unknown>;
}

export interface EraseView {
  /** button: only the first button; confirm: the explanation with Confirm and Cancel. */
  step: 'button' | 'confirm';
  confirmLabel: string;
  /** While erasing, and once erased until the page starts over: Confirm and Cancel can't be pressed. */
  busy: boolean;
  /** Why the last try didn't erase; null when there is nothing to say. */
  problemText: string | null;
  /** Once erased, until this page starts over (it does at once, told by the background page). */
  doneText: string | null;
}

export const ERASE_FAILED_TEXT = 'The data could not be erased.';
export const ERASE_NO_ANSWER_TEXT =
  "The data could not be erased: Photo Cleaner's background page didn't answer (it may have been restarted). Try again.";
export const ERASED_TEXT = "Photo Cleaner's data has been erased. This page starts over in a moment.";

type State = 'button' | 'confirm' | 'erasing' | 'erased';

export class EraseModel {
  private readonly listeners = new Set<() => void>();
  private state: State = 'button';
  private problem: string | null = null;
  private current: EraseView;

  constructor(private readonly deps: EraseDeps) {
    this.current = this.view();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = (): EraseView => this.current;

  /** The first click: the explanation and the confirmation come up. */
  ask(): void {
    if (this.state !== 'button') return;
    this.problem = null;
    this.set('confirm');
  }

  cancel(): void {
    if (this.state !== 'confirm') return;
    this.problem = null;
    this.set('button');
  }

  /** The second click. Resolves once the card shows how it ended. */
  async confirm(): Promise<void> {
    if (this.state !== 'confirm') return;
    this.problem = null;
    this.set('erasing');
    let answer: unknown;
    try {
      answer = await this.deps.erase();
    } catch (error) {
      console.warn("Photo Cleaner: erasing the data got no answer", error);
      this.problem = ERASE_NO_ANSWER_TEXT;
      this.set('confirm');
      return;
    }
    if (isRecord(answer) && answer.ok === true) {
      this.set('erased');
      return;
    }
    const error = isRecord(answer) && typeof answer.error === 'string' ? answer.error : null;
    console.warn('Photo Cleaner: the data could not be erased', error ?? answer);
    this.problem = error ?? (answer === undefined ? ERASE_NO_ANSWER_TEXT : ERASE_FAILED_TEXT);
    this.set('confirm');
  }

  private set(state: State): void {
    this.state = state;
    this.current = this.view();
    for (const listener of this.listeners) listener();
  }

  private view(): EraseView {
    return {
      step: this.state === 'button' ? 'button' : 'confirm',
      confirmLabel: this.state === 'erasing' ? 'Erasing…' : this.state === 'erased' ? 'Erased' : 'Confirm to erase',
      busy: this.state === 'erasing' || this.state === 'erased',
      problemText: this.problem,
      doneText: this.state === 'erased' ? ERASED_TEXT : null,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
