import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoAlbers, geoMercator, geoOrthographic } from 'd3-geo';
import {
  FrontSide,
  Triangle,
  Vector3,
  type BufferGeometry,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import type { ChartState } from 'layerchart';
import { attributionSources } from 'layerchart/utils/attribution.svelte';
import type { MapStyle } from 'layerchart/utils/mapStyle';
import type { VectorTileData, VectorTileFeature } from 'layerchart/utils/vectorTile';
import type { SceneState } from '../../contexts/scene.svelte.js';
import { globe, perspective } from '../../index.js';
import GeoTileStyle from '../__fixtures__/GeoTileStyle.svelte';
import GeoTileToggle from '../__fixtures__/GeoTileToggle.svelte';
import GeoTileDrape from '../__fixtures__/GeoTileDrape.svelte';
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

/** Each tile a grid of names, across and down it */
const scattered: VectorTileData = {
  place: {
    name: 'place',
    extent: 4096,
    features: Array.from({ length: 16 }, (_, i) => ({
      layer: 'place',
      type: 'Point' as const,
      properties: { name: 'x' },
      geometry: [[512 + (i % 4) * 1024, 512 + Math.floor(i / 4) * 1024]],
    })),
  },
};

function styleOf(background?: string, places: { minzoom?: number } = {}): MapStyle {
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
      ...(background
        ? [
            {
              id: 'background',
              type: 'background' as const,
              paint: { 'background-color': background },
            },
          ]
        : []),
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
        ...places,
      },
    ],
  };
}

function renderStyle(chart: Record<string, unknown>, geotile: Record<string, unknown> = {}) {
  let scene: SceneState | undefined;
  let layers: GeoTileLayers | undefined;
  render(GeoTileStyle, {
    chart: { geo: { projection: geoMercator, fitGeojson: area }, ...chart },
    geotile: { style: styleOf(), format: () => data, ...geotile },
    onScene: (s: SceneState) => (scene = s),
    onLayers: (l: GeoTileLayers) => (layers = l),
  });
  return {
    texts: () => scene?.labelSets.flat().map((label) => label.text) ?? [],
    standing: () => layers?.layers.filter((props) => props().z != null).length ?? 0,
    layers: () => layers,
    /** The tiles' images (vector tiles' each drawn onto a canvas) */
    images: () => {
      const images: HTMLCanvasElement[] = [];
      scene?.root.traverse((object: any) => {
        const image = object.material?.map?.image;
        if (image instanceof HTMLCanvasElement && !object.userData.backdrop) images.push(image);
      });
      return images;
    },
  };
}

/** An elevation tile `meters` high all over (one pixel, as terrarium packs it) */
async function levelAt(meters: number) {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d')!;
  const packed = meters + 32768;
  context.fillStyle = `rgb(${Math.floor(packed / 256)}, ${packed % 256}, 0)`;
  context.fillRect(0, 0, 1, 1);
  return canvas.convertToBlob();
}

