import { tick } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { scaleBand, scaleOrdinal } from 'd3-scale';
import { curveMonotoneX } from 'd3-shape';
import { cubicOut } from 'svelte/easing';
import {
  MathUtils,
  Matrix4,
  Quaternion,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
  type InstancedMesh,
  type Object3D,
  type PerspectiveCamera,
  Color,
} from 'three';

import { geoIdentity, geoMercator } from 'd3-geo';
import type { ChartState } from 'layerchart';
import type { SceneState } from '../contexts/scene.svelte.js';
import { getSphere, globe } from '../utils/globe.js';
import { viewAngles } from '../utils/camera.js';
import { orthographic, perspective } from '../index.js';
import Marks from './__fixtures__/Marks.svelte';
import Stacked from './__fixtures__/Stacked.svelte';
import GeoTileLayers from './__fixtures__/GeoTileLayers.svelte';

/** Render, and wait for the marks to add their objects to the scene */
async function renderMarks(props: Omit<Parameters<typeof render<typeof Marks>>[1], 'onScene'>) {
  let scene: SceneState | undefined;
  render(Marks, {
    ...(props as any),
    onScene: (s: SceneState, c: ChartState<any>) => {
      scene = s;
      chart = c;
      latest = s;
    },
  });
  await expect.poll(() => scene?.root.children.length ?? 0).toBeGreaterThan(0);
  return scene!;
}

let chart: ChartState<any> | undefined;
/** The scene most recently set up: a chart's lazily loaded transform remounts its layers */
let latest: SceneState | undefined;

/** The scene once the chart's transform has loaded (and remounted the layer), with its marks */
async function withTransform() {
  await expect.poll(() => chart?.transformState).toBeTruthy();
  await expect.poll(() => latest?.root.children.length ?? 0).toBeGreaterThan(0);
  return latest!;
}

/** `read()` once it stops changing (ex. the camera, once the chart has laid out and fitted it) */
async function settled(read: () => number) {
  let last = NaN;
  await expect
    .poll(
      () => {
        const value = read();
        const same = Math.abs(value - last) < 1e-6;
        last = value;
        return same;
      },
      { interval: 50 }
    )
    .toBe(true);
  return read();
}

/** How far a perspective camera is from what it looks at (its near plane is a hundredth of it) */
const reach = (scene: SceneState) => (scene.camera as PerspectiveCamera).near * 100;

/** The objects marks put in the scene, looking through each mark's own layer */
const layered = (scene: SceneState) =>
  scene.root.children.flatMap((o) => (o.userData.layer ? o.children : [o]));

const children = (scene: SceneState, is: 'isLine2' | 'isInstancedMesh') =>
  layered(scene).filter((o: Object3D) => (o as any)[is]);

const lines = ['a', 'b', 'c'].flatMap((key, i) =>
  Array.from({ length: 5 }, (_, t) => ({ key, t, value: t + i }))
);

describe('Spline', () => {
  it("draws a line per value of the chart's `c`, as LayerChart's `Spline` does", async () => {
    const scene = await renderMarks({
      mark: 'spline',
      chart: {
        data: lines,
        x: 't',
        y: 'value',
        c: 'key',
        cScale: scaleOrdinal(),
        cRange: ['red', 'green', 'blue'],
      },
    });
    await expect.poll(() => children(scene, 'isLine2').length).toBe(3);
  });

  it('draws a line per value of the data key `stroke` names', async () => {
    const scene = await renderMarks({
      mark: 'spline',
      chart: { data: lines, x: 't', y: 'value' },
      spline: { stroke: 'key' },
    });
    await expect.poll(() => children(scene, 'isLine2').length).toBe(3);
  });

  it('tweens a line up from the baseline with `motion`, as LayerChart’s', async () => {
    const scene = await renderMarks({
      mark: 'spline',
      chart: {
        data: [
          { x: 0, y: 8 },
          { x: 10, y: 8 },
        ],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
      },
      spline: { motion: { type: 'tween', duration: 400 } },
    });
    /** Where the line's first point is down the plot */
    const first = () => {
      const [line] = children(scene, 'isLine2') as any[];
      return line?.geometry.attributes.instanceStart?.getZ(0) ?? NaN;
    };
    const baseline = chart!.yScale(0);
    const target = chart!.yScale(8);
    // On its way up...
    await expect.poll(() => first() < baseline - 1 && first() > target + 1).toBe(true);
    // ...and there
    await expect.poll(first).toBeCloseTo(target);
  });

  it('tweens an area up from the baseline with `motion`, as LayerChart’s', async () => {
    const scene = await renderMarks({
      mark: 'area',
      chart: {
        data: [
          { x: 0, y: 8 },
          { x: 10, y: 8 },
        ],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
      },
      area: { motion: { type: 'tween', duration: 400 } },
    });
    /** How far up the plot the fill's top reaches */
    const top = () => {
      const mesh = layered(scene).find((o: any) => o.isMesh && !o.isLineSegments2) as any;
      const position = mesh?.geometry.getAttribute('position');
      if (!position?.count) return NaN;
      let min = Infinity;
      for (let i = 0; i < position.count; i++) min = Math.min(min, position.getZ(i));
      return min;
    };
    const baseline = chart!.yScale(0);
    const target = chart!.yScale(8);
    // On its way up...
    await expect.poll(() => top() < baseline - 1 && top() > target + 1).toBe(true);
    // ...and there
    await expect.poll(top).toBeCloseTo(target);
  });

  it('colors along one line by a numeric data key `stroke` names, rather than splitting it', async () => {
    const scene = await renderMarks({
      mark: 'spline',
      chart: { data: lines.filter((d) => d.key === lines[0].key), x: 't', y: 'value' },
      spline: { stroke: 'value' },
    });
    await expect.poll(() => children(scene, 'isLine2').length).toBe(1);
  });
});

describe('Spline and Area, as LayerChart draws them', () => {
  const series = [
    { x: 0, y: 2 },
    { x: 1, y: 5 },
    { x: 2, y: null },
    { x: 3, y: 4 },
    { x: 4, y: 7 },
  ];
  const chartProps = { data: series, x: 'x', y: 'y', xDomain: [0, 4], yDomain: [0, 10] };

  it('breaks a `Spline` where a row is missing or not `defined`, and curves it with `curve`', async () => {
    let scene = await renderMarks({ mark: 'spline', chart: chartProps });
    // Two runs either side of the missing row
    expect(children(scene, 'isLine2')).toHaveLength(2);

    scene = await renderMarks({
      mark: 'spline',
      chart: chartProps,
      spline: { defined: (d: any) => d.x !== 4 },
    });
    await expect.poll(() => children(scene, 'isLine2').length).toBe(1);

    scene = await renderMarks({
      mark: 'spline',
      chart: { ...chartProps, data: series.filter((d) => d.y != null) },
      spline: { curve: curveMonotoneX },
    });
    await expect.poll(() => children(scene, 'isLine2').length).toBe(1);
    const [line] = children(scene, 'isLine2') as any[];
    // Sampled along the curve: more points than rows
    expect(line.geometry.attributes.instanceStart.count).toBeGreaterThan(4);
  });

  it('lays an `Area` on the floor between the plot’s bottom and `y`, without a height', async () => {
    const scene = await renderMarks({
      mark: 'area',
      chart: { ...chartProps, data: series.filter((d) => d.y != null) },
    });
    const mesh = layered(scene).find(
      (o) => (o as any).isMesh && !(o as any).isInstancedMesh
    ) as any;
    const positions = Array.from(mesh.geometry.attributes.position.array as Float32Array);
    const heights = positions.filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights)).toBeLessThan(1);
    const downs = positions.filter((_, i) => i % 3 === 2);
    expect(Math.max(...downs)).toBeCloseTo(chart!.yScale(0), 0);
    expect(Math.min(...downs)).toBeCloseTo(chart!.yScale(7), 0);
  });

  it('draws an `Area`’s `line` with its own `stroke` and `strokeWidth`, as the core `Area` takes it', async () => {
    const scene = await renderMarks({
      mark: 'area',
      chart: { ...chartProps, data: series.filter((d) => d.y != null) },
      area: { line: { stroke: 'rgb(255, 0, 0)', strokeWidth: 3 } },
    });
    const lines = () => layered(scene).find((o) => (o as any).isLineSegments2) as any;
    await expect.poll(() => lines()?.visible).toBe(true);
    expect(lines().material.linewidth).toBe(3);
    const [r, g, b] = lines().geometry.attributes.instanceColorStart.array;
    expect([r, g, b]).toEqual([1, 0, 0]);
  });
});

describe('Polygon, as LayerChart draws it', () => {
  const merged = (scene: SceneState) =>
    layered(scene).find((o) => (o as any).isMesh && !(o as any).isInstancedMesh) as any;
  const extent = (scene: SceneState, axis: number) => {
    const values = Array.from(
      merged(scene).geometry.attributes.position.array as Float32Array
    ).filter((_, i) => i % 3 === axis);
    return [Math.min(...values), Math.max(...values)];
  };

  it('draws a regular polygon of `points` corners about `cx` / `cy`, flat without `z`', async () => {
    // A square turned 45°, its corners straight across and down from the center
    let scene = await renderMarks({
      mark: 'polygon',
      chart: {},
      polygon: { cx: 100, cy: 80, r: 20, points: 4, rotate: 0 },
    });
    await expect
      .poll(() => merged(scene)?.geometry.attributes.position?.count ?? 0)
      .toBeGreaterThan(0);
    expect(extent(scene, 0)[0]).toBeCloseTo(80);
    expect(extent(scene, 0)[1]).toBeCloseTo(120);
    expect(extent(scene, 2)[0]).toBeCloseTo(60);
    expect(extent(scene, 2)[1]).toBeCloseTo(100);
    expect(extent(scene, 1)[1]).toBeLessThan(1);

    scene = await renderMarks({
      mark: 'polygon',
      chart: {},
      polygon: { cx: 100, cy: 80, r: 20, points: 6, z: 30 },
    });
    await expect.poll(() => extent(scene, 1)[1]).toBeCloseTo(30);
  });

  it('places rows through the chart’s scales', async () => {
    const scene = await renderMarks({
      mark: 'polygon',
      chart: { data: [{ x: 5, y: 5 }], x: 'x', y: 'y', xDomain: [0, 10], yDomain: [0, 10] },
      polygon: { cx: 'x', cy: 'y', r: 10, points: 8 },
    });
    await expect
      .poll(() => merged(scene)?.geometry.attributes.position?.count ?? 0)
      .toBeGreaterThan(0);
    const [left, right] = extent(scene, 0);
    expect((left + right) / 2).toBeCloseTo(chart!.xScale(5), 0);
  });
});

describe('Arc, as LayerChart draws it', () => {
  const meshes = (scene: SceneState) =>
    layered(scene).filter(
      (o) =>
        (o as any).isMesh &&
        !(o as any).isInstancedMesh &&
        !(o as any).isLineSegments2 &&
        (o as any).geometry.attributes.position
    ) as any[];
  /** The widest angle a mesh's vertices sweep clockwise from the top, about the plot's center */
  const sweep = (mesh: any) => {
    const p = mesh.geometry.attributes.position.array as Float32Array;
    let most = 0;
    for (let i = 0; i < p.length; i += 3) {
      const angle = Math.atan2(p[i] - 200, -(p[i + 2] - 150));
      most = Math.max(most, (angle + 2 * Math.PI) % (2 * Math.PI));
    }
    return (most * 180) / Math.PI;
  };

  it('runs to `value` through `domain` into `range`, over its `track`', async () => {
    const scene = await renderMarks({
      mark: 'arc',
      chart: {},
      arc: { value: 25, innerRadius: 0.5, track: true },
    });
    await expect.poll(() => meshes(scene).length).toBe(2);
    const [arc, track] = meshes(scene);
    // A quarter of the way round, over a whole track
    expect(sweep(arc)).toBeCloseTo(90, 0);
    expect(sweep(track)).toBeGreaterThan(345);
    expect(track.material.polygonOffset).toBe(true);
  });

  it('takes its colors and opacity from its `class`, as LayerChart’s `Canvas` does', async () => {
    const style = document.createElement('style');
    style.textContent = '.test-arc { fill: rgb(255, 0, 0); opacity: 0.5 }';
    document.head.append(style);
    try {
      const scene = await renderMarks({
        mark: 'arc',
        chart: {},
        arc: { value: 50, class: 'test-arc' },
      });
      await expect.poll(() => meshes(scene)[0]?.material.opacity).toBe(0.5);
      const colors = meshes(scene)[0].geometry.attributes.color.array as Float32Array;
      expect(colors[0]).toBeCloseTo(1);
      expect(colors[1]).toBeCloseTo(0);
    } finally {
      style.remove();
    }
  });
});

