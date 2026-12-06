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
});