/** A count once it's above 0 and has held for a while (names placed, and faded in) */
async function settled(count: () => number) {
  let last = -1;
  await expect
    .poll(
      async () => {
        const before = count();
        await new Promise((resolve) => setTimeout(resolve, 300));
        const now = count();
        last = now;
        return now > 0 && now === before;
      },
      { timeout: 8000 }
    )
    .toBe(true);
  return last;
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

  it("names places from tiles no deeper than the map's zoom in a 3D view, its areas from the sharpest", async () => {
    const tilted = renderStyle({ view: perspective({ tilt: 70 }) });
    await expect
      .poll(() => tilted.layers()?.labelData.length ?? 0, { timeout: 15000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => tilted.layers()?.data.length ?? 0, { timeout: 15000 })
      .toBeGreaterThan(0);
    const layers = tilted.layers()!;
    const deepest = (tiles: { tile: number[] }[]) => Math.max(...tiles.map(({ tile }) => tile[2]));
    // (Once its tiles have loaded: those loading stand in with a finer tile's names meanwhile)
    await expect
      .poll(() => deepest(layers.labelData) - Math.floor(layers.zoom), { timeout: 15000 })
      .toBeLessThanOrEqual(0);
    // (The camera's near tiles sharper)
    expect(deepest(layers.data)).toBeGreaterThan(deepest(layers.labelData));
  });

  it("takes a style layer's names only from tiles within its zooms, coarser ones in the distance having none", async () => {
    const view = perspective({ tilt: 70 });
    const all = renderStyle({ view }, { format: () => scattered });
    const zooms = () => all.layers()?.labelData.map(({ tile, zoom = tile[2] }) => zoom) ?? [];
    // (Coarser tiles in the distance)
    await expect
      .poll(() => Math.max(...zooms()) - Math.min(...zooms()), { timeout: 5000 })
      .toBeGreaterThan(0);
    const named = await settled(() => all.texts().length);
    // (Once its tiles have loaded: those loading stand in with a finer tile's names meanwhile)
    const deepest = Math.max(...zooms());
    document.body.innerHTML = '';

    const near = renderStyle(
      { view },
      { style: styleOf(undefined, { minzoom: deepest }), format: () => scattered }
    );
    const nearNamed = await settled(() => near.texts().length);
    expect(nearNamed).toBeGreaterThan(0);
    expect(nearNamed).toBeLessThan(named);
  });

  it("tells the chart who to credit for its tiles, and its terrain's", async () => {
    let chart: ChartState<any> | undefined;
    const style = styleOf();
    const [source] = Object.values(style.sources);
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: {
        style: {
          ...style,
          sources: { [Object.keys(style.sources)[0]]: { ...source, attribution: 'Map' } },
        },
        format: () => data,
        elevation: { load: async () => null, attribution: [{ label: 'Terrain' }] },
      },
      onScene: (_: SceneState, c: ChartState<any>) => (chart = c),
      onLayers: () => {},
    });
    await expect
      .poll(() => chart && attributionSources(chart).current)
      .toEqual(['Map', { label: 'Terrain' }]);
  });

  it('draws names smaller farther off through a tilted camera, and larger nearer', async () => {
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: {
        geo: { projection: geoMercator, fitGeojson: area },
        view: perspective({ tilt: 60 }),
      },
      geotile: { style: styleOf(), format: () => scattered },
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    const scales = () =>
      scene?.labelSets.flat().flatMap((label) => (label.text ? [label.scale ?? 1] : [])) ?? [];
    // (Its tiles arrive one after another)
    await expect.poll(() => Math.max(...scales()), { timeout: 5000 }).toBeGreaterThan(1);
    await expect.poll(() => Math.min(...scales()), { timeout: 5000 }).toBeLessThan(1);
    // Never past half its size
    expect(Math.min(...scales())).toBeGreaterThanOrEqual(0.6);
  });

  it("fills tiles over terrain with the style's background, rather than the page's surface", async () => {
    const png = await levelAt(0);
    const map = renderStyle(
      {},
      { style: styleOf('rgb(10, 200, 30)'), elevation: { load: async () => png } }
    );
    // (A corner of the tile, where its building doesn't reach)
    const corner = () =>
      map.images().map((c) => [...c.getContext('2d')!.getImageData(0, 0, 1, 1).data]);
    await expect.poll(() => corner().length, { timeout: 5000 }).toBeGreaterThan(0);
    await expect.poll(corner, { timeout: 5000 }).toEqual(corner().map(() => [10, 200, 30, 255]));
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

  it('draws a `GeoTileLayer` turned off and on again where it is declared, not on top', async () => {
    let layers: GeoTileLayers | undefined;
    const props = {
      chart: { geo: { projection: geoMercator, fitGeojson: area } },
      geotile: { url: () => '', format: () => ({}) },
      shown: true,
      onLayers: (l: GeoTileLayers) => (layers = l),
    };
    const names = () => layers?.layers.map((layer) => layer().layer);
    const { rerender } = render(GeoTileToggle, props);
    await expect.poll(names, { timeout: 5000 }).toEqual(['water', 'roads', 'rail']);
    await rerender({ ...props, shown: false });
    await expect.poll(names).toEqual(['water', 'rail']);
    await rerender({ ...props, shown: true });
    await expect.poll(names).toEqual(['water', 'roads', 'rail']);
  });

  for (const [on, projection] of [
    ['a flat map', geoMercator],
    ['a flat globe', geoOrthographic],
  ] as const) {
    it(`calls a \`GeoTileLayer\`'s \`onclick\` with the feature clicked in, on ${on}`, async () => {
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
        chart: { geo: { projection, fitGeojson: area } },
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
      // (once its tile's drawn, whenever that is)
      await expect
        .poll(() => {
          click(10, 10);
          return clicked.length;
        })
        .toBeGreaterThan(0);
      clicked.length = 1;
      expect(clicked[0].properties.name).toBe('Quarter');
      // In the bottom right quarter of the tile above and left: nothing there
      click(-10, -10);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(clicked).toHaveLength(1);
    });
  }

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

  for (const view of [undefined, perspective({ tilt: 50 })]) {
    it(`carries on across 180° on a map centered there${view ? ', in a 3D view' : ''}`, async () => {
      test++;
      const png = await levelAt(0);
      const asked: number[] = [];
      let scene: SceneState | undefined;
      const load = async (x: number, _y: number, z: number) => {
        asked.push(x / 2 ** z);
        return new Uint8Array([test]);
      };
      render(GeoTileStyle, {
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
          view,
        },
        geotile: {
          load,
          format: () => data,
          ...(view && {
            elevation: {
              load: async (x: number, y: number, z: number) => {
                await load(x, y, z);
                return png;
              },
            },
          }),
        },
        onScene: (s: SceneState) => (scene = s),
        onLayers: () => {},
      });
      /** How far across the chart its tiles reach, and the widest of them */
      const reach = () => {
        let [from, to, widest] = [Infinity, -Infinity, 0];
        scene?.root.traverse((object: any) => {
          if (!object.isMesh || !object.material?.map || object.userData.backdrop) return;
          object.geometry.computeBoundingBox();
          const { min, max } = object.geometry.boundingBox;
          from = Math.min(from, min.x);
          to = Math.max(to, max.x);
          widest = Math.max(widest, max.x - min.x);
        });
        return { from, to, widest };
      };
      await expect.poll(() => reach().from, { timeout: 8000 }).toBeLessThanOrEqual(0);
      await expect.poll(() => reach().to, { timeout: 8000 }).toBeGreaterThanOrEqual(400);
      // (None stretched back across the map, from one side of the world to the other)
      const world = (300 / (2 * Math.log(Math.tan(Math.PI / 4 + Math.PI / 36)))) * 2 * Math.PI;
      expect(reach().widest).toBeLessThanOrEqual(world / 2 + 1);
      // Asked for as the service has them, either side of 180°
      expect(asked.every((x) => x >= 0 && x < 1)).toBe(true);
      expect(asked.some((x) => x < 0.1) && asked.some((x) => x > 0.8)).toBe(true);
    });
  }

  it('draws tiles only as far as the edges of a map centered elsewhere, within a tile', async () => {
    test++;
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: {
        geo: {
          projection: () => geoMercator().rotate([100, 0]),
          // (The chart wider than the world)
          fitGeojson: {
            type: 'MultiPoint',
            coordinates: [
              [-100, -80],
              [-100, 80],
            ],
          },
        },
      },
      geotile: { load: async () => new Uint8Array([test]), format: () => data },
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    const reach = () => {
      let [from, to] = [Infinity, -Infinity];
      scene?.root.traverse((object: any) => {
        if (!object.isMesh || !object.material?.map || object.userData.backdrop) return;
        object.geometry.computeBoundingBox();
        from = Math.min(from, object.geometry.boundingBox.min.x);
        to = Math.max(to, object.geometry.boundingBox.max.x);
      });
      return [from, to];
    };
    const world =
      (300 / (2 * Math.log(Math.tan(Math.PI / 4 + (40 * Math.PI) / 180)))) * 2 * Math.PI;
    await expect.poll(() => reach()[0], { timeout: 5000 }).toBeCloseTo(200 - world / 2, 1);
    await expect.poll(() => reach()[1], { timeout: 5000 }).toBeCloseTo(200 + world / 2, 1);
  });

  it("loads a flat map's tiles for what the chart's canvas zoom shows: wider zoomed out, deeper zoomed in", async () => {
    test++;
    const asked: string[] = [];
    let chart: ChartState<any> | undefined;
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area }, transform: { mode: 'canvas' } },
      geotile: {
        load: async (x: number, y: number, z: number) => {
          asked.push(`${z}/${x}/${y}`);
          return new Uint8Array([test]);
        },
        format: () => data,
      },
      onScene: (_s: SceneState, c: ChartState<any>) => (chart = c),
      onLayers: () => {},
    });
    await expect.poll(() => asked.length, { timeout: 5000 }).toBeGreaterThan(0);
    const zooms = () => asked.map((key) => Number(key.split('/')[0]));
    const deepest = Math.max(...zooms());
    const count = asked.length;

    // Zoomed out, more tiles about the map than the chart showed before
    chart!.transform.setScale(1 / 8);
    await expect.poll(() => asked.length, { timeout: 5000 }).toBeGreaterThan(count);
    // Zoomed in, deeper ones
    chart!.transform.setScale(8);
    await expect.poll(() => Math.max(...zooms()), { timeout: 5000 }).toBeGreaterThan(deepest);
  });

  it("draws a tile over terrain from a coarser one's data until its own loads, its lines no wider", async () => {
    test++;
    const png = await levelAt(0);
    const lines = Array.from({ length: 31 }, (_, i) => [0, (i + 1) * 128, 4096, (i + 1) * 128]);
    let holding = false;
    let scene: SceneState | undefined;
    let chart: ChartState<any> | undefined;
    render(GeoTileStyle, {
      chart: { geo: { projection: geoMercator, fitGeojson: area }, transform: { mode: 'canvas' } },
      geotile: {
        load: async () => (holding ? new Promise<never>(() => {}) : new Uint8Array([test])),
        format: (): VectorTileData => ({
          road: {
            name: 'road',
            extent: 4096,
            features: [{ layer: 'road', type: 'LineString', properties: {}, geometry: lines }],
          },
        }),
        background: 'rgb(0, 0, 0)',
        elevation: { load: async () => png },
      },
      layers: [{ layer: 'road', stroke: 'rgb(255, 0, 0)', strokeWidth: 2 }],
      onScene: (s: SceneState, c: ChartState<any>) => ([scene, chart] = [s, c]),
      onLayers: () => {},
    });
    /** Each image drawn, and how much of a tile its widest line spans as it's shown */
    const widths = () => {
      const found = new Map<HTMLCanvasElement, number>();
      scene?.root.traverse((object: any) => {
        const image = object.material?.map?.image;
        if (!(image instanceof HTMLCanvasElement) || object.parent.material) return;
        if (object.userData.backdrop) return;
        const { data } = image.getContext('2d')!.getImageData(image.width / 2, 0, 1, image.height);
        let widest = 0;
        for (let i = 0, run = 0; i < data.length; i += 4) {
          run = data[i] > 127 ? run + 1 : 0;
          widest = Math.max(widest, run);
        }
        const v = object.geometry.getAttribute('uv').array.filter((_: number, i: number) => i % 2);
        const shown = Math.max(...v) - Math.min(...v);
        found.set(image, Math.max(widest / image.height / shown, found.get(image) ?? 0));
      });
      return found;
    };
    await expect.poll(() => widths().size, { timeout: 5000 }).toBeGreaterThan(0);
    await settled(() => widths().size);
    const before = widths();
    const own = Math.max(...before.values());
    expect(own).toBeGreaterThan(0);

    holding = true;
    chart!.transform.setScale(8, { instant: true });
    const standIns = () => [...widths()].filter(([image]) => !before.has(image));
    await expect.poll(() => standIns().length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(Math.max(...[...widths().values()])).toBeLessThan(own * 2);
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

describe('GeoTile terrain', () => {
  const line = {
    data: [
      { long: -5, lat: -5, elev: 100 },
      { long: 5, lat: 5, elev: 200 },
    ],
  };
  async function renderDrape(
    own: { z?: string } = {},
    flat = false,
    mark: 'spline' | 'geopath' = 'spline'
  ) {
    const png = await levelAt(0);
    let scene: SceneState | undefined;
    render(GeoTileDrape, {
      chart: {
        geo: { projection: geoMercator, fitGeojson: area },
        view: flat ? undefined : perspective({ tilt: 50 }),
      },
      geotile: { style: styleOf(), format: () => data, elevation: { load: async () => png } },
      line: { ...line, ...own },
      mark,
      onScene: (s: SceneState) => (scene = s),
    });
    /** The marks laid onto the ground (its light aside) */
    const draped = () => scene?.draped.children.filter((child: any) => !child.isLight).length ?? 0;
    /** The terrain's tiles drawing marks laid onto them */
    const draping = () => {
      let count = 0;
      scene?.root.traverse((object: any) => {
        if (object.material?.userData?.drape?.drapeOn.value === 1) count++;
      });
      return count;
    };
    return { scene: () => scene, draped, draping };
  }

  it('lays a line without heights onto the terrain, drawn into its tiles', async () => {
    const map = await renderDrape();
    await expect.poll(map.draped, { timeout: 5000 }).toBe(1);
    await expect.poll(map.draping, { timeout: 5000 }).toBeGreaterThan(0);
  });

  it('fills cracks between its tiles with their skirts, never drawn over the ground or from inside', async () => {
    const map = await renderDrape();
    type Tile = Mesh<BufferGeometry, Material>;
    const tiles = () => {
      const found: { ground: Tile; skirt: Tile; backdrop: boolean }[] = [];
      map.scene()?.root.traverse((object: any) => {
        if (!object.material?.userData?.drape || object.parent.material) return;
        const skirt = object.children.find((child: any) => child.material === object.material);
        found.push({ ground: object, skirt, backdrop: object.userData.backdrop });
      });
      return found;
    };
    await expect.poll(() => tiles().length, { timeout: 5000 }).toBeGreaterThan(1);

    const all = tiles();
    const orders = (backdrop: boolean, part: 'ground' | 'skirt') =>
      all.filter((tile) => tile.backdrop === backdrop).map((tile) => tile[part].renderOrder);
    // Drawn after all the ground, though before the backdrop's
    const skirts = orders(false, 'skirt');
    expect(Math.min(...skirts)).toBeGreaterThan(Math.max(...orders(false, 'ground')));
    for (const order of orders(true, 'ground')) expect(order).toBeGreaterThan(Math.max(...skirts));

    // Facing out from its tile (seen from inside, it's lit as if from beneath)
    for (const { ground, skirt } of all) {
      expect(ground.material.side).toBe(FrontSide);
      ground.geometry.computeBoundingBox();
      const middle = ground.geometry.boundingBox!.getCenter(new Vector3());
      const position = skirt.geometry.getAttribute('position');
      const index = skirt.geometry.index!;
      const corner = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i));
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
        const facing = new Triangle(a, b, c).getNormal(new Vector3());
        const out = a.add(b).add(c).divideScalar(3).sub(middle).setY(0);
        expect(facing.dot(out)).toBeGreaterThan(0);
      }
    }
  });

  it('lays a GeoPath onto the terrain, as a line without heights', async () => {
    const map = await renderDrape({}, false, 'geopath');
    await expect.poll(map.draped, { timeout: 5000 }).toBe(1);
    await expect.poll(map.draping, { timeout: 5000 }).toBeGreaterThan(0);
  });

  it('draws a line with heights of its own in the scene, and none without terrain to lay it on', async () => {
    const own = await renderDrape({ z: 'elev' });
    await expect.poll(() => own.scene()?.labelSets !== undefined, { timeout: 5000 }).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(own.draped(), 'own heights: draped').toBe(0);
    expect(own.draping(), 'own heights: tiles draping').toBe(0);
    document.body.innerHTML = '';

    // (Flat, there's no terrain: the map's drawn without it)
    const flat = await renderDrape({}, true);
    await expect.poll(() => flat.scene() != null, { timeout: 5000 }).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(flat.draped(), 'flat: draped').toBe(0);
  });
});