describe('Rule and Vector, as LayerChart draws them', () => {
  /** Every outline segment's end points, `[x, y]` on the floor */
  const segments = (scene: SceneState) => {
    const lines = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const start = lines?.geometry.attributes.instanceStart;
    const end = lines?.geometry.attributes.instanceEnd;
    return Array.from({ length: start?.count ?? 0 }, (_, i) => [
      [start.getX(i), start.getZ(i)],
      [end.getX(i), end.getZ(i)],
    ]);
  };
  const chartProps = { data: [{ x: 2, y: 4 }], x: 'x', y: 'y', xDomain: [0, 10], yDomain: [0, 10] };

  it('draws a `Rule` across the plot at a value, and at its edges', async () => {
    const scene = await renderMarks({ mark: 'rule', chart: chartProps, rule: { x: 5, y: true } });
    await expect.poll(() => segments(scene).length).toBe(2);
    const [down, across] = segments(scene);
    expect(down[0][0]).toBeCloseTo(chart!.xScale(5));
    expect(down[1][0]).toBeCloseTo(chart!.xScale(5));
    // `y: true` is the plot's bottom
    expect(across[0][1]).toBeCloseTo(Math.max(...chart!.yRange));
  });

  it('draws a `Rule` per row from zero to its values, as LayerChart’s', async () => {
    const scene = await renderMarks({ mark: 'rule', chart: chartProps, rule: { y: 'y' } });
    await expect.poll(() => segments(scene).length).toBe(1);
    const [[from, to]] = segments(scene);
    expect(from).toEqual([expect.closeTo(chart!.xScale(0)), expect.closeTo(chart!.yScale(0))]);
    expect(to).toEqual([expect.closeTo(chart!.xScale(2)), expect.closeTo(chart!.yScale(4))]);
  });

  it('points a `Vector` any way in a 3D view: across by `rotate`, up by `tilt`', async () => {
    const scene = await renderMarks({
      mark: 'vector',
      chart: { view: perspective },
      vector: { x: 100, y: 100, z: 20, length: 40, rotate: 90, tilt: 90, anchor: 'start' },
    });
    const arrow = () => layered(scene).find((o) => (o as any).isInstancedMesh) as any;
    await expect.poll(() => arrow()?.count ?? 0).toBe(1);
    const matrix = new Matrix4();
    arrow().getMatrixAt(0, matrix);
    const base = new Vector3().setFromMatrixPosition(matrix);
    // From its anchor, straight up (the scene's `y`), its length long
    expect([base.x, base.y, base.z]).toEqual([
      expect.closeTo(100),
      expect.closeTo(20),
      expect.closeTo(100),
    ]);
    const tip = new Vector3(0, 1, 0).applyMatrix4(matrix);
    expect(tip.y - base.y).toBeCloseTo(40);
    expect(Math.abs(tip.x - base.x)).toBeLessThan(1e-6);
  });

  it('reads a `Vector`’s `rotate` and `tilt` from the fields they name', async () => {
    const scene = await renderMarks({
      mark: 'vector',
      chart: {
        view: perspective,
        data: [{ x: 5, y: 5, angle: 90, lean: 90 }],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
      },
      vector: { length: 40, rotate: 'angle', tilt: 'lean', anchor: 'start' },
    });
    const arrow = () => layered(scene).find((o) => (o as any).isInstancedMesh) as any;
    await expect.poll(() => arrow()?.count ?? 0).toBe(1);
    const matrix = new Matrix4();
    arrow().getMatrixAt(0, matrix);
    const base = new Vector3().setFromMatrixPosition(matrix);
    // Straight up, as `rotate: 90, tilt: 90` points it
    const tip = new Vector3(0, 1, 0).applyMatrix4(matrix);
    expect(tip.y - base.y).toBeCloseTo(40);
  });

  it('points a `Vector` by `rotate`, `length` long, about its middle', async () => {
    const scene = await renderMarks({
      mark: 'vector',
      chart: {},
      vector: { x: 100, y: 100, length: 40, rotate: 90 },
    });
    await expect.poll(() => segments(scene).length).toBeGreaterThan(0);
    // The stem, turned to point right: from 20px left of the anchor to 20px right
    const [[from, to]] = segments(scene);
    expect(from[0]).toBeCloseTo(80);
    expect(to[0]).toBeCloseTo(120);
    expect(from[1]).toBeCloseTo(100);
  });
});

describe('Highlight, as LayerChart draws it on an isometric chart', () => {
  const row = { x: 4, y: 6, z: 5 };
  const chartProps = {
    data: [row],
    x: 'x',
    y: 'y',
    z: 'z',
    xDomain: [0, 10],
    yDomain: [0, 10],
    zDomain: [0, 10],
    view: perspective,
  };

  it('traces the row on the floor and each back wall, with a spot on each', async () => {
    const scene = await renderMarks({
      mark: 'highlight',
      chart: chartProps,
      highlight: { data: row, lines: true, shadows: true, points: true, axis: 'both' },
    });
    const lines = () => layered(scene).find((o) => (o as any).isLineSegments2) as any;
    // Across the floor at `x` and `y`, across both walls at its height, and up each at `x` / `y`
    await expect.poll(() => lines()?.geometry.attributes.instanceStart?.count ?? 0).toBe(6);
    const spots = layered(scene).find((o) => (o as any).isGroup && o.children.length) as any;
    expect(spots.children).toHaveLength(3);
    // The point, facing the viewer at the row's height
    const [marker] = scene.markerSets.flat();
    expect(marker.x).toBeCloseTo(chart!.xScale(4));
    expect(marker.z).toBeCloseTo(chart!.zScale(5));
  });

  it('glides from one row to the next, as LayerChart’s, appearing at once', async () => {
    const other = { x: 9, y: 2, z: 1 };
    let scene: SceneState | undefined;
    chart = undefined;
    const { rerender } = render(Marks, {
      mark: 'highlight',
      chart: chartProps,
      highlight: { data: row, points: true },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const marker = () => scene?.markerSets.flat()[0];
    await expect.poll(() => chart).toBeTruthy();
    // There at once, the first time
    await expect.poll(() => marker()?.x).toBeCloseTo(chart!.xScale(4));
    rerender({ highlight: { data: other, points: true } });
    // On its way, then there
    await expect
      .poll(() => {
        const x = marker()!.x;
        return x > chart!.xScale(4) + 1 && x < chart!.xScale(9) - 1;
      })
      .toBe(true);
    await expect.poll(() => marker()?.x, { timeout: 3000 }).toBeCloseTo(chart!.xScale(9), 0);
  });

  it('draws nothing without a row', async () => {
    const scene = await renderMarks({
      mark: 'highlight',
      chart: chartProps,
      highlight: { lines: true, shadows: true, points: true },
    });
    const lines = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    expect(lines.visible).toBe(false);
    expect(scene.markerSets.flat()).toHaveLength(0);
  });
});

describe('GeoTile', () => {
  /** A tile filled with one color, as a data URL (so nothing is fetched) */
  const solid = (color: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, 256, 256);
    return canvas.toDataURL();
  };
  const image = solid('rgb(200, 80, 40)');
  // Terrarium encodes meters as red × 256 + green + blue / 256 - 32768: 1000m is (131, 232, 0)
  const thousandMeters = solid('rgb(131, 232, 0)');
  const area = {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-10, -10],
          [-10, 10],
          [10, 10],
          [10, -10],
          [-10, -10],
        ],
      ],
    },
  };
  const allMeshes = (scene: SceneState) =>
    layered(scene)
      .flatMap((o) => o.children)
      .filter((o) => (o as any).isMesh) as any[];
  /** The tiles' meshes, leaving out the coarse backdrop beneath them */
  const meshes = (scene: SceneState) => allMeshes(scene).filter((m) => !m.userData.backdrop);
  const backdrop = (scene: SceneState) => allMeshes(scene).filter((m) => m.userData.backdrop);

  /**
   * Images whose URL starts `hold:` don't load until `release()`d, as tiles still on their way
   * over a slow connection
   */
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  let held: { image: HTMLImageElement; url: string }[] = [];
  function hold() {
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...src,
      set(this: HTMLImageElement, value: string) {
        if (value.startsWith('hold:')) held.push({ image: this, url: value });
        else src.set!.call(this, value);
      },
    });
  }
  /** Let the images held load, as what `as` gives for their URLs */
  function release(as: (url: string) => string) {
    for (const { image, url } of held.splice(0)) src.set!.call(image, as(url));
  }
  afterEach(() => {
    Object.defineProperty(HTMLImageElement.prototype, 'src', src);
    held = [];
  });
  /** Distinct images (and so cache keys) per test, so none starts out cached from another */
  let test = 0;
  const tint = (z: number) => solid(`rgb(${(z * 17) % 256}, ${(test * 37) % 256}, 99)`);

  it('draws a mesh per tile, raised by its elevation through the `z` scale', async () => {
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area }, view: perspective },
      geotile: { url: () => image, elevation: { url: () => thousandMeters } },
    });
    await expect.poll(() => meshes(scene).length).toBeGreaterThan(0);
    // The tiles' elevation widens the chart's `z` domain
    await expect.poll(() => chart!.zDomain).toEqual([0, 1000]);
    // Built in meters, the `z` scale applied as the mesh's height scale and offset (so a new
    // scale only rescales it)
    await expect
      .poll(() => {
        const mesh = meshes(scene)[0];
        const positions = mesh.geometry.attributes.position.array as Float32Array;
        const top = Math.max(...positions.filter((_, i) => i % 3 === 1));
        return top * mesh.scale.y + mesh.position.y;
      })
      .toBeCloseTo(chart!.zScale(1000), 1);
  });

  it('lies flat, its points through the projection, without elevation', async () => {
    let tiles: [number, number, number][] = [];
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: { url: () => image, onTilesChange: (t: [number, number, number][]) => (tiles = t) },
    });
    await expect.poll(() => meshes(scene).length).toBe(tiles.length);
    for (const mesh of meshes(scene)) {
      const positions = mesh.geometry.attributes.position.array as Float32Array;
      expect(Math.max(...positions.filter((_: number, i: number) => i % 3 === 1))).toBe(0);
      // Its corner is on the tile grid: a whole number of tiles across the world from -180°
      const [longitude] = chart!.geo.projection!.invert!([positions[0], positions[2]])!;
      const across = ((longitude + 180) / 360) * 2 ** tiles[0][2];
      expect(Math.abs(across - Math.round(across))).toBeLessThan(1e-3);
    }
  });

  it('draws vector tiles onto its tiles’ images, each as sharp past `maxZoom`', async () => {
    let tiles: [number, number, number][] = [];
    const decoded: string[] = [];
    // A square filling each tile, from a decoder of its own (so no protobuf), its byte at a data
    // URL (so nothing is fetched)
    const square = {
      name: 'land',
      extent: 4096,
      features: [
        {
          layer: 'land',
          type: 'Polygon' as const,
          properties: {},
          geometry: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]],
        },
      ],
    };
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#${test}-${z}/${x}/${y}`,
        format: (_: Uint8Array, [x, y, z]: [number, number, number]) => {
          decoded.push(`${z}/${x}/${y}`);
          return { land: square };
        },
        maxZoom: 1,
        onTilesChange: (t: [number, number, number][]) => (tiles = t),
      },
    });
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    expect(tiles[0][2]).toBeGreaterThan(1);
    await expect.poll(() => meshes(scene).length, { timeout: 5000 }).toBe(tiles.length);
    // Only the service's deepest tiles load, each drawn again for the tiles within it
    expect(decoded.length).toBeGreaterThan(0);
    for (const key of decoded) expect(key.startsWith('1/')).toBe(true);
    for (const mesh of meshes(scene)) {
      expect(mesh.material.map.image).toBeInstanceOf(HTMLCanvasElement);
      // Its own image, all of it, rather than part of its ancestor's enlarged
      const uvs = [...(mesh.geometry.attributes.uv.array as Float32Array)];
      expect(Math.min(...uvs)).toBe(0);
      expect(Math.max(...uvs)).toBe(1);
    }
    // The square drawn, in the default look's light fill
    const drawn = meshes(scene).some((mesh) => {
      const canvas = mesh.material.map.image as HTMLCanvasElement;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value, i) => i % 4 === 3 && value > 0);
    });
    expect(drawn).toBe(true);
  });

  it('drapes vector tiles over terrain on a globe, the ground solid beneath their layers', async () => {
    test++;
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: globe, fitGeojson: { type: 'Sphere' } }, view: perspective },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#globe-${test}-${z}/${x}/${y}`,
        // Nothing in the tiles: only their background drawn
        format: () => ({}),
        elevation: { url: () => thousandMeters },
      },
    });
    await expect.poll(() => meshes(scene).length, { timeout: 5000 }).toBeGreaterThan(0);
    // On the globe, raised by the terrain
    expect(getSphere(chart!)).toBeTruthy();
    await expect.poll(() => chart!.zDomain).toEqual([0, 1000]);
    for (const mesh of meshes(scene)) {
      const canvas = mesh.material.map.image as HTMLCanvasElement;
      expect(canvas).toBeInstanceOf(HTMLCanvasElement);
      // Over terrain, a solid background where no layer draws
      expect(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    }
  });

  it('stands a `GeoTileLayer`’s areas up by `z`, over lit tiles, the rest drawn onto them', async () => {
    test++;
    let scene: SceneState | undefined;
    // A square of water filling each tile, and a building over its middle
    const square = (x0: number, x1: number) => [[x0, x0, x1, x0, x1, x1, x0, x1, x0, x0]];
    const layerOf = (name: string, geometry: number[][]) => ({
      name,
      extent: 4096,
      features: [{ layer: name, type: 'Polygon' as const, properties: { height: 40 }, geometry }],
    });
    render(GeoTileLayers, {
      chart: { geo: { projection: geoMercator, fitGeojson: area }, view: perspective },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#standing-${test}-${z}/${x}/${y}`,
        format: () => ({
          water: layerOf('water', square(0, 4096)),
          building: layerOf('building', square(1024, 3072)),
        }),
      },
      z: 20,
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    await expect.poll(() => scene && meshes(scene).length, { timeout: 5000 }).toBeGreaterThan(0);
    // A `GeoPath` per tile, its buildings standing 20 pixels tall
    const standing = () =>
      layered(scene!).filter(
        (o: any) => o.type === 'Mesh' && (o.geometry.getAttribute('position')?.count ?? 0) > 0
      ) as any[];
    await expect.poll(() => standing().length, { timeout: 5000 }).toBeGreaterThan(0);
    for (const mesh of standing()) {
      mesh.geometry.computeBoundingBox();
      expect(mesh.geometry.boundingBox.max.y).toBeCloseTo(20);
    }
    for (const mesh of meshes(scene!)) {
      // Lit, to take the buildings' shadows
      expect(mesh.material.isMeshLambertMaterial).toBe(true);
      expect(scene!.floorCovered).toBe(true);
      // The water drawn onto it, and not the buildings (gray) over it
      const canvas = mesh.material.map.image as HTMLCanvasElement;
      const context = canvas.getContext('2d')!;
      const middle = context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
      expect([...middle]).toEqual([0, 0, 255, 255]);
    }
  });

  it('shows part of the nearest ancestor a service has where it has no image for a tile', async () => {
    let tiles: [number, number, number][] = [];
    // Only the world's first few zooms (as satellite imagery stops early over open ocean)
    const url = (x: number, y: number, z: number) =>
      z <= 2 ? image : `http://127.0.0.1:9/${z}/${x}/${y}.png`;
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      // Nothing cached to draw from in the meantime
      geotile: {
        url,
        disableCache: true,
        onTilesChange: (t: [number, number, number][]) => (tiles = t),
      },
    });
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    expect(tiles[0][2]).toBeGreaterThan(2);
    await expect.poll(() => meshes(scene).length, { timeout: 5000 }).toBe(tiles.length);
    for (const mesh of meshes(scene)) expect(mesh.material.map.image.src).toBe(image);
  });

  it('draws a new tile at once from its loaded ancestor, kept while its own fail', async () => {
    let tiles: [number, number, number][] = [];
    let scene: SceneState | undefined;
    // Only the first zoom's images load: deeper ones fail
    let top = Infinity;
    const url = (x: number, y: number, z: number) =>
      z <= top ? image : `http://127.0.0.1:9/${z}/${x}/${y}.png`;
    const props = (zoomDelta: number) => ({
      mark: 'geotile' as const,
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: { url, zoomDelta, onTilesChange: (t: [number, number, number][]) => (tiles = t) },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const { rerender } = render(Marks, props(0));
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    top = tiles[0][2];
    await expect.poll(() => scene && meshes(scene).length).toBe(tiles.length);
    rerender(props(1));
    // A zoom deeper, each showing part of its parent's image, and the parents let go
    await expect.poll(() => tiles[0][2]).toBe(top + 1);
    await expect.poll(() => meshes(scene!).length).toBe(tiles.length);
    for (const mesh of meshes(scene!)) expect(mesh.material.map.image.src).toBe(image);
  });

  it('zooming out, draws new tiles from a loaded ancestor beneath the sharper tiles left behind', async () => {
    test++;
    hold();
    let tiles: [number, number, number][] = [];
    let scene: SceneState | undefined;
    // Zoomed in, every image loads; zoomed out, the new zoom's own images are still on their way
    let slow = Infinity;
    const url = (x: number, y: number, z: number) => (z === slow ? `hold:${z}/${x}/${y}` : tint(z));
    const props = (zoomDelta: number) => ({
      mark: 'geotile' as const,
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: { url, zoomDelta, onTilesChange: (t: [number, number, number][]) => (tiles = t) },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const { rerender } = render(Marks, props(2));
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    const deep = tiles[0][2];
    await expect.poll(() => scene && meshes(scene).length).toBe(tiles.length);
    // Beneath it, the backdrop three zooms up, loaded and out of sight
    await expect.poll(() => backdrop(scene!).length).toBeGreaterThan(0);
    for (const mesh of backdrop(scene!)) expect(mesh.material.map.image.src).toBe(tint(deep - 3));
    await expect.poll(() => backdrop(scene!).every((m) => !m.visible)).toBe(true);

    slow = deep - 2;
    rerender(props(0));
    await expect.poll(() => tiles[0][2]).toBe(slow);
    // Each new tile (larger than the old view: those left behind cover only part of it) is drawn
    // at once, from the old backdrop's image a zoom up, rather than left empty until its own
    // arrive.  Layered under those left behind (drawn after them, only where they aren't), so
    // the part they cover stays sharp, however much higher its terrain
    const standIns = () =>
      meshes(scene!).filter((m) => m.material.map.image.src === tint(slow - 1));
    await expect.poll(() => standIns().length).toBe(tiles.length);
    const left = meshes(scene!).filter((m) => m.material.map.image.src === tint(deep));
    expect(left.length).toBeGreaterThan(0);
    for (const standIn of standIns()) {
      for (const mesh of left) {
        expect(standIn.material.stencilRef).toBeLessThan(mesh.material.stencilRef);
        expect(standIn.renderOrder).toBeGreaterThan(mesh.renderOrder);
      }
    }
    // The new backdrop shows beneath while they load, and hides once they're drawn
    await expect.poll(() => backdrop(scene!).some((m) => m.visible)).toBe(true);
    release(() => tint(slow));
    await expect
      .poll(() => meshes(scene!).filter((m) => m.material.map.image.src === tint(slow)).length)
      .toBe(tiles.length);
    await expect.poll(() => meshes(scene!).length).toBe(tiles.length);
    // Their own, over anything left beneath
    await expect.poll(() => meshes(scene!).every((m) => m.material.stencilRef === 255)).toBe(true);
    await expect.poll(() => backdrop(scene!).every((m) => !m.visible)).toBe(true);
  });

  it('raises each tile from the elevation two zooms up (no coarser than 11), a pixel for each of its 64 points', async () => {
    test++;
    let tiles: [number, number, number][] = [];
    const zooms = new Set<number>();
    const scene = await renderMarks({
      mark: 'geotile',
      // A small area, its tiles deep enough to take elevation from two zooms up
      chart: {
        geo: {
          projection: geoMercator,
          fitGeojson: {
            ...area,
            geometry: {
              ...area.geometry,
              coordinates: [area.geometry.coordinates[0].map(([x, y]) => [x / 400, y / 400])],
            },
          },
        },
        view: perspective,
      },
      geotile: {
        url: tint,
        elevation: {
          url: (_x: number, _y: number, z: number) => {
            zooms.add(z);
            return thousandMeters;
          },
        },
        onTilesChange: (t: [number, number, number][]) => (tiles = t),
      },
    });
    await expect.poll(() => meshes(scene).length).toBeGreaterThan(0);
    const tileZooms = new Set(tiles.map(([, , z]) => z));
    expect(Math.max(...tileZooms)).toBeGreaterThanOrEqual(13);
    // (And the backdrop's, three zooms up from the map's cover)
    const from = (z: number) => Math.max(z - 2, Math.min(z, 11));
    for (const z of tileZooms) expect(zooms.has(from(z))).toBe(true);
    expect(Math.max(...zooms)).toBe(from(Math.max(...tileZooms)));
  });

  it('draws a tile loaded before at once, rather than fading it in', async () => {
    test++;
    let tiles: [number, number, number][] = [];
    let scene: SceneState | undefined;
    const props = (zoomDelta: number) => ({
      mark: 'geotile' as const,
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        url: (_x: number, _y: number, z: number) => tint(z),
        zoomDelta,
        onTilesChange: (t: [number, number, number][]) => (tiles = t),
      },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const { rerender } = render(Marks, props(0));
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    const z = tiles[0][2];
    await expect.poll(() => scene && meshes(scene).length).toBe(tiles.length);
    await rerender(props(1));
    await expect.poll(() => tiles[0][2]).toBe(z + 1);
    await expect.poll(() => meshes(scene!).every((m) => m.material.opacity === 1)).toBe(true);

    // Back to the tiles loaded before: drawn as they were, at once
    await rerender(props(0));
    await expect.poll(() => tiles[0][2]).toBe(z);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const back = meshes(scene!).filter((m) => m.material.map.image.src === tint(z));
    expect(back.length).toBeGreaterThan(0);
    for (const mesh of back) expect(mesh.material.opacity).toBe(1);
  });

  it('draws on a stencil buffer, to layer tiles by how sharp they are', async () => {
    test++;
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area }, view: perspective },
      geotile: { url: (_x: number, _y: number, z: number) => tint(z) },
    });
    await expect.poll(() => meshes(scene).length).toBeGreaterThan(0);
    const canvas = document.querySelector('.lc-layout-webgl canvas') as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    expect(gl?.getContextAttributes()?.stencil).toBe(true);
    for (const mesh of meshes(scene)) expect(mesh.material.stencilWrite).toBe(true);
  });

  it('raises the backdrop with the terrain, a little beneath it', async () => {
    test++;
    const scene = await renderMarks({
      mark: 'geotile',
      chart: { geo: { projection: geoMercator, fitGeojson: area }, view: perspective },
      geotile: { url: tint, elevation: { url: () => thousandMeters } },
    });
    await expect.poll(() => meshes(scene).length).toBeGreaterThan(0);
    await expect.poll(() => backdrop(scene).length).toBeGreaterThan(0);
    await expect.poll(() => chart!.zDomain).toEqual([0, 1000]);
    const top = (mesh: any) =>
      Math.max(
        ...(mesh.geometry.attributes.position.array as Float32Array).filter((_, i) => i % 3 === 1)
      );
    // A twentieth of the domain's rise beneath the terrain's 1000m
    for (const mesh of backdrop(scene)) await expect.poll(() => top(mesh)).toBeCloseTo(950, 0);
    expect(top(meshes(scene)[0])).toBeCloseTo(1000, 0);
  });
});

