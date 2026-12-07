import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import GeoTileHarness from '$lib/tests/GeoTileHarness.svelte';
import type { VectorTileCoords, VectorTileData, VectorTileFeature } from '$lib/utils/vectorTile.js';

/** Distinct URLs per test, so none starts out with another's tiles cached */
let test = 0;
const urlOf = () => {
  const run = ++test;
  // A byte at a data URL, so nothing is fetched (its points come from `format`)
  return (x: number, y: number, z: number) =>
    `data:application/octet-stream;base64,AA==#labels-${run}-${z}/${x}/${y}`;
};

const point = (
  name: string,
  x: number,
  y: number,
  properties: Record<string, unknown> = {}
): VectorTileFeature => ({
  layer: 'place',
  type: 'Point',
  properties: { name, ...properties },
  geometry: [[x, y]],
});

const line = (name: string, coords: number[], properties: Record<string, unknown> = {}) =>
  ({
    layer: 'place',
    type: 'LineString',
    properties: { name, ...properties },
    geometry: [coords],
  }) as VectorTileFeature;

/** Each tile's `place` layer, from its features */
const tiles =
  (features: (tile: VectorTileCoords) => VectorTileFeature[]) =>
  (_: Uint8Array, tile: VectorTileCoords): VectorTileData => ({
    place: { name: 'place', extent: 4096, features: features(tile) },
  });

/** Tiles about 110 pixels across, so several tiles' points land on the 400 × 300 chart */
const zoomDelta = 2;

const labels = () =>
  [...document.querySelectorAll('text.lc-geo-tile-labels-text')] as SVGTextElement[];

describe('GeoTileLabels', () => {
  it("labels each tile's points with their names, on screen", async () => {
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [point(`${x}/${y}`, 2048, 2048)]),
      labels: { layer: 'place' },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    for (const label of labels()) expect(label.textContent).toMatch(/^\d+\/\d+$/);
    const names = labels().map((label) => label.textContent);
    expect(new Set(names).size).toBe(names.length);
  });

  it('labels a point once, though the tiles beside it repeat it past their edge', async () => {
    // Each tile has the point at its own top-left corner, and its right neighbor's (as tiles
    // carry their neighbors' features near their edges)
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [
        point(`corner ${x},${y}`, 100, 100),
        point(`corner ${x + 1},${y}`, 4096 + 100, 100),
      ]),
      labels: { layer: 'place' },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(1);
    const names = labels().map((label) => label.textContent);
    expect(new Set(names).size).toBe(names.length);
  });

  it('leaves out a label overlapping one with a higher priority (a lower `rank`)', async () => {
    const format = tiles(([x, y]) => [
      point(`small ${x}/${y}`, 2060, 2048, { rank: 9 }),
      point(`big ${x}/${y}`, 2048, 2048, { rank: 1 }),
    ]);
    const screen = render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format,
      labels: { layer: 'place' },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    for (const label of labels()) expect(label.textContent).toMatch(/^big /);

    // Without `occlude`, both
    await screen.rerender({
      url: urlOf(),
      zoomDelta,
      format,
      labels: { layer: 'place', occlude: false },
    });
    await expect
      .poll(() => labels().some((label) => /^small /.test(label.textContent!)))
      .toBe(true);
  });

  it('labels with `value`, those `filter` keeps', async () => {
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [
        point('city', 1024, 2048, { class: 'city', ele: x }),
        point('town', 3072, 2048, { class: 'town', ele: y }),
      ]),
      labels: {
        layer: 'place',
        filter: (f) => f.properties.class === 'city',
        value: (f) => `${f.properties.name} (${f.properties.ele})`,
      },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    for (const label of labels()) expect(label.textContent).toMatch(/^city \(\d+\)$/);
  });

  it("lays a line's name along it, left to right, once per tile's part of it", async () => {
    // Across each tile's middle (and past its edges, into its neighbors'), running right to left
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [line(`${x}/${y}`, [4096 + 300, 2048, 2048, 2100, -300, 2048])]),
      labels: { layer: 'place' },
    });
    const paths = () => [...document.querySelectorAll('.lc-text-svg path')] as SVGPathElement[];
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    const names = labels().map((label) => label.textContent?.trim());
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^\d+\/\d+$/);
    expect(paths().length).toBe(labels().length);
    for (const path of paths()) {
      const length = path.getTotalLength();
      const start = path.getPointAtLength(0);
      const end = path.getPointAtLength(length);
      // Left to right, and within the chart
      expect(end.x).toBeGreaterThan(start.x);
      for (const p of [start, end]) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(400);
      }
    }
  });

  it("labels a long line's name only so often along it", async () => {
    // One road across every tile, by the same name
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(() => [line('Long Road', [-300, 2048, 4096 + 300, 2048])]),
      labels: { layer: 'place' },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    const middles = labels().map((label) => {
      const box = label.getBBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    // Those along the same row far enough apart
    for (const a of middles)
      for (const b of middles)
        if (a !== b && Math.abs(a.y - b.y) < 1) expect(Math.abs(a.x - b.x)).toBeGreaterThan(200);
  });

  it('lays a line label along its path on Canvas, as on Svg', async () => {
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      layer: 'canvas',
      format: tiles(([x, y]) => [line(`${x}/${y}`, [-300, 2048, 4096 + 300, 2048])]),
      labels: { layer: 'place', fill: 'rgb(255, 0, 0)', stroke: 'none' },
    });
    // Red letters drawn onto the canvas
    const red = () => {
      const canvas = document.querySelector('canvas')!;
      const context = canvas.getContext('2d')!;
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60 && data[i + 3] > 200) count++;
      return count;
    };
    await expect.poll(red, { timeout: 5000 }).toBeGreaterThan(20);
  });

  it("keeps one GeoTileLabels' labels from overlapping another's, the later placed first", async () => {
    // A town under a city at the middle of each tile, labeled by two `GeoTileLabels`
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [
        point(`town ${x}/${y}`, 2048, 2048, { class: 'town' }),
        point(`city ${x}/${y}`, 2060, 2048, { class: 'city' }),
      ]),
      labels: [
        { layer: 'place', filter: (f) => f.properties.class === 'city' },
        { layer: 'place', filter: (f) => f.properties.class === 'town' },
      ],
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    for (const label of labels()) expect(label.textContent).toMatch(/^town /);
  });
});
