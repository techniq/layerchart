import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { Mesh, Object3D, WebGLRenderer } from 'three';

import type { SceneState } from '../contexts/scene.svelte.js';
import Blurs from './__fixtures__/Blurs.svelte';

type Threlte = { scene: SceneState; render: () => void; renderer: WebGLRenderer };

async function renderBlur(props: Omit<Parameters<typeof render<typeof Blurs>>[1], 'onThrelte'>) {
  let threlte: Threlte | undefined;
  render(Blurs, { ...(props as any), onThrelte: (t: Threlte) => (threlte = t) });
  await expect
    .poll(() => {
      let found = 0;
      threlte?.scene.root.traverse((o: Object3D) => ((o as Mesh).isMesh ? found++ : 0));
      return found;
    })
    .toBeGreaterThan(2);
  return threlte!;
}

/** The frame's `[r, g, b, a]` at points of the chart (pixels across and down its 400 × 300) */
function pixels(threlte: Threlte, points: [number, number][]) {
  threlte.render();
  const gl = threlte.renderer.getContext();
  const k = gl.drawingBufferWidth / 400;
  return points.map(([x, y]) => {
    const pixel = new Uint8Array(4);
    const px = Math.round(x * k);
    const py = Math.round(gl.drawingBufferHeight - y * k);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [...pixel];
  });
}

describe('Blur', () => {
  it("softens its marks' edges, spreading past them", async () => {
    const threlte = await renderBlur({ stdDeviation: 8 });
    await expect
      .poll(() => {
        const [middle, edge, outside, far] = pixels(threlte, [
          [225, 150], // well inside the square (right of the blue)
          [250, 150], // its right edge
          [262, 150], // past it
          [350, 150], // far past it
        ]);
        return [
          middle[0] > 230 && middle[3] > 240,
          // Half way at its edge, and fading past it
          edge[3] > 80 && edge[3] < 180,
          outside[3] > 0 && outside[3] < edge[3],
          far[3] === 0,
        ];
      })
      .toEqual([true, true, true, true]);
  });

  it('draws over the marks before it, and under those after it', async () => {
    const threlte = await renderBlur({ stdDeviation: 4, over: true });
    await expect
      .poll(() => {
        const [overBlue, overBlur, blueOnly] = pixels(threlte, [
          [170, 150], // the square, over the blue
          [200, 150], // the lime bar, over the square
          [100, 150], // the blue alone
        ]);
        return [
          overBlue[0] > 200 && overBlue[2] < 60,
          overBlur[1] > 200 && overBlur[0] < 60,
          blueOnly[2] > 200 && blueOnly[0] < 60,
        ];
      })
      .toEqual([true, true, true]);
  });

  it('keeps its marks out of the scene as drawn, but for the blur', async () => {
    const threlte = await renderBlur({ stdDeviation: 0.01 });
    // A blur too small to see: the square as it is, its edge sharp
    await expect
      .poll(() =>
        pixels(threlte, [
          [248, 150],
          [252, 150],
        ]).map((p) => p[3] > 128)
      )
      .toEqual([true, false]);
  });
});