describe('Points', () => {
  it('skips rows outside a band scale, keeping the rest pickable', async () => {
    const scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [
          { x: 1, day: 'Mon' },
          { x: 2, day: 'Tue' },
          { x: 3, day: 'Someday' },
        ],
        x: 'x',
        y: 'day',
        yScale: scaleBand(),
        yDomain: ['Mon', 'Tue'],
      },
    });
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    await expect.poll(() => mesh.count).toBe(2);
    expect(Number.isFinite(mesh.boundingSphere?.radius)).toBe(true);
    expect(Number.isFinite(mesh.boundingSphere?.center.x)).toBe(true);
  });

  it("keeps a translucent color's alpha", async () => {
    const scene = await renderMarks({
      mark: 'points',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
      points: { fill: 'rgb(255 0 0 / 0.3)' },
    });
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    await expect.poll(() => (mesh.material as any).transparent).toBe(true);
    expect(mesh.geometry.getAttribute('instanceOpacity').getX(0)).toBeCloseTo(0.3, 1);
  });
});

describe('Surface', () => {
  it("widens the chart's `z` domain to its values", async () => {
    await renderMarks({
      mark: 'surface',
      chart: { xDomain: [0, 1], yDomain: [0, 1] },
      surface: { value: (x: number, y: number) => 10 + 30 * x * y, pixelSize: 20 },
    });
    await expect.poll(() => chart?.zScale.domain()[1]).toBeGreaterThan(35);
  });

  it('eases to a new function with `motion`, rather than jumping', async () => {
    let scene: SceneState | undefined;
    const props = (value: (x: number, y: number) => number) => ({
      mark: 'surface' as const,
      chart: { xDomain: [0, 1], yDomain: [0, 1], zDomain: [0, 10], zRange: [0, 100] },
      surface: { value, pixelSize: 40, motion: { type: 'tween' as const, duration: 400 } },
      onScene: (s: SceneState) => (scene = s),
    });
    // Taking both `x` and `y`, so they're sampled as functions
    const { rerender } = render(
      Marks,
      props((x, _y) => x)
    );
    /** The surface's highest point */
    const top = () => {
      const mesh = (scene ? layered(scene) : []).find((o: any) => o.isMesh) as any;
      const position = mesh?.geometry.getAttribute('position');
      if (!position) return NaN;
      let max = -Infinity;
      for (let i = 0; i < position.count; i++) max = Math.max(max, position.getY(i));
      return max;
    };
    await expect.poll(() => top() > 0).toBe(true);
    const start = top();

    await rerender(props((x, _y) => x * 10));
    // On its way up...
    await expect.poll(() => top() > start * 1.5 && top() < start * 9.5).toBe(true);
    // ...and there
    await expect.poll(top).toBeCloseTo(start * 10);
  });

  it('draws many contour lines without overflowing the stack', async () => {
    const scene = await renderMarks({
      mark: 'surface',
      chart: { xDomain: [-1, 1], yDomain: [-1, 1] },
      // Rings packed tight, as `sin(x² + y²)` draws them
      surface: {
        value: (x: number, y: number) => Math.sin((x * x + y * y) * Math.PI * 6),
        pixelSize: 2,
        contours: 20,
      },
    });
    const lines = layered(scene).find((o: any) => o.isLineSegments2) as any;
    // Each segment a pair of points
    await expect
      .poll(() => lines.geometry.attributes.instanceStart?.count ?? 0)
      .toBeGreaterThan(25_000);
  });

  it('leaves holes where values are missing', async () => {
    const scene = await renderMarks({
      mark: 'surface',
      chart: { xDomain: [0, 1], yDomain: [0, 1] },
      // Two parameters, as a function sampled across the plot (as `Raster` reads `value`)
      surface: { value: (x: number, _y: number) => (x < 0.5 ? NaN : 1), pixelSize: 20 },
    });
    const mesh = layered(scene).find((o: any) => o.isMesh) as any;
    await expect.poll(() => mesh.geometry.index?.count ?? 0).toBeGreaterThan(0);
    // Only the cells with all four corners in the right half are drawn
    const positions = mesh.geometry.getAttribute('position');
    const used = new Set<number>(Array.from(mesh.geometry.index.array as ArrayLike<number>));
    for (const k of used) expect(positions.getX(k)).toBeGreaterThan(400 * 0.45);
  });
});

describe('GeoPath', () => {
  it('extrudes features by `z`, through the chart’s projection', async () => {
    const square = {
      type: 'Feature' as const,
      properties: { height: 20 },
      // Clockwise, as d3-geo reads an outside ring
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [10, 10],
            [10, 100],
            [100, 100],
            [100, 10],
            [10, 10],
          ],
        ],
      },
    };
    const scene = await renderMarks({
      mark: 'geopath',
      chart: { geo: { projection: geoIdentity } },
      geopath: { geojson: square, z: 20, fill: 'gray' },
    });
    const mesh = layered(scene).find((o: any) => o.isMesh) as any;
    await expect.poll(() => mesh.geometry.getAttribute('position')?.count ?? 0).toBeGreaterThan(0);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox.max.y).toBeCloseTo(20);
  });
});

