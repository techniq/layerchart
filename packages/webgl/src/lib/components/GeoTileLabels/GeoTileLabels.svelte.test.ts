import { describe, expect, it } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { geoMercator } from 'd3-geo';
import type { ComponentProps } from 'svelte';
import type { VectorTileCoords, VectorTileFeature } from 'layerchart/utils/vectorTile';
import type { SceneState } from '../../contexts/scene.svelte.js';
import { globe } from '../../utils/globe.js';
import { perspective } from '../../index.js';
import GeoTileLabels from '../__fixtures__/GeoTileLabels.svelte';
import GeoTileGround from '../__fixtures__/GeoTileGround.svelte';
import type { GeoTileLayers } from '../GeoTile/GeoTileLayers.js';

let test = 0;

/** Where a longitude / latitude is in a tile, in its units (`0` to `4096`) */
function inTile([longitude, latitude]: [number, number], [x, y, z]: VectorTileCoords) {
  const sin = Math.sin((latitude * Math.PI) / 180);
  const wx = (longitude + 180) / 360;
  const wy = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return [Math.round((wx * 2 ** z - x) * 4096), Math.round((wy * 2 ** z - y) * 4096)];
}

type Place = { name: string; at: [number, number]; rank?: number; to?: [number, number] };

/**
 * Tiles each with the places in or near them (as services repeat those near a tile's edge in its
 * neighbors' buffers)
 */
function tilesOf(places: Place[]) {
  return (_: Uint8Array, tile: VectorTileCoords) => {
    const features: VectorTileFeature[] = [];
    for (const { name, at, rank, to } of places) {
      const [px, py] = inTile(at, tile);
      const properties = { name, ...(rank == null ? {} : { rank }) };
      // A line from `at` to `to` (in every tile, clipped to its own square when labeled)
      if (to) {
        features.push({
          layer: 'place',
          type: 'LineString',
          properties,
          geometry: [[px, py, ...inTile(to, tile)]],
        });
        continue;
      }
      if (px < -256 || px > 4096 + 256 || py < -256 || py > 4096 + 256) continue;
      features.push({ layer: 'place', type: 'Point', properties, geometry: [[px, py]] });
    }
    return { place: { name: 'place', extent: 4096, features } };
  };
}

async function renderLabels(
  props: Omit<ComponentProps<typeof GeoTileLabels>, 'onScene' | 'geotile'> & {
    places: Place[];
  }
) {
  test++;
  let scene: SceneState | undefined;
  const { places, ...rest } = props;
  render(GeoTileLabels, {
    ...rest,
    geotile: {
      url: (x: number, y: number, z: number) =>
        `data:application/octet-stream;base64,AA==#labels-${test}-${z}/${x}/${y}`,
      format: tilesOf(places),
    },
    onScene: (s: SceneState) => (scene = s),
  });
  await expect.poll(() => scene).toBeTruthy();
  return () => scene!.labelSets.flat().map((label) => label.text);
}

const area = {
  type: 'MultiPoint' as const,
  coordinates: [
    [-10, -10],
    [10, 10],
  ],
};

