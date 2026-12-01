import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import LateMountHarness from './__fixtures__/LateMountHarness.svelte';

/** The canvas' color at a point (CSS pixels), as `[r, g, b]` */
function colorAt(x: number, y: number) {
  const canvas = document.querySelector('canvas')!;
  const k = canvas.width / canvas.clientWidth;
  const [r, g, b] = canvas.getContext('2d')!.getImageData(x * k, y * k, 1, 1).data;
  return [r, g, b];
}

describe('Canvas paint order', () => {
  it('paints a mark mounted after its siblings where it is declared, not on top', async () => {
    const { rerender } = render(LateMountHarness, { show: false });
    await expect.poll(() => colorAt(100, 50)).toEqual([0, 0, 255]);

    await rerender({ show: true });
    // The red rect shows only where the blue one (declared after it) doesn't cover it
    await expect.poll(() => colorAt(25, 50)).toEqual([255, 0, 0]);
    await expect.poll(() => colorAt(100, 50)).toEqual([0, 0, 255]);
  });
});