describe('Bin', () => {
  // Five rows in one corner, one in the other
  const rows = [...Array.from({ length: 5 }, () => ({ x: 1, y: 1 })), { x: 9, y: 9 }];

  it('stands a prism per cell, as tall as `z` puts its count', async () => {
    const scene = await renderMarks({
      mark: 'bin',
      chart: { data: rows, x: 'x', y: 'y', xDomain: [0, 10], yDomain: [0, 10], zRange: [0, 100] },
      bin: { size: 40, z: 'count' },
    });
    await expect
      .poll(() => (children(scene, 'isInstancedMesh')[0] as InstancedMesh)?.count)
      .toBe(2);
    const mesh = children(scene, 'isInstancedMesh')[0] as InstancedMesh;
    const heights = [0, 1].map((i) => {
      const matrix = new Matrix4();
      mesh.getMatrixAt(i, matrix);
      return new Vector3().setFromMatrixScale(matrix).y;
    });
    // The `z` domain reaches the fullest cell, five
    expect(Math.max(...heights)).toBeCloseTo(100);
    expect(Math.min(...heights)).toBeCloseTo(20);
  });
});

describe('Points hover', () => {
  it('keeps a whole rewrite whole when a hover lands before it is drawn', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ x: i % 5, y: Math.floor(i / 5) }));
    let scene: SceneState | undefined;
    let ctx: ChartState<any> | undefined;
    const props = (r: number) => ({
      mark: 'points' as const,
      chart: { data: rows, x: 'x', y: 'y', xDomain: [0, 5], yDomain: [0, 5], tooltipContext: true },
      points: { r, tooltip: true },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        ctx = c;
      },
    });
    const { rerender } = render(Marks, props(2) as any);
    await expect.poll(() => scene && children(scene, 'isInstancedMesh').length).toBe(1);
    const mesh = () => children(scene!, 'isInstancedMesh')[0] as InstancedMesh;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    // Every row rewritten (a new size), and a hover, before the next frame draws
    rerender(props(3) as any);
    const rect = ctx!.containerRef!.getBoundingClientRect();
    const e = new PointerEvent('pointermove', { clientX: rect.x + 10, clientY: rect.y + 10 });
    Object.defineProperty(e, 'target', { value: ctx!.containerRef });
    ctx!.tooltip.show(e, rows[7]);
    await Promise.resolve();
    await Promise.resolve();

    // The whole buffer goes to the GPU, not only the hovered rows
    expect(ctx!.tooltip.data).toBe(rows[7]);
    expect(mesh().instanceMatrix.updateRanges).toHaveLength(0);
  });
});

describe('Points glow and image', () => {
  it('draws glowing points unlit, in their own color', async () => {
    const scene = await renderMarks({
      mark: 'points',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
      points: { glow: true },
    });
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    await expect.poll(() => (mesh.material as any).isMeshBasicMaterial).toBe(true);
  });

  it('wraps rows with an image in it, each its own sphere, and the rest as instances', async () => {
    // A canvas, drawn already, so nothing has to load
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [
          { x: 1, y: 1, image: canvas },
          { x: 2, y: 2 },
        ],
        x: 'x',
        y: 'y',
      },
      points: { image: (d: { image?: HTMLCanvasElement }) => d.image, r: 10, tilt: 30 },
    });
    const meshes = () =>
      layered(scene).filter((o: any) => o.isMesh && !o.isInstancedMesh && o.material?.map);
    await expect.poll(() => meshes().length).toBe(1);
    const [sphere] = meshes() as any[];
    expect(sphere.scale.x).toBeCloseTo(10);
    // Leaning 30° from upright
    const axis = new Vector3(0, 1, 0).applyQuaternion(sphere.quaternion);
    expect((Math.acos(axis.y) * 180) / Math.PI).toBeCloseTo(30);
    const [instanced] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    await expect.poll(() => instanced.count).toBe(1);
  });

  it('reads `image`, `r`, `rotate`, and `tilt` from the fields they name, as LayerChart reads data keys', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1, image: canvas, size: 12, spin: 0, lean: 40 }],
        x: 'x',
        y: 'y',
      },
      points: { image: 'image', r: 'size', rotate: 'spin', tilt: 'lean' },
    });
    const meshes = () =>
      layered(scene).filter((o: any) => o.isMesh && !o.isInstancedMesh && o.material?.map);
    await expect.poll(() => meshes().length).toBe(1);
    const [sphere] = meshes() as any[];
    expect(sphere.material.map.image).toBe(canvas);
    expect(sphere.scale.x).toBeCloseTo(12);
    const axis = new Vector3(0, 1, 0).applyQuaternion(sphere.quaternion);
    expect((Math.acos(axis.y) * 180) / Math.PI).toBeCloseTo(40);
  });
});

describe('placed as LayerChart places its namesakes', () => {
  const rows = [
    { x: 2, y: 8, h: 5, name: 'a' },
    { x: 6, y: 4, h: 0, name: 'b' },
  ];
  const chartProps = {
    data: rows,
    x: 'x',
    y: 'y',
    xDomain: [0, 10],
    yDomain: [0, 10],
    zDomain: [0, 10],
    zRange: [0, 100],
    view: perspective,
  };

  it("labels each row through the chart's scales with `Text`, facing the viewer with `viewport`", async () => {
    const scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      text: { data: rows, x: 'x', y: 'y', z: 'h', value: 'name', viewport: true },
    });
    await expect.poll(() => scene.labelSets.flat().length).toBe(2);
    const [a, b] = scene.labelSets.flat();
    expect([a.text, b.text]).toEqual(['a', 'b']);
    expect(a.x).toBeCloseTo(chart!.xScale(2));
    expect(a.y).toBeCloseTo(chart!.yScale(8));
    expect(a.z).toBeCloseTo(50);
    // Numbers are pixels
    expect(b.z).toBe(0);
  });

  it('formats, offsets, and anchors `Text` as LayerChart’s', async () => {
    const scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      text: {
        data: [{ x: 2, y: 8, share: 0.25 }],
        x: 'x',
        y: 'y',
        value: 'share',
        format: 'percent',
        dx: 4,
        dy: -6,
        textAnchor: 'start',
        verticalAnchor: 'end',
        viewport: true,
      },
    });
    await expect.poll(() => scene.labelSets.flat().length).toBe(1);
    const [label] = scene.labelSets.flat();
    expect(label.text).toBe('25.00%');
    expect([label.dx, label.dy, label.textAnchor, label.verticalAnchor]).toEqual([
      4,
      -6,
      'start',
      'end',
    ]);
  });

  it('wraps `Text` to its `width`, or truncates it', async () => {
    const long = 'a label much longer than its width';
    const planes = (scene: SceneState) => {
      const found: any[] = [];
      scene.root.traverse((o) => {
        if ((o as any).isMesh && (o as any).material?.map) found.push(o);
      });
      return found;
    };
    const size = (mesh: any) => {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      return { across: box.max.x - box.min.x, down: box.max.z - box.min.z };
    };
    let scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      text: { x: 10, y: 10, value: long },
    });
    await expect.poll(() => planes(scene).length).toBe(1);
    const one = size(planes(scene)[0]);

    scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      // Wrapped with `truncate: false`, as the core `Text` (which otherwise shortens it)
      text: { x: 10, y: 10, value: long, width: 60, truncate: false },
    });
    await expect.poll(() => planes(scene).length).toBe(1);
    const wrapped = size(planes(scene)[0]);
    expect(wrapped.across).toBeLessThanOrEqual(62);
    expect(wrapped.down).toBeGreaterThan(one.down * 2);

    scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      text: { x: 10, y: 10, value: long, width: 60, truncate: true, viewport: true },
    });
    await expect.poll(() => scene.labelSets.flat().length).toBe(1);
    expect(scene.labelSets.flat()[0].text.endsWith('…')).toBe(true);
  });

  it('keeps a lying label’s plane when it only moves, painting none anew', async () => {
    const props = (x: number) => ({
      mark: 'text' as const,
      chart: chartProps,
      text: { x, y: 20, value: 'moving', textAnchor: 'middle' },
      onScene: (s: SceneState, c: ChartState<any>) => {
        latest = s;
        chart = c;
      },
    });
    const { rerender } = render(Marks, props(10) as any);
    const plane = () => {
      let found: Object3D | undefined;
      latest?.root.traverse((o) => {
        if ((o as any).isMesh && (o as any).material?.map) found = o;
      });
      return found;
    };
    await expect.poll(plane).toBeTruthy();
    const first = plane()!;
    await rerender(props(60) as any);
    await expect.poll(() => plane()!.position.x).toBeCloseTo(60);
    expect(plane()).toBe(first);
  });

  it("lays `Text` on the surface without `viewport`, labelling the chart's rows", async () => {
    // `x` / `y` reading rows, so it labels the chart's
    const scene = await renderMarks({
      mark: 'text',
      chart: chartProps,
      text: { x: 'x', y: 'y', value: 'name', textAnchor: 'middle' },
    });
    await expect
      .poll(() => {
        let planes = 0;
        scene.root.traverse((o) => {
          if ((o as any).isMesh && (o as any).material?.map) planes++;
        });
        return planes;
      })
      .toBe(2);
    expect(scene.labelSets.flat()).toHaveLength(0);
    // Each at its row's place, `z` through the chart's `z` scale (the chart's `z` is unset: 0)
    const planes: Object3D[] = [];
    scene.root.traverse((o) => {
      if ((o as any).isMesh && (o as any).material?.map) planes.push(o);
    });
    const [a] = planes;
    expect(a.position.x).toBeCloseTo(chart!.xScale(2));
    // On its baseline (as the core `Text`), so its middle is within a line of its row's place
    expect(Math.abs(a.position.z - chart!.yScale(8))).toBeLessThan(12);
    expect(a.position.y).toBeLessThan(1);
  });

  it('stands a `Rect` between its sides through the scales, floated by a `z` pair', async () => {
    const scene = await renderMarks({
      mark: 'rect',
      chart: chartProps,
      rect: {
        data: [{ x0: 1, x1: 3, y0: 6, y1: 8, depth: 2 }],
        x0: 'x0',
        x1: 'x1',
        y0: 'y0',
        y1: 'y1',
        z: (d: any) => [d.depth, d.depth + 1],
      },
    });
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    const position = new Vector3();
    const size = new Vector3();
    matrix.decompose(position, new Quaternion(), size);
    expect(position.x).toBeCloseTo(chart!.xScale(1));
    expect(position.z).toBeCloseTo(chart!.yScale(8));
    expect(size.x).toBeCloseTo(chart!.xScale(3) - chart!.xScale(1));
    expect(size.z).toBeCloseTo(chart!.yScale(6) - chart!.yScale(8));
    // Floats from 2 to 3 of the `z` domain's 10
    expect(position.y).toBeCloseTo(20);
    expect(size.y).toBeCloseTo(10);
  });

  it('eases a `Rect` to where it moves with `motion`, rather than jumping', async () => {
    let scene: SceneState | undefined;
    const props = (x: number) => ({
      mark: 'rect' as const,
      chart: chartProps,
      rect: { x, y: 10, width: 20, height: 20, motion: { type: 'tween' as const, duration: 400 } },
      onScene: (s: SceneState) => (scene = s),
    });
    const { rerender } = render(Marks, props(10));
    const left = () => {
      const [mesh] = scene ? (children(scene, 'isInstancedMesh') as InstancedMesh[]) : [];
      if (!mesh) return NaN;
      const matrix = new Matrix4();
      mesh.getMatrixAt(0, matrix);
      return new Vector3().setFromMatrixPosition(matrix).x;
    };
    // Where it's first asked to be, at once
    await expect.poll(left).toBeCloseTo(10);

    await rerender(props(110));
    // On its way...
    await expect.poll(() => left() > 15 && left() < 105).toBe(true);
    // ...and there
    await expect.poll(left).toBeCloseTo(110);
  });

  it('outlines a `Rect` with a `stroke`, around its top and up its corners, and not without', async () => {
    const box = {
      data: [{ x0: 1, x1: 3, y0: 6, y1: 8, depth: 2 }],
      x0: 'x0',
      x1: 'x1',
      y0: 'y0',
      y1: 'y1',
      z: (d: any) => [d.depth, d.depth + 1],
    };
    const lines = (scene: SceneState) =>
      layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const segments = (scene: SceneState) =>
      lines(scene)?.visible === false
        ? 0
        : (lines(scene)?.geometry.attributes.instanceStart?.count ?? 0);

    const plain = await renderMarks({ mark: 'rect', chart: chartProps, rect: box });
    expect(segments(plain)).toBe(0);

    const scene = await renderMarks({
      mark: 'rect',
      chart: chartProps,
      rect: { ...box, stroke: 'black' },
    });
    // Four around the top, and one up each corner
    await expect.poll(() => segments(scene)).toBe(8);
    const ends = Array.from(
      lines(scene).geometry.attributes.instanceStart.data.array as Float32Array
    );
    // The top's first side, on its edge (2 → 3 of the `z` domain's 10 is 30px)
    expect(ends[0]).toBeCloseTo(chart!.xScale(1));
    expect(ends[1]).toBeCloseTo(30);
    expect(ends[3]).toBeCloseTo(chart!.xScale(3));
    // The box gives way to it in depth, rather than it floating off the box
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    expect((mesh.material as any).polygonOffset).toBe(true);
    expect(
      ((children(plain, 'isInstancedMesh') as InstancedMesh[])[0].material as any).polygonOffset
    ).toBe(false);
  });

  it('draws a `Link` from `x1` / `y1` up to `z2`, its end defaulting to its start', async () => {
    const scene = await renderMarks({
      mark: 'link',
      chart: chartProps,
      link: { data: rows, x1: 'x', y1: 'y', z2: 'h' },
    });
    const segments = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const ends = Array.from(segments.geometry.attributes.instanceStart.data.array as Float32Array);
    expect(ends.slice(0, 6).map((v) => Math.round(v))).toEqual([
      Math.round(chart!.xScale(2)),
      0,
      Math.round(chart!.yScale(8)),
      Math.round(chart!.xScale(2)),
      50,
      Math.round(chart!.yScale(8)),
    ]);
  });

  it("links a hierarchy's `source` and `target` nodes at their pixels", async () => {
    const scene = await renderMarks({
      mark: 'link',
      chart: chartProps,
      link: { data: [{ source: { x: 10, y: 20 }, target: { x: 30, y: 40 } }] },
    });
    const segments = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const ends = Array.from(segments.geometry.attributes.instanceStart.data.array as Float32Array);
    // From its source to its target, along the core `Link`'s bump curve (in pieces)
    expect(ends.slice(0, 3)).toEqual([10, 0, 20]);
    expect(ends.slice(-3)).toEqual([30, 0, 40]);
    expect(ends.length / 6).toBeGreaterThan(1);
  });

  it('tweens a `Link` to where its nodes move with `motion`, as the core `Link`', async () => {
    let scene: SceneState | undefined;
    const props = (targetX: number) => ({
      mark: 'link' as const,
      chart: chartProps,
      link: {
        data: [{ source: { x: 10, y: 20 }, target: { x: targetX, y: 40 } }],
        type: 'straight' as const,
        motion: { type: 'tween' as const, duration: 400 },
      },
      onScene: (s: SceneState) => (scene = s),
    });
    const { rerender } = render(Marks, props(30));
    /** Where the link ends across the plot */
    const end = () => {
      const segments = scene && (layered(scene).find((o) => (o as any).isLineSegments2) as any);
      const ends = segments?.geometry.attributes.instanceStart?.data.array as
        | Float32Array
        | undefined;
      return ends?.length ? ends[ends.length - 3] : NaN;
    };
    // Where it's first asked to be, at once
    await expect.poll(end).toBeCloseTo(30);

    await rerender(props(130));
    // On its way...
    await expect.poll(() => end() > 35 && end() < 125).toBe(true);
    // ...and there
    await expect.poll(end).toBeCloseTo(130);
  });

  it('draws a `Link` `type="straight"` as one segment', async () => {
    const scene = await renderMarks({
      mark: 'link',
      chart: chartProps,
      link: { data: [{ source: { x: 10, y: 20 }, target: { x: 30, y: 40 } }], type: 'straight' },
    });
    const segments = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const ends = Array.from(segments.geometry.attributes.instanceStart.data.array as Float32Array);
    expect(ends).toEqual([10, 0, 20, 30, 0, 40]);
  });

  it('links one link given as `data`, in its `class`’s stroke, as the core `Link` takes it', async () => {
    const style = document.createElement('style');
    style.textContent = '.test-link { stroke: rgb(255, 0, 0) }';
    document.head.append(style);
    try {
      const scene = await renderMarks({
        mark: 'link',
        chart: chartProps,
        link: {
          data: { source: { x: 10, y: 20 }, target: { x: 30, y: 40 } },
          class: 'test-link',
        },
      });
      const segments = () => layered(scene).find((o) => (o as any).isLineSegments2) as any;
      await expect
        .poll(() => segments()?.geometry.attributes.instanceStart?.count ?? 0)
        .toBeGreaterThan(0);
      const [r, g, b] = segments().geometry.attributes.instanceColorStart.array;
      expect([r, g, b]).toEqual([1, 0, 0]);
    } finally {
      style.remove();
    }
  });

  it('draws a `Circle` at `cx` / `cy` pixels, and through the scales with rows', async () => {
    const center = (scene: SceneState, i = 0) => {
      const matrix = new Matrix4();
      (children(scene, 'isInstancedMesh')[0] as InstancedMesh).getMatrixAt(i, matrix);
      const position = new Vector3();
      const size = new Vector3();
      matrix.decompose(position, new Quaternion(), size);
      return { x: position.x, y: position.z, r: size.x };
    };
    const pixels = await renderMarks({
      mark: 'circle',
      chart: chartProps,
      circle: { cx: 40, cy: 30, r: 6 },
    });
    expect(center(pixels)).toEqual({ x: 40, y: 30, r: 6 });

    const scene = await renderMarks({
      mark: 'circle',
      chart: chartProps,
      circle: { data: rows, cx: 'x', cy: 'y', r: 4 },
    });
    await expect
      .poll(() => (children(scene, 'isInstancedMesh')[0] as InstancedMesh)?.count)
      .toBe(rows.length);
    expect(center(scene).x).toBeCloseTo(chart!.xScale(rows[0].x));
    expect(center(scene).y).toBeCloseTo(chart!.yScale(rows[0].y));
  });

  it('colors a `Circle` by the `--fill-color` its `style` sets, at its `fillOpacity`', async () => {
    const scene = await renderMarks({
      mark: 'circle',
      chart: chartProps,
      circle: { cx: 40, cy: 30, r: 6, style: '--fill-color: rgb(255, 0, 0)', fillOpacity: 0.25 },
    });
    const mesh = () => children(scene, 'isInstancedMesh')[0] as InstancedMesh | undefined;
    await expect.poll(() => mesh()?.count).toBe(1);
    const color = new Color();
    mesh()!.getColorAt(0, color);
    expect(color.r).toBeCloseTo(1);
    expect(color.g).toBeCloseTo(0);
    expect((mesh()!.material as any).opacity).toBeCloseTo(0.25);
  });
});

