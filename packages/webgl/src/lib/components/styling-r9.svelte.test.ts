import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { InstancedMesh, Object3D, WebGLRenderer } from 'three';
import { curveBasis } from 'd3-shape';

import type { SceneState } from '../contexts/scene.svelte.js';
import { ColorResolver } from '../utils/color.js';
import Styling9 from './__fixtures__/Styling9.svelte';

type Threlte = { scene: SceneState; render: () => void; renderer: WebGLRenderer };

async function renderStyling(
  props: Omit<Parameters<typeof render<typeof Styling9>>[1], 'onThrelte'>
) {
  let threlte: Threlte | undefined;
  render(Styling9, { ...(props as any), onThrelte: (t: Threlte) => (threlte = t) });
  await expect.poll(() => all(threlte?.scene, (o) => o.isMesh).length).toBeGreaterThan(0);
  return threlte!;
}

function all<T extends Object3D>(scene: SceneState | undefined, is: (o: any) => boolean): T[] {
  const found: T[] = [];
  scene?.root.traverse((o: Object3D) => {
    if (is(o)) found.push(o as T);
  });
  return found;
}

/** The frame, drawn now: its pixels (RGBA, premultiplied), and device pixels per CSS pixel */
function pixels(threlte: Threlte) {
  threlte.render();
  const gl = threlte.renderer.getContext();
  const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
  gl.readPixels(
    0,
    0,
    gl.drawingBufferWidth,
    gl.drawingBufferHeight,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    data
  );
  return { data, k: gl.drawingBufferWidth / 400, width: gl.drawingBufferWidth };
}

/** The dark ink painted, in CSS pixels' area: its alpha less its light, so white adds none */
function ink(threlte: Threlte) {
  const { data, k } = pixels(threlte);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4)
    sum += (data[i + 3] - Math.max(data[i], data[i + 1], data[i + 2])) / 255;
  return sum / k / k;
}

/** The color (RGB) drawn at a point of the chart (CSS pixels across and down its 400 × 300) */
function colorAt(threlte: Threlte, x: number, y: number) {
  const { data, k, width } = pixels(threlte);
  const height = data.length / 4 / width;
  const i = (Math.round(height - 1 - y * k) * width + Math.round(x * k)) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

describe('class probe', () => {
  function resolver() {
    const probe = document.createElement('div');
    probe.style.color = 'rgb(10, 20, 30)';
    document.body.append(probe);
    return new ColorResolver(probe);
  }

  it('sets nothing with a structural variant, as the `Canvas` layer reads it', () => {
    // ex. `first:fill-primary/50` on every Voronoi cell: none filled with it there
    expect(resolver().style('test-first').fill).toBeNull();
  });

  it('reads a class making the text color inherit as `currentColor`', () => {
    const colors = resolver();
    expect(colors.style('test-text-current').color).toBe('currentColor');
    expect(colors.style('test-text-current test-fill-current').fill).toBe('currentColor');
    // Still a class's own color, and none without one
    expect(colors.style('test-text-green').color).toBe('rgb(0, 128, 0)');
    expect(colors.style('test-fill-blue').color).toBeNull();
    expect(colors.style('test-fill-current').fill).toBe('currentColor');
  });
});

describe('Points', () => {
  it('draws no rings with `stroke="none"` (ex. a series’ props)', async () => {
    const data = [
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ];
    const threlte = await renderStyling({
      chart: { data, x: 'x', y: 'y' },
      points: { r: 10, fill: 'red', stroke: 'none' },
    });
    await expect
      .poll(() => all<InstancedMesh>(threlte.scene, (o) => o.isInstancedMesh && o.count > 0).length)
      .toBe(1);
  });
});

describe('Bars', () => {
  it('fills with its `fill` over its class’s, as the `Canvas` layer does', async () => {
    const threlte = await renderStyling({
      chart: { data: [{ x: 'a', y: 10 }], x: 'x', y: 'y', yDomain: [0, 10] },
      bars: { fill: 'rgb(255, 0, 0)', class: 'test-fill-blue', strokeWidth: 0 },
    });
    await expect.poll(() => colorAt(threlte, 200, 150)).toEqual([255, 0, 0]);
  });

  it('fills with its row’s `c` color over its class’s (ex. a `BarChart`’s)', async () => {
    const threlte = await renderStyling({
      chart: {
        data: [{ x: 'a', y: 10 }],
        x: 'x',
        y: 'y',
        yDomain: [0, 10],
        c: 'x',
        cRange: ['rgb(255, 0, 0)'],
      },
      bars: { class: 'test-fill-blue', strokeWidth: 0 },
    });
    await expect.poll(() => colorAt(threlte, 200, 150)).toEqual([255, 0, 0]);
  });
});

describe('Area line', () => {
  /** A noisy wave, as the docs' oscilloscope's: a point every pixel or so */
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const noisy = Array.from({ length: 400 }, (_, i) => ({
    x: i,
    y: 150 + 60 * Math.abs(Math.sin(i / 50)) + 15 * random(),
  }));
  const chart = { data: noisy, x: 'x', y: 'y', xDomain: [0, 399], yDomain: [0, 300] };

  it('lies under its own fill, which covers its inner half', async () => {
    const line = await renderStyling({ chart, spline: { curve: curveBasis, stroke: 'black' } });
    await expect.poll(() => ink(line)).toBeGreaterThan(100);
    const alone = ink(line);
    document.body.innerHTML = '';

    const area = await renderStyling({
      chart,
      area: { curve: curveBasis, fill: 'white', line: { stroke: 'black' } },
    });
    await expect.poll(() => ink(area)).toBeGreaterThan(100);
    // About half of it shows, as the core `Area` fills over its line
    expect(ink(area) / alone).toBeGreaterThan(0.35);
    expect(ink(area) / alone).toBeLessThan(0.75);
  });
});
