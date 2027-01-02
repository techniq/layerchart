import { afterEach, describe, expect, it, vi } from 'vitest';

/** A PNG of pixels across, as terrarium packs these meters */
async function terrarium(meters: number[]) {
  const canvas = new OffscreenCanvas(meters.length, 1);
  const context = canvas.getContext('2d')!;
  meters.forEach((m, i) => {
    const v = m + 32768;
    context.fillStyle = `rgb(${Math.floor(v / 256)}, ${Math.floor(v % 256)}, ${Math.round((v % 1) * 256)})`;
    context.fillRect(i, 0, 1, 1);
  });
  return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
}

describe('decodeElevation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('decodes meters from colors in a worker', async () => {
    const bytes = await terrarium([0, 100, 4807]);
    // (Not on the main thread)
    vi.stubGlobal('createImageBitmap', () =>
      Promise.reject(new Error('Decoded on the main thread'))
    );
    const { decodeElevation } = await import('./elevationDecode.js');
    const tile = await decodeElevation(bytes, 'terrarium');
    expect([tile.width, tile.height]).toEqual([3, 1]);
    expect([...tile.data]).toEqual([0, 100, 4807]);
    // The bytes given are left as they were (ex. a `load`'s own)
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  it('decodes them on the main thread where there are no workers', async () => {
    vi.stubGlobal('Worker', undefined);
    const { decodeElevation } = await import('./elevationDecode.js');
    const tile = await decodeElevation(await terrarium([0, 100]), 'terrarium');
    expect([...tile.data]).toEqual([0, 100]);
  });

  it("rejects what isn't an image", async () => {
    const { decodeElevation } = await import('./elevationDecode.js');
    await expect(decodeElevation(new Uint8Array([1, 2, 3]), 'terrarium')).rejects.toThrow();
  });
});