describe('Axis', () => {
  const chartProps = {
    data: [{ x: 1, y: 1, z: 1 }],
    x: 'x',
    y: 'y',
    z: 'z',
    xDomain: [0, 10],
    yDomain: [0, 10],
    zDomain: [0, 10],
    view: perspective,
    transform: { mode: 'domain' as const },
  };
  /** The labels lying in the scene, rather than over it */
  const planes = (scene: SceneState) => {
    const found: Object3D[] = [];
    scene.root.traverse((o) => {
      if ((o as any).isMesh && (o as any).material?.map) found.push(o);
    });
    return found;
  };

  /** The axis' rule and tick marks (and not a `Grid`'s lines), as `[x, height, y]` pairs */
  const ruleSegments = (scene: SceneState) => {
    const lines = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    const start = lines?.visible ? lines.geometry.attributes.instanceStart : null;
    const positions = Array.from((start?.data.array as Float32Array) ?? []);
    return Array.from({ length: positions.length / 6 }, (_, i) =>
      positions.slice(i * 6, i * 6 + 6).map((v) => Math.round(v))
    );
  };
  const flat = { ...chartProps, view: undefined, z: undefined, transform: undefined };

  it('draws a `top` / `right` axis along the edges across from `bottom` / `left`', async () => {
    const top = await renderMarks({
      mark: 'axis',
      chart: flat,
      axis: { placement: 'top', ticks: [], rule: true },
    });
    await expect.poll(() => ruleSegments(top)).toEqual([[0, 0, 0, Math.round(chart!.width), 0, 0]]);

    const right = await renderMarks({
      mark: 'axis',
      chart: flat,
      axis: { placement: 'right', ticks: [], rule: true },
    });
    const w = Math.round(chart!.width);
    await expect
      .poll(() => ruleSegments(right))
      .toEqual([[w, 0, 0, w, 0, Math.round(chart!.height)]]);
  });

  it('draws a `grid` across the plot at its ticks, as the core `Axis`', async () => {
    const lineSets = (scene: SceneState) =>
      layered(scene).filter((o) => (o as any).isLineSegments || (o as any).isLineSegments2).length;
    const plain = await renderMarks({
      mark: 'axis',
      chart: flat,
      axis: { placement: 'left', ticks: [0, 5, 10] },
    });
    const gridded = await renderMarks({
      mark: 'axis',
      chart: flat,
      axis: { placement: 'left', ticks: [0, 5, 10], grid: true },
    });
    await expect.poll(() => lineSets(gridded)).toBeGreaterThan(lineSets(plain));
  });

  it('lays the floor’s tick labels on it, as an `isometric` chart’s', async () => {
    const scene = await renderMarks({
      mark: 'axis',
      chart: chartProps,
      axis: { placement: 'bottom', ticks: [0, 5, 10], label: 'x' },
    });
    await expect.poll(() => planes(scene).length).toBe(4);
    expect(scene.labelSets.flat()).toHaveLength(0);
    // Beside the plot box, so not clipped to it in `domain` mode
    expect(planes(scene).every((p) => p.parent!.userData.unclipped)).toBe(true);
  });

  it('faces the viewer with `tickLabelProps` / `labelProps` `viewport`', async () => {
    let scene = await renderMarks({
      mark: 'axis',
      chart: chartProps,
      axis: {
        placement: 'left',
        ticks: [0, 10],
        label: 'y',
        tickLabelProps: { viewport: true },
        labelProps: { viewport: true },
      },
    });
    await expect.poll(() => scene.labelSets.flat().map((l) => l.text)).toEqual(['0', '10', 'y']);
    expect(planes(scene)).toHaveLength(0);
  });

  it('stands the height axis’ labels on the back wall, turning with it', async () => {
    const scene = await renderMarks({
      mark: 'axis',
      chart: chartProps,
      axis: { placement: 'back', ticks: [0, 10] },
    });
    await expect.poll(() => planes(scene).length).toBe(2);
    expect(scene.labelSets.flat()).toHaveLength(0);
    // Upright on the wall where the far side across meets the near side down the plot
    const far = scene.far.x === 'min' ? 0 : chart!.width;
    for (const plane of planes(scene)) {
      expect(Math.abs(plane.position.x - far)).toBeLessThan(1);
      // Facing across the plot (towards the near side), not up
      const normal = (plane as any).geometry.attributes.normal;
      expect(Math.abs(normal.getX(0))).toBeCloseTo(1);
      expect(normal.getY(0)).toBeCloseTo(0);
    }
    const heights = planes(scene).map((p) => Math.round(p.position.y));
    expect(heights).toEqual([0, Math.round(chart!.zDepth)]);
  });
});

describe('Light', () => {
  it('shines from a place in the plot as a point light', async () => {
    const scene = await renderMarks({
      mark: 'light',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
      light: { type: 'point', x: 40, y: 60, z: 10, shadow: false },
    });
    const light = () => layered(scene).find((o: any) => o.isPointLight) as any;
    await expect.poll(() => !!light()).toBe(true);
    expect(light().position.toArray()).toEqual([40, 10, 60]);
    // Not fading with distance
    expect(light().decay).toBe(0);
  });

  it("turns off the scene's own lights", async () => {
    const scene = await renderMarks({
      mark: 'light',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
    });
    expect(scene.lights).toBe(1);
  });
});

describe('WebGL', () => {
  it('only takes a WebGL context near the screen', async () => {
    let scene: SceneState | undefined;
    const { container } = render(Marks, {
      mark: 'points',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
      offset: 5000,
      onScene: (s: SceneState) => (scene = s),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(container.querySelector('.lc-layout-webgl canvas')).toBeNull();

    container.querySelector('.lc-layout-webgl')!.scrollIntoView();
    await expect.poll(() => container.querySelector('.lc-layout-webgl canvas')).toBeTruthy();
    await expect.poll(() => scene?.root.children.length ?? 0).toBeGreaterThan(0);
  });

  it('only zooms with `scrollActivationKey` held', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        view: perspective,
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'meta' },
      },
    });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    // The transform loads lazily, remounting the layer
    scene = await withTransform();
    const canvas = document.querySelector('.lc-layout-webgl canvas')!;
    const wheel = (metaKey: boolean) =>
      canvas.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -200, metaKey, bubbles: true, cancelable: true })
      );

    const distance = () => reach(scene);
    const before = await settled(distance);

    wheel(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chart!.transform.scale).toBe(1);
    expect(distance()).toBeCloseTo(before);

    wheel(true);
    await expect.poll(() => chart!.transform.scale).toBeGreaterThan(1);
    // Dollied in by as much as the transform zoomed
    await expect.poll(() => distance() * chart!.transform.scale).toBeCloseTo(before, 0);
    expect(distance()).toBeLessThan(before);
  });
});

describe('tooltip', () => {
  const square = {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [
        [
          [10, 10],
          [10, 100],
          [100, 100],
          [100, 10],
          [10, 10],
        ],
      ],
    },
  };

  it('is off by default, leaving the pointer to other marks', async () => {
    const scene = await renderMarks({
      mark: 'geopath',
      chart: { geo: { projection: geoIdentity } },
      geopath: { geojson: square },
    });
    expect(scene.pickables.size).toBe(0);
  });

  it('picks each line of a `Spline` when set', async () => {
    const scene = await renderMarks({
      mark: 'spline',
      chart: { data: lines, x: 't', y: 'key', yScale: scaleBand(), z: 'value', g: 'key' },
      spline: { tooltip: true },
    });
    await expect.poll(() => scene.pickables.size).toBe(3);
  });

  it('makes the mark pickable when set', async () => {
    const scene = await renderMarks({
      mark: 'geopath',
      chart: { geo: { projection: geoIdentity } },
      geopath: { geojson: square, tooltip: true },
    });
    await expect.poll(() => scene.pickables.size).toBe(1);
  });
});

