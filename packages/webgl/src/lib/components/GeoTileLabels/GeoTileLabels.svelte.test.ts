import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator } from 'd3-geo';
import type { ComponentProps } from 'svelte';
import type { VectorTileCoords, VectorTileFeature } from 'layerchart/utils/vectorTile';
import type { SceneState } from '../../contexts/scene.svelte.js';
import { globe } from '../../utils/globe.js';
import { perspective } from '../../index.js';
import GeoTileLabels from '../__fixtures__/GeoTileLabels.svelte';

let test = 0;

/** Where a longitude / latitude is in a tile, in its units (`0` to `4096`) */
function inTile([longitude, latitude]: [number, number], [x, y, z]: VectorTileCoords) {
  const sin = Math.sin((latitude * Math.PI) / 180);
  const wx = (longitude + 180) / 360;
  const wy = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return [Math.round((wx * 2 ** z - x) * 4096), Math.round((wy * 2 ** z - y) * 4096)];
}

type Place = { name: string; at: [number, number]; rank?: number };

/**
 * Tiles each with the places in or near them (as services repeat those near a tile's edge in its
 * neighbors' buffers)
 */
function tilesOf(places: Place[]) {
  return (_: Uint8Array, tile: VectorTileCoords) => {
    const features: VectorTileFeature[] = [];
    for (const { name, at, rank } of places) {
      const [px, py] = inTile(at, tile);
      if (px < -256 || px > 4096 + 256 || py < -256 || py > 4096 + 256) continue;
      features.push({
        layer: 'place',
        type: 'Point',
        properties: { name, ...(rank == null ? {} : { rank }) },
        geometry: [[px, py]],
      });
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
});
