import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { Box3 } from 'three';
import type { ChartState } from 'layerchart';

import type { SceneState } from '../contexts/scene.svelte.js';
import Marks from './__fixtures__/Marks.svelte';

type Props = Omit<Parameters<typeof render<typeof Marks>>[1], 'onScene'>;

/** Render, and wait for the marks to add their objects to the scene */
async function renderMarks(props: Props) {
  let scene: SceneState | undefined;
  let chart: ChartState<any> | undefined;
  render(Marks, {
    ...(props as any),
    onScene: (s: SceneState, c: ChartState<any>) => {
      scene = s;
      chart = c;
    },
  });
  await expect.poll(() => scene?.root.children.length ?? 0).toBeGreaterThan(0);
  return { scene: scene!, chart: chart! };
}

/** Classes for these tests, as Tailwind's would set them */
let style: HTMLStyleElement;
beforeAll(() => {
  style = document.createElement('style');
  style.textContent = `
    :root { --color-surface-content: rgb(0, 0, 255); }
    .t9-chart { color: rgb(255, 0, 0); }
    .t9-half { opacity: 0.5; }
    .t9-current { fill: currentColor; }
  `;
  document.head.append(style);
  document.body.classList.add('t9-chart');
});
afterAll(() => {
  style.remove();
  document.body.classList.remove('t9-chart');
});

/** The planes labels lying on the surface are painted on, in the order they're drawn */
const planes = (scene: SceneState) => {
  const found: any[] = [];
  scene.root.traverse((o: any) => {
    if (o.isMesh && o.material?.map) found.push(o);
  });
  return found;
};

/** Whether a label's painted canvas has a pixel passing `test` */
function painted(plane: any, test: (r: number, g: number, b: number, a: number) => boolean) {
  const image = plane.material.map.image as HTMLCanvasElement;
  const pixels = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (test(pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3])) return true;
  }
  return false;
}

/** How deep (down the plot) a plane lying on the surface is */
const depth = (plane: any) => {
  const box = new Box3().setFromObject(plane);
  return box.max.z - box.min.z;
};

describe('Text, as a Canvas label', () => {
  it('fades by its class opacity (ex. `opacity-70`)', async () => {
    const { scene } = await renderMarks({
      mark: 'text',
      chart: {},
      text: { x: 100, y: 50, value: 'faded', fontSize: 12, class: 't9-half' },
    });
    await expect.poll(() => planes(scene).length).toBe(1);
    expect(planes(scene)[0].material.opacity).toBeCloseTo(0.5);
  });

  it('keeps its `opacity` prop over its class opacity', async () => {
    const { scene } = await renderMarks({
      mark: 'text',
      chart: {},
      text: { x: 100, y: 50, value: 'faded', fontSize: 12, class: 't9-half', opacity: 0.8 },
    });
    await expect.poll(() => planes(scene).length).toBe(1);
    expect(planes(scene)[0].material.opacity).toBeCloseTo(0.8);
  });

  it('fills `fill-current` with its own text color (`--fill-color`), not the chart’s', async () => {
    const { scene } = await renderMarks({
      mark: 'text',
      chart: {},
      text: { x: 100, y: 50, value: 'current', fontSize: 16, class: 't9-current' },
    });
    await expect.poll(() => planes(scene).length).toBe(1);
    const plane = planes(scene)[0];
    expect(painted(plane, (r, g, b, a) => b > 200 && r < 60 && a > 100)).toBe(true);
    expect(painted(plane, (r, g, b, a) => r > 200 && b < 60 && a > 100)).toBe(false);
  });

  it('puts a row at the start of its band, as the core `Text` (moved by `dx`)', async () => {
    const data = [{ k: 'a' }, { k: 'b' }];
    const { scene, chart } = await renderMarks({
      mark: 'text',
      chart: { data, x: 'k', y: () => 0, xDomain: ['a', 'b'] },
      text: { data, x: 'k', y: 50, value: 'k', textAnchor: 'middle', fontSize: 12 },
    });
    await expect.poll(() => planes(scene).length).toBe(2);
    const xs = planes(scene)
      .map((p) => p.position.x)
      .sort((a, b) => a - b);
    const scale = chart.xScale as any;
    expect(xs[0]).toBeCloseTo(scale('a'), 0);
    expect(xs[1]).toBeCloseTo(scale('b'), 0);
  });

  it('shortens a label to its `width` by default, and wraps it with `truncate: false`', async () => {
    const value = 'a label far too long for its width';
    const short = await renderMarks({
      mark: 'text',
      chart: {},
      text: { x: 100, y: 50, value, width: 60, fontSize: 12 },
    });
    await expect.poll(() => planes(short.scene).length).toBe(1);
    const wrapped = await renderMarks({
      mark: 'text',
      chart: {},
      text: { x: 100, y: 50, value, width: 60, truncate: false, fontSize: 12 },
    });
    await expect.poll(() => planes(wrapped.scene).length).toBe(1);
    expect(depth(planes(wrapped.scene)[0])).toBeGreaterThan(depth(planes(short.scene)[0]) * 2);
  });

  it('bends a label along its `path`, each letter turned the way the path runs', async () => {
    const { scene } = await renderMarks({
      mark: 'text',
      chart: {},
      text: {
        path: 'M0,100 A100,100 0 0 1 200,100',
        startOffset: '50%',
        textAnchor: 'middle',
        value: 'ARC',
        fontSize: 16,
      },
    });
    await expect.poll(() => planes(scene).length).toBe(3);
    const turns = planes(scene)
      .sort((a, b) => a.position.x - b.position.x)
      .map((p) => p.rotation.y);
    // Rising on the left of the top, level at it, falling on the right
    expect(turns[0]).toBeGreaterThan(turns[1]);
    expect(turns[1]).toBeGreaterThan(turns[2]);
  });

  it('wraps an axis’ tick labels to `tickLabelProps.width`, as a core `Text`', async () => {
    const data = [{ k: 'a few words here' }, { k: 'and some more' }];
    const chart = { data, x: 'k', y: () => 0, xDomain: data.map((d) => d.k) };
    const plain = await renderMarks({ mark: 'axis', chart, axis: { placement: 'bottom' } });
    await expect.poll(() => planes(plain.scene).length).toBe(2);
    const narrow = await renderMarks({
      mark: 'axis',
      chart,
      axis: { placement: 'bottom', tickLabelProps: { width: 40, truncate: false } },
    });
    await expect.poll(() => planes(narrow.scene).length).toBe(2);
    expect(depth(planes(narrow.scene)[0])).toBeGreaterThan(depth(planes(plain.scene)[0]) * 1.5);
  });
});