describe('globe', () => {
  const globeChart = {
    geo: { projection: globe, fitGeojson: { type: 'Sphere' } },
    data: [{ lon: 0, lat: 0 }],
    x: 'lon',
    y: 'lat',
  };

  it('lays longitude and latitude on a sphere standing on the floor', async () => {
    const scene = await renderMarks({ mark: 'points', chart: globeChart, points: { r: 2 } });
    const sphere = getSphere(chart!)!;
    expect(sphere).toBeTruthy();
    // 400 × 300: a radius of half the shorter side, in the middle of the floor
    expect(sphere.radius).toBeCloseTo(150);
    expect(sphere.center.map(Math.round)).toEqual([200, 150, 150]);

    // Longitude 0, latitude 0 faces the front of the plot
    const front = sphere.toScene(0, 0);
    expect(front[0]).toBeCloseTo(200);
    expect(front[1]).toBeCloseTo(150);
    expect(front[2]).toBeCloseTo(300);
    const [lon, lat] = sphere.fromScene(sphere.toScene(45, 30));
    expect(lon).toBeCloseTo(45);
    expect(lat).toBeCloseTo(30);

    // The point is on the surface there
    const [mesh] = children(scene, 'isInstancedMesh') as InstancedMesh[];
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    const position = new Vector3().setFromMatrixPosition(matrix);
    expect(position.toArray().map((v) => Math.round(v))).toEqual([200, 150, 300]);
  });

  it('zooms down towards the surface, never inside the globe', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: { ...globeChart, view: perspective, transform: { mode: 'canvas', drag: 'rotate' } },
      points: { r: 2 },
    });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    scene = await withTransform();
    const sphere = getSphere(chart!)!;
    const center = new Vector3(...sphere.center).add(scene.root.position);
    const altitude = () => scene.camera!.position.distanceTo(center) - sphere.radius;
    const start = await settled(altitude);
    expect(start).toBeGreaterThan(0);

    // Its height above the surface divided by the zoom (about the middle of the plot, as the zoom
    // buttons and the wheel over the middle zoom), however far it zooms
    for (const scale of [10, 1000]) {
      chart!.transform.setScale(scale);
      chart!.transform.setTranslate({
        x: ((1 - scale) * chart!.box.width) / 2,
        y: ((1 - scale) * chart!.box.height) / 2,
      });
      await expect.poll(altitude).toBeCloseTo(start / scale, 0);
      expect(altitude()).toBeGreaterThan(0);
    }
  });

  it('turns as LayerChart’s flat globes do, 75° a drag of its radius, zoomed out or in', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        ...globeChart,
        // Looking at the equator, where turning either way moves the middle as much
        view: perspective({ rotate: -20, tilt: 90 }),
        transform: { mode: 'canvas', drag: 'rotate' },
      },
      points: { r: 2 },
    });
    scene = await withTransform();
    const sphere = getSphere(chart!)!;
    const root = scene.root.position;
    /** The point on the globe in the middle of the view, as the camera looks now */
    const middle = () => {
      const center = new Vector3(...sphere.center).add(root);
      const p = scene.camera!.position.clone().sub(center).setLength(sphere.radius).add(center);
      return [p.x - root.x, p.z - root.z, p.y - root.y] as const;
    };
    for (const scale of [1, 20]) {
      chart!.transform.setScale(scale, { instant: true } as any);
      chart!.transform.setTranslate(
        { x: ((1 - scale) * chart!.box.width) / 2, y: ((1 - scale) * chart!.box.height) / 2 },
        { instant: true } as any
      );
      await settled(() => scene.camera!.position.length());
      const rate = chart!._viewTurnRate!;
      expect(rate).toBeGreaterThan(0);
      const [x, y, up] = middle();
      const before = scene.project(x, y, up)!;
      // A 20px drag across, then down, as the chart turns the view for one
      const { rotate, tilt } = chart!.viewRotation;
      chart!.transformState.setRotation({ x: rotate - 20 * rate, y: tilt }, {
        instant: true,
      } as any);
      // The middle of the view, a radius from the globe's axis, moves 75° per radius dragged
      const moved = (20 * 75) / MathUtils.radToDeg(1);
      await expect.poll(() => scene.project(x, y, up)!.x - before.x).toBeCloseTo(moved, 0);
      chart!.transformState.setRotation({ x: rotate, y: tilt - 20 * rate }, {
        instant: true,
      } as any);
      await expect.poll(() => scene.project(x, y, up)!.y - before.y).toBeCloseTo(moved, 0);
      chart!.transformState.setRotation({ x: rotate, y: tilt }, { instant: true } as any);
    }
  });

  it('reaches on past where map tiles stop, to each pole', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const image = canvas.toDataURL();
    // Each looked at from above it
    for (const [tilt, latitude] of [
      [20, 90],
      [160, -90],
    ]) {
      const scene = await renderMarks({
        mark: 'geotile',
        chart: { ...globeChart, view: perspective({ tilt }) },
        geotile: { url: () => image },
      });
      const sphere = getSphere(chart!)!;
      const meshes = () =>
        layered(scene)
          .flatMap((o) => o.children)
          .filter((o) => (o as any).isMesh) as any[];
      /** How near any tile comes to a point on the globe */
      const nearest = ([px, up, py]: number[]) => {
        let best = Infinity;
        for (const mesh of meshes()) {
          const p = mesh.geometry.attributes.position.array as Float32Array;
          for (let i = 0; i < p.length; i += 3)
            best = Math.min(best, Math.hypot(p[i] - px, p[i + 1] - up, p[i + 2] - py));
        }
        return best;
      };
      await expect.poll(() => nearest(sphere.toScene(0, latitude))).toBeLessThan(1e-3);
    }
  });

  it('picks tiles under the camera zoomed down close to the surface', async () => {
    let tiles: [number, number, number][] = [];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const image = canvas.toDataURL();
    await renderMarks({
      mark: 'geotile',
      chart: {
        ...globeChart,
        // Looking down between the points coarse tiles are first sampled at
        view: perspective({ rotate: -20, tilt: 60 }),
        transform: { mode: 'canvas', drag: 'rotate' },
      },
      geotile: { url: () => image, onTilesChange: (t: [number, number, number][]) => (tiles = t) },
    });
    await withTransform();
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    // Only a small cap of the globe is above the horizon this close, smaller than the coarse
    // tiles picking starts from
    const scale = 40;
    chart!.transform.setScale(scale);
    chart!.transform.setTranslate({
      x: ((1 - scale) * chart!.box.width) / 2,
      y: ((1 - scale) * chart!.box.height) / 2,
    });
    await expect.poll(() => tiles.length > 0 && tiles[0][2] > 5).toBe(true);
  });

  it('fits the camera on the sphere', async () => {
    const scene = await renderMarks({ mark: 'points', chart: globeChart, points: { r: 2 } });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    const camera = scene.camera!;
    camera.updateMatrixWorld();
    const ray = new Ray(camera.position, camera.getWorldDirection(new Vector3()));
    // The sphere's center, under the root that centers the floor
    expect(ray.distanceToPoint(new Vector3(0, 150, 0))).toBeLessThan(1);
  });
});

