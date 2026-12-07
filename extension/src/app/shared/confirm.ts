// The question in a workbench's bar before something happens (Search's Trash and Hide, a Clutter page's Trash and
// Doesn’t belong), as the shared Confirm (ui/Workbench.tsx) draws it. The models work it out; the screen only draws it.

export interface ConfirmBarView {
  title: string;
  /** Each drawn in bold, one under the other. */
  lines: string[];
  buttonText: string;
  className: string;
  buttonClassName: string;
}

/** How the question is drawn: one that trashes is red; one that trashes nothing (Hide, Doesn’t belong) is calm. */
export function confirmLook(trashes: boolean): Pick<ConfirmBarView, 'className' | 'buttonClassName'> {
  return trashes ? { className: 'confirm', buttonClassName: 'danger' } : { className: 'confirm confirm-hide', buttonClassName: 'primary' };
}
