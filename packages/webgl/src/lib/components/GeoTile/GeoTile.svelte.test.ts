import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoAlbers, geoMercator } from 'd3-geo';
import type { Object3D } from 'three';
import type { MapStyle } from 'layerchart/utils/mapStyle';
import type { VectorTileData, VectorTileFeature } from 'layerchart/utils/vectorTile';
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

  it('labels the names again once its `style` changes', async () => {
    let scene: SceneState | undefined;
    const props = () => ({
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: { style: styleOf(), format: () => data },
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    const texts = () => scene?.labelSets.flat().map((label) => label.text) ?? [];
    const { rerender } = render(GeoTileStyle, props());
    await expect.poll(texts, { timeout: 5000 }).toContain('HERE');
    // Its labels made again for the new style, placed among the others as before (rather than
    // where the first of the old ones had them, gone with it)
    await rerender(props());
    await expect.poll(texts, { timeout: 5000 }).not.toContain('HERE');
    await expect.poll(texts, { timeout: 5000 }).toContain('HERE');
  });

  it("calls a `GeoTileLayer`'s `onclick` with the feature clicked in", async () => {
    test++;
    // Each tile with an area in its top left quarter
    const quarter: VectorTileData = {
      land: {
        name: 'land',
        extent: 4096,
        features: [
          {
            layer: 'land',
            type: 'Polygon',
            properties: { name: 'Quarter' },
            geometry: [[0, 0, 2048, 0, 2048, 2048, 0, 2048, 0, 0]],
          },
        ],
      },
    };
    const clicked: VectorTileFeature[] = [];
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        url: (x: number, y: number, z: number) =>
          `data:application/octet-stream;base64,AA==#pick-${test}-${z}/${x}/${y}`,
        format: () => quarter,
      },
      layers: [{ onclick: (_, feature) => clicked.push(feature) }],
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    await expect.poll(() => scene?.pickables.size ?? 0, { timeout: 5000 }).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 300));

    // From the chart's middle, where four tiles meet (a synthetic click: the cursor is shared)
    const canvas = document.querySelector('.lc-layout-webgl canvas')!;
    const click = (dx: number, dy: number) => {
      const rect = canvas.getBoundingClientRect();
      const init = {
        clientX: rect.left + rect.width / 2 + dx,
        clientY: rect.top + rect.height / 2 + dy,
        bubbles: true,
      };
      canvas.dispatchEvent(new PointerEvent('pointermove', init));
      canvas.dispatchEvent(new MouseEvent('click', init));
    };
    // In the top left quarter of the tile below and right of the middle
    click(10, 10);
    await expect.poll(() => clicked.length).toBe(1);
    expect(clicked[0].properties.name).toBe('Quarter');
    // In the bottom right quarter of the tile above and left: nothing there
    click(-10, -10);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(clicked).toHaveLength(1);
  });

  it("draws a flat map's lines as lines over its tiles, where its projection keeps them straight", async () => {
    /** Each tile a road across it */
    const roads: VectorTileData = {
      roads: {
        name: 'roads',
        extent: 4096,
        features: [
          { layer: 'roads', type: 'LineString', properties: {}, geometry: [[0, 2048, 4096, 2048]] },
        ],
      },
    };
    const linesIn = (projection: () => unknown) => {
      test++;
      let scene: SceneState | undefined;
      render(GeoTileStyle, {
        chart: { geo: { projection, fitGeojson: area } },
        geotile: {
          url: (x: number, y: number, z: number) =>
            `data:application/octet-stream;base64,AA==#lines-${test}-${z}/${x}/${y}`,
          format: () => roads,
        },
        layers: [{ stroke: 'red', strokeWidth: 3 }],
        onScene: (s: SceneState) => (scene = s),
        onLayers: () => {},
      });
      return {
        tiles: () => {
          let count = 0;
          scene?.root.traverse((o) => {
            if ((o as any).isMesh && (o as any).material?.map) count++;
          });
          return count;
        },
        lines: () => {
          const found: Object3D[] = [];
          scene?.root.traverse((o) => {
            if ((o as any).isLineSegments2 && o.parent?.parent && (o.parent.parent as any).isMesh)
              found.push(o);
          });
          return found as any[];
        },
      };
    };

    // Web Mercator's tiles, enlarged as the map zooms: their lines as lines, as wide on screen
    const flat = linesIn(geoMercator);
    await expect.poll(() => flat.lines().length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(flat.lines()[0].material.linewidth).toBe(3);
    document.body.innerHTML = '';

    // Bent by another projection: drawn onto the tiles, as they bend with them
    const bent = linesIn(geoAlbers);
    await expect.poll(bent.tiles, { timeout: 5000 }).toBeGreaterThan(0);
    expect(bent.lines()).toHaveLength(0);
  });

  it('loads vector tiles with `load`, in place of fetching a URL', async () => {
    test++;
    const asked: string[] = [];
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        load: async (x: number, y: number, z: number) => {
          asked.push(`${z}/${x}/${y}`);
          return new Uint8Array([test]);
        },
        format: () => data,
      },
      // (Picking its features, once they're drawn)
      layers: [{ layer: 'building', onclick: () => {} }],
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    await expect.poll(() => asked.length, { timeout: 5000 }).toBeGreaterThan(0);
    await expect.poll(() => scene?.pickables.size ?? 0, { timeout: 5000 }).toBeGreaterThan(0);
  });

  it('loads elevation tiles with `elevation.load`, in place of fetching a URL', async () => {
    // A pixel at sea level, as terrarium packs it
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'rgb(128, 0, 0)';
    context.fillRect(0, 0, 1, 1);
    const png = await canvas.convertToBlob();
    const asked: string[] = [];
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        load: async () => new Uint8Array([++test]),
        format: () => data,
        elevation: {
          load: async (x: number, y: number, z: number) => {
            asked.push(`${z}/${x}/${y}`);
            return png;
          },
        },
      },
      onScene: () => {},
      onLayers: () => {},
    });
    await expect.poll(() => asked.length, { timeout: 5000 }).toBeGreaterThan(0);
  });
});