describe('view and transform', () => {
  it("looks from the view's angles, and straight down without one", async () => {
    const turned = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        view: perspective({ rotate: 30, tilt: 40 }),
      },
    });
    await expect.poll(() => turned.camera?.position.length() ?? 0).toBeGreaterThan(0);
    const angles = viewAngles(turned.camera!.getWorldDirection(new Vector3()).negate());
    expect(angles.rotate).toBeCloseTo(30, 0);
    expect(angles.tilt).toBeCloseTo(40, 0);
    expect((turned.camera as any).isPerspectiveCamera).toBe(true);
  });

  it('draws flat, from directly above, without a view', async () => {
    const flat = await renderMarks({
      mark: 'points',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y' },
    });
    await expect.poll(() => flat.camera?.position.length() ?? 0).toBeGreaterThan(0);
    expect((flat.camera as any).isOrthographicCamera).toBe(true);
    expect(viewAngles(flat.camera!.position).tilt).toBeLessThan(1);
  });

  it('lines up with flat layers without a view: each chart pixel where `Svg` would draw it', async () => {
    const scene = await renderMarks({
      mark: 'points',
      chart: { data: [{ x: 1, y: 1 }], x: 'x', y: 'y', padding: { left: 30, top: 10 } },
    });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    const at = scene.project(50, 20, 0)!;
    expect(at.x).toBeCloseTo(30 + 50, 0);
    expect(at.y).toBeCloseTo(10 + 20, 0);
  });

  it("moves the camera in with the chart's transform's zoom, and back on reset", async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        view: perspective,
        transform: { mode: 'canvas' },
      },
    });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    // The transform loads lazily, remounting the layer
    scene = await withTransform();
    const distance = () => reach(scene);
    const start = await settled(distance);

    chart!.transform.zoomIn();
    // Dollied in, as orbit controls zoom a perspective camera
    await expect.poll(distance).toBeLessThan(start * 0.85);

    chart!.transform.reset();
    await expect.poll(() => Math.round(distance())).toBe(Math.round(start));
  });

  it('clips to the plot box when the transform zooms the domain, as `Svg` does', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
        view: perspective,
        transform: { mode: 'domain' },
      },
    });
    scene = await withTransform();
    expect(scene.clip).toBe(true);
    expect(scene.plot).toEqual({ width: chart!.width, height: chart!.height });
    expect(scene.clipped(-5, 10)).toBe(true);
    expect(scene.clipped(10, chart!.height + 5)).toBe(true);
    expect(scene.clipped(10, 10)).toBe(false);
  });

  it("tells a `domain` transform where the floor is on screen, so it pans where it's dragged", async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
        view: orthographic({ rotate: -30, tilt: 50 }),
        transform: { mode: 'domain' },
      },
    });
    scene = await withTransform();
    await expect.poll(() => chart!._viewFloorMatrix).toBeTruthy();
    // Orthographic lays the floor flat on screen, so the matrix holds across it
    const m = chart!._viewFloorMatrix!;
    const { left, top } = chart!.padding;
    for (const [x, y] of [
      [0, 0],
      [chart!.width, 30],
      [80, chart!.height],
    ]) {
      const drawn = scene.project(x, y, 0)!;
      expect(m.a * x + m.c * y + m.e + left).toBeCloseTo(drawn.x, 1);
      expect(m.b * x + m.d * y + m.f + top).toBeCloseTo(drawn.y, 1);
    }
  });

  it('draws shifted points where the scales put them, at every step of a pan and zoom', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [
          { x: 2, y: 3 },
          { x: 8, y: 7 },
        ],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
        transform: { mode: 'domain' },
      },
    });
    scene = await withTransform();
    const mesh = () => children(scene, 'isInstancedMesh')[0] as InstancedMesh;
    await new Promise((r) => setTimeout(r, 300));
    /** Where row `i` is drawn: placed, then shifted */
    const drawn = (i: number) => {
      const matrix = new Matrix4();
      mesh().getMatrixAt(i, matrix);
      const p = new Vector3().setFromMatrixPosition(matrix);
      const k = (mesh().material as any).userData.shift;
      return [p.x * k.x + k.y, p.z * k.z + k.w];
    };
    const steps: [number, { x: number; y: number }][] = [
      [1, { x: 30, y: 0 }],
      [2, { x: -50, y: 20 }],
      [1.5, { x: 10, y: -40 }],
    ];
    for (const [scale, translate] of steps) {
      chart!.transform.setScale(scale, { instant: true });
      chart!.transform.setTranslate(translate, { instant: true });
      await new Promise((r) => setTimeout(r, 30));
      for (const [i, d] of [
        [0, { x: 2, y: 3 }],
        [1, { x: 8, y: 7 }],
      ] as const) {
        const [x, y] = drawn(i);
        expect(x).toBeCloseTo(chart!.xScale(d.x), 0);
        expect(y).toBeCloseTo(chart!.yScale(d.y), 0);
      }
    }
  });

  it('moves points on the GPU as a linear domain pans, placing them again once it rests', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: Array.from({ length: 50 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) })),
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
        transform: { mode: 'domain' },
      },
    });
    scene = await withTransform();
    const mesh = () => children(scene, 'isInstancedMesh')[0] as InstancedMesh;
    const placed = () => mesh().instanceMatrix.version;
    // Settled first
    await new Promise((r) => setTimeout(r, 300));
    const before = placed();

    // A pan step: drawn shifted, the rows where they were placed
    chart!.transform.setTranslate({ x: 40, y: 0 }, { instant: true });
    await expect.poll(() => mesh().frustumCulled).toBe(false);
    expect(placed()).toBe(before);

    // At rest, placed again where the scales now put them
    await expect.poll(placed, { timeout: 2000 }).toBeGreaterThan(before);
    const matrix = new Matrix4();
    mesh().getMatrixAt(0, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix).x).toBeCloseTo(chart!.xScale(0));
  });

  it('leaves other transforms unclipped (the camera moves instead), unless `clip` is set', async () => {
    const chartProps = {
      data: [{ x: 1, y: 1 }],
      x: 'x',
      y: 'y',
      view: perspective,
      transform: { mode: 'canvas' as const },
    };
    await renderMarks({ mark: 'points', chart: chartProps });
    expect((await withTransform()).clipped(-5, 10)).toBe(false);

    await renderMarks({ mark: 'points', chart: chartProps, scene: { clip: true } });
    expect((await withTransform()).clipped(-5, 10)).toBe(true);
  });

  it("stops the camera where the transform's `scaleExtent` stops its zoom", async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        view: perspective,
        transform: { mode: 'canvas', scaleExtent: [0.5, 2] },
      },
    });
    scene = await withTransform();
    const distance = () => reach(scene);
    const start = await settled(distance);

    for (let i = 0; i < 10; i++) chart!.transform.zoomIn();
    await expect.poll(() => chart!.transform.scale).toBe(2);
    await expect.poll(distance).toBeCloseTo(start / 2, 0);

    for (let i = 0; i < 10; i++) chart!.transform.zoomOut();
    await expect.poll(() => chart!.transform.scale).toBe(0.5);
    await expect.poll(distance).toBeCloseTo(start * 2, 0);
  });

  it('turns about where the view has been panned to', async () => {
    let scene = await renderMarks({
      mark: 'points',
      chart: {
        data: [{ x: 1, y: 1 }],
        x: 'x',
        y: 'y',
        view: perspective,
        transform: { mode: 'canvas', drag: 'rotate' },
      },
    });
    await expect.poll(() => scene.camera?.position.length() ?? 0).toBeGreaterThan(0);
    // The transform loads lazily, remounting the layer
    scene = await withTransform();
    const ray = () => {
      const camera = scene.camera!;
      camera.updateMatrixWorld();
      return new Ray(camera.position.clone(), camera.getWorldDirection(new Vector3()));
    };
    /** Where a point in the scene is on screen, from -1 to 1 across and up */
    const onScreen = (point: Vector3) => {
      scene.camera!.updateMatrixWorld();
      return point.clone().project(scene.camera!);
    };

    // A pan moves the camera and what it looks at together: what's been panned to is the plot
    // box's middle, moved as far
    const start = scene.camera!.position.clone();
    chart!.transform.setTranslate({ x: 80, y: 0 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const moved = scene.camera!.position.clone().sub(start);
    const pannedTo = new Vector3(0, chart!.zDepth / 2, 0).add(moved);
    // Looking at somewhere other than the middle of the plot
    expect(ray().distanceToPoint(new Vector3(0, 0, 0))).toBeGreaterThan(10);
    const before = onScreen(pannedTo);

    const direction = ray().direction.clone();
    chart!.transform.setRotation({ x: 0, y: 50 });
    await expect.poll(() => direction.angleTo(ray().direction)).toBeGreaterThan(0.2);
    // Turned about what's been panned to: it stays where it was on screen
    expect(onScreen(pannedTo).distanceTo(before)).toBeLessThan(0.005);
  });

  it('zooms a perspective view towards what is under the pointer, never through it', async () => {
    await renderMarks({
      mark: 'surface',
      chart: {
        xDomain: [0, 1],
        yDomain: [0, 1],
        zDomain: [0, 10],
        zRange: [0, 100],
        view: perspective,
        transform: { mode: 'canvas' },
      },
      surface: { value: (x: number, y: number) => 10 * x * y, pixelSize: 20 },
    });
    const scene = await withTransform();
    await settled(() => reach(scene));
    const camera = () => {
      scene.camera!.updateMatrixWorld();
      return scene.camera!;
    };
    // A point of the plot area off its middle, as the pointer might be, from -1 to 1 on screen
    const q = { x: chart!.box.width * 0.3, y: chart!.box.height * 0.65 };
    const ndc = new Vector2(
      ((q.x + chart!.padding.left) / scene.width) * 2 - 1,
      -((q.y + chart!.padding.top) / scene.height) * 2 + 1
    );
    const raycaster = new Raycaster();
    raycaster.setFromCamera(ndc, camera());
    const [hit] = raycaster
      .intersectObject(scene.root, true)
      .filter((h) => (h.object as any).isMesh);
    expect(hit).toBeDefined();
    const before = camera().position.distanceTo(hit.point);

    chart!.transform.scaleTo(
      4,
      { x: q.x + chart!.padding.left, y: q.y + chart!.padding.top },
      { instant: true }
    );
    // A quarter of the way as far from it, along the way to it
    await expect.poll(() => camera().position.distanceTo(hit.point)).toBeCloseTo(before / 4, 0);
    // And it's still under the pointer
    const on = hit.point.clone().project(camera());
    expect(on.x).toBeCloseTo(ndc.x, 3);
    expect(on.y).toBeCloseTo(ndc.y, 3);
  });

  it('turns zoomed in about where it last zoomed towards, however it got there', async () => {
    await renderMarks({
      mark: 'surface',
      chart: {
        xDomain: [0, 1],
        yDomain: [0, 1],
        zDomain: [0, 10],
        zRange: [0, 100],
        view: perspective({ rotate: -20, tilt: 70 }),
        transform: { mode: 'canvas', drag: 'rotate' },
      },
      surface: { value: (x: number, y: number) => 10 * x * y, pixelSize: 20 },
    });
    const scene = await withTransform();
    await settled(() => reach(scene));
    const camera = () => {
      scene.camera!.updateMatrixWorld();
      return scene.camera!;
    };
    const raycaster = new Raycaster();
    /** What's drawn at a share of the plot area across and down */
    const surface = (u: number, v: number) => {
      raycaster.setFromCamera(
        new Vector2(
          ((u * chart!.box.width + chart!.padding.left) / scene.width) * 2 - 1,
          -((v * chart!.box.height + chart!.padding.top) / scene.height) * 2 + 1
        ),
        camera()
      );
      return raycaster.intersectObject(scene.root, true).find((h) => (h.object as any).isMesh)
        ?.point;
    };
    const zoom = async (u: number, v: number) => {
      const scale = chart!.transform.scale;
      chart!.transform.scaleTo(
        6,
        {
          x: u * chart!.box.width + chart!.padding.left,
          y: v * chart!.box.height + chart!.padding.top,
        },
        { instant: true }
      );
      await expect.poll(() => chart!.transform.scale).toBeCloseTo(scale * 6);
    };
    // Zoomed in towards one place, then on towards another off to the side of it
    await zoom(0.3, 0.6);
    await zoom(0.8, 0.4);

    // Turned, it orbits what it zoomed towards last: that stays where it is on screen, as far away
    const middle = surface(0.8, 0.4)!;
    expect(middle).toBeDefined();
    const before = middle.clone().project(camera());
    const away = camera().position.distanceTo(middle);
    const direction = camera().getWorldDirection(new Vector3());
    const { x, y } = chart!.transform.rotation!;
    chart!.transform.setRotation({ x: x + 25, y: y - 10 }, { instant: true });
    await expect
      .poll(() => direction.angleTo(camera().getWorldDirection(new Vector3())))
      .toBeGreaterThan(0.1);
    await new Promise((r) => setTimeout(r, 100));
    const after = middle.clone().project(camera());
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.01);
    expect(camera().position.distanceTo(middle)).toBeCloseTo(away, 1);
  });

  it('drags the ground under the pointer, zoomed in, keeping the camera as high', async () => {
    await renderMarks({
      mark: 'surface',
      chart: {
        xDomain: [0, 1],
        yDomain: [0, 1],
        zDomain: [0, 10],
        zRange: [0, 100],
        view: perspective({ rotate: -20, tilt: 70 }),
        transform: { mode: 'canvas', drag: 'rotate' },
      },
      surface: { value: (x: number, y: number) => 10 * x * y, pixelSize: 20 },
    });
    const scene = await withTransform();
    await settled(() => reach(scene));
    const camera = () => {
      scene.camera!.updateMatrixWorld();
      return scene.camera!;
    };
    const { padding, box } = chart!;
    /** A point of the chart's container, from -1 to 1 on screen */
    const ndc = (x: number, y: number) =>
      new Vector2((x / scene.width) * 2 - 1, -(y / scene.height) * 2 + 1);
    const transform = chart!.transform;
    // Zoomed in towards somewhere near the middle
    transform.scaleTo(
      4,
      { x: padding.left + box.width * 0.45, y: padding.top + box.height * 0.55 },
      { instant: true }
    );
    await expect.poll(() => transform.scale).toBeCloseTo(4);

    // Grabbing the ground off towards the far side, as a drag does
    const start = { x: padding.left + box.width * 0.6, y: padding.top + box.height * 0.4 };
    const raycaster = new Raycaster();
    raycaster.setFromCamera(ndc(start.x, start.y), camera());
    const [hit] = raycaster
      .intersectObject(scene.root, true)
      .filter((h) => (h.object as any).isMesh);
    expect(hit).toBeDefined();
    const height = camera().position.y;
    const from = { ...transform.translate };
    transform.startPoint = start;
    transform.startTranslate = from;
    transform.dragging = true;
    const moved = { x: -40, y: 25 };
    transform.setTranslate({ x: from.x + moved.x, y: from.y + moved.y }, { instant: true });
    await expect.poll(() => transform.translate.x).toBeCloseTo(from.x + moved.x);
    transform.dragging = false;

    // What was grabbed is under the pointer where it's moved to
    const on = hit.point.clone().project(camera());
    const to = ndc(start.x + moved.x, start.y + moved.y);
    expect(on.x).toBeCloseTo(to.x, 2);
    expect(on.y).toBeCloseTo(to.y, 2);
    expect(camera().position.y).toBeCloseTo(height, 1);
  });

  it("drags a peak above the camera steadily, back to where it was, refitted as it's dragged", async () => {
    const props = $state({
      xDomain: [0, 1],
      yDomain: [0, 1],
      zDomain: [0, 10],
      zRange: [0, 150],
      view: perspective({ rotate: 0, tilt: 88 }),
      transform: { mode: 'canvas' as const },
    });
    await renderMarks({
      mark: 'surface',
      chart: props,
      surface: {
        value: (x: number, y: number) => 10 * Math.exp(-((x - 0.5) ** 2 + (y - 0.5) ** 2) * 20),
        pixelSize: 10,
      },
    });
    const scene = await withTransform();
    await settled(() => reach(scene));
    const position = () => scene.camera!.position.clone();
    const { transform } = chart!;
    // Its top, higher than the camera
    const top = new Vector3(0, 130, 0);
    const from = position();
    expect(top.y).toBeGreaterThan(from.y);
    const on = top.clone().project(scene.camera!);
    transform.startPoint = {
      x: ((on.x + 1) / 2) * scene.width,
      y: ((1 - on.y) / 2) * scene.height,
    };
    transform.startTranslate = { x: 0, y: 0 };
    transform.dragging = true;
    const dragTo = async (y: number) => {
      transform.setTranslate({ x: 0, y }, { instant: true });
      await tick();
      return position();
    };
    // Nearer as it's dragged down, by about as much each time
    const away = top.distanceTo(from);
    let last = from;
    for (let y = 5; y <= 60; y += 5) {
      const now = await dragTo(y);
      const step = last.z - now.z;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(away / 10);
      last = now;
    }
    // (As taller terrain loading does)
    props.zRange = [0, 152];
    await tick();
    expect(chart!.zDepth).toBe(152);
    const back = await dragTo(1e-6);
    transform.dragging = false;
    expect(back.distanceTo(from)).toBeLessThan(2);
  });

  it('eases a drag over the ground back on reset, without a jump at the end', async () => {
    await renderMarks({
      mark: 'surface',
      chart: {
        xDomain: [0, 1],
        yDomain: [0, 1],
        zDomain: [0, 10],
        zRange: [0, 100],
        view: perspective({ rotate: -20, tilt: 45 }),
        transform: {
          mode: 'canvas',
          drag: 'rotate',
          motion: { type: 'tween', duration: 300, easing: cubicOut },
        },
      },
      surface: { value: (x: number, y: number) => 10 * x * y, pixelSize: 20 },
    });
    const scene = await withTransform();
    await settled(() => reach(scene));
    const position = () => {
      scene.camera!.updateMatrixWorld();
      return scene.camera!.position.clone();
    };
    const fitted = position();
    const { padding, box } = chart!;
    const transform = chart!.transform;

    // Dragged over the ground (unzoomed), which moves the camera unlike a pan along its axes would
    const start = { x: padding.left + box.width * 0.5, y: padding.top + box.height * 0.5 };
    const from = { ...transform.translate };
    transform.startPoint = start;
    transform.startTranslate = from;
    transform.dragging = true;
    transform.setTranslate({ x: from.x + 60, y: from.y + 120 }, { instant: true });
    await expect.poll(() => transform.translate.y).toBeCloseTo(from.y + 120);
    transform.dragging = false;
    expect(position().distanceTo(fitted)).toBeGreaterThan(1);

    // Reset as its button does, pressed (not dragged) somewhere else first
    transform.startPoint = { x: start.x + 100, y: start.y - 50 };
    transform.startTranslate = { ...transform.translate };
    // Each frame's step back, until a few frames after it comes to rest
    const steps: number[] = [];
    transform.reset();
    await new Promise<void>((resolve) => {
      let last = position();
      let still = 0;
      const frame = () => {
        const now = position();
        steps.push(now.distanceTo(last));
        last = now;
        still = transform.translate.x === 0 && transform.translate.y === 0 ? still + 1 : 0;
        if (still > 3) resolve();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    // Easing out, it slows to a stop rather than jumping the rest of the way at the end
    const largest = Math.max(...steps);
    expect(largest).toBeGreaterThan(0);
    expect(Math.max(...steps.slice(-5))).toBeLessThan(largest / 2);
    expect(position().distanceTo(fitted)).toBeLessThan(1e-6);
  });

  it('keeps a zoom when the plot box changes', async () => {
    let scene: SceneState | undefined;
    const props = (zRange: number[]) => ({
      mark: 'points' as const,
      chart: {
        data: [{ x: 1, y: 1, z: 1 }],
        x: 'x',
        y: 'y',
        z: 'z',
        zRange,
        view: perspective,
        transform: { mode: 'canvas' as const },
      },
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const { rerender } = render(Marks, props([0, 100]));
    await expect.poll(() => scene?.camera?.position.length() ?? 0).toBeGreaterThan(0);
    await expect.poll(() => chart?.transformState).toBeTruthy();
    const fitted = await settled(() => reach(scene!));
    chart!.transform.zoomIn();
    await expect.poll(() => reach(scene!)).toBeLessThan(fitted * 0.85);
    const scale = chart!.transform.scale;

    // A taller box refits the camera, still zoomed in by as much
    await rerender(props([0, 300]));
    await expect.poll(() => reach(scene!)).not.toBeCloseTo(fitted / scale, 0);
    const zoomed = reach(scene!);
    chart!.transform.reset();
    await expect.poll(() => chart!.transform.scale).toBe(1);
    await expect.poll(() => reach(scene!)).toBeCloseTo(zoomed * scale, 0);
  });
});

describe('GeoPath motion', () => {
  it('eases to a new height rather than jumping', async () => {
    const square = (height: number) => ({
      type: 'Feature' as const,
      properties: { height },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [10, 10],
            [10, 100],
            [100, 100],
            [100, 10],
            [10, 10],
          ],
        ],
      },
    });
    let scene: SceneState | undefined;
    const { rerender } = render(Marks, {
      mark: 'geopath',
      chart: { geo: { projection: geoIdentity as any } },
      geopath: {
        geojson: square(10),
        z: 10,
        fill: 'gray',
        motion: { type: 'tween', duration: 400 },
      },
      onScene: (s: SceneState) => (scene = s),
    });
    await expect.poll(() => scene?.root.children.length ?? 0).toBeGreaterThan(0);
    const top = () => {
      const mesh = layered(scene!).find((o: any) => o.isMesh) as any;
      mesh.geometry.computeBoundingBox();
      return mesh.geometry.boundingBox?.max.y ?? 0;
    };
    await expect.poll(top).toBeCloseTo(10);

    await rerender({
      geopath: {
        geojson: square(40),
        z: 40,
        fill: 'gray',
        motion: { type: 'tween', duration: 400 },
      },
    });
    // Partway there, then all the way
    await expect.poll(top).toBeGreaterThan(11);
    expect(top()).toBeLessThan(39);
    await expect.poll(top).toBeCloseTo(40);
  });
});

describe('Circle motion', () => {
  it('eases to a new place rather than jumping, as the core `Circle`', async () => {
    let scene: SceneState | undefined;
    const props = (cx: number) => ({
      data: [{}],
      cx: () => cx,
      cy: () => 5,
      r: 4,
      motion: { type: 'tween' as const, duration: 400 },
    });
    const { rerender } = render(Marks, {
      mark: 'circle',
      chart: { xDomain: [0, 10], yDomain: [0, 10] },
      circle: props(2),
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    await expect.poll(() => scene?.root.children.length ?? 0).toBeGreaterThan(0);
    const across = () => {
      const mesh = layered(scene!).find((o: any) => o.isInstancedMesh) as InstancedMesh;
      const matrix = new Matrix4();
      mesh.getMatrixAt(0, matrix);
      return new Vector3().setFromMatrixPosition(matrix).x;
    };
    const at = (value: number) => chart!.xScale(value);
    await expect.poll(across).toBeCloseTo(at(2));

    await rerender({ circle: props(8) });
    // Partway there, then all the way
    await expect.poll(across).toBeGreaterThan(at(2) + 1);
    expect(across()).toBeLessThan(at(8) - 1);
    await expect.poll(across).toBeCloseTo(at(8));
  });
});

describe('strokes, as LayerChart’s marks take them', () => {
  /** How many line segments a mark's outlines draw */
  const segments = (scene: SceneState) => {
    const lines = layered(scene).find((o) => (o as any).isLineSegments2) as any;
    return lines && lines.visible !== false
      ? (lines.geometry.attributes.instanceStart?.count ?? 0)
      : 0;
  };
  const instanced = (scene: SceneState) => children(scene, 'isInstancedMesh') as InstancedMesh[];

  it('outlines `Bars` around each bar’s top and up its corners', async () => {
    const scene = await renderMarks({
      mark: 'bars',
      chart: {
        data: [
          { x: 2, y: 2, h: 3 },
          { x: 7, y: 6, h: 5 },
        ],
        x: 'x',
        y: 'y',
        z: 'h',
        xDomain: [0, 10],
        yDomain: [0, 10],
        zDomain: [0, 10],
        view: perspective,
      },
      bars: { stroke: 'black' },
    });
    await expect.poll(() => segments(scene)).toBe(16);
    expect((instanced(scene)[0].material as any).polygonOffset).toBe(true);
  });

  const columns = {
    data: [
      { x: 'a', y: 4 },
      { x: 'b', y: 8 },
    ],
    x: 'x',
    xScale: scaleBand().padding(0.2),
    xDomain: ['a', 'b'],
    y: 'y',
    yDomain: [0, 10],
  };

  it('draws `Bars` without a `z` as LayerChart’s 2D bars, flat on the floor', async () => {
    const scene = await renderMarks({ mark: 'bars', chart: columns, bars: { insets: { x: 2 } } });
    await expect.poll(() => instanced(scene)[0]?.count ?? 0).toBe(2);
    const matrix = new Matrix4();
    instanced(scene)[0].getMatrixAt(1, matrix);
    const position = new Vector3();
    const size = new Vector3();
    matrix.decompose(position, new Quaternion(), size);
    // Across its band (less its insets), and from the baseline up to its value
    expect(position.x).toBeCloseTo((chart!.xScale as any)('b') + 2);
    expect(size.x).toBeCloseTo((chart!.xScale as any).bandwidth() - 4);
    expect(position.z).toBeCloseTo(chart!.yScale(8));
    expect(size.z).toBeCloseTo(chart!.yScale(0) - chart!.yScale(8));
    expect(size.y).toBeLessThan(1);
  });

  it('grows `Bars` up from the baseline with `motion`, as LayerChart’s bars mount', async () => {
    const scene = await renderMarks({
      mark: 'bars',
      chart: columns,
      bars: { motion: { type: 'tween', duration: 400 } },
    });
    /** The second bar's top and length along `y` */
    const bar = () => {
      const [mesh] = instanced(scene);
      if (!mesh?.count) return null;
      const matrix = new Matrix4();
      mesh.getMatrixAt(1, matrix);
      const position = new Vector3();
      const size = new Vector3();
      matrix.decompose(position, new Quaternion(), size);
      return { top: position.z, length: size.z };
    };
    const full = chart!.yScale(0) - chart!.yScale(8);
    // On its way up from the baseline...
    await expect
      .poll(() => (bar()?.length ?? 0) > 1 && (bar()?.length ?? full) < full - 1)
      .toBe(true);
    // ...and there
    await expect.poll(() => bar()?.length).toBeCloseTo(full);
    expect(bar()?.top).toBeCloseTo(chart!.yScale(8));
  });

  it('rounds flat `Bars` with a `radius`, each a shape rather than a box', async () => {
    const scene = await renderMarks({ mark: 'bars', chart: columns, bars: { radius: 4 } });
    const shapes = () => {
      // The mesh with the most vertices: the bars' shapes, merged
      let found: any;
      scene.root.traverse((o: any) => {
        const count =
          o.isMesh && !o.isInstancedMesh ? o.geometry.getAttribute('position')?.count : 0;
        if (count > (found?.geometry.getAttribute('position').count ?? 0)) found = o;
      });
      return found;
    };
    await expect
      .poll(() => shapes()?.geometry.getAttribute('position').count ?? 0)
      .toBeGreaterThan(12);
    expect(instanced(scene).every((mesh) => mesh.count === 0)).toBe(true);
    // Its corners cut in: the second bar's top-left corner isn't in its shape
    const position = shapes().geometry.getAttribute('position');
    const left = (chart!.xScale as any)('b');
    const top = chart!.yScale(8);
    let corner = false;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getX(i) - left) < 0.01 && Math.abs(position.getZ(i) - top) < 0.01) {
        corner = true;
      }
    }
    expect(corner).toBe(false);
  });

  it('outlines `Bars` with a `strokeWidth` alone, as LayerChart’s bars', async () => {
    const plain = await renderMarks({ mark: 'bars', chart: columns });
    expect(segments(plain)).toBe(0);
    const scene = await renderMarks({ mark: 'bars', chart: columns, bars: { strokeWidth: 1 } });
    // Flat, only around each bar's top: its four sides
    await expect.poll(() => segments(scene)).toBe(8);
  });

  it('outlines `Bin` cells around their tops and up their corners', async () => {
    const scene = await renderMarks({
      mark: 'bin',
      chart: {
        data: [
          { x: 2, y: 2 },
          { x: 8, y: 7 },
        ],
        x: 'x',
        y: 'y',
        xDomain: [0, 10],
        yDomain: [0, 10],
        view: perspective,
      },
      bin: { shape: 'hexagon', size: 40, stroke: 'black' },
    });
    await expect.poll(() => instanced(scene)[0]?.count ?? 0).toBe(2);
    // A hexagon's six sides, and its six corners
    await expect.poll(() => segments(scene)).toBe(2 * 12);
  });

  it('draws `Contour` lines `strokeWidth` pixels wide, raised or flat (with a `stroke`, as core)', async () => {
    for (const contour of [
      { value: (x: number, y: number) => x + y, strokeWidth: 3, z: 2, fill: 'none' },
      // Flat, LayerChart's own (filled bands), outlined only with a `stroke`
      { value: (x: number, y: number) => x + y, strokeWidth: 3, stroke: 'black' },
    ]) {
      const scene = await renderMarks({
        mark: 'contour',
        chart: { xDomain: [0, 1], yDomain: [0, 1] },
        contour,
      });
      // Anywhere in the scene (flat, in the `Group` LayerChart's `Contour` draws in)
      const lines = () => {
        let found: any;
        scene.root.traverse((o: any) => {
          if (o.isLineSegments2 && o.visible && o.geometry.attributes.instanceStart) found ??= o;
        });
        return found;
      };
      await expect.poll(() => lines()?.material.linewidth).toBe(3);
    }
  });

  it('draws a halo around `Text` lying on the surface, behind its letters', async () => {
    const label = (stroke?: string) =>
      renderMarks({
        mark: 'text',
        chart: { view: perspective },
        text: { x: 100, y: 100, value: 'Halo', fontSize: 12, stroke, strokeWidth: 4 },
      }).then(async (scene) => {
        const plane = () => {
          let found: any;
          scene.root.traverse((o: any) => {
            if (o.isMesh && o.material?.map?.image) found = o;
          });
          return found;
        };
        await expect.poll(() => plane()).toBeTruthy();
        return plane().material.map.image as HTMLCanvasElement;
      });
    const plain = await label();
    const haloed = await label('white');
    // Room for the halo's outer half on every side: 4px wide at 4 canvas pixels a pixel, painted
    // a little wider (4.5px) as the label is painted a step larger (12px at ~13.5px) and shrunk
    expect(haloed.width - plain.width).toBe(18);
    expect(haloed.height - plain.height).toBe(18);
  });

  it('draws a halo around `viewport` labels, behind their letters', async () => {
    await renderMarks({
      mark: 'text',
      chart: { view: perspective },
      text: { x: 100, y: 100, value: 'Halo', viewport: true, stroke: 'white', strokeWidth: 2 },
    });
    const div = () =>
      [...document.querySelectorAll<HTMLElement>('.lc-webgl-label')].find(
        (el) => el.textContent?.trim() === 'Halo'
      );
    await expect.poll(() => div()).toBeTruthy();
    expect(div()!.style.getPropertyValue('-webkit-text-stroke')).toContain('2px');
    // The stroke first, under the letters (`stroke fill`, as browsers write it back: `stroke`)
    expect(div()!.style.getPropertyValue('paint-order')).toMatch(/^stroke/);
  });

  it('colors `viewport` labels by `fill` when it’s given, else leaves it to their `class`', async () => {
    await renderMarks({
      mark: 'text',
      chart: { view: perspective },
      text: { x: 100, y: 100, value: 'Filled', viewport: true, fill: 'rgb(255, 0, 0)' },
    });
    await renderMarks({
      mark: 'text',
      chart: { view: perspective },
      text: { x: 100, y: 100, value: 'Classed', viewport: true },
    });
    const div = (text: string) =>
      [...document.querySelectorAll<HTMLElement>('.lc-webgl-label')].find(
        (el) => el.textContent?.trim() === text
      );
    await expect.poll(() => div('Filled')).toBeTruthy();
    expect(div('Filled')!.style.color).toBe('rgb(255, 0, 0)');
    await expect.poll(() => div('Classed')).toBeTruthy();
    expect(div('Classed')!.style.color).toBe('');
  });

  it('rings flat `Points` across their edges, their fill inside the ring', async () => {
    const chart = {
      data: [
        { x: 2, y: 2 },
        { x: 7, y: 6 },
      ],
      x: 'x',
      y: 'y',
      xDomain: [0, 10],
      yDomain: [0, 10],
    };
    const flat = await renderMarks({
      mark: 'points',
      chart,
      points: { r: 10, stroke: 'black', strokeWidth: 4 },
    });
    await expect.poll(() => instanced(flat).length).toBe(2);
    const [fill, ring] = instanced(flat);
    await expect.poll(() => ring.count).toBe(2);
    const matrix = new Matrix4();
    const size = new Vector3();
    fill.getMatrixAt(0, matrix);
    matrix.decompose(new Vector3(), new Quaternion(), size);
    // Inside the ring's inner edge, 10 - 4 / 2
    expect(size.x).toBeCloseTo(8);
    ring.getMatrixAt(0, matrix);
    matrix.decompose(new Vector3(), new Quaternion(), size);
    expect(size.x).toBeCloseTo(10);

    // A 3D view's points are lit spheres, with no ring
    const raised = await renderMarks({
      mark: 'points',
      chart: { ...chart, view: perspective },
      points: { r: 10, stroke: 'black', strokeWidth: 4 },
    });
    await expect.poll(() => instanced(raised).length).toBe(1);
  });
});

