// @vitest-environment jsdom
// The developer page's Info: an explanation hidden behind a small round "i", shown and hidden with a click (2026-11-30).

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Info } from '../../src/app/dev/clutterUi';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('an explanation behind the information button', () => {
  it('is hidden until the button is clicked, and hidden again by a second click', () => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Info>Pooling adds close votes.</Info>));
    const button = host.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('How it works');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).not.toContain('Pooling adds close votes.');
    act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('Pooling adds close votes.');
    act(() => button.click());
    expect(host.textContent).not.toContain('Pooling adds close votes.');
  });
});
