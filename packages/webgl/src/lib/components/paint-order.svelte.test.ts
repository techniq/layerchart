import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { WebGLRenderer } from 'three';

import type { SceneState } from '../contexts/scene.svelte.js';
import LateMount from './__fixtures__/LateMount.svelte';

type Threlte = { scene: SceneState; render: () => void; renderer: WebGLRenderer };

/** The frame's `[r, g, b]` at a point of the chart (pixels across and down its 400 × 300) */
function colorAt(threlte: Threlte, x: number, y: number) {
  threlte.render();
  const gl = threlte.renderer.getContext();
  const k = gl.drawingBufferWidth / 400;
  const pixel = new Uint8Array(4);
  gl.readPixels(
    Math.round(x * k),
    Math.round(gl.drawingBufferHeight - y * k),
    1,
    1,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    pixel
  );
  return [...pixel.slice(0, 3)].map((v) => Math.round(v / 255));
}

describe('WebGL stacking order', () => {
  it('stacks a mark set up after the others where it is declared, not on top', async () => {
    let threlte: Threlte | undefined;
    const { rerender } = render(LateMount, {
      show: false,
      onThrelte: (t: Threlte) => (threlte = t),
    });
    await expect.poll(() => threlte && colorAt(threlte, 200, 150)).toEqual([0, 0, 1]);

    await rerender({ show: true });
    await expect.poll(() => colorAt(threlte!, 50, 150)).toEqual([1, 0, 0]);
    // The red rect under the blue one, declared after it
    await expect.poll(() => colorAt(threlte!, 200, 150)).toEqual([0, 0, 1]);
  });
});
