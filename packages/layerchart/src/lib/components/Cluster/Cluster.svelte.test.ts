import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator } from 'd3-geo';
import { scaleLog } from 'd3-scale';

import type { ChartState } from '$lib/states/chart.svelte.js';
import ClusterHarness from './__fixtures__/ClusterHarness.svelte';
import { ClusterZooms, type ClusterItem } from './Cluster.shared.svelte.js';

const place = ([x, y]: number[], i: number) => ({ x, y, data: i });

describe('ClusterZooms', () => {
  /** Seeded, so the points are the same each run */
  function random(count: number) {
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: count }, (_, i) => place([next() * 1000, next() * 1000], i));
  }
  const options = {
    maxZoom: 8,
    minPoints: 2,
    radiusAt: (zoom: number): [number, number] => [50 / 2 ** zoom, 50 / 2 ** zoom],
  };

  it('merges points within the radius about the middle of them, leaving the rest', () => {
    const zooms = new ClusterZooms([place([0, 0], 0), place([30, 0], 1), place([200, 0], 2)], {
      ...options,
      maxZoom: 0,
    });
    expect(zooms.at(0).map(({ x, y, count }) => [x, y, count])).toEqual([
      [15, 0, 2],
      [200, 0, 1],
    ]);
  });

  it('takes `minPoints` to merge them', () => {
    const points = [place([0, 0], 0), place([30, 0], 1), place([200, 0], 2)];
    const counts = (minPoints: number) =>
      new ClusterZooms(points, { ...options, maxZoom: 0, minPoints }).at(0).map((c) => c.count);
    expect(counts(2)).toEqual([2, 1]);
    expect(counts(3)).toEqual([1, 1, 1]);
  });

  it('only splits clusters as it zooms in, each point in one of them', () => {
    const zooms = new ClusterZooms(random(500), options);
    const rows = (node: any): number[] => (node.parts ? node.parts.flatMap(rows) : node.data);
    let outer: Set<number>[] = [new Set(random(500).map((p) => p.data))];
    let count = 0;
    for (let zoom = 0; zoom <= 9; zoom++) {
      const inner = zooms.at(zoom).map((node) => new Set(rows(node)));
      expect(inner.reduce((sum, s) => sum + s.size, 0)).toBe(500);
      for (const set of inner) {
        const holders = outer.filter((o) => [...set].some((row) => o.has(row)));
        expect(holders).toHaveLength(1);
      }
      expect(inner.length).toBeGreaterThanOrEqual(count);
      count = inner.length;
      outer = inner;
    }
    // Past the deepest, each on its own
    expect(count).toBe(500);
  });

  it('is the same between whole zooms', () => {
    const zooms = new ClusterZooms(random(200), options);
    expect(zooms.at(2.9)).toBe(zooms.at(2));
    expect(zooms.at(3)).not.toBe(zooms.at(2));
  });

  it('has clusters part way out of the one they split from, between two', () => {
    const zooms = new ClusterZooms([place([0, 0], 0), place([30, 0], 1), place([200, 0], 2)], {
      ...options,
      maxZoom: 0,
    });
    const at = (zoom: number) => zooms.between(zoom).map(({ x, node }) => [x, node.count]);
    expect(at(0)).toEqual([
      [15, 2],
      [200, 1],
    ]);
    expect(at(0.5)).toEqual([
      [7.5, 1],
      [22.5, 1],
      [200, 1],
    ]);
    expect(at(1)).toEqual([
      [0, 1],
      [30, 1],
      [200, 1],
    ]);
  });
});

