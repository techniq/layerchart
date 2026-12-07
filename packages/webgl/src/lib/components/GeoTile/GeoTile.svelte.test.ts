import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator } from 'd3-geo';
import type { MapStyle } from 'layerchart/utils/mapStyle';
import type { VectorTileData } from 'layerchart/utils/vectorTile';
import type { SceneState } from '../../contexts/scene.svelte.js';
import { perspective } from '../../index.js';
import GeoTileStyle from '../__fixtures__/GeoTileStyle.svelte';
import type { GeoTileLayers } from './GeoTileLayers.js';

let test = 0;

/** Each tile a building, with a place's name near its corner (the chart's middle) */
const data: VectorTileData = {
  building: {
    name: 'building',
    extent: 4096,
    features: [
      {
        layer: 'building',
        type: 'Polygon',
        properties: { height: 30 },
        geometry: [[100, 100, 400, 100, 400, 400, 100, 400, 100, 100]],
      },
    ],
  },
  place: {
    name: 'place',
    extent: 4096,
    features: [
      { layer: 'place', type: 'Point', properties: { name: 'Here' }, geometry: [[200, 200]] },
    ],
  },
};

function styleOf(): MapStyle {
  return {
    version: 8,
    sources: {
      tiles: {
        type: 'vector',
        // (A byte at a data URL, so nothing is fetched)
        tiles: [`data:application/octet-stream;base64,AA==#style-${++test}-{z}/{x}/{y}`],
      },
    },
    layers: [
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'tiles',
        'source-layer': 'building',
        paint: { 'fill-extrusion-height': ['get', 'height'] },
      },
      {
        id: 'places',
        type: 'symbol',
        source: 'tiles',
        'source-layer': 'place',
        layout: { 'text-field': '{name}', 'text-transform': 'uppercase' },
      },
    ],
  };
}

function renderStyle(chart: Record<string, unknown>) {
  let scene: SceneState | undefined;
  let layers: GeoTileLayers | undefined;
  render(GeoTileStyle, {
    chart: { geo: { projection: geoMercator, fitGeojson: area }, ...chart },
    geotile: { style: styleOf(), format: () => data },
    onScene: (s: SceneState) => (scene = s),
    onLayers: (l: GeoTileLayers) => (layers = l),
  });
  return {
    texts: () => scene?.labelSets.flat().map((label) => label.text) ?? [],
    standing: () => layers?.layers.filter((props) => props().z != null).length ?? 0,
  };
}

const area = {
  type: 'MultiPoint' as const,
  coordinates: [
    [-10, -10],
    [10, 10],
  ],
};

describe('GeoTile style', () => {
  it("labels the style's names, its areas stood up only in a 3D view", async () => {
    const flat = renderStyle({});
    await expect.poll(flat.texts, { timeout: 5000 }).toContain('HERE');
    expect(flat.standing()).toBe(0);
    document.body.innerHTML = '';

    const tilted = renderStyle({ view: perspective({ tilt: 40 }) });
    await expect.poll(tilted.standing, { timeout: 5000 }).toBe(1);
  });
});
