// @vitest-environment jsdom
//
// The developer page's photo opened large: drawn again with new copies of its tiles (as the page does
// whenever it redraws), it keeps the photo it has instead of loading it again.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Zoom, ZoomLabellingContext, type Tile, type ZoomLabelling } from '../../src/app/dev/clutterUi';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tile = (mediaKey: string): Tile => ({ mediaKey, thumbUrl: `https://thumb/${mediaKey}`, caption: [{ text: mediaKey, kind: null }], breakdowns: () => [] });

describe('a photo opened large on the developer page', () => {
  let container: HTMLDivElement;
  afterEach(() => container.remove());

  it('loads its photo once while the page redraws, and again only for another photo', async () => {
    container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const preview = vi.fn(async (url: string) => `blob:${url}`);
    const draw = (index: number) => root.render(<Zoom tiles={[tile('a'), tile('b')]} index={index} preview={preview} onMove={() => {}} onClose={() => {}} />);
    await act(async () => draw(0));
    // Redrawn three times with new tiles of the same photos: no reload, the photo stays shown.
    for (let i = 0; i < 3; i++) await act(async () => draw(0));
    expect(preview).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.viewer-photo img')?.getAttribute('src')).toBe('blob:https://thumb/a');
    await act(async () => draw(1));
    expect(preview.mock.calls.map(([url]) => url)).toEqual(['https://thumb/a', 'https://thumb/b']);
    await act(async () => root.unmount());
  });

  it('moves with ← and → while the category box has focus, without changing the photo’s category', async () => {
    // Chrome on Windows steps a focused box to the next option on ← and →, unless the key's default is prevented.
    container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const onKind = vi.fn();
    const labelling: ZoomLabelling = {
      label: () => ({ yours: 'Clutter', agent: null, chosen: 'clutter' }),
      onAnswer: () => {},
      onClear: () => {},
      picker: () => ({ question: 'Which category?', choices: [{ kind: 'homeitems', label: 'My stuff' }, { kind: 'rooms', label: 'Rooms and moving' }], shown: 'homeitems', shownLabel: 'My stuff', saved: true }),
      onKind,
    };
    const moves: number[] = [];
    await act(async () => root.render(
      <ZoomLabellingContext.Provider value={labelling}>
        <Zoom tiles={[tile('a'), tile('b'), tile('c')]} index={1} preview={async (url) => `blob:${url}`} onMove={(i) => moves.push(i)} onClose={() => {}} />
      </ZoomLabellingContext.Provider>,
    ));
    const box = container.querySelector('select')!;
    box.focus();
    const pressed = ['ArrowRight', 'ArrowLeft'].map((key) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      act(() => void box.dispatchEvent(e));
      return e.defaultPrevented;
    });
    expect(pressed).toEqual([true, true]);
    expect(moves).toEqual([2, 0]);
    expect(onKind).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });
});
