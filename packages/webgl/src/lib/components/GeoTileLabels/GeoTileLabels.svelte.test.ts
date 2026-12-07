import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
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

  it("lays a line's name along it on screen, letter by letter, left to right", async () => {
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
    const letters = () =>
      scene?.labelSets.flat().filter((label) => label.screen && label.fillOpacity !== 0) ?? [];
    await expect.poll(() => letters().length, { timeout: 5000 }).toBeGreaterThanOrEqual(4);
    // Each label's letters in order, left to right, turned a little down to the right
    const main = letters().slice(0, 4);
    expect(main.map((label) => label.text).join('')).toBe('Main');
    for (let i = 1; i < main.length; i++)
      expect(main[i].screen!.x).toBeGreaterThan(main[i - 1].screen!.x);
    for (const label of main) {
      expect(label.rotate).toBeGreaterThan(0);
      expect(label.rotate).toBeLessThan(20);
    }
    // Beneath them, their halos
    const halos = scene!.labelSets.flat().filter((label) => label.fillOpacity === 0);
    expect(halos.length).toBe(letters().length);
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
});
