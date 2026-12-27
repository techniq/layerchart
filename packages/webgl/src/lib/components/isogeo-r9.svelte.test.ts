import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { Vector3, type Object3D } from 'three';
import type { ChartState } from 'layerchart';

import type { SceneState } from '../contexts/scene.svelte.js';
import IsoGeo9 from './__fixtures__/IsoGeo9.svelte';

type Props = Omit<Parameters<typeof render<typeof IsoGeo9>>[1], 'onScene'>;

let chart: ChartState<any> | undefined;

/** Render, and wait for the scene to be fitted with the marks in it */
async function renderScene(props: Props) {
  let scene: SceneState | undefined;
  render(IsoGeo9, {
    ...(props as any),
    onScene: (s: SceneState, c: ChartState<any>) => {
      scene = s;
      chart = c;
    },
  });
  await expect.poll(() => (scene?.fitted ? scene.root.children.length : 0)).toBeGreaterThan(0);
  return scene!;
}

/** Where a point of the floor (`x` across, `y` down, `z` up, in chart pixels) is on screen */
function onScreen(scene: SceneState, x: number, y: number, z = 0) {
  const camera = scene.camera!;
  camera.updateMatrixWorld();
  const point = scene.root.localToWorld(new Vector3(x, z, y)).project(camera);
  return { x: ((point.x + 1) / 2) * scene.width, y: ((1 - point.y) / 2) * scene.height };
}

function all(scene: SceneState) {
  const found: Object3D[] = [];
  scene.root.traverse((o) => void (o !== scene.root && found.push(o)));
  return found;
}

describe('isometric view', () => {
  it('draws the floor at its own size, where the core layers draw it', async () => {
    const scene = await renderScene({ mark: 'iso-floor' });
    const m = chart!.isometricMatrix!;
    const { left, top } = chart!.padding;
    for (const [x, y] of [
      [0, 0],
      [chart!.width, 0],
      [chart!.width, chart!.height],
      [0, chart!.height],
    ]) {
      const at = onScreen(scene, x, y);
      expect(at.x).toBeCloseTo(left + m.a * x + m.c * y + m.e, 0);
      expect(at.y).toBeCloseTo(top + m.b * x + m.d * y + m.f, 0);
    }
  });

  it("lays an `ArcLabel`'s callout out for the view, on the floor below a near slice", async () => {
    const scene = await renderScene({ mark: 'arc-label' });
    await expect.poll(() => scene.labelSets.flat().find((l) => l.text === 'Near')).toBeTruthy();
    const label = scene.labelSets.flat().find((l) => l.text === 'Near')!;
    // Facing the viewer, on the floor rather than the slice's top (as in a `Canvas` layer)
    expect(label.z).toBe(0);
  });
});

describe('GeoProjection', () => {
  it("draws a `GeoPath` through the `GeoProjection`'s projection, not the chart's", async () => {
    const scene = await renderScene({ mark: 'geo-projection' });
    const lines = () =>
      all(scene).filter(
        (o) => (o as any).isLineSegments2 && (o as any).geometry.attributes.instanceStart?.count
      ) as any[];
    await expect.poll(() => lines().length).toBeGreaterThan(0);
    const start = lines()[0].geometry.attributes.instanceStart;
    const end = lines()[0].geometry.attributes.instanceEnd;
    const xs = [start.getX(0), end.getX(end.count - 1)].sort((a, b) => a - b);
    // (0, 0) to (10, 0), scaled by 10 and moved to (100, 50); `z` is the floor's down
    expect(xs[0]).toBeCloseTo(100, 0);
    expect(xs[1]).toBeCloseTo(200, 0);
    expect(start.getZ(0)).toBeCloseTo(50, 0);
  });
});

describe('ignoreTransform', () => {
  it("draws a `WebGL` layer unmoved by the chart's `canvas` zoom", async () => {
    const scene = await renderScene({ mark: 'ignore-transform', ignoreTransform: true });
    // The plot's far corner where it is unzoomed
    const at = onScreen(scene, chart!.width, chart!.height);
    expect(at.x).toBeCloseTo(chart!.padding.left + chart!.width, 0);
    expect(at.y).toBeCloseTo(chart!.padding.top + chart!.height, 0);
  });

  it("follows the chart's `canvas` zoom along one axis only, pinned along the other", async () => {
    for (const [ignoreTransform, kx, ky] of [
      ['y', 3, 1],
      ['x', 1, 3],
    ] as const) {
      const scene = await renderScene({ mark: 'ignore-transform', ignoreTransform });
      await expect.poll(() => chart!.transform.scale).toBe(3);
      // The plot's far corner, zoomed (from the plot's corner) along the axis it follows
      await expect
        .poll(() => onScreen(scene, chart!.width, chart!.height))
        .toEqual({
          x: expect.closeTo(chart!.padding.left + kx * chart!.width, 0),
          y: expect.closeTo(chart!.padding.top + ky * chart!.height, 0),
        });
    }
  });

  it('zooms one without it', async () => {
    const scene = await renderScene({ mark: 'ignore-transform' });
    await expect.poll(() => chart!.transform.scale).toBe(3);
    await expect
      .poll(() =>
        Math.abs(
          onScreen(scene, chart!.width, chart!.height).x - (chart!.padding.left + chart!.width)
        )
      )
      .toBeGreaterThan(50);
  });
});

describe('Contour', () => {
  it("gives a grid's bounds to the chart's domains when drawn as raised lines", async () => {
    await renderScene({ mark: 'contour-lines' });
    await expect.poll(() => chart!.xDomain).toEqual([0, 4]);
    expect(chart!.yDomain).toEqual([0, 2]);
  });
});