describe('Cluster', () => {
  function show(chart: Record<string, any>, cluster: Record<string, any> = {}) {
    let latest: ClusterItem[] = [];
    let expand!: (cluster: ClusterItem) => void;
    let context!: ChartState<any>;
    render(ClusterHarness, {
      chart,
      cluster,
      onclusters: (c: ClusterItem[], e: typeof expand, ctx: ChartState<any>) => {
        [latest, expand, context] = [c, e, ctx];
      },
    });
    return {
      clusters: () => latest,
      counts: () => latest.map((c) => c.count).sort((a, b) => b - a),
      expand: (cluster: ClusterItem) => expand(cluster),
      context: () => context,
      /** Once the transform's there to pan and zoom */
      ready: () => expect.poll(() => context?.transformState?.mode).toBeTruthy(),
    };
  }

  // 4 pixels a unit across, 3 down: two near, one apart
  const scatter = {
    data: [
      { x: 10, y: 50 },
      { x: 15, y: 50 },
      { x: 80, y: 50 },
    ],
    x: 'x',
    y: 'y',
    xDomain: [0, 100],
    yDomain: [0, 100],
  };
  const zoomable = { ...scatter, transform: { mode: 'domain', scrollMode: 'scale' } };

  it("merges a scatter's near points, where they are, with their rows", async () => {
    const { clusters } = show(scatter);
    await expect.poll(() => clusters().length).toBe(2);
    const [near, apart] = clusters();
    expect([near.x, near.y, near.count]).toEqual([50, 150, 2]);
    expect(near.data).toEqual(scatter.data.slice(0, 2));
    expect([apart.x, apart.y, apart.count]).toEqual([320, 150, 1]);
  });

  it('splits them zoomed in, and leaves them be panned', async () => {
    const { clusters, counts, context, ready } = show(zoomable);
    await ready();
    expect(counts()).toEqual([2, 1]);
    const { key, x } = clusters()[0];

    context().transform.setTranslate({ x: 37, y: -20 });
    await expect.poll(() => clusters()[0].x).toBeCloseTo(x + 37);
    // (A domain pans up from its bottom)
    expect(clusters()[0].y).toBeCloseTo(170);
    expect(clusters()[0].key).toBe(key);
    context().transform.setTranslate({ x: 0, y: 0 });

    // Not yet twice the size, though they're over 20 pixels farther apart
    context().transform.setScale(1.9);
    await expect.poll(() => clusters()[0].x).toBeCloseTo(50 * 1.9);
    expect(clusters()[0].count).toBe(2);
    context().transform.setTranslate({ x: 0, y: -450 });
    context().transform.setScale(4);
    await expect.poll(() => counts()).toEqual([1, 1]);
    expect(clusters().map((c) => [c.x, c.y])).toEqual([
      [160, 150],
      [240, 150],
    ]);
  });

  it('leaves out those far out of view, zoomed in', async () => {
    const { clusters, context, ready } = show(zoomable);
    await ready();
    context().transform.setTranslate({ x: 0, y: -450 });
    context().transform.setScale(4);
    await expect.poll(() => clusters().length).toBe(2);
    // (320 × 4, well past the plot)
    expect(clusters().every((c) => c.x < 450)).toBe(true);
  });

  it('merges only by how near they are along the axis zoomed', async () => {
    const data = [
      { x: 50, y: 40 },
      { x: 50, y: 50 },
    ];
    const { counts, context, ready } = show({
      ...zoomable,
      data,
      transform: { mode: 'domain', axis: 'x' },
    });
    await ready();
    expect(counts()).toEqual([2]);
    // However far in, they're still 30 pixels apart down it
    context().transform.setTranslate({ x: -200 * 7, y: 0 });
    context().transform.setScale(8);
    await expect.poll(() => context().transform.scale).toBe(8);
    expect(counts()).toEqual([2]);
  });

  it('places them through a log scale', async () => {
    const { clusters } = show({
      ...scatter,
      data: [
        { x: 1, y: 50 },
        { x: 100, y: 50 },
      ],
      xScale: scaleLog(),
      xDomain: [1, 10000],
    });
    await expect.poll(() => clusters().length).toBe(2);
    expect(clusters().map((c) => Math.round(c.x))).toEqual([0, 200]);
  });

  it('expands a cluster: zoomed in on it until it splits', async () => {
    // Above the middle, and level with one another
    const data = scatter.data.map((d) => ({ ...d, y: 70 }));
    const { clusters, counts, context, expand, ready } = show({ ...zoomable, data });
    await ready();
    expand(clusters()[0]);
    await expect.poll(() => counts()).toEqual([1, 1]);
    // No farther than it takes (20 pixels apart, to over 50), about the middle of them
    expect(context().transform.scale).toBeCloseTo(4);
    const [a, b] = clusters();
    expect((a.x + b.x) / 2).toBeCloseTo(200);
    expect(a.y).toBeCloseTo(150);

    // From there too
    context().transform.reset();
    await expect.poll(() => counts()).toEqual([2, 1]);
    context().transform.setScale(1.5);
    context().transform.setTranslate({ x: 40, y: 10 });
    await expect.poll(() => clusters()[0].x).toBeCloseTo(50 * 1.5 + 40);
    expand(clusters()[0]);
    await expect.poll(() => counts()).toEqual([1, 1]);
    expect((clusters()[0].x + clusters()[1].x) / 2).toBeCloseTo(200);
    expect(clusters()[0].y).toBeCloseTo(150);
  });

  it('expands one on a log scale, and one whose y runs down', async () => {
    const data = [
      { x: 100, y: 70 },
      { x: 130, y: 70 },
      { x: 9000, y: 10 },
    ];
    const { clusters, counts, expand, ready } = show({
      ...zoomable,
      data,
      xScale: scaleLog(),
      xDomain: [1, 10000],
      yDomain: [100, 0],
    });
    await ready();
    expect(counts()).toEqual([2, 1]);
    const before = clusters()[0];
    expect(before.y).toBeCloseTo(210);
    expand(before);
    await expect.poll(() => counts().every((count) => count === 1)).toBe(true);
    expect(clusters()[0].y).toBeCloseTo(150);
  });

  it('eases them out of the one they split from, and back, keeping to the chart', async () => {
    const { clusters, counts, context, ready } = show(zoomable, {
      motion: { type: 'tween', duration: 300 },
    });
    await ready();
    /** How far apart the first two are, and the middle of them, each frame until there are `count` */
    async function follow(count: number, act: () => void) {
      const frames: { gap: number; middle: number }[] = [];
      act();
      const start = performance.now();
      while (performance.now() - start < 2000) {
        await new Promise(requestAnimationFrame);
        const [a, b] = clusters();
        if (a.count === 1) frames.push({ gap: b.x - a.x, middle: (a.x + b.x) / 2 });
        if (performance.now() - start > 400 && counts().length === count) break;
      }
      return frames;
    }

    // The first two of it (the third is out of view)
    const out = await follow(2, () => {
      context().transform.setTranslate({ x: 0, y: -450 });
      context().transform.setScale(4);
    });
    // 80 pixels apart in the end, from none, always about where the one was
    expect(out[0].gap).toBeLessThan(40);
    expect(out.some(({ gap }) => gap > 5 && gap < 75)).toBe(true);
    expect(out.at(-1)!.gap).toBeCloseTo(80);
    for (const [i, { gap, middle }] of out.entries()) {
      expect(middle).toBeCloseTo(200);
      if (i) expect(gap).toBeGreaterThanOrEqual(out[i - 1].gap - 1e-6);
    }

    // Panned part way, they go along with it at once
    const back = await follow(1, () => {
      context().transform.setScale(2);
      context().transform.setTranslate({ x: 25, y: -150 });
    });
    expect(back.length).toBeGreaterThan(2);
    for (const { gap, middle } of back) {
      expect(middle).toBeCloseTo(125);
      expect(gap).toBeLessThanOrEqual(40 + 1e-6);
    }
    expect(counts()).toEqual([2]);
  });

  it('has the largest last while easing, so drawn over what it splits from', async () => {
    const { clusters, ready } = show(zoomable, { motion: 'tween' });
    await ready();
    expect(clusters().map((c) => c.count)).toEqual([1, 2]);
  });

  it("doesn't zoom in on points all in one place, or one on its own", async () => {
    const same = { x: 50, y: 50 };
    const { clusters, context, expand, ready } = show({
      ...zoomable,
      data: [same, { ...same }, { x: 90, y: 90 }],
    });
    await ready();
    expect(clusters().map((c) => c.count)).toEqual([2, 1]);
    for (const cluster of clusters()) expand(cluster);
    expect(context().transform.scale).toBe(1);
  });

  describe('on a map', () => {
    const map = {
      // Two in San Francisco Bay, and one in New York
      data: [
        { long: -122.42, lat: 37.77 },
        { long: -122.27, lat: 37.8 },
        { long: -74, lat: 40.7 },
      ],
      x: 'long',
      y: 'lat',
      geo: {
        projection: geoMercator,
        fitGeojson: {
          type: 'MultiPoint',
          coordinates: [
            [-125, 25],
            [-67, 49],
          ],
        },
      },
      transform: { mode: 'projection', scrollMode: 'scale' },
    };

    it('merges those near one another, where the projection has them, panned too', async () => {
      const { clusters, context, ready } = show(map);
      await ready();
      await expect.poll(() => clusters().map((c) => c.count)).toEqual([2, 1]);
      const at = () => {
        const { projection } = context().geo;
        const [a, b] = map.data.map(({ long, lat }) => projection!([long, lat])!);
        return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      };
      expect(clusters()[0].x).toBeCloseTo(at()[0]);
      expect(clusters()[0].y).toBeCloseTo(at()[1]);
      const { key, x } = clusters()[0];
      const { translate } = context().transform;
      context().transform.setTranslate({ x: translate.x + 60, y: translate.y });
      await expect.poll(() => clusters()[0].x).toBeCloseTo(x + 60);
      expect(clusters()[0].x).toBeCloseTo(at()[0]);
      expect(clusters()[0].key).toBe(key);
    });

    it('expands one until it splits', async () => {
      const { clusters, context, expand, ready } = show(map);
      await ready();
      await expect.poll(() => clusters().map((c) => c.count)).toEqual([2, 1]);
      expand(clusters()[0]);
      await expect.poll(() => clusters().map((c) => c.count)).toEqual([1, 1]);
      const [a, b] = clusters();
      expect((a.x + b.x) / 2).toBeCloseTo(200);
      expect((a.y + b.y) / 2).toBeCloseTo(150);
      const zoom = Math.log2((context().geo.projection!.scale() * 2 * Math.PI) / 512);
      expect(zoom).toBeCloseTo(Math.round(zoom));
    });

    it('merges none past `maxZoom`', async () => {
      const { clusters } = show(map, { maxZoom: 1 });
      await expect.poll(() => clusters().map((c) => c.count)).toEqual([1, 1, 1]);
    });

    it('leaves out those a projection has no place for', async () => {
      const { clusters } = show({
        ...map,
        data: [...map.data, { long: null, lat: undefined }, { long: NaN, lat: 0 }],
      });
      await expect.poll(() => clusters().length).toBeGreaterThan(0);
      expect(clusters().reduce((sum, c) => sum + c.count, 0)).toBeLessThanOrEqual(4);
    });
  });
});