describe('GeoTileLabels', () => {
  it('labels the tiles’ points over the scene, each once', async () => {
    // Near tiles' edges (so in their neighbors' buffers too), and off the map
    const texts = await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places: [
        { name: 'Middle', at: [0.01, 0.01] },
        { name: 'West', at: [-6, 3] },
        { name: 'Away', at: [100, 40] },
      ],
    });
    await expect.poll(() => texts().sort(), { timeout: 5000 }).toEqual(['Middle', 'West']);
  });

  it("colors the text and its halo by its `class`, as the core layers' CSS does", async () => {
    const sheet = document.createElement('style');
    sheet.textContent = '.test-park { fill: rgb(0, 128, 0); stroke: rgb(255, 255, 0); }';
    document.head.append(sheet);
    try {
      await renderLabels({
        chart: { geo: { projection: geoMercator, fitGeojson: area } },
        places: [{ name: 'Middle', at: [0.01, 0.01] }],
        labels: { class: 'test-park', fill: 'red' },
      });
      const label = () => document.querySelector<HTMLElement>('.lc-webgl-label.test-park');
      await expect
        .poll(() => label() && getComputedStyle(label()!).color, { timeout: 5000 })
        .toBe('rgb(0, 128, 0)');
      expect(getComputedStyle(label()!).webkitTextStrokeColor).toBe('rgb(255, 255, 0)');
    } finally {
      sheet.remove();
    }
  });

  it("draws each point's icon at it, its text on the side `placement` names", async () => {
    const href = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
    await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places: [{ name: 'Middle', at: [0.01, 0.01] }],
      labels: { placement: 'right', icon: () => ({ href, width: 12, height: 12 }) },
    });
    const icon = () => document.querySelector('.lc-webgl-label img');
    const text = () =>
      [...document.querySelectorAll('.lc-webgl-label')].find(
        (l) => l.textContent?.trim() === 'Middle'
      );
    await expect.poll(() => !!icon() && !!text(), { timeout: 5000 }).toBe(true);
    const box = icon()!.getBoundingClientRect();
    const label = text()!.getBoundingClientRect();
    expect(box.width).toBe(12);
    // Its text clear of its icon, level with it, its lines aligned on that side
    expect(label.left - box.right).toBeCloseTo(4, 0);
    expect(getComputedStyle(text()!).textAlign).toBe('left');
    expect(label.y + label.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
  });

  it("keeps a point's label reaching the chart's edge, cut off there", async () => {
    // (The chart's right edge about 3° past the area's)
    const texts = await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places: [
        { name: 'Middle', at: [0.01, 0.01] },
        { name: 'On the edge', at: [13.4, 0] },
      ],
    });
    await expect.poll(() => texts().sort(), { timeout: 5000 }).toEqual(['Middle', 'On the edge']);
    // Cut off at the chart's right edge, by the labels' layer
    const label = [...document.querySelectorAll('.lc-webgl-label')].find(
      (l) => l.textContent?.trim() === 'On the edge'
    )!;
    const box = label.getBoundingClientRect();
    const chart = label.closest('.lc-layout-webgl')!.getBoundingClientRect();
    expect(box.left).toBeLessThan(chart.right);
    expect(box.right).toBeGreaterThan(chart.right);
  });

  it("leaves out a label overlapping a higher priority one just past the chart's edge", async () => {
    // (The chart's right edge at about 13.4°, 15 pixels a degree)
    const places: Place[] = [
      { name: 'Middle', at: [0.01, 0.01] },
      { name: 'B', at: [14.5, 0], rank: 1 },
      { name: 'A long name reaching onto the chart', at: [13, 0], rank: 9 },
    ];
    const chart = { geo: { projection: geoMercator, fitGeojson: area } };
    const texts = await renderLabels({ chart, places, labels: { occlude: false, width: 300 } });
    // (On the chart, where nothing's left out)
    await expect
      .poll(() => texts().sort())
      .toEqual(['A long name reaching onto the chart', 'Middle']);
    cleanup();

    // Not drawn, as the one it overlaps (wholly past the edge) isn't, but kept from it, so which
    // is left out doesn't change as the map moves that onto the chart
    const placed = await renderLabels({ chart, places, labels: { width: 300 } });
    await expect.poll(() => placed()).toEqual(['Middle']);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(placed()).toEqual(['Middle']);
  });

  it("leaves out the places a tile repeats past the world's edge (the other side's)", async () => {
    test++;
    // The whole world, narrower than the chart (with room past its left edge): the tiles along
    // its left edge each with a place just inside it, and one just past it, as services repeat
    // those across the antimeridian
    const point = (name: string, px: number): VectorTileFeature => ({
      layer: 'place',
      type: 'Point',
      properties: { name },
      geometry: [[px, 2048]],
    });
    let scene: SceneState | undefined;
    render(GeoTileLabels, {
      chart: {
        geo: {
          projection: geoMercator,
          fitGeojson: {
            type: 'MultiPoint',
            coordinates: [
              [-180, -85],
              [180, 85],
            ],
          },
        },
      },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#labels-${test}-${z}/${x}/${y}`,
        format: (_: Uint8Array, [x]: VectorTileCoords) => ({
          place: {
            name: 'place',
            extent: 4096,
            features: x === 0 ? [point('inside', 200), point('wrapped', -200)] : [],
          },
        }),
      },
      labels: { occlude: false },
      onScene: (s: SceneState) => (scene = s),
    });
    const texts = () => scene?.labelSets.flat().map((label) => label.text) ?? [];
    await expect.poll(texts, { timeout: 5000 }).toContain('inside');
    expect(texts()).not.toContain('wrapped');
  });

  it("labels a place past the map's edge from the tile beside it, as its name reaches on", async () => {
    test++;
    // Each tile's place near its left edge, repeated by its left neighbor (as services repeat
    // their neighbors' places near a tile's edge): long names, so the place just past the last
    // tile under the view reaches onto the chart
    const loaded = new Set<string>();
    const name = (x: number, y: number) => `${x}/${y} ${'with a long name '.repeat(4)}`;
    const point = (text: string, px: number): VectorTileFeature => ({
      layer: 'place',
      type: 'Point',
      properties: { name: text },
      // (Near the bottom of its tile: those just north of the equator on the chart)
      geometry: [[px, 3900]],
    });
    let scene: SceneState | undefined;
    render(GeoTileLabels, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#past-${test}-${z}/${x}/${y}`,
        format: (_: Uint8Array, [x, y, z]: VectorTileCoords) => {
          loaded.add(`${x}/${y}/${z}`);
          const features = [point(name(x, y), 100), point(name(x + 1, y), 4096 + 100)];
          return { place: { name: 'place', extent: 4096, features } };
        },
      },
      labels: { occlude: false, width: 600 },
      onScene: (s: SceneState) => (scene = s),
    });
    const tilesOf = () =>
      (scene?.labelSets.flat() ?? []).map((label) => label.text.split(' ')[0].split('/'));
    await expect.poll(() => tilesOf().length, { timeout: 5000 }).toBeGreaterThan(0);
    // (The tiles' zoom: the deepest loaded, past the backdrop's)
    const z = Math.max(...[...loaded].map((key) => Number(key.split('/')[2])));
    // A place in a tile not loaded (beside the last loaded), labeled from its neighbor
    await expect
      .poll(() => tilesOf().some(([x, y]) => !loaded.has(`${x}/${y}/${z}`)), { timeout: 5000 })
      .toBe(true);
    // Each once
    const names = tilesOf().map((parts) => parts.join('/'));
    expect(new Set(names).size).toBe(names.length);
  });

  it('leaves out a lower priority label overlapping one, unless `occlude` is off', async () => {
    const places = [
      { name: 'Minor town', at: [0.2, 0.1] as [number, number], rank: 9 },
      { name: 'Capital', at: [0, 0] as [number, number], rank: 1 },
    ];
    const occluded = await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places,
    });
    await expect.poll(occluded, { timeout: 5000 }).toEqual(['Capital']);
    document.body.innerHTML = '';

    const both = await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places,
      labels: { occlude: false },
    });
    await expect.poll(() => both().sort(), { timeout: 5000 }).toEqual(['Capital', 'Minor town']);
  });

  it("keeps one GeoTileLabels' labels from overlapping another's, the later placed first", async () => {
    const texts = await renderLabels({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      places: [
        { name: 'City', at: [0, 0], rank: 1 },
        { name: 'Town', at: [0.2, 0.1], rank: 9 },
      ],
      labels: [
        { filter: (f) => f.properties.name === 'City' },
        { filter: (f) => f.properties.name === 'Town' },
      ],
    });
    await expect.poll(texts, { timeout: 5000 }).toContain('Town');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(texts()).toEqual(['Town']);
  });

  it('leaves out points on the far side of a globe', async () => {
    const texts = await renderLabels({
      chart: { geo: { projection: globe, fitGeojson: { type: 'Sphere' } }, view: perspective },
      places: [
        { name: 'Near', at: [0, 10] },
        { name: 'Far', at: [70, 0] },
      ],
      // (Not left out for overlapping)
      labels: { occlude: false },
    });
    await expect.poll(texts, { timeout: 5000 }).toContain('Near');
    // Once every tile has loaded
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(texts()).toEqual(['Near']);
  });

  it("lays a line's name along it on screen, left to right", async () => {
    test++;
    let scene: SceneState | undefined;
    render(GeoTileLabels, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#labels-${test}-${z}/${x}/${y}`,
        // Running right to left, rising a little (so falling a little, left to right)
        format: tilesOf([{ name: 'Main', at: [8, -1], to: [-8, 1] }]),
      },
      onScene: (s: SceneState) => (scene = s),
    });
    const names = () => scene?.labelSets.flat().filter((label) => label.path) ?? [];
    await expect.poll(() => names().length, { timeout: 5000 }).toBeGreaterThan(0);
    const [main] = names();
    expect(main.text).toBe('Main');
    // Left to right, a little down to the right, about its spot
    const points = main
      .path!.slice(1)
      .split('L')
      .map((point) => point.split(',').map(Number));
    const [[x0, y0], [x1, y1]] = [points[0], points.at(-1)!];
    expect(x0).toBeLessThan(0);
    expect(x1).toBeGreaterThan(0);
    expect(y1).toBeGreaterThan(y0);
    // Drawn as one text for each, there
    const drawn = () => [...document.querySelectorAll('.lc-webgl-path-labels text')];
    await expect.poll(() => drawn().length).toBe(names().length);
    expect(drawn()[0].textContent?.trim()).toBe('Main');
    expect(drawn()[0].getBoundingClientRect().width).toBeGreaterThan(10);
  });
});