describe('GeoTile onIdle', () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  for (const [view, chart] of [
    ['a flat map', {}],
    ['a 3D view', { view: perspective({ rotate: 20, tilt: 50 }) }],
    [
      'a globe',
      {
        view: perspective({ rotate: 0, tilt: 60 }),
        geo: { projection: globe, domain: { type: 'Sphere' } },
      },
    ],
    [
      'a flat map of another projection',
      { geo: { projection: geoAlbers, fitGeojson: { type: 'Sphere' } } },
    ],
  ] as const) {
    it(`waits for the tiles and names of ${view}, once`, async () => {
      const waiting: (() => void)[] = [];
      const calls: { errors: Error[] }[] = [];
      let arrived = false;
      const { images, texts } = renderStyle(chart, {
        // (Any that come after as they do)
        format: () =>
          arrived
            ? data
            : new Promise<VectorTileData>((resolve) => waiting.push(() => resolve(data))),
        onIdle: (idle: { errors: Error[] }) => calls.push(idle),
      });
      await expect.poll(() => waiting.length, { timeout: 5000 }).toBeGreaterThan(0);
      await wait(400);
      expect(calls).toEqual([]);
      arrived = true;
      waiting.splice(0).forEach((arrive) => arrive());
      await expect.poll(() => calls, { timeout: 8000 }).toEqual([{ errors: [] }]);
      const [drawn, named] = [images().length, texts().length];
      if (view !== 'a flat map of another projection') expect(drawn).toBeGreaterThan(0);
      await wait(600);
      expect(calls).toHaveLength(1);
      expect([images().length, texts().length]).toEqual([drawn, named]);
    });
  }

  it('is called with a `Camera` following the ground, which rests once it has settled', async () => {
    const png = await levelAt(4000);
    const calls: unknown[] = [];
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: {
        geo: { projection: geoMercator, fitGeojson: area },
        view: perspective({ rotate: 20, tilt: 50 }),
        transform: { mode: 'canvas' },
        zDomain: [0, 4000],
        zRange: [0, 60],
      },
      geotile: {
        style: styleOf(),
        format: () => data,
        elevation: { load: async () => png },
        onIdle: (idle: unknown) => calls.push(idle),
      },
      camera: { x: 200, y: 150 },
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    await expect.poll(() => calls.length, { timeout: 8000 }).toBe(1);
    expect(scene!.toChart(scene!.target).z).toBeCloseTo(60);
    // Placed again as the ground is said again, it hasn't moved: that would have the tiles picked
    // again, and so the ground said again, without end
    const { cameraVersion } = scene!;
    await wait(600);
    expect(scene!.cameraVersion).toBe(cameraVersion);
    expect(calls).toHaveLength(1);
  });

  it('is called tilted low over terrain, the camera kept above the tile beneath it', async () => {
    const png = await levelAt(4000);
    const calls: unknown[] = [];
    let scene: SceneState | undefined;
    render(GeoTileStyle, {
      chart: {
        geo: { projection: geoMercator, fitGeojson: area },
        view: perspective({ rotate: 20, tilt: 85 }),
        transform: { mode: 'canvas' },
        zDomain: [0, 4000],
        zRange: [0, 60],
      },
      geotile: {
        style: styleOf(),
        format: () => data,
        elevation: { load: async () => png },
        onIdle: (idle: unknown) => calls.push(idle),
      },
      onScene: (s: SceneState) => (scene = s),
      onLayers: () => {},
    });
    /** How high the camera is, and the ground beneath it */
    const heights = () => {
      const { x, y, z } = scene!.toChart(scene!.camera!.position);
      return [z, scene!.groundAt(x, y)!];
    };
    await expect.poll(() => calls.length, { timeout: 8000 }).toBe(1);
    // Raised, the tile's out of view: without it there'd be no ground there, and it'd drop back
    const [height, ground] = heights();
    expect(ground).toBeCloseTo(60);
    expect(height).toBeCloseTo(ground + scene!.targetDistance / 20);
    await wait(600);
    expect(heights()).toEqual([height, ground]);
    expect(calls).toHaveLength(1);
  });

  it("is called with why tiles couldn't be loaded, rather than never", async () => {
    const calls: { errors: Error[] }[] = [];
    renderStyle(
      {},
      {
        format: () => {
          throw new Error('Not a tile');
        },
        onIdle: (idle: { errors: Error[] }) => calls.push(idle),
      }
    );
    await expect.poll(() => calls.length, { timeout: 8000 }).toBe(1);
    expect(new Set(calls[0].errors.map(({ message }) => message))).toEqual(new Set(['Not a tile']));
  });
});
