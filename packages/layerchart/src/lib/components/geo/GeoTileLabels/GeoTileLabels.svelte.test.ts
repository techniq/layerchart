import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator } from 'd3-geo';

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

/** Where a longitude / latitude is in a tile, in its units (`0` to `4096`) */
function inTile([longitude, latitude]: [number, number], [x, y, z]: VectorTileCoords) {
  const sin = Math.sin((latitude * Math.PI) / 180);
  const wx = (longitude + 180) / 360;
  const wy = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return [Math.round((wx * 2 ** z - x) * 4096), Math.round((wy * 2 ** z - y) * 4096)];
}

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

  it("keeps a point's label reaching the chart's edge, cut off there", async () => {
    // A long name at each tile's middle, about 110 pixels apart: wider than that, some reach
    // past the chart's left and right edges
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [point(`a rather long place name ${x}/${y}`, 2048, 2048)]),
      labels: { layer: 'place', occlude: false },
    });
    // (The chart's own svg, around each label's)
    const chart = () => {
      let svg = labels()[0].ownerSVGElement!;
      while (svg.ownerSVGElement) svg = svg.ownerSVGElement;
      return svg.getBoundingClientRect();
    };
    const boxes = () => labels().map((label) => label.getBoundingClientRect());
    await expect
      .poll(() => boxes().some((b) => b.left < chart().left || b.right > chart().right))
      .toBe(true);
    // (Though none wholly past it)
    for (const b of boxes()) expect(b.right > chart().left && b.left < chart().right).toBe(true);
  });

  it("leaves out the places a tile repeats past the world's edge (the other side's)", async () => {
    // The whole world, narrower than the chart (with room past its left edge): the tiles along
    // its left edge each with a place just inside it, and one just past it, as services repeat
    // those across the antimeridian
    render(GeoTileHarness, {
      url: urlOf(),
      area: {
        type: 'MultiPoint',
        coordinates: [
          [-180, -85],
          [180, 85],
        ],
      },
      format: tiles(([x]) =>
        x === 0 ? [point('inside', 200, 2048), point('wrapped', -200, 2048)] : []
      ),
      labels: { layer: 'place', occlude: false },
    });
    await expect.poll(() => labels().map((label) => label.textContent)).toContain('inside');
    expect(labels().map((label) => label.textContent)).not.toContain('wrapped');
  });

  it('labels places either side of 180° on a map centered there, each once', async () => {
    render(GeoTileHarness, {
      url: urlOf(),
      projection: () => geoMercator().rotate([180, 0]),
      area: {
        type: 'MultiPoint',
        coordinates: [
          [170, -10],
          [-170, 10],
        ],
      },
      // Each side's tiles repeating the other's place, as services do
      format: tiles((tile) =>
        (
          [
            ['Taveuni', [179.5, -5]],
            ['Lau', [-179, 5]],
          ] as [string, [number, number]][]
        ).flatMap(([name, at]) => {
          const world = 4096 * 2 ** tile[2];
          const [x, y] = inTile(at, tile);
          return [x - world, x, x + world]
            .filter((x) => x > -256 && x < 4352 && y >= 0 && y < 4096)
            .map((x) => point(name, x, y));
        })
      ),
      labels: { layer: 'place', occlude: false },
    });
    const drawn = () => labels().map((label) => label.textContent);
    await expect.poll(() => drawn().sort()).toEqual(['Lau', 'Taveuni']);
    // The one just west of 180° left of the other
    const at = (name: string) =>
      labels()
        .find((label) => label.textContent === name)!
        .getBoundingClientRect().left;
    expect(at('Taveuni')).toBeLessThan(at('Lau'));
  });

  it("labels a place past the map's edge from the tile beside it, as its name reaches on", async () => {
    // Each tile's place near its left edge, repeated by its left neighbor (as services repeat
    // their neighbors' places near a tile's edge): long names, so the place just past the last
    // tile drawn reaches onto the chart
    const loaded = new Set<string>();
    const name = (x: number, y: number) => `${x}/${y} ${'with a long name '.repeat(4)}`;
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: (_: Uint8Array, [x, y, z]: VectorTileCoords): VectorTileData => {
        loaded.add(`${x}/${y}/${z}`);
        return {
          place: {
            name: 'place',
            extent: 4096,
            features: [point(name(x, y), 100, 2048), point(name(x + 1, y), 4096 + 100, 2048)],
          },
        };
      },
      labels: { layer: 'place', occlude: false },
    });
    const tilesOf = () =>
      labels().map((label) => label.textContent!.split(' ')[0].split('/').map(Number));
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    // (The tiles' zoom: the deepest loaded)
    const z = Math.max(...[...loaded].map((key) => Number(key.split('/')[2])));
    // A place in a tile not loaded (beside the last loaded), labeled from its neighbor
    await expect.poll(() => tilesOf().some(([x, y]) => !loaded.has(`${x}/${y}/${z}`))).toBe(true);
    // Each once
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

  it("leaves out a label overlapping a higher priority one just past the chart's edge", async () => {
    // (The chart's right edge at about 13.4°, 15 pixels a degree)
    const places = [
      { name: 'Middle', at: [0.01, 0.01] as [number, number], rank: 5 },
      { name: 'B', at: [14.5, 0] as [number, number], rank: 1 },
      { name: 'A long name reaching onto the chart', at: [13, 0] as [number, number], rank: 9 },
    ];
    const format = tiles((tile) =>
      places.flatMap(({ name, at, rank }) => {
        const [px, py] = inTile(at, tile);
        return px < 0 || px >= 4096 || py < 0 || py >= 4096 ? [] : [point(name, px, py, { rank })];
      })
    );
    const texts = () =>
      labels()
        .map((label) => label.textContent)
        .sort();
    const screen = render(GeoTileHarness, {
      url: urlOf(),
      format,
      labels: { layer: 'place', occlude: false, width: 300 },
    });
    // (On the chart, where nothing's left out)
    await expect.poll(texts).toEqual(['A long name reaching onto the chart', 'Middle']);

    // Not drawn, as the one it overlaps (wholly past the edge) isn't, but kept from it, so which
    // is left out doesn't change as the map moves that onto the chart
    await screen.rerender({ url: urlOf(), format, labels: { layer: 'place', width: 300 } });
    await expect.poll(texts).toEqual(['Middle']);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(texts()).toEqual(['Middle']);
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

  it("draws each point's icon at it, its text on the side `placement` names", async () => {
    const icon = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
    render(GeoTileHarness, {
      url: urlOf(),
      zoomDelta,
      format: tiles(([x, y]) => [
        point(`${x}/${y}`, 2048, 2048),
        // Of only an icon
        point('', 2048, 1024, { kind: 'stop' }),
      ]),
      labels: {
        layer: 'place',
        placement: 'right',
        dx: 2,
        icon: (f) => ({ href: icon, width: f.properties.kind ? 8 : 12, height: 12 }),
      },
    });
    const images = () => [...document.querySelectorAll('image.lc-image')] as SVGImageElement[];
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    await expect
      .poll(() => images().some((image) => image.getAttribute('width') === '8'))
      .toBe(true);
    // Not a text for those of only an icon
    for (const label of labels()) expect(label.textContent).toMatch(/^\d+\/\d+$/);
    // Each text `dx` right of its icon's middle, though that's within it (the nearest on its row: each tile has one)
    for (const label of labels()) {
      const text = label.getBoundingClientRect();
      const gaps = images()
        .map((image) => image.getBoundingClientRect())
        .filter((box) => Math.abs(box.y + box.height / 2 - (text.y + text.height / 2)) < 2)
        .map((box) => text.left - (box.x + box.width / 2));
      const gap = gaps.reduce((a, b) => (Math.abs(b - 2) < Math.abs(a - 2) ? b : a), Infinity);
      expect(gap).toBeCloseTo(2, 0);
    }
  });

  it("wraps a point's name onto lines within `width`, in its `style`", async () => {
    render(GeoTileHarness, {
      url: urlOf(),
      format: tiles(() => [point('Samuel Merritt University Bookstore', 1000, 1000)]),
      labels: { layer: 'place', width: 150, style: 'font-style: italic; font-weight: 700' },
    });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    const [label] = labels();
    const lines = [...label.querySelectorAll('tspan')].map((line) => line.textContent?.trim());
    expect(lines).toEqual(['Samuel Merritt', 'University Bookstore']);
    expect(getComputedStyle(label)).toMatchObject({ fontStyle: 'italic', fontWeight: '700' });
  });

  it('puts text on the next side of a `placement` list where the first overlaps', async () => {
    // Beside each other: the second's text has no room to its right, but does to its left
    render(GeoTileHarness, {
      url: urlOf(),
      format: tiles(() => [
        point('First', 1200, 1000, { rank: 1 }),
        point('Second', 1100, 1000, { rank: 2 }),
      ]),
      labels: { layer: 'place', placement: ['right', 'left'] },
    });
    const named = (name: string) => labels().filter((l) => l.textContent?.trim() === name);
    await expect.poll(() => named('Second').length).toBeGreaterThan(0);
    expect(named('Second').length).toBe(named('First').length);
    const box = (name: string) => named(name)[0].getBoundingClientRect();
    expect(box('Second').right).toBeLessThan(box('First').left);
  });

  it('keeps an icon where only its text overlaps, if its text is `optional`', async () => {
    const icon = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
    const props = {
      layer: 'place',
      placement: 'right' as const,
      dx: 6,
      icon: () => ({ href: icon, width: 10, height: 10 }),
    };
    const format = tiles(() => [
      point('First', 1300, 1000, { rank: 1 }),
      point('Second', 1000, 1000, { rank: 2 }),
    ]);
    const images = () => document.querySelectorAll('image.lc-image').length;
    const screen = render(GeoTileHarness, { url: urlOf(), format, labels: props });
    await expect.poll(() => labels().length).toBeGreaterThan(0);
    // (Its icon drawn once it starts to fade in)
    await expect.poll(() => images() - labels().length).toBe(0);
    await screen.rerender({
      url: urlOf(),
      format,
      labels: { ...props, occlude: { text: { optional: true } } },
    });
    await expect.poll(() => images()).toBeGreaterThan(labels().length);
    for (const label of labels()) expect(label.textContent?.trim()).toBe('First');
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
      // Left to right, and (some of it) within the chart, the rest cut off at its edge
      expect(end.x).toBeGreaterThan(start.x);
      expect(end.x).toBeGreaterThanOrEqual(0);
      expect(start.x).toBeLessThanOrEqual(400);
    }
  });

  it("labels a long line's name only so often along it", async () => {
    // One road across every tile, by the same name (on tiles their own size, as each tile's
    // labels are spaced), a quarter of the way down them (the chart's middle is at their corners)
    render(GeoTileHarness, {
      url: urlOf(),
      format: tiles(() => [line('Long Road', [-300, 1024, 4096 + 300, 1024])]),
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
