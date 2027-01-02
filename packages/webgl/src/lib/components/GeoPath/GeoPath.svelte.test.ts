import type { ComponentProps } from 'svelte';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ChartState } from 'layerchart';
import { Vector3, type WebGLRenderer } from 'three';

import type { SceneState } from '../../contexts/scene.svelte.js';
import ShadowedShapes from '../__fixtures__/ShadowedShapes.svelte';

type Threlte = { scene: SceneState; render: () => void; renderer: WebGLRenderer };

/** Two low blocks either side of a tower: the west one in the light, the east one in its shadow */
function renderShapes(props: Partial<ComponentProps<typeof ShadowedShapes>> = {}) {
  let threlte: Threlte | undefined;
  let chart: ChartState<any> | undefined;
  render(ShadowedShapes, {
    onScene: (_: SceneState, c: ChartState<any>) => (chart = c),
    onThrelte: (t: Threlte) => (threlte = t),
    ...props,
  });
  /** The frame's `[r, g, b]` at a longitude along the equator */
  const colorAt = (longitude: number) => {
    const at = chart?.geo.projection?.([longitude, 0]);
    if (!threlte?.scene.camera || !at) return [0, 0, 0];
    threlte.render();
    const gl = threlte.renderer.getContext();
    const pixel = new Uint8Array(4);
    const { root, camera } = threlte.scene;
    const { x: across, y: up } = root.localToWorld(new Vector3(at[0], 1, at[1])).project(camera!);
    const x = Math.round(((across + 1) / 2) * gl.drawingBufferWidth);
    const y = Math.round(((up + 1) / 2) * gl.drawingBufferHeight);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [...pixel.slice(0, 3)];
  };
  return {
    colorAt,
    /** The middle of each low block, and their outlines' west and east edges */
    colors: () => ({
      lit: { face: colorAt(-7), edges: [colorAt(-9), colorAt(-5)] },
      shaded: { face: colorAt(4), edges: [colorAt(3), colorAt(5)] },
    }),
  };
}

describe('GeoPath', () => {
  it('darkens its outlines in shadows as the faces they are on, and only there', async () => {
    const { colors } = renderShapes();
    await expect.poll(() => colors().lit.edges[0][0]).toBeGreaterThan(250);
    const { lit, shaded } = colors();
    // In their own color in the light, though the face they're on is shaded by its angle to it
    for (const edge of lit.edges) for (const channel of edge) expect(channel).toBeGreaterThan(250);
    const linear = (channel: number) => (channel / 255) ** 2.2;
    const left = linear(shaded.face[2]) / linear(lit.face[2]);
    expect(left).toBeLessThan(0.5);
    for (const edge of shaded.edges) {
      for (const channel of edge) expect(Math.abs(linear(channel) - left)).toBeLessThan(0.05);
    }
  });

  it('outlines in one color all over without shadows', async () => {
    const { colors } = renderShapes({ shadow: false });
    await expect.poll(() => colors().lit.edges[0][0]).toBeGreaterThan(250);
    for (const edge of colors().shaded.edges) expect(Math.min(...edge)).toBeGreaterThan(250);
  });

  for (const [as, stroke] of [
    ['', 'none'],
    [', said by a function', () => 'none'],
  ] as const) {
    it(`draws no outlines with a \`stroke\` of \`none\`${as}`, async () => {
      const { colors } = renderShapes({ geopath: { stroke } });
      await expect.poll(() => colors().lit.face[2]).toBeGreaterThan(50);
      for (const { edges } of Object.values(colors())) {
        for (const [r, g] of edges) expect(Math.max(r, g)).toBeLessThan(80);
      }
    });
  }
});