describe('GeoTile terrain, for labels', () => {
  /** A tile filled with one color, as a data URL (so nothing is fetched) */
  const solid = (color: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, 256, 256);
    return canvas.toDataURL();
  };
  // Terrarium: 1000m is (131, 232, 0)
  const thousandMeters = solid('rgb(131, 232, 0)');

  it('tells how high the ground is, and hides what lies beneath it from the camera', async () => {
    test++;
    let layers: GeoTileLayers | undefined;
    render(GeoTileGround, {
      chart: { geo: { projection: geoMercator, fitGeojson: area }, view: perspective },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#ground-${test}-${z}/${x}/${y}`,
        format: () => ({}),
        elevation: { url: () => thousandMeters },
      },
      onScene: () => {},
      onLayers: (l: GeoTileLayers) => (layers = l),
    });
    await expect.poll(() => layers?.ground(0, 0) ?? 0, { timeout: 5000 }).toBeGreaterThan(0);
    const ground = layers!.ground(0, 0);
    // Over the middle of the map (as high everywhere), under the ground and just over it
    const middle = { x: 200, y: 150 };
    expect(layers!.hidden(middle.x, middle.y, ground - 20)).toBe(true);
    expect(layers!.hidden(middle.x, middle.y, ground + 1)).toBe(false);
  });

  it('tells how high the ground is either side of 180°, on a map centered there', async () => {
    test++;
    let layers: GeoTileLayers | undefined;
    render(GeoTileGround, {
      chart: {
        geo: {
          projection: () => geoMercator().rotate([180, 0]),
          fitGeojson: {
            type: 'MultiPoint',
            coordinates: [
              [170, -10],
              [-170, 10],
            ],
          },
        },
        view: perspective,
      },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#ground-${test}-${z}/${x}/${y}`,
        format: () => ({}),
        elevation: { url: () => thousandMeters },
      },
      onScene: () => {},
      onLayers: (l: GeoTileLayers) => (layers = l),
    });
    await expect.poll(() => layers?.ground(178, 0) ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
    await expect.poll(() => layers?.ground(-178, 0) ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
    const ground = layers!.ground(178, 0);
    for (const x of [150, 200, 250]) {
      expect(layers!.hidden(x, 150, ground - 20)).toBe(true);
      expect(layers!.hidden(x, 150, ground + 1)).toBe(false);
    }
  });
});
