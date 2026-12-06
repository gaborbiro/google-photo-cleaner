import { describe, expect, it } from 'vitest';
import { graphicsText, noGraphicsText, probeGraphics } from '../../src/app/ai/graphics';

describe('graphics card access (WebGPU)', () => {
  it('tells a browser without WebGPU from one that offers no graphics card', async () => {
    expect(await probeGraphics(undefined)).toEqual({ kind: 'no-webgpu' });
    expect(await probeGraphics({ requestAdapter: async () => null })).toEqual({ kind: 'no-card' });
    expect(await probeGraphics({ requestAdapter: async () => ({ info: { vendor: 'Intel', architecture: 'gen-12lp' } }) }))
      .toEqual({ kind: 'card', name: 'intel / gen-12lp' });
    expect(await probeGraphics({ requestAdapter: async () => ({}) })).toEqual({ kind: 'card', name: null });
  });

  it('asks for the stronger graphics card when there are two', async () => {
    let asked: unknown;
    await probeGraphics({ requestAdapter: async (options) => { asked = options; return null; } });
    expect(asked).toEqual({ powerPreference: 'high-performance' });
  });

  it('a browser without WebGPU is told to update or switch browser', () => {
    expect(noGraphicsText({ kind: 'no-webgpu' }, 'linux')).toBe(
      'This browser cannot use the graphics card (WebGPU), which the AI analysis needs. Update the browser, or try Chrome or Edge.');
  });

  it('on Linux, no graphics card is explained as Chrome\'s Linux limit, not an old browser', () => {
    const text = noGraphicsText({ kind: 'no-card' }, 'linux');
    expect(text).toContain('Chrome on Linux');
    expect(text).toContain('chrome://gpu');
    expect(text).not.toContain('try Chrome');
  });

  it('elsewhere, no graphics card points to Chrome and the graphics driver', () => {
    for (const os of ['win', 'mac', null]) {
      const text = noGraphicsText({ kind: 'no-card' }, os);
      expect(text).toContain('Update Chrome and the graphics driver');
      expect(text).not.toContain('Linux');
    }
  });

  it('Copy diagnostics says which card, or why there is none, and on which system', () => {
    expect(graphicsText({ kind: 'card', name: 'intel / gen-12lp' }, 'win')).toBe('intel / gen-12lp · win');
    expect(graphicsText({ kind: 'card', name: null }, null)).toBe('unknown card');
    expect(graphicsText({ kind: 'no-card' }, 'linux')).toBe('none, WebGPU offers no graphics card · linux');
    expect(graphicsText({ kind: 'no-webgpu' }, 'linux')).toBe('none, no WebGPU in this browser · linux');
    expect(graphicsText(null, 'linux')).toBe('unknown · linux');
  });
});