describe('marks covering each other', () => {
  const rows = [
    { x: 'a', y: 4 },
    { x: 'b', y: 7 },
  ];
  /** How high each mark's objects stand off the floor: the rule's lines and the points' discs */
  async function heights(order: 'rule-first' | 'points-first', view?: typeof perspective) {
    let scene: SceneState | undefined;
    render(Stacked, {
      order,
      chart: { data: rows, x: 'x', y: 'y', xScale: scaleBand(), yDomain: [0, 10], view },
      onScene: (s: SceneState) => (scene = s),
    });
    const height = (is: string) => () => {
      const layer = scene?.root.children.find(
        (o) => o.userData.layer && o.children.some((c: any) => c[is])
      );
      return layer ? layer.position.y : NaN;
    };
    await expect.poll(height('isLineSegments2')).not.toBeNaN();
    await expect.poll(height('isInstancedMesh')).not.toBeNaN();
    return { rule: height('isLineSegments2')(), points: height('isInstancedMesh')() };
  }

  it('stacks in the order they’re declared when flat, as in an `Svg` or `Canvas` layer', async () => {
    const ruleFirst = await heights('rule-first');
    expect(ruleFirst.points).toBeGreaterThan(ruleFirst.rule);
    const pointsFirst = await heights('points-first');
    expect(pointsFirst.rule).toBeGreaterThan(pointsFirst.points);
  });

  it('leaves them at their own heights in a 3D view', async () => {
    const { rule, points } = await heights('rule-first', perspective);
    expect([rule, points]).toEqual([0, 0]);
  });
});
