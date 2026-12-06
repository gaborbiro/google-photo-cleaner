// Whether the browser lets the AI model use the graphics card (WebGPU), and what to tell the user
// when it doesn't. Two different failures: a browser without WebGPU at all (too old, or not
// Chrome), and one that has WebGPU but offers no graphics card. The second is the usual case on
// Linux, where Chrome turns WebGPU on only for some graphics cards and drivers.

/** What the browser offers: no WebGPU, WebGPU without a graphics card, or a card (named when it says). */
export type GraphicsAccess =
  | { kind: 'no-webgpu' }
  | { kind: 'no-card' }
  | { kind: 'card'; name: string | null };

/** The operating system as Chrome names it ("linux", "win", "mac", "cros"…); null when unknown. */
export type Os = string | null;

interface GpuLike {
  requestAdapter(options?: { powerPreference?: 'high-performance' | 'low-power' }): Promise<{ info?: { vendor?: string; architecture?: string } } | null>;
}

/** Asks [gpu] (navigator.gpu, absent without WebGPU) for a graphics card. */
export async function probeGraphics(gpu: GpuLike | undefined): Promise<GraphicsAccess> {
  if (!gpu) return { kind: 'no-webgpu' };
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return { kind: 'no-card' };
  const clean = (part: string | undefined) => (part ?? '').toLowerCase().replace(/[^a-z0-9 ._-]/g, '').slice(0, 40);
  const name = [clean(adapter.info?.vendor), clean(adapter.info?.architecture)].filter((part) => part !== '').join(' / ');
  return { kind: 'card', name: name || null };
}

/** Why the AI analysis can't start, for the user: what to do on this computer. */
export function noGraphicsText(access: Exclude<GraphicsAccess, { kind: 'card' }>, os: Os): string {
  if (access.kind === 'no-webgpu') {
    return 'This browser cannot use the graphics card (WebGPU), which the AI analysis needs. Update the browser, or try Chrome or Edge.';
  }
  if (os === 'linux') {
    return 'Chrome on Linux uses the graphics card (WebGPU), which the AI analysis needs, only with some graphics cards and drivers, and not with this one. '
      + 'Updating Chrome and the graphics driver may help. The page chrome://gpu shows whether WebGPU is available.';
  }
  return 'Chrome could not use this computer\'s graphics card (WebGPU), which the AI analysis needs. '
    + 'Update Chrome and the graphics driver. The page chrome://gpu shows whether WebGPU is available.';
}

/** "intel / gen-12lp · linux": the graphics line of Copy diagnostics. */
export function graphicsText(access: GraphicsAccess | null, os: Os): string {
  const card = access === null ? 'unknown'
    : access.kind === 'no-webgpu' ? 'none, no WebGPU in this browser'
    : access.kind === 'no-card' ? 'none, WebGPU offers no graphics card'
    : access.name ?? 'unknown card';
  return os === null ? card : `${card} · ${os}`;
}

/** This computer's operating system, as Chrome names it; null when it can't say. */
export async function currentOs(): Promise<Os> {
  try {
    return (await chrome.runtime.getPlatformInfo()).os;
  } catch (error) {
    console.warn('Photo Cleaner: could not ask which operating system there is', error);
    return null;
  }
}
